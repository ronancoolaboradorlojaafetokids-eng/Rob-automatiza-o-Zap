import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import type {
  AutomationFlow,
  BusinessProfile,
  ChatMessage,
  ChatSession,
  IncomingNormalizedEvent,
} from './shared/types';
import {
  buildMetaPayload,
  normalizePhoneDigits,
  processIncomingEvent,
  resolveStepChain,
  validateFlow,
} from './shared/flowEngine';
import {
  INITIAL_SIMULATOR_SESSION,
  TEMPLATE_LIBRARY,
} from './shared/seedFlows';
import {
  formatClockTime,
  generateProtocolNumber,
  interpolateVariables,
  isSafeHttpUrl,
} from './shared/whatsappFormat';
import {
  appendLog,
  getEffectiveCredentials,
  getPublicConnectionSettings,
  readStore,
  sanitizeGraphVersion,
  saveStore,
  setRuntimeSecrets,
} from './server/store';
import {
  isValidEvolutionBaseUrl,
  parseIncomingEvolutionWebhook,
  parseIncomingMetaWebhook,
  sendMetaCloudMessage,
  verifyMetaWebhookSignature,
} from './server/whatsappClient';
import { baileysManager } from './server/baileysManager';

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

function getOrCreateSession(
  sessions: ChatSession[],
  phone: string,
  contactName: string,
  channel: 'simulator' | 'meta_cloud' | 'evolution' | 'baileys',
): ChatSession {
  const cleanPhone = normalizePhoneDigits(phone) || phone;
  const sessionId = channel === 'simulator' ? 'sim_default' : `${channel}_${cleanPhone}`;
  let found = sessions.find((s) => s.id === sessionId);
  if (!found) {
    found = {
      id: sessionId,
      contactName: contactName || `WhatsApp ${cleanPhone.slice(-4)}`,
      phone: cleanPhone,
      channel,
      botPaused: false,
      unreadCount: 0,
      updatedAt: new Date().toISOString(),
      messages: [],
    };
    sessions.unshift(found);
  }
  return found;
}

function disablePreviousButtons(session: ChatSession, clickedButtonId?: string): void {
  if (!clickedButtonId) return;
  for (let i = session.messages.length - 1; i >= 0; i--) {
    const m = session.messages[i];
    if (m.direction !== 'out') continue;
    const hasBtn = m.buttons?.some((b) => b.id === clickedButtonId);
    const hasRow = m.listSections?.some((sec) => sec.rows.some((r) => r.id === clickedButtonId));
    if (hasBtn || hasRow) {
      m.clickedButtonId = clickedButtonId;
      m.buttonsDisabled = true;
      break;
    }
  }
}

async function handleInboundAutomation(
  event: IncomingNormalizedEvent,
  options?: { dispatchExternal?: boolean },
) {
  const store = readStore();
  const eff = getEffectiveCredentials(store);
  const session = getOrCreateSession(store.sessions, event.phone, event.contactName, event.channel);

  const selectedId = event.buttonReplyId || event.listReplyId;
  if (selectedId) {
    disablePreviousButtons(session, selectedId);
  }

  const result = processIncomingEvent({
    session,
    flows: store.flows,
    event,
    businessDisplayName: store.businessProfile.displayName,
  });

  // Update inbound message & outbound queue
  session.messages.push(result.inboundMessage);
  Object.assign(session, result.updatedSessionPatch);

  let anySentReal = false;
  let anyFailed = false;

  const canSendRealMeta =
    options?.dispatchExternal !== false &&
    event.channel === 'meta_cloud' &&
    eff.autoReplyEnabled &&
    Boolean(eff.accessToken && eff.phoneNumberId);

  for (const outMsg of result.outboundMessages) {
    if (canSendRealMeta && outMsg.metaPayload) {
      const sendRes = await sendMetaCloudMessage({
        graphVersion: eff.graphVersion,
        phoneNumberId: eff.phoneNumberId,
        accessToken: eff.accessToken,
        payload: outMsg.metaPayload,
      });

      outMsg.status = sendRes.ok ? 'sent' : 'failed';
      if (!sendRes.ok) {
        outMsg.errorMessage = sendRes.errorMessage;
        anyFailed = true;
      } else {
        anySentReal = true;
      }

      appendLog(store, {
        direction: 'outbound',
        channel: 'meta_cloud',
        phone: session.phone,
        contactName: session.contactName,
        eventType: outMsg.kind,
        status: sendRes.ok ? 'delivered' : 'failed',
        summary: sendRes.ok
          ? `Enviado "${outMsg.kind}" no WhatsApp real (${outMsg.body.slice(0, 48)})`
          : `Falha ao enviar "${outMsg.kind}": ${sendRes.errorMessage}`,
        httpStatus: sendRes.httpStatus,
        errorMessage: sendRes.errorMessage,
        payload: outMsg.metaPayload,
      });
    } else {
      appendLog(store, {
        direction: 'outbound',
        channel: event.channel,
        phone: session.phone,
        contactName: session.contactName,
        eventType: outMsg.kind,
        status: 'simulated',
        summary: `Automação preparada (${outMsg.kind}): ${outMsg.body.slice(0, 52)}`,
        payload: outMsg.metaPayload,
      });
    }
    session.messages.push(outMsg);
  }

  appendLog(store, {
    direction: 'inbound',
    channel: event.channel,
    phone: session.phone,
    contactName: session.contactName,
    eventType: event.buttonReplyId ? 'button_reply' : event.listReplyId ? 'list_reply' : 'text',
    status: result.outboundMessages.length > 0 ? (anyFailed ? 'failed' : anySentReal ? 'delivered' : 'simulated') : 'ignored',
    summary: event.buttonReplyTitle
      ? `Clicou no botão "${event.buttonReplyTitle}"`
      : event.listReplyTitle
        ? `Selecionou "${event.listReplyTitle}"`
        : `Mensagem recebida: "${event.text.slice(0, 60)}"`,
    payload: event.rawPayload,
  });

  if (event.channel !== 'simulator') {
    store.connectionMeta.lastWebhookAt = new Date().toISOString();
  }
  if (anySentReal) {
    store.connectionMeta.lastSentAt = new Date().toISOString();
  }

  saveStore(store);
  return { session, result };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    express.json({
      limit: '2mb',
      verify: (req: RawBodyRequest, _res, buf) => {
        req.rawBody = buf;
      },
    }),
  );

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  // Connect live direct WhatsApp (pairing code / QR) messages to the exact same flow engine
  baileysManager.setDiagnosticHandler((summary, errorMessage) => {
    const store = readStore();
    appendLog(store, {
      direction: 'inbound',
      channel: 'baileys',
      phone: '-',
      contactName: 'Sistema',
      eventType: 'error',
      status: 'failed',
      summary,
      errorMessage,
    });
    saveStore(store);
  });

  baileysManager.setIncomingHandler(async (event, replyJid) => {
    const store = readStore();
    const session = getOrCreateSession(store.sessions, event.phone, event.contactName, 'baileys');

    const selectedId = event.buttonReplyId || event.listReplyId;
    if (selectedId) {
      disablePreviousButtons(session, selectedId);
    }

    const result = processIncomingEvent({
      session,
      flows: store.flows,
      event,
      businessDisplayName: store.businessProfile.displayName,
    });

    session.messages.push(result.inboundMessage);
    Object.assign(session, result.updatedSessionPatch);

    let sentCount = 0;
    let failedCount = 0;

    for (const outMsg of result.outboundMessages) {
      const sendRes = await baileysManager.sendChatMessage(replyJid, outMsg);
      outMsg.status = sendRes.ok ? 'sent' : 'failed';
      if (!sendRes.ok) {
        outMsg.errorMessage = sendRes.errorMessage;
        failedCount += 1;
      } else {
        sentCount += 1;
      }
      session.messages.push(outMsg);
      appendLog(store, {
        direction: 'outbound',
        channel: 'baileys',
        phone: session.phone,
        contactName: session.contactName,
        eventType: `${outMsg.kind}_${sendRes.modeUsed}`,
        status: sendRes.ok ? 'delivered' : 'failed',
        summary: sendRes.ok
          ? `Respondido automaticamente (${sendRes.modeUsed === 'native_buttons' ? 'botões' : 'texto numerado'})`
          : `Falha no envio: ${sendRes.errorMessage}`,
        errorMessage: sendRes.errorMessage,
        payload: outMsg.metaPayload,
      });
    }

    appendLog(store, {
      direction: 'inbound',
      channel: 'baileys',
      phone: session.phone,
      contactName: session.contactName,
      eventType: event.buttonReplyId ? 'button_reply' : event.listReplyId ? 'list_reply' : 'text',
      status: sentCount > 0 ? 'delivered' : failedCount > 0 ? 'failed' : 'ignored',
      summary: event.buttonReplyTitle
        ? `Clicou em "${event.buttonReplyTitle}"`
        : `Recebeu "${event.text.slice(0, 60)}"`,
    });

    saveStore(store);
  });

  // Restore persisted direct WhatsApp preferences before reconnecting
  const bootStore = readStore();
  baileysManager.setPreferences({
    deliveryMode: bootStore.connectionMeta.directDeliveryMode ?? 'native_buttons',
    autoReplyEnabled:
      typeof bootStore.connectionMeta.directAutoReplyEnabled === 'boolean'
        ? bootStore.connectionMeta.directAutoReplyEnabled
        : true,
  });

  baileysManager.setAckHandler((messageId, status) => {
    if (status === 'error') {
      const store = readStore();
      appendLog(store, {
        direction: 'outbound',
        channel: 'baileys',
        phone: '-',
        contactName: 'WhatsApp',
        eventType: 'ack_error',
        status: 'failed',
        summary: `WhatsApp recusou entrega da mensagem (${messageId.slice(-6)})`,
      });
      saveStore(store);
    }
  });

  // Restore saved WhatsApp session silently on boot if present
  void baileysManager.autoRestoreIfSaved();

  app.get('/api/bootstrap', (_req, res) => {
    const store = readStore();
    res.json({
      flows: store.flows,
      businessProfile: store.businessProfile,
      sessions: store.sessions,
      logs: store.logs.slice(0, 80),
      connection: getPublicConnectionSettings(store),
      directStatus: baileysManager.getStatus(),
      templates: TEMPLATE_LIBRARY,
      appUrl: process.env.APP_URL || '',
    });
  });

  // Direct WhatsApp Connection (Pairing Code for mobile + QR Code for desktop)
  app.get('/api/whatsapp/direct/status', (_req, res) => {
    res.json({ directStatus: baileysManager.getStatus() });
  });

  app.post('/api/whatsapp/direct/pair', async (req, res) => {
    const { phone } = req.body as { phone?: string };
    try {
      const directStatus = await baileysManager.connectWithPairingCode(phone || '');
      res.json({ directStatus });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Não foi possível gerar o código de conexão.',
        directStatus: baileysManager.getStatus(),
      });
    }
  });

  app.post('/api/whatsapp/direct/qr', async (_req, res) => {
    try {
      const directStatus = await baileysManager.connectWithQr();
      res.json({ directStatus });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Não foi possível gerar o QR Code.',
        directStatus: baileysManager.getStatus(),
      });
    }
  });

  app.post('/api/whatsapp/direct/disconnect', async (_req, res) => {
    const directStatus = await baileysManager.disconnect();
    res.json({ directStatus });
  });

  app.patch('/api/whatsapp/direct/preferences', (req, res) => {
    const { deliveryMode, autoReplyEnabled } = req.body as {
      deliveryMode?: 'native_buttons' | 'text_numbered';
      autoReplyEnabled?: boolean;
    };
    const store = readStore();
    if (deliveryMode === 'native_buttons' || deliveryMode === 'text_numbered') {
      store.connectionMeta.directDeliveryMode = deliveryMode;
    }
    if (typeof autoReplyEnabled === 'boolean') {
      store.connectionMeta.directAutoReplyEnabled = autoReplyEnabled;
    }
    saveStore(store);
    const directStatus = baileysManager.setPreferences({ deliveryMode, autoReplyEnabled });
    res.json({ directStatus });
  });

  app.get('/api/whatsapp/direct/resolve-check', async (req, res) => {
    const phone = String(req.query.phone || '');
    if (!phone.trim()) {
      res.status(400).json({ error: 'Informe o número com DDD.' });
      return;
    }
    const result = await baileysManager.checkNumberExists(phone);
    res.json(result);
  });

  app.post('/api/whatsapp/direct/test-send', async (req, res) => {
    const store = readStore();
    const { toPhone, flowId } = req.body as { toPhone?: string; flowId?: string };
    const cleanPhone = normalizePhoneDigits(toPhone || '');
    if (cleanPhone.length < 10) {
      res.status(400).json({ error: 'Informe o número com DDD para enviar o teste.' });
      return;
    }

    const flow = store.flows.find((f) => f.id === flowId) || store.flows[0];
    const step = flow.steps.find((s) => s.id === flow.entryStepId) || flow.steps[0];
    const testMsg = {
      id: `direct_test_${Date.now()}`,
      direction: 'out' as const,
      timestamp: formatClockTime(),
      kind: step.kind,
      header: step.header,
      body: step.body,
      footer: step.footer,
      buttons: step.buttons,
      ctaUrl: step.ctaUrl,
      listButtonLabel: step.listButtonLabel,
      listSections: step.listSections,
      status: 'sent' as const,
      source: 'baileys' as const,
    };

    const result = await baileysManager.sendChatMessage(cleanPhone, testMsg);
    const displayPhone = result.resolvedPhone || cleanPhone;
    appendLog(store, {
      direction: 'outbound',
      channel: 'baileys',
      phone: displayPhone,
      contactName: `Teste ${displayPhone.slice(-4)}`,
      eventType: `test_${step.kind}`,
      status: result.ok ? 'delivered' : 'failed',
      summary: result.ok
        ? `Teste enviado para +${displayPhone} (${result.modeUsed === 'native_buttons' ? 'botões' : 'opções numeradas'}${result.adjustedFrom9thDigit ? ' · dígito 9 ajustado' : ''})`
        : `Falha no teste: ${result.errorMessage}`,
      errorMessage: result.errorMessage,
    });
    saveStore(store);

    if (!result.ok) {
      res.status(400).json({ error: result.errorMessage });
      return;
    }
    res.json({
      ok: true,
      modeUsed: result.modeUsed,
      resolvedPhone: result.resolvedPhone,
      adjustedFrom9thDigit: Boolean(result.adjustedFrom9thDigit),
      directStatus: baileysManager.getStatus(),
      logs: store.logs.slice(0, 80),
    });
  });

  // Flows CRUD
  app.get('/api/flows', (_req, res) => {
    const store = readStore();
    res.json({ flows: store.flows });
  });

  app.post('/api/flows', (req, res) => {
    const store = readStore();
    const incoming = req.body as Partial<AutomationFlow>;
    if (!incoming || typeof incoming.name !== 'string' || !incoming.name.trim()) {
      res.status(400).json({ error: 'Informe um nome para o fluxo.' });
      return;
    }

    const newFlow: AutomationFlow = {
      id: incoming.id?.trim() || `flow_${Date.now()}`,
      name: incoming.name.trim().slice(0, 80),
      description: (incoming.description ?? '').trim().slice(0, 240),
      active: Boolean(incoming.active ?? false),
      triggerMode:
        incoming.triggerMode === 'keyword' || incoming.triggerMode === 'first_message'
          ? incoming.triggerMode
          : 'any',
      keywords: Array.isArray(incoming.keywords)
        ? incoming.keywords.map((k) => String(k).trim()).filter(Boolean)
        : [],
      entryStepId: incoming.entryStepId || incoming.steps?.[0]?.id || 'step_1',
      steps: Array.isArray(incoming.steps) && incoming.steps.length > 0
        ? incoming.steps
        : [
            {
              id: 'step_1',
              name: 'Boas-vindas',
              kind: 'reply_buttons',
              body: 'Olá! Como posso te ajudar hoje?',
              buttons: [
                { id: 'btn_1', title: 'Ver opções' },
                { id: 'btn_2', title: 'Falar com equipe' },
              ],
            },
          ],
      updatedAt: new Date().toISOString(),
    };

    const issues = validateFlow(newFlow);
    const errors = issues.filter((i) => i.severity === 'error');
    if (errors.length > 0) {
      res.status(400).json({ error: errors[0].message, issues });
      return;
    }

    store.flows.unshift(newFlow);
    saveStore(store);
    res.status(201).json({ flow: newFlow, flows: store.flows });
  });

  app.put('/api/flows/:id', (req, res) => {
    const store = readStore();
    const id = req.params.id;
    const index = store.flows.findIndex((f) => f.id === id);
    if (index === -1) {
      res.status(404).json({ error: 'Fluxo não encontrado.' });
      return;
    }

    const incoming = req.body as AutomationFlow;
    const updated: AutomationFlow = {
      ...store.flows[index],
      ...incoming,
      id,
      updatedAt: new Date().toISOString(),
    };

    // Sanitize CTA URLs
    updated.steps = (updated.steps ?? []).map((step) => {
      if (step.kind === 'cta_url' && step.ctaUrl?.url && !isSafeHttpUrl(step.ctaUrl.url)) {
        return step;
      }
      return step;
    });

    const issues = validateFlow(updated);
    const errors = issues.filter((i) => i.severity === 'error');
    if (errors.length > 0) {
      res.status(400).json({ error: errors[0].message, issues });
      return;
    }

    // Keep only one catch-all ('any') flow active at a time so switching conversations always works deterministically
    if (updated.active && updated.triggerMode === 'any') {
      const deactivatedIds = new Set<string>();
      store.flows = store.flows.map((f) => {
        if (f.id !== id && f.triggerMode === 'any') {
          deactivatedIds.add(f.id);
          return { ...f, active: false };
        }
        return f;
      });
      // Move newly activated flow to the front and reset stale sessions pointing to deactivated flows
      store.flows[index] = updated;
      store.flows = [updated, ...store.flows.filter((f) => f.id !== id)];
      for (const s of store.sessions) {
        if (s.activeFlowId && deactivatedIds.has(s.activeFlowId)) {
          s.activeFlowId = updated.id;
          s.pinnedFlowId = undefined;
          s.lastStepId = undefined;
        }
      }
      saveStore(store);
      res.json({
        flow: updated,
        flows: store.flows,
        sessions: store.sessions,
        warnings: issues.filter((i) => i.severity === 'warning'),
      });
      return;
    }

    store.flows[index] = updated;
    saveStore(store);
    res.json({
      flow: updated,
      flows: store.flows,
      sessions: store.sessions,
      warnings: issues.filter((i) => i.severity === 'warning'),
    });
  });

  app.post('/api/flows/:id/activate', (req, res) => {
    const store = readStore();
    const id = req.params.id;
    const target = store.flows.find((f) => f.id === id);
    if (!target) {
      res.status(404).json({ error: 'Fluxo não encontrado.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const deactivatedIds = new Set<string>();
    store.flows = store.flows.map((f) => {
      if (f.id === id) {
        return { ...f, active: true, updatedAt: nowIso };
      }
      if (target.triggerMode === 'any' && f.triggerMode === 'any') {
        deactivatedIds.add(f.id);
        return { ...f, active: false };
      }
      return f;
    });

    // Move activated flow to the front so it takes priority
    const activated = store.flows.find((f) => f.id === id)!;
    store.flows = [activated, ...store.flows.filter((f) => f.id !== id)];

    // Reset existing sessions that were stuck on a deactivated catch-all flow
    for (const s of store.sessions) {
      if (!s.activeFlowId || deactivatedIds.has(s.activeFlowId) || target.triggerMode === 'any') {
        s.activeFlowId = activated.id;
        s.pinnedFlowId = undefined;
        s.lastStepId = undefined;
      }
    }

    saveStore(store);
    res.json({ flow: activated, flows: store.flows, sessions: store.sessions });
  });

  app.delete('/api/flows/:id', (req, res) => {
    const store = readStore();
    if (store.flows.length <= 1) {
      res.status(400).json({ error: 'Mantenha pelo menos um fluxo ativo na plataforma.' });
      return;
    }
    store.flows = store.flows.filter((f) => f.id !== req.params.id);
    saveStore(store);
    res.json({ flows: store.flows });
  });

  app.post('/api/templates/apply', (req, res) => {
    const store = readStore();
    const { templateId } = req.body as { templateId?: string };
    const tpl = TEMPLATE_LIBRARY.find((t) => t.id === templateId);
    if (!tpl) {
      res.status(404).json({ error: 'Modelo não encontrado.' });
      return;
    }
    const copy: AutomationFlow = {
      ...structuredClone(tpl.flow),
      id: `flow_${Date.now()}`,
      name: `${tpl.flow.name.replace(/ \(.*\)$/, '')} (cópia)`,
      active: true,
      updatedAt: new Date().toISOString(),
    };
    store.flows.unshift(copy);
    saveStore(store);
    res.status(201).json({ flow: copy, flows: store.flows });
  });

  // Business Profile
  app.put('/api/profile', (req, res) => {
    const store = readStore();
    const incoming = req.body as Partial<BusinessProfile>;
    store.businessProfile = {
      ...store.businessProfile,
      ...(typeof incoming.displayName === 'string' && incoming.displayName.trim()
        ? { displayName: incoming.displayName.trim().slice(0, 48) }
        : {}),
      ...(typeof incoming.phoneDisplay === 'string'
        ? { phoneDisplay: incoming.phoneDisplay.trim().slice(0, 28) }
        : {}),
      ...(typeof incoming.verified === 'boolean' ? { verified: incoming.verified } : {}),
      ...(typeof incoming.brandColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(incoming.brandColor)
        ? { brandColor: incoming.brandColor }
        : {}),
      ...(typeof incoming.brandInitials === 'string'
        ? { brandInitials: incoming.brandInitials.trim().slice(0, 2).toUpperCase() || 'ML' }
        : {}),
      ...(typeof incoming.responseDelayMs === 'number'
        ? { responseDelayMs: Math.min(2000, Math.max(0, Math.round(incoming.responseDelayMs))) }
        : {}),
    };
    saveStore(store);
    res.json({ businessProfile: store.businessProfile });
  });

  // Simulator endpoints (run exact same engine as real webhook)
  app.post('/api/simulate', (req, res) => {
    const store = readStore();
    const {
      text,
      buttonReplyId,
      buttonReplyTitle,
      listReplyId,
      listReplyTitle,
      preferredFlowId,
    } = req.body as {
      text?: string;
      buttonReplyId?: string;
      buttonReplyTitle?: string;
      listReplyId?: string;
      listReplyTitle?: string;
      preferredFlowId?: string;
    };

    if (!text?.trim() && !buttonReplyId && !listReplyId) {
      res.status(400).json({ error: 'Digite uma mensagem ou clique em um botão para simular.' });
      return;
    }

    const session = getOrCreateSession(
      store.sessions,
      '62993059765',
      'Cliente Teste',
      'simulator',
    );
    const selectedId = buttonReplyId || listReplyId;
    if (selectedId) {
      disablePreviousButtons(session, selectedId);
    }

    const result = processIncomingEvent({
      session,
      flows: store.flows,
      businessDisplayName: store.businessProfile.displayName,
      preferredFlowId,
      event: {
        channel: 'simulator',
        phone: session.phone,
        contactName: session.contactName,
        text: text?.trim() || '',
        buttonReplyId,
        buttonReplyTitle,
        listReplyId,
        listReplyTitle,
      },
    });

    session.messages.push(result.inboundMessage);
    for (const outMsg of result.outboundMessages) {
      session.messages.push(outMsg);
    }
    Object.assign(session, result.updatedSessionPatch);

    appendLog(store, {
      direction: 'inbound',
      channel: 'simulator',
      phone: session.phone,
      contactName: session.contactName,
      eventType: buttonReplyId ? 'button_reply' : listReplyId ? 'list_reply' : 'text',
      status: result.outboundMessages.length > 0 ? 'simulated' : 'ignored',
      summary: buttonReplyTitle
        ? `Simulou clique em "${buttonReplyTitle}" (${result.outboundMessages.length} resposta(s))`
        : listReplyTitle
          ? `Simulou seleção "${listReplyTitle}"`
          : `Simulou mensagem "${(text ?? '').slice(0, 48)}"`,
      payload: result.outboundMessages[0]?.metaPayload,
    });

    saveStore(store);
    res.json({
      session,
      inboundMessage: result.inboundMessage,
      outboundMessages: result.outboundMessages,
      matchedFlowId: result.matchedFlow?.id,
      logs: store.logs.slice(0, 80),
    });
  });

  app.post('/api/simulate/reset', (_req, res) => {
    const store = readStore();
    const idx = store.sessions.findIndex((s) => s.id === 'sim_default');
    const fresh = structuredClone(INITIAL_SIMULATOR_SESSION);
    fresh.updatedAt = new Date().toISOString();
    if (idx === -1) store.sessions.unshift(fresh);
    else store.sessions[idx] = fresh;
    saveStore(store);
    res.json({ session: fresh });
  });

  // Sessions / Inbox
  app.get('/api/sessions', (_req, res) => {
    const store = readStore();
    res.json({ sessions: store.sessions });
  });

  app.post('/api/sessions/open', async (req, res) => {
    const store = readStore();
    const eff = getEffectiveCredentials(store);
    const { phone, contactName } = req.body as { phone?: string; contactName?: string };
    const cleanInput = normalizePhoneDigits(phone || '');
    if (cleanInput.length < 10) {
      res.status(400).json({ error: 'Informe um número de WhatsApp válido com DDD.' });
      return;
    }

    const directStatus = baileysManager.getStatus();
    let resolvedPhone = cleanInput;
    let adjustedFrom9thDigit = false;
    let channel: 'baileys' | 'meta_cloud' | 'simulator' = 'simulator';

    if (directStatus.state === 'connected') {
      channel = 'baileys';
      const check = await baileysManager.checkNumberExists(cleanInput);
      if (check.exists && check.resolvedPhone) {
        adjustedFrom9thDigit = check.resolvedPhone !== check.inputPhone;
        resolvedPhone = check.resolvedPhone;
      } else {
        resolvedPhone = check.inputPhone || cleanInput;
      }
    } else if (eff.accessToken && eff.phoneNumberId) {
      channel = 'meta_cloud';
    }

    const session = getOrCreateSession(
      store.sessions,
      resolvedPhone,
      (contactName || '').trim() || `WhatsApp ${resolvedPhone.slice(-4)}`,
      channel,
    );
    const activeFlow = store.flows.find((f) => f.active) || store.flows[0];
    if (!session.activeFlowId && activeFlow) {
      session.activeFlowId = activeFlow.id;
    }
    session.updatedAt = new Date().toISOString();
    saveStore(store);

    res.json({
      session,
      sessions: store.sessions,
      resolvedPhone,
      adjustedFrom9thDigit,
    });
  });

  app.post('/api/sessions/:id/send-flow', async (req, res) => {
    const store = readStore();
    const eff = getEffectiveCredentials(store);
    const session = store.sessions.find((s) => s.id === req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Conversa não encontrada.' });
      return;
    }

    const { flowId, stepId, onlySetFlow } = req.body as {
      flowId?: string;
      stepId?: string;
      onlySetFlow?: boolean;
    };
    const flow = store.flows.find((f) => f.id === flowId) || store.flows.find((f) => f.active) || store.flows[0];
    if (!flow) {
      res.status(404).json({ error: 'Fluxo não encontrado.' });
      return;
    }

    // Bind this specific conversation to the chosen flow
    session.activeFlowId = flow.id;
    session.pinnedFlowId = flow.id;
    session.botPaused = false;

    if (onlySetFlow) {
      session.lastStepId = undefined;
      session.updatedAt = new Date().toISOString();
      saveStore(store);
      res.json({ session, sessions: store.sessions, sentCount: 0, logs: store.logs.slice(0, 80) });
      return;
    }

    const startId = stepId || flow.entryStepId || flow.steps[0]?.id;
    const stepsToSend = resolveStepChain(flow, startId);
    if (stepsToSend.length === 0) {
      res.status(400).json({ error: 'Este fluxo ainda não tem mensagens configuradas.' });
      return;
    }

    let protocolNumber = session.protocolNumber;
    let sentCount = 0;
    let failedCount = 0;
    let lastError: string | undefined;
    let modeUsed: 'native_buttons' | 'text_numbered' | 'meta_cloud' | 'simulator' = 'simulator';
    let lastResolvedPhone = session.phone;

    const sendViaBaileys = session.channel === 'baileys';

    for (const step of stepsToSend) {
      if (step.generateProtocol || (!protocolNumber && step.body.includes('{{protocolo}}'))) {
        protocolNumber = generateProtocolNumber();
        session.protocolNumber = protocolNumber;
      }

      const vars = {
        nome: session.contactName,
        telefone: session.phone,
        protocolo: protocolNumber || generateProtocolNumber(),
      };
      const resolvedBody = interpolateVariables(step.body, vars);
      const resolvedHeader = step.header ? interpolateVariables(step.header, vars) : undefined;
      const resolvedFooter = step.footer ? interpolateVariables(step.footer, vars) : undefined;
      const metaPayload = buildMetaPayload(session.phone, step, resolvedBody, resolvedHeader, resolvedFooter);

      let status: 'sent' | 'simulated' | 'failed' = 'simulated';
      let errorMessage: string | undefined;

      const outMsg: ChatMessage = {
        id: `flow_out_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        direction: 'out',
        timestamp: formatClockTime(),
        kind: step.kind,
        header: resolvedHeader,
        body: resolvedBody,
        footer: resolvedFooter,
        buttons: step.buttons,
        ctaUrl: step.ctaUrl,
        listButtonLabel: step.listButtonLabel,
        listSections: step.listSections,
        status,
        metaPayload,
        stepId: step.id,
        source: sendViaBaileys ? 'baileys' : session.channel === 'meta_cloud' ? 'meta_cloud' : 'manual',
        errorMessage,
      };

      if (sendViaBaileys) {
        const sendRes = await baileysManager.sendChatMessage(session.phone, outMsg);
        status = sendRes.ok ? 'sent' : 'failed';
        errorMessage = sendRes.errorMessage;
        modeUsed = sendRes.modeUsed;
        if (sendRes.resolvedPhone) lastResolvedPhone = sendRes.resolvedPhone;
        if (sendRes.ok) sentCount += 1;
        else {
          failedCount += 1;
          lastError = sendRes.errorMessage;
        }
        appendLog(store, {
          direction: 'outbound',
          channel: 'baileys',
          phone: lastResolvedPhone,
          contactName: session.contactName,
          eventType: `direct_flow_${step.kind}`,
          status: sendRes.ok ? 'delivered' : 'failed',
          summary: sendRes.ok
            ? `Fluxo "${flow.name}" enviado para +${lastResolvedPhone} (${step.name})`
            : `Falha ao enviar fluxo: ${sendRes.errorMessage}`,
          errorMessage: sendRes.errorMessage,
          payload: metaPayload,
        });
      } else if (session.channel === 'meta_cloud' && eff.accessToken && eff.phoneNumberId) {
        const sendRes = await sendMetaCloudMessage({
          graphVersion: eff.graphVersion,
          phoneNumberId: eff.phoneNumberId,
          accessToken: eff.accessToken,
          payload: metaPayload,
        });
        status = sendRes.ok ? 'sent' : 'failed';
        errorMessage = sendRes.errorMessage;
        modeUsed = 'meta_cloud';
        if (sendRes.ok) sentCount += 1;
        else {
          failedCount += 1;
          lastError = sendRes.errorMessage;
        }
        appendLog(store, {
          direction: 'outbound',
          channel: 'meta_cloud',
          phone: session.phone,
          contactName: session.contactName,
          eventType: `direct_flow_${step.kind}`,
          status: sendRes.ok ? 'delivered' : 'failed',
          summary: sendRes.ok
            ? `Fluxo "${flow.name}" enviado (${step.name})`
            : `Falha ao enviar fluxo: ${sendRes.errorMessage}`,
          httpStatus: sendRes.httpStatus,
          errorMessage: sendRes.errorMessage,
          payload: metaPayload,
        });
      } else {
        sentCount += 1;
        modeUsed = 'simulator';
        appendLog(store, {
          direction: 'outbound',
          channel: session.channel,
          phone: session.phone,
          contactName: session.contactName,
          eventType: `direct_flow_${step.kind}`,
          status: 'simulated',
          summary: `Fluxo "${flow.name}" disparado na conversa (${step.name})`,
          payload: metaPayload,
        });
      }

      outMsg.status = status;
      outMsg.errorMessage = errorMessage;
      session.messages.push(outMsg);
      session.lastStepId = step.id;
    }

    session.updatedAt = new Date().toISOString();
    saveStore(store);

    if (sentCount === 0 && failedCount > 0) {
      res.status(400).json({ error: lastError || 'Não foi possível enviar o fluxo para este número.' });
      return;
    }

    res.json({
      ok: true,
      session,
      sessions: store.sessions,
      sentCount,
      modeUsed,
      resolvedPhone: lastResolvedPhone,
      directStatus: baileysManager.getStatus(),
      logs: store.logs.slice(0, 80),
    });
  });

  app.patch('/api/sessions/:id', (req, res) => {
    const store = readStore();
    const session = store.sessions.find((s) => s.id === req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Conversa não encontrada.' });
      return;
    }
    const { botPaused, unreadCount } = req.body as { botPaused?: boolean; unreadCount?: number };
    if (typeof botPaused === 'boolean') session.botPaused = botPaused;
    if (typeof unreadCount === 'number' && unreadCount >= 0) session.unreadCount = Math.floor(unreadCount);
    saveStore(store);
    res.json({ session });
  });

  app.post('/api/sessions/:id/manual', async (req, res) => {
    const store = readStore();
    const session = store.sessions.find((s) => s.id === req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Conversa não encontrada.' });
      return;
    }
    const { text, stepId } = req.body as { text?: string; stepId?: string };
    const eff = getEffectiveCredentials(store);

    let outPayload: Record<string, unknown>;
    let bodyText = (text ?? '').trim();
    let kind: 'text' | 'reply_buttons' | 'cta_url' | 'list' = 'text';
    let stepRef = undefined;
    let stepOwnerFlowId: string | undefined;

    if (stepId) {
      for (const f of store.flows) {
        const s = f.steps.find((st) => st.id === stepId);
        if (s) {
          stepRef = s;
          stepOwnerFlowId = f.id;
          kind = s.kind;
          bodyText = interpolateVariables(s.body, {
            nome: session.contactName,
            telefone: session.phone,
            protocolo: session.protocolNumber || generateProtocolNumber(),
          });
          break;
        }
      }
    }

    if (!bodyText) {
      res.status(400).json({ error: 'Digite uma mensagem ou escolha um bloco com botões.' });
      return;
    }

    if (stepRef) {
      outPayload = buildMetaPayload(session.phone, stepRef, bodyText, stepRef.header, stepRef.footer);
    } else {
      outPayload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: normalizePhoneDigits(session.phone),
        type: 'text',
        text: { preview_url: false, body: bodyText },
      };
    }

    let status: 'sent' | 'simulated' | 'failed' = 'simulated';
    let errorMessage: string | undefined;

    if (session.channel === 'baileys') {
      const sendRes = await baileysManager.sendChatMessage(session.phone, {
        id: `manual_${Date.now()}`,
        direction: 'out',
        timestamp: formatClockTime(),
        kind,
        body: bodyText,
        header: stepRef?.header,
        footer: stepRef?.footer,
        buttons: stepRef?.buttons,
        ctaUrl: stepRef?.ctaUrl,
        listButtonLabel: stepRef?.listButtonLabel,
        listSections: stepRef?.listSections,
        status: 'sent',
        source: 'manual',
      });
      status = sendRes.ok ? 'sent' : 'failed';
      errorMessage = sendRes.errorMessage;
      appendLog(store, {
        direction: 'outbound',
        channel: 'baileys',
        phone: sendRes.resolvedPhone || session.phone,
        contactName: session.contactName,
        eventType: `manual_${kind}`,
        status: sendRes.ok ? 'delivered' : 'failed',
        summary: sendRes.ok
          ? `Resposta manual enviada (${kind})`
          : `Falha manual: ${sendRes.errorMessage}`,
        errorMessage: sendRes.errorMessage,
        payload: outPayload,
      });
    } else if (session.channel === 'meta_cloud' && eff.accessToken && eff.phoneNumberId) {
      const sendRes = await sendMetaCloudMessage({
        graphVersion: eff.graphVersion,
        phoneNumberId: eff.phoneNumberId,
        accessToken: eff.accessToken,
        payload: outPayload,
      });
      status = sendRes.ok ? 'sent' : 'failed';
      errorMessage = sendRes.errorMessage;
      appendLog(store, {
        direction: 'outbound',
        channel: 'meta_cloud',
        phone: session.phone,
        contactName: session.contactName,
        eventType: `manual_${kind}`,
        status: sendRes.ok ? 'delivered' : 'failed',
        summary: sendRes.ok ? `Resposta manual enviada (${kind})` : `Falha manual: ${sendRes.errorMessage}`,
        httpStatus: sendRes.httpStatus,
        errorMessage: sendRes.errorMessage,
        payload: outPayload,
      });
    } else {
      appendLog(store, {
        direction: 'outbound',
        channel: session.channel,
        phone: session.phone,
        contactName: session.contactName,
        eventType: `manual_${kind}`,
        status: 'simulated',
        summary: `Resposta manual registrada (${kind})`,
        payload: outPayload,
      });
    }

    const msg = {
      id: `manual_${Date.now()}`,
      direction: 'out' as const,
      timestamp: formatClockTime(),
      kind,
      body: bodyText,
      header: stepRef?.header,
      footer: stepRef?.footer,
      buttons: stepRef?.buttons,
      ctaUrl: stepRef?.ctaUrl,
      listButtonLabel: stepRef?.listButtonLabel,
      listSections: stepRef?.listSections,
      status,
      errorMessage,
      metaPayload: outPayload,
      stepId: stepRef?.id,
      source: 'manual' as const,
    };

    if (stepOwnerFlowId) {
      session.activeFlowId = stepOwnerFlowId;
    }
    if (stepRef) {
      session.lastStepId = stepRef.id;
    }
    session.messages.push(msg);
    session.updatedAt = new Date().toISOString();
    saveStore(store);
    res.json({ session, message: msg });
  });

  // Connection settings (secrets stay in process.env or volatile server memory only)
  app.get('/api/connection', (_req, res) => {
    const store = readStore();
    res.json({ connection: getPublicConnectionSettings(store) });
  });

  app.put('/api/connection', (req, res) => {
    const store = readStore();
    const incoming = req.body as {
      mode?: 'meta_cloud' | 'evolution';
      phoneNumberId?: string;
      wabaId?: string;
      graphVersion?: string;
      verifyToken?: string;
      accessToken?: string;
      appSecret?: string;
      evolutionBaseUrl?: string;
      evolutionInstance?: string;
      evolutionApiKey?: string;
      autoReplyEnabled?: boolean;
    };

    if (incoming.mode === 'meta_cloud' || incoming.mode === 'evolution') {
      store.connectionMeta.mode = incoming.mode;
    }
    if (typeof incoming.phoneNumberId === 'string') {
      store.connectionMeta.phoneNumberId = incoming.phoneNumberId.replace(/\D/g, '').slice(0, 30);
    }
    if (typeof incoming.wabaId === 'string') {
      store.connectionMeta.wabaId = incoming.wabaId.replace(/\D/g, '').slice(0, 30);
    }
    if (typeof incoming.graphVersion === 'string') {
      store.connectionMeta.graphVersion = sanitizeGraphVersion(incoming.graphVersion.trim());
    }
    if (typeof incoming.verifyToken === 'string' && incoming.verifyToken.trim()) {
      store.connectionMeta.verifyToken = incoming.verifyToken.trim().slice(0, 128);
    }
    if (typeof incoming.evolutionBaseUrl === 'string') {
      const trimmed = incoming.evolutionBaseUrl.trim();
      if (trimmed && !isValidEvolutionBaseUrl(trimmed)) {
        res.status(400).json({
          error: 'Informe uma URL pública HTTPS válida para a API externa (endereços internos/localhost não são permitidos).',
        });
        return;
      }
      store.connectionMeta.evolutionBaseUrl = trimmed;
    }
    if (typeof incoming.evolutionInstance === 'string') {
      store.connectionMeta.evolutionInstance = incoming.evolutionInstance.trim().slice(0, 64);
    }
    if (typeof incoming.autoReplyEnabled === 'boolean') {
      store.connectionMeta.autoReplyEnabled = incoming.autoReplyEnabled;
    }

    // Secrets are kept strictly in volatile process memory (never written to disk)
    if (typeof incoming.accessToken === 'string' && incoming.accessToken.trim()) {
      setRuntimeSecrets({ accessToken: incoming.accessToken });
    }
    if (typeof incoming.appSecret === 'string' && incoming.appSecret.trim()) {
      setRuntimeSecrets({ appSecret: incoming.appSecret });
    }
    if (typeof incoming.evolutionApiKey === 'string' && incoming.evolutionApiKey.trim()) {
      setRuntimeSecrets({ evolutionApiKey: incoming.evolutionApiKey });
    }

    saveStore(store);
    res.json({ connection: getPublicConnectionSettings(store) });
  });

  // Real test send via Meta WhatsApp Cloud API
  app.post('/api/whatsapp/test-send', async (req, res) => {
    const store = readStore();
    const eff = getEffectiveCredentials(store);
    const { toPhone, flowId, stepId } = req.body as {
      toPhone?: string;
      flowId?: string;
      stepId?: string;
    };

    const cleanTo = normalizePhoneDigits(toPhone ?? '');
    if (cleanTo.length < 10) {
      res.status(400).json({ error: 'Informe um número completo com DDI e DDD (ex: 5562999999999).' });
      return;
    }

    const flow = store.flows.find((f) => f.id === flowId) || store.flows[0];
    const step = flow.steps.find((s) => s.id === stepId) || flow.steps[0];
    const payload = buildMetaPayload(cleanTo, step, step.body, step.header, step.footer);

    if (!eff.accessToken || !eff.phoneNumberId) {
      res.status(400).json({
        error: 'Configure o Phone Number ID e o Access Token da Meta Cloud API para disparar no WhatsApp real.',
        payload,
      });
      return;
    }

    const result = await sendMetaCloudMessage({
      graphVersion: eff.graphVersion,
      phoneNumberId: eff.phoneNumberId,
      accessToken: eff.accessToken,
      payload,
    });

    appendLog(store, {
      direction: 'outbound',
      channel: 'meta_cloud',
      phone: cleanTo,
      contactName: `Teste ${cleanTo.slice(-4)}`,
      eventType: `test_${step.kind}`,
      status: result.ok ? 'delivered' : 'failed',
      summary: result.ok
        ? `Teste real enviado (${step.name})`
        : `Falha no teste real: ${result.errorMessage}`,
      httpStatus: result.httpStatus,
      errorMessage: result.errorMessage,
      payload,
    });

    if (result.ok) {
      store.connectionMeta.lastSentAt = new Date().toISOString();
    }
    saveStore(store);

    if (!result.ok) {
      res.status(result.httpStatus >= 400 ? result.httpStatus : 502).json({
        ok: false,
        error: result.errorMessage,
        payload,
      });
      return;
    }

    res.json({ ok: true, messageId: result.messageId, payload, logs: store.logs.slice(0, 80) });
  });

  // Simulated local test hitting the real webhook ingestion flow
  app.post('/api/webhook/test-local', async (req, res) => {
    const { phone, contactName, text } = req.body as {
      phone?: string;
      contactName?: string;
      text?: string;
    };
    const cleanPhone = normalizePhoneDigits(phone || '5511988887777') || '5511988887777';
    const fakeMetaBody = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                contacts: [{ wa_id: cleanPhone, profile: { name: contactName || 'Contato Webhook' } }],
                messages: [
                  {
                    id: `wamid.test_${Date.now()}`,
                    from: cleanPhone,
                    type: 'text',
                    text: { body: text?.trim() || 'Oi' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    const events = parseIncomingMetaWebhook(fakeMetaBody);
    const outputs = [];
    for (const ev of events) {
      outputs.push(await handleInboundAutomation(ev, { dispatchExternal: false }));
    }
    const store = readStore();
    res.json({
      ok: true,
      processed: outputs.length,
      sessions: store.sessions,
      logs: store.logs.slice(0, 80),
    });
  });

  // REAL Meta WhatsApp Cloud API Webhook Verification (GET)
  app.get('/api/webhook/whatsapp', (req, res) => {
    const store = readStore();
    const eff = getEffectiveCredentials(store);
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode === 'subscribe' && token && token === eff.verifyToken) {
      res.status(200).send(String(challenge ?? ''));
      return;
    }
    res.sendStatus(403);
  });

  // REAL Meta WhatsApp Cloud API Webhook Ingestion (POST)
  app.post('/api/webhook/whatsapp', async (req: RawBodyRequest, res: Response) => {
    const store = readStore();
    const eff = getEffectiveCredentials(store);
    const sigHeader = req.header('x-hub-signature-256');

    if (eff.appSecret && !verifyMetaWebhookSignature(req.rawBody, sigHeader, eff.appSecret)) {
      res.status(401).json({ error: 'Assinatura do webhook inválida.' });
      return;
    }

    const events = parseIncomingMetaWebhook(req.body);
    // Respond quickly to Meta to prevent retries, then process sequentially
    res.sendStatus(200);

    for (const ev of events) {
      try {
        await handleInboundAutomation(ev, { dispatchExternal: true });
      } catch (err) {
        appendLog(store, {
          direction: 'inbound',
          channel: 'meta_cloud',
          phone: ev.phone,
          contactName: ev.contactName,
          eventType: 'error',
          status: 'failed',
          summary: err instanceof Error ? err.message : 'Erro ao processar webhook.',
        });
        saveStore(store);
      }
    }
  });

  // Optional Evolution API Webhook Ingestion (POST)
  app.post('/api/webhook/evolution', async (req, res) => {
    const events = parseIncomingEvolutionWebhook(req.body);
    res.status(200).json({ ok: true, received: events.length });
    for (const ev of events) {
      await handleInboundAutomation(ev, { dispatchExternal: false });
    }
  });

  app.get('/api/logs', (_req, res) => {
    const store = readStore();
    res.json({ logs: store.logs.slice(0, 120) });
  });

  // Serve Vite dev middleware in development or static dist in production
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ZapBotão server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

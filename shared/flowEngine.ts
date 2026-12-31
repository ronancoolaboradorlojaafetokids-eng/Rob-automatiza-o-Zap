import type {
  AutomationFlow,
  ChatMessage,
  ChatSession,
  FlowStep,
  FlowValidationIssue,
  IncomingNormalizedEvent,
} from './types';
import {
  formatClockTime,
  generateProtocolNumber,
  interpolateVariables,
  isSafeHttpUrl,
  stripFormattingPreview,
} from './whatsappFormat';

export function normalizeMatchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function normalizePhoneDigits(value: string): string {
  return value.replace(/\D/g, '');
}

/**
 * Returns WhatsApp phone candidates for Brazil (DDI 55), covering both the
 * 13-digit (with extra 9) and 12-digit (legacy without extra 9) JID forms so
 * outbound tests and lookups always hit the active WhatsApp account.
 */
export function getBrazilianPhoneCandidates(raw: string): string[] {
  const digits = normalizePhoneDigits(raw);
  if (!digits) return [];

  let normalized = digits;
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith('55')) {
    normalized = `55${digits}`;
  }

  const candidates: string[] = [normalized];

  // 13 digits: 55 + DD + 9 + 8-digit subscriber -> also try 12-digit form without 9
  if (normalized.length === 13 && normalized.startsWith('55') && normalized[4] === '9') {
    const withoutNine = `${normalized.slice(0, 4)}${normalized.slice(5)}`;
    if (!candidates.includes(withoutNine)) {
      candidates.push(withoutNine);
    }
  } else if (
    normalized.length === 12 &&
    normalized.startsWith('55') &&
    /^[6-9]$/.test(normalized[4])
  ) {
    // 12 digits mobile: 55 + DD + [6-9]XXXXXXX -> also try 13-digit form with 9
    const withNine = `${normalized.slice(0, 4)}9${normalized.slice(4)}`;
    if (!candidates.includes(withNine)) {
      candidates.push(withNine);
    }
  }

  return candidates;
}

export function isSelfChatJid(
  remoteJid: string | null | undefined,
  myPnJid?: string | null,
  myLidJid?: string | null,
): boolean {
  if (!remoteJid) return false;
  const remoteUser = remoteJid.split(':')[0].split('@')[0];
  if (!remoteUser) return false;

  const extractUser = (jid?: string | null) =>
    jid ? jid.split(':')[0].split('@')[0] : '';

  const myPnUser = extractUser(myPnJid);
  const myLidUser = extractUser(myLidJid);

  return (Boolean(myPnUser) && remoteUser === myPnUser) || (Boolean(myLidUser) && remoteUser === myLidUser);
}

export function findMatchingFlow(
  flows: AutomationFlow[],
  incomingText: string,
  isFirstMessage: boolean,
): AutomationFlow | undefined {
  const activeFlows = flows.filter((f) => f.active);
  if (activeFlows.length === 0) return undefined;

  const normalized = normalizeMatchText(incomingText);

  // Priority 1: exact or substring keyword match
  for (const flow of activeFlows) {
    if (flow.triggerMode !== 'keyword') continue;
    for (const rawKeyword of flow.keywords) {
      const kw = normalizeMatchText(rawKeyword);
      if (!kw) continue;
      if (normalized === kw || normalized.includes(kw)) {
        return flow;
      }
    }
  }

  // Priority 2: first_message trigger
  if (isFirstMessage) {
    const firstFlow = activeFlows.find((f) => f.triggerMode === 'first_message');
    if (firstFlow) return firstFlow;
  }

  // Priority 3: catch-all trigger ('any')
  return activeFlows.find((f) => f.triggerMode === 'any');
}

export function buildMetaPayload(
  toPhone: string,
  step: FlowStep,
  resolvedBody: string,
  resolvedHeader?: string,
  resolvedFooter?: string,
): Record<string, unknown> {
  const cleanTo = normalizePhoneDigits(toPhone) || '5511999999999';

  if (step.kind === 'reply_buttons' && step.buttons && step.buttons.length > 0) {
    // Meta Cloud API supports at most three reply buttons and 20 characters per label.
    // Preserve every configured option by falling back to numbered text when needed.
    if (step.buttons.length > 3 || step.buttons.some((btn) => btn.title.trim().length > 20)) {
      const options = step.buttons.map((btn, index) => `${index + 1}. ${btn.title}`).join('\\n');
      return {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanTo,
        type: 'text',
        text: { preview_url: false, body: `${resolvedBody}\\n\\n${options}` },
      };
    }
    const interactive: Record<string, unknown> = {
      type: 'button',
      body: { text: resolvedBody },
      action: {
        buttons: step.buttons.slice(0, 3).map((btn) => ({
          type: 'reply',
          reply: {
            id: btn.id,
            title: btn.title.slice(0, 20),
          },
        })),
      },
    };
    if (resolvedHeader?.trim()) {
      interactive.header = { type: 'text', text: resolvedHeader.trim().slice(0, 60) };
    }
    if (resolvedFooter?.trim()) {
      interactive.footer = { text: resolvedFooter.trim().slice(0, 60) };
    }
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanTo,
      type: 'interactive',
      interactive,
    };
  }

  if (step.kind === 'cta_url' && step.ctaUrl) {
    const safeUrl = isSafeHttpUrl(step.ctaUrl.url) ? step.ctaUrl.url.trim() : 'https://example.com';
    const interactive: Record<string, unknown> = {
      type: 'cta_url',
      body: { text: resolvedBody },
      action: {
        name: 'cta_url',
        parameters: {
          display_text: step.ctaUrl.label.trim().slice(0, 20) || 'Abrir link',
          url: safeUrl,
        },
      },
    };
    if (resolvedHeader?.trim()) {
      interactive.header = { type: 'text', text: resolvedHeader.trim().slice(0, 60) };
    }
    if (resolvedFooter?.trim()) {
      interactive.footer = { text: resolvedFooter.trim().slice(0, 60) };
    }
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanTo,
      type: 'interactive',
      interactive,
    };
  }

  if (step.kind === 'list' && step.listSections && step.listSections.length > 0) {
    const interactive: Record<string, unknown> = {
      type: 'list',
      body: { text: resolvedBody },
      action: {
        button: (step.listButtonLabel?.trim() || 'Ver opções').slice(0, 20),
        sections: step.listSections.slice(0, 10).map((section) => ({
          title: section.title.slice(0, 24),
          rows: section.rows.slice(0, 10).map((row) => ({
            id: row.id,
            title: row.title.slice(0, 24),
            ...(row.description?.trim() ? { description: row.description.trim().slice(0, 72) } : {}),
          })),
        })),
      },
    };
    if (resolvedHeader?.trim()) {
      interactive.header = { type: 'text', text: resolvedHeader.trim().slice(0, 60) };
    }
    if (resolvedFooter?.trim()) {
      interactive.footer = { text: resolvedFooter.trim().slice(0, 60) };
    }
    return {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanTo,
      type: 'interactive',
      interactive,
    };
  }

  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: cleanTo,
    type: 'text',
    text: {
      preview_url: false,
      body: resolvedBody,
    },
  };
}

export function resolveStepChain(
  flow: AutomationFlow,
  startStepId: string,
  maxDepth = 5,
): FlowStep[] {
  const result: FlowStep[] = [];
  const visited = new Set<string>();
  let currentId: string | undefined = startStepId;

  while (currentId && result.length < maxDepth) {
    if (visited.has(currentId)) break;
    visited.add(currentId);
    const found = flow.steps.find((s) => s.id === currentId);
    if (!found) break;
    result.push(found);
    // Stop chaining automatically after an interactive prompt waiting for user click
    if (found.kind === 'reply_buttons' || found.kind === 'list') {
      break;
    }
    currentId = found.nextStepId;
  }

  return result;
}

export interface ProcessEventResult {
  matchedFlow?: AutomationFlow;
  inboundMessage: ChatMessage;
  outboundMessages: ChatMessage[];
  protocolNumber?: string;
  updatedSessionPatch: Partial<ChatSession>;
  ignoredReason?: string;
}

export function processIncomingEvent(args: {
  session: ChatSession;
  flows: AutomationFlow[];
  event: IncomingNormalizedEvent;
  businessDisplayName: string;
  preferredFlowId?: string;
  now?: Date;
  idPrefix?: string;
}): ProcessEventResult {
  const { session, flows, event, businessDisplayName, preferredFlowId } = args;
  const now = args.now ?? new Date();
  const timeStr = formatClockTime(now);
  const uidBase = `${args.idPrefix ?? 'msg'}_${now.getTime()}`;

  const selectedInteractiveId = event.buttonReplyId || event.listReplyId;
  const displayIncomingText = event.buttonReplyTitle || event.listReplyTitle || event.text || '';

  // Find quoted message if user clicked a button/list option
  let quoted: ChatMessage['quoted'];
  let targetFlow: AutomationFlow | undefined;
  let targetStepId: string | undefined;

  if (selectedInteractiveId) {
    // Look up the button or list row across session messages first
    for (let i = session.messages.length - 1; i >= 0; i--) {
      const m = session.messages[i];
      const matchedBtn = m.buttons?.find((b) => b.id === selectedInteractiveId);
      const matchedRow = m.listSections
        ?.flatMap((sec) => sec.rows)
        .find((r) => r.id === selectedInteractiveId);

      if (matchedBtn || matchedRow) {
        quoted = {
          senderName: businessDisplayName,
          previewText: stripFormattingPreview(m.body, 78),
          messageId: m.id,
        };
        if (matchedBtn?.nextStepId) targetStepId = matchedBtn.nextStepId;
        if (matchedRow?.nextStepId) targetStepId = matchedRow.nextStepId;
        break;
      }
    }

    // Resolve flow owning this button/row (pinned flow first, otherwise active flow)
    if (session.pinnedFlowId) {
      targetFlow = flows.find((f) => f.id === session.pinnedFlowId);
    }
    if (!targetFlow && session.activeFlowId) {
      targetFlow = flows.find((f) => f.id === session.activeFlowId && f.active);
    }
    if (!targetFlow) {
      targetFlow = flows.find(
        (f) =>
          f.active &&
          f.steps.some(
            (s) =>
              s.buttons?.some((b) => b.id === selectedInteractiveId) ||
              s.listSections?.some((sec) => sec.rows.some((r) => r.id === selectedInteractiveId)),
          ),
      );
    }
    if (targetFlow && !targetStepId) {
      for (const s of targetFlow.steps) {
        const b = s.buttons?.find((btn) => btn.id === selectedInteractiveId);
        if (b?.nextStepId) {
          targetStepId = b.nextStepId;
          break;
        }
        const r = s.listSections
          ?.flatMap((sec) => sec.rows)
          .find((row) => row.id === selectedInteractiveId);
        if (r?.nextStepId) {
          targetStepId = r.nextStepId;
          break;
        }
      }
    }
  }

  const inboundMessage: ChatMessage = {
    id: `${uidBase}_in`,
    direction: 'in',
    timestamp: timeStr,
    kind: 'text',
    body: displayIncomingText,
    quoted,
    status: 'read',
    source: event.channel,
  };

  if (session.botPaused) {
    return {
      inboundMessage,
      outboundMessages: [],
      updatedSessionPatch: {
        updatedAt: now.toISOString(),
        unreadCount: session.unreadCount + 1,
      },
      ignoredReason: 'bot_paused',
    };
  }

  const isFirstMessage = session.messages.filter((m) => m.direction === 'in').length === 0;

  if (!targetFlow) {
    // Allow matching button label or numeric option ("1", "2", "3") if user typed it manually
    const lastOut = [...session.messages].reverse().find((m) => m.direction === 'out');
    if (lastOut && displayIncomingText) {
      const normalizedIn = normalizeMatchText(displayIncomingText);
      const numericChoice = /^[1-9]\d?$/.test(normalizedIn) ? Number(normalizedIn) - 1 : -1;

      if (lastOut.buttons?.length) {
        const matchedBtn =
          (numericChoice >= 0 && numericChoice < lastOut.buttons.length
            ? lastOut.buttons[numericChoice]
            : undefined) ||
          lastOut.buttons.find((b) => normalizeMatchText(b.title) === normalizedIn);
        if (matchedBtn?.nextStepId && (session.pinnedFlowId || session.activeFlowId)) {
          const existingFlow = session.pinnedFlowId
            ? flows.find((f) => f.id === session.pinnedFlowId)
            : flows.find((f) => f.id === session.activeFlowId && f.active);
          if (existingFlow) {
            targetFlow = existingFlow;
            targetStepId = matchedBtn.nextStepId;
            quoted = {
              senderName: businessDisplayName,
              previewText: stripFormattingPreview(lastOut.body, 78),
              messageId: lastOut.id,
            };
            inboundMessage.quoted = quoted;
          }
        }
      } else if (lastOut.listSections?.length) {
        const flatRows = lastOut.listSections.flatMap((s) => s.rows);
        const matchedRow =
          (numericChoice >= 0 && numericChoice < flatRows.length
            ? flatRows[numericChoice]
            : undefined) ||
          flatRows.find((r) => normalizeMatchText(r.title) === normalizedIn);
        if (matchedRow?.nextStepId && (session.pinnedFlowId || session.activeFlowId)) {
          const existingFlow = session.pinnedFlowId
            ? flows.find((f) => f.id === session.pinnedFlowId)
            : flows.find((f) => f.id === session.activeFlowId && f.active);
          if (existingFlow) {
            targetFlow = existingFlow;
            targetStepId = matchedRow.nextStepId;
            quoted = {
              senderName: businessDisplayName,
              previewText: stripFormattingPreview(lastOut.body, 78),
              messageId: lastOut.id,
            };
            inboundMessage.quoted = quoted;
          }
        }
      }
    }
  }

  if (!targetFlow && session.pinnedFlowId) {
    const pinned = flows.find((f) => f.id === session.pinnedFlowId);
    if (pinned) {
      targetFlow = pinned;
      targetStepId = pinned.entryStepId;
    }
  }

  if (!targetFlow && preferredFlowId) {
    const preferred = flows.find((f) => f.id === preferredFlowId && f.active);
    if (preferred && (preferred.triggerMode === 'any' || !preferred.keywords.length)) {
      targetFlow = preferred;
      targetStepId = preferred.entryStepId;
    }
  }

  if (!targetFlow) {
    targetFlow = findMatchingFlow(flows, displayIncomingText, isFirstMessage);
    if (targetFlow) {
      targetStepId = targetFlow.entryStepId;
    }
  }

  if (!targetFlow || !targetStepId) {
    return {
      inboundMessage,
      outboundMessages: [],
      updatedSessionPatch: {
        updatedAt: now.toISOString(),
      },
      ignoredReason: 'no_matching_flow',
    };
  }

  const stepChain = resolveStepChain(targetFlow, targetStepId);
  if (stepChain.length === 0) {
    return {
      matchedFlow: targetFlow,
      inboundMessage,
      outboundMessages: [],
      updatedSessionPatch: {
        activeFlowId: targetFlow.id,
        updatedAt: now.toISOString(),
      },
      ignoredReason: 'step_not_found',
    };
  }

  let protocolNumber = session.protocolNumber;
  const needsProtocol = stepChain.some((s) => s.generateProtocol || s.body.includes('{{protocolo}}'));
  if (needsProtocol && (!protocolNumber || stepChain.some((s) => s.generateProtocol))) {
    protocolNumber = generateProtocolNumber(now);
  }

  const varCtx = {
    protocolo: protocolNumber,
    nome: session.contactName || event.contactName || 'Cliente',
    telefone: normalizePhoneDigits(session.phone || event.phone) || '5562993059765',
  };

  const outboundMessages: ChatMessage[] = stepChain.map((step, index) => {
    const resolvedBody = interpolateVariables(step.body, varCtx);
    const resolvedHeader = step.header ? interpolateVariables(step.header, varCtx) : undefined;
    const resolvedFooter = step.footer ? interpolateVariables(step.footer, varCtx) : undefined;
    const metaPayload = buildMetaPayload(
      session.phone || event.phone,
      step,
      resolvedBody,
      resolvedHeader,
      resolvedFooter,
    );

    return {
      id: `${uidBase}_out_${index}`,
      direction: 'out',
      timestamp: formatClockTime(new Date(now.getTime() + index * 1000)),
      kind: step.kind,
      header: resolvedHeader,
      body: resolvedBody,
      footer: resolvedFooter,
      buttons: step.buttons ? step.buttons.map((b) => ({ ...b })) : undefined,
      ctaUrl: step.ctaUrl ? { ...step.ctaUrl } : undefined,
      listButtonLabel: step.listButtonLabel,
      listSections: step.listSections
        ? step.listSections.map((sec) => ({
            title: sec.title,
            rows: sec.rows.map((r) => ({ ...r })),
          }))
        : undefined,
      status: event.channel === 'meta_cloud' ? 'sent' : 'simulated',
      metaPayload,
      stepId: step.id,
      source: event.channel === 'meta_cloud' ? 'meta_cloud' : event.channel === 'evolution' ? 'evolution' : 'simulator',
    };
  });

  return {
    matchedFlow: targetFlow,
    inboundMessage,
    outboundMessages,
    protocolNumber,
    updatedSessionPatch: {
      activeFlowId: targetFlow.id,
      lastStepId: stepChain[stepChain.length - 1].id,
      protocolNumber,
      updatedAt: now.toISOString(),
    },
  };
}

export function validateFlow(flow: AutomationFlow): FlowValidationIssue[] {
  const issues: FlowValidationIssue[] = [];
  const stepIds = new Set(flow.steps.map((s) => s.id));

  if (!flow.name.trim()) {
    issues.push({ field: 'name', message: 'Informe um nome para o fluxo.', severity: 'error' });
  }
  if (flow.steps.length === 0) {
    issues.push({ field: 'steps', message: 'Adicione pelo menos uma mensagem no fluxo.', severity: 'error' });
    return issues;
  }
  if (!stepIds.has(flow.entryStepId)) {
    issues.push({ field: 'entryStepId', message: 'A mensagem inicial selecionada não existe.', severity: 'error' });
  }
  if (flow.triggerMode === 'keyword' && flow.keywords.filter((k) => k.trim()).length === 0) {
    issues.push({
      field: 'keywords',
      message: 'Adicione pelo menos uma palavra-chave ou mude o gatilho para "Qualquer mensagem".',
      severity: 'error',
    });
  }

  for (const step of flow.steps) {
    if (!step.body.trim()) {
      issues.push({ stepId: step.id, field: 'body', message: `"${step.name}" está sem texto principal.`, severity: 'error' });
    }
    if (step.kind === 'reply_buttons') {
      const btns = step.buttons ?? [];
      if (btns.length === 0) {
        issues.push({ stepId: step.id, field: 'buttons', message: `"${step.name}" precisa ter de 1 a 3 botões.`, severity: 'error' });
      }
      for (const btn of btns) {
        if (!btn.title.trim()) {
          issues.push({ stepId: step.id, field: 'buttons', message: `Há um botão sem texto em "${step.name}".`, severity: 'error' });
        }
        if (btn.nextStepId && !stepIds.has(btn.nextStepId)) {
          issues.push({ stepId: step.id, field: 'buttons', message: `O destino do botão "${btn.title}" não existe.`, severity: 'error' });
        }
      }
    }
    if (step.kind === 'cta_url') {
      if (!step.ctaUrl?.label?.trim()) {
        issues.push({ stepId: step.id, field: 'ctaUrl', message: `"${step.name}" precisa de um texto no botão de link.`, severity: 'error' });
      }
      if (!step.ctaUrl?.url?.trim() || !isSafeHttpUrl(step.ctaUrl.url)) {
        issues.push({ stepId: step.id, field: 'ctaUrl', message: `Use uma URL válida começando com https:// em "${step.name}".`, severity: 'error' });
      }
    }
    if (step.kind === 'list') {
      const totalRows = (step.listSections ?? []).reduce((sum, sec) => sum + sec.rows.length, 0);
      if (totalRows === 0) {
        issues.push({ stepId: step.id, field: 'listSections', message: `"${step.name}" precisa de pelo menos 1 opção na lista.`, severity: 'error' });
      }
      if (totalRows > 10) {
        issues.push({ stepId: step.id, field: 'listSections', message: `O WhatsApp aceita no máximo 10 opções na lista.`, severity: 'error' });
      }
    }
  }

  return issues;
}

import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import QRCode from 'qrcode';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  proto,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';
import type {
  ChatMessage,
  DirectWaDeliveryMode,
  DirectWaDiagnosticEvent,
  DirectWaStatus,
  IncomingNormalizedEvent,
} from '../shared/types';
import { isSafeHttpUrl } from '../shared/whatsappFormat';
import {
  getBrazilianPhoneCandidates,
  isSelfChatJid,
  normalizePhoneDigits,
} from '../shared/flowEngine';

const BASE_DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const AUTH_DIR = path.resolve(BASE_DATA_DIR, 'wa_auth');

if (!AUTH_DIR.startsWith(BASE_DATA_DIR + path.sep)) {
  throw new Error('Invalid WhatsApp auth directory');
}

const silentLogger = pino({ level: 'silent' });
const MAX_TRACKED_IDS = 500;

export function normalizeBrazilWhatsAppDigits(raw: string): string {
  const digits = normalizePhoneDigits(raw);
  if (!digits) return '';
  if ((digits.length === 10 || digits.length === 11) && !digits.startsWith('55')) {
    return `55${digits}`;
  }
  return digits;
}

export function formatNumberedFallbackText(msg: ChatMessage): string {
  let out = msg.body || '';
  if (msg.header) {
    out = `*${msg.header}*\n\n${out}`;
  }
  if (msg.kind === 'reply_buttons' && msg.buttons?.length) {
    out += '\n\n' + msg.buttons.map((b, i) => `*${i + 1}.* ${b.title}`).join('\n');
    out += '\n\n_Responda com o número ou toque no botão desejado._';
  } else if (msg.kind === 'cta_url' && msg.ctaUrl?.url && isSafeHttpUrl(msg.ctaUrl.url)) {
    out += `\n\n🔗 *${msg.ctaUrl.label}:* ${msg.ctaUrl.url}`;
  } else if (msg.kind === 'list' && msg.listSections?.length) {
    const rows = msg.listSections.flatMap((s) => s.rows);
    out +=
      '\n\n' +
      rows
        .map((r, i) => `*${i + 1}.* ${r.title}${r.description ? ` — _${r.description}_` : ''}`)
        .join('\n');
    out += '\n\n_Responda com o número da opção desejada._';
  }
  if (msg.footer) {
    out += `\n\n_${msg.footer}_`;
  }
  return out;
}

function getTimestampSeconds(ts: proto.IWebMessageInfo['messageTimestamp']): number {
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'bigint') return Number(ts);
  if (ts && typeof ts === 'object' && 'toNumber' in ts && typeof ts.toNumber === 'function') {
    return ts.toNumber();
  }
  return 0;
}

function extractIncomingFromBaileysMessage(
  msg: proto.IWebMessageInfo,
  allowSelfChat = false,
): IncomingNormalizedEvent | null {
  const key = msg.key as (proto.IMessageKey & { remoteJidAlt?: string; senderPn?: string }) | undefined;
  if (!key || (key.fromMe && !allowSelfChat)) return null;

  const remoteJid = key.remoteJid || '';
  if (!remoteJid || remoteJid.includes('@g.us') || remoteJid === 'status@broadcast') {
    return null;
  }
  if (remoteJid.includes('@newsletter') || remoteJid.includes('@broadcast')) {
    return null;
  }

  // Baileys 7.x uses @lid for many 1:1 chats; prefer remoteJidAlt / senderPn for readable phone digits
  const phoneSource =
    key.remoteJidAlt?.includes('@s.whatsapp.net')
      ? key.remoteJidAlt
      : key.senderPn?.includes('@s.whatsapp.net')
        ? key.senderPn
        : remoteJid;

  const phone = normalizePhoneDigits(phoneSource.split('@')[0]);
  if (!phone) return null;

  const contactName = msg.pushName?.trim() || `WhatsApp ${phone.slice(-4)}`;
  const m = msg.message;
  if (!m) return null;

  // Unwrap ephemeral / viewOnce / edited / deviceSent wrappers
  const inner =
    m.ephemeralMessage?.message ||
    m.viewOnceMessage?.message ||
    m.viewOnceMessageV2?.message ||
    m.viewOnceMessageV2Extension?.message ||
    m.documentWithCaptionMessage?.message ||
    m.editedMessage?.message?.protocolMessage?.editedMessage ||
    m;

  // 1. Native flow interactive response (quick_reply / single_select)
  if (inner.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson) {
    try {
      const parsed = JSON.parse(
        inner.interactiveResponseMessage.nativeFlowResponseMessage.paramsJson,
      ) as { id?: string; display_text?: string };
      return {
        channel: 'baileys',
        phone,
        contactName,
        text: parsed.display_text || inner.interactiveResponseMessage.body?.text || '',
        buttonReplyId: parsed.id,
        buttonReplyTitle: parsed.display_text || inner.interactiveResponseMessage.body?.text || undefined,
        externalMessageId: key.id || undefined,
      };
    } catch {
      // fall through
    }
  }

  // 2. Classic buttons response
  if (inner.buttonsResponseMessage) {
    return {
      channel: 'baileys',
      phone,
      contactName,
      text: inner.buttonsResponseMessage.selectedDisplayText || '',
      buttonReplyId: inner.buttonsResponseMessage.selectedButtonId || undefined,
      buttonReplyTitle: inner.buttonsResponseMessage.selectedDisplayText || undefined,
      externalMessageId: key.id || undefined,
    };
  }

  // 3. Template button response
  if (inner.templateButtonReplyMessage) {
    return {
      channel: 'baileys',
      phone,
      contactName,
      text: inner.templateButtonReplyMessage.selectedDisplayText || '',
      buttonReplyId: inner.templateButtonReplyMessage.selectedId || undefined,
      buttonReplyTitle: inner.templateButtonReplyMessage.selectedDisplayText || undefined,
      externalMessageId: key.id || undefined,
    };
  }

  // 4. List response
  if (inner.listResponseMessage) {
    return {
      channel: 'baileys',
      phone,
      contactName,
      text: inner.listResponseMessage.title || '',
      listReplyId: inner.listResponseMessage.singleSelectReply?.selectedRowId || undefined,
      listReplyTitle: inner.listResponseMessage.title || undefined,
      externalMessageId: key.id || undefined,
    };
  }

  // 5. Plain / extended text / captions
  const text =
    inner.conversation ||
    inner.extendedTextMessage?.text ||
    inner.imageMessage?.caption ||
    inner.videoMessage?.caption ||
    '';

  if (!text.trim()) return null;

  return {
    channel: 'baileys',
    phone,
    contactName,
    text: text.trim(),
    externalMessageId: key.id || undefined,
  };
}

export type OnIncomingBaileysEvent = (
  event: IncomingNormalizedEvent,
  replyJid: string,
) => Promise<void>;

export type OnBaileysDiagnostic = (summary: string, errorMessage?: string) => void;
export type OnBaileysAck = (
  messageId: string,
  status: 'server_ack' | 'delivered' | 'read' | 'error',
  detail?: string,
) => void;

const MAX_RECENT_EVENTS = 15;

function mapBaileysStatusCode(
  code?: number | null,
): 'server_ack' | 'delivered' | 'read' | 'error' | null {
  if (typeof code !== 'number') return null;
  if (code === 0) return 'error'; // ERROR
  if (code === 2) return 'server_ack'; // SERVER_ACK
  if (code === 3) return 'delivered'; // DELIVERY_ACK
  if (code === 4 || code === 5) return 'read'; // READ / PLAYED
  return null;
}

class BaileysManager {
  private sock: WASocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private startPromise: Promise<void> | null = null;
  private incomingHandler: OnIncomingBaileysEvent | null = null;
  private diagnosticHandler: OnBaileysDiagnostic | null = null;
  private ackHandler: OnBaileysAck | null = null;
  private processedIds = new Set<string>();
  private sentIds = new Set<string>();
  private recentEvents: DirectWaDiagnosticEvent[] = [];

  private status: DirectWaStatus = {
    state: 'disconnected',
    deliveryMode: 'native_buttons',
    autoReplyEnabled: true,
    recentEvents: [],
    updatedAt: new Date().toISOString(),
  };

  setIncomingHandler(handler: OnIncomingBaileysEvent) {
    this.incomingHandler = handler;
  }

  setDiagnosticHandler(handler: OnBaileysDiagnostic) {
    this.diagnosticHandler = handler;
  }

  setAckHandler(handler: OnBaileysAck) {
    this.ackHandler = handler;
  }

  private pushEvent(event: Omit<DirectWaDiagnosticEvent, 'id' | 'time'>) {
    const entry: DirectWaDiagnosticEvent = {
      id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      time: new Date().toISOString(),
      ...event,
    };
    this.recentEvents.unshift(entry);
    if (this.recentEvents.length > MAX_RECENT_EVENTS) {
      this.recentEvents.length = MAX_RECENT_EVENTS;
    }
    this.status.recentEvents = [...this.recentEvents];
    this.status.updatedAt = entry.time;
  }

  private rememberId(set: Set<string>, id?: string | null) {
    if (!id) return;
    set.add(id);
    if (set.size > MAX_TRACKED_IDS) {
      const first = set.values().next().value;
      if (first) set.delete(first);
    }
  }

  getStatus(): DirectWaStatus {
    return {
      ...this.status,
      recentEvents: [...this.recentEvents],
    };
  }

  setPreferences(patch: { deliveryMode?: DirectWaDeliveryMode; autoReplyEnabled?: boolean }) {
    if (patch.deliveryMode === 'native_buttons' || patch.deliveryMode === 'text_numbered') {
      this.status.deliveryMode = patch.deliveryMode;
    }
    if (typeof patch.autoReplyEnabled === 'boolean') {
      this.status.autoReplyEnabled = patch.autoReplyEnabled;
    }
    this.status.updatedAt = new Date().toISOString();
    return this.getStatus();
  }

  private updateStatus(patch: Partial<DirectWaStatus>) {
    this.status = {
      ...this.status,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
  }

  hasSavedSession(): boolean {
    try {
      return fs.existsSync(path.join(AUTH_DIR, 'creds.json'));
    } catch {
      return false;
    }
  }

  private clearAuthFiles() {
    try {
      if (fs.existsSync(AUTH_DIR)) {
        fs.rmSync(AUTH_DIR, { recursive: true, force: true });
      }
    } catch {
      // ignore cleanup errors
    }
  }

  private closeSocketOnly() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sock) {
      try {
        this.sock.ev.removeAllListeners('connection.update');
        this.sock.ev.removeAllListeners('creds.update');
        this.sock.ev.removeAllListeners('messages.upsert');
        this.sock.ev.removeAllListeners('messages.update');
        this.sock.ev.removeAllListeners('message-receipt.update');
        this.sock.end(undefined);
      } catch {
        // ignore close errors
      }
      this.sock = null;
    }
  }

  async connectWithQr(): Promise<DirectWaStatus> {
    this.closeSocketOnly();
    this.updateStatus({
      state: 'connecting',
      qrDataUrl: undefined,
      pairingCode: undefined,
      pairingPhone: undefined,
      lastError: undefined,
    });
    await this.bootSocket({ mode: 'qr' });
    return this.getStatus();
  }

  async connectWithPairingCode(rawPhone: string): Promise<DirectWaStatus> {
    const cleanPhone = normalizeBrazilWhatsAppDigits(rawPhone);
    if (cleanPhone.length < 12 || cleanPhone.length > 15) {
      throw new Error('Informe seu WhatsApp com DDD (ex: 62993059765).');
    }

    if (this.status.state !== 'connected') {
      this.closeSocketOnly();
      this.clearAuthFiles();
    }

    this.updateStatus({
      state: 'connecting',
      qrDataUrl: undefined,
      pairingCode: undefined,
      pairingPhone: cleanPhone,
      lastError: undefined,
    });

    await this.bootSocket({ mode: 'pairing', pairingPhone: cleanPhone });

    const deadline = Date.now() + 9000;
    while (
      Date.now() < deadline &&
      !this.status.pairingCode &&
      this.status.state !== 'connected' &&
      this.status.state !== 'error'
    ) {
      await new Promise((r) => setTimeout(r, 250));
    }

    return this.getStatus();
  }

  async autoRestoreIfSaved(): Promise<void> {
    if (!this.hasSavedSession()) return;
    if (this.sock || this.startPromise) return;
    try {
      await this.bootSocket({ mode: 'restore' });
    } catch {
      // Do not crash server boot if WhatsApp servers are unreachable
    }
  }

  private async bootSocket(opts: {
    mode: 'qr' | 'pairing' | 'restore';
    pairingPhone?: string;
  }): Promise<void> {
    if (this.startPromise) return this.startPromise;

    this.startPromise = (async () => {
      try {
        if (!fs.existsSync(AUTH_DIR)) {
          fs.mkdirSync(AUTH_DIR, { recursive: true });
        }

        const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
        let version: [number, number, number] | undefined;
        try {
          const fetched = await fetchLatestBaileysVersion();
          version = fetched.version;
        } catch {
          // Use bundled default version if lookup fails
        }

        const sock = makeWASocket({
          version,
          auth: state,
          logger: silentLogger,
          browser: Browsers.ubuntu('Chrome'),
          printQRInTerminal: false,
          syncFullHistory: false,
          markOnlineOnConnect: true,
          generateHighQualityLinkPreview: false,
        });

        this.sock = sock;
        let pairingRequested = false;

        sock.ev.on('creds.update', saveCreds);

        sock.ev.on('connection.update', async (update) => {
          const { connection, lastDisconnect, qr } = update;

          if (qr && opts.mode !== 'pairing') {
            try {
              const qrDataUrl = await QRCode.toDataURL(qr, {
                width: 280,
                margin: 2,
                color: { dark: '#0F172A', light: '#FFFFFF' },
              });
              this.updateStatus({
                state: 'awaiting_scan',
                qrDataUrl,
                lastError: undefined,
              });
            } catch {
              this.updateStatus({
                state: 'error',
                lastError: 'Não foi possível gerar a imagem do QR Code.',
              });
            }
          }

          if (
            opts.mode === 'pairing' &&
            opts.pairingPhone &&
            !pairingRequested &&
            !state.creds.registered &&
            (qr || connection === 'connecting')
          ) {
            pairingRequested = true;
            try {
              await new Promise((r) => setTimeout(r, 800));
              if (this.sock !== sock) return;
              const rawCode = await sock.requestPairingCode(opts.pairingPhone);
              const formatted =
                rawCode.length === 8 ? `${rawCode.slice(0, 4)}-${rawCode.slice(4)}` : rawCode;
              this.updateStatus({
                state: 'awaiting_code',
                pairingCode: formatted,
                pairingPhone: opts.pairingPhone,
                lastError: undefined,
              });
            } catch (err) {
              pairingRequested = false;
              const msg =
                err instanceof Error
                  ? err.message
                  : 'Não foi possível gerar o código agora. Tente novamente em instantes.';
              this.updateStatus({ state: 'error', lastError: msg });
            }
          }

          if (connection === 'open') {
            const meId = sock.user?.id || '';
            const connectedPhone = normalizePhoneDigits(meId.split(':')[0].split('@')[0]);
            this.updateStatus({
              state: 'connected',
              qrDataUrl: undefined,
              pairingCode: undefined,
              connectedPhone: connectedPhone || opts.pairingPhone,
              connectedName: sock.user?.name || 'WhatsApp conectado',
              lastError: undefined,
            });
            this.pushEvent({
              direction: 'system',
              peer: connectedPhone || 'WhatsApp',
              detail: `Conectado como ${sock.user?.name || 'WhatsApp'}`,
              status: 'ok',
            });
            console.log(`[ZapBotão] WhatsApp connected: ${sock.user?.name || ''} (+${connectedPhone})`);
          }

          if (connection === 'close') {
            const statusCode = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)
              ?.output?.statusCode;
            const loggedOut = statusCode === DisconnectReason.loggedOut;

            if (this.sock === sock) {
              this.sock = null;
            }

            if (loggedOut) {
              this.clearAuthFiles();
              this.updateStatus({
                state: 'disconnected',
                qrDataUrl: undefined,
                pairingCode: undefined,
                connectedPhone: undefined,
                connectedName: undefined,
                lastError: 'Sessão desconectada pelo celular. Conecte novamente quando quiser.',
              });
              return;
            }

            const shouldReconnect =
              statusCode === DisconnectReason.restartRequired ||
              this.hasSavedSession() ||
              opts.mode === 'pairing';

            if (shouldReconnect) {
              this.updateStatus({ state: 'connecting' });
              this.reconnectTimer = setTimeout(() => {
                void this.bootSocket({
                  mode: this.hasSavedSession() ? 'restore' : opts.mode,
                  pairingPhone: opts.pairingPhone,
                });
              }, 1800);
            } else {
              this.updateStatus({
                state: 'error',
                lastError: 'Conexão encerrada. Clique em conectar para tentar novamente.',
              });
            }
          }
        });

        sock.ev.on('messages.update', (updates) => {
          for (const upd of updates) {
            const id = upd.key?.id;
            const mapped = mapBaileysStatusCode(upd.update?.status);
            if (!id || !mapped) continue;
            if (!this.sentIds.has(id)) continue;

            this.status.lastOutboundStatus = mapped;
            const peer = upd.key?.remoteJid?.split('@')[0] || 'destino';
            this.pushEvent({
              direction: 'out',
              peer,
              detail:
                mapped === 'error'
                  ? 'WhatsApp recusou a entrega da mensagem'
                  : mapped === 'server_ack'
                    ? 'Aceita pelo servidor do WhatsApp'
                    : mapped === 'delivered'
                      ? 'Entregue no celular do destinatário'
                      : 'Visualizada pelo destinatário',
              status: mapped === 'error' ? 'error' : mapped === 'server_ack' ? 'pending' : mapped,
            });
            this.ackHandler?.(id, mapped);
          }
        });

        sock.ev.on('message-receipt.update', (receipts) => {
          for (const r of receipts) {
            const id = r.key?.id;
            if (!id || !this.sentIds.has(id)) continue;
            const readAt = r.receipt?.readTimestamp;
            const deliveredAt = r.receipt?.receiptTimestamp;
            const mapped: 'read' | 'delivered' | null = readAt
              ? 'read'
              : deliveredAt
                ? 'delivered'
                : null;
            if (!mapped) continue;

            this.status.lastOutboundStatus = mapped;
            const peer = r.key?.remoteJid?.split('@')[0] || 'destino';
            this.pushEvent({
              direction: 'out',
              peer,
              detail:
                mapped === 'read'
                  ? 'Mensagem lida no celular'
                  : 'Mensagem entregue no celular',
              status: mapped,
            });
            this.ackHandler?.(id, mapped);
          }
        });

        sock.ev.on('messages.upsert', async ({ messages, type }) => {
          if (type !== 'notify' && type !== 'append') return;
          const nowSec = Math.floor(Date.now() / 1000);
          const myPnJid = sock.user?.id;
          const myLidJid = (sock.user as { lid?: string } | undefined)?.lid;

          for (const msg of messages) {
            const msgId = msg.key?.id;
            const remoteJid = msg.key?.remoteJid || '';
            const peerLabel = remoteJid.split('@')[0] || 'desconhecido';
            const selfChat = isSelfChatJid(remoteJid, myPnJid, myLidJid);

            if (msgId && this.sentIds.has(msgId)) {
              continue;
            }
            if (msgId && this.processedIds.has(msgId)) {
              continue;
            }

            if (msg.key?.fromMe && !selfChat) {
              this.pushEvent({
                direction: 'out',
                peer: peerLabel,
                detail: 'Mensagem enviada manualmente no celular (ignorada pelo robô)',
                status: 'ignored',
              });
              continue;
            }

            if (!this.status.autoReplyEnabled) {
              this.pushEvent({
                direction: 'in',
                peer: peerLabel,
                detail: 'Resposta automática está desativada',
                status: 'ignored',
              });
              continue;
            }

            if (!this.incomingHandler) continue;

            const ts = getTimestampSeconds(msg.messageTimestamp);
            if (type === 'append' && ts > 0 && nowSec - ts > 300) {
              continue;
            }
            // Extra safeguard for self-chat tests: only respond to very fresh messages
            if (selfChat && msg.key?.fromMe && ts > 0 && nowSec - ts > 60) {
              continue;
            }

            const event = extractIncomingFromBaileysMessage(msg, selfChat);
            if (!event || !remoteJid) {
              this.pushEvent({
                direction: 'in',
                peer: peerLabel,
                detail: remoteJid.includes('@g.us')
                  ? 'Mensagem de grupo (ignorada)'
                  : 'Evento sem texto/botão reconhecível',
                status: 'ignored',
              });
              continue;
            }

            this.rememberId(this.processedIds, msgId);
            this.status.lastInboundAt = new Date().toISOString();
            this.status.lastInboundFrom = event.phone;
            this.status.lastInboundText = event.text.slice(0, 80);

            this.pushEvent({
              direction: 'in',
              peer: event.phone,
              detail: `Recebeu "${event.text.slice(0, 48)}"${selfChat ? ' (teste próprio)' : ''}`,
              status: 'ok',
            });

            console.log(
              `[ZapBotão] Inbound (${type}${selfChat ? ', self' : ''}) from ${event.phone} (${remoteJid}): "${event.text.slice(0, 60)}"`,
            );

            try {
              await this.incomingHandler(event, remoteJid);
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : 'Erro interno ao responder mensagem.';
              console.error('[ZapBotão] Error handling inbound message:', errMsg);
              this.pushEvent({
                direction: 'system',
                peer: event.phone,
                detail: errMsg,
                status: 'error',
              });
              this.diagnosticHandler?.(`Erro ao processar mensagem de ${event.phone}`, errMsg);
            }
          }
        });
      } catch (err) {
        this.updateStatus({
          state: 'error',
          lastError:
            err instanceof Error
              ? err.message
              : 'Falha ao iniciar conexão direta com o WhatsApp.',
        });
      } finally {
        this.startPromise = null;
      }
    })();

    return this.startPromise;
  }

  async disconnect(): Promise<DirectWaStatus> {
    const sock = this.sock;
    this.closeSocketOnly();
    if (sock) {
      try {
        await sock.logout();
      } catch {
        // ignore logout error if already closed
      }
    }
    this.clearAuthFiles();
    this.updateStatus({
      state: 'disconnected',
      qrDataUrl: undefined,
      pairingCode: undefined,
      pairingPhone: undefined,
      connectedPhone: undefined,
      connectedName: undefined,
      lastError: undefined,
    });
    return this.getStatus();
  }

  async checkNumberExists(rawPhone: string): Promise<{
    exists: boolean;
    inputPhone: string;
    resolvedPhone?: string;
    resolvedJid?: string;
    candidates: string[];
  }> {
    const candidates = getBrazilianPhoneCandidates(rawPhone);
    const inputPhone = candidates[0] || normalizePhoneDigits(rawPhone);
    const sock = this.sock;
    if (!sock || this.status.state !== 'connected' || candidates.length === 0) {
      return { exists: false, inputPhone, candidates };
    }

    try {
      const results = await sock.onWhatsApp(...candidates);
      const match = results?.find((r) => r.exists && r.jid);
      if (match?.jid) {
        return {
          exists: true,
          inputPhone,
          resolvedPhone: normalizePhoneDigits(match.jid.split('@')[0]),
          resolvedJid: match.jid,
          candidates,
        };
      }
      return { exists: false, inputPhone, candidates };
    } catch {
      return { exists: false, inputPhone, candidates };
    }
  }

  private async resolveTargetJid(
    sock: WASocket,
    toJidOrPhone: string,
  ): Promise<{ jid: string; resolvedPhone: string; adjustedFrom9thDigit: boolean }> {
    if (toJidOrPhone.includes('@')) {
      return {
        jid: toJidOrPhone,
        resolvedPhone: normalizePhoneDigits(toJidOrPhone.split('@')[0]),
        adjustedFrom9thDigit: false,
      };
    }

    const candidates = getBrazilianPhoneCandidates(toJidOrPhone);
    const primary = candidates[0] || normalizeBrazilWhatsAppDigits(toJidOrPhone);

    if (candidates.length > 0) {
      try {
        const results = await sock.onWhatsApp(...candidates);
        const match = results?.find((r) => r.exists && r.jid);
        if (match?.jid) {
          const resolvedPhone = normalizePhoneDigits(match.jid.split('@')[0]);
          const adjusted = resolvedPhone !== primary;
          if (adjusted) {
            console.log(
              `[ZapBotão] Adjusted Brazilian number ${primary} -> ${resolvedPhone} (${match.jid})`,
            );
          }
          return {
            jid: match.jid,
            resolvedPhone,
            adjustedFrom9thDigit: adjusted,
          };
        }
      } catch (err) {
        console.warn(
          '[ZapBotão] onWhatsApp lookup failed, using normalized candidate:',
          err instanceof Error ? err.message : err,
        );
      }
    }

    return {
      jid: `${primary}@s.whatsapp.net`,
      resolvedPhone: primary,
      adjustedFrom9thDigit: false,
    };
  }

  async sendChatMessage(
    toJidOrPhone: string,
    msg: ChatMessage,
  ): Promise<{
    ok: boolean;
    modeUsed: 'native_buttons' | 'text_numbered';
    messageId?: string;
    resolvedPhone?: string;
    adjustedFrom9thDigit?: boolean;
    errorMessage?: string;
  }> {
    const sock = this.sock;
    if (!sock || this.status.state !== 'connected') {
      return {
        ok: false,
        modeUsed: this.status.deliveryMode,
        errorMessage: 'Seu WhatsApp ainda não está conectado.',
      };
    }

    const target = await this.resolveTargetJid(sock, toJidOrPhone);
    const { jid, resolvedPhone, adjustedFrom9thDigit } = target;

    const recordSent = (modeUsed: 'native_buttons' | 'text_numbered', messageId?: string | null) => {
      this.rememberId(this.sentIds, messageId);
      this.status.lastOutboundAt = new Date().toISOString();
      this.status.lastOutboundTo = resolvedPhone;
      this.status.lastOutboundStatus = 'sent';
      this.pushEvent({
        direction: 'out',
        peer: resolvedPhone,
        detail: `Enviado (${modeUsed === 'native_buttons' ? 'botões nativos' : 'texto numerado'})${adjustedFrom9thDigit ? ' — dígito 9 ajustado' : ''}`,
        status: 'pending',
      });
    };

    // Plain text message
    if (msg.kind === 'text') {
      try {
        const sent = await sock.sendMessage(jid, { text: msg.body });
        recordSent('text_numbered', sent?.key?.id);
        return {
          ok: true,
          modeUsed: 'text_numbered',
          messageId: sent?.key?.id || undefined,
          resolvedPhone,
          adjustedFrom9thDigit,
        };
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Erro ao enviar texto.';
        this.status.lastOutboundStatus = 'error';
        this.pushEvent({ direction: 'out', peer: resolvedPhone, detail: errMsg, status: 'error' });
        return { ok: false, modeUsed: 'text_numbered', resolvedPhone, errorMessage: errMsg };
      }
    }

    // Explicit numbered text mode
    if (this.status.deliveryMode === 'text_numbered') {
      try {
        const sent = await sock.sendMessage(jid, { text: formatNumberedFallbackText(msg) });
        recordSent('text_numbered', sent?.key?.id);
        return {
          ok: true,
          modeUsed: 'text_numbered',
          messageId: sent?.key?.id || undefined,
          resolvedPhone,
          adjustedFrom9thDigit,
        };
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Erro ao enviar mensagem.';
        this.status.lastOutboundStatus = 'error';
        this.pushEvent({ direction: 'out', peer: resolvedPhone, detail: errMsg, status: 'error' });
        return { ok: false, modeUsed: 'text_numbered', resolvedPhone, errorMessage: errMsg };
      }
    }

    // Use Baileys 7.3.0's built-in interactive/list sendMessage pipeline (adds <biz> node, messageVersion: 1, and per-device patch automatically!)
    try {
      if (msg.kind === 'reply_buttons' && msg.buttons?.length) {
        // WhatsApp native quick replies support up to three short labels.
        // Use numbered text for larger menus so no configured option is lost.
        if (msg.buttons.length > 3 || msg.buttons.some((b) => b.title.trim().length > 25)) {
          const sent = await sock.sendMessage(jid, { text: formatNumberedFallbackText(msg) });
          recordSent('text_numbered', sent?.key?.id);
          return {
            ok: true,
            modeUsed: 'text_numbered',
            messageId: sent?.key?.id || undefined,
            resolvedPhone,
            adjustedFrom9thDigit,
          };
        }
        const sent = await sock.sendMessage(jid, {
          interactive: {
            body: msg.body,
            ...(msg.header ? { header: { title: msg.header } } : {}),
            ...(msg.footer ? { footer: msg.footer } : {}),
            nativeFlow: {
              messageVersion: 1,
              buttons: msg.buttons.slice(0, 3).map((b) => ({
                type: 'quick_reply' as const,
                id: b.id,
                text: b.title.slice(0, 25),
              })),
            },
          },
        });
        recordSent('native_buttons', sent?.key?.id);
        return {
          ok: true,
          modeUsed: 'native_buttons',
          messageId: sent?.key?.id || undefined,
          resolvedPhone,
          adjustedFrom9thDigit,
        };
      }

      if (msg.kind === 'cta_url' && msg.ctaUrl && isSafeHttpUrl(msg.ctaUrl.url)) {
        const sent = await sock.sendMessage(jid, {
          interactive: {
            body: msg.body,
            ...(msg.header ? { header: { title: msg.header } } : {}),
            ...(msg.footer ? { footer: msg.footer } : {}),
            nativeFlow: {
              messageVersion: 1,
              buttons: [
                {
                  type: 'cta_url' as const,
                  text: msg.ctaUrl.label.slice(0, 25),
                  url: msg.ctaUrl.url,
                  merchantUrl: msg.ctaUrl.url,
                },
              ],
            },
          },
        });
        recordSent('native_buttons', sent?.key?.id);
        return {
          ok: true,
          modeUsed: 'native_buttons',
          messageId: sent?.key?.id || undefined,
          resolvedPhone,
          adjustedFrom9thDigit,
        };
      }

      if (msg.kind === 'list' && msg.listSections?.length) {
        // Baileys 7.3.0 docs: `list` renders across Android, iPhone, AND WhatsApp Web
        const sent = await sock.sendMessage(jid, {
          list: {
            body: msg.body,
            buttonText: (msg.listButtonLabel || 'Ver opções').slice(0, 20),
            ...(msg.header ? { title: msg.header } : {}),
            ...(msg.footer ? { footer: msg.footer } : {}),
            sections: msg.listSections.slice(0, 10).map((sec) => ({
              title: sec.title.slice(0, 24),
              rows: sec.rows.slice(0, 10).map((r) => ({
                rowId: r.id,
                title: r.title.slice(0, 24),
                description: (r.description || '').slice(0, 72),
              })),
            })),
          },
        });
        recordSent('native_buttons', sent?.key?.id);
        return {
          ok: true,
          modeUsed: 'native_buttons',
          messageId: sent?.key?.id || undefined,
          resolvedPhone,
          adjustedFrom9thDigit,
        };
      }

      const sent = await sock.sendMessage(jid, { text: formatNumberedFallbackText(msg) });
      recordSent('text_numbered', sent?.key?.id);
      return {
        ok: true,
        modeUsed: 'text_numbered',
        messageId: sent?.key?.id || undefined,
        resolvedPhone,
        adjustedFrom9thDigit,
      };
    } catch (interactiveErr) {
      console.warn(
        '[ZapBotão] Interactive button send failed, falling back to numbered text:',
        interactiveErr instanceof Error ? interactiveErr.message : interactiveErr,
      );
      try {
        const sent = await sock.sendMessage(jid, { text: formatNumberedFallbackText(msg) });
        recordSent('text_numbered', sent?.key?.id);
        return {
          ok: true,
          modeUsed: 'text_numbered',
          messageId: sent?.key?.id || undefined,
          resolvedPhone,
          adjustedFrom9thDigit,
        };
      } catch (fallbackErr) {
        const errMsg = fallbackErr instanceof Error ? fallbackErr.message : 'Erro ao enviar resposta.';
        this.status.lastOutboundStatus = 'error';
        this.pushEvent({ direction: 'out', peer: resolvedPhone, detail: errMsg, status: 'error' });
        return {
          ok: false,
          modeUsed: 'text_numbered',
          resolvedPhone,
          errorMessage: errMsg,
        };
      }
    }
  }
}

export const baileysManager = new BaileysManager();

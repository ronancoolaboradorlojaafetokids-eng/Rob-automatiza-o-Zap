import crypto from 'node:crypto';
import type { IncomingNormalizedEvent } from '../shared/types';
import { normalizePhoneDigits } from '../shared/flowEngine';

export interface MetaSendResult {
  ok: boolean;
  httpStatus: number;
  messageId?: string;
  errorMessage?: string;
  responseBody?: unknown;
}

export function verifyMetaWebhookSignature(
  rawBody: Buffer | undefined,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!appSecret) return true;
  if (!rawBody || !signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const provided = signatureHeader.slice('sha256='.length).trim();
  const expected = crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  try {
    const a = Buffer.from(provided, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function isValidEvolutionBaseUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    // Block loopback, link-local metadata, and private RFC1918 ranges to prevent SSRF
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host === '169.254.169.254' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function sendMetaCloudMessage(args: {
  graphVersion: string;
  phoneNumberId: string;
  accessToken: string;
  payload: Record<string, unknown>;
}): Promise<MetaSendResult> {
  const version = /^v\d+\.\d+$/.test(args.graphVersion) ? args.graphVersion : 'v21.0';
  const phoneId = args.phoneNumberId.replace(/\D/g, '');
  if (!phoneId || phoneId.length < 5) {
    return {
      ok: false,
      httpStatus: 400,
      errorMessage: 'Phone Number ID inválido. Informe apenas os dígitos fornecidos pela Meta.',
    };
  }
  if (!args.accessToken.trim()) {
    return {
      ok: false,
      httpStatus: 401,
      errorMessage: 'Access Token não configurado.',
    };
  }

  const endpoint = `https://graph.facebook.com/${version}/${phoneId}/messages`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${args.accessToken.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args.payload),
    });

    const data = (await response.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string; code?: number };
    };

    if (!response.ok) {
      return {
        ok: false,
        httpStatus: response.status,
        errorMessage: data?.error?.message || `Erro HTTP ${response.status} da API da Meta.`,
        responseBody: data,
      };
    }

    return {
      ok: true,
      httpStatus: response.status,
      messageId: data?.messages?.[0]?.id,
      responseBody: data,
    };
  } catch (err) {
    return {
      ok: false,
      httpStatus: 502,
      errorMessage: err instanceof Error ? err.message : 'Falha de rede ao conectar à Graph API.',
    };
  }
}

export function parseIncomingMetaWebhook(body: unknown): IncomingNormalizedEvent[] {
  const events: IncomingNormalizedEvent[] = [];
  if (!body || typeof body !== 'object') return events;

  const root = body as {
    entry?: Array<{
      changes?: Array<{
        field?: string;
        value?: {
          contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
          messages?: Array<{
            id?: string;
            from?: string;
            type?: string;
            text?: { body?: string };
            button?: { text?: string; payload?: string };
            interactive?: {
              type?: string;
              button_reply?: { id?: string; title?: string };
              list_reply?: { id?: string; title?: string; description?: string };
            };
          }>;
        };
      }>;
    }>;
  };

  for (const entry of root.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value?.messages?.length) continue;

      const contactsById = new Map<string, string>();
      for (const c of value.contacts ?? []) {
        if (c.wa_id && c.profile?.name) {
          contactsById.set(normalizePhoneDigits(c.wa_id), c.profile.name);
        }
      }

      for (const msg of value.messages) {
        const phone = normalizePhoneDigits(msg.from ?? '');
        if (!phone) continue;
        const contactName = contactsById.get(phone) || `WhatsApp ${phone.slice(-4)}`;

        if (msg.type === 'interactive' && msg.interactive?.button_reply) {
          events.push({
            channel: 'meta_cloud',
            phone,
            contactName,
            text: msg.interactive.button_reply.title || '',
            buttonReplyId: msg.interactive.button_reply.id,
            buttonReplyTitle: msg.interactive.button_reply.title,
            externalMessageId: msg.id,
            rawPayload: msg as unknown as Record<string, unknown>,
          });
        } else if (msg.type === 'interactive' && msg.interactive?.list_reply) {
          events.push({
            channel: 'meta_cloud',
            phone,
            contactName,
            text: msg.interactive.list_reply.title || '',
            listReplyId: msg.interactive.list_reply.id,
            listReplyTitle: msg.interactive.list_reply.title,
            externalMessageId: msg.id,
            rawPayload: msg as unknown as Record<string, unknown>,
          });
        } else if (msg.type === 'button' && msg.button) {
          events.push({
            channel: 'meta_cloud',
            phone,
            contactName,
            text: msg.button.text || '',
            buttonReplyId: msg.button.payload || msg.button.text,
            buttonReplyTitle: msg.button.text,
            externalMessageId: msg.id,
            rawPayload: msg as unknown as Record<string, unknown>,
          });
        } else if (msg.type === 'text' && msg.text?.body) {
          events.push({
            channel: 'meta_cloud',
            phone,
            contactName,
            text: msg.text.body,
            externalMessageId: msg.id,
            rawPayload: msg as unknown as Record<string, unknown>,
          });
        } else {
          // Handle other incoming message types (image/audio/etc.) by triggering flow gracefully
          events.push({
            channel: 'meta_cloud',
            phone,
            contactName,
            text: `[${msg.type ?? 'mensagem'}]`,
            externalMessageId: msg.id,
            rawPayload: msg as unknown as Record<string, unknown>,
          });
        }
      }
    }
  }

  return events;
}

export function parseIncomingEvolutionWebhook(body: unknown): IncomingNormalizedEvent[] {
  const events: IncomingNormalizedEvent[] = [];
  if (!body || typeof body !== 'object') return events;
  const payload = body as {
    event?: string;
    data?: {
      key?: { remoteJid?: string; fromMe?: boolean; id?: string };
      pushName?: string;
      message?: {
        conversation?: string;
        extendedTextMessage?: { text?: string };
        buttonsResponseMessage?: { selectedButtonId?: string; selectedDisplayText?: string };
        listResponseMessage?: { singleSelectReply?: { selectedRowId?: string }; title?: string };
      };
    };
  };

  if (payload.data?.key?.fromMe) return events;
  const remoteJid = payload.data?.key?.remoteJid ?? '';
  if (!remoteJid || remoteJid.includes('@g.us')) return events;
  const phone = normalizePhoneDigits(remoteJid.split('@')[0]);
  if (!phone) return events;

  const message = payload.data?.message;
  const contactName = payload.data?.pushName || `WhatsApp ${phone.slice(-4)}`;

  if (message?.buttonsResponseMessage) {
    events.push({
      channel: 'evolution',
      phone,
      contactName,
      text: message.buttonsResponseMessage.selectedDisplayText || '',
      buttonReplyId: message.buttonsResponseMessage.selectedButtonId,
      buttonReplyTitle: message.buttonsResponseMessage.selectedDisplayText,
      externalMessageId: payload.data?.key?.id,
      rawPayload: body as Record<string, unknown>,
    });
  } else if (message?.listResponseMessage) {
    events.push({
      channel: 'evolution',
      phone,
      contactName,
      text: message.listResponseMessage.title || '',
      listReplyId: message.listResponseMessage.singleSelectReply?.selectedRowId,
      listReplyTitle: message.listResponseMessage.title,
      externalMessageId: payload.data?.key?.id,
      rawPayload: body as Record<string, unknown>,
    });
  } else {
    const text = message?.conversation || message?.extendedTextMessage?.text || '';
    if (text) {
      events.push({
        channel: 'evolution',
        phone,
        contactName,
        text,
        externalMessageId: payload.data?.key?.id,
        rawPayload: body as Record<string, unknown>,
      });
    }
  }

  return events;
}

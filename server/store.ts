import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AutomationFlow,
  BusinessProfile,
  ChatSession,
  ConnectionMode,
  ConnectionSettingsPublic,
  DispatchLog,
} from '../shared/types';
import {
  DEFAULT_BUSINESS_PROFILE,
  INITIAL_FLOWS,
  INITIAL_SIMULATOR_SESSION,
} from '../shared/seedFlows';

export interface ConnectionMetaPersisted {
  mode: ConnectionMode;
  phoneNumberId: string;
  wabaId: string;
  graphVersion: string;
  verifyToken: string;
  evolutionBaseUrl: string;
  evolutionInstance: string;
  autoReplyEnabled: boolean;
  directDeliveryMode?: 'native_buttons' | 'text_numbered';
  directAutoReplyEnabled?: boolean;
  lastWebhookAt?: string;
  lastSentAt?: string;
}

export interface PersistedStore {
  flows: AutomationFlow[];
  businessProfile: BusinessProfile;
  sessions: ChatSession[];
  logs: DispatchLog[];
  connectionMeta: ConnectionMetaPersisted;
}

export interface RuntimeSecrets {
  accessToken?: string;
  appSecret?: string;
  evolutionApiKey?: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid store path configuration');
}

const runtimeSecrets: RuntimeSecrets = {};

function createDefaultStore(): PersistedStore {
  const defaultVerify =
    process.env.WHATSAPP_VERIFY_TOKEN?.trim() ||
    `zapbotao_${crypto.randomBytes(6).toString('hex')}`;

  return {
    flows: structuredClone(INITIAL_FLOWS),
    businessProfile: structuredClone(DEFAULT_BUSINESS_PROFILE),
    sessions: [structuredClone(INITIAL_SIMULATOR_SESSION)],
    logs: [
      {
        id: 'log_seed_1',
        timestamp: new Date().toISOString(),
        direction: 'inbound',
        channel: 'simulator',
        phone: '62993059765',
        contactName: 'Cliente Teste',
        eventType: 'text',
        status: 'simulated',
        summary: 'Recebeu "Oi" e respondeu com 2 botões clicáveis',
        payload: { from: '62993059765', type: 'text', text: { body: 'Oi' } },
      },
    ],
    connectionMeta: {
      mode: 'meta_cloud',
      phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '',
      wabaId: process.env.WHATSAPP_WABA_ID?.trim() || '',
      graphVersion: sanitizeGraphVersion(process.env.WHATSAPP_GRAPH_VERSION?.trim() || 'v21.0'),
      verifyToken: defaultVerify,
      evolutionBaseUrl: '',
      evolutionInstance: '',
      autoReplyEnabled: true,
    },
  };
}

export function sanitizeGraphVersion(v: string): string {
  return /^v\d+\.\d+$/.test(v) ? v : 'v21.0';
}

function maskToken(token: string): string {
  if (!token) return '';
  if (token.length <= 8) return '••••••••';
  return `••••${token.slice(-4)}`;
}

let cachedStore: PersistedStore | null = null;

export function readStore(): PersistedStore {
  if (cachedStore) return cachedStore;

  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedStore>;
      const fallback = createDefaultStore();
      cachedStore = {
        flows: Array.isArray(parsed.flows) && parsed.flows.length > 0 ? parsed.flows : fallback.flows,
        businessProfile: {
          ...fallback.businessProfile,
          ...(parsed.businessProfile ?? {}),
        },
        sessions: Array.isArray(parsed.sessions) && parsed.sessions.length > 0 ? parsed.sessions : fallback.sessions,
        logs: Array.isArray(parsed.logs) ? parsed.logs.slice(0, 200) : fallback.logs,
        connectionMeta: {
          ...fallback.connectionMeta,
          ...(parsed.connectionMeta ?? {}),
        },
      };
      return cachedStore;
    }
  } catch {
    // Fall back to fresh default store if file is unreadable/corrupted
  }

  cachedStore = createDefaultStore();
  saveStore(cachedStore);
  return cachedStore;
}

export function saveStore(store: PersistedStore): void {
  cachedStore = store;
  store.logs = store.logs.slice(0, 200);
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function setRuntimeSecrets(patch: Partial<RuntimeSecrets>): void {
  if (typeof patch.accessToken === 'string') {
    const t = patch.accessToken.trim();
    if (t) runtimeSecrets.accessToken = t;
    else delete runtimeSecrets.accessToken;
  }
  if (typeof patch.appSecret === 'string') {
    const s = patch.appSecret.trim();
    if (s) runtimeSecrets.appSecret = s;
    else delete runtimeSecrets.appSecret;
  }
  if (typeof patch.evolutionApiKey === 'string') {
    const k = patch.evolutionApiKey.trim();
    if (k) runtimeSecrets.evolutionApiKey = k;
    else delete runtimeSecrets.evolutionApiKey;
  }
}

export function getEffectiveCredentials(store: PersistedStore) {
  const envAccess = process.env.WHATSAPP_ACCESS_TOKEN?.trim() || '';
  const envPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
  const envWabaId = process.env.WHATSAPP_WABA_ID?.trim() || '';
  const envVerify = process.env.WHATSAPP_VERIFY_TOKEN?.trim() || '';
  const envSecret = process.env.WHATSAPP_APP_SECRET?.trim() || '';
  const envGraph = process.env.WHATSAPP_GRAPH_VERSION?.trim() || '';

  const accessToken = envAccess || runtimeSecrets.accessToken || '';
  const appSecret = envSecret || runtimeSecrets.appSecret || '';
  const evolutionApiKey = runtimeSecrets.evolutionApiKey || '';

  const phoneNumberId = envPhoneId || store.connectionMeta.phoneNumberId || '';
  const wabaId = envWabaId || store.connectionMeta.wabaId || '';
  const verifyToken = envVerify || store.connectionMeta.verifyToken || '';
  const graphVersion = sanitizeGraphVersion(envGraph || store.connectionMeta.graphVersion || 'v21.0');

  const sourceOfSecrets: 'env' | 'saved' | 'none' = envAccess
    ? 'env'
    : runtimeSecrets.accessToken
      ? 'saved'
      : 'none';

  return {
    mode: store.connectionMeta.mode,
    accessToken,
    appSecret,
    evolutionApiKey,
    phoneNumberId,
    wabaId,
    verifyToken,
    graphVersion,
    evolutionBaseUrl: store.connectionMeta.evolutionBaseUrl || '',
    evolutionInstance: store.connectionMeta.evolutionInstance || '',
    autoReplyEnabled: store.connectionMeta.autoReplyEnabled,
    sourceOfSecrets,
    lastWebhookAt: store.connectionMeta.lastWebhookAt,
    lastSentAt: store.connectionMeta.lastSentAt,
  };
}

export function getPublicConnectionSettings(store: PersistedStore): ConnectionSettingsPublic {
  const eff = getEffectiveCredentials(store);
  const configured =
    eff.mode === 'meta_cloud'
      ? Boolean(eff.accessToken && eff.phoneNumberId)
      : Boolean(eff.evolutionBaseUrl && eff.evolutionInstance && eff.evolutionApiKey);

  return {
    mode: eff.mode,
    phoneNumberId: eff.phoneNumberId,
    wabaId: eff.wabaId,
    graphVersion: eff.graphVersion,
    verifyToken: eff.verifyToken,
    hasAccessToken: Boolean(eff.accessToken),
    accessTokenMask: maskToken(eff.accessToken),
    hasAppSecret: Boolean(eff.appSecret),
    evolutionBaseUrl: eff.evolutionBaseUrl,
    evolutionInstance: eff.evolutionInstance,
    hasEvolutionApiKey: Boolean(eff.evolutionApiKey),
    autoReplyEnabled: eff.autoReplyEnabled,
    webhookPathMeta: '/api/webhook/whatsapp',
    webhookPathEvolution: '/api/webhook/evolution',
    sourceOfSecrets: eff.sourceOfSecrets,
    configured,
    lastWebhookAt: eff.lastWebhookAt,
    lastSentAt: eff.lastSentAt,
  };
}

export function appendLog(store: PersistedStore, entry: Omit<DispatchLog, 'id' | 'timestamp'>): DispatchLog {
  const log: DispatchLog = {
    id: `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  store.logs.unshift(log);
  store.logs = store.logs.slice(0, 200);
  return log;
}

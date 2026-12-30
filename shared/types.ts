export type MessageKind = 'reply_buttons' | 'cta_url' | 'list' | 'text';

export interface ReplyButtonOption {
  id: string;
  title: string;
  nextStepId?: string;
}

export interface CtaUrlConfig {
  label: string;
  url: string;
}

export interface ListRowOption {
  id: string;
  title: string;
  description?: string;
  nextStepId?: string;
}

export interface ListSection {
  title: string;
  rows: ListRowOption[];
}

export interface FlowStep {
  id: string;
  name: string;
  kind: MessageKind;
  header?: string;
  body: string;
  footer?: string;
  buttons?: ReplyButtonOption[];
  ctaUrl?: CtaUrlConfig;
  listButtonLabel?: string;
  listSections?: ListSection[];
  nextStepId?: string;
  delayMs?: number;
  generateProtocol?: boolean;
}

export type TriggerMode = 'any' | 'keyword' | 'first_message';

export interface AutomationFlow {
  id: string;
  name: string;
  description: string;
  active: boolean;
  triggerMode: TriggerMode;
  keywords: string[];
  entryStepId: string;
  fallbackText?: string;
  steps: FlowStep[];
  updatedAt: string;
}

export interface BusinessProfile {
  displayName: string;
  phoneDisplay: string;
  verified: boolean;
  brandColor: string;
  brandInitials: string;
  responseDelayMs: number;
}

export interface QuotedContext {
  senderName: string;
  previewText: string;
  messageId: string;
}

export interface ChatMessage {
  id: string;
  direction: 'in' | 'out';
  timestamp: string;
  dateLabel?: string;
  kind: MessageKind;
  header?: string;
  body: string;
  footer?: string;
  buttons?: ReplyButtonOption[];
  ctaUrl?: CtaUrlConfig;
  listButtonLabel?: string;
  listSections?: ListSection[];
  clickedButtonId?: string;
  buttonsDisabled?: boolean;
  quoted?: QuotedContext;
  status?: 'sent' | 'delivered' | 'read' | 'simulated' | 'failed';
  metaPayload?: Record<string, unknown>;
  stepId?: string;
  source?: 'simulator' | 'meta_cloud' | 'evolution' | 'baileys' | 'manual';
  errorMessage?: string;
}

export interface ChatSession {
  id: string;
  contactName: string;
  phone: string;
  channel: 'simulator' | 'meta_cloud' | 'evolution' | 'baileys';
  botPaused: boolean;
  protocolNumber?: string;
  activeFlowId?: string;
  pinnedFlowId?: string;
  lastStepId?: string;
  unreadCount: number;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface DispatchLog {
  id: string;
  timestamp: string;
  direction: 'inbound' | 'outbound';
  channel: 'meta_cloud' | 'evolution' | 'baileys' | 'simulator';
  phone: string;
  contactName: string;
  eventType: string;
  status: 'delivered' | 'simulated' | 'failed' | 'ignored';
  summary: string;
  httpStatus?: number;
  errorMessage?: string;
  payload?: Record<string, unknown>;
}

export type ConnectionMode = 'meta_cloud' | 'evolution';

export interface ConnectionSettingsPublic {
  mode: ConnectionMode;
  phoneNumberId: string;
  wabaId: string;
  graphVersion: string;
  verifyToken: string;
  hasAccessToken: boolean;
  accessTokenMask: string;
  hasAppSecret: boolean;
  evolutionBaseUrl: string;
  evolutionInstance: string;
  hasEvolutionApiKey: boolean;
  autoReplyEnabled: boolean;
  webhookPathMeta: string;
  webhookPathEvolution: string;
  sourceOfSecrets: 'env' | 'saved' | 'none';
  configured: boolean;
  lastWebhookAt?: string;
  lastSentAt?: string;
}

export type WaChannel = 'simulator' | 'meta_cloud' | 'evolution' | 'baileys';

export interface IncomingNormalizedEvent {
  channel: WaChannel;
  phone: string;
  contactName: string;
  text: string;
  buttonReplyId?: string;
  buttonReplyTitle?: string;
  listReplyId?: string;
  listReplyTitle?: string;
  externalMessageId?: string;
  rawPayload?: Record<string, unknown>;
}

export type DirectWaConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'awaiting_scan'
  | 'awaiting_code'
  | 'connected'
  | 'error';

export type DirectWaDeliveryMode = 'native_buttons' | 'text_numbered';

export interface DirectWaDiagnosticEvent {
  id: string;
  time: string;
  direction: 'in' | 'out' | 'system';
  peer: string;
  detail: string;
  status: 'ok' | 'pending' | 'delivered' | 'read' | 'ignored' | 'error';
}

export interface DirectWaStatus {
  state: DirectWaConnectionState;
  qrDataUrl?: string;
  pairingCode?: string;
  pairingPhone?: string;
  connectedPhone?: string;
  connectedName?: string;
  lastError?: string;
  deliveryMode: DirectWaDeliveryMode;
  autoReplyEnabled: boolean;
  lastInboundAt?: string;
  lastInboundFrom?: string;
  lastInboundText?: string;
  lastOutboundAt?: string;
  lastOutboundTo?: string;
  lastOutboundStatus?: 'sent' | 'server_ack' | 'delivered' | 'read' | 'error';
  recentEvents?: DirectWaDiagnosticEvent[];
  updatedAt: string;
}

export interface FlowValidationIssue {
  stepId?: string;
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface TemplateSummary {
  id: string;
  name: string;
  category: string;
  description: string;
  stepCount: number;
  flow: AutomationFlow;
}

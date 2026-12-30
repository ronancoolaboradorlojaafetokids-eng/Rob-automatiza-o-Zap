import type {
  AutomationFlow,
  BusinessProfile,
  ChatSession,
  ConnectionSettingsPublic,
  DirectWaDeliveryMode,
  DirectWaStatus,
  DispatchLog,
  TemplateSummary,
} from '../../shared/types';

export interface BootstrapPayload {
  flows: AutomationFlow[];
  businessProfile: BusinessProfile;
  sessions: ChatSession[];
  logs: DispatchLog[];
  connection: ConnectionSettingsPublic;
  directStatus: DirectWaStatus;
  templates: TemplateSummary[];
  appUrl: string;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || `Erro na requisição (${response.status})`);
  }
  return data;
}

export const api = {
  bootstrap: () => requestJson<BootstrapPayload>('/api/bootstrap'),

  getDirectStatus: () => requestJson<{ directStatus: DirectWaStatus }>('/api/whatsapp/direct/status'),

  pairDirectWhatsApp: (phone: string) =>
    requestJson<{ directStatus: DirectWaStatus }>('/api/whatsapp/direct/pair', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    }),

  startQrWhatsApp: () =>
    requestJson<{ directStatus: DirectWaStatus }>('/api/whatsapp/direct/qr', {
      method: 'POST',
    }),

  disconnectDirectWhatsApp: () =>
    requestJson<{ directStatus: DirectWaStatus }>('/api/whatsapp/direct/disconnect', {
      method: 'POST',
    }),

  updateDirectPreferences: (payload: {
    deliveryMode?: DirectWaDeliveryMode;
    autoReplyEnabled?: boolean;
  }) =>
    requestJson<{ directStatus: DirectWaStatus }>('/api/whatsapp/direct/preferences', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  testSendDirect: (payload: { toPhone: string; flowId?: string }) =>
    requestJson<{
      ok: boolean;
      modeUsed: string;
      resolvedPhone?: string;
      adjustedFrom9thDigit?: boolean;
      directStatus?: DirectWaStatus;
      logs: DispatchLog[];
    }>('/api/whatsapp/direct/test-send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createFlow: (flow: Partial<AutomationFlow>) =>
    requestJson<{ flow: AutomationFlow; flows: AutomationFlow[] }>('/api/flows', {
      method: 'POST',
      body: JSON.stringify(flow),
    }),

  updateFlow: (flow: AutomationFlow) =>
    requestJson<{ flow: AutomationFlow; flows: AutomationFlow[]; sessions?: ChatSession[] }>(
      `/api/flows/${encodeURIComponent(flow.id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(flow),
      },
    ),

  activateFlow: (id: string) =>
    requestJson<{ flow: AutomationFlow; flows: AutomationFlow[]; sessions?: ChatSession[] }>(
      `/api/flows/${encodeURIComponent(id)}/activate`,
      {
        method: 'POST',
      },
    ),

  deleteFlow: (id: string) =>
    requestJson<{ flows: AutomationFlow[] }>(`/api/flows/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  applyTemplate: (templateId: string) =>
    requestJson<{ flow: AutomationFlow; flows: AutomationFlow[] }>('/api/templates/apply', {
      method: 'POST',
      body: JSON.stringify({ templateId }),
    }),

  updateProfile: (profile: Partial<BusinessProfile>) =>
    requestJson<{ businessProfile: BusinessProfile }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(profile),
    }),

  simulate: (payload: {
    text?: string;
    buttonReplyId?: string;
    buttonReplyTitle?: string;
    listReplyId?: string;
    listReplyTitle?: string;
    preferredFlowId?: string;
  }) =>
    requestJson<{
      session: ChatSession;
      matchedFlowId?: string;
      logs: DispatchLog[];
    }>('/api/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  resetSimulator: () =>
    requestJson<{ session: ChatSession }>('/api/simulate/reset', {
      method: 'POST',
    }),

  getSessions: () => requestJson<{ sessions: ChatSession[] }>('/api/sessions'),

  openSession: (payload: { phone: string; contactName?: string }) =>
    requestJson<{
      session: ChatSession;
      sessions: ChatSession[];
      resolvedPhone: string;
      adjustedFrom9thDigit?: boolean;
    }>('/api/sessions/open', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  sendFlowToSession: (
    id: string,
    payload: { flowId: string; stepId?: string; onlySetFlow?: boolean },
  ) =>
    requestJson<{
      ok?: boolean;
      session: ChatSession;
      sessions: ChatSession[];
      sentCount: number;
      modeUsed?: string;
      resolvedPhone?: string;
      directStatus?: DirectWaStatus;
      logs: DispatchLog[];
    }>(`/api/sessions/${encodeURIComponent(id)}/send-flow`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSession: (id: string, patch: { botPaused?: boolean; unreadCount?: number }) =>
    requestJson<{ session: ChatSession }>(`/api/sessions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  sendManualMessage: (id: string, payload: { text?: string; stepId?: string }) =>
    requestJson<{ session: ChatSession }>(`/api/sessions/${encodeURIComponent(id)}/manual`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateConnection: (payload: Record<string, unknown>) =>
    requestJson<{ connection: ConnectionSettingsPublic }>('/api/connection', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  testSendReal: (payload: { toPhone: string; flowId?: string; stepId?: string }) =>
    requestJson<{ ok: boolean; messageId?: string; payload: Record<string, unknown>; logs: DispatchLog[] }>(
      '/api/whatsapp/test-send',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  testWebhookLocal: (payload: { phone: string; contactName: string; text: string }) =>
    requestJson<{ ok: boolean; processed: number; sessions: ChatSession[]; logs: DispatchLog[] }>(
      '/api/webhook/test-local',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  getLogs: () => requestJson<{ logs: DispatchLog[] }>('/api/logs'),
};

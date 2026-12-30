import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Inbox,
  LayoutGrid,
  MessageSquare,
  PlugZap,
  RotateCcw,
  Workflow,
  AlertTriangle,
} from 'lucide-react';
import type {
  AutomationFlow,
  BusinessProfile,
  ChatSession,
  ConnectionSettingsPublic,
  DirectWaDeliveryMode,
  DirectWaStatus,
  DispatchLog,
  TemplateSummary,
} from '../shared/types';
import { api } from './lib/api';
import { FlowEditor } from './components/FlowEditor';
import { WhatsAppPreview } from './components/WhatsAppPreview';
import { InboxView } from './components/InboxView';
import { ConnectionView } from './components/ConnectionView';
import { JsonPayloadModal } from './components/JsonPayloadModal';
import { TemplatesModal } from './components/TemplatesModal';

type ViewId = 'studio' | 'inbox' | 'connection';

interface ToastState {
  tone: 'success' | 'error';
  text: string;
}

export default function App() {
  const [view, setView] = useState<ViewId>('studio');
  const [mobileStudioTab, setMobileStudioTab] = useState<'editor' | 'preview'>('editor');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [flows, setFlows] = useState<AutomationFlow[]>([]);
  const [activeFlowId, setActiveFlowId] = useState<string>('');
  const [draftFlow, setDraftFlow] = useState<AutomationFlow | null>(null);
  const [dirty, setDirty] = useState(false);
  const [savingFlow, setSavingFlow] = useState(false);

  const [profile, setProfile] = useState<BusinessProfile | null>(null);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [logs, setLogs] = useState<DispatchLog[]>([]);
  const [connection, setConnection] = useState<ConnectionSettingsPublic | null>(null);
  const [directStatus, setDirectStatus] = useState<DirectWaStatus>({
    state: 'disconnected',
    deliveryMode: 'native_buttons',
    autoReplyEnabled: true,
    updatedAt: new Date().toISOString(),
  });
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [appUrl, setAppUrl] = useState('');

  const [simSending, setSimSending] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [jsonModal, setJsonModal] = useState<{
    title: string;
    subtitle?: string;
    payload: Record<string, unknown>;
  } | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = useCallback((tone: ToastState['tone'], text: string) => {
    setToast({ tone, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3200);
  }, []);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.bootstrap();
      setFlows(data.flows);
      const firstFlow = data.flows.find((f) => f.active) || data.flows[0];
      if (firstFlow) {
        setActiveFlowId(firstFlow.id);
        setDraftFlow(structuredClone(firstFlow));
      }
      setProfile(data.businessProfile);
      setSessions(data.sessions);
      setLogs(data.logs);
      setConnection(data.connection);
      setDirectStatus(data.directStatus);
      setTemplates(data.templates);
      setAppUrl(data.appUrl);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Não foi possível carregar os dados.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  // Refresh incoming sessions periodically when viewing Atendimentos
  useEffect(() => {
    if (view !== 'inbox') return;
    const timer = window.setInterval(async () => {
      try {
        const { sessions: latest } = await api.getSessions();
        setSessions(latest);
      } catch {
        // Silent background refresh
      }
    }, 8000);
    return () => window.clearInterval(timer);
  }, [view]);

  const simulatorSession = useMemo(() => {
    return sessions.find((s) => s.id === 'sim_default') || sessions[0] || null;
  }, [sessions]);

  function handleSelectFlow(id: string) {
    const found = flows.find((f) => f.id === id);
    if (!found) return;
    setActiveFlowId(found.id);
    setDraftFlow(structuredClone(found));
    setDirty(false);
  }

  function handleChangeDraft(updated: AutomationFlow) {
    setDraftFlow(updated);
    setDirty(true);
  }

  async function handleSaveFlow() {
    if (!draftFlow) return;
    setSavingFlow(true);
    try {
      const res = await api.updateFlow(draftFlow);
      setFlows(res.flows);
      if (res.sessions) setSessions(res.sessions);
      setDraftFlow(structuredClone(res.flow));
      setDirty(false);
      showToast('success', 'Fluxo salvo e pronto para responder no WhatsApp.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao salvar fluxo.');
    } finally {
      setSavingFlow(false);
    }
  }

  async function handleActivateFlow(id: string) {
    try {
      const res = await api.activateFlow(id);
      setFlows(res.flows);
      if (res.sessions) setSessions(res.sessions);
      setActiveFlowId(res.flow.id);
      setDraftFlow(structuredClone(res.flow));
      setDirty(false);
      showToast('success', `"${res.flow.name}" agora está ativo no WhatsApp!`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao ativar fluxo.');
    }
  }

  async function handleCreateFlow() {
    try {
      const res = await api.createFlow({
        name: `Novo fluxo ${flows.length + 1}`,
        description: 'Atendimento automático com botões clicáveis.',
        active: false,
        triggerMode: 'keyword',
        keywords: ['atendimento'],
        steps: [
          {
            id: `step_${Date.now()}`,
            name: 'Boas-vindas',
            kind: 'reply_buttons',
            body: 'Olá! Escolha uma das opções abaixo para continuar:',
            buttons: [
              { id: `btn_${Date.now()}_1`, title: 'Quero saber mais' },
              { id: `btn_${Date.now()}_2`, title: 'Falar com equipe' },
            ],
          },
        ],
      });
      setFlows(res.flows);
      setActiveFlowId(res.flow.id);
      setDraftFlow(structuredClone(res.flow));
      setDirty(false);
      showToast('success', 'Novo fluxo criado.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao criar fluxo.');
    }
  }

  async function handleDeleteFlow(id: string) {
    try {
      const res = await api.deleteFlow(id);
      setFlows(res.flows);
      const next = res.flows[0];
      if (next) {
        setActiveFlowId(next.id);
        setDraftFlow(structuredClone(next));
      }
      setDirty(false);
      showToast('success', 'Fluxo removido.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao excluir fluxo.');
    }
  }

  async function handleApplyTemplate(templateId: string) {
    try {
      const res = await api.applyTemplate(templateId);
      setFlows(res.flows);
      setActiveFlowId(res.flow.id);
      setDraftFlow(structuredClone(res.flow));
      setDirty(false);
      setTemplatesOpen(false);
      setView('studio');
      showToast('success', `Modelo "${res.flow.name}" aplicado.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao aplicar modelo.');
    }
  }

  function mergeUpdatedSession(updated: ChatSession) {
    setSessions((prev) => {
      const idx = prev.findIndex((s) => s.id === updated.id);
      if (idx === -1) return [updated, ...prev];
      const next = [...prev];
      next[idx] = updated;
      return next;
    });
  }

  async function handleSimulate(payload: {
    text?: string;
    buttonReplyId?: string;
    buttonReplyTitle?: string;
    listReplyId?: string;
    listReplyTitle?: string;
  }) {
    setSimSending(true);
    try {
      // Save unsaved draft automatically before simulating so edits take effect immediately
      if (dirty && draftFlow) {
        const saved = await api.updateFlow(draftFlow);
        setFlows(saved.flows);
        setDraftFlow(structuredClone(saved.flow));
        setDirty(false);
      }

      const res = await api.simulate({
        ...payload,
        preferredFlowId: activeFlowId || undefined,
      });
      mergeUpdatedSession(res.session);
      setLogs(res.logs);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Falha na simulação.');
    } finally {
      setSimSending(false);
    }
  }

  async function handleResetSimulator() {
    try {
      const res = await api.resetSimulator();
      mergeUpdatedSession(res.session);
      showToast('success', 'Conversa de teste reiniciada.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao reiniciar conversa.');
    }
  }

  async function handleTogglePause(sessionId: string, paused: boolean) {
    try {
      const res = await api.updateSession(sessionId, { botPaused: paused });
      mergeUpdatedSession(res.session);
      showToast('success', paused ? 'Robô pausado nesta conversa.' : 'Robô reativado.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao atualizar conversa.');
    }
  }

  async function handleSendManual(sessionId: string, payload: { text?: string; stepId?: string }) {
    try {
      const res = await api.sendManualMessage(sessionId, payload);
      mergeUpdatedSession(res.session);
      const { logs: latestLogs } = await api.getLogs();
      setLogs(latestLogs);
      showToast('success', 'Mensagem enviada na conversa.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao enviar mensagem.');
    }
  }

  async function handleOpenSession(payload: {
    phone: string;
    contactName?: string;
  }): Promise<ChatSession | null> {
    try {
      const res = await api.openSession(payload);
      setSessions(res.sessions);
      const note =
        res.adjustedFrom9thDigit && res.resolvedPhone
          ? ` (número ajustado para +${res.resolvedPhone})`
          : '';
      showToast('success', `Conversa aberta com ${res.session.contactName}${note}.`);
      return res.session;
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Não foi possível abrir a conversa.');
      return null;
    }
  }

  async function handleSendFlowToSession(
    sessionId: string,
    payload: { flowId: string; stepId?: string; onlySetFlow?: boolean },
  ) {
    try {
      const res = await api.sendFlowToSession(sessionId, payload);
      setSessions(res.sessions);
      setLogs(res.logs);
      if (res.directStatus) setDirectStatus(res.directStatus);
      const flowName = flows.find((f) => f.id === payload.flowId)?.name || 'fluxo selecionado';
      showToast(
        'success',
        payload.onlySetFlow
          ? `"${flowName}" ativado para esta conversa.`
          : `"${flowName}" enviado (${res.sentCount} mensagem(ns)).`,
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao enviar fluxo na conversa.');
    }
  }

  async function handleSaveConnection(payload: Record<string, unknown>) {
    try {
      const res = await api.updateConnection(payload);
      setConnection(res.connection);
      showToast('success', 'Configurações de conexão salvas.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao salvar conexão.');
    }
  }

  async function handleSaveProfile(patch: Partial<BusinessProfile>) {
    try {
      const res = await api.updateProfile(patch);
      setProfile(res.businessProfile);
      showToast('success', 'Perfil atualizado no simulador.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao atualizar perfil.');
    }
  }

  async function handleTestSendReal(payload: { toPhone: string; flowId?: string; stepId?: string }) {
    try {
      const res = await api.testSendReal(payload);
      setLogs(res.logs);
      showToast('success', 'Mensagem de teste enviada ao WhatsApp real.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Não foi possível enviar o teste real.');
    }
  }

  async function handleTestWebhookLocal(payload: {
    phone: string;
    contactName: string;
    text: string;
  }) {
    try {
      const res = await api.testWebhookLocal(payload);
      setSessions(res.sessions);
      setLogs(res.logs);
      showToast('success', 'Webhook processado! Veja a resposta em Atendimentos.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Falha ao simular webhook.');
    }
  }

  const handleRefreshDirectStatus = useCallback(async () => {
    try {
      const { directStatus: latest } = await api.getDirectStatus();
      setDirectStatus((prev) => {
        if (prev.state !== 'connected' && latest.state === 'connected') {
          showToast('success', 'WhatsApp conectado com sucesso!');
        }
        return latest;
      });
    } catch {
      // Ignore transient poll error
    }
  }, [showToast]);

  async function handlePairDirect(phone: string) {
    try {
      const { directStatus: latest } = await api.pairDirectWhatsApp(phone);
      setDirectStatus(latest);
      if (latest.pairingCode) {
        showToast('success', 'Código gerado! Cole no WhatsApp → Aparelhos conectados.');
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao gerar código.');
    }
  }

  async function handleStartQrDirect() {
    try {
      const { directStatus: latest } = await api.startQrWhatsApp();
      setDirectStatus(latest);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao gerar QR Code.');
    }
  }

  async function handleDisconnectDirect() {
    try {
      const { directStatus: latest } = await api.disconnectDirectWhatsApp();
      setDirectStatus(latest);
      showToast('success', 'WhatsApp desconectado.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao desconectar.');
    }
  }

  async function handleUpdateDirectPreferences(patch: {
    deliveryMode?: DirectWaDeliveryMode;
    autoReplyEnabled?: boolean;
  }) {
    try {
      const { directStatus: latest } = await api.updateDirectPreferences(patch);
      setDirectStatus(latest);
      showToast('success', 'Preferência atualizada.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Erro ao atualizar preferência.');
    }
  }

  async function handleTestSendDirect(payload: { toPhone: string; flowId?: string }) {
    try {
      const res = await api.testSendDirect(payload);
      setLogs(res.logs);
      if (res.directStatus) {
        setDirectStatus(res.directStatus);
      }
      const adjustedNote =
        res.adjustedFrom9thDigit && res.resolvedPhone
          ? ` (número ajustado para +${res.resolvedPhone})`
          : '';
      showToast(
        'success',
        res.modeUsed === 'native_buttons'
          ? `Enviado com botões${adjustedNote}. Se não aparecer, mude para Opções numeradas.`
          : `Enviado em opções numeradas${adjustedNote}.`,
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Não foi possível enviar o teste.');
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F6F8F7] flex items-center justify-center p-6">
        <div className="text-sm text-slate-600">Carregando ZapBotão...</div>
      </div>
    );
  }

  if (loadError || !draftFlow || !profile || !connection || !simulatorSession) {
    return (
      <div className="min-h-screen bg-[#F6F8F7] flex items-center justify-center p-6">
        <div className="max-w-md bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
          <AlertTriangle className="w-6 h-6 text-amber-600 mx-auto" />
          <h1 className="text-base font-semibold text-slate-900">Falha ao iniciar a plataforma</h1>
          <p className="text-xs text-slate-600">{loadError || 'Erro inesperado ao carregar dados.'}</p>
          <button
            type="button"
            onClick={() => void loadBootstrap()}
            className="h-9 px-4 rounded-lg bg-[#008069] text-white text-xs font-semibold hover:bg-[#006B58]"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: ViewId; label: string; icon: React.ReactNode }> = [
    { id: 'studio', label: 'Fluxos & Simulador', icon: <Workflow className="w-4 h-4 shrink-0" /> },
    { id: 'inbox', label: 'Atendimentos', icon: <Inbox className="w-4 h-4 shrink-0" /> },
    { id: 'connection', label: 'Conexão WhatsApp', icon: <PlugZap className="w-4 h-4 shrink-0" /> },
  ];

  const viewTitle =
    view === 'studio'
      ? 'Fluxos & Simulador'
      : view === 'inbox'
        ? 'Atendimentos'
        : 'Conexão WhatsApp';

  return (
    <div className="min-h-screen bg-[#F6F8F7] text-[#0F172A] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-[236px] shrink-0 bg-white border-r border-slate-200 flex-col justify-between sticky top-0 h-screen">
        <div>
          <div className="h-16 px-5 flex items-center border-b border-slate-200">
            <span className="text-[19px] font-bold tracking-tight text-slate-900 whitespace-nowrap">
              ZapBotão
            </span>
          </div>

          <nav className="p-3 space-y-1" aria-label="Navegação principal">
            {navItems.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#E7F3F0] text-[#006B58]'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="px-4 pt-4">
            <button
              type="button"
              onClick={() => setTemplatesOpen(true)}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-slate-500" />
              Explorar modelos
            </button>
          </div>
        </div>

        <div className="p-4 border-t border-slate-200 space-y-1 text-xs">
          <p className="font-medium text-slate-800">
            {directStatus.state === 'connected'
              ? 'WhatsApp conectado'
              : connection.configured
                ? 'API Oficial conectada'
                : 'Pronto para conectar'}
          </p>
          <p className="text-slate-500">
            {flows.filter((f) => f.active).length} fluxo(s) ativo(s) · {sessions.length} conversa(s)
          </p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (Clean single row — uncluttered on mobile) */}
        <header className="h-14 lg:h-16 px-4 lg:px-8 bg-white border-b border-slate-200 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              ZapBotão
            </span>
            <span className="hidden lg:inline text-sm text-slate-400">Workspace</span>
            <span className="hidden lg:inline text-sm text-slate-300">/</span>
            <h1 className="hidden lg:block text-[15px] font-semibold text-slate-900 truncate">
              {viewTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {view === 'studio' ? (
              <button
                type="button"
                onClick={() => void handleResetSimulator()}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Reiniciar teste</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setView('studio')}
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#008069] text-white text-xs font-semibold hover:bg-[#006B58] transition-colors whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Simulador</span>
              </button>
            )}
          </div>
        </header>

        {/* Mobile Navigation Strip */}
        <nav
          className="lg:hidden flex items-center gap-1 px-3 py-2 bg-white border-b border-slate-200 overflow-x-auto"
          aria-label="Navegação mobile"
        >
          {navItems.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`flex-1 min-w-fit flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap ${
                  active ? 'bg-[#E7F3F0] text-[#006B58]' : 'text-slate-600'
                }`}
              >
                {item.icon}
                {item.id === 'studio' ? 'Fluxos' : item.id === 'inbox' ? 'Inbox' : 'Conexão'}
              </button>
            );
          })}
        </nav>

        {/* Workspace Content */}
        <main className="flex-1 p-4 lg:p-7 max-w-[1440px] w-full mx-auto">
          {view === 'studio' && (
            <div className="space-y-4">
              {/* Mobile Studio Toggle */}
              <div className="lg:hidden flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => setMobileStudioTab('editor')}
                  className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
                    mobileStudioTab === 'editor'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  Editar mensagens
                </button>
                <button
                  type="button"
                  onClick={() => setMobileStudioTab('preview')}
                  className={`flex-1 py-2 text-xs font-semibold rounded-md transition-colors ${
                    mobileStudioTab === 'preview'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  Testar no WhatsApp
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
                {/* Left: Flow Editor */}
                <div
                  className={`lg:col-span-7 xl:col-span-8 min-w-0 ${
                    mobileStudioTab === 'preview' ? 'hidden lg:block' : 'block'
                  }`}
                >
                  <FlowEditor
                    flows={flows}
                    activeFlow={draftFlow}
                    saving={savingFlow}
                    dirty={dirty}
                    onSelectFlow={handleSelectFlow}
                    onCreateFlow={() => void handleCreateFlow()}
                    onDeleteFlow={(id) => void handleDeleteFlow(id)}
                    onChangeFlow={handleChangeDraft}
                    onSaveFlow={() => void handleSaveFlow()}
                    onActivateFlow={(id) => void handleActivateFlow(id)}
                    onInspectJson={(title, payload) => setJsonModal({ title, payload })}
                    onOpenTemplates={() => setTemplatesOpen(true)}
                  />
                </div>

                {/* Right: Authentic WhatsApp Phone Simulator */}
                <div
                  className={`lg:col-span-5 xl:col-span-4 lg:sticky lg:top-24 min-w-0 ${
                    mobileStudioTab === 'editor' ? 'hidden lg:block' : 'block'
                  }`}
                >
                  <div className="mb-2.5 flex items-center justify-between px-1 max-w-[390px] mx-auto">
                    <span className="text-xs font-medium text-slate-600">
                      Prévia interativa real
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleSimulate({ text: 'Oi' })}
                      className="text-xs font-semibold text-[#008069] hover:text-[#006B58] whitespace-nowrap"
                    >
                      Testar &quot;Oi&quot;
                    </button>
                  </div>

                  <WhatsAppPreview
                    profile={profile}
                    session={simulatorSession}
                    sending={simSending}
                    onSendText={(text) => void handleSimulate({ text })}
                    onClickButton={(id, title) =>
                      void handleSimulate({ buttonReplyId: id, buttonReplyTitle: title })
                    }
                    onSelectListRow={(id, title) =>
                      void handleSimulate({ listReplyId: id, listReplyTitle: title })
                    }
                    onReset={() => void handleResetSimulator()}
                    onInspectPayload={(msg) =>
                      msg.metaPayload &&
                      setJsonModal({
                        title: 'Payload oficial enviado',
                        subtitle: msg.body.slice(0, 72),
                        payload: msg.metaPayload,
                      })
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {view === 'inbox' && (
            <InboxView
              sessions={sessions}
              flows={flows}
              profile={profile}
              directConnected={directStatus.state === 'connected'}
              onTogglePause={(id, paused) => void handleTogglePause(id, paused)}
              onSendManual={handleSendManual}
              onOpenSession={handleOpenSession}
              onSendFlowToSession={handleSendFlowToSession}
            />
          )}

          {view === 'connection' && (
            <ConnectionView
              connection={connection}
              directStatus={directStatus}
              profile={profile}
              flows={flows}
              logs={logs}
              appUrl={appUrl}
              onPairDirect={handlePairDirect}
              onStartQrDirect={handleStartQrDirect}
              onDisconnectDirect={handleDisconnectDirect}
              onUpdateDirectPreferences={handleUpdateDirectPreferences}
              onTestSendDirect={handleTestSendDirect}
              onRefreshDirectStatus={handleRefreshDirectStatus}
              onSaveConnection={handleSaveConnection}
              onSaveProfile={handleSaveProfile}
              onTestSendReal={handleTestSendReal}
              onTestWebhookLocal={handleTestWebhookLocal}
              onInspectJson={(title, payload) => setJsonModal({ title, payload })}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <TemplatesModal
        open={templatesOpen}
        templates={templates}
        onClose={() => setTemplatesOpen(false)}
        onApply={(id) => void handleApplyTemplate(id)}
      />

      <JsonPayloadModal
        title={jsonModal?.title ?? ''}
        subtitle={jsonModal?.subtitle}
        payload={jsonModal?.payload ?? null}
        onClose={() => setJsonModal(null)}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium shadow-lg border ${
            toast.tone === 'success'
              ? 'bg-slate-900 text-white border-slate-800'
              : 'bg-red-600 text-white border-red-700'
          }`}
        >
          {toast.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-white shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}

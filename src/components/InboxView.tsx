import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CornerUpLeft,
  ExternalLink,
  List,
  Pause,
  Play,
  Plus,
  Search,
  Send,
  Workflow,
} from 'lucide-react';
import type { AutomationFlow, BusinessProfile, ChatSession } from '../../shared/types';
import { WhatsAppText } from './WhatsAppText';

interface InboxViewProps {
  sessions: ChatSession[];
  flows: AutomationFlow[];
  profile: BusinessProfile;
  directConnected: boolean;
  onTogglePause: (sessionId: string, paused: boolean) => void;
  onSendManual: (sessionId: string, payload: { text?: string; stepId?: string }) => Promise<void>;
  onOpenSession: (payload: { phone: string; contactName?: string }) => Promise<ChatSession | null>;
  onSendFlowToSession: (
    sessionId: string,
    payload: { flowId: string; stepId?: string; onlySetFlow?: boolean },
  ) => Promise<void>;
}

export function InboxView({
  sessions,
  flows,
  profile,
  directConnected,
  onTogglePause,
  onSendManual,
  onOpenSession,
  onSendFlowToSession,
}: InboxViewProps) {
  const [selectedId, setSelectedId] = useState<string>(sessions[0]?.id || '');
  const [query, setQuery] = useState('');
  const [channelFilter, setChannelFilter] = useState<'all' | 'real' | 'simulator'>('all');
  const [replyText, setReplyText] = useState('');
  const [quickStepId, setQuickStepId] = useState('');
  const [sending, setSending] = useState(false);

  // Open new conversation by phone number
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');
  const [openingChat, setOpeningChat] = useState(false);

  // Per-conversation flow selector
  const globalActiveFlowId = useMemo(
    () => flows.find((f) => f.active)?.id || flows[0]?.id || '',
    [flows],
  );
  const [chatFlowId, setChatFlowId] = useState<string>(globalActiveFlowId);
  const [sendingFlow, setSendingFlow] = useState(false);

  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      if (channelFilter === 'real' && s.channel === 'simulator') return false;
      if (channelFilter === 'simulator' && s.channel !== 'simulator') return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        s.contactName.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        (s.protocolNumber ?? '').includes(q)
      );
    });
  }, [sessions, query, channelFilter]);

  const activeSession =
    filteredSessions.find((s) => s.id === selectedId) || filteredSessions[0] || sessions[0];

  useEffect(() => {
    if (!activeSession) return;
    const preferred =
      activeSession.pinnedFlowId || activeSession.activeFlowId || globalActiveFlowId;
    if (flows.some((f) => f.id === preferred)) {
      setChatFlowId(preferred);
    } else if (globalActiveFlowId) {
      setChatFlowId(globalActiveFlowId);
    }
  }, [activeSession?.id, activeSession?.pinnedFlowId, activeSession?.activeFlowId, globalActiveFlowId, flows]);

  async function handleOpenNewChat(e: React.FormEvent) {
    e.preventDefault();
    if (!newPhone.trim()) return;
    setOpeningChat(true);
    try {
      const opened = await onOpenSession({
        phone: newPhone.trim(),
        contactName: newName.trim() || undefined,
      });
      if (opened) {
        setChannelFilter('all');
        setQuery('');
        setSelectedId(opened.id);
        setNewPhone('');
        setNewName('');
      }
    } finally {
      setOpeningChat(false);
    }
  }

  async function handleTriggerFlow(onlySetFlow: boolean) {
    if (!activeSession || !chatFlowId) return;
    setSendingFlow(true);
    try {
      await onSendFlowToSession(activeSession.id, {
        flowId: chatFlowId,
        onlySetFlow,
      });
    } finally {
      setSendingFlow(false);
    }
  }

  async function handleSubmitManual(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSession || (!replyText.trim() && !quickStepId)) return;
    setSending(true);
    try {
      await onSendManual(activeSession.id, {
        text: quickStepId ? undefined : replyText.trim(),
        stepId: quickStepId || undefined,
      });
      setReplyText('');
      setQuickStepId('');
    } finally {
      setSending(false);
    }
  }

  const selectedFlowObj = flows.find((f) => f.id === chatFlowId);
  const activeChannelLabel =
    activeSession?.channel === 'baileys'
      ? 'WhatsApp direto'
      : activeSession?.channel === 'meta_cloud'
        ? 'API Oficial'
        : activeSession?.channel === 'evolution'
          ? 'QR Externo'
          : 'Simulador';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 bg-white rounded-xl border border-slate-200 overflow-hidden min-h-[640px]">
      {/* Left Conversations List + New Chat by Phone */}
      <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
        <form
          onSubmit={handleOpenNewChat}
          className="p-4 border-b border-slate-200 bg-[#F8FAF9] space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900">
              Nova conversa por número
            </span>
            <span className="text-[11px] font-medium text-slate-500">
              {directConnected ? 'WhatsApp conectado' : 'Modo teste'}
            </span>
          </div>
          <div className="flex gap-2">
            <input
              type="tel"
              inputMode="tel"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="Ex: 62993059765"
              aria-label="Número de WhatsApp para iniciar conversa"
              className="flex-1 min-w-0 h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums"
            />
            <button
              type="submit"
              disabled={openingChat || newPhone.replace(/\D/g, '').length < 10}
              className="h-10 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-lg bg-[#008069] hover:bg-[#006B58] disabled:bg-slate-300 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {openingChat ? 'Abrindo...' : 'Abrir'}
            </button>
          </div>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nome do contato (opcional)"
            aria-label="Nome do contato"
            className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800 placeholder:text-slate-400"
          />
        </form>

        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar contato, número ou protocolo"
              aria-label="Buscar conversas"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'all', label: 'Todas' },
              { id: 'real', label: 'WhatsApp Real' },
              { id: 'simulator', label: 'Simulador' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setChannelFilter(tab.id as typeof channelFilter)}
                className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  channelFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto panel-scroll divide-y divide-slate-100 max-h-[420px] lg:max-h-none">
          {filteredSessions.length === 0 && (
            <div className="p-6 text-center text-xs text-slate-500">
              Nenhuma conversa encontrada com esse filtro.
            </div>
          )}
          {filteredSessions.map((s) => {
            const lastMsg = s.messages[s.messages.length - 1];
            const isSelected = activeSession?.id === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedId(s.id)}
                className={`w-full text-left px-4 py-3.5 transition-colors ${
                  isSelected ? 'bg-[#E7F3F0]/70' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 truncate">
                    {s.contactName}
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                    {lastMsg?.timestamp ?? ''}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  <span>{s.phone}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {s.channel === 'baileys'
                      ? 'WhatsApp direto'
                      : s.channel === 'meta_cloud'
                        ? 'API Oficial'
                        : s.channel === 'evolution'
                          ? 'QR Externo'
                          : 'Simulador'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 truncate mt-1.5">
                  {lastMsg ? lastMsg.body.replace(/[*_]/g, '') : 'Pronta para enviar fluxo'}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Active Conversation */}
      <div className="lg:col-span-8 flex flex-col min-w-0">
        {activeSession ? (
          <>
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900 truncate">
                  {activeSession.contactName}
                </h2>
                <p className="text-xs text-slate-500 tabular-nums truncate">
                  {activeSession.phone} · {activeChannelLabel}
                  {activeSession.protocolNumber && ` · Protocolo ${activeSession.protocolNumber}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onTogglePause(activeSession.id, !activeSession.botPaused)}
                className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  activeSession.botPaused
                    ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : 'border-[#008069]/30 bg-[#E7F3F0] text-[#006B58] hover:bg-[#d8ece7]'
                }`}
              >
                {activeSession.botPaused ? (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    Retomar automático
                  </>
                ) : (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    Pausar robô
                  </>
                )}
              </button>
            </div>

            {/* Per-Conversation Flow Trigger Bar */}
            <div className="px-4 sm:px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0">
                <Workflow className="w-3.5 h-3.5 text-[#008069]" />
                <span>Fluxo desta conversa</span>
              </div>
              <select
                value={chatFlowId}
                onChange={(e) => setChatFlowId(e.target.value)}
                aria-label="Escolher fluxo para esta conversa"
                className="w-full sm:flex-1 h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 min-w-0"
              >
                {flows.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                    {f.active ? ' (ativo)' : ''}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={sendingFlow || !chatFlowId}
                  onClick={() => void handleTriggerFlow(false)}
                  className="flex-1 sm:flex-none h-9 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-lg bg-[#008069] hover:bg-[#006B58] disabled:bg-slate-300 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingFlow ? 'Enviando...' : 'Enviar fluxo agora'}
                </button>
                <button
                  type="button"
                  disabled={sendingFlow || !chatFlowId}
                  onClick={() => void handleTriggerFlow(true)}
                  className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:text-slate-400 text-xs font-medium text-slate-700 transition-colors whitespace-nowrap"
                >
                  Só ativar
                </button>
              </div>
            </div>

            {activeSession.pinnedFlowId && selectedFlowObj && (
              <div className="px-4 sm:px-5 py-1.5 bg-[#E7F3F0]/60 border-b border-[#008069]/15 text-[11px] text-[#006B58]">
                Fluxo fixado nesta conversa: <strong>{selectedFlowObj.name}</strong>
              </div>
            )}

            <div className="flex-1 overflow-y-auto panel-scroll wa-wallpaper p-4 space-y-2.5 min-h-[280px] max-h-[460px]">
              {activeSession.messages.length === 0 ? (
                <div className="h-full min-h-[200px] flex items-center justify-center">
                  <div className="max-w-xs text-center bg-white/95 rounded-xl px-4 py-3 shadow-sm text-xs text-slate-600">
                    Conversa pronta com <strong>{activeSession.contactName}</strong>. Escolha um fluxo acima e toque em <strong>Enviar fluxo agora</strong>.
                  </div>
                </div>
              ) : (
                activeSession.messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.direction === 'in' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[82%] sm:max-w-[78%] rounded-xl overflow-hidden shadow-[0_1px_0.5px_rgba(11,20,26,0.12)] ${
                        msg.direction === 'in' ? 'bg-[#D9FDD3]' : 'bg-white'
                      }`}
                    >
                      <div className="px-3.5 py-2.5 text-[13px] text-[#111B21]">
                        {msg.direction === 'out' && (
                          <p className="text-[11px] font-semibold text-[#008069] mb-1 flex items-center gap-1">
                            <Bot className="w-3 h-3" />
                            {msg.source === 'manual' ? 'Resposta manual' : profile.displayName}
                          </p>
                        )}
                        {msg.direction === 'in' ? (
                          <div className="flex items-end gap-2">
                            <WhatsAppText text={msg.body} />
                            <span className="text-[10px] text-[#667781] tabular-nums shrink-0 translate-y-0.5">
                              {msg.timestamp}
                            </span>
                          </div>
                        ) : (
                          <>
                            <WhatsAppText text={msg.body} />
                            <div className="text-[10px] text-[#667781] text-right mt-1 tabular-nums">
                              {msg.timestamp}
                            </div>
                          </>
                        )}
                      </div>
                      {msg.kind === 'reply_buttons' && msg.buttons && (
                        <div className="border-t border-[#E9EDEF] divide-y divide-[#E9EDEF]">
                          {msg.buttons.map((b) => (
                            <div
                              key={b.id}
                              className={`px-3 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 ${
                                msg.buttonsDisabled ? 'text-[#8696A0]' : 'text-[#008069]'
                              }`}
                            >
                              <CornerUpLeft className="w-3.5 h-3.5" />
                              {b.title}
                            </div>
                          ))}
                        </div>
                      )}
                      {msg.kind === 'cta_url' && msg.ctaUrl && (
                        <div className="border-t border-[#E9EDEF] px-3 py-2 text-xs font-semibold text-[#008069] flex items-center justify-center gap-1.5">
                          <ExternalLink className="w-3.5 h-3.5" />
                          {msg.ctaUrl.label}
                        </div>
                      )}
                      {msg.kind === 'list' && (
                        <div className="border-t border-[#E9EDEF] px-3 py-2 text-xs font-semibold text-[#008069] flex items-center justify-center gap-1.5">
                          <List className="w-3.5 h-3.5" />
                          {msg.listButtonLabel || 'Ver opções'}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={handleSubmitManual}
              className="p-3.5 border-t border-slate-200 bg-white space-y-2"
            >
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <select
                  value={quickStepId}
                  onChange={(e) => setQuickStepId(e.target.value)}
                  aria-label="Ou disparar etapa de um fluxo"
                  className="w-full sm:w-auto sm:max-w-[240px] h-10 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-700 bg-white"
                >
                  <option value="">Texto manual...</option>
                  {flows.map((f) => {
                    if (f.steps.length === 0) return null;
                    return (
                      <optgroup key={f.id} label={f.name}>
                        {f.steps.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>
                {!quickStepId && (
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Escreva uma resposta manual..."
                    className="w-full sm:flex-1 h-10 px-3 rounded-lg border border-slate-300 text-sm text-slate-900"
                  />
                )}
                <button
                  type="submit"
                  disabled={sending || (!replyText.trim() && !quickStepId)}
                  className="h-10 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-[#008069] hover:bg-[#006B58] disabled:bg-slate-300 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  Enviar
                </button>
              </div>
            </form>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
            Informe um número ao lado ou selecione uma conversa.
          </div>
        )}
      </div>
    </div>
  );
}

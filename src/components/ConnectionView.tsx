import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  QrCode,
  Save,
  Send,
  Smartphone,
  Webhook,
} from 'lucide-react';
import type {
  AutomationFlow,
  BusinessProfile,
  ConnectionSettingsPublic,
  DirectWaDeliveryMode,
  DirectWaStatus,
  DispatchLog,
} from '../../shared/types';

interface ConnectionViewProps {
  connection: ConnectionSettingsPublic;
  directStatus: DirectWaStatus;
  profile: BusinessProfile;
  flows: AutomationFlow[];
  logs: DispatchLog[];
  appUrl: string;
  onPairDirect: (phone: string) => Promise<void>;
  onStartQrDirect: () => Promise<void>;
  onDisconnectDirect: () => Promise<void>;
  onUpdateDirectPreferences: (patch: {
    deliveryMode?: DirectWaDeliveryMode;
    autoReplyEnabled?: boolean;
  }) => Promise<void>;
  onTestSendDirect: (payload: { toPhone: string; flowId?: string }) => Promise<void>;
  onRefreshDirectStatus: () => Promise<void>;
  onSaveConnection: (payload: Record<string, unknown>) => Promise<void>;
  onSaveProfile: (profile: Partial<BusinessProfile>) => Promise<void>;
  onTestSendReal: (payload: { toPhone: string; flowId?: string; stepId?: string }) => Promise<void>;
  onTestWebhookLocal: (payload: { phone: string; contactName: string; text: string }) => Promise<void>;
  onInspectJson: (title: string, payload: Record<string, unknown>) => void;
}

export function ConnectionView({
  connection,
  directStatus,
  profile,
  flows,
  logs,
  appUrl,
  onPairDirect,
  onStartQrDirect,
  onDisconnectDirect,
  onUpdateDirectPreferences,
  onTestSendDirect,
  onRefreshDirectStatus,
  onSaveConnection,
  onSaveProfile,
  onTestSendReal,
  onTestWebhookLocal,
  onInspectJson,
}: ConnectionViewProps) {
  const [tab, setTab] = useState<'quick' | 'official'>('quick');
  const [quickMethod, setQuickMethod] = useState<'code' | 'qr'>('code');
  const [pairPhone, setPairPhone] = useState('');
  const [pairingBusy, setPairingBusy] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);
  const [disconnectBusy, setDisconnectBusy] = useState(false);
  const [directTestPhone, setDirectTestPhone] = useState('');
  const [directTestFlowId, setDirectTestFlowId] = useState(flows[0]?.id || '');
  const [directTestBusy, setDirectTestBusy] = useState(false);

  // Meta official API state
  const [phoneNumberId, setPhoneNumberId] = useState(connection.phoneNumberId);
  const [wabaId, setWabaId] = useState(connection.wabaId);
  const [verifyToken, setVerifyToken] = useState(connection.verifyToken);
  const [accessToken, setAccessToken] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [autoReplyEnabled, setAutoReplyEnabled] = useState(connection.autoReplyEnabled);
  const [saving, setSaving] = useState(false);

  // Profile state
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [brandInitials, setBrandInitials] = useState(profile.brandInitials);
  const [brandColor, setBrandColor] = useState(profile.brandColor);
  const [verified, setVerified] = useState(profile.verified);

  // Test send Meta API
  const [testPhone, setTestPhone] = useState('');
  const [testFlowId, setTestFlowId] = useState(flows[0]?.id || '');
  const [testingSend, setTestingSend] = useState(false);

  // Local webhook test
  const [simPhone, setSimPhone] = useState('5562998887766');
  const [simName, setSimName] = useState('João Silva');
  const [simText, setSimText] = useState('Oi');
  const [testingWebhook, setTestingWebhook] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Sync test flow selectors when the active flow changes
  useEffect(() => {
    const active = flows.find((f) => f.active) || flows[0];
    if (active) {
      setDirectTestFlowId(active.id);
      setTestFlowId(active.id);
    }
  }, [flows]);

  // Poll direct WhatsApp status while pairing AND while connected so live activity updates automatically
  useEffect(() => {
    const intervalMs =
      directStatus.state === 'connecting' ||
      directStatus.state === 'awaiting_code' ||
      directStatus.state === 'awaiting_scan'
        ? 2500
        : directStatus.state === 'connected'
          ? 4500
          : 0;
    if (!intervalMs) return;
    const timer = window.setInterval(() => {
      void onRefreshDirectStatus();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [directStatus.state, onRefreshDirectStatus]);

  const resolvedOrigin = appUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const fullWebhookMeta = `${resolvedOrigin}${connection.webhookPathMeta}`;

  async function copyText(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore if clipboard blocked
    }
  }

  async function handleRequestPairCode(e: React.FormEvent) {
    e.preventDefault();
    if (!pairPhone.trim()) return;
    setPairingBusy(true);
    try {
      await onPairDirect(pairPhone.trim());
    } finally {
      setPairingBusy(false);
    }
  }

  async function handleStartQr() {
    setQuickMethod('qr');
    setQrBusy(true);
    try {
      await onStartQrDirect();
    } finally {
      setQrBusy(false);
    }
  }

  async function handleDisconnect() {
    setDisconnectBusy(true);
    try {
      await onDisconnectDirect();
    } finally {
      setDisconnectBusy(false);
    }
  }

  async function handleDirectTest(e: React.FormEvent) {
    e.preventDefault();
    setDirectTestBusy(true);
    try {
      await onTestSendDirect({ toPhone: directTestPhone, flowId: directTestFlowId });
    } finally {
      setDirectTestBusy(false);
    }
  }

  async function handleSaveMeta(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveConnection({
        mode: 'meta_cloud',
        phoneNumberId,
        wabaId,
        verifyToken,
        autoReplyEnabled,
        ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
        ...(appSecret.trim() ? { appSecret: appSecret.trim() } : {}),
      });
      setAccessToken('');
      setAppSecret('');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveBrand(e: React.FormEvent) {
    e.preventDefault();
    await onSaveProfile({ displayName, brandInitials, brandColor, verified });
  }

  async function handleTestReal(e: React.FormEvent) {
    e.preventDefault();
    setTestingSend(true);
    try {
      await onTestSendReal({ toPhone: testPhone, flowId: testFlowId });
    } finally {
      setTestingSend(false);
    }
  }

  async function handleLocalWebhookTest(e: React.FormEvent) {
    e.preventDefault();
    setTestingWebhook(true);
    try {
      await onTestWebhookLocal({ phone: simPhone, contactName: simName, text: simText });
    } finally {
      setTestingWebhook(false);
    }
  }

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Mode Switcher */}
      <div className="inline-flex w-full sm:w-auto p-1 bg-slate-200/75 rounded-lg gap-1">
        <button
          type="button"
          onClick={() => setTab('quick')}
          className={`flex-1 sm:flex-none px-4 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
            tab === 'quick' ? 'bg-white text-[#006B58] shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Conectar rápido
        </button>
        <button
          type="button"
          onClick={() => setTab('official')}
          className={`flex-1 sm:flex-none px-4 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
            tab === 'official' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          API Oficial (Meta)
        </button>
      </div>

      {/* TAB 1: DIRECT CONNECTION (EASY — CODE OR QR) */}
      {tab === 'quick' && (
        <div className="space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {directStatus.state === 'connected'
                    ? 'Seu WhatsApp está conectado'
                    : 'Conecte seu WhatsApp em segundos'}
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  {directStatus.state === 'connected'
                    ? 'Qualquer mensagem recebida já ativa seu fluxo automático.'
                    : 'Escolha conectar pelo número (mais fácil no celular) ou por QR Code.'}
                </p>
              </div>
              <span
                className={`text-xs font-semibold whitespace-nowrap ${
                  directStatus.state === 'connected'
                    ? 'text-emerald-700'
                    : directStatus.state === 'error'
                      ? 'text-red-600'
                      : 'text-slate-500'
                }`}
              >
                {directStatus.state === 'connected'
                  ? 'Conectado'
                  : directStatus.state === 'awaiting_code'
                    ? 'Aguardando código'
                    : directStatus.state === 'awaiting_scan'
                      ? 'Aguardando leitura'
                      : directStatus.state === 'connecting'
                        ? 'Conectando...'
                        : directStatus.state === 'error'
                          ? 'Falha na conexão'
                          : 'Desconectado'}
              </span>
            </div>

            {directStatus.lastError && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
                {directStatus.lastError}
              </div>
            )}

            {/* CONNECTED STATE */}
            {directStatus.state === 'connected' ? (
              <div className="space-y-5 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-[#E7F3F0] flex items-center justify-center text-[#008069] shrink-0">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {directStatus.connectedName || 'WhatsApp conectado'}
                      </p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        +{directStatus.connectedPhone || directStatus.pairingPhone}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDisconnect()}
                    disabled={disconnectBusy}
                    className="h-9 inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    {disconnectBusy ? 'Saindo...' : 'Desconectar'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={directStatus.autoReplyEnabled}
                      onChange={(e) =>
                        void onUpdateDirectPreferences({ autoReplyEnabled: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#008069] rounded"
                    />
                    <span className="text-xs font-medium text-slate-800">
                      Responder automático qualquer mensagem
                    </span>
                  </label>

                  <div>
                    <label htmlFor="delivery-mode" className="sr-only">
                      Modo de envio dos botões
                    </label>
                    <select
                      id="delivery-mode"
                      value={directStatus.deliveryMode}
                      onChange={(e) =>
                        void onUpdateDirectPreferences({
                          deliveryMode: e.target.value as DirectWaDeliveryMode,
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs bg-white text-slate-800"
                    >
                      <option value="native_buttons">Tentar botões clicáveis nativos (+ fallback)</option>
                      <option value="text_numbered">Sempre opções numeradas (1, 2, 3)</option>
                    </select>
                  </div>
                </div>

                <form
                  onSubmit={handleDirectTest}
                  className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2"
                >
                  <input
                    type="tel"
                    value={directTestPhone}
                    onChange={(e) => setDirectTestPhone(e.target.value)}
                    placeholder="Ex: 62993059765"
                    aria-label="Número para teste direto"
                    className="w-full sm:flex-1 h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                  />
                  <select
                    value={directTestFlowId}
                    onChange={(e) => setDirectTestFlowId(e.target.value)}
                    aria-label="Fluxo de teste"
                    className="h-10 px-3 rounded-lg border border-slate-300 text-xs bg-white"
                  >
                    {flows.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={directTestBusy || !directTestPhone.trim()}
                    className="h-10 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-[#008069] hover:bg-[#006B58] disabled:bg-slate-300 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {directTestBusy ? 'Enviando...' : 'Testar agora'}
                  </button>
                </form>

                {/* Live Delivery & Inbound Summary */}
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2.5">
                      <span className="block text-[11px] text-slate-500">Última recebida</span>
                      <span className="block font-medium text-slate-900 mt-0.5 truncate">
                        {directStatus.lastInboundText
                          ? `"${directStatus.lastInboundText}"`
                          : 'Aguardando mensagem...'}
                      </span>
                    </div>
                    <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2.5">
                      <span className="block text-[11px] text-slate-500">Último envio</span>
                      <span className="block font-medium text-slate-900 font-mono tabular-nums mt-0.5 truncate">
                        {directStatus.lastOutboundTo
                          ? `+${directStatus.lastOutboundTo}`
                          : 'Nenhum envio ainda'}
                      </span>
                    </div>
                    <div className="rounded-lg bg-slate-50 border border-slate-200/80 px-3 py-2.5">
                      <span className="block text-[11px] text-slate-500">Entrega no celular</span>
                      <span
                        className={`block font-semibold mt-0.5 ${
                          directStatus.lastOutboundStatus === 'delivered' ||
                          directStatus.lastOutboundStatus === 'read'
                            ? 'text-emerald-700'
                            : directStatus.lastOutboundStatus === 'error'
                              ? 'text-red-600'
                              : 'text-slate-700'
                        }`}
                      >
                        {directStatus.lastOutboundStatus === 'read'
                          ? 'Visualizada'
                          : directStatus.lastOutboundStatus === 'delivered'
                            ? 'Entregue no celular'
                            : directStatus.lastOutboundStatus === 'server_ack'
                              ? 'Aceita pelo WhatsApp'
                              : directStatus.lastOutboundStatus === 'sent'
                                ? 'Enviada (aguardando confirmação)'
                                : directStatus.lastOutboundStatus === 'error'
                                  ? 'Recusada pelo WhatsApp'
                                  : 'Aguardando teste'}
                      </span>
                    </div>
                  </div>

                  {directStatus.recentEvents && directStatus.recentEvents.length > 0 && (
                    <div className="rounded-lg border border-slate-200 divide-y divide-slate-100">
                      <div className="px-3 py-2 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        Atividade recente do WhatsApp
                      </div>
                      {directStatus.recentEvents.slice(0, 6).map((evt) => (
                        <div
                          key={evt.id}
                          className="px-3 py-2 flex items-start justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums mr-2">
                              {new Date(evt.time).toLocaleTimeString('pt-BR', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            <span className="text-slate-800">{evt.detail}</span>
                          </div>
                          <span
                            className={`text-[11px] font-medium shrink-0 whitespace-nowrap ${
                              evt.status === 'error'
                                ? 'text-red-600'
                                : evt.status === 'delivered' || evt.status === 'read'
                                  ? 'text-emerald-700'
                                  : evt.status === 'ignored'
                                    ? 'text-slate-400'
                                    : 'text-slate-600'
                            }`}
                          >
                            {evt.status === 'delivered'
                              ? 'Entregue'
                              : evt.status === 'read'
                                ? 'Lida'
                                : evt.status === 'error'
                                  ? 'Erro'
                                  : evt.status === 'ignored'
                                    ? 'Ignorada'
                                    : evt.status === 'pending'
                                      ? 'Enviada'
                                      : 'Ok'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* DISCONNECTED / PAIRING STATE */
              <div className="space-y-5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setQuickMethod('code')}
                    className={`h-11 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                      quickMethod === 'code'
                        ? 'border-[#008069] bg-[#E7F3F0] text-[#006B58]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Smartphone className="w-4 h-4 shrink-0" />
                    Por número
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleStartQr()}
                    disabled={qrBusy}
                    className={`h-11 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                      quickMethod === 'qr'
                        ? 'border-[#008069] bg-[#E7F3F0] text-[#006B58]'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {qrBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <QrCode className="w-4 h-4 shrink-0" />
                    )}
                    Por QR Code
                  </button>
                </div>

                {/* Method A: 8-digit pairing code (perfect on mobile!) */}
                {quickMethod === 'code' && (
                  <div className="space-y-4">
                    <form onSubmit={handleRequestPairCode} className="flex flex-col sm:flex-row gap-2.5">
                      <div className="flex-1">
                        <label htmlFor="pair-phone" className="block text-xs font-medium text-slate-700 mb-1">
                          Digite seu número de WhatsApp com DDD
                        </label>
                        <input
                          id="pair-phone"
                          type="tel"
                          inputMode="tel"
                          value={pairPhone}
                          onChange={(e) => setPairPhone(e.target.value)}
                          placeholder="62993059765"
                          className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-base font-mono tabular-nums"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={pairingBusy || !pairPhone.trim()}
                        className="sm:self-end h-11 px-5 rounded-lg bg-[#008069] hover:bg-[#006B58] disabled:bg-slate-300 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                      >
                        {pairingBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                        {pairingBusy ? 'Gerando...' : 'Gerar código'}
                      </button>
                    </form>

                    {directStatus.pairingCode && (
                      <div className="rounded-xl bg-[#E7F3F0]/65 border border-[#008069]/30 p-5 text-center space-y-3">
                        <p className="text-xs font-medium text-[#006B58]">
                          Seu código de conexão
                        </p>
                        <p
                          className="text-3xl font-mono font-bold tracking-[0.14em] text-slate-900 tabular-nums select-all"
                          data-testid="pairing-code-value"
                        >
                          {directStatus.pairingCode}
                        </p>
                        <button
                          type="button"
                          onClick={() => void copyText('pair', directStatus.pairingCode!)}
                          className="h-9 inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#008069] hover:bg-[#006B58] text-white text-xs font-semibold transition-colors"
                        >
                          {copiedKey === 'pair' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedKey === 'pair' ? 'Código copiado!' : 'Copiar código'}
                        </button>
                      </div>
                    )}

                    <ol className="text-xs text-slate-600 space-y-1.5 list-decimal list-inside pt-1">
                      <li>Abra o WhatsApp e toque em <strong>Aparelhos conectados</strong>.</li>
                      <li>Toque em <strong>Conectar aparelho</strong> → <strong>Conectar com número de telefone</strong>.</li>
                      <li>Cole o código de 8 dígitos acima e aguarde conectar aqui automaticamente.</li>
                    </ol>
                  </div>
                )}

                {/* Method B: QR Code */}
                {quickMethod === 'qr' && (
                  <div className="flex flex-col items-center justify-center py-4 space-y-3">
                    {directStatus.qrDataUrl ? (
                      <>
                        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-sm">
                          <img
                            src={directStatus.qrDataUrl}
                            alt="QR Code para conectar o WhatsApp"
                            className="w-56 h-56 block"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                        <p className="text-xs text-slate-600 text-center max-w-xs">
                          No WhatsApp, abra <strong>Aparelhos conectados → Conectar aparelho</strong> e aponte a câmera para o QR Code.
                        </p>
                      </>
                    ) : (
                      <div className="w-56 h-56 rounded-xl bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 p-4 text-center">
                        <Loader2 className="w-5 h-5 animate-spin text-[#008069]" />
                        <span>Gerando QR Code do WhatsApp...</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <p className="text-[11px] text-slate-500 leading-relaxed pt-3 border-t border-slate-100">
              Nota: na conexão direta, o WhatsApp pode limitar botões clicáveis nativos em alguns aparelhos — quando isso ocorrer, o sistema envia opções numeradas automaticamente. Para garantia total dos botões pela Meta, use a aba <strong>API Oficial (Meta)</strong>.
            </p>
          </div>

          {/* Compact Simulator Brand Profile */}
          <form
            onSubmit={handleSaveBrand}
            className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">
              Nome e cor do seu perfil no simulador
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-5">
                <label htmlFor="quick-brand-name" className="block text-xs text-slate-600 mb-1">
                  Nome exibido
                </label>
                <input
                  id="quick-brand-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="quick-brand-initials" className="block text-xs text-slate-600 mb-1">
                  Sigla
                </label>
                <input
                  id="quick-brand-initials"
                  type="text"
                  maxLength={2}
                  value={brandInitials}
                  onChange={(e) => setBrandInitials(e.target.value.toUpperCase())}
                  className="w-full h-9 px-2 rounded-lg border border-slate-300 text-sm font-bold text-center"
                />
              </div>
              <div className="sm:col-span-2 flex items-center h-9 gap-2">
                <input
                  type="color"
                  value={brandColor}
                  onChange={(e) => setBrandColor(e.target.value)}
                  aria-label="Cor do avatar"
                  className="w-8 h-8 rounded cursor-pointer border border-slate-200"
                />
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={verified}
                    onChange={(e) => setVerified(e.target.checked)}
                    className="w-4 h-4 accent-[#008069] rounded"
                  />
                  Verificado
                </label>
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  className="w-full h-9 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
                >
                  Salvar perfil
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* TAB 2: META CLOUD API (OFFICIAL) */}
      {tab === 'official' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <form
              onSubmit={handleSaveMeta}
              className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Credenciais da API Oficial (Meta)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Garante botões clicáveis nativos idênticos às suas imagens.
                  </p>
                </div>
                <a
                  href="https://developers.facebook.com/apps/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#008069] hover:underline whitespace-nowrap shrink-0"
                >
                  Abrir Meta
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="phone-number-id" className="block text-xs font-medium text-slate-700 mb-1">
                    Phone Number ID
                  </label>
                  <input
                    id="phone-number-id"
                    type="text"
                    value={phoneNumberId}
                    onChange={(e) => setPhoneNumberId(e.target.value)}
                    placeholder="Ex: 109827364512345"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="waba-id" className="block text-xs font-medium text-slate-700 mb-1">
                    WABA ID (opcional)
                  </label>
                  <input
                    id="waba-id"
                    type="text"
                    value={wabaId}
                    onChange={(e) => setWabaId(e.target.value)}
                    placeholder="Ex: 210984512398712"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="access-token" className="block text-xs font-medium text-slate-700 mb-1">
                  Access Token permanente{' '}
                  {connection.hasAccessToken && (
                    <span className="text-[#008069] font-normal">
                      ({connection.accessTokenMask})
                    </span>
                  )}
                </label>
                <input
                  id="access-token"
                  type="password"
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  placeholder={connection.hasAccessToken ? 'Deixe vazio para manter o atual' : 'Cole seu token EAAG...'}
                  autoComplete="off"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                />
                <p className="text-[11px] text-slate-500 mt-1.5 leading-snug">
                  <KeyRound className="w-3 h-3 inline mr-1 -mt-0.5 text-slate-400" />
                  Para manter salvo após reiniciar, use <code className="font-mono break-all">WHATSAPP_ACCESS_TOKEN</code> em Secrets.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="verify-token" className="block text-xs font-medium text-slate-700 mb-1">
                    Verify Token
                  </label>
                  <input
                    id="verify-token"
                    type="text"
                    value={verifyToken}
                    onChange={(e) => setVerifyToken(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="app-secret" className="block text-xs font-medium text-slate-700 mb-1">
                    App Secret (opcional)
                  </label>
                  <input
                    id="app-secret"
                    type="password"
                    value={appSecret}
                    onChange={(e) => setAppSecret(e.target.value)}
                    placeholder={connection.hasAppSecret ? 'Configurado' : 'Recomendado'}
                    autoComplete="off"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoReplyEnabled}
                    onChange={(e) => setAutoReplyEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#008069] rounded"
                  />
                  <span className="text-xs font-medium text-slate-700">
                    Resposta automática ativa
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#008069] hover:bg-[#006B58] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Salvando...' : 'Salvar conexão'}
                </button>
              </div>
            </form>

            <div className="lg:col-span-5 space-y-5">
              <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Webhook className="w-4 h-4 text-[#008069]" />
                  Webhook da Meta
                </div>
                <div className="space-y-2.5">
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500 mb-1">
                      URL de callback
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        readOnly
                        value={fullWebhookMeta}
                        className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-700 min-w-0"
                      />
                      <button
                        type="button"
                        onClick={() => void copyText('url', fullWebhookMeta)}
                        className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 shrink-0"
                      >
                        {copiedKey === 'url' ? <Check className="w-3.5 h-3.5 text-[#008069]" /> : <Copy className="w-3.5 h-3.5" />}
                        Copiar
                      </button>
                    </div>
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-500 mb-1">
                      Token de verificação
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        readOnly
                        value={connection.verifyToken}
                        className="flex-1 h-9 px-2.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-700 min-w-0"
                      />
                      <button
                        type="button"
                        onClick={() => void copyText('vt', connection.verifyToken)}
                        className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 shrink-0"
                      >
                        {copiedKey === 'vt' ? <Check className="w-3.5 h-3.5 text-[#008069]" /> : <Copy className="w-3.5 h-3.5" />}
                        Copiar
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <form
                onSubmit={handleTestReal}
                className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
              >
                <h3 className="text-sm font-semibold text-slate-900">
                  Testar envio pela Meta API
                </h3>
                <input
                  type="text"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  placeholder="5562999999999"
                  aria-label="Número WhatsApp de destino"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm font-mono tabular-nums"
                />
                <select
                  value={testFlowId}
                  onChange={(e) => setTestFlowId(e.target.value)}
                  aria-label="Fluxo para teste real"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
                >
                  {flows.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={testingSend || !testPhone.trim()}
                  className="w-full h-9 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-[#008069] hover:bg-[#006B58] disabled:bg-slate-300 text-white text-xs font-semibold transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  {testingSend ? 'Enviando...' : 'Enviar teste real'}
                </button>
              </form>
            </div>
          </div>

          <form
            onSubmit={handleLocalWebhookTest}
            className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">
              Simular chegada de mensagem (Webhook)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="text"
                value={simPhone}
                onChange={(e) => setSimPhone(e.target.value)}
                placeholder="Telefone"
                aria-label="Telefone do contato simulado"
                className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-mono tabular-nums"
              />
              <input
                type="text"
                value={simName}
                onChange={(e) => setSimName(e.target.value)}
                placeholder="Nome"
                aria-label="Nome do contato simulado"
                className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
              />
              <input
                type="text"
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                placeholder="Oi"
                aria-label="Mensagem recebida simulada"
                className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
              />
              <button
                type="submit"
                disabled={testingWebhook}
                className="h-9 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <Webhook className="w-3.5 h-3.5" />
                {testingWebhook ? 'Processando...' : 'Testar webhook'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Compact Event History Table (always available at bottom) */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Histórico de eventos
          </h3>
          <span className="text-xs text-slate-500 tabular-nums">{logs.length} registro(s)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
              <tr>
                <th className="py-2.5 px-4 whitespace-nowrap">Hora</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Contato</th>
                <th className="py-2.5 px-4">Resumo</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">JSON</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 px-4 text-center text-slate-500">
                    Nenhum evento registrado ainda.
                  </td>
                </tr>
              ) : (
                logs.slice(0, 15).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleTimeString('pt-BR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className="font-medium text-slate-900">{log.contactName}</span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 max-w-[260px] truncate">
                      {log.summary}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap font-medium">
                      <span
                        className={
                          log.status === 'delivered'
                            ? 'text-emerald-700'
                            : log.status === 'failed'
                              ? 'text-red-600'
                              : 'text-slate-600'
                        }
                      >
                        {log.status === 'delivered'
                          ? 'Enviado'
                          : log.status === 'failed'
                            ? 'Falhou'
                            : 'Simulado'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {log.payload ? (
                        <button
                          type="button"
                          onClick={() => onInspectJson(`Evento — ${log.eventType}`, log.payload!)}
                          className="inline-flex items-center gap-1 text-slate-500 hover:text-[#008069] font-medium"
                        >
                          <Code2 className="w-3.5 h-3.5" />
                          Ver
                        </button>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

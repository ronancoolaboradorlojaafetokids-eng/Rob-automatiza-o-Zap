import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  CheckCheck,
  Code2,
  CornerUpLeft,
  ExternalLink,
  List,
  MoreVertical,
  RotateCcw,
  Send,
  Smile,
  X,
} from 'lucide-react';
import type { BusinessProfile, ChatMessage, ChatSession } from '../../shared/types';
import { isSafeHttpUrl } from '../../shared/whatsappFormat';
import { WhatsAppText } from './WhatsAppText';

interface WhatsAppPreviewProps {
  profile: BusinessProfile;
  session: ChatSession;
  sending?: boolean;
  compact?: boolean;
  onSendText: (text: string) => void;
  onClickButton: (buttonId: string, buttonTitle: string) => void;
  onSelectListRow: (rowId: string, rowTitle: string) => void;
  onReset?: () => void;
  onInspectPayload?: (msg: ChatMessage) => void;
}

function VerifiedBadge({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <BadgeCheck
      className={`${className} text-[#1877F2] fill-[#1877F2] stroke-white shrink-0`}
      aria-label="Conta verificada"
    />
  );
}

export function WhatsAppPreview({
  profile,
  session,
  sending = false,
  compact = false,
  onSendText,
  onClickButton,
  onSelectListRow,
  onReset,
  onInspectPayload,
}: WhatsAppPreviewProps) {
  const [draft, setDraft] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeListMsg, setActiveListMsg] = useState<ChatMessage | null>(null);
  const [toastLink, setToastLink] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [session.messages.length, sending]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setDraft('');
    onSendText(text);
  }

  function handleOpenCtaUrl(url: string) {
    if (!isSafeHttpUrl(url)) return;
    setToastLink(url);
    setTimeout(() => setToastLink(null), 2600);
  }

  return (
    <div
      className={`flex flex-col bg-white overflow-hidden relative ${
        compact
          ? 'rounded-2xl border border-slate-200 shadow-sm h-[620px]'
          : 'rounded-[28px] border border-slate-300/90 shadow-[0_18px_45px_-20px_rgba(15,23,42,0.28)] h-[690px] w-full max-w-[390px] mx-auto'
      }`}
      data-testid="whatsapp-simulator"
    >
      {/* WhatsApp Top Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 bg-white border-b border-[#E9EDEF] shrink-0 relative z-20">
        <div className="flex items-center gap-2 min-w-0">
          <ArrowLeft className="w-5 h-5 text-[#111B21] shrink-0" aria-hidden="true" />
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0 shadow-inner"
            style={{ backgroundColor: profile.brandColor || '#D62828' }}
          >
            {profile.brandInitials || 'ML'}
          </div>
          <div className="min-w-0 flex items-center gap-1">
            <span className="text-[15px] font-semibold text-[#111B21] truncate leading-tight">
              {profile.displayName || 'Minha Loja'}
            </span>
            {profile.verified && <VerifiedBadge className="w-[17px] h-[17px]" />}
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              title="Reiniciar conversa de teste"
              aria-label="Reiniciar conversa de teste"
              className="p-2 rounded-full text-[#54656F] hover:bg-[#F0F2F5] transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Mais opções do simulador"
            className="p-2 rounded-full text-[#54656F] hover:bg-[#F0F2F5] transition-colors"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        </div>

        {menuOpen && (
          <div className="absolute right-3 top-12 w-48 bg-white rounded-lg border border-slate-200 shadow-lg py-1 z-30 text-sm">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onSendText('Oi');
              }}
              className="w-full text-left px-3 py-2 text-slate-700 hover:bg-slate-50"
            >
              Enviar &quot;Oi&quot;
            </button>
            {onReset && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onReset();
                }}
                className="w-full text-left px-3 py-2 text-slate-700 hover:bg-slate-50"
              >
                Reiniciar conversa
              </button>
            )}
          </div>
        )}
      </div>

      {/* Chat Messages Area */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto panel-scroll wa-wallpaper px-3 py-3 space-y-2.5"
      >
        {session.messages.length === 0 && (
          <div className="h-full flex items-center justify-center px-6">
            <div className="bg-white/95 rounded-xl px-4 py-3 text-center shadow-sm border border-[#E9EDEF]">
              <p className="text-xs font-medium text-[#111B21]">Pronto para testar</p>
              <p className="text-[11px] text-[#667781] mt-1">
                Digite &quot;Oi&quot; abaixo para ativar suas mensagens automáticas com botões clicáveis.
              </p>
            </div>
          </div>
        )}

        {session.messages.map((msg) => (
          <React.Fragment key={msg.id}>
            {msg.dateLabel && (
              <div className="flex justify-center py-1">
                <span className="px-3 py-1 rounded-lg bg-white/95 text-[11px] font-medium text-[#54656F] shadow-[0_1px_0.5px_rgba(11,20,26,0.1)]">
                  {msg.dateLabel}
                </span>
              </div>
            )}

            {msg.direction === 'in' ? (
              <div className="flex justify-end">
                <div className="relative max-w-[82%] bg-[#D9FDD3] rounded-[10px] rounded-tr-[2px] px-2.5 pt-2 pb-1.5 shadow-[0_1px_0.5px_rgba(11,20,26,0.13)]">
                  {msg.quoted && (
                    <div className="mb-1.5 rounded-md bg-[#CFE9BA]/75 overflow-hidden flex items-stretch">
                      <span className="w-[3.5px] bg-[#7E57C2] shrink-0" aria-hidden="true" />
                      <div className="px-2 py-1 min-w-0">
                        <div className="flex items-center gap-1 text-[11px] font-semibold text-[#7E57C2] leading-tight">
                          <span className="truncate">{msg.quoted.senderName}</span>
                          {profile.verified && <VerifiedBadge className="w-3.5 h-3.5" />}
                        </div>
                        <p className="text-[11.5px] text-[#54656F] line-clamp-2 leading-snug mt-0.5">
                          {msg.quoted.previewText}
                        </p>
                      </div>
                    </div>
                  )}
                  <div className="flex items-end gap-2 justify-between">
                    <WhatsAppText text={msg.body} className="text-[13.5px] text-[#111B21]" />
                    <span className="inline-flex items-center gap-0.5 text-[10.5px] text-[#667781] tabular-nums shrink-0 translate-y-0.5">
                      {msg.timestamp}
                      <CheckCheck className="w-3.5 h-3.5 text-[#53BDEB]" aria-hidden="true" />
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-start">
                <div className="w-[86%] max-w-[304px] group relative">
                  <div
                    className={`bg-white shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] overflow-hidden ${
                      msg.kind === 'reply_buttons' || msg.kind === 'cta_url' || msg.kind === 'list'
                        ? 'rounded-[10px] rounded-tl-[2px]'
                        : 'rounded-[10px] rounded-tl-[2px]'
                    }`}
                  >
                    <div className="px-3 pt-2.5 pb-2">
                      {msg.header && (
                        <p className="text-[13.5px] font-semibold text-[#111B21] mb-1">
                          {msg.header}
                        </p>
                      )}
                      <div className="text-[13.5px] text-[#111B21]">
                        <WhatsAppText text={msg.body} />
                      </div>
                      {msg.footer && (
                        <p className="text-[11.5px] text-[#667781] mt-1.5">{msg.footer}</p>
                      )}
                      <div className="flex items-center justify-end gap-1.5 mt-1">
                        {onInspectPayload && msg.metaPayload && (
                          <button
                            type="button"
                            onClick={() => onInspectPayload(msg)}
                            aria-label="Ver payload JSON desta mensagem"
                            title="Ver JSON da Meta API"
                            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-[#008069] transition-opacity"
                          >
                            <Code2 className="w-3 h-3" />
                            JSON
                          </button>
                        )}
                        <span className="text-[10.5px] text-[#667781] tabular-nums">
                          {msg.timestamp}
                        </span>
                      </div>
                    </div>

                    {/* Interactive CTA URL Button attached to bubble */}
                    {msg.kind === 'cta_url' && msg.ctaUrl && (
                      <button
                        type="button"
                        onClick={() => handleOpenCtaUrl(msg.ctaUrl!.url)}
                        className="w-full flex items-center justify-center gap-1.5 px-3 py-2.5 border-t border-[#E9EDEF] text-[13.5px] font-semibold text-[#008069] hover:bg-[#F5F7F6] active:bg-[#E7F3F0] transition-colors"
                      >
                        <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{msg.ctaUrl.label}</span>
                      </button>
                    )}

                    {/* Interactive Quick Reply Buttons (exact WhatsApp layout) */}
                    {msg.kind === 'reply_buttons' && msg.buttons && msg.buttons.length > 0 && (
                      <div className="border-t border-[#E9EDEF] divide-y divide-[#E9EDEF]">
                        {msg.buttons.map((btn) => {
                          const isDisabled = Boolean(msg.buttonsDisabled);
                          return (
                            <button
                              key={btn.id}
                              type="button"
                              disabled={isDisabled || sending}
                              onClick={() => onClickButton(btn.id, btn.title)}
                              className={`w-full flex items-center justify-center gap-1.5 px-3 py-2.5 text-[13.5px] font-semibold transition-colors ${
                                isDisabled
                                  ? 'text-[#8696A0] bg-white cursor-default'
                                  : 'text-[#008069] hover:bg-[#F5F7F6] active:bg-[#E7F3F0] cursor-pointer'
                              }`}
                            >
                              <CornerUpLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span className="truncate">{btn.title}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Interactive List Trigger Button */}
                    {msg.kind === 'list' && (
                      <button
                        type="button"
                        disabled={Boolean(msg.buttonsDisabled) || sending}
                        onClick={() => setActiveListMsg(msg)}
                        className={`w-full flex items-center justify-center gap-1.5 px-3 py-2.5 border-t border-[#E9EDEF] text-[13.5px] font-semibold transition-colors ${
                          msg.buttonsDisabled
                            ? 'text-[#8696A0] bg-white cursor-default'
                            : 'text-[#008069] hover:bg-[#F5F7F6] active:bg-[#E7F3F0] cursor-pointer'
                        }`}
                      >
                        <List className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{msg.listButtonLabel || 'Ver opções'}</span>
                      </button>
                    )}
                  </div>

                  {msg.errorMessage && (
                    <p className="text-[11px] text-red-600 mt-1 px-1">{msg.errorMessage}</p>
                  )}
                </div>
              </div>
            )}
          </React.Fragment>
        ))}

        {sending && (
          <div className="flex justify-start">
            <div className="bg-white rounded-[10px] rounded-tl-[2px] px-3.5 py-2.5 shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#8696A0] animate-bounce" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#8696A0] animate-bounce [animation-delay:120ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-[#8696A0] animate-bounce [animation-delay:240ms]" />
            </div>
          </div>
        )}
      </div>

      {/* Link preview feedback toast inside phone */}
      {toastLink && (
        <div className="absolute bottom-16 left-3 right-3 bg-[#111B21]/95 text-white text-xs rounded-lg px-3 py-2 shadow-lg flex items-center justify-between gap-2 z-30">
          <span className="truncate">Link do botão: {toastLink}</span>
          <a
            href={toastLink}
            target="_blank"
            rel="noopener noreferrer"
            className="text-emerald-300 font-semibold whitespace-nowrap hover:underline"
          >
            Abrir
          </a>
        </div>
      )}

      {/* Interactive List Bottom Sheet inside Phone */}
      {activeListMsg && (
        <div
          className="absolute inset-0 bg-black/40 flex flex-col justify-end z-40"
          role="dialog"
          aria-label="Menu de opções"
          onClick={() => setActiveListMsg(null)}
        >
          <div
            className="bg-white rounded-t-2xl max-h-[75%] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E9EDEF]">
              <h3 className="text-sm font-semibold text-[#111B21]">
                {activeListMsg.listButtonLabel || 'Escolha uma opção'}
              </h3>
              <button
                type="button"
                aria-label="Fechar menu"
                onClick={() => setActiveListMsg(null)}
                className="p-1 rounded-full text-[#54656F] hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto panel-scroll divide-y divide-[#F0F2F5]">
              {(activeListMsg.listSections ?? []).map((sec) => (
                <div key={sec.title} className="py-1">
                  <p className="px-4 py-2 text-xs font-semibold text-[#008069]">{sec.title}</p>
                  {sec.rows.map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => {
                        setActiveListMsg(null);
                        onSelectListRow(row.id, row.title);
                      }}
                      className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F5F7F6] transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-medium text-[#111B21]">{row.title}</p>
                        {row.description && (
                          <p className="text-xs text-[#667781] truncate mt-0.5">
                            {row.description}
                          </p>
                        )}
                      </div>
                      <span
                        className="w-4 h-4 rounded-full border-2 border-[#8696A0] shrink-0"
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp Composer Bar */}
      <form
        onSubmit={handleSubmit}
        className="px-2 py-2 bg-[#EFEAE2] flex items-center gap-2 shrink-0"
      >
        <div className="flex-1 flex items-center gap-2 bg-white rounded-full px-3 py-2 shadow-[0_1px_0.5px_rgba(11,20,26,0.08)]">
          <button
            type="button"
            onClick={() => setDraft((d) => (d ? `${d} 😊` : 'Oi'))}
            aria-label="Inserir mensagem rápida"
            title='Inserir "Oi" ou emoji'
            className="text-[#667781] hover:text-[#111B21] transition-colors shrink-0"
          >
            <Smile className="w-5 h-5" />
          </button>
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Mensagem"
            aria-label="Digite uma mensagem de teste"
            className="flex-1 bg-transparent text-[14px] text-[#111B21] placeholder:text-[#667781] focus:outline-none min-w-0"
          />
        </div>
        <button
          type="submit"
          disabled={!draft.trim() || sending}
          aria-label="Enviar mensagem no simulador"
          className="w-10 h-10 rounded-full bg-[#008069] hover:bg-[#006B58] disabled:bg-[#008069]/60 text-white flex items-center justify-center shrink-0 transition-colors shadow-sm"
        >
          <Send className="w-4 h-4 translate-x-[0.5px]" />
        </button>
      </form>
    </div>
  );
}

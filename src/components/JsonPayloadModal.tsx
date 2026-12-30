import React, { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';

interface JsonPayloadModalProps {
  title: string;
  subtitle?: string;
  payload: Record<string, unknown> | null;
  onClose: () => void;
}

export function JsonPayloadModal({ title, subtitle, payload, onClose }: JsonPayloadModalProps) {
  const [copied, setCopied] = useState(false);

  if (!payload) return null;

  const formatted = JSON.stringify(payload, null, 2);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(formatted);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored if blocked
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#008069] text-white hover:bg-[#006B58] transition-colors whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copiado' : 'Copiar JSON'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar janela JSON"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-auto panel-scroll bg-slate-950">
          <pre className="text-xs font-mono leading-relaxed text-emerald-200 tabular-nums">
            {formatted}
          </pre>
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 text-xs text-slate-600 flex items-center justify-between gap-3">
          <span>Formato oficial da Meta WhatsApp Cloud API (POST /messages).</span>
          <span className="font-mono text-[11px] text-slate-500">interactive / text</span>
        </div>
      </div>
    </div>
  );
}

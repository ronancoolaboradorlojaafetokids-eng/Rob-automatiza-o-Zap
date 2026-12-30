import React from 'react';
import { CopyPlus, X } from 'lucide-react';
import type { TemplateSummary } from '../../shared/types';

interface TemplatesModalProps {
  open: boolean;
  templates: TemplateSummary[];
  onClose: () => void;
  onApply: (templateId: string) => void;
}

export function TemplatesModal({ open, templates, onClose, onApply }: TemplatesModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Modelos prontos de mensagens"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Modelos prontos com botões clicáveis
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Escolha um ponto de partida e personalize textos, links e destinos como quiser.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modelos"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="divide-y divide-slate-100">
          {templates.map((tpl) => (
            <div
              key={tpl.id}
              className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
            >
              <div className="space-y-1">
                <p className="text-xs text-slate-500">
                  {tpl.category} · {tpl.stepCount} etapas
                </p>
                <h3 className="text-sm font-semibold text-slate-900">{tpl.name}</h3>
                <p className="text-xs text-slate-600 max-w-md">{tpl.description}</p>
              </div>
              <button
                type="button"
                onClick={() => onApply(tpl.id)}
                className="h-9 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-[#008069] hover:bg-[#006B58] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <CopyPlus className="w-3.5 h-3.5" />
                Usar modelo
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

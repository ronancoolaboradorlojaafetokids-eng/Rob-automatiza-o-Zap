import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Code2,
  CornerUpLeft,
  ExternalLink,
  List,
  MessageSquareText,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  AutomationFlow,
  FlowStep,
  ListSection,
  MessageKind,
  ReplyButtonOption,
  TriggerMode,
} from '../../shared/types';
import { buildMetaPayload, validateFlow } from '../../shared/flowEngine';

interface FlowEditorProps {
  flows: AutomationFlow[];
  activeFlow: AutomationFlow;
  saving?: boolean;
  dirty?: boolean;
  onSelectFlow: (flowId: string) => void;
  onCreateFlow: () => void;
  onDeleteFlow: (flowId: string) => void;
  onChangeFlow: (updated: AutomationFlow) => void;
  onSaveFlow: () => void;
  onActivateFlow?: (flowId: string) => void;
  onInspectJson: (title: string, payload: Record<string, unknown>) => void;
  onOpenTemplates: () => void;
}

const KIND_LABELS: Record<MessageKind, { label: string; icon: React.ReactNode }> = {
  reply_buttons: { label: 'Botões clicáveis', icon: <CornerUpLeft className="w-3.5 h-3.5" /> },
  cta_url: { label: 'Botão de link', icon: <ExternalLink className="w-3.5 h-3.5" /> },
  list: { label: 'Menu de lista', icon: <List className="w-3.5 h-3.5" /> },
  text: { label: 'Texto simples', icon: <MessageSquareText className="w-3.5 h-3.5" /> },
};

function createEmptyStep(index: number): FlowStep {
  return {
    id: `step_${Date.now()}_${index}`,
    name: `Nova mensagem ${index}`,
    kind: 'reply_buttons',
    body: 'Como posso te ajudar agora?',
    buttons: [
      { id: `btn_${Date.now()}_1`, title: 'Falar agora' },
      { id: `btn_${Date.now()}_2`, title: 'Ver detalhes' },
    ],
  };
}

export function FlowEditor({
  flows,
  activeFlow,
  saving = false,
  dirty = false,
  onSelectFlow,
  onCreateFlow,
  onDeleteFlow,
  onChangeFlow,
  onSaveFlow,
  onActivateFlow,
  onInspectJson,
  onOpenTemplates,
}: FlowEditorProps) {
  const [selectedStepId, setSelectedStepId] = useState<string>(activeFlow.entryStepId || activeFlow.steps[0]?.id || '');
  const [keywordDraft, setKeywordDraft] = useState('');

  const activeStep = useMemo(() => {
    return (
      activeFlow.steps.find((s) => s.id === selectedStepId) ||
      activeFlow.steps.find((s) => s.id === activeFlow.entryStepId) ||
      activeFlow.steps[0]
    );
  }, [activeFlow, selectedStepId]);

  const issues = useMemo(() => validateFlow(activeFlow), [activeFlow]);
  const errorCount = issues.filter((i) => i.severity === 'error').length;

  function patchStep(stepId: string, patch: Partial<FlowStep>) {
    onChangeFlow({
      ...activeFlow,
      steps: activeFlow.steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s)),
    });
  }

  function handleSwitchKind(nextKind: MessageKind) {
    if (!activeStep) return;
    const patch: Partial<FlowStep> = { kind: nextKind };
    if (nextKind === 'reply_buttons' && (!activeStep.buttons || activeStep.buttons.length === 0)) {
      patch.buttons = [
        { id: `btn_${Date.now()}_1`, title: 'Opção 1' },
        { id: `btn_${Date.now()}_2`, title: 'Opção 2' },
      ];
    }
    if (nextKind === 'cta_url' && !activeStep.ctaUrl) {
      patch.ctaUrl = { label: 'Abrir página', url: 'https://exemplo.com.br' };
    }
    if (nextKind === 'list' && (!activeStep.listSections || activeStep.listSections.length === 0)) {
      patch.listButtonLabel = 'Ver opções';
      patch.listSections = [
        {
          title: 'Serviços',
          rows: [
            { id: `opt_${Date.now()}_1`, title: 'Opção 1', description: 'Descrição curta' },
            { id: `opt_${Date.now()}_2`, title: 'Opção 2', description: 'Descrição curta' },
          ],
        },
      ];
    }
    patchStep(activeStep.id, patch);
  }

  function handleAddStep() {
    const step = createEmptyStep(activeFlow.steps.length + 1);
    onChangeFlow({
      ...activeFlow,
      steps: [...activeFlow.steps, step],
    });
    setSelectedStepId(step.id);
  }

  function handleDeleteStep(stepId: string) {
    if (activeFlow.steps.length <= 1) return;
    const remaining = activeFlow.steps.filter((s) => s.id !== stepId);
    const nextEntry = activeFlow.entryStepId === stepId ? remaining[0].id : activeFlow.entryStepId;
    onChangeFlow({
      ...activeFlow,
      entryStepId: nextEntry,
      steps: remaining.map((s) => ({
        ...s,
        nextStepId: s.nextStepId === stepId ? undefined : s.nextStepId,
        buttons: s.buttons?.map((b) => (b.nextStepId === stepId ? { ...b, nextStepId: undefined } : b)),
        listSections: s.listSections?.map((sec) => ({
          ...sec,
          rows: sec.rows.map((r) => (r.nextStepId === stepId ? { ...r, nextStepId: undefined } : r)),
        })),
      })),
    });
    setSelectedStepId(remaining[0].id);
  }

  function handleInsertToken(snippet: string) {
    if (!activeStep) return;
    patchStep(activeStep.id, { body: `${activeStep.body}${snippet}` });
  }

  function handleAddKeyword() {
    const kw = keywordDraft.trim();
    if (!kw) return;
    if (!activeFlow.keywords.includes(kw)) {
      onChangeFlow({ ...activeFlow, keywords: [...activeFlow.keywords, kw] });
    }
    setKeywordDraft('');
  }

  function handleRemoveKeyword(kw: string) {
    onChangeFlow({ ...activeFlow, keywords: activeFlow.keywords.filter((k) => k !== kw) });
  }

  function handleUpdateButton(idx: number, patch: Partial<ReplyButtonOption>) {
    if (!activeStep?.buttons) return;
    const next = activeStep.buttons.map((b, i) => (i === idx ? { ...b, ...patch } : b));
    patchStep(activeStep.id, { buttons: next });
  }

  function handleAddButton() {
    if (!activeStep) return;
    const current = activeStep.buttons ?? [];
    if (current.length >= 3) return;
    patchStep(activeStep.id, {
      buttons: [...current, { id: `btn_${Date.now()}`, title: `Opção ${current.length + 1}` }],
    });
  }

  function handleRemoveButton(idx: number) {
    if (!activeStep?.buttons || activeStep.buttons.length <= 1) return;
    patchStep(activeStep.id, { buttons: activeStep.buttons.filter((_, i) => i !== idx) });
  }

  function handleUpdateListRow(secIdx: number, rowIdx: number, patch: Partial<ListSection['rows'][number]>) {
    if (!activeStep?.listSections) return;
    const sections = activeStep.listSections.map((sec, sI) =>
      sI !== secIdx
        ? sec
        : {
            ...sec,
            rows: sec.rows.map((r, rI) => (rI === rowIdx ? { ...r, ...patch } : r)),
          },
    );
    patchStep(activeStep.id, { listSections: sections });
  }

  function handleAddListRow(secIdx: number) {
    if (!activeStep?.listSections) return;
    const total = activeStep.listSections.reduce((sum, sec) => sum + sec.rows.length, 0);
    if (total >= 10) return;
    const sections = activeStep.listSections.map((sec, sI) =>
      sI !== secIdx
        ? sec
        : {
            ...sec,
            rows: [...sec.rows, { id: `opt_${Date.now()}`, title: `Opção ${total + 1}`, description: '' }],
          },
    );
    patchStep(activeStep.id, { listSections: sections });
  }

  function handleRemoveListRow(secIdx: number, rowIdx: number) {
    if (!activeStep?.listSections) return;
    const sections = activeStep.listSections.map((sec, sI) =>
      sI !== secIdx
        ? sec
        : { ...sec, rows: sec.rows.filter((_, rI) => rI !== rowIdx) },
    );
    patchStep(activeStep.id, { listSections: sections });
  }

  return (
    <div className="space-y-5">
      {/* Flow Selector & Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <label htmlFor="flow-select" className="sr-only">
            Selecionar fluxo
          </label>
          <select
            id="flow-select"
            value={activeFlow.id}
            onChange={(e) => {
              onSelectFlow(e.target.value);
              const next = flows.find((f) => f.id === e.target.value);
              if (next) setSelectedStepId(next.entryStepId || next.steps[0]?.id || '');
            }}
            className="h-9 px-3 pr-8 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 max-w-[340px] truncate"
          >
            {flows.map((f) => (
              <option key={f.id} value={f.id}>
                {f.active ? '● ' : '○ '}
                {f.name}
              </option>
            ))}
          </select>

          {!activeFlow.active && onActivateFlow && (
            <button
              type="button"
              onClick={() => onActivateFlow(activeFlow.id)}
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#008069] hover:bg-[#006B58] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Usar no WhatsApp
            </button>
          )}

          <button
            type="button"
            onClick={onCreateFlow}
            className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Novo fluxo
          </button>

          <button
            type="button"
            onClick={onOpenTemplates}
            className="h-9 px-3 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap"
          >
            Modelos prontos
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {flows.length > 1 && (
            <button
              type="button"
              onClick={() => onDeleteFlow(activeFlow.id)}
              aria-label={`Excluir fluxo ${activeFlow.name}`}
              title="Excluir fluxo"
              className="h-9 px-2.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onSaveFlow}
            disabled={saving || errorCount > 0}
            className="h-9 inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#008069] hover:bg-[#006B58] disabled:bg-slate-300 text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Salvando...' : dirty ? 'Salvar alterações' : 'Salvo'}
          </button>
        </div>
      </div>

      {/* Trigger & Activation Controls (clean open surface, no nested card soup) */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
        <div className="md:col-span-6">
          <label htmlFor="flow-name" className="block text-xs font-medium text-slate-700 mb-1">
            Nome do fluxo
          </label>
          <input
            id="flow-name"
            type="text"
            value={activeFlow.name}
            onChange={(e) => onChangeFlow({ ...activeFlow, name: e.target.value })}
            className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
          />
        </div>

        <div className="md:col-span-4">
          <label htmlFor="trigger-mode" className="block text-xs font-medium text-slate-700 mb-1">
            Quando ativar automático
          </label>
          <select
            id="trigger-mode"
            value={activeFlow.triggerMode}
            onChange={(e) =>
              onChangeFlow({ ...activeFlow, triggerMode: e.target.value as TriggerMode })
            }
            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
          >
            <option value="any">Qualquer mensagem</option>
            <option value="first_message">Primeira mensagem</option>
            <option value="keyword">Palavras-chave</option>
          </select>
        </div>

        <div className="md:col-span-2 flex items-center h-9">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={activeFlow.active}
              onChange={(e) => onChangeFlow({ ...activeFlow, active: e.target.checked })}
              className="w-4 h-4 accent-[#008069] rounded"
            />
            <span className="text-sm font-medium text-slate-800">
              {activeFlow.active ? 'Ativo' : 'Pausado'}
            </span>
          </label>
        </div>
      </div>

      {activeFlow.triggerMode === 'keyword' && (
        <div className="space-y-2 pb-1">
          <label htmlFor="kw-input" className="block text-xs font-medium text-slate-700">
            Palavras-chave que ativam este fluxo
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="kw-input"
              type="text"
              value={keywordDraft}
              onChange={(e) => setKeywordDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddKeyword();
                }
              }}
              placeholder="Ex: oi, menu, catálogo"
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 w-56"
            />
            <button
              type="button"
              onClick={handleAddKeyword}
              className="h-9 px-3 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 transition-colors"
            >
              Adicionar
            </button>
            <span className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
              {activeFlow.keywords.map((kw) => (
                <button
                  key={kw}
                  type="button"
                  onClick={() => handleRemoveKeyword(kw)}
                  title={`Remover palavra-chave ${kw}`}
                  className="text-slate-700 hover:text-red-600 underline decoration-slate-300 underline-offset-2 text-xs"
                >
                  {kw} ×
                </button>
              ))}
            </span>
          </div>
        </div>
      )}

      {issues.length > 0 && (
        <div className="space-y-1 px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200">
          {issues.slice(0, 3).map((issue, idx) => (
            <div key={idx} className="flex items-start gap-2 text-xs text-amber-900">
              <AlertCircle
                className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                  issue.severity === 'error' ? 'text-red-600' : 'text-amber-600'
                }`}
              />
              <span>{issue.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Steps Navigation Strip */}
      <div className="pt-2 border-t border-slate-200">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <h3 className="text-xs font-semibold text-slate-600">
            Mensagens do fluxo ({activeFlow.steps.length})
          </h3>
          <button
            type="button"
            onClick={handleAddStep}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#008069] hover:text-[#006B58] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Adicionar mensagem
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeFlow.steps.map((step, idx) => {
            const isSelected = activeStep?.id === step.id;
            const isEntry = activeFlow.entryStepId === step.id;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => setSelectedStepId(step.id)}
                className={`shrink-0 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors text-left whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#E7F3F0] border-[#008069]/40 text-[#006B58]'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span className="tabular-nums opacity-65 mr-1">{idx + 1}.</span>
                {step.name}
                {isEntry && <span className="ml-1 text-[10px] opacity-75">· inicial</span>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Step Editor */}
      {activeStep && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex-1 min-w-[200px]">
              <label htmlFor="step-name" className="block text-xs font-medium text-slate-600 mb-1">
                Título desta etapa
              </label>
              <input
                id="step-name"
                type="text"
                value={activeStep.name}
                onChange={(e) => patchStep(activeStep.id, { name: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm font-medium text-slate-900"
              />
            </div>

            <div className="flex items-center gap-2 pt-5 shrink-0">
              {activeFlow.entryStepId !== activeStep.id && (
                <button
                  type="button"
                  onClick={() => onChangeFlow({ ...activeFlow, entryStepId: activeStep.id })}
                  className="h-9 px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  Definir como inicial
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  onInspectJson(
                    `Payload Meta API — ${activeStep.name}`,
                    buildMetaPayload('5562993059765', activeStep, activeStep.body, activeStep.header, activeStep.footer),
                  )
                }
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Code2 className="w-3.5 h-3.5" />
                Ver JSON
              </button>
              {activeFlow.steps.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleDeleteStep(activeStep.id)}
                  aria-label={`Remover etapa ${activeStep.name}`}
                  className="h-9 px-2.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {/* Message Type Selector */}
          <div>
            <span className="block text-xs font-medium text-slate-600 mb-1.5">
              Formato da mensagem no WhatsApp
            </span>
            <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
              {(Object.keys(KIND_LABELS) as MessageKind[]).map((k) => {
                const info = KIND_LABELS[k];
                const active = activeStep.kind === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => handleSwitchKind(k)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#006B58] shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {info.icon}
                    {info.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Body Text + Formatting Toolbar */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="step-body" className="text-xs font-medium text-slate-600">
                Texto da mensagem
              </label>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleInsertToken(' *negrito*')}
                  className="px-2 py-1 text-[11px] font-semibold rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                >
                  *B*
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertToken(' _itálico_')}
                  className="px-2 py-1 text-[11px] italic rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                >
                  _I_
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertToken('{{protocolo}}')}
                  className="px-2 py-1 text-[11px] font-mono rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                >
                  +protocolo
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertToken('{{telefone}}')}
                  className="px-2 py-1 text-[11px] font-mono rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                >
                  +telefone
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertToken('{{nome}}')}
                  className="px-2 py-1 text-[11px] font-mono rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                >
                  +nome
                </button>
              </div>
            </div>
            <textarea
              id="step-body"
              rows={4}
              value={activeStep.body}
              onChange={(e) => patchStep(activeStep.id, { body: e.target.value })}
              className="w-full p-3 rounded-lg border border-slate-300 text-sm text-slate-900 leading-relaxed resize-y"
              placeholder="Escreva sua mensagem exatamente como deve aparecer no WhatsApp..."
            />
          </div>

          {/* Optional Footer / Protocol Generation */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="step-footer" className="block text-xs font-medium text-slate-600 mb-1">
                Rodapé discreto (opcional)
              </label>
              <input
                id="step-footer"
                type="text"
                maxLength={60}
                value={activeStep.footer ?? ''}
                onChange={(e) => patchStep(activeStep.id, { footer: e.target.value })}
                placeholder="Ex: Escolha uma opção abaixo"
                className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm text-slate-900"
              />
            </div>

            <div className="flex items-end pb-1.5">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(activeStep.generateProtocol)}
                  onChange={(e) =>
                    patchStep(activeStep.id, { generateProtocol: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#008069] rounded"
                />
                <span className="text-xs font-medium text-slate-700">
                  Gerar novo número de protocolo ao enviar
                </span>
              </label>
            </div>
          </div>

          {/* KIND: Reply Buttons */}
          {activeStep.kind === 'reply_buttons' && (
            <div className="space-y-3 pt-3 border-t border-slate-200">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-semibold text-slate-800">
                    Botões clicáveis de resposta ({activeStep.buttons?.length ?? 0}/3)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    O WhatsApp exibe até 3 botões com seta curva (↩). Cada botão pode disparar outra mensagem.
                  </p>
                </div>
                {(activeStep.buttons?.length ?? 0) < 3 && (
                  <button
                    type="button"
                    onClick={handleAddButton}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#008069] hover:text-[#006B58]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Botão
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                {(activeStep.buttons ?? []).map((btn, idx) => (
                  <div
                    key={btn.id}
                    className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
                  >
                    <div className="md:col-span-6 relative">
                      <input
                        type="text"
                        maxLength={25}
                        value={btn.title}
                        onChange={(e) => handleUpdateButton(idx, { title: e.target.value })}
                        aria-label={`Texto do botão ${idx + 1}`}
                        placeholder="Texto do botão"
                        className="w-full h-9 pl-3 pr-12 rounded-lg border border-slate-300 text-sm text-slate-900"
                      />
                      <span
                        className={`absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono tabular-nums ${
                          btn.title.length > 20 ? 'text-amber-600' : 'text-slate-400'
                        }`}
                      >
                        {btn.title.length}/20
                      </span>
                    </div>

                    <div className="md:col-span-5">
                      <select
                        value={btn.nextStepId ?? ''}
                        aria-label={`Ação do botão ${idx + 1}`}
                        onChange={(e) =>
                          handleUpdateButton(idx, { nextStepId: e.target.value || undefined })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 text-xs text-slate-700 bg-white"
                      >
                        <option value="">Finalizar (sem próxima resposta)</option>
                        {activeFlow.steps.map((s) => (
                          <option key={s.id} value={s.id}>
                            Enviar → {s.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="md:col-span-1 flex justify-end">
                      {(activeStep.buttons?.length ?? 0) > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveButton(idx)}
                          aria-label={`Remover botão ${btn.title}`}
                          className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* KIND: CTA URL */}
          {activeStep.kind === 'cta_url' && (
            <div className="space-y-3 pt-3 border-t border-slate-200">
              <h4 className="text-xs font-semibold text-slate-800">
                Botão de link externo (↗)
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="cta-label" className="block text-xs text-slate-600 mb-1">
                    Texto do botão
                  </label>
                  <input
                    id="cta-label"
                    type="text"
                    maxLength={25}
                    value={activeStep.ctaUrl?.label ?? ''}
                    onChange={(e) =>
                      patchStep(activeStep.id, {
                        ctaUrl: {
                          label: e.target.value,
                          url: activeStep.ctaUrl?.url ?? 'https://',
                        },
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="cta-url" className="block text-xs text-slate-600 mb-1">
                    URL de destino (https://)
                  </label>
                  <input
                    id="cta-url"
                    type="url"
                    value={activeStep.ctaUrl?.url ?? ''}
                    onChange={(e) =>
                      patchStep(activeStep.id, {
                        ctaUrl: {
                          label: activeStep.ctaUrl?.label ?? 'Abrir link',
                          url: e.target.value,
                        },
                      })
                    }
                    placeholder="https://seusite.com.br"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm text-slate-900 font-mono"
                  />
                </div>
              </div>
            </div>
          )}

          {/* KIND: List Menu */}
          {activeStep.kind === 'list' && (
            <div className="space-y-3 pt-3 border-t border-slate-200">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="list-btn-label" className="block text-xs font-medium text-slate-600 mb-1">
                    Texto do botão que abre o menu
                  </label>
                  <input
                    id="list-btn-label"
                    type="text"
                    maxLength={20}
                    value={activeStep.listButtonLabel ?? 'Ver opções'}
                    onChange={(e) => patchStep(activeStep.id, { listButtonLabel: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm text-slate-900"
                  />
                </div>
              </div>

              {(activeStep.listSections ?? []).map((sec, secIdx) => (
                <div key={secIdx} className="space-y-2 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      Seção: {sec.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAddListRow(secIdx)}
                      className="text-xs font-semibold text-[#008069] hover:text-[#006B58]"
                    >
                      + Adicionar opção
                    </button>
                  </div>
                  {sec.rows.map((row, rowIdx) => (
                    <div key={row.id} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        maxLength={24}
                        value={row.title}
                        aria-label={`Título da opção ${rowIdx + 1}`}
                        onChange={(e) => handleUpdateListRow(secIdx, rowIdx, { title: e.target.value })}
                        placeholder="Título da opção"
                        className="md:col-span-4 h-9 px-2.5 rounded-lg border border-slate-300 text-sm"
                      />
                      <input
                        type="text"
                        maxLength={72}
                        value={row.description ?? ''}
                        aria-label={`Descrição da opção ${rowIdx + 1}`}
                        onChange={(e) =>
                          handleUpdateListRow(secIdx, rowIdx, { description: e.target.value })
                        }
                        placeholder="Descrição curta"
                        className="md:col-span-4 h-9 px-2.5 rounded-lg border border-slate-300 text-xs"
                      />
                      <select
                        value={row.nextStepId ?? ''}
                        aria-label={`Ação da opção ${rowIdx + 1}`}
                        onChange={(e) =>
                          handleUpdateListRow(secIdx, rowIdx, {
                            nextStepId: e.target.value || undefined,
                          })
                        }
                        className="md:col-span-3 h-9 px-2 rounded-lg border border-slate-300 text-xs bg-white"
                      >
                        <option value="">Sem resposta</option>
                        {activeFlow.steps.map((s) => (
                          <option key={s.id} value={s.id}>
                            → {s.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRemoveListRow(secIdx, rowIdx)}
                        aria-label={`Remover opção ${row.title}`}
                        className="md:col-span-1 justify-self-end p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}

          {/* Auto-chain next step for text / cta_url */}
          {(activeStep.kind === 'text' || activeStep.kind === 'cta_url') && (
            <div className="pt-3 border-t border-slate-200">
              <label htmlFor="chain-next" className="block text-xs font-medium text-slate-600 mb-1">
                Enviar automaticamente em seguida (opcional)
              </label>
              <select
                id="chain-next"
                value={activeStep.nextStepId ?? ''}
                onChange={(e) =>
                  patchStep(activeStep.id, { nextStepId: e.target.value || undefined })
                }
                className="w-full max-w-sm h-9 px-3 rounded-lg border border-slate-300 text-sm text-slate-700 bg-white"
              >
                <option value="">Parar aqui</option>
                {activeFlow.steps
                  .filter((s) => s.id !== activeStep.id)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      Em seguida → {s.name}
                    </option>
                  ))}
              </select>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

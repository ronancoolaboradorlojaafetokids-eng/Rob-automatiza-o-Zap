import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMetaPayload,
  findMatchingFlow,
  getBrazilianPhoneCandidates,
  isSelfChatJid,
  processIncomingEvent,
  validateFlow,
} from './flowEngine';
import {
  generateProtocolNumber,
  interpolateVariables,
  isSafeHttpUrl,
  parseWhatsAppText,
} from './whatsappFormat';
import {
  AFETO_KIDS_FLOW,
  INITIAL_FLOWS,
  INITIAL_SIMULATOR_SESSION,
  SCREENSHOT_EXACT_FLOW,
} from './seedFlows';

test('isSafeHttpUrl accepts http/https and rejects unsafe schemes', () => {
  assert.equal(isSafeHttpUrl('https://www.claro.com.br'), true);
  assert.equal(isSafeHttpUrl('http://exemplo.com.br/loja'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<h1>x</h1>'), false);
  assert.equal(isSafeHttpUrl('not-a-url'), false);
});

test('parseWhatsAppText parses bold, italic, phone numbers and line breaks', () => {
  const tokens = parseWhatsAppText('*Ótima escolha!* 🤗\nLigue 62993059765 _hoje_');
  assert.equal(tokens[0].type, 'bold');
  assert.ok(tokens.some((t) => t.type === 'linebreak'));
  assert.ok(tokens.some((t) => t.type === 'phone' && t.value === '62993059765'));
  assert.ok(tokens.some((t) => t.type === 'italic'));
});

test('interpolateVariables replaces protocol, phone, and name', () => {
  const result = interpolateVariables('Olá {{nome}}, protocolo {{protocolo}} na linha {{telefone}}', {
    nome: 'Ana',
    protocolo: '20262315615382',
    telefone: '62993059765',
  });
  assert.equal(result, 'Olá Ana, protocolo 20262315615382 na linha 62993059765');
});

test('generateProtocolNumber returns numeric 14-digit string', () => {
  const p = generateProtocolNumber(new Date('2026-12-22T14:05:00Z'), '5382');
  assert.match(p, /^\d{14}$/);
  assert.ok(p.endsWith('5382'));
});

test('buildMetaPayload builds official interactive reply buttons payload', () => {
  const step = SCREENSHOT_EXACT_FLOW.steps.find((s) => s.id === 'step_boas_vindas')!;
  const payload = buildMetaPayload('+55 (62) 99305-9765', step, step.body);
  assert.equal(payload.messaging_product, 'whatsapp');
  assert.equal(payload.to, '5562993059765');
  assert.equal(payload.type, 'interactive');
  const interactive = payload.interactive as { type: string; action: { buttons: Array<{ reply: { id: string; title: string } }> } };
  assert.equal(interactive.type, 'button');
  assert.equal(interactive.action.buttons.length, 2);
  assert.equal(interactive.action.buttons[0].reply.title, 'Renovar Prezão');
  assert.equal(interactive.action.buttons[1].reply.id, 'btn_outros_assuntos');
});

test('buildMetaPayload builds official cta_url payload', () => {
  const step = SCREENSHOT_EXACT_FLOW.steps.find((s) => s.id === 'step_link_bonus')!;
  const payload = buildMetaPayload('5562993059765', step, step.body);
  const interactive = payload.interactive as {
    type: string;
    action: { name: string; parameters: { display_text: string; url: string } };
  };
  assert.equal(interactive.type, 'cta_url');
  assert.equal(interactive.action.name, 'cta_url');
  assert.equal(interactive.action.parameters.url, 'https://www.claro.com.br');
});

test('processIncomingEvent clicking Outros assuntos chains protocol + interactive menu with quoted reply', () => {
  const res = processIncomingEvent({
    session: {
      ...INITIAL_SIMULATOR_SESSION,
      activeFlowId: SCREENSHOT_EXACT_FLOW.id,
      lastStepId: 'step_boas_vindas',
      messages: [
        {
          id: 'ref_1',
          direction: 'out',
          timestamp: '12:52',
          kind: 'reply_buttons',
          body: 'Que bom, você voltou! 😊\n\nComo posso te ajudar?',
          buttons: SCREENSHOT_EXACT_FLOW.steps[0].buttons,
          stepId: 'step_boas_vindas',
        },
      ],
    },
    flows: INITIAL_FLOWS.map((f) =>
      f.id === 'flow_atendimento_botoes'
        ? { ...f, active: true }
        : f.id === 'flow_afeto_kids'
          ? { ...f, active: false }
          : f,
    ),
    businessDisplayName: 'Minha Loja',
    now: new Date('2026-12-22T12:52:10Z'),
    event: {
      channel: 'simulator',
      phone: '62993059765',
      contactName: 'Cliente Teste',
      text: 'Outros assuntos',
      buttonReplyId: 'btn_outros_assuntos',
      buttonReplyTitle: 'Outros assuntos',
    },
  });

  assert.equal(res.inboundMessage.quoted?.senderName, 'Minha Loja');
  assert.ok(res.inboundMessage.quoted?.previewText.includes('Que bom'));
  assert.equal(res.outboundMessages.length, 2);
  assert.equal(res.outboundMessages[0].kind, 'text');
  assert.match(res.outboundMessages[0].body, /\d{14}/);
  assert.equal(res.outboundMessages[1].kind, 'list');
  assert.equal(res.outboundMessages[1].listSections?.[0].rows.length, 3);
});

test('findMatchingFlow prioritizes keywords over catch-all flow', () => {
  const flows = INITIAL_FLOWS.map((f) =>
    f.id === 'flow_loja_vendas' ? { ...f, active: true } : f,
  );
  const matched = findMatchingFlow(flows, 'Quero ver o catálogo agora', false);
  assert.equal(matched?.id, 'flow_loja_vendas');

  const fallback = findMatchingFlow(flows, 'olá tudo bem?', false);
  assert.equal(fallback?.id, 'flow_afeto_kids');
});

test('processIncomingEvent pauses auto-reply when botPaused is true', () => {
  const res = processIncomingEvent({
    session: { ...INITIAL_SIMULATOR_SESSION, botPaused: true },
    flows: INITIAL_FLOWS,
    businessDisplayName: 'Minha Loja',
    event: {
      channel: 'meta_cloud',
      phone: '5562993059765',
      contactName: 'Cliente',
      text: 'Oi',
    },
  });
  assert.equal(res.outboundMessages.length, 0);
  assert.equal(res.ignoredReason, 'bot_paused');
});

test('validateFlow catches unsafe URL and empty buttons', () => {
  const issues = validateFlow({
    ...SCREENSHOT_EXACT_FLOW,
    steps: [
      {
        id: 'bad_cta',
        name: 'CTA inválido',
        kind: 'cta_url',
        body: 'Clique aqui',
        ctaUrl: { label: 'Abrir', url: 'javascript:alert(1)' },
      },
      {
        id: 'empty_btns',
        name: 'Sem botões',
        kind: 'reply_buttons',
        body: 'Escolha',
        buttons: [],
      },
    ],
    entryStepId: 'bad_cta',
  });
  assert.ok(issues.some((i) => i.stepId === 'bad_cta' && i.severity === 'error'));
  assert.ok(issues.some((i) => i.stepId === 'empty_btns' && i.severity === 'error'));
});

test('processIncomingEvent accepts numeric reply matching button option', () => {
  const res = processIncomingEvent({
    session: INITIAL_SIMULATOR_SESSION,
    flows: INITIAL_FLOWS,
    businessDisplayName: 'Afeto Kids',
    event: {
      channel: 'baileys',
      phone: '556293059765',
      contactName: 'Cliente',
      text: '2',
    },
  });
  assert.equal(res.outboundMessages.length, 1);
  assert.equal(res.outboundMessages[0].kind, 'reply_buttons');
  assert.ok(res.outboundMessages[0].body.includes('Pix'));
});

test('AFETO_KIDS_FLOW guides customer from Pix to order protocol and confirmation', () => {
  assert.equal(validateFlow(AFETO_KIDS_FLOW).filter((i) => i.severity === 'error').length, 0);

  const afterPix = processIncomingEvent({
    session: {
      ...INITIAL_SIMULATOR_SESSION,
      lastStepId: 'ak_pagamento_pix',
    },
    flows: INITIAL_FLOWS,
    businessDisplayName: 'Afeto Kids',
    now: new Date('2026-12-28T16:56:00Z'),
    event: {
      channel: 'simulator',
      phone: '556293059765',
      contactName: 'Cliente Afeto',
      text: 'Já fiz o Pix',
      buttonReplyId: 'ak_btn_ja_fiz_pix',
      buttonReplyTitle: 'Já fiz o Pix',
    },
  });

  assert.equal(afterPix.outboundMessages.length, 2);
  assert.equal(afterPix.outboundMessages[0].kind, 'text');
  assert.match(afterPix.outboundMessages[0].body, /\d{14}/);
  assert.equal(afterPix.outboundMessages[1].kind, 'reply_buttons');
  assert.ok(
    afterPix.outboundMessages[1].buttons?.some((b) => b.title === 'Confirmar pedido'),
  );

  const afterConfirm = processIncomingEvent({
    session: {
      ...INITIAL_SIMULATOR_SESSION,
      ...afterPix.updatedSessionPatch,
      messages: [...INITIAL_SIMULATOR_SESSION.messages, afterPix.inboundMessage, ...afterPix.outboundMessages],
    },
    flows: INITIAL_FLOWS,
    businessDisplayName: 'Afeto Kids',
    event: {
      channel: 'simulator',
      phone: '556293059765',
      contactName: 'Cliente Afeto',
      text: 'Confirmar pedido',
      buttonReplyId: 'ak_btn_confirmar',
      buttonReplyTitle: 'Confirmar pedido',
    },
  });

  assert.equal(afterConfirm.outboundMessages.length, 1);
  assert.ok(afterConfirm.outboundMessages[0].body.includes('Pedido confirmado'));
});

test('switching active catch-all flow ensures next typed reply uses newly active flow', () => {
  const switchedFlows = INITIAL_FLOWS.map((f) =>
    f.id === 'flow_atendimento_botoes'
      ? { ...f, active: true }
      : f.id === 'flow_afeto_kids'
        ? { ...f, active: false }
        : f,
  );
  const res = processIncomingEvent({
    session: {
      ...INITIAL_SIMULATOR_SESSION,
      activeFlowId: 'flow_afeto_kids',
      lastStepId: 'ak_boas_vindas',
    },
    flows: switchedFlows,
    businessDisplayName: 'Loja',
    event: {
      channel: 'baileys',
      phone: '556293059765',
      contactName: 'Cliente',
      text: '2',
    },
  });
  assert.equal(res.matchedFlow?.id, 'flow_atendimento_botoes');
});

test('pinnedFlowId lets one conversation follow a specific flow even if another flow is active', () => {
  const res = processIncomingEvent({
    session: {
      ...INITIAL_SIMULATOR_SESSION,
      id: 'wa_custom_pin',
      channel: 'baileys',
      activeFlowId: 'flow_atendimento_botoes',
      pinnedFlowId: 'flow_atendimento_botoes',
      messages: [],
    },
    flows: INITIAL_FLOWS, // flow_afeto_kids is active, flow_atendimento_botoes is inactive
    businessDisplayName: 'Loja',
    event: {
      channel: 'baileys',
      phone: '556293059765',
      contactName: 'Cliente',
      text: 'Oi',
    },
  });
  assert.equal(res.matchedFlow?.id, 'flow_atendimento_botoes');
});

test('getBrazilianPhoneCandidates generates both 13-digit and 12-digit forms for Brazil', () => {
  assert.deepEqual(getBrazilianPhoneCandidates('62993059765'), [
    '5562993059765',
    '556293059765',
  ]);
  assert.deepEqual(getBrazilianPhoneCandidates('556293059765'), [
    '556293059765',
    '5562993059765',
  ]);
  assert.deepEqual(getBrazilianPhoneCandidates('+55 (62) 99305-9765'), [
    '5562993059765',
    '556293059765',
  ]);
});

test('isSelfChatJid matches own phone and LID without matching customer chats', () => {
  assert.equal(
    isSelfChatJid('556293208226@s.whatsapp.net', '556293208226:4@s.whatsapp.net', '254687718686850:4@lid'),
    true,
  );
  assert.equal(
    isSelfChatJid('254687718686850@lid', '556293208226:4@s.whatsapp.net', '254687718686850:4@lid'),
    true,
  );
  assert.equal(
    isSelfChatJid('105738655510628@lid', '556293208226:4@s.whatsapp.net', '254687718686850:4@lid'),
    false,
  );
  assert.equal(
    isSelfChatJid('556293059765@s.whatsapp.net', '556293208226:4@s.whatsapp.net', '254687718686850:4@lid'),
    false,
  );
});

import type { AutomationFlow, BusinessProfile, ChatSession, TemplateSummary } from './types';

export const DEFAULT_BUSINESS_PROFILE: BusinessProfile = {
  displayName: 'Afeto Kids',
  phoneDisplay: '+55 62 9320-8226',
  verified: true,
  brandColor: '#1E3A5F',
  brandInitials: 'AK',
  responseDelayMs: 350,
};

export const AFETO_KIDS_FLOW: AutomationFlow = {
  id: 'flow_afeto_kids',
  name: 'Afeto Kids — Pedido & Pix',
  description:
    'Atendimento completo para a loja Afeto Kids (moda infantil masculina): guia o cliente por botões clicáveis até escolher o conjunto, fazer o Pix e confirmar o pedido com protocolo.',
  active: true,
  triggerMode: 'any',
  keywords: ['oi', 'olá', 'ola', 'bom dia', 'boa tarde', 'boa noite', 'menu', 'pix', 'conjunto'],
  entryStepId: 'ak_boas_vindas',
  steps: [
    {
      id: 'ak_boas_vindas',
      name: 'Boas-vindas (2 botões)',
      kind: 'reply_buttons',
      body:
        'Que bom você por aqui na *Afeto Kids*! 😊\n\n' +
        'Moda infantil masculina com estilo e conforto. Como posso te ajudar?',
      buttons: [
        { id: 'ak_btn_conjuntos', title: 'Ver conjuntos', nextStepId: 'ak_produtos' },
        { id: 'ak_btn_pix', title: 'Fazer Pix / Pagar', nextStepId: 'ak_pagamento_pix' },
      ],
    },
    {
      id: 'ak_produtos',
      name: 'Opções de produtos (3 botões)',
      kind: 'reply_buttons',
      body:
        'Escolha a linha de *moda infantil masculina* que você procura:\n\n' +
        'Trabalhamos com tamanhos do *1 ao 10 anos*, envio rápido e atendimento personalizado.\n\n' +
        '💡 *Dica:* _Toque na opção abaixo para escolher o tamanho e finalizar no Pix._',
      buttons: [
        { id: 'ak_btn_social', title: 'Conjunto Social', nextStepId: 'ak_tamanhos' },
        { id: 'ak_btn_casual', title: 'Conjunto Casual', nextStepId: 'ak_tamanhos' },
        { id: 'ak_btn_outros', title: 'Outros assuntos', nextStepId: 'ak_protocolo' },
      ],
    },
    {
      id: 'ak_tamanhos',
      name: 'Escolha do tamanho (3 botões)',
      kind: 'reply_buttons',
      body:
        '*Ótima escolha!* 🤗\n\n' +
        'Separamos os melhores modelos masculinos da *Afeto Kids* para você.\n\n' +
        'Qual tamanho você deseja confirmar?',
      buttons: [
        { id: 'ak_tam_1_3', title: 'Tam 1 a 3 anos', nextStepId: 'ak_pagamento_pix' },
        { id: 'ak_tam_4_6', title: 'Tam 4 a 6 anos', nextStepId: 'ak_pagamento_pix' },
        { id: 'ak_tam_7_10', title: 'Tam 7 a 10 anos', nextStepId: 'ak_pagamento_pix' },
      ],
    },
    {
      id: 'ak_pagamento_pix',
      name: 'Pagamento via Pix (3 botões)',
      kind: 'reply_buttons',
      body:
        'Para garantir seu pedido na *Afeto Kids*, faça o pagamento via *Pix*:\n\n' +
        'Chave Pix (celular): 6293208226\n' +
        'Favorecido: *Afeto Kids Moda Infantil*\n\n' +
        '💡 *Dica:* _Após pagar, toque em *Já fiz o Pix* para confirmar seu pedido e produto._',
      buttons: [
        { id: 'ak_btn_ja_fiz_pix', title: 'Já fiz o Pix', nextStepId: 'ak_protocolo_pedido' },
        { id: 'ak_btn_trocar_prod', title: 'Trocar produto', nextStepId: 'ak_produtos' },
        { id: 'ak_btn_talvez', title: 'Talvez na próxima', nextStepId: 'ak_despedida' },
      ],
    },
    {
      id: 'ak_protocolo_pedido',
      name: 'Número do pedido (protocolo)',
      kind: 'text',
      generateProtocol: true,
      body:
        'Antes de seguirmos, deixa eu te dizer o *número do seu pedido* na Afeto Kids:\n\n' +
        '{{protocolo}}',
      nextStepId: 'ak_confirmar_final',
    },
    {
      id: 'ak_confirmar_final',
      name: 'Confirmar pedido e produto',
      kind: 'reply_buttons',
      body:
        '*Perfeito!* 😊\n\n' +
        'Envie aqui o *comprovante do Pix* junto com a *foto ou nome do conjunto* escolhido.\n\n' +
        'Confirma seu pedido para separarmos agora?',
      buttons: [
        { id: 'ak_btn_confirmar', title: 'Confirmar pedido', nextStepId: 'ak_pedido_confirmado' },
        { id: 'ak_btn_atendente', title: 'Falar com atendente', nextStepId: 'ak_humano' },
        { id: 'ak_btn_menu', title: 'Voltar ao menu', nextStepId: 'ak_boas_vindas' },
      ],
    },
    {
      id: 'ak_pedido_confirmado',
      name: 'Pedido confirmado',
      kind: 'text',
      body:
        '*Pedido confirmado!* ✅\n\n' +
        'Número do pedido: *{{protocolo}}*\n' +
        'Loja: *Afeto Kids Moda Infantil*\n\n' +
        'Nossa equipe já vai conferir seu Pix e confirmar os detalhes da entrega por aqui. Obrigado pela preferência! 💙',
    },
    {
      id: 'ak_protocolo',
      name: 'Protocolo de atendimento',
      kind: 'text',
      generateProtocol: true,
      body:
        'Antes de seguirmos, deixa eu só te dizer o *número do seu protocolo* para este atendimento:\n\n' +
        '{{protocolo}}',
      nextStepId: 'ak_outros_menu',
    },
    {
      id: 'ak_outros_menu',
      name: 'Menu de lista Afeto Kids',
      kind: 'list',
      body: 'Também posso te ajudar com outros serviços da *Afeto Kids* 😊\n\nEscolha uma das opções abaixo:',
      listButtonLabel: 'Ver opções',
      listSections: [
        {
          title: 'Atendimento Afeto Kids',
          rows: [
            {
              id: 'ak_opt_pix',
              title: 'Fazer Pix agora',
              description: 'Receba a chave Pix e confirme seu pedido',
              nextStepId: 'ak_pagamento_pix',
            },
            {
              id: 'ak_opt_conjuntos',
              title: 'Ver conjuntos',
              description: 'Moda infantil masculina do 1 ao 10 anos',
              nextStepId: 'ak_produtos',
            },
            {
              id: 'ak_opt_atendente',
              title: 'Falar com atendente',
              description: 'Transferir conversa para nossa equipe',
              nextStepId: 'ak_humano',
            },
          ],
        },
      ],
    },
    {
      id: 'ak_humano',
      name: 'Aviso de atendente',
      kind: 'text',
      body:
        'Perfeito! A equipe da *Afeto Kids* já recebeu seu protocolo *{{protocolo}}* e vai responder por aqui em instantes. 👋',
    },
    {
      id: 'ak_despedida',
      name: 'Despedida automática',
      kind: 'text',
      body:
        'Ok, continuo aqui para te ajudar no que precisar.\n\n' +
        'Se quiser ver nossos looks ou falar comigo a qualquer hora, é só escrever oi.\n\n' +
        'Até mais! 👋',
    },
  ],
  updatedAt: '2026-12-28T16:56:00.000Z',
};

export const SCREENSHOT_EXACT_FLOW: AutomationFlow = {
  id: 'flow_atendimento_botoes',
  name: 'Modelo de referência (2/3 botões)',
  description:
    'Modelo original baseado nas capturas de exemplo: boas-vindas com 2 botões clicáveis, aviso com 3 botões, link externo e envio de protocolo seguido de menu.',
  active: false,
  triggerMode: 'any',
  keywords: ['oi', 'olá', 'ola', 'bom dia', 'boa tarde', 'boa noite', 'menu'],
  entryStepId: 'step_boas_vindas',
  steps: [
    {
      id: 'step_boas_vindas',
      name: 'Boas-vindas (2 botões)',
      kind: 'reply_buttons',
      body: 'Que bom, você voltou! 😊\n\nComo posso te ajudar?',
      buttons: [
        { id: 'btn_renovar_prezao', title: 'Renovar Prezão', nextStepId: 'step_aviso_linha' },
        { id: 'btn_outros_assuntos', title: 'Outros assuntos', nextStepId: 'step_protocolo' },
      ],
    },
    {
      id: 'step_aviso_linha',
      name: 'Aviso com 3 botões',
      kind: 'reply_buttons',
      body:
        'A linha {{telefone}} precisa de *recarga* para voltar a ficar ativa.\n\n' +
        'Sem o número você pode perder acessos importantes, como *apps de bancos, redes sociais e chave Pix.*\n\n' +
        '💡 *Dica:* _Recarregue pelo app para receber mais benefícios._',
      buttons: [
        { id: 'btn_recarregar_zap', title: 'Recarregar WhatsApp', nextStepId: 'step_link_bonus' },
        { id: 'btn_recarregar_app', title: 'Recarregar no app', nextStepId: 'step_link_bonus' },
        { id: 'btn_talvez_proxima', title: 'Talvez na próxima', nextStepId: 'step_despedida' },
      ],
    },
    {
      id: 'step_link_bonus',
      name: 'Botão de link externo',
      kind: 'cta_url',
      body:
        '*Ótima escolha!* 🤗\n\n' +
        'Entre no site oficial e faça sua recarga com bônus!\n\n' +
        '_Bônus de internet serão válidos por 7 dias._',
      ctaUrl: {
        label: 'Recarregar com bônus',
        url: 'https://www.claro.com.br',
      },
      nextStepId: 'step_pos_link',
    },
    {
      id: 'step_pos_link',
      name: 'Confirmação pós-link',
      kind: 'reply_buttons',
      body: 'Se precisar de mais alguma coisa, é só clicar abaixo.',
      buttons: [
        { id: 'btn_voltar_menu', title: 'Voltar ao menu', nextStepId: 'step_boas_vindas' },
        { id: 'btn_encerrar', title: 'Encerrar', nextStepId: 'step_despedida' },
      ],
    },
    {
      id: 'step_protocolo',
      name: 'Número do protocolo',
      kind: 'text',
      generateProtocol: true,
      body:
        'Antes de seguirmos, deixa eu só te dizer o *número do seu protocolo* para este atendimento:\n\n' +
        '{{protocolo}}',
      nextStepId: 'step_outros_menu',
    },
    {
      id: 'step_outros_menu',
      name: 'Menu outros serviços',
      kind: 'list',
      body: 'Também posso te ajudar com outros serviços 😊\n\nEscolha uma das opções abaixo:',
      listButtonLabel: 'Ver opções',
      listSections: [
        {
          title: 'Serviços rápidos',
          rows: [
            {
              id: 'opt_segunda_via',
              title: '2ª via de fatura',
              description: 'Receba seu boleto ou código Pix agora',
              nextStepId: 'step_fatura_enviada',
            },
            {
              id: 'opt_planos',
              title: 'Planos e bônus',
              description: 'Conheça ofertas disponíveis na sua linha',
              nextStepId: 'step_link_bonus',
            },
            {
              id: 'opt_atendente',
              title: 'Falar com atendente',
              description: 'Transferir este atendimento para equipe',
              nextStepId: 'step_humano',
            },
          ],
        },
      ],
    },
    {
      id: 'step_fatura_enviada',
      name: 'Resposta 2ª via',
      kind: 'cta_url',
      body:
        'Aqui está o acesso rápido para consultar sua fatura do protocolo *{{protocolo}}*.\n\n' +
        '_Disponível para Pix e cartão._',
      ctaUrl: {
        label: 'Acessar fatura',
        url: 'https://www.claro.com.br',
      },
    },
    {
      id: 'step_humano',
      name: 'Aviso de atendente',
      kind: 'text',
      body:
        'Perfeito! Um atendente já recebeu seu protocolo *{{protocolo}}* e vai responder por aqui em instantes. 👋',
    },
    {
      id: 'step_despedida',
      name: 'Despedida automática',
      kind: 'text',
      body:
        'Ok, continuo aqui para te ajudar no que precisar.\n\n' +
        'Se quiser falar comigo a qualquer hora, é só escrever oi.\n\n' +
        'Até mais! 👋',
    },
  ],
  updatedAt: '2026-12-22T12:52:00.000Z',
};

export const STORE_TEMPLATE_FLOW: AutomationFlow = {
  id: 'flow_loja_vendas',
  name: 'Loja & Catálogo Rápido',
  description: 'Recebe qualquer cliente, mostra botões de compra e envia link direto do catálogo.',
  active: false,
  triggerMode: 'keyword',
  keywords: ['catalogo', 'catálogo', 'preco', 'preço', 'comprar', 'loja'],
  entryStepId: 'loja_inicio',
  steps: [
    {
      id: 'loja_inicio',
      name: 'Boas-vindas da loja',
      kind: 'reply_buttons',
      body: 'Olá, *{{nome}}*! Que bom ter você aqui. 🛍️\n\nComo posso te ajudar hoje?',
      buttons: [
        { id: 'btn_loja_catalogo', title: 'Ver catálogo', nextStepId: 'loja_link' },
        { id: 'btn_loja_pedido', title: 'Status do pedido', nextStepId: 'loja_protocolo' },
        { id: 'btn_loja_duvida', title: 'Falar com vendedor', nextStepId: 'loja_vendedor' },
      ],
    },
    {
      id: 'loja_link',
      name: 'Botão abrir catálogo',
      kind: 'cta_url',
      body: '*Catálogo atualizado!* ✨\n\nClique no botão abaixo para ver todos os modelos e tamanhos disponíveis.',
      ctaUrl: {
        label: 'Abrir catálogo',
        url: 'https://exemplo-sua-loja.com.br',
      },
    },
    {
      id: 'loja_protocolo',
      name: 'Protocolo do pedido',
      kind: 'text',
      generateProtocol: true,
      body: 'Anotamos sua consulta com o protocolo:\n\n*{{protocolo}}*\n\nEnvie o número do seu pedido para consultarmos agora.',
    },
    {
      id: 'loja_vendedor',
      name: 'Encaminhar vendedor',
      kind: 'text',
      body: 'Um vendedor da nossa equipe já vai te chamar por aqui. Obrigado pela paciência! 😊',
    },
  ],
  updatedAt: '2026-12-22T12:00:00.000Z',
};

export const SCHEDULE_TEMPLATE_FLOW: AutomationFlow = {
  id: 'flow_agendamento',
  name: 'Agendamento Automático',
  description: 'Qualifica o cliente com botões rápidos de horário e envia confirmação.',
  active: false,
  triggerMode: 'keyword',
  keywords: ['agendar', 'agenda', 'horario', 'horário', 'marcar'],
  entryStepId: 'ag_inicio',
  steps: [
    {
      id: 'ag_inicio',
      name: 'Escolha do período',
      kind: 'reply_buttons',
      body: 'Vamos marcar seu horário! 📅\n\nQual período fica melhor para você?',
      buttons: [
        { id: 'btn_ag_manha', title: 'Manhã (9h às 12h)', nextStepId: 'ag_protocolo' },
        { id: 'btn_ag_tarde', title: 'Tarde (14h às 18h)', nextStepId: 'ag_protocolo' },
        { id: 'btn_ag_cancelar', title: 'Agora não', nextStepId: 'ag_depois' },
      ],
    },
    {
      id: 'ag_protocolo',
      name: 'Confirmação com protocolo',
      kind: 'text',
      generateProtocol: true,
      body: 'Perfeito! Seu pedido de agendamento foi registrado:\n\nProtocolo: *{{protocolo}}*\n\nEm breve confirmaremos o horário exato.',
    },
    {
      id: 'ag_depois',
      name: 'Até mais',
      kind: 'text',
      body: 'Tudo bem! Quando quiser agendar, é só mandar *agendar* por aqui. 👋',
    },
  ],
  updatedAt: '2026-12-22T12:00:00.000Z',
};

export const INITIAL_FLOWS: AutomationFlow[] = [
  AFETO_KIDS_FLOW,
  SCREENSHOT_EXACT_FLOW,
  STORE_TEMPLATE_FLOW,
  SCHEDULE_TEMPLATE_FLOW,
];

export const TEMPLATE_LIBRARY: TemplateSummary[] = [
  {
    id: 'tpl_afeto_kids',
    name: 'Afeto Kids — Pedido & Pix (Moda Infantil)',
    category: 'Vendas & Pix',
    description:
      'Fluxo completo no mesmo estilo dos prints: escolha de conjuntos masculinos, tamanho, chave Pix, protocolo automático e confirmação do pedido.',
    stepCount: AFETO_KIDS_FLOW.steps.length,
    flow: AFETO_KIDS_FLOW,
  },
  {
    id: 'tpl_imagens',
    name: 'Modelo de referência (2/3 botões)',
    category: 'Atendimento',
    description:
      'Fluxo original com botões de resposta, aviso com 3 botões, botão de link externo, protocolo e menu de lista.',
    stepCount: SCREENSHOT_EXACT_FLOW.steps.length,
    flow: SCREENSHOT_EXACT_FLOW,
  },
  {
    id: 'tpl_loja',
    name: 'Loja & Catálogo Rápido',
    category: 'Vendas',
    description: 'Atende clientes automaticamente com 3 botões clicáveis e link direto para seu catálogo.',
    stepCount: STORE_TEMPLATE_FLOW.steps.length,
    flow: STORE_TEMPLATE_FLOW,
  },
  {
    id: 'tpl_agenda',
    name: 'Agendamento Automático',
    category: 'Serviços',
    description: 'Permite escolher o melhor período por botão e gera número de protocolo na hora.',
    stepCount: SCHEDULE_TEMPLATE_FLOW.steps.length,
    flow: SCHEDULE_TEMPLATE_FLOW,
  },
];

export const INITIAL_SIMULATOR_SESSION: ChatSession = {
  id: 'sim_default',
  contactName: 'Cliente Teste',
  phone: '62993059765',
  channel: 'simulator',
  botPaused: false,
  protocolNumber: '20262315615382',
  activeFlowId: AFETO_KIDS_FLOW.id,
  lastStepId: 'ak_boas_vindas',
  unreadCount: 0,
  updatedAt: '2026-12-28T16:56:00.000Z',
  messages: [
    {
      id: 'ak_seed_1',
      direction: 'in',
      timestamp: '13:53',
      dateLabel: 'Hoje',
      kind: 'text',
      body: 'Tam 4 a 6 anos',
      quoted: {
        senderName: 'Afeto Kids',
        previewText: 'Ótima escolha! Qual tamanho você deseja confirmar?',
        messageId: 'ak_prev',
      },
      status: 'read',
      source: 'simulator',
    },
    {
      id: 'ak_seed_2',
      direction: 'out',
      timestamp: '13:53',
      kind: 'reply_buttons',
      body:
        'Para garantir seu pedido na *Afeto Kids*, faça o pagamento via *Pix*:\n\n' +
        'Chave Pix (celular): 6293208226\n' +
        'Favorecido: *Afeto Kids Moda Infantil*\n\n' +
        '💡 *Dica:* _Após pagar, toque em *Já fiz o Pix* para confirmar seu pedido e produto._',
      buttons: [
        { id: 'ak_btn_ja_fiz_pix', title: 'Já fiz o Pix', nextStepId: 'ak_protocolo_pedido' },
        { id: 'ak_btn_trocar_prod', title: 'Trocar produto', nextStepId: 'ak_produtos' },
        { id: 'ak_btn_talvez', title: 'Talvez na próxima', nextStepId: 'ak_despedida' },
      ],
      clickedButtonId: 'ak_btn_talvez',
      buttonsDisabled: true,
      status: 'simulated',
      stepId: 'ak_pagamento_pix',
      source: 'simulator',
    },
    {
      id: 'ak_seed_3',
      direction: 'in',
      timestamp: '13:54',
      kind: 'text',
      body: 'Talvez na próxima',
      status: 'read',
      source: 'simulator',
    },
    {
      id: 'ak_seed_4',
      direction: 'out',
      timestamp: '13:54',
      kind: 'text',
      body:
        'Ok, continuo aqui para te ajudar no que precisar.\n\n' +
        'Se quiser ver nossos looks ou falar comigo a qualquer hora, é só escrever oi.\n\n' +
        'Até mais! 👋',
      status: 'simulated',
      stepId: 'ak_despedida',
      source: 'simulator',
    },
    {
      id: 'ak_seed_5',
      direction: 'in',
      timestamp: '13:55',
      kind: 'text',
      body: 'Oi',
      status: 'read',
      source: 'simulator',
    },
    {
      id: 'ak_seed_6',
      direction: 'out',
      timestamp: '13:55',
      kind: 'reply_buttons',
      body:
        'Que bom você por aqui na *Afeto Kids*! 😊\n\n' +
        'Moda infantil masculina com estilo e conforto. Como posso te ajudar?',
      buttons: [
        { id: 'ak_btn_conjuntos', title: 'Ver conjuntos', nextStepId: 'ak_produtos' },
        { id: 'ak_btn_pix', title: 'Fazer Pix / Pagar', nextStepId: 'ak_pagamento_pix' },
      ],
      status: 'simulated',
      stepId: 'ak_boas_vindas',
      source: 'simulator',
    },
  ],
};

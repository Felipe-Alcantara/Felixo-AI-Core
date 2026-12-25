/**
 * Textos do tutorial, do aviso de novidade e da Ajuda, com i18n próprio.
 *
 * pt-BR é a referência: `MessageKey` é derivado dele, o `en` é completo por tipo
 * e um locale parcial cai no pt-BR. Sem biblioteca de i18n (peso no bundle sem necessidade real).
 *
 * O locale sai do `lang` do documento, nunca de `navigator.language`: o override
 * en-US do smoke trocaria o idioma do tour com o app em português.
 *
 * `en-XA` é um pseudo-locale gerado do pt-BR (acentos + cerca de 40% a mais de
 * texto). Serve para provar que nenhuma instrução é cortada quando o texto cresce;
 * não é tradução, e só é alcançável com o `lang` do documento alterado.
 *
 * Os textos dos passos são rascunho, com orçamento de título até 32 e corpo até
 * 240 caracteres (conferido em teste). O corpo de cada alvo cita o nome acessível
 * real do alvo; mudar um rótulo na interface exige mudar o texto aqui.
 */

import {
  HELP_BUTTON_LABEL,
  HELP_BUTTON_LABEL_EN,
  HELP_BUTTON_LABEL_WITH_NEWS,
  HELP_BUTTON_LABEL_WITH_NEWS_EN,
} from './onboarding-help-label'
import { TOPIC_EN, TOPIC_PT_BR } from './onboarding-topic-messages'

export type Message = string | { one: string; other: string }

export const PT_BR = {
  // Tours e novidades
  'tour.inicial.titulo': 'Tutorial do canvas',
  'tour.novidade-ajuda.titulo': 'Novidade: Ajuda',
  'novidade.ajuda.titulo': 'Ajuda',

  // Passos do tutorial inicial (um corpo por alvo da cadeia)
  'passo.projeto.titulo': 'Projeto',
  'passo.projeto.corpo':
    'Em Projetos você escolhe a pasta do computador onde os agentes trabalham. Sem projeto, o agente abre no modo Local.',
  'passo.agente.titulo': 'Agente',
  'passo.agente.corpo':
    'Em Criar, o botão Agente abre um terminal com a CLI escolhida. A seta ao lado configura CLI, modelo e projeto antes de abrir. O tutorial não abre nenhum agente.',
  'passo.agente.corpo-secao': 'Abra a seção Criar para ver o botão Agente.',
  'passo.agente.corpo-menu': 'Abra o menu do canvas para ver Criar e o botão Agente.',
  'passo.contexto.titulo': 'Contexto',
  'passo.contexto.corpo':
    'Novo bloco cria um arquivo .md no canvas. Ligue o bloco a um agente para ele ler e editar esse contexto.',
  'passo.contexto.corpo-secao': 'Abra a seção Criar para ver o botão Novo bloco.',
  'passo.contexto.corpo-menu': 'Abra o menu do canvas para ver Criar e o botão Novo bloco.',
  'passo.organizar.titulo': 'Organizar',
  'passo.organizar.corpo':
    'Em Organizar, o botão Organizar arruma os blocos do canvas em uma matriz, e Enquadrar mostra todos de uma vez. O tutorial não move nenhum bloco.',
  'passo.organizar.corpo-menu': 'Abra o menu do canvas para ver Organizar, que arruma os blocos.',
  'passo.terminal.titulo': 'Terminais',
  'passo.terminal.corpo':
    'Cada agente é um terminal de verdade. Em Elementos você acompanha os terminais do canvas. Para um terminal comum, escolha Nenhum (shell) ao configurar o agente.',
  'passo.terminal.corpo-puck': 'Elementos está recolhido neste botão. Abra para ver os terminais.',
  'passo.terminal.corpo-canvas': 'Os terminais aparecem como blocos aqui no canvas.',
  'passo.ajuda.titulo': 'Onde rever',
  'passo.ajuda.corpo':
    'Pronto. Em Ajuda, nesta barra, há um tour por assunto (agentes, notas, contas e outros) e dá para rever este. O tutorial não criou nada nem abriu agentes.',

  // Pergunta de quem usa e textos dos roteiros por perfil (os demais reaproveitam os passos acima)
  'perfil.antes': 'Antes de começar',
  'perfil.pergunta.titulo': 'Qual é o seu caso?',
  'perfil.pergunta.corpo':
    'A resposta só muda este tutorial: os passos e o jeito de explicar. Nenhuma configuração muda. Para trocar depois, reabra o tutorial em Ajuda.',
  'perfil.programador': 'Eu programo',
  'perfil.fora-da-area': 'Não sou da área',
  'perfil.curioso': 'Estou só conhecendo',
  'perfil.hobby': 'Uso por hobby',
  'perfil.aprender': 'Quero aprender sobre IA',
  'perfil.atual': '{opcao} (atual)',
  'perfil.pular': 'Pular pergunta',
  'passo.simples-agente.corpo':
    'Um agente é uma IA que faz tarefas no computador. O botão Agente abre um: escreva o pedido com as suas palavras, como numa conversa, e aperte Enter. O tutorial não abre nenhum.',
  'passo.simples-projeto.corpo':
    'Em Projetos você escolhe a pasta em que o agente pode trabalhar. Para experimentar, use uma pasta só de testes. Sem escolher nenhuma, ele abre no modo Local.',
  'passo.simples-contexto.corpo':
    'Novo bloco cria uma folha de anotações no canvas, o quadro onde tudo fica. Ligue a folha a um agente e ele lê o que você escreveu, sem precisar repetir.',
  'passo.simples-organizar.corpo':
    'Quando o quadro ficar cheio, o botão Organizar põe os blocos lado a lado, e Enquadrar mostra todos de uma vez. O tutorial não move nada.',
  'passo.conceito-agente.corpo':
    'Um modelo de IA gera texto. Um agente é um modelo com ferramentas: lê arquivos, roda comandos e repete até terminar a tarefa. O botão Agente abre um, e você acompanha o que ele faz.',
  'passo.conceito-terminal.corpo':
    'A CLI é o programa que dá ferramentas ao modelo, e ela roda num terminal, uma janela de texto. Em Elementos ficam os terminais: abra um para ver o agente ler, decidir e agir.',
  'passo.conceito-contexto.corpo':
    'Contexto é o que o modelo consegue ler ao responder: seu pedido, a conversa e os arquivos abertos. Novo bloco cria uma nota .md; ligue-a a um agente para ele poder ler.',
  'passo.conceito-projeto.corpo':
    'O agente trabalha dentro de uma pasta: é de lá que ele lê os arquivos que entram no contexto. Em Projetos você escolhe qual. Sem projeto, ele abre no modo Local.',

  // Mini-tour da novidade "Ajuda"
  'passo.ajuda-novidade.titulo': 'Ajuda',
  'passo.ajuda-novidade.corpo':
    'Novidade: a Ajuda reúne o tutorial do canvas e as novidades. Reabra o tutorial quando quiser.',

  // Mini-tour da novidade "Cadeia de contas"
  'tour.novidade-cadeia-contas.titulo': 'Novidade: cadeia de contas',
  'novidade.cadeia-contas.titulo': 'Cadeia de contas',
  'passo.cadeia-contas-novidade.titulo': 'Cadeia de contas',
  'passo.cadeia-contas-novidade.corpo':
    'Novidade: quando uma conta bate o limite, a cadeia de contas propõe outra, sempre com a sua confirmação. Vem desligada; ligue em Configurações, Contas e limites.',

  // Mini-tour da novidade "Tours por assunto"
  'tour.novidade-tours.titulo': 'Novidade: tours por assunto',
  'novidade.tours.titulo': 'Tours por assunto',
  'passo.tours-novidade.titulo': 'Tours por assunto',
  'passo.tours-novidade.corpo':
    'Novidade: em Ajuda há um tour para cada assunto, como Agentes, Notas e arquivos e Contas e limites. Cada passo diz para que serve e dá um exemplo.',

  // Card do tour
  'card.contador': 'Passo {n} de {m}',
  'card.sair': 'Sair do tour',
  'card.pular': 'Pular tutorial',
  'card.voltar': 'Voltar',
  'card.proximo': 'Próximo',
  'card.concluir': 'Concluir',

  // Região live (anúncios para leitor de tela)
  'anuncio.passo': 'Passo {n} de {m}: {titulo}',
  'anuncio.aberto-sem-foco': 'Tutorial do canvas aberto ao lado da barra lateral. Passo 1 de {m}: {titulo}.',
  'anuncio.retomado': 'Tutorial retomado no passo {n} de {m}: {titulo}.',
  'anuncio.pergunta': 'Tutorial do canvas aberto ao lado da barra lateral: {titulo}',
  'anuncio.concluido': 'Tutorial concluído. Reabra em Ajuda.',
  'anuncio.fechado': 'Tutorial fechado. Reabra em Ajuda.',
  'anuncio.novidade': 'Novidade em Ajuda: {titulo}.',

  // Aviso de novidade
  'aviso.rotulo': 'Novidade',
  'aviso.titulo': 'Novidade: {titulo}',
  'aviso.ver': 'Ver',
  'aviso.agora-nao': 'Agora não',

  // Ajuda
  // O botão do rail formata no chunk do canvas; as constantes são as mesmas.
  'ajuda.botao': HELP_BUTTON_LABEL,
  'ajuda.botao-novidades': { ...HELP_BUTTON_LABEL_WITH_NEWS },
  'ajuda.menu.rotulo': 'Ajuda',
  'ajuda.secao.tutorial': 'Tutorial do canvas',
  'ajuda.secao.assuntos': 'Tours por assunto',
  'ajuda.secao.novidades': 'Novidades',
  'ajuda.status.nao-visto': 'Não visto',
  'ajuda.status.em-andamento': 'Em andamento',
  'ajuda.status.interrompido': 'Interrompido no passo {n}',
  'ajuda.status.pulado': 'Pulado',
  'ajuda.status.concluido': 'Concluído em {data}',
  'ajuda.status.atualizado': 'Atualizado',
  'ajuda.status.novo': 'Novo',
  'ajuda.status.indisponivel': 'Indisponível nesta versão',
  'ajuda.acao.iniciar': 'Iniciar',
  'ajuda.acao.continuar': 'Continuar do passo {n}',
  'ajuda.acao.rever': 'Rever',
  'ajuda.acao.recomecar': 'Recomeçar',
  'ajuda.acao.ver': 'Ver',
  'ajuda.novidades.vazio': 'Nenhuma novidade por enquanto.',
  'ajuda.novidades.historico': 'Ver todas as novidades',
  'ajuda.atalhos': 'Atalhos do teclado',
  'ajuda.redefinir': 'Redefinir tutoriais',
  'ajuda.redefinir.pergunta': 'Redefinir o progresso de todos os tutoriais?',
  'ajuda.redefinir.confirmar': 'Redefinir',
  'ajuda.redefinir.cancelar': 'Cancelar',
  'ajuda.sem-persistencia': 'O progresso não será salvo nesta sessão.',
  ...TOPIC_PT_BR,
} satisfies Record<string, Message>

/** Toda chave de mensagem; pt-BR é completo por construção. */
export type MessageKey = keyof typeof PT_BR

export type MessageCatalog = Partial<Record<MessageKey, Message>>

export type OnboardingLocale = 'pt-BR' | 'en' | 'en-XA'

export const DEFAULT_ONBOARDING_LOCALE: OnboardingLocale = 'pt-BR'
export const ONBOARDING_LOCALES: readonly OnboardingLocale[] = Object.freeze(['pt-BR', 'en', 'en-XA'])

/** Inglês completo. O corpo de cada alvo cita o nome acessível do botão em inglês. */
export const EN = {
  'tour.inicial.titulo': 'Canvas tutorial',
  'tour.novidade-ajuda.titulo': 'New: Help',
  'novidade.ajuda.titulo': 'Help',
  'passo.projeto.titulo': 'Project',
  'passo.projeto.corpo':
    'In Projects you pick the folder on your computer where agents work. Without a project, the agent opens in Local mode.',
  'passo.agente.titulo': 'Agent',
  'passo.agente.corpo':
    'In Create, the Agent button opens a terminal with the chosen CLI. The arrow next to it sets CLI, model and project before opening. The tutorial opens no agent.',
  'passo.agente.corpo-secao': 'Open the Create section to see the Agent button.',
  'passo.agente.corpo-menu': 'Open the canvas menu to see Create and the Agent button.',
  'passo.contexto.titulo': 'Context',
  'passo.contexto.corpo':
    'New block creates an .md file on the canvas. Link the block to an agent so it can read and edit that context.',
  'passo.contexto.corpo-secao': 'Open the Create section to see the New block button.',
  'passo.contexto.corpo-menu': 'Open the canvas menu to see Create and the New block button.',
  'passo.organizar.titulo': 'Organize',
  'passo.organizar.corpo':
    'In Organize, the Organize button arranges the canvas blocks in a grid, and Fit view shows them all at once. The tutorial moves no block.',
  'passo.organizar.corpo-menu': 'Open the canvas menu to see Organize, which arranges the blocks.',
  'passo.terminal.titulo': 'Terminals',
  'passo.terminal.corpo':
    'Each agent is a real terminal. In Elements you follow the terminals on the canvas. For a plain terminal, choose None (shell) when configuring the agent.',
  'passo.terminal.corpo-puck': 'Elements is collapsed into this button. Open it to see the terminals.',
  'passo.terminal.corpo-canvas': 'Terminals show up as blocks here on the canvas.',
  'passo.ajuda.titulo': 'Where to review',
  'passo.ajuda.corpo':
    'Done. In Help, on this bar, there is a tour for each subject (agents, notes, accounts and more), and you can replay this one. The tutorial created nothing and opened no agents.',
  'perfil.antes': 'Before we start',
  'perfil.pergunta.titulo': 'Which one is you?',
  'perfil.pergunta.corpo':
    'Your answer only changes this tutorial: the steps and how things are explained. No setting changes. To change it later, reopen the tutorial in Help.',
  'perfil.programador': 'I write code',
  'perfil.fora-da-area': 'This is not my field',
  'perfil.curioso': 'Just looking around',
  'perfil.hobby': 'I use it as a hobby',
  'perfil.aprender': 'I want to learn about AI',
  'perfil.atual': '{opcao} (current)',
  'perfil.pular': 'Skip question',
  'passo.simples-agente.corpo':
    'An agent is an AI that does tasks on your computer. The Agent button opens one: write your request in your own words, as in a conversation, and press Enter. The tutorial opens none.',
  'passo.simples-projeto.corpo':
    'In Projects you pick the folder the agent may work in. To try it out, use a folder just for tests. If you pick none, it opens in Local mode.',
  'passo.simples-contexto.corpo':
    'New block creates a note sheet on the canvas, the board where everything sits. Link the sheet to an agent and it reads what you wrote, so you do not repeat yourself.',
  'passo.simples-organizar.corpo':
    'When the board gets crowded, the Organize button puts the blocks side by side, and Fit view shows them all at once. The tutorial moves nothing.',
  'passo.conceito-agente.corpo':
    'An AI model generates text. An agent is a model with tools: it reads files, runs commands and repeats until the task is done. The Agent button opens one, and you watch it work.',
  'passo.conceito-terminal.corpo':
    'The CLI is the program that gives the model tools, and it runs in a terminal, a text window. Elements lists the terminals: open one to watch the agent read, decide and act.',
  'passo.conceito-contexto.corpo':
    'Context is what the model can read while answering: your request, the conversation and the open files. New block creates an .md note; link it to an agent so it can read it.',
  'passo.conceito-projeto.corpo':
    'The agent works inside a folder: that is where it reads the files that go into context. In Projects you choose which one. Without a project, it opens in Local mode.',
  'passo.ajuda-novidade.titulo': 'Help',
  'passo.ajuda-novidade.corpo':
    'New: Help brings together the canvas tutorial and what is new. Reopen the tutorial whenever you want.',
  'tour.novidade-cadeia-contas.titulo': 'New: account chain',
  'novidade.cadeia-contas.titulo': 'Account chain',
  'passo.cadeia-contas-novidade.titulo': 'Account chain',
  'passo.cadeia-contas-novidade.corpo':
    'New: when an account hits its limit, the account chain suggests another, always with your confirmation. It is off; turn it on in Settings, Accounts and limits.',
  'tour.novidade-tours.titulo': 'New: tours by subject',
  'novidade.tours.titulo': 'Tours by subject',
  'passo.tours-novidade.titulo': 'Tours by subject',
  'passo.tours-novidade.corpo':
    'New: Help has a tour for each subject, such as Agents, Notes and files and Accounts and limits. Each step says what it is for and gives an example.',
  'card.contador': 'Step {n} of {m}',
  'card.sair': 'Leave tour',
  'card.pular': 'Skip tutorial',
  'card.voltar': 'Back',
  'card.proximo': 'Next',
  'card.concluir': 'Finish',
  'anuncio.passo': 'Step {n} of {m}: {titulo}',
  'anuncio.aberto-sem-foco': 'Canvas tutorial open next to the sidebar. Step 1 of {m}: {titulo}.',
  'anuncio.retomado': 'Tutorial resumed at step {n} of {m}: {titulo}.',
  'anuncio.pergunta': 'Canvas tutorial open next to the sidebar: {titulo}',
  'anuncio.concluido': 'Tutorial completed. Reopen it in Help.',
  'anuncio.fechado': 'Tutorial closed. Reopen it in Help.',
  'anuncio.novidade': 'New in Help: {titulo}.',
  'aviso.rotulo': 'New',
  'aviso.titulo': 'New: {titulo}',
  'aviso.ver': 'View',
  'aviso.agora-nao': 'Not now',
  'ajuda.botao': HELP_BUTTON_LABEL_EN,
  'ajuda.botao-novidades': { ...HELP_BUTTON_LABEL_WITH_NEWS_EN },
  'ajuda.menu.rotulo': 'Help',
  'ajuda.secao.tutorial': 'Canvas tutorial',
  'ajuda.secao.assuntos': 'Tours by subject',
  'ajuda.secao.novidades': "What's new",
  'ajuda.status.nao-visto': 'Not seen',
  'ajuda.status.em-andamento': 'In progress',
  'ajuda.status.interrompido': 'Stopped at step {n}',
  'ajuda.status.pulado': 'Skipped',
  'ajuda.status.concluido': 'Completed on {data}',
  'ajuda.status.atualizado': 'Updated',
  'ajuda.status.novo': 'New',
  'ajuda.status.indisponivel': 'Not available in this version',
  'ajuda.acao.iniciar': 'Start',
  'ajuda.acao.continuar': 'Resume from step {n}',
  'ajuda.acao.rever': 'Review',
  'ajuda.acao.recomecar': 'Restart',
  'ajuda.acao.ver': 'View',
  'ajuda.novidades.vazio': 'Nothing new for now.',
  'ajuda.novidades.historico': 'See everything new',
  'ajuda.atalhos': 'Keyboard shortcuts',
  'ajuda.redefinir': 'Reset tutorials',
  'ajuda.redefinir.pergunta': 'Reset the progress of all tutorials?',
  'ajuda.redefinir.confirmar': 'Reset',
  'ajuda.redefinir.cancelar': 'Cancel',
  'ajuda.sem-persistencia': 'Progress will not be saved in this session.',
  ...TOPIC_EN,
} satisfies Record<MessageKey, Message>

export type MessageParams = Readonly<Record<string, string | number>>

const PLACEHOLDER = /\{([A-Za-z][A-Za-z0-9]*)\}/g
const PSEUDO_LOCALE = /-x[ab]$/i

/** Acentos do pseudo-locale: um code point por letra, então o tamanho só cresce pelo preenchimento. */
const PSEUDO_LETTERS: Readonly<Record<string, string>> = Object.freeze({
  a: 'ȧ', b: 'ƀ', c: 'ƈ', d: 'ḓ', e: 'ḗ', f: 'ƒ', g: 'ɠ', h: 'ħ', i: 'ī', j: 'ĵ', k: 'ķ', l: 'ŀ', m: 'ḿ',
  n: 'ƞ', o: 'ǿ', p: 'ƥ', q: 'ɋ', r: 'ř', s: 'ş', t: 'ŧ', u: 'ŭ', v: 'ṽ', w: 'ẇ', x: 'ẋ', y: 'ẏ', z: 'ẑ',
  A: 'Ȧ', B: 'Ɓ', C: 'Ƈ', D: 'Ḓ', E: 'Ḗ', F: 'Ƒ', G: 'Ɠ', H: 'Ħ', I: 'Ī', J: 'Ĵ', K: 'Ķ', L: 'Ŀ', M: 'Ḿ',
  N: 'Ƞ', O: 'Ǿ', P: 'Ƥ', Q: 'Ɋ', R: 'Ř', S: 'Ş', T: 'Ŧ', U: 'Ŭ', V: 'Ṽ', W: 'Ẇ', X: 'Ẋ', Y: 'Ẏ', Z: 'Ẑ',
})

/**
 * Pseudo-localiza um texto: troca letras por variantes acentuadas, preserva os
 * placeholders `{nome}` intactos e acrescenta cerca de 40% de preenchimento entre
 * colchetes, para simular um idioma mais longo que o português.
 */
export function pseudoLocalize(text: string): string {
  const converted = text
    .split(/(\{[A-Za-z][A-Za-z0-9]*\})/)
    .map((part) =>
      /^\{[A-Za-z][A-Za-z0-9]*\}$/.test(part)
        ? part
        : Array.from(part, (char) => PSEUDO_LETTERS[char] ?? char).join(''),
    )
    .join('')
  const padding = '·'.repeat(Math.max(0, Math.ceil(text.length * 0.4) - 3))
  return `[${converted} ${padding}]`
}

function pseudoMessage(message: Message): Message {
  return typeof message === 'string'
    ? pseudoLocalize(message)
    : { one: pseudoLocalize(message.one), other: pseudoLocalize(message.other) }
}

let pseudoCatalog: MessageCatalog | null = null

function enXaCatalog(): MessageCatalog {
  if (!pseudoCatalog) {
    const entries = (Object.keys(PT_BR) as MessageKey[]).map((key) => [key, pseudoMessage(PT_BR[key])] as const)
    pseudoCatalog = Object.freeze(Object.fromEntries(entries)) as MessageCatalog
  }
  return pseudoCatalog
}

/** Catálogos disponíveis por locale. Injetável nos testes para simular um locale parcial. */
export type LocaleCatalogs = Readonly<Record<string, MessageCatalog | (() => MessageCatalog)>>

export const DEFAULT_LOCALE_CATALOGS: LocaleCatalogs = Object.freeze({
  'pt-BR': PT_BR,
  en: EN,
  'en-XA': enXaCatalog,
})

function catalogFor(locale: string, catalogs: LocaleCatalogs): MessageCatalog | null {
  if (!Object.hasOwn(catalogs, locale)) return null
  const entry = catalogs[locale]
  return typeof entry === 'function' ? entry() : entry
}

/**
 * Escolhe o locale do tutorial a partir do `lang` do documento. Casa exato
 * (sem diferenciar maiúsculas), depois só o idioma (`pt` → `pt-BR`), e cai em
 * pt-BR quando não há catálogo para o idioma pedido (`fr`).
 */
export function resolveOnboardingLocale(
  lang: string | null | undefined,
  catalogs: LocaleCatalogs = DEFAULT_LOCALE_CATALOGS,
): string {
  const requested = typeof lang === 'string' ? lang.trim().toLowerCase() : ''
  if (!requested) return DEFAULT_ONBOARDING_LOCALE
  const available = Object.keys(catalogs)
  const exact = available.find((locale) => locale.toLowerCase() === requested)
  if (exact) return exact
  // Pseudo-locales (região XA/XB) só valem pelo nome exato: `en-US` nunca vira `en-XA`.
  const language = requested.split('-')[0]
  const sameLanguage = available.find(
    (locale) => !PSEUDO_LOCALE.test(locale) && locale.toLowerCase().split('-')[0] === language,
  )
  return sameLanguage ?? DEFAULT_ONBOARDING_LOCALE
}

/**
 * Locale efetivo de um card: tudo ou nada. Se falta qualquer chave do card no
 * locale pedido, o card inteiro usa pt-BR, e o `lang` do card nunca mente sobre
 * o idioma do texto que ele mostra.
 */
export function resolveCardLocale(
  locale: string,
  keys: readonly MessageKey[],
  catalogs: LocaleCatalogs = DEFAULT_LOCALE_CATALOGS,
): string {
  const catalog = catalogFor(locale, catalogs)
  if (!catalog) return DEFAULT_ONBOARDING_LOCALE
  return keys.every((key) => Object.hasOwn(catalog, key)) ? locale : DEFAULT_ONBOARDING_LOCALE
}

function pluralCategory(locale: string, count: number): 'one' | 'other' {
  try {
    return new Intl.PluralRules(locale).select(count) === 'one' ? 'one' : 'other'
  } catch {
    return count === 1 ? 'one' : 'other'
  }
}

/**
 * Formata uma mensagem: escolhe a forma plural pelo parâmetro `n` com
 * `Intl.PluralRules` do locale e troca `{nome}` pelos parâmetros. Uma chave que
 * falta no locale usa o texto pt-BR; um placeholder sem parâmetro fica como está.
 */
export function formatOnboardingMessage(
  locale: string,
  key: MessageKey,
  params: MessageParams = {},
  catalogs: LocaleCatalogs = DEFAULT_LOCALE_CATALOGS,
): string {
  const catalog = catalogFor(locale, catalogs)
  const fromLocale = catalog && Object.hasOwn(catalog, key) ? catalog[key] : undefined
  const message: Message = fromLocale ?? PT_BR[key]
  const pluralLocale = fromLocale ? locale : DEFAULT_ONBOARDING_LOCALE
  const template =
    typeof message === 'string'
      ? message
      : message[pluralCategory(pluralLocale, typeof params.n === 'number' ? params.n : Number(params.n))]
  return template.replace(PLACEHOLDER, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  )
}

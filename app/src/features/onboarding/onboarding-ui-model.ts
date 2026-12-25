import { PERFIS, type AnchorId, type Perfil, type StepDef, type StepTarget } from './onboarding-catalog'
import {
  formatOnboardingMessage,
  resolveCardLocale,
  resolveOnboardingLocale,
  type MessageKey,
  type MessageParams,
} from './onboarding-messages'
import type { HelpEntry, HelpStatus } from './onboarding-state'
import type { NoticeSession, OnboardingPersistence, TourSession } from './onboarding-store'

/**
 * Textos prontos do card, do aviso e dos anúncios, a partir do snapshot da
 * store. Puro e sem React: a camada (casca) só mede e posiciona, e os
 * componentes só desenham o que recebem. Mora no chunk preguiçoso junto com as
 * mensagens.
 *
 * O locale é resolvido tudo ou nada por superfície (`resolveCardLocale`): se
 * falta uma chave no idioma pedido, a superfície inteira usa pt-BR, e o `lang`
 * nunca mente sobre o texto que acompanha.
 */

export type TourCardModel = {
  lang: string
  tourTitle: string
  stepTitle: string
  counter: string
  body: string
  /** O que abrir para ver o controle, quando o card aponta a seção ou o botão que o esconde. */
  hint: string | null
  skipLabel: string
  backLabel: string
  nextLabel: string
  /** `proximo` ou `concluir` no último passo: o mesmo botão, só muda o rótulo e o atributo. */
  nextAction: 'proximo' | 'concluir'
  isFirst: boolean
  isLast: boolean
  passoId: string
  ancora: AnchorId | null
  instancia: number
  /** A pergunta do perfil: opções no lugar de Voltar e Próximo. */
  pergunta: { opcoes: Array<{ id: Perfil; label: string; atual: boolean }>; skipLabel: string } | null
}

export type NoticeModel = {
  lang: string
  rotulo: string
  titulo: string
  verLabel: string
  agoraNaoLabel: string
}

export type Announcement = { texto: string; lang: string }

type TourView = Pick<
  TourSession,
  'titulo' | 'tipo' | 'lang' | 'stepIndex' | 'passos' | 'ancora' | 'instancia' | 'pergunta' | 'perfil'
>

/** O alvo cujo texto o card mostra: o resolvido pela camada, ou o primário antes da primeira medição. */
export function stepTargetFor(step: StepDef, ancora: AnchorId | null): StepTarget {
  return step.targets.find((target) => target.anchor === ancora) ?? step.targets[0]
}

function formatter(requested: string, keys: readonly MessageKey[]) {
  const lang = resolveCardLocale(resolveOnboardingLocale(requested), keys)
  return { lang, format: (key: MessageKey, params?: MessageParams) => formatOnboardingMessage(lang, key, params) }
}

export function describeTourCard(tour: TourView): TourCardModel | null {
  const step = tour.passos[tour.stepIndex]
  if (!step) return null
  const target = stepTargetFor(step, tour.ancora)
  const isFirst = tour.stepIndex === 0
  const isLast = tour.stepIndex === tour.passos.length - 1
  const nextKey: MessageKey = isLast ? 'card.concluir' : 'card.proximo'
  const skipKey: MessageKey = tour.tipo === 'assunto' ? 'card.sair' : 'card.pular'
  const opcaoKeys = tour.pergunta ? PERFIS.map((perfil): MessageKey => `perfil.${perfil}`) : []
  const { lang, format } = formatter(tour.lang, [
    tour.titulo,
    step.title,
    target.body,
    ...(target.hint ? [target.hint] : []),
    ...(tour.pergunta ? [...opcaoKeys, 'perfil.antes' as const, 'perfil.atual' as const, 'perfil.pular' as const] : []),
    'card.contador',
    skipKey,
    'card.voltar',
    nextKey,
  ])
  return {
    lang,
    tourTitle: format(tour.titulo),
    stepTitle: format(step.title),
    counter: tour.pergunta
      ? format('perfil.antes')
      : format('card.contador', { n: tour.stepIndex + 1, m: tour.passos.length }),
    body: format(target.body),
    hint: target.hint ? format(target.hint) : null,
    skipLabel: format(skipKey),
    backLabel: format('card.voltar'),
    nextLabel: format(nextKey),
    nextAction: isLast ? 'concluir' : 'proximo',
    isFirst,
    isLast,
    passoId: step.id,
    ancora: tour.ancora,
    instancia: tour.instancia,
    pergunta: tour.pergunta
      ? {
          opcoes: PERFIS.map((perfil) => {
            const atual = tour.perfil === perfil
            const label = format(`perfil.${perfil}`)
            return { id: perfil, label: atual ? format('perfil.atual', { opcao: label }) : label, atual }
          }),
          skipLabel: format('perfil.pular'),
        }
      : null,
  }
}

export function describeNotice(aviso: NoticeSession): NoticeModel {
  const { lang, format } = formatter(aviso.lang, [
    'aviso.rotulo',
    'aviso.titulo',
    aviso.titulo,
    'aviso.ver',
    'aviso.agora-nao',
  ])
  return {
    lang,
    rotulo: format('aviso.rotulo'),
    titulo: format('aviso.titulo', { titulo: format(aviso.titulo) }),
    verLabel: format('aviso.ver'),
    agoraNaoLabel: format('aviso.agora-nao'),
  }
}

export type TourAnnouncementKind = 'passo' | 'aberto-sem-foco' | 'retomado' | 'concluido' | 'fechado'

const ANNOUNCEMENT_KEYS: Record<TourAnnouncementKind, MessageKey> = {
  passo: 'anuncio.passo',
  'aberto-sem-foco': 'anuncio.aberto-sem-foco',
  retomado: 'anuncio.retomado',
  concluido: 'anuncio.concluido',
  fechado: 'anuncio.fechado',
}

/** Frase da região live para uma mudança do tour. */
export function describeTourAnnouncement(kind: TourAnnouncementKind, tour: TourView): Announcement {
  const step = tour.passos[tour.stepIndex]
  const abertura = kind === 'aberto-sem-foco' || kind === 'retomado'
  const key = tour.pergunta && abertura ? 'anuncio.pergunta' : ANNOUNCEMENT_KEYS[kind]
  // Na troca de passo o foco fica no botão: sem o corpo aqui, o leitor de tela não ouve o que fazer.
  const target = kind === 'passo' && step ? stepTargetFor(step, tour.ancora) : null
  const corpo = target ? [target.body, ...(target.hint ? [target.hint] : [])] : []
  const { lang, format } = formatter(tour.lang, [key, ...(step ? [step.title] : []), ...corpo])
  const params = { n: tour.stepIndex + 1, m: tour.passos.length, titulo: step ? format(step.title) : '' }
  const texto = format(key, params)
  return { texto: corpo.length ? `${texto}. ${corpo.map((item) => format(item)).join(' ')}` : texto, lang }
}

/** Frase da região live quando o aviso de novidade aparece. */
export function describeNoticeAnnouncement(aviso: NoticeSession): Announcement {
  const { lang, format } = formatter(aviso.lang, ['anuncio.novidade', aviso.titulo])
  return { texto: format('anuncio.novidade', { titulo: format(aviso.titulo) }), lang }
}

// ---------------------------------------------------------------------------
// Menu Ajuda
// ---------------------------------------------------------------------------

export type HelpActionId = 'iniciar' | 'continuar' | 'rever' | 'recomecar' | 'ver'

export type HelpActionModel = {
  id: HelpActionId
  label: string
  tourId: string
  /** Só em "Continuar do passo n": o passo exato onde a pessoa parou. */
  stepId: string | null
}

export type HelpItemModel = {
  tourId: string
  titulo: string
  status: string
  statusKind: HelpStatus
  actions: HelpActionModel[]
}

export type HelpMenuModel = {
  lang: string
  rotulo: string
  tutorial: { titulo: string; itens: HelpItemModel[] }
  assuntos: { titulo: string; itens: HelpItemModel[] }
  novidades: { titulo: string; itens: HelpItemModel[]; vazio: string | null; historico: string }
  atalhos: string
  redefinir: { label: string; pergunta: string; confirmar: string; cancelar: string }
  /** Linha discreta quando o progresso não será salvo (sem ponte, leitura falha, versão mais nova). */
  semPersistencia: string | null
}

const STATUS_KEYS: Record<HelpStatus, MessageKey> = {
  'nao-visto': 'ajuda.status.nao-visto',
  'em-andamento': 'ajuda.status.em-andamento',
  interrompido: 'ajuda.status.interrompido',
  pulado: 'ajuda.status.pulado',
  concluido: 'ajuda.status.concluido',
  atualizado: 'ajuda.status.atualizado',
  novo: 'ajuda.status.novo',
  indisponivel: 'ajuda.status.indisponivel',
}

const ACTION_KEYS: Record<HelpActionId, MessageKey> = {
  iniciar: 'ajuda.acao.iniciar',
  continuar: 'ajuda.acao.continuar',
  rever: 'ajuda.acao.rever',
  recomecar: 'ajuda.acao.recomecar',
  ver: 'ajuda.acao.ver',
}

const MENU_KEYS: readonly MessageKey[] = [
  'ajuda.menu.rotulo',
  'ajuda.secao.tutorial',
  'ajuda.secao.assuntos',
  'ajuda.secao.novidades',
  'ajuda.novidades.vazio',
  'ajuda.novidades.historico',
  'ajuda.atalhos',
  'ajuda.redefinir',
  'ajuda.redefinir.pergunta',
  'ajuda.redefinir.confirmar',
  'ajuda.redefinir.cancelar',
  'ajuda.sem-persistencia',
  ...Object.values(STATUS_KEYS),
  ...Object.values(ACTION_KEYS),
]

/** Data de conclusão no formato do locale; um locale que o Intl não conhece cai no pt-BR. */
function formatDate(iso: string | null, lang: string): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  try {
    return new Intl.DateTimeFormat(lang, { dateStyle: 'short' }).format(date)
  } catch {
    return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(date)
  }
}

/** O que a Ajuda oferece para cada estado: nunca uma ação que cria algo, só abrir o tour. */
function actionsFor(entry: HelpEntry): Array<{ id: HelpActionId; stepId: string | null }> {
  if (entry.status === 'indisponivel') return []
  if (entry.tipo === 'novidade') return [{ id: 'ver', stepId: null }]
  switch (entry.status) {
    case 'nao-visto':
    case 'novo':
      return [{ id: 'iniciar', stepId: null }]
    case 'interrompido':
      return entry.passoId
        ? [{ id: 'continuar', stepId: entry.passoId }, { id: 'recomecar', stepId: null }]
        : [{ id: 'recomecar', stepId: null }]
    case 'concluido':
    case 'atualizado':
      return [{ id: 'rever', stepId: null }]
    case 'em-andamento':
      return [{ id: 'recomecar', stepId: null }]
    case 'pulado':
      // Quem saiu no meio retoma de onde parou.
      return entry.passoId && (entry.passo ?? 1) > 1
        ? [{ id: 'continuar', stepId: entry.passoId }, { id: 'recomecar', stepId: null }]
        : [{ id: 'recomecar', stepId: null }]
  }
}

/**
 * O menu Ajuda a partir das entradas da store (visto × disponível): o tutorial do
 * canvas com o estado e a ação certa, as novidades anunciadas ou vistas e a
 * redefinição com confirmação na própria tela.
 */
export function describeHelpMenu(input: {
  ajuda: readonly HelpEntry[]
  persistencia: OnboardingPersistence
  lang: string
}): HelpMenuModel {
  const titleKeys = input.ajuda.map((entry) => entry.titulo)
  const { lang, format } = formatter(input.lang, [...MENU_KEYS, ...titleKeys])
  const item = (entry: HelpEntry): HelpItemModel => ({
    tourId: entry.tourId,
    titulo: format(entry.titulo),
    status: format(STATUS_KEYS[entry.status], {
      n: entry.passo ?? 1,
      data: formatDate(entry.concluidoEm, lang),
    }),
    statusKind: entry.status,
    actions: actionsFor(entry).map((action) => ({
      id: action.id,
      label: format(ACTION_KEYS[action.id], { n: entry.passo ?? 1 }),
      tourId: entry.tourId,
      stepId: action.stepId,
    })),
  })
  const novidades = input.ajuda.filter((entry) => entry.tipo === 'novidade').map(item)
  const semPersistencia =
    input.persistencia === 'indisponivel' || input.persistencia === 'somente-leitura' || input.persistencia === 'sem-ponte'
  return {
    lang,
    rotulo: format('ajuda.menu.rotulo'),
    tutorial: { titulo: format('ajuda.secao.tutorial'), itens: input.ajuda.filter((entry) => entry.tipo === 'tutorial').map(item) },
    assuntos: { titulo: format('ajuda.secao.assuntos'), itens: input.ajuda.filter((entry) => entry.tipo === 'assunto').map(item) },
    novidades: {
      titulo: format('ajuda.secao.novidades'),
      itens: novidades,
      vazio: novidades.length === 0 ? format('ajuda.novidades.vazio') : null,
      historico: format('ajuda.novidades.historico'),
    },
    atalhos: format('ajuda.atalhos'),
    redefinir: {
      label: format('ajuda.redefinir'),
      pergunta: format('ajuda.redefinir.pergunta'),
      confirmar: format('ajuda.redefinir.confirmar'),
      cancelar: format('ajuda.redefinir.cancelar'),
    },
    semPersistencia: semPersistencia ? format('ajuda.sem-persistencia') : null,
  }
}

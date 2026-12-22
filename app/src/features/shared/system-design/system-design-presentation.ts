import { translate, getLocale } from '../../i18n/i18n-store'
import type {
  SystemDesignConfig,
  SystemDesignGuide,
  SystemDesignGuideOrigin,
  SystemDesignLoginNeeded,
  SystemDesignProject,
} from './types'

export type SystemDesignStatusTone = 'ok' | 'warn' | 'muted'

export type SystemDesignStatusView = {
  headline: string
  detail: string | null
  tone: SystemDesignStatusTone
}

type PresentationOptions = {
  /** Injetável nos testes; o padrão usa o locale do sistema. */
  formatDate?: (iso: string) => string
}

const defaultFormatDate = (iso: string) => new Date(iso).toLocaleString(getLocale())

function shortSha(sha: string): string {
  return sha.slice(0, 7)
}

/** "Felixo System Design · main" — a fonte configurada agora. */
export function describeConfiguredSource(config: SystemDesignConfig): string {
  if (!config.repoUrl) return '—'
  return `${config.label} · ${config.branch}`
}

/**
 * Diz, em uma frase e um detalhe, qual conteúdo os agentes estão recebendo.
 *
 * A distinção que importa é entre a fonte CONFIGURADA e a fonte ENTREGUE: logo
 * depois de trocar a URL, ou quando a sincronização falha, o conteúdo em cache
 * ainda é o da fonte anterior — e a tela não pode afirmar o contrário.
 */
export function describeSystemDesignStatus(
  config: SystemDesignConfig,
  { formatDate = defaultFormatDate }: PresentationOptions = {},
): SystemDesignStatusView {
  const delivered = config.delivered
  const deliveredLabel = delivered
    ? `${delivered.label} · ${delivered.branch} @ ${shortSha(delivered.sha)}`
    : null
  const deliveredWhen =
    delivered?.syncedAt ? translate('guias.sincronizadoEm', { data: formatDate(delivered.syncedAt) }) : ''

  switch (config.syncState) {
    case 'disabled':
      return {
        headline: translate('guias.desligado'),
        detail: translate('guias.semDesign'),
        tone: 'muted',
      }
    case 'never-synced':
      return {
        headline: translate('guias.nuncaSincronizado'),
        detail: config.repoUrl
          ? translate('guias.sincronizePara', { fonte: describeConfiguredSource(config) })
          : null,
        tone: 'muted',
      }
    case 'synced':
      return {
        headline: 'Sincronizado',
        detail: deliveredLabel ? `Os agentes recebem ${deliveredLabel}${deliveredWhen}.` : null,
        tone: 'ok',
      }
    case 'offline-fallback':
      return {
        headline: translate('guias.semFonte'),
        detail: deliveredLabel
          ? translate('guias.falhouSeguem', { entregue: `${deliveredLabel}${deliveredWhen}` })
          : translate('guias.falhou'),
        tone: 'warn',
      }
    case 'pending-source-change':
      return {
        headline: translate('guias.fonteAlterada'),
        detail: deliveredLabel
          ? translate('guias.ateProxima', { entregue: `${deliveredLabel}${deliveredWhen}`, fonte: describeConfiguredSource(config) })
          : null,
        tone: 'warn',
      }
  }
}

/** De onde veio um guia, em palavras. */
export function describeGuideOrigin(origin: SystemDesignGuideOrigin): string {
  switch (origin) {
    case 'default':
      return translate('guias.origem.padrao')
    case 'custom':
      return translate('guias.origem.voce')
    case 'projeto-arquivo':
      return translate('guias.origem.arquivo')
    case 'projeto-app':
      return translate('guias.origem.projeto')
    case 'projeto-pasta':
      return translate('guias.origem.pasta')
  }
}

/** "Doktor · main" ou "Cliente X · pasta do projeto". */
export function describeGuideSource(guide: SystemDesignGuide): string {
  // Guia de pasta: a origem ("pasta do projeto") já vai no selo ao lado.
  if (guide.kind === 'local') return guide.label
  return guide.branch ? `${guide.label} · ${guide.branch}` : guide.label
}

/** Estado de UM guia: cada fonte tem cache e índice próprios. */
export function describeGuideStatus(
  guide: SystemDesignGuide,
  { formatDate = defaultFormatDate }: PresentationOptions = {},
): SystemDesignStatusView {
  if (guide.kind === 'local') {
    return { headline: translate('guias.lidoDoRepositorio'), detail: null, tone: 'ok' }
  }
  const when = guide.syncedAt ? translate('guias.em', { data: formatDate(guide.syncedAt) }) : ''
  const sha = guide.sha ? ` @ ${shortSha(guide.sha)}` : ''
  switch (guide.syncState) {
    case 'disabled':
      return { headline: translate('guias.desligado'), detail: null, tone: 'muted' }
    case 'never-synced':
    case 'pending-source-change':
      return {
        headline: translate('guias.nuncaSincronizado'),
        detail: translate('guias.recebemUrl'),
        tone: 'muted',
      }
    case 'synced':
      return { headline: translate('guias.sincronizado', { sha }), detail: when ? translate('guias.ultimaSincronizacao', { quando: when }) : null, tone: 'ok' }
    case 'offline-fallback':
      return {
        headline: translate('guias.semFonte'),
        detail: guide.sha ? translate('guias.indiceDe', { sha: shortSha(guide.sha), quando: when }) : null,
        tone: 'warn',
      }
  }
}

/** Qual camada vale num projeto, e o aviso quando ela substitui a sua. */
export function describeProjectLayer(project: SystemDesignProject): SystemDesignStatusView {
  if (!project.authorized) {
    return {
      headline: translate('guias.foraDosProjetos'),
      detail: translate('guias.foraDosProjetos.detalhe'),
      tone: 'muted',
    }
  }
  if (project.layer === 'projeto') {
    const replaced = project.replaced.map((guide) => guide.label).join(', ')
    return {
      headline: translate('guias.doProjetoTitulo'),
      detail: replaced ? translate('guias.valemNoLugar', { lista: replaced }) : null,
      tone: 'warn',
    }
  }
  const fileWaiting = project.file?.status === 'pendente' || project.file?.status === 'alterado'
  return {
    headline: project.layer === 'usuario' ? translate('guias.seus') : translate('guias.padraoDoApp'),
    detail: fileWaiting
      ? translate('guias.arquivoNaoConfirmado')
      : translate('guias.semProprios'),
    tone: 'muted',
  }
}

/** Situação do `.felixo/system-design.json`, ou null quando não há arquivo. */
export function describeProjectFile(file: SystemDesignProject['file']): SystemDesignStatusView | null {
  if (!file) return null
  const count = file.guides.length
  const guides = `${count} guia${count === 1 ? '' : 's'}`
  switch (file.status) {
    case 'ausente':
      return null
    case 'pendente':
      return {
        headline: translate('guias.arquivoPede', { guias: guides }),
        detail: translate('guias.confiraUrls'),
        tone: 'warn',
      }
    case 'alterado':
      return {
        headline: translate('guias.arquivoMudou'),
        detail: translate('guias.agoraPede', { guias: guides }),
        tone: 'warn',
      }
    case 'confirmado':
      return { headline: translate('guias.arquivoConfirmado', { guias: guides }), detail: null, tone: 'ok' }
    case 'ignorado':
      return { headline: translate('guias.arquivoIgnorado'), detail: null, tone: 'muted' }
    case 'invalido':
      return {
        headline: translate('guias.arquivoInvalido'),
        detail: file.problems.join(' '),
        tone: 'warn',
      }
  }
}

export type SystemDesignLoginNoticeView = {
  title: string
  description: string
  primaryLabel: string
  secondaryLabel: string
  dismissLabel: string
}

/**
 * Texto do aviso de quando a sincronização automática não atualizou um guia
 * porque ele pede login. Diz qual guia, por quê, que os agentes continuam com
 * o que já tinham e o que o botão faz (o clique é o que pode abrir o login).
 */
export function describeLoginNotice(notice: SystemDesignLoginNeeded): SystemDesignLoginNoticeView {
  const project = notice.projectRoot ? translate('guias.doProjetoNome', { nome: lastPathSegment(notice.projectRoot) }) : ''
  return {
    title: translate('guias.pedeLogin'),
    description:
      translate('guias.pedeLogin.detalhe', { guia: notice.label, projeto: project }),
    primaryLabel: translate('guias.loginSincronizar'),
    secondaryLabel: translate('guias.agoraNao'),
    dismissLabel: translate('guias.dispensarLogin'),
  }
}

function lastPathSegment(value: string): string {
  const parts = value.split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] ?? value
}

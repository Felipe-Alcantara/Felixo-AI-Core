/**
 * Traduz o status da instalação automática das CLIs no que a interface mostra.
 *
 * A instalação roda sozinha em segundo plano na primeira abertura do app
 * instalado, então a régua aqui é a do trabalho não interrompido: enquanto
 * corre bem, ela vale um marcador discreto e um aviso que se dispensa. Só a
 * falha vira algo com ação — sem as CLIs o app não tem o que orquestrar, e
 * seria pior deixar a pessoa descobrir isso sozinha ao tentar usar um agente.
 */

import { translate } from '../i18n/i18n-store'
import { translateMainParts, type MainPart } from '../shared/ipc/main-message'
import { READING_TESTED_VERSIONS } from '../canvas/terminal/reading/reading-tested-versions'

export type CliSetupState =
  | 'disabled'
  | 'idle'
  | 'checking'
  | 'installing'
  | 'done'
  | 'error'

export type CliSetupItemState =
  | 'present'
  | 'pending'
  | 'installing'
  | 'installed'
  | 'failed'
  | 'skipped'
  | 'deferred'

export type CliSetupItem = {
  id: string
  name: string
  state: CliSetupItemState
  message?: string
  /** A atualização falhou, mas a versão anterior voltou e a CLI continua abrindo. */
  restored?: boolean
}

/** Uma CLI que mudou de versão na rodada: na cópia do app ou na instalação do sistema. */
export type CliSetupUpdate = {
  id: string
  name: string
  scope: 'app' | 'sistema'
  /** Quando a instalação do sistema não é do npm: `Homebrew`, `pnpm`, `Volta`, `instalador nativo`. */
  origin?: string
  /** O que a pessoa precisa saber, ex.: o canal da instalação não tinha a versão pedida. */
  note?: string
  /** `null` quando a CLI não existia antes. */
  from: string | null
  to: string
}

export type CliSetupStatus = {
  state: CliSetupState
  message: string
  /** A mesma mensagem em pedaços com código, para a tela traduzir. */
  messageParts?: MainPart[]
  updatedAt: string
  clis?: CliSetupItem[]
  updates?: CliSetupUpdate[]
}

export type CliSetupPresentation = {
  /** Marcador discreto na barra de ferramentas. */
  showIndicator: boolean
  /** Aviso flutuante, no canto da tela. */
  showToast: boolean
  indicatorLabel: string
  toastTitle: string
  toastDescription: string
  /** Se vale oferecer uma nova tentativa. */
  canRetry: boolean
  /** 0–100 quando há fila em andamento; null quando não há barra a mostrar. */
  progress: number | null
  tone: 'neutral' | 'info' | 'success' | 'error'
}

const HIDDEN: CliSetupPresentation = {
  showIndicator: false,
  showToast: false,
  indicatorLabel: '',
  toastTitle: '',
  toastDescription: '',
  canRetry: false,
  progress: null,
  tone: 'neutral',
}

/**
 * `null` cobre o app rodando sem a ponte do Electron (navegador, testes):
 * ali não há instalação acontecendo, e nada aparece.
 */
export function presentCliSetupStatus(
  status: CliSetupStatus | null,
): CliSetupPresentation {
  if (!status) {
    return HIDDEN
  }

  switch (status.state) {
    // 'disabled' é o app rodando do código-fonte; 'idle' é "não havia nada a
    // instalar". Nenhum dos dois é notícia.
    case 'disabled':
    case 'idle':
      return HIDDEN

    case 'checking':
      return {
        ...HIDDEN,
        showIndicator: true,
        indicatorLabel: translate('setup.install.verificando'),
        tone: 'neutral',
      }

    case 'installing': {
      const queue = countQueue(status.clis)

      return {
        showIndicator: true,
        showToast: true,
        indicatorLabel: installingLabel(status.clis, queue),
        toastTitle: translate('setup.install.tituloPreparando'),
        toastDescription: translate('setup.install.descricaoPreparando'),
        canRetry: false,
        progress: queue.total === 0 ? null : Math.round((queue.finished / queue.total) * 100),
        tone: 'info',
      }
    }

    // Atualização é notícia boa e curta: o aviso diz o que mudou de versão e
    // some sozinho, como qualquer resultado positivo.
    case 'done':
      return status.updates?.length
        ? {
            showIndicator: true,
            showToast: true,
            indicatorLabel: translate('setup.install.atualizadas'),
            toastTitle: translate('setup.install.atualizadasTitulo'),
            toastDescription: describeCliUpdates(status.updates) + readingNotice(status.updates),
            canRetry: false,
            progress: 100,
            tone: 'success',
          }
        : {
            showIndicator: true,
            showToast: true,
            indicatorLabel: translate('setup.install.prontas'),
            toastTitle: translate('setup.install.prontasTitulo'),
            toastDescription: translateMainParts(status.message, status.messageParts),
            canRetry: false,
            progress: 100,
            tone: 'success',
          }

    // Sem CLI o app não tem o que orquestrar: aqui o aviso flutuante se
    // justifica, e com ele a nova tentativa — a automática não repete o mesmo
    // alvo a cada abertura, de propósito, a não ser que a cópia do app não abra.
    case 'error': {
      const failed = (status.clis ?? []).filter((cli) => cli.state === 'failed')
      // Nenhuma CLI ficou faltando: dizer "não foi possível instalar" assustaria à toa.
      const stillWorking = failed.length > 0 && failed.every((cli) => cli.restored)

      return {
        ...HIDDEN,
        showIndicator: true,
        showToast: true,
        indicatorLabel: translate(stillWorking ? 'setup.install.naoAtualizada' : 'setup.install.falha'),
        toastTitle: translate(stillWorking ? 'setup.install.tituloNaoAtualizada' : 'setup.install.tituloFalha'),
        toastDescription: translateMainParts(status.message, status.messageParts),
        canRetry: true,
        tone: 'error',
      }
    }

    default:
      return HIDDEN
  }
}

/**
 * Uma linha por CLI, na ordem da rodada: `Codex CLI 0.150.1 → 0.163.0-alpha.11`.
 * A instalação do sistema leva "do sistema", para a pessoa saber qual das duas
 * cópias mudou.
 */
export function describeCliUpdates(updates: CliSetupUpdate[]): string {
  return updates
    .map((update) => {
      const name = update.scope === 'sistema' ? `${translate('setup.install.doSistema', { nome: update.name })}${update.origin ? ` (${update.origin})` : ''}` : update.name
      const line = update.from ? `${name} ${update.from} → ${update.to}` : translate('setup.install.instalada', { nome: name, versao: update.to })
      return update.note ? `${line} (${update.note})` : line
    })
    .join(' · ')
}

/**
 * Uma CLI nova pode desenhar a resposta de outro jeito, e nenhum teste avisa: as
 * regras da Leitura vêm de gravações de uma versão. Só quem tem Leitura entra, e
 * só quando muda a versão principal: correções saem quase todo dia.
 */
const mainVersion = (version: string) => version.split('.').slice(0, 2).join('.')

function readingNotice(updates: CliSetupUpdate[]): string {
  const names = [...new Set(updates
    .filter((update) => update.id in READING_TESTED_VERSIONS && mainVersion(update.to) !== mainVersion(READING_TESTED_VERSIONS[update.id]))
    .map((update) => update.name))]
  if (names.length === 0) return ''
  return translate('setup.install.leitura', { nomes: names.join(translate('setup.install.e')) })
}

/**
 * Identidade do aviso, para saber o que a pessoa dispensou.
 *
 * O andamento é um assunto só — se a chave mudasse a cada CLI instalada, o
 * botão de dispensar não serviria para nada. Já o fim (sucesso ou falha) é
 * assunto novo: dispensar o andamento não pode esconder o resultado.
 */
export function cliSetupNoticeKey(status: CliSetupStatus | null): string | null {
  if (!status) {
    return null
  }

  return status.state === 'installing' || status.state === 'checking'
    ? 'em-andamento'
    : `resultado:${status.state}:${status.updatedAt}`
}

function countQueue(clis: CliSetupItem[] | undefined): {
  total: number
  finished: number
} {
  const queue = (clis ?? []).filter((cli) =>
    ['pending', 'installing', 'installed', 'failed'].includes(cli.state),
  )

  return {
    total: queue.length,
    finished: queue.filter((cli) => cli.state === 'installed' || cli.state === 'failed')
      .length,
  }
}

function installingLabel(
  clis: CliSetupItem[] | undefined,
  queue: { total: number; finished: number },
): string {
  const current = (clis ?? []).find((cli) => cli.state === 'installing')

  if (!current) {
    return translate('setup.install.instalandoTodas')
  }

  return queue.total > 1
    ? translate('setup.install.instalandoFila', { nome: current.name, atual: queue.finished + 1, total: queue.total })
    : translate('setup.install.instalando', { nome: current.name })
}

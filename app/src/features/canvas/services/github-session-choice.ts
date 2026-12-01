import type { GithubSession } from '../../shared/types/github-sessions'

/** Segue a sessão global do app (também o valor de quem não escolheu nada). */
export const GITHUB_DEFAULT_CHOICE = 'default'
/** Não injeta nada: o terminal usa o login do GitHub da própria máquina. */
export const GITHUB_SYSTEM_CHOICE = 'system'

export type GithubSessionsSnapshot = {
  sessions: readonly GithubSession[]
  globalSessionId: string | null
}

export type GithubChoiceInfo = {
  /** Texto para a pessoa: o login da sessão ou "Login do sistema". */
  label: string
  /** Login da sessão em uso; ausente no Login do sistema. */
  login?: string
  /** Motivo de a escolha não poder abrir; nunca cai em outra conta em silêncio. */
  issue: string | null
}

/** O que vale para uma escolha ausente ou vazia. */
export function normalizeGithubChoice(choice?: string): string {
  return choice?.trim() || GITHUB_DEFAULT_CHOICE
}

/** Resolve a escolha contra as sessões conhecidas: quem ela é e, se não der, por quê. */
export function describeGithubChoice(choice: string | undefined, snapshot: GithubSessionsSnapshot): GithubChoiceInfo {
  const normalized = normalizeGithubChoice(choice)
  if (normalized === GITHUB_SYSTEM_CHOICE) return { label: 'Login do sistema', issue: null }

  const isDefault = normalized === GITHUB_DEFAULT_CHOICE
  const sessionId = isDefault ? snapshot.globalSessionId : normalized
  if (isDefault && !sessionId) return { label: 'Login do sistema', issue: null }

  const session = snapshot.sessions.find((item) => item.id === sessionId)
  const quem = isDefault ? 'A conta padrão do GitHub' : 'A conta do GitHub escolhida'
  if (!session) {
    return { label: 'conta removida', issue: `${quem} não existe mais. Escolha outra conta do GitHub.` }
  }
  const login = session.login ?? session.id
  if (!session.loggedIn) {
    return {
      label: `${login} (desconectada)`,
      issue: `${quem} (${login}) saiu. Entre de novo em Configurações → GitHub ou escolha outra conta.`,
    }
  }
  return { label: login, login, issue: null }
}

export type GithubChoiceOption = { value: string; label: string; description?: string; disabled?: boolean }

/**
 * Opções do seletor: o padrão (que mostra o que a global é agora), cada sessão
 * (as que saíram ficam desabilitadas, com o motivo) e o Login do sistema.
 * Uma escolha que já não existe aparece desabilitada para o campo não mentir.
 */
export function buildGithubChoiceOptions(snapshot: GithubSessionsSnapshot, current?: string): GithubChoiceOption[] {
  const globalInfo = describeGithubChoice(GITHUB_DEFAULT_CHOICE, snapshot)
  const options: GithubChoiceOption[] = [
    {
      value: GITHUB_DEFAULT_CHOICE,
      label: `Padrão (conta: ${globalInfo.label})`,
      description: 'Usa a conta padrão das Configurações',
    },
    ...snapshot.sessions.map((session) => ({
      value: session.id,
      label: session.login ?? session.id,
      description: session.loggedIn ? (session.name ?? 'Conta do GitHub') : 'Saiu: entre de novo em Configurações',
      disabled: !session.loggedIn,
    })),
    { value: GITHUB_SYSTEM_CHOICE, label: 'Login do sistema', description: 'Usa o login que já existe no computador' },
  ]
  const wanted = current?.trim()
  if (wanted && !options.some((option) => option.value === wanted)) {
    options.push({ value: wanted, label: 'Conta removida', description: 'Não existe mais', disabled: true })
  }
  return options
}

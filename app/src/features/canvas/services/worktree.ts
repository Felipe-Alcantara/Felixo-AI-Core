// Agente isolado numa worktree do git: o que o canvas decide sem falar com o
// disco (qual pasta vale, quem herda) e o passo que cria a worktree antes do
// bloco nascer. O git mora em `electron/services/git-worktree-service.cjs`.
import { reportActionFailure } from './canvas-persistence-status'
import type { NewTerminalOptions } from './new-terminal-options'
import type { TerminalWorktree } from '../types'
import { translate } from '../../i18n/i18n-store'

/**
 * A worktree vale enquanto o bloco está na pasta dela: escolher uma conversa de
 * outra pasta muda o `cwd`, e o bloco deixa de estar isolado.
 */
export function activeWorktree(data: unknown): TerminalWorktree | undefined {
  const { cwd, worktree } = (data ?? {}) as { cwd?: unknown; worktree?: TerminalWorktree }
  return worktree && typeof worktree.path === 'string' && cwd === worktree.path ? worktree : undefined
}

/** Pasta de onde saem os guias do projeto: a worktree é uma cópia, e a escolha feita no app vale para o repositório. */
export function guidesFolder(data: unknown): string | undefined {
  return activeWorktree(data)?.repoRoot ?? (data as { cwd?: string } | undefined)?.cwd
}

/**
 * Quem continua o trabalho de um agente isolado fica na worktree dele quando não
 * escolheu pasta, ou escolheu o próprio repositório: senão o sucessor cairia no
 * checkout principal, sem ver o que o anterior fez.
 */
export function inheritWorktree<T extends NewTerminalOptions>(
  options: T,
  source: { cwd?: string; worktree?: TerminalWorktree },
): T {
  const worktree = activeWorktree(source)
  const cwd = options.cwd === undefined || (worktree && options.cwd === worktree.repoRoot) ? source.cwd : options.cwd
  return { ...options, cwd, ...(worktree && cwd === worktree.path ? { worktree } : {}) }
}

/**
 * Cria a worktree pedida e devolve as opções já apontando para ela. `null` quando
 * não deu: o bloco não nasce no checkout principal no lugar do isolado.
 */
export async function isolateLaunch(options: NewTerminalOptions | null): Promise<NewTerminalOptions | null> {
  if (!options?.isolate) return options
  const { isolate, ...rest } = options
  const result = await window.felixo?.git
    ?.worktreeCreate({ projectPath: rest.cwd ?? '', name: isolate.name, base: isolate.base })
    .catch(() => undefined)
  if (!result?.ok || !result.path || !result.repoRoot || !result.branch || !result.baseBranch) {
    reportActionFailure('worktree', result?.message ?? translate('agentes.worktree.falhaCriar'), 15_000)
    return null
  }
  if (result.warnings?.length) reportActionFailure('worktree', result.warnings.join(' '), 15_000)
  const { repoRoot, path, branch, baseBranch } = result
  return { ...rest, cwd: path, worktree: { repoRoot, path, branch, baseBranch } }
}

/** Fila: uma por vez, para duas worktrees do mesmo nome não disputarem o apelido. */
export async function isolateLaunches(list: NewTerminalOptions[]): Promise<NewTerminalOptions[]> {
  const ready: NewTerminalOptions[] = []
  for (const options of list) {
    const isolated = await isolateLaunch(options)
    if (isolated) ready.push(isolated)
  }
  return ready
}

/** "2 por commitar · 1 commit à frente", ou "sem mudança". */
export function describeWorktreeStatus(status: { changes?: number; ahead?: number | null }): string {
  const parts = [
    status.changes ? `${status.changes} por commitar` : '',
    status.ahead ? translate(status.ahead === 1 ? 'agentes.worktree.aFrenteUm' : 'agentes.worktree.aFrente', { total: status.ahead }) : '',
  ].filter(Boolean)
  return parts.join(' · ') || 'sem mudança'
}

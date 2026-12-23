import { translate } from '../../../i18n/i18n-store'
/**
 * Leitura do `git status --short` para a interface de controle de versão.
 *
 * O painel antes exibia as linhas cruas do porcelain como texto monoespaçado.
 * Isso serve para ler, não para operar: sem decorar o formato, não dá para
 * saber se um arquivo está no stage, fora dele, ou nos dois ao mesmo tempo —
 * que é o caso de quem editou depois de adicionar, e o mais fácil de mandar
 * pro commit pela metade sem perceber.
 *
 * O backend expõe o mesmo parsing em `git-service.cjs`, para quem consome o
 * IPC direto. Aqui a versão do renderer trabalha em cima de `statusLines`, que
 * é o que o resumo já devolve, e evita mais uma ida ao processo principal só
 * para reformatar texto que já está na mão.
 */

export type GitStatusEntry = {
  /** Caminho relativo à raiz do repositório, sempre com barra normal. */
  path: string
  /** Nome anterior, quando o git detectou renomeação. */
  originalPath: string | null
  /** Coluna do índice no porcelain (o lado do stage). */
  index: string
  /** Coluna da árvore de trabalho no porcelain. */
  worktree: string
  untracked: boolean
  staged: boolean
  unstaged: boolean
}

export type StatusBadge = {
  letter: string
  label: string
  tone: 'modificado' | 'adicionado' | 'removido' | 'renomeado' | 'novo' | 'conflito'
}

export function parseStatusEntries(statusLines: readonly string[]): GitStatusEntry[] {
  const entries: GitStatusEntry[] = []

  for (const line of statusLines) {
    if (typeof line !== 'string' || line.startsWith('## ') || line.length < 4) {
      continue
    }

    const index = line[0]
    const worktree = line[1]
    const rest = line.slice(3)
    if (!rest) continue

    const arrow = rest.indexOf(' -> ')
    const rawPath = arrow === -1 ? rest : rest.slice(arrow + 4)
    const rawOrigin = arrow === -1 ? null : rest.slice(0, arrow)

    entries.push({
      path: unquotePath(rawPath),
      originalPath: rawOrigin === null ? null : unquotePath(rawOrigin),
      index,
      worktree,
      // Untracked ocupa as duas colunas com "?" e não é modificação: não há
      // versão anterior com que comparar, então também não é "unstaged".
      untracked: index === '?' && worktree === '?',
      staged: index !== ' ' && index !== '?',
      unstaged: worktree !== ' ' && worktree !== '?',
    })
  }

  return entries
}

/**
 * Desfaz o escape octal que o git aplica a caminho fora do ASCII imprimível
 * quando `core.quotePath` está ligado, que é o padrão. Sem isto um arquivo
 * acentuado apareceria como "src/configura\303\247\303\243o.ts".
 */
function unquotePath(value: string): string {
  const text = String(value ?? '').trim()
  if (text.length < 2 || !text.startsWith('"') || !text.endsWith('"')) {
    return text
  }

  const body = text.slice(1, -1)
  const bytes: number[] = []
  const BACKSLASH = String.fromCharCode(92)

  for (let i = 0; i < body.length; i += 1) {
    if (body[i] === BACKSLASH && i + 3 < body.length) {
      const octal = body.slice(i + 1, i + 4)
      if (/^[0-7]{3}$/.test(octal)) {
        bytes.push(Number.parseInt(octal, 8))
        i += 3
        continue
      }
    }
    bytes.push(body.charCodeAt(i))
  }

  try {
    return new TextDecoder('utf-8').decode(new Uint8Array(bytes))
  } catch {
    return body
  }
}

const CONFLICT_CODES = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU'])

/** Arquivo que o merge não resolveu: não dá para marcá-lo para commit. */
export function isConflict(entry: GitStatusEntry): boolean {
  return CONFLICT_CODES.has(entry.index + entry.worktree)
}

/**
 * Letra e cor do arquivo comparado com o último commit, que é o que o commit do painel leva: o stage e a árvore
 * de trabalho juntos (um arquivo adicionado e editado de novo continua "A").
 */
export function statusDescriptor(entry: GitStatusEntry): StatusBadge {
  if (entry.untracked) {
    return { letter: 'U', label: translate('git.statusNovo'), tone: 'novo' }
  }
  if (isConflict(entry)) return badgeForCode('U')
  if (entry.worktree === 'D') return badgeForCode('D')
  return badgeForCode(entry.index === ' ' ? entry.worktree : entry.index)
}

/** A letra do git (status ou `--name-status` de um commit) em letra, rótulo e cor. */
export function badgeForCode(code: string): StatusBadge {
  switch (code) {
    case 'A':
      return { letter: 'A', label: translate('git.statusAdicionado'), tone: 'adicionado' }
    case 'D':
      return { letter: 'D', label: translate('git.statusRemovido'), tone: 'removido' }
    case 'R':
      return { letter: 'R', label: translate('git.statusRenomeado'), tone: 'renomeado' }
    case 'C':
      return { letter: 'C', label: translate('git.statusCopiado'), tone: 'renomeado' }
    case 'U':
      return { letter: '!', label: translate('git.statusConflito'), tone: 'conflito' }
    default:
      return { letter: 'M', label: translate('git.statusModificado'), tone: 'modificado' }
  }
}

/** Separa pasta e nome para a linha mostrar o nome em destaque e o caminho ao lado. */
export function splitPath(value: string): { dir: string; name: string } {
  const index = value.lastIndexOf('/')
  if (index === -1) return { dir: '', name: value }
  return { dir: value.slice(0, index), name: value.slice(index + 1) }
}

import { translate } from '../../i18n/i18n-store'
/**
 * Pastas liberadas para um agente (substitui o MCP Filesystem pelo recurso nativo da CLI).
 * Só montagem e validação de argumentos; o seletor de pasta e a UI ficam fora. O processo
 * principal confere cada pasta de novo ao abrir o terminal (`agent-folder-args.cjs`).
 *
 * Padrão: lista vazia, ou seja, nenhum acesso além do que a CLI já tem.
 */

export type AgentFolderMode = 'leitura' | 'escrita'
export type AgentFolder = { path: string; mode: AgentFolderMode }

export const AGENT_FOLDERS_MAX = 10

/** Primeira linha da lista de pastas no contexto inicial; o `splitInitialContext` corta nela. */
export const FOLDERS_PROMPT_MARKER = 'Pastas liberadas para você:'

/** CLIs que recebem a lista de pastas. */
export function receivesFolders(agentId: string): boolean {
  return agentId === 'claude' || agentId === 'codex' || agentId === 'gemini'
}

/** O Gemini separa `--include-directories` por vírgula: esse nome viraria duas pastas erradas. */
export function agentFolderRejection(rawPath: string, agentId: string): string | null {
  return (
    folderRejection(rawPath) ??
    (agentId === 'gemini' && rawPath.includes(',') ? translate('agentes.pastas.geminiVirgula') : null)
  )
}

/** As pastas que este agente vai mesmo receber. */
export function usableFolders(agentId: string, folders: readonly AgentFolder[] | undefined): AgentFolder[] {
  if (!receivesFolders(agentId)) return []
  return (folders ?? []).filter((f) => agentFolderRejection(f.path, agentId) === null).slice(0, AGENT_FOLDERS_MAX)
}

const SYSTEM_FOLDERS =
  /^(?:[a-z]:\/(?:windows|program files(?: \(x86\))?|programdata)\/|\/(?:etc|bin|sbin|usr|var|system|library|boot|proc|dev)\/)/i

function normalize(rawPath: string): string {
  return rawPath.trim().replace(/\\/g, '/').replace(/\/+$/, '')
}

/** Motivo de recusa em português, ou null se a pasta pode ser liberada. */
export function folderRejection(rawPath: string): string | null {
  const path = normalize(rawPath)
  if (!path) return rawPath.trim() === '/' ? translate('agentes.pastas.larga') : translate('agentes.pastas.escolha')
  if (path.startsWith('//')) return translate('agentes.pastas.rede')
  if (/^[a-z]:$/i.test(path)) return translate('agentes.pastas.larga')
  if (!/^(?:[a-z]:\/|\/)/i.test(path)) return translate('agentes.pastas.caminhoCompleto')
  if (SYSTEM_FOLDERS.test(`${path}/`)) return translate('agentes.pastas.sistema')
  if (path.split('/').includes('..')) return translate('agentes.pastas.pontoPonto')
  return null
}

/**
 * `//c/Users/x` é a grafia absoluta das regras de permissão do Claude. A regra é um padrão:
 * com colchete no nome ela não casava com a própria pasta (medido no Claude 2.1.355), então
 * cada um vira `?` (um caractere qualquer), que só pode bloquear a mais.
 */
function claudeRulePath(rawPath: string): string {
  const path = normalize(rawPath).replace(/[[\]]/g, '?')
  const drive = /^([a-z]):\/(.*)$/i.exec(path)
  return drive ? `//${drive[1].toLowerCase()}/${drive[2]}` : `/${path}`
}

/**
 * Argumentos de pasta por CLI. Forma `--flag=valor`: as flags são variádicas e a outra
 * forma engoliria um argumento posicional depois.
 * - Claude: `--add-dir` por pasta; "só ler" nega Edit nela.
 * - Codex: `--add-dir` só em "ler e alterar" (ele torna a pasta gravável; o sandbox já lê fora do projeto).
 * - Gemini: `--include-directories` nos dois modos; o app não impõe "só ler".
 */
export function buildFolderArgs(agentId: string, folders: readonly AgentFolder[] | undefined): string[] {
  const valid = usableFolders(agentId, folders)
  if (agentId === 'gemini') return valid.map((f) => `--include-directories=${f.path.trim()}`)
  if (agentId === 'codex') return valid.filter((f) => f.mode === 'escrita').map((f) => `--add-dir=${f.path.trim()}`)
  const args = valid.map((f) => `--add-dir=${f.path.trim()}`)
  for (const f of valid) {
    if (f.mode === 'leitura') args.push(`--disallowedTools=Edit(${claudeRulePath(f.path)}/**)`)
  }
  return args
}

/** A lista que o agente lê ao subir, para saber que as pastas existem e o que pode em cada uma. */
export function buildFoldersInstruction(folders: readonly AgentFolder[] | undefined): string | undefined {
  if (!folders?.length) return undefined
  return [
    FOLDERS_PROMPT_MARKER,
    'Além da pasta de trabalho, a pessoa liberou estas pastas:',
    ...folders.map(
      (f) => `- "${f.path.trim()}": ${f.mode === 'leitura' ? 'só ler (não altere nem crie nada nela)' : 'ler e alterar'}`,
    ),
  ].join('\n')
}

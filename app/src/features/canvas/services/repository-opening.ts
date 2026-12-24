import { reportActionFailure } from './canvas-persistence-status'
import { requestCanvasTool } from './open-tool-request'
import { resultadoDeIpc } from '../../shared/ipc/ipc-result'
import { translate } from '../../i18n/i18n-store'

/** O último repositório aberto e as pastas abertas pelo seletor, para o Source Control voltar de onde parou. */
const REPOS_KEY = 'felixo:git:repos'
/** Um clone acabou: quem mostra projetos relê a lista, e o Source Control aberto troca para ele. */
const CLONED_EVENT = 'felixo:repositorio-clonado'

export function readRememberedRepos(): { last: string; opened: string[] } {
  try {
    const stored = JSON.parse(window.localStorage.getItem(REPOS_KEY) ?? '') as { last?: unknown; opened?: unknown }
    return {
      last: typeof stored.last === 'string' ? stored.last : '',
      opened: Array.isArray(stored.opened) ? stored.opened.filter((item) => typeof item === 'string') : [],
    }
  } catch {
    return { last: '', opened: [] }
  }
}

export function rememberRepo(path: string) {
  const opened = [path, ...readRememberedRepos().opened.filter((item) => item !== path)].slice(0, 8)
  try {
    window.localStorage.setItem(REPOS_KEY, JSON.stringify({ last: path, opened }))
  } catch {
    // Armazenamento cheio ou bloqueado: o painel só não lembra da próxima vez.
  }
}

/** Registra o clone como projeto e o abre no Source Control. A falha ao registrar não desfaz o clone. */
export async function adoptClonedRepository(path: string, name: string): Promise<void> {
  const projects = window.felixo?.projects
  const listed = await resultadoDeIpc(() => projects?.list(), translate('projetos.falhaSalvar', { name }))
  const known = listed.ok && (listed.value.projects as { path?: string }[] | undefined)?.some((item) => item.path === path)
  if (!known) {
    const saved = await resultadoDeIpc(
      () => projects?.save({ id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, name, path }),
      translate('projetos.falhaSalvar', { name }),
    )
    if (!saved.ok) reportActionFailure('adicionar-projeto', saved.message)
  }
  // Lembrado antes de abrir o painel: quem monta agora já começa nele.
  rememberRepo(path)
  requestCanvasTool('git')
  window.dispatchEvent(new CustomEvent(CLONED_EVENT, { detail: path }))
}

/** Escuta o fim de um clone; devolve a função que para de escutar. */
export function onRepositoryCloned(listener: (path: string) => void): () => void {
  const handle = (event: Event) => listener((event as CustomEvent<string>).detail)
  window.addEventListener(CLONED_EVENT, handle)
  return () => window.removeEventListener(CLONED_EVENT, handle)
}

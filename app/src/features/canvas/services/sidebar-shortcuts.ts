/**
 * Atalhos que a pessoa define para as ações da seção Organizar da barra lateral
 * (as três organizações, Selecionar/Mover e Enquadrar) e para abrir o painel Prompts. Lógica pura: o hook
 * `useSidebarShortcuts` guarda, a seção da barra lateral mostra e o canvas escuta.
 * O formato do atalho é o do ditado (`Mod+Shift+M`), gerado por `shortcutFromEvent`.
 */
import type { ArrangeMode } from './canvas-matrix-layout'
import { readShortcut, shortcutFromEvent } from './dictation'

export type SidebarShortcutAction = 'arrange-single' | 'arrange-by-repository' | 'arrange-by-repository-row' | 'toggle-mode' | 'fit-view' | 'open-prompts'

export const SIDEBAR_SHORTCUT_ACTIONS: readonly { id: SidebarShortcutAction; label: string }[] = [
  { id: 'arrange-single', label: 'Matriz única' },
  { id: 'arrange-by-repository', label: 'Uma matriz por repositório' },
  { id: 'arrange-by-repository-row', label: 'Uma linha por pasta' },
  { id: 'toggle-mode', label: 'Selecionar / Mover' },
  { id: 'fit-view', label: 'Enquadrar' },
  { id: 'open-prompts', label: 'Abrir Prompts' },
]

/** As três ações de organizar → modo do `useMatrixArrange`. */
export const SIDEBAR_ARRANGE_MODES: Record<Exclude<SidebarShortcutAction, 'toggle-mode' | 'fit-view' | 'open-prompts'>, ArrangeMode> = {
  'arrange-single': 'single',
  'arrange-by-repository': 'by-repository',
  'arrange-by-repository-row': 'by-repository-row',
}

/** Ação → atalho; ação sem atalho não aparece. */
export type SidebarShortcuts = Partial<Record<SidebarShortcutAction, string>>

export const SIDEBAR_SHORTCUTS_KEY = 'felixo:sidebar-shortcuts'

/** O que vem do localStorage pode ser lixo: só fica ação conhecida com atalho válido. */
export function readSidebarShortcuts(raw: string | null): SidebarShortcuts {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw ?? '{}')
  } catch {
    return {}
  }
  if (!parsed || typeof parsed !== 'object') return {}
  const result: SidebarShortcuts = {}
  for (const { id } of SIDEBAR_SHORTCUT_ACTIONS) {
    const value = readShortcut((parsed as Record<string, unknown>)[id], '')
    if (value) result[id] = value
  }
  return result
}

type KeyEventLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>

/** Evento → ação definida pela pessoa, ou `null`. */
export function sidebarActionFromEvent(event: KeyEventLike, shortcuts: SidebarShortcuts, platform: string): SidebarShortcutAction | null {
  const pressed = shortcutFromEvent(event, platform)
  if (!pressed) return null
  return SIDEBAR_SHORTCUT_ACTIONS.find(({ id }) => shortcuts[id] === pressed)?.id ?? null
}

// ── Conflitos ──────────────────────────────────────────────────────────────

/** Atalhos que o sistema operacional pega antes do app (ou que fecham/escondem a janela). */
const SYSTEM_SHORTCUTS: Record<'win32' | 'darwin' | 'linux', Record<string, string>> = {
  win32: {
    'Alt+F4': 'fecha a janela',
    'Alt+Space': 'abre o menu da janela',
    'Alt+Tab': 'troca de janela',
    'Alt+Escape': 'troca de janela',
    'Mod+Escape': 'abre o menu Iniciar',
    'Mod+Shift+Escape': 'abre o Gerenciador de Tarefas',
    'Mod+Alt+Delete': 'abre a tela de segurança',
    'Mod+Alt+Tab': 'troca de janela',
    'Alt+PrintScreen': 'captura a janela',
  },
  darwin: {
    'Mod+Space': 'abre o Spotlight',
    'Mod+Tab': 'troca de app',
    'Mod+`': 'troca de janela do app',
    'Mod+Q': 'fecha o app',
    'Mod+H': 'oculta o app',
    'Mod+M': 'minimiza a janela',
    'Mod+W': 'fecha a janela',
    'Mod+Shift+3': 'captura a tela',
    'Mod+Shift+4': 'captura parte da tela',
    'Mod+Shift+5': 'abre a captura de tela',
    'Mod+Alt+Escape': 'abre Forçar Encerrar',
    'Mod+Alt+D': 'mostra ou esconde o Dock',
  },
  linux: {
    'Alt+F4': 'fecha a janela',
    'Alt+F2': 'abre o executar comando',
    'Alt+Tab': 'troca de janela',
    'Alt+Space': 'abre o menu da janela',
    'Mod+Alt+T': 'abre um terminal',
    'Mod+Alt+Delete': 'encerra a sessão',
    'Mod+Alt+ArrowLeft': 'troca de área de trabalho',
    'Mod+Alt+ArrowRight': 'troca de área de trabalho',
    'Mod+Alt+ArrowUp': 'troca de área de trabalho',
    'Mod+Alt+ArrowDown': 'troca de área de trabalho',
  },
}

/** Atalhos fixos do próprio app (os configuráveis entram por `extraApp`). */
export const APP_SHORTCUTS: Record<string, string> = {
  'Mod+K': 'Busca no canvas',
  'Mod+Shift+O': 'Abrir em janela',
  'Mod+W': 'Voltar ao canvas (janela destacada)',
  'Mod+Alt+M': 'Mover a seleção para a próxima tela',
  'Alt+N': 'Próximo agente que precisa de você',
  'Alt+Q': 'Mostrar o número dos agentes',
  'Alt+Shift+Z': 'Ampliar o painel da gaveta',
  'Alt+Shift+ArrowLeft': 'Foco entre painéis da gaveta',
  'Alt+Shift+ArrowRight': 'Foco entre painéis da gaveta',
  'Alt+Shift+ArrowUp': 'Foco entre painéis da gaveta',
  'Alt+Shift+ArrowDown': 'Foco entre painéis da gaveta',
  'Alt+ArrowUp': 'Reordenar o dock',
  'Alt+ArrowDown': 'Reordenar o dock',
  'Mod+C': 'Copiar',
  'Mod+V': 'Colar',
  'Mod+X': 'Recortar',
  'Mod+Z': 'Desfazer',
  'Mod+Y': 'Refazer',
  'Mod+A': 'Selecionar tudo',
  ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`Alt+${i + 1}`, `Abrir o agente #${i + 1}`])),
}

export type ShortcutConflict = { kind: 'sistema' | 'app'; message: string }

/**
 * Por que este atalho pode não funcionar ou roubar outro: o sistema que o pega
 * antes, um atalho do app com a mesma tecla, outra ação desta seção, e o AltGr
 * do Windows (Ctrl+Alt+tecla digita @, € etc. em vários teclados).
 */
export function shortcutConflicts(
  shortcut: string,
  platform: string,
  { action, shortcuts, extraApp = {} }: { action: SidebarShortcutAction | null; shortcuts: SidebarShortcuts; extraApp?: Record<string, string> },
): ShortcutConflict[] {
  const conflicts: ShortcutConflict[] = []
  const os = platform === 'darwin' || platform === 'win32' ? platform : 'linux'
  const systemName = os === 'win32' ? 'Windows' : os === 'darwin' ? 'macOS' : 'sistema'
  const system = SYSTEM_SHORTCUTS[os][shortcut]
  if (system) conflicts.push({ kind: 'sistema', message: `No ${systemName}, esta combinação ${system}.` })
  if (os === 'win32' && /^Mod\+Alt\+[^+]$/.test(shortcut)) {
    conflicts.push({ kind: 'sistema', message: 'No Windows, Ctrl+Alt equivale ao AltGr e pode digitar um caractere (@, €…) em alguns teclados.' })
  }
  const app = { ...APP_SHORTCUTS, ...extraApp }[shortcut]
  if (app) conflicts.push({ kind: 'app', message: `Já é o atalho de "${app}" no app.` })
  for (const other of SIDEBAR_SHORTCUT_ACTIONS) {
    if (other.id !== action && shortcuts[other.id] === shortcut) {
      conflicts.push({ kind: 'app', message: `Já é o atalho de "${other.label}" nesta seção.` })
    }
  }
  return conflicts
}

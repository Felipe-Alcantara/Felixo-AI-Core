/**
 * Atalhos que a pessoa define para as ações da seção Organizar da barra lateral
 * (as três organizações, Selecionar/Mover e Enquadrar) e para abrir o painel Prompts. Lógica pura: o hook
 * `useSidebarShortcuts` guarda, a seção da barra lateral mostra e o canvas escuta.
 * O formato do atalho é o do ditado (`Mod+Shift+M`), gerado por `shortcutFromEvent`.
 */
import { translate } from '../../i18n/i18n-store'
import type { ArrangeMode } from './canvas-matrix-layout'
import { CANVAS_SHORTCUTS, DEFAULT_AGENT_SHORTCUTS, isCapturingShortcut } from './canvas-shortcuts'
import { matchesShortcut, readShortcut } from './dictation'

export type SidebarShortcutAction = 'arrange-single' | 'arrange-by-repository' | 'arrange-by-repository-row' | 'toggle-mode' | 'fit-view' | 'open-prompts'

export const SIDEBAR_SHORTCUT_ACTIONS: readonly { id: SidebarShortcutAction; label: string }[] = [
  { id: 'arrange-single', get label() { return translate('blocos.toolbar.matrizUnica') } },
  { id: 'arrange-by-repository', get label() { return translate('blocos.toolbar.porRepositorio') } },
  { id: 'arrange-by-repository-row', get label() { return translate('blocos.toolbar.porPasta') } },
  { id: 'toggle-mode', get label() { return translate('blocos.atalhos.selecionarMover') } },
  { id: 'fit-view', get label() { return translate('blocos.toolbar.enquadrar') } },
  { id: 'open-prompts', get label() { return translate('blocos.atalhos.abrirPrompts') } },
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

type KeyEventLike = Parameters<typeof matchesShortcut>[0]

/** Evento → ação definida pela pessoa, ou `null`. */
export function sidebarActionFromEvent(event: KeyEventLike, shortcuts: SidebarShortcuts, platform: string): SidebarShortcutAction | null {
  return SIDEBAR_SHORTCUT_ACTIONS.find(({ id }) => shortcuts[id] && matchesShortcut(event, shortcuts[id], platform))?.id ?? null
}

/**
 * O alvo deixa a ação agir? Abrir painel vale também dentro do terminal (quem está conversando com o agente
 * tem o foco nele); as ações do canvas, não. Nenhuma age em campo de texto nem enquanto se grava uma tecla.
 */
export function sidebarActionAllowedOn(action: SidebarShortcutAction, target: EventTarget | null): boolean {
  const element = target as { closest?: (selector: string) => unknown } | null
  if (!element?.closest) return true
  if (isCapturingShortcut(target)) return false
  if (action === 'open-prompts' && element.closest('.xterm')) return true
  return !element.closest('input, textarea, select, [contenteditable="true"], .xterm')
}

// ── Conflitos ──────────────────────────────────────────────────────────────

/** Atalhos que o sistema operacional pega antes do app (ou que fecham/escondem a janela). */
const SYSTEM_SHORTCUTS: Record<'win32' | 'darwin' | 'linux', Record<string, Parameters<typeof translate>[0]>> = {
  win32: {
    'Alt+F4': 'blocos.atalhos.sistema.1',
    'Alt+Space': 'blocos.atalhos.sistema.2',
    'Alt+Tab': 'blocos.atalhos.sistema.3',
    'Alt+Escape': 'blocos.atalhos.sistema.3',
    'Mod+Escape': 'blocos.atalhos.sistema.4',
    'Mod+Shift+Escape': 'blocos.atalhos.sistema.5',
    'Mod+Alt+Delete': 'blocos.atalhos.sistema.6',
    'Mod+Alt+Tab': 'blocos.atalhos.sistema.3',
    'Alt+PrintScreen': 'blocos.atalhos.sistema.7',
  },
  darwin: {
    'Mod+Space': 'blocos.atalhos.sistema.8',
    'Mod+Tab': 'blocos.atalhos.sistema.9',
    'Mod+`': 'blocos.atalhos.sistema.10',
    'Mod+Q': 'blocos.atalhos.sistema.11',
    'Mod+H': 'blocos.atalhos.sistema.12',
    'Mod+M': 'blocos.atalhos.sistema.13',
    'Mod+W': 'blocos.atalhos.sistema.1',
    'Mod+Shift+3': 'blocos.atalhos.sistema.14',
    'Mod+Shift+4': 'blocos.atalhos.sistema.15',
    'Mod+Shift+5': 'blocos.atalhos.sistema.16',
    'Mod+Alt+Escape': 'blocos.atalhos.sistema.17',
    'Mod+Alt+D': 'blocos.atalhos.sistema.18',
  },
  linux: {
    'Alt+F4': 'blocos.atalhos.sistema.1',
    'Alt+F2': 'blocos.atalhos.sistema.19',
    'Alt+Tab': 'blocos.atalhos.sistema.3',
    'Alt+Space': 'blocos.atalhos.sistema.2',
    'Mod+Alt+T': 'blocos.atalhos.sistema.20',
    'Mod+Alt+Delete': 'blocos.atalhos.sistema.21',
    'Mod+Alt+ArrowLeft': 'blocos.atalhos.sistema.22',
    'Mod+Alt+ArrowRight': 'blocos.atalhos.sistema.22',
    'Mod+Alt+ArrowUp': 'blocos.atalhos.sistema.22',
    'Mod+Alt+ArrowDown': 'blocos.atalhos.sistema.22',
  },
}

/** Atalhos fixos do app por combinação (os configuráveis entram por `extraApp`). Tecla sem Mod/Alt fica de fora: a pessoa não consegue escolhê-la. */
const appShortcuts = (): Record<string, string> => Object.fromEntries(
  // Os de agente a pessoa troca: a tecla em uso vem em `extraApp`, não a de fábrica.
  CANVAS_SHORTCUTS.filter((entry) => !(entry.id in DEFAULT_AGENT_SHORTCUTS)).flatMap((entry) =>
    (entry.combos ?? entry.keys.split(' / '))
      .filter((combo) => /^(Mod|Alt)\+/.test(combo))
      .map((combo) => [combo, entry.name ?? entry.description] as const),
  ),
)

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
  const systemName = os === 'win32' ? 'Windows' : os === 'darwin' ? 'macOS' : translate('blocos.atalhos.nomeSistema')
  const system = SYSTEM_SHORTCUTS[os][shortcut]
  if (system) conflicts.push({ kind: 'sistema', message: translate('blocos.atalhos.conflitoSistema', { sistema: systemName, efeito: translate(system) }) })
  if (os === 'win32' && /^Mod\+Alt\+[^+]$/.test(shortcut)) {
    conflicts.push({ kind: 'sistema', message: translate('blocos.atalhos.altgr') })
  }
  const app = { ...appShortcuts(), ...extraApp }[shortcut]
  if (app) conflicts.push({ kind: 'app', message: translate('blocos.atalhos.conflitoApp', { nome: app }) })
  for (const other of SIDEBAR_SHORTCUT_ACTIONS) {
    if (other.id !== action && shortcuts[other.id] === shortcut) {
      conflicts.push({ kind: 'app', message: translate('blocos.atalhos.conflitoSecao', { nome: other.label }) })
    }
  }
  return conflicts
}

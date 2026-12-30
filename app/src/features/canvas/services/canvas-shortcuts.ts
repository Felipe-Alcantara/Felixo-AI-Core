import { translate } from '../../i18n/i18n-store'
import type { CanvasNotification } from '../terminal/canvas-notifications'
import { NOTIFICATION_CATEGORY_PRIORITY, notificationCategory } from '../terminal/notification-category'
import { readShortcut, shortcutFromEvent } from './dictation'

/**
 * Atalhos de teclado do canvas para pular entre agentes, e a lista dos atalhos do
 * app. Lógica pura: o hook `useTerminalShortcuts` liga isto ao DOM.
 *
 * Tabela de conflitos (conferida contra a documentação do modo interativo do
 * Claude Code e o readline): `Alt+1..9` não existe no Claude Code (o agent view
 * usa a mesma ideia); `Alt+Q` e `Alt+N` não são teclas do Claude Code, e no
 * readline `Alt+N` só é a busca de histórico para a frente, que quase ninguém
 * usa. A gaveta usa de fábrica `Alt+Shift+setas/Z`, e o diff do Claude Code usa
 * `Alt+↑/↓`: nenhuma tecla de pular entre agentes usa essas combinações.
 */

export type ShortcutPlatform = 'darwin' | 'win32' | 'linux' | string

export type ShortcutAction =
  | { type: 'jump'; number: number }
  | { type: 'next-pending' }
  | { type: 'show-numbers' }
  | { type: 'help' }

type KeyEventLike = Pick<KeyboardEvent, 'code' | 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>

export type AgentShortcutId = 'jump' | 'next-pending' | 'show-numbers' | 'drawer-focus' | 'drawer-zoom' | 'mesa-voltar'
export type AgentShortcuts = Record<AgentShortcutId, string>

/**
 * Os que a pessoa troca, no formato do ditado: pular entre agentes e os painéis da gaveta. `jump` guarda a
 * tecla do #1 e `drawer-focus` a da seta esquerda: os outros números e setas usam a mesma combinação.
 */
export const DEFAULT_AGENT_SHORTCUTS: AgentShortcuts = {
  jump: 'Alt+1',
  'next-pending': 'Alt+N',
  'show-numbers': 'Alt+Q',
  'drawer-focus': 'Alt+Shift+ArrowLeft',
  'drawer-zoom': 'Alt+Shift+Z',
  // Global (vale dentro de outro programa): sem tecla Windows, que é do sistema.
  'mesa-voltar': 'Mod+Alt+Shift+M',
}

/** O que vem do localStorage pode ser lixo: cada tecla que não presta volta ao padrão. */
export function readAgentShortcuts(raw: string | null): AgentShortcuts {
  let parsed: Partial<Record<AgentShortcutId, unknown>> | null = null
  try {
    parsed = JSON.parse(raw ?? 'null')
  } catch {
    // Texto ilegível: ficam os padrões.
  }
  const read = (id: AgentShortcutId) => readShortcut(parsed?.[id], DEFAULT_AGENT_SHORTCUTS[id])
  const jump = read('jump')
  const focus = read('drawer-focus')
  return {
    jump: /\+1$/.test(jump) ? jump : DEFAULT_AGENT_SHORTCUTS.jump,
    'next-pending': read('next-pending'),
    'show-numbers': read('show-numbers'),
    'drawer-focus': /\+ArrowLeft$/.test(focus) ? focus : DEFAULT_AGENT_SHORTCUTS['drawer-focus'],
    'drawer-zoom': read('drawer-zoom'),
    'mesa-voltar': read('mesa-voltar'),
  }
}

/** As nove combinações de "Abrir o agente #N". */
export function jumpCombos(jump: string): string[] {
  return Array.from({ length: 9 }, (_, i) => `${jump.slice(0, -1)}${i + 1}`)
}

/** As quatro combinações de "Foco entre painéis": esquerda, direita, cima e baixo. */
export function focusCombos(focus: string): string[] {
  return ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].map((arrow) => focus.replace(/ArrowLeft$/, arrow))
}

/** A tecla de um atalho trocável como a lista e a folha mostram (ainda com `Mod`). */
export function agentShortcutKeys(id: AgentShortcutId, shortcuts: AgentShortcuts): string {
  if (id === 'jump') return `${shortcuts.jump}…9`
  return id === 'drawer-focus' ? shortcuts[id].replace(/ArrowLeft$/, translate('blocos.atalhos.setas')) : shortcuts[id]
}

/**
 * Como o `shortcutFromEvent` do ditado, mas com letra e dígito lidos da tecla física (`code`): no
 * macOS `Option+dígito` produz caracteres (`¡`, `™`) e `key` não serve. O outro modificador do SO
 * (Ctrl no macOS, tecla Windows no resto) e o teclado numérico ficam de fora: `Alt+numpad` digita
 * caracteres no Windows.
 */
export function physicalShortcutFromEvent(event: KeyEventLike, platform: ShortcutPlatform): string | null {
  if ((platform === 'darwin' ? event.ctrlKey : event.metaKey) || event.code.startsWith('Numpad')) return null
  const { ctrlKey, metaKey, altKey, shiftKey } = event
  const key = /^(?:Key|Digit)(.)$/.exec(event.code)?.[1] ?? event.key
  return shortcutFromEvent({ key, ctrlKey, metaKey, altKey, shiftKey }, platform)
}

/**
 * Evento → ação. A combinação tem de ser exata: AltGr no Windows chega como Ctrl+Alt e digita
 * caracteres, então não casa com os padrões só de `Alt`.
 */
export function shortcutActionFromEvent(
  event: KeyEventLike,
  shortcuts: AgentShortcuts = DEFAULT_AGENT_SHORTCUTS,
  platform: ShortcutPlatform = 'linux',
): ShortcutAction | null {
  const pressed = physicalShortcutFromEvent(event, platform)
  if (pressed) {
    const index = jumpCombos(shortcuts.jump).indexOf(pressed)
    if (index >= 0) return { type: 'jump', number: index + 1 }
    if (pressed === shortcuts['next-pending']) return { type: 'next-pending' }
    if (pressed === shortcuts['show-numbers']) return { type: 'show-numbers' }
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return null
  return event.key === '?' ? { type: 'help' } : null
}

/**
 * A tecla veio do botão que está gravando um atalho novo? Os atalhos globais escutam a janela desde antes
 * do editor e têm de ceder a vez: senão Ctrl+K abre a busca por cima do painel em vez de ser gravado.
 */
export function isCapturingShortcut(target: EventTarget | null): boolean {
  return Boolean((target as { closest?: (selector: string) => unknown } | null)?.closest?.('[data-capturing-shortcut]'))
}

/**
 * O alvo do evento deixa o atalho agir? `?` (tecla simples) só vale fora de
 * campos e do terminal; os de agente valem também dentro do terminal
 * (o xterm tem um textarea escondido), mas não em campos de texto de verdade.
 * Nenhum age enquanto as Configurações gravam uma tecla nova.
 */
export function shortcutAllowedOn(action: ShortcutAction, target: EventTarget | null): boolean {
  const element = target as { closest?: (selector: string) => unknown } | null
  if (!element?.closest) return true
  if (isCapturingShortcut(target)) return false
  if (action.type === 'help') {
    return !element.closest('input, textarea, select, [contenteditable="true"], .xterm, [data-terminals-dock]')
  }
  if (element.closest('.xterm')) return true
  return !element.closest('input, textarea, select, [contenteditable="true"]')
}

/**
 * A notificação não lida mais urgente: falhou, depois precisa de resposta,
 * depois terminou; dentro da mesma categoria, a mais antiga. Só conta quem
 * ainda tem terminal (`validIds`).
 */
export function nextPendingNode(
  history: readonly CanvasNotification[],
  validIds: ReadonlySet<string>,
): string | null {
  let best: { nodeId: string; rank: number; createdAt: number } | null = null
  for (const notification of history) {
    if (notification.readAt !== null || !validIds.has(notification.nodeId)) continue
    const rank = NOTIFICATION_CATEGORY_PRIORITY.indexOf(notificationCategory(notification.snapshot))
    if (!best || rank < best.rank || (rank === best.rank && notification.createdAt < best.createdAt)) {
      best = { nodeId: notification.nodeId, rank, createdAt: notification.createdAt }
    }
  }
  return best?.nodeId ?? null
}

/**
 * Dígitos digitados com os números à vista → agente. Com 12 agentes, "1" ainda
 * pode virar "10", "11" ou "12": só abre na hora quando nenhum número maior
 * começa com o que foi digitado; senão espera o próximo dígito (o hook dá um
 * prazo curto antes de abrir o que já está digitado).
 */
export function resolveNumberBuffer(
  buffer: string,
  total: number,
): { number: number | null; final: boolean } {
  const number = Number(buffer)
  if (!buffer || !Number.isInteger(number) || number < 1 || number > total) {
    return { number: null, final: number > total || buffer.length >= String(total).length }
  }
  return { number, final: number * 10 > total }
}

/** Dica do selo #N: como chegar a este agente pelo teclado (a tecla direta só vai até 9). */
export function agentNumberHint(number: number, platform: ShortcutPlatform, shortcuts: AgentShortcuts = DEFAULT_AGENT_SHORTCUTS): string {
  return number <= 9
    ? translate('blocos.atalhos.abreAgente', { teclas: formatShortcutKeys(jumpCombos(shortcuts.jump)[number - 1], platform) })
    : translate('blocos.atalhos.abreAgenteDepois', { teclas: formatShortcutKeys(shortcuts['show-numbers'], platform), n: number })
}

// ── Atalhos do app ─────────────────────────────────────────────────────────

export type ShortcutEntry = {
  id: string
  /** Texto com `Mod`, `Alt` e `Shift`; ` / ` separa alternativas; `formatShortcutKeys` traduz para o SO. */
  keys: string
  /** Só quando o macOS usa outra tecla. */
  macKeys?: string
  description: string
  context: string
  /** Nome curto (lista das Configurações e aviso de conflito); sem ele vale a descrição. */
  name?: string
  /** Combinações reais, quando `keys` é só um resumo (`setas`, `1…9`). */
  combos?: readonly string[]
}

/**
 * Lista única dos atalhos do app: a folha do `?`, os "Atalhos fixos" das
 * Configurações e a checagem de conflito leem daqui. Atalho novo entra só aqui
 * (a tecla em si é tratada por quem a escuta). Os ids de `DEFAULT_AGENT_SHORTCUTS`
 * a pessoa troca: aqui fica só a tecla de fábrica.
 */
export const CANVAS_SHORTCUTS: readonly ShortcutEntry[] = [
  { id: 'jump', keys: 'Alt+1…9', get name() { return translate('blocos.atalhos.jump.nome') }, get description() { return translate('blocos.atalhos.jump.descricao') }, get context() { return translate('blocos.atalhos.onde.1') } },
  { id: 'next-pending', keys: 'Alt+N', get name() { return translate('blocos.atalhos.next-pending.nome') }, get description() { return translate('blocos.atalhos.next-pending.descricao') }, get context() { return translate('blocos.atalhos.onde.2') } },
  { id: 'show-numbers', keys: 'Alt+Q', get name() { return translate('blocos.atalhos.show-numbers.nome') }, get description() { return translate('blocos.atalhos.show-numbers.descricao') }, get context() { return translate('blocos.atalhos.onde.2') } },
  { id: 'help', keys: '?', get description() { return translate('blocos.atalhos.help.descricao') }, get context() { return translate('blocos.atalhos.onde.3') } },
  { id: 'dock-step', keys: 'Shift+↑ / Shift+↓', get description() { return translate('blocos.atalhos.dock-step.descricao') }, get context() { return translate('blocos.atalhos.onde.2') } },
  { id: 'drawer-focus', get keys() { return `Alt+Shift+${translate('blocos.atalhos.setas')}` }, get name() { return translate('blocos.atalhos.drawer-focus.nome') }, get description() { return translate('blocos.atalhos.drawer-focus.descricao') }, get context() { return translate('blocos.atalhos.onde.4') } },
  { id: 'drawer-zoom', keys: 'Alt+Shift+Z', get name() { return translate('blocos.atalhos.drawer-zoom.nome') }, get description() { return translate('blocos.atalhos.drawer-zoom.descricao') }, get context() { return translate('blocos.atalhos.onde.4') } },
  { id: 'mesa-voltar', keys: 'Mod+Alt+Shift+M', get name() { return translate('blocos.atalhos.mesa-voltar.nome') }, get description() { return translate('blocos.atalhos.mesa-voltar.descricao') }, get context() { return translate('blocos.atalhos.onde.17') } },
  { id: 'dock-open', keys: 'Shift+Enter', get description() { return translate('blocos.atalhos.dock-open.descricao') }, get context() { return translate('blocos.atalhos.onde.5') } },
  { id: 'dock-reorder', keys: 'Alt+↑ / Alt+↓', combos: ['Alt+ArrowUp', 'Alt+ArrowDown'], get name() { return translate('blocos.atalhos.dock-reorder.nome') }, get description() { return translate('blocos.atalhos.dock-reorder.descricao') }, get context() { return translate('blocos.atalhos.onde.6') } },
  { id: 'search', keys: 'Mod+K', get name() { return translate('blocos.atalhos.search.nome') }, get description() { return translate('blocos.atalhos.search.descricao') }, get context() { return translate('blocos.atalhos.onde.2') } },
  { id: 'terminal-search', keys: 'Mod+Shift+F', macKeys: 'Mod+F', get name() { return translate('blocos.atalhos.terminal-search.nome') }, get description() { return translate('blocos.atalhos.terminal-search.descricao') }, get context() { return translate('blocos.atalhos.onde.7') } },
  { id: 'drawer-close', keys: 'Esc', get description() { return translate('blocos.atalhos.drawer-close.descricao') }, get context() { return translate('blocos.atalhos.onde.8') } },
  { id: 'mode', keys: 'Q', get description() { return translate('blocos.atalhos.mode.descricao') }, get context() { return translate('blocos.atalhos.onde.9') } },
  { id: 'delete', keys: 'Delete / Backspace', get description() { return translate('blocos.atalhos.delete.descricao') }, get context() { return translate('blocos.atalhos.onde.9') } },
  { id: 'move-screen', keys: 'Mod+Alt+M', get description() { return translate('blocos.atalhos.move-screen.descricao') }, get context() { return translate('blocos.atalhos.onde.10') } },
  { id: 'detach', keys: 'Mod+Shift+O', get name() { return translate('blocos.atalhos.detach.nome') }, get description() { return translate('blocos.atalhos.detach.descricao') }, get context() { return translate('blocos.atalhos.onde.11') } },
  { id: 'window-back', keys: 'Mod+W', combos: ['Mod+W', 'Mod+Shift+W'], get name() { return translate('blocos.atalhos.window-back.nome') }, get description() { return translate('blocos.atalhos.window-back.descricao') }, get context() { return translate('blocos.atalhos.onde.12') } },
  { id: 'generate-image', keys: 'Mod+Enter', get description() { return translate('blocos.atalhos.generate-image.descricao') }, get context() { return translate('blocos.atalhos.onde.13') } },
  { id: 'newline', keys: 'Shift+Enter', get description() { return translate('blocos.atalhos.newline.descricao') }, get context() { return translate('blocos.atalhos.onde.14') } },
  { id: 'select-all', keys: 'Mod+A', get name() { return translate('blocos.atalhos.select-all.nome') }, get description() { return translate('blocos.atalhos.select-all.descricao') }, get context() { return translate('blocos.atalhos.onde.15') } },
  { id: 'copy', keys: 'Mod+C', get name() { return translate('blocos.atalhos.copy.nome') }, get description() { return translate('blocos.atalhos.copy.descricao') }, get context() { return translate('blocos.atalhos.onde.15') } },
  { id: 'paste', keys: 'Mod+V', get name() { return translate('blocos.atalhos.paste.nome') }, get description() { return translate('blocos.atalhos.paste.descricao') }, get context() { return translate('blocos.atalhos.onde.15') } },
  { id: 'cut', keys: 'Mod+X', get description() { return translate('blocos.atalhos.cut.descricao') }, get context() { return translate('blocos.atalhos.onde.16') } },
  { id: 'undo', keys: 'Mod+Z', get description() { return translate('blocos.atalhos.undo.descricao') }, get context() { return translate('blocos.atalhos.onde.16') } },
  { id: 'redo', keys: 'Mod+Y', macKeys: 'Mod+Shift+Z', get description() { return translate('blocos.atalhos.redo.descricao') }, get context() { return translate('blocos.atalhos.onde.16') } },
  { id: 'zoom', keys: 'Mod+= / Mod+- / Mod+0', get name() { return translate('blocos.atalhos.zoom.nome') }, get description() { return translate('blocos.atalhos.zoom.descricao') }, get context() { return translate('blocos.atalhos.onde.2') } },
  { id: 'default-theme', keys: 'Mod+Alt+Shift+T', get name() { return translate('blocos.atalhos.default-theme.nome') }, get description() { return translate('blocos.atalhos.default-theme.descricao') }, get context() { return translate('blocos.atalhos.onde.2') } },
  { id: 'text-mode', keys: 'Mod+Shift+T', get name() { return translate('blocos.atalhos.text-mode.nome') }, get description() { return translate('blocos.atalhos.text-mode.descricao') }, get context() { return translate('blocos.atalhos.onde.2') } },
  { id: 'reload', keys: 'Mod+R / Mod+Shift+R', get name() { return translate('blocos.atalhos.reload.nome') }, get description() { return translate('blocos.atalhos.reload.descricao') }, get context() { return translate('blocos.atalhos.onde.8') } },
  { id: 'fullscreen', keys: 'F11', macKeys: '⌃+Mod+F', get description() { return translate('blocos.atalhos.fullscreen.descricao') }, get context() { return translate('blocos.atalhos.onde.2') } },
  { id: 'devtools', keys: 'Mod+Shift+I', macKeys: 'Mod+Alt+I', get description() { return translate('blocos.atalhos.devtools.descricao') }, get context() { return translate('blocos.atalhos.onde.8') } },
]

/** As teclas de um atalho como aparecem neste SO. */
export function shortcutLabel(entry: ShortcutEntry, platform: ShortcutPlatform): string {
  return formatShortcutKeys((platform === 'darwin' && entry.macKeys) || entry.keys, platform)
}

const KEY_LABELS: Record<string, { mac: string; other: string }> = {
  Mod: { mac: '⌘', other: 'Ctrl' },
  Alt: { mac: '⌥', other: 'Alt' },
  Shift: { mac: '⇧', other: 'Shift' },
}

/** `Alt+Shift+Z` → `⌥⇧Z` no macOS; `Mod+K` → `Ctrl+K` no resto. */
export function formatShortcutKeys(keys: string, platform: ShortcutPlatform): string {
  const mac = platform === 'darwin'
  const rotular = (part: string) => {
    const label = KEY_LABELS[part.trim()]
    return label ? (mac ? label.mac : label.other) : part
  }
  return keys
    .split(' / ')
    .map((combo) => {
      const parts = combo.split('+').map(rotular)
      return mac && parts.length > 1 ? parts.join('') : parts.join('+')
    })
    .join(' / ')
}

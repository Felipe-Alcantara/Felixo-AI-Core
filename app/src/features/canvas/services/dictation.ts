/**
 * Regras do ditado por voz que não dependem de React nem do navegador: o que
 * pode ser digitado no terminal, o que dizer quando o microfone falha, a
 * máquina de estados da gravação e o atalho. Puro, para ter teste em vez de
 * revisão visual.
 */

import { formatUsd } from './claude-api-conversation'

// ── Texto ditado → terminal ────────────────────────────────────────────────

const MAX_DICTATED_CHARS = 2000

// Montados por código (e não escritos como literais) para o arquivo-fonte não
// carregar caracteres invisíveis nem de controle.
//   C0, DEL e C1 — inclui ESC e CSI: nada de controle chega ao PTY.
const CONTROL_CHARS = new RegExp(`[${String.fromCharCode(0)}-${String.fromCharCode(0x1f)}${String.fromCharCode(0x7f)}-${String.fromCharCode(0x9f)}]`, 'g')
//   Largura zero, marcas e sobreposições de direção, isolamentos e BOM:
//   escondem o que o texto realmente diz (ex.: uma sobreposição RTL).
const INVISIBLE_CHARS = new RegExp(
  `[${['200b-200f', '202a-202e', '2060-2064', '2066-2069', 'feff'].map((range) => range.split('-').map((hex) => String.fromCharCode(parseInt(hex, 16))).join('-')).join('')}]`,
  'g',
)
const LINE_BREAKS = /[\r\n\t\v\f]+/g

/** Há algum caractere de controle (C0/DEL/C1)? É a checagem de "isto pode ser digitado sem executar nada". */
export function containsControlChars(text: string): boolean {
  return new RegExp(CONTROL_CHARS.source).test(text)
}

/**
 * Limpa o texto transcrito ANTES de digitá-lo no PTY. O texto vem de uma API
 * externa e vai para um shell/agente: uma quebra de linha o EXECUTARIA (o
 * critério "sem envio automático"), e uma sequência de escape mexeria no
 * terminal. Por isso sai tudo que é controle e tudo que disfarça texto;
 * quebras e tabs viram espaço.
 */
export function sanitizeDictatedText(raw: string): string {
  return raw
    .replace(LINE_BREAKS, ' ')
    .replace(CONTROL_CHARS, '')
    .replace(INVISIBLE_CHARS, '')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, MAX_DICTATED_CHARS)
}

// ── Motor: nuvem × servidor local ──────────────────────────────────────────

/** Endereço sugerido para um servidor local de transcrição (a porta é só uma sugestão). */
export const LOCAL_SERVER_SUGGESTION = 'http://127.0.0.1:8080/v1'
export const CLOUD_ENDPOINT_SUGGESTION = 'https://api.openai.com/v1'

/**
 * O endereço é desta própria máquina? Mesma regra do processo principal
 * (`isLoopbackBaseUrl`): é ela que decide se a chave é exigida e para onde o
 * áudio vai. Um teste de paridade compara as duas implementações.
 */
export function isLoopbackEndpoint(value: unknown): boolean {
  if (typeof value !== 'string') return false
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return false
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return false
  if (url.username || url.password) return false
  return loopback
}

// ── Erros do microfone ─────────────────────────────────────────────────────

export type MicrophonePlatform = 'darwin' | 'win32' | 'linux' | string

/** Onde a pessoa reabilita o microfone, por sistema. */
function permissionHint(platform: MicrophonePlatform): string {
  if (platform === 'darwin') return 'Abra Ajustes do Sistema → Privacidade e Segurança → Microfone e ative o Felixo AI Core.'
  if (platform === 'win32') return 'Abra Configurações → Privacidade e segurança → Microfone e permita que apps de desktop usem o microfone.'
  return 'Confira a permissão de microfone do seu sistema (portal/PipeWire/PulseAudio) para o Felixo AI Core.'
}

/** Mensagem clara para uma falha ao abrir o microfone. */
export function describeMicrophoneError(error: unknown, platform: MicrophonePlatform): string {
  const name =
    error instanceof Error
      ? error.name
      : typeof error === 'object' && error
        ? String((error as { name?: unknown }).name ?? '')
        : ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return `O acesso ao microfone foi negado. ${permissionHint(platform)}`
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Nenhum microfone foi encontrado. Conecte um microfone (ou headset) e tente de novo.'
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'Não consegui usar o microfone: ele pode estar em uso por outro app ou desconectado.'
  }
  return 'Não foi possível iniciar a gravação do microfone.'
}

/** Mensagem quando o SISTEMA já informa que o acesso está bloqueado (macOS/Windows). */
export function describeMicrophoneStatus(status: string | undefined, platform: MicrophonePlatform): string | null {
  if (status === 'denied' || status === 'restricted') {
    return `O acesso ao microfone está bloqueado neste sistema. ${permissionHint(platform)}`
  }
  return null
}

// ── Máquina de estados da gravação ─────────────────────────────────────────

export type DictationState =
  | { phase: 'idle' }
  | { phase: 'confirming'; message: string }
  | { phase: 'recording' }
  | { phase: 'transcribing' }
  | { phase: 'error'; message: string }

export type DictationAction =
  | { type: 'ask-cost'; message: string }
  | { type: 'start' }
  | { type: 'stop' }
  | { type: 'cancel' }
  | { type: 'done' }
  | { type: 'fail'; message: string }
  | { type: 'dismiss' }

export const IDLE: DictationState = { phase: 'idle' }

/**
 * Transições permitidas. Gravar de novo durante a transcrição é ignorado (o
 * áudio anterior ainda está a caminho), e um erro pode ser dispensado ou
 * substituído por uma nova gravação.
 */
export function dictationReducer(state: DictationState, action: DictationAction): DictationState {
  switch (action.type) {
    case 'ask-cost':
      return state.phase === 'idle' || state.phase === 'error' ? { phase: 'confirming', message: action.message } : state
    case 'start':
      return state.phase === 'idle' || state.phase === 'error' || state.phase === 'confirming'
        ? { phase: 'recording' }
        : state
    case 'stop':
      return state.phase === 'recording' ? { phase: 'transcribing' } : state
    case 'cancel':
      return state.phase === 'recording' || state.phase === 'transcribing' ? IDLE : state
    case 'done':
      return state.phase === 'transcribing' ? IDLE : state
    case 'fail':
      return { phase: 'error', message: action.message }
    case 'dismiss':
      return state.phase === 'error' || state.phase === 'confirming' ? IDLE : state
  }
}

// ── Custo ──────────────────────────────────────────────────────────────────

/**
 * Preço da OpenAI por minuto de áudio, lido em
 * https://developers.openai.com/api/docs/pricing na data abaixo. Outro provedor
 * (ou modelo fora da lista) não ganha número inventado: o texto manda conferir.
 * A OpenAI não publica esse preço por API: 90 dias depois da data, o Nightly
 * falha (job `precos-conferidos`), para alguém reler a página.
 */
export const OPENAI_TRANSCRIPTION_USD_PER_MINUTE: Readonly<Record<string, number>> = Object.freeze({
  'whisper-1': 0.006,
  'gpt-4o-transcribe': 0.006,
  'gpt-4o-mini-transcribe': 0.003,
  'gpt-transcribe': 0.0045,
  'gpt-4o-transcribe-diarize': 0.006,
})
export const OPENAI_PRICING_CHECKED_AT = '22/12/2026'

function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000)
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return [minutes ? `${minutes} min` : '', seconds ? `${seconds} s` : ''].filter(Boolean).join(' ')
}

/**
 * O que a pessoa lê antes de o ditado gravar pela nuvem: para onde o áudio vai,
 * com qual modelo, e quanto custa (por minuto e no teto de uma gravação).
 */
export function describeDictationCost({ baseUrl, model }: { baseUrl: string; model: string }): string {
  let host = baseUrl
  try {
    host = new URL(baseUrl).host
  } catch {
    // Endereço ilegível aparece como foi digitado.
  }
  const limit = formatDuration(MAX_RECORDING_MS)
  const price = host === 'api.openai.com' ? OPENAI_TRANSCRIPTION_USD_PER_MINUTE[model] : undefined
  if (price === undefined) {
    return `O ditado envia o áudio para ${host} (modelo ${model}), que pode cobrar por minuto de áudio: confira o preço no painel do provedor. Cada gravação vai até ${limit}.`
  }
  const maxCost = (price * MAX_RECORDING_MS) / 60_000
  return `O ditado envia o áudio para ${host} (modelo ${model}), que cobra ${formatUsd(price)} por minuto (tabela da OpenAI de ${OPENAI_PRICING_CHECKED_AT}). Cada gravação vai até ${limit}: no máximo ${formatUsd(maxCost)}.`
}

// ── Atalho ─────────────────────────────────────────────────────────────────

/** `Mod` = Ctrl no Windows/Linux e Cmd no macOS. */
export const DEFAULT_DICTATION_SHORTCUT = 'Mod+Shift+M'

type KeyEventLike = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'> & Partial<Pick<KeyboardEvent, 'code'>>

const MODIFIER_KEYS = new Set(['Control', 'Meta', 'Alt', 'Shift', 'AltGraph', 'OS'])

/** Atalho digitado pela pessoa → texto (`Mod+Shift+M`); `null` se for só modificador ou não tiver Mod/Alt. */
export function shortcutFromEvent(event: KeyEventLike, platform: MicrophonePlatform): string | null {
  if (MODIFIER_KEYS.has(event.key) || !event.key) return null
  const mod = platform === 'darwin' ? event.metaKey : event.ctrlKey
  // Tecla solta (sem Mod/Alt) viraria um atalho que rouba a digitação.
  if (!mod && !event.altKey) return null
  const parts: string[] = []
  if (mod) parts.push('Mod')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  // No macOS o Option troca o caractere (¡, µ, tecla morta, espaço sem quebra): com ele vale a tecla física.
  const physical = /^(?:Key|Digit)(.)$/.exec(event.code ?? '')?.[1] ?? (event.code === 'Space' ? ' ' : undefined)
  const key = (platform === 'darwin' && event.altKey && physical) || event.key
  // A barra de espaço vira "Space": um espaço no texto quebraria o formato guardado.
  parts.push(key === ' ' ? 'Space' : key.length === 1 ? key.toUpperCase() : key)
  return parts.join('+')
}

/** O evento corresponde ao atalho guardado? */
export function matchesShortcut(event: KeyEventLike, shortcut: string, platform: MicrophonePlatform): boolean {
  if (shortcutFromEvent(event, platform) === shortcut) return true
  // Sem o `code` vale o caractere: atalho gravado no macOS antes da tecla física (`Alt+¡`) continua valendo.
  const { key, ctrlKey, metaKey, altKey, shiftKey } = event
  return shortcutFromEvent({ key, ctrlKey, metaKey, altKey, shiftKey }, platform) === shortcut
}

/** Texto do atalho para mostrar: `Mod` vira Ctrl ou ⌘. */
export function formatShortcut(shortcut: string, platform: MicrophonePlatform): string {
  const mac = platform === 'darwin'
  return shortcut
    .split('+')
    .map((part) => (part === 'Mod' ? (mac ? '⌘' : 'Ctrl') : part))
    .join(mac ? '' : '+')
}

/** Só um atalho no formato que `shortcutFromEvent` gera vale (vindo do localStorage pode ser lixo). */
export function readShortcut(value: unknown, fallback = DEFAULT_DICTATION_SHORTCUT): string {
  return typeof value === 'string' && /^(Mod\+)?(Alt\+)?(Shift\+)?[^+\s]+$/.test(value) && /^(Mod|Alt)\+/.test(value)
    ? value
    : fallback
}

// ── Cronômetro ─────────────────────────────────────────────────────────────

export const MAX_RECORDING_MS = 90_000

/** 0:07, 1:23 */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

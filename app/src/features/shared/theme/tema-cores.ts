import type { ITheme } from '@xterm/xterm'
import { CORES_ANSI, CORES_DO_TERMINAL, type CorAnsi, type CorDoTema, type CorDoTerminal, type Tema } from './tema-arquivo'

/**
 * Das poucas cores do arquivo de tema para as variáveis que o CSS do app lê: completa o que falta, deriva os tons do
 * meio e mede o contraste. Só entra `#rrggbb` já conferido (`tema-arquivo.ts`), então nada do arquivo vira CSS cru.
 */
export type CoresCompletas = Record<CorDoTema, string>
export type TerminalCompleto = Record<CorDoTerminal, string>
type Variaveis = Record<string, string>

/** Contraste mínimo de texto da WCAG AA. */
export const CONTRASTE_MINIMO = 4.5

/** As cores do app de fábrica: o Colorido no escuro e no claro. É o que vale para a chave que o tema não traz. */
export const CORES_BASE: Record<Tema['base'], CoresCompletas> = {
  dark: {
    background: '#09090b',
    surface: '#131316',
    elevated: '#1c1c20',
    border: '#2a2a2e',
    text: '#f4f4f5',
    mutedText: '#a1a1a1',
    accent: '#c084fc',
    onAccent: '#1c0730',
    info: '#60a5fa',
    success: '#4ade80',
    warning: '#fbbf24',
    error: '#f87171',
  },
  light: {
    background: '#f6f5f9',
    surface: '#ffffff',
    elevated: '#f1eff6',
    border: '#dfdce8',
    text: '#1b1922',
    mutedText: '#5b576a',
    accent: '#7e22ce',
    onAccent: '#ffffff',
    info: '#1d5fc9',
    success: '#15703a',
    warning: '#7a580d',
    error: '#a33a3a',
  },
}

/** O terminal de fábrica: o fundo do app e as 16 cores padrão do xterm. */
export const TERMINAL_PADRAO: TerminalCompleto = {
  background: '#0b0f14',
  text: '#ffffff',
  cursor: '#ffffff',
  selection: '#545759',
  black: '#2e3436',
  red: '#cc0000',
  green: '#4e9a06',
  yellow: '#c4a000',
  blue: '#3465a4',
  magenta: '#75507b',
  cyan: '#06989a',
  white: '#d3d7cf',
  brightBlack: '#555753',
  brightRed: '#ef2929',
  brightGreen: '#8ae234',
  brightYellow: '#fce94f',
  brightBlue: '#729fcf',
  brightMagenta: '#ad7fa8',
  brightCyan: '#34e2e2',
  brightWhite: '#eeeeec',
}

/** As 16 cores para terminal de fundo claro: ali o "branco" que os programas pedem precisa ser tinta. */
const ANSI_CLARO: Record<CorAnsi, string> = {
  black: '#1b1b1d',
  red: '#b3261e',
  green: '#1d6f2b',
  yellow: '#7a5b00',
  blue: '#0451a5',
  magenta: '#9b2393',
  cyan: '#0b6b80',
  white: '#57575a',
  brightBlack: '#6a6a6f',
  brightRed: '#c4321f',
  brightGreen: '#237a33',
  brightYellow: '#855f00',
  brightBlue: '#1d5fc9',
  brightMagenta: '#a834a0',
  brightCyan: '#0f7286',
  brightWhite: '#3f3f46',
}

const canais = (cor: string) => [1, 3, 5].map((inicio) => Number.parseInt(cor.slice(inicio, inicio + 2), 16))

/** `parte` de `b` dentro de `a`: 0 devolve `a`, 1 devolve `b`. */
export const misturar = (a: string, b: string, parte: number) => {
  const outro = canais(b)
  return `#${canais(a).map((canal, i) => Math.round(canal + (outro[i] - canal) * parte).toString(16).padStart(2, '0')).join('')}`
}

function luminancia(cor: string) {
  const [r, g, b] = canais(cor).map((canal) => {
    const valor = canal / 255
    return valor <= 0.04045 ? valor / 12.92 : ((valor + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Razão de contraste da WCAG, de 1 a 21. */
export function contraste(a: string, b: string) {
  const [maior, menor] = [luminancia(a), luminancia(b)].sort((x, y) => y - x)
  return (maior + 0.05) / (menor + 0.05)
}

/** Aproxima a cor do texto só o bastante para ela ser lida em todos os fundos. */
function legivel(cor: string, fundos: readonly string[], texto: string, minimo = CONTRASTE_MINIMO) {
  for (let parte = 0; parte < 1; parte += 0.05) {
    const tentativa = misturar(cor, texto, parte)
    if (fundos.every((fundo) => contraste(tentativa, fundo) >= minimo)) return tentativa
  }
  return texto
}

const eClaro = (fundo: string, texto: string) => luminancia(fundo) > luminancia(texto)

/** O tema com as 12 cores: o que falta sai das cores que o tema trouxe e, na falta delas, da base. */
export function completarCores(cores: Tema['colors'], base: Tema['base']): CoresCompletas {
  const padrao = CORES_BASE[base]
  const { background = padrao.background, text = padrao.text, accent = padrao.accent } = cores
  // Sem fundo próprio, os degraus de fábrica já servem; com ele, sobem a partir dele.
  const degrau = (chave: 'surface' | 'elevated' | 'border', parte: number) =>
    cores[chave] ?? (cores.background || cores.text ? misturar(background, text, parte) : padrao[chave])
  const surface = cores.surface ?? (base === 'light' && cores.background ? misturar(background, '#ffffff', 0.6) : degrau('surface', 0.04))
  const elevated = degrau('elevated', 0.08)
  const fundos = [background, surface, elevated]
  const estado = (chave: 'info' | 'success' | 'warning' | 'error') => cores[chave] ?? legivel(padrao[chave], fundos, text)
  return {
    background,
    surface,
    elevated,
    border: degrau('border', 0.17),
    text,
    mutedText: cores.mutedText ?? (cores.background || cores.text ? legivel(misturar(text, background, 0.4), fundos, text) : padrao.mutedText),
    accent,
    onAccent: cores.onAccent ?? (cores.accent ? (contraste(accent, '#ffffff') >= contraste(accent, '#101012') ? '#ffffff' : '#101012') : padrao.onAccent),
    info: estado('info'),
    success: estado('success'),
    warning: estado('warning'),
    error: estado('error'),
  }
}

/** O terminal com as 20 cores: fundo e texto vêm do tema quando o arquivo não diz, e as 16 seguem o fundo. */
export function completarTerminal(tema: Pick<Tema, 'terminal'>, cores: CoresCompletas): TerminalCompleto {
  const { background = cores.background, text = cores.text } = tema.terminal
  return {
    ...TERMINAL_PADRAO,
    ...(eClaro(background, text) ? ANSI_CLARO : {}),
    cursor: text,
    selection: misturar(background, cores.accent, 0.35),
    ...tema.terminal,
    background,
    text,
  }
}

/** Cada cor do Tailwind que as telas usam, na cor do tema que faz o papel dela. */
const FAMILIAS: Record<'neutro' | 'accent' | 'info' | 'success' | 'warning' | 'error', readonly string[]> = {
  neutro: ['zinc', 'slate', 'gray', 'neutral', 'stone', 'mauve', 'mist', 'olive', 'taupe'],
  accent: ['violet', 'purple', 'fuchsia'],
  info: ['sky', 'blue', 'cyan', 'indigo'],
  success: ['emerald', 'green', 'lime', 'teal'],
  warning: ['amber', 'yellow', 'orange'],
  error: ['red', 'rose', 'pink'],
}

/**
 * As variáveis de cor do app. A escada do Tailwind tem o mesmo sentido nas duas bases (50 é texto, 950 é fundo), porque
 * as telas foram escritas para o escuro e o claro já espelha a paleta (`paleta-tema-claro.ts`).
 */
export function variaveisDoTema(cores: CoresCompletas, telaDoTerminal: string): Variaveis {
  const { background, surface, elevated, border, text, mutedText, accent, onAccent } = cores
  const claro = eClaro(background, text)
  const fundos = [background, surface, elevated]
  // O último fundo é o do campo dentro de um menu: tinta fraca por cima do degrau mais alto.
  const apagado = legivel(misturar(mutedText, background, 0.25), [...fundos, misturar(elevated, text, 0.06)], text)
  const tinta = canais(text).join(' ')
  const neutros: Record<number, string> = {
    50: text,
    100: text,
    200: misturar(text, mutedText, 0.25),
    300: misturar(text, mutedText, 0.5),
    400: mutedText,
    500: apagado,
    600: misturar(mutedText, background, 0.55),
    700: border,
    800: misturar(elevated, border, 0.35),
    900: surface,
    950: background,
  }
  const variaveis: Variaveis = {}
  const familia = (papel: keyof typeof FAMILIAS, degraus: Record<number, string>) => {
    for (const nome of FAMILIAS[papel]) {
      for (const [degrau, cor] of Object.entries(degraus)) variaveis[`--color-${nome}-${degrau}`] = cor
    }
  }
  familia('neutro', neutros)
  for (const papel of ['accent', 'info', 'success', 'warning', 'error'] as const) {
    const cor = cores[papel]
    familia(papel, {
      50: misturar(cor, text, 0.8),
      100: misturar(cor, text, 0.65),
      200: misturar(cor, text, 0.45),
      300: legivel(misturar(cor, text, 0.2), fundos, text),
      400: cor,
      500: cor,
      600: misturar(cor, background, 0.25),
      700: misturar(cor, background, 0.45),
      800: misturar(cor, background, 0.62),
      900: misturar(cor, background, 0.76),
      950: misturar(cor, background, 0.87),
    })
  }

  // Cores por tipo de bloco (Colorido) e do Diagrama: as que o tema não tem saem do meio de duas vizinhas.
  const tipo = (a: string, b = a) => legivel(misturar(a, b, 0.5), [surface], text, 3)
  return Object.assign(variaveis, {
    'color-scheme': claro ? 'light' : 'dark',
    '--color-white': text,
    '--color-black': claro ? 'rgb(0 0 0 / 0.35)' : '#000000',
    '--f-ink-rgb': tinta,
    '--f-ink-warm-rgb': tinta,
    '--f-shade': claro ? '0.35' : '1',

    '--f-core-black-deep': background,
    '--f-core-black-surface': surface,
    '--f-core-graphite': elevated,
    '--f-core-structural': misturar(elevated, border, 0.6),
    '--f-structural-hover': border,
    '--f-core-secondary': mutedText,
    '--f-core-muted': apagado,
    '--f-core-white-soft': text,
    '--f-core-white': text,
    '--f-core-active': text,
    '--f-core-selection-glow': `0 0 0 1px rgb(${tinta} / 0.16), 0 12px 28px rgb(0 0 0 / ${claro ? 0.1 : 0.28})`,
    '--f-canvas-bg': background,
    '--f-surface-canvas': background,
    '--f-surface-sidebar': surface,
    '--f-surface-header': surface,
    '--f-surface-panel': surface,
    '--f-surface-card': surface,
    '--f-surface-control': elevated,
    '--f-surface-floating': elevated,
    '--f-surface-hover': `rgb(${tinta} / 0.05)`,
    '--f-terminal-screen': telaDoTerminal,

    '--f-line': `rgb(${tinta} / 0.12)`,
    '--f-line-strong': `rgb(${tinta} / 0.24)`,
    '--f-fill': `rgb(${tinta} / 0.05)`,
    '--f-fill-hover': `rgb(${tinta} / 0.09)`,
    '--f-fill-active': `rgb(${tinta} / 0.12)`,
    '--f-button': `rgb(${tinta} / 0.05)`,
    '--f-node-border': `rgb(${tinta} / 0.14)`,
    '--f-node-selected': `rgb(${tinta} / 0.38)`,

    '--color-app-bg': background,
    '--color-main-bg': background,
    '--color-panel': surface,
    '--color-sidebar': surface,
    '--color-input': background,
    '--color-composer': elevated,
    '--color-status-bg': surface,
    '--color-border': border,
    '--color-accent': accent,
    '--color-error': cores.error,
    '--color-success': cores.success,
    '--color-warning': cores.warning,
    '--felixo-notify-needs-response': cores.warning,
    '--felixo-notify-finished': cores.success,
    '--felixo-notify-failed': cores.error,

    '--control-text': text,
    '--control-placeholder': apagado,
    '--control-disabled': misturar(mutedText, background, 0.35),
    '--control-bg': misturar(surface, elevated, 0.5),
    '--control-bg-hover': elevated,
    '--control-bg-focus': elevated,
    '--control-border': border,
    '--control-border-focus': accent,
    '--option-hover': `rgb(${tinta} / 0.06)`,
    '--option-selected': `rgb(${tinta} / 0.1)`,
    '--popover-bg': elevated,
    '--popover-border': border,

    '--f-chat-field': elevated,
    '--f-chat-dialog': elevated,
    '--f-chat-dialog-alt': elevated,
    '--f-chat-bubble': elevated,
    '--f-chat-log': background,
    '--f-chat-search': elevated,

    '--f-canvas-dot': `rgb(${tinta} / 0.15)`,
    '--f-minimap-bg': surface,
    '--f-minimap-mask': `rgb(${canais(background).join(' ')} / 0.55)`,
    '--f-minimap-label': text,
    '--f-minimap-node': misturar(elevated, border, 0.6),

    '--marca': accent,
    '--sobre-marca': onAccent,
    '--selecao': claro ? accent : text,
    '--tipo-agente': tipo(accent),
    '--tipo-nota': tipo(cores.warning),
    '--tipo-arquivo': tipo(cores.info),
    '--tipo-pagina': tipo(cores.success),
    '--tipo-grupo': tipo(accent, cores.info),
    '--tipo-desenho': tipo(accent, cores.error),
    '--tipo-diagrama': tipo(cores.info, cores.success),
    '--fundo-canvas': `radial-gradient(58rem 40rem at 6% -10%, rgb(${canais(accent).join(' ')} / ${claro ? 0.13 : 0.22}), transparent 68%), radial-gradient(52rem 38rem at 100% 108%, rgb(${canais(cores.info).join(' ')} / ${claro ? 0.1 : 0.16}), transparent 70%), ${background}`,
  })
}

/** As cores do que fica em volta da tela do terminal (prévia do bloco, faixas, barra de rolagem): saem do fundo dela. */
export function coresEmVoltaDoTerminal(terminal: TerminalCompleto, cores: CoresCompletas): CoresCompletas {
  const { background, text } = terminal
  const surface = misturar(background, text, 0.04)
  const elevated = misturar(background, text, 0.09)
  const ajustar = (cor: string) => legivel(cor, [background, elevated], text)
  return {
    background,
    surface,
    elevated,
    border: misturar(background, text, 0.2),
    text,
    mutedText: ajustar(misturar(text, background, 0.35)),
    accent: cores.accent,
    onAccent: cores.onAccent,
    info: ajustar(cores.info),
    success: ajustar(cores.success),
    warning: ajustar(cores.warning),
    error: ajustar(cores.error),
  }
}

export function coresDoTema(tema: Tema): { cores: CoresCompletas; terminal: TerminalCompleto } {
  const cores = completarCores(tema.colors, tema.base)
  return { cores, terminal: completarTerminal(tema, cores) }
}

/**
 * A folha do tema. Vale fora de `@layer`, com `:root` dobrado: vence as variáveis dos quatro estilos sem `!important`.
 * O Preto e branco continua sem cor por tipo de bloco. A lousa do bloco Desenho fica de fora: os traços já gravados
 * são claros e somem num fundo claro.
 */
export function cssDoTema(tema: Tema): string {
  const { cores, terminal } = coresDoTema(tema)
  const bloco = (seletor: string, variaveis: Variaveis) =>
    `${seletor} {\n${Object.entries(variaveis).map(([nome, valor]) => `  ${nome}: ${valor};`).join('\n')}\n}\n`
  const tinta = canais(cores.text).join(' ')
  return [
    bloco(':root:root', variaveisDoTema(cores, terminal.background)),
    bloco(":root:root[data-visual='preto-e-branco']", {
      ...Object.fromEntries(['agente', 'nota', 'arquivo', 'pagina', 'grupo', 'desenho', 'diagrama'].map((nome) => [`--tipo-${nome}`, cores.text])),
      '--fundo-canvas': `radial-gradient(58rem 40rem at 6% -10%, rgb(${tinta} / 0.08), transparent 68%), radial-gradient(52rem 38rem at 100% 108%, rgb(${tinta} / 0.05), transparent 70%), ${cores.background}`,
    }),
    // Só estes dois contornam os blocos no minimapa.
    bloco(":root:root:is([data-visual='discreto'], [data-visual='classico'])", { '--f-minimap-node-stroke': cores.mutedText }),
    bloco(
      ':root:root .felixo-paleta-escura:not(.felixo-canvas-card-drawing, .felixo-canvas-card-drawing *)',
      variaveisDoTema(coresEmVoltaDoTerminal(terminal, cores), terminal.background),
    ),
  ].join('')
}

/** O tema no formato do xterm. Sem tema próprio, o terminal de sempre, com a seleção de fábrica do xterm. */
export function temaDoXterm(tema: Tema | null): ITheme {
  const terminal = tema ? coresDoTema(tema).terminal : TERMINAL_PADRAO
  const barra = (forca: number) => `rgba(${canais(terminal.text).join(', ')}, ${forca})`
  return {
    background: terminal.background,
    // O cinza de fábrica da barra (20%) some neste fundo; os mesmos tons de `.felixo-agent-scrollbar`.
    scrollbarSliderBackground: barra(0.34),
    scrollbarSliderHoverBackground: barra(0.5),
    scrollbarSliderActiveBackground: barra(0.65),
    ...(tema && {
      foreground: terminal.text,
      cursor: terminal.cursor,
      cursorAccent: terminal.background,
      selectionBackground: terminal.selection,
      ...Object.fromEntries(CORES_ANSI.map((nome) => [nome, terminal[nome]])),
    }),
  }
}

/** Um par que a pessoa vai ler, com os nomes das chaves do arquivo, para quem fez o tema saber o que mudar. */
export type ParDeContraste = { par: ChaveDoPar; frente: string; fundo: string; razao: number }
const PARES = [
  ['text', 'background'],
  ['text', 'surface'],
  ['text', 'elevated'],
  ['mutedText', 'surface'],
  ['onAccent', 'accent'],
  ['success', 'surface'],
  ['warning', 'surface'],
  ['error', 'surface'],
] as const
type ComHifen<Par> = Par extends readonly [infer Frente extends string, infer Fundo extends string] ? `${Frente}-${Fundo}` : never
export type ChaveDoPar = ComHifen<(typeof PARES)[number]> | 'terminal'

/** Os pares abaixo de 4,5:1, medidos com as cores que vão para a tela (as do arquivo e as derivadas). */
export function contrastesFracos(tema: Tema): ParDeContraste[] {
  const { cores, terminal } = coresDoTema(tema)
  const pares: ParDeContraste[] = PARES.map(([frente, fundo]) => ({
    par: `${frente}-${fundo}` as ChaveDoPar,
    frente: `colors.${frente}`,
    fundo: `colors.${fundo}`,
    razao: contraste(cores[frente], cores[fundo]),
  }))
  pares.push({ par: 'terminal', frente: 'terminal.text', fundo: 'terminal.background', razao: contraste(terminal.text, terminal.background) })
  return pares.filter(({ razao }) => razao < CONTRASTE_MINIMO)
}

/** O arquivo completo, com todas as chaves preenchidas: é o que se exporta como modelo. */
export function temaCompleto(tema: Tema): Tema {
  const { cores, terminal } = coresDoTema(tema)
  return { ...tema, colors: cores, terminal: Object.fromEntries(CORES_DO_TERMINAL.map((nome) => [nome, terminal[nome]])) }
}

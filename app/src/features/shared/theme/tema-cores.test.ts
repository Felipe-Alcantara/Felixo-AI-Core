import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import mare from './exemplos/mare.felixo-theme.json'
import papel from './exemplos/papel.felixo-theme.json'
import { conferirTema, CORES_ANSI, type Tema } from './tema-arquivo'
import {
  contraste,
  contrastesFracos,
  CORES_BASE,
  coresDoTema,
  coresEmVoltaDoTerminal,
  cssDoTema,
  misturar,
  temaDoXterm,
  variaveisDoTema,
} from './tema-cores'

const criar = (parte: Partial<Tema>): Tema => ({ format: 'felixo-theme', version: 1, name: 'Teste', author: '', base: 'dark', colors: {}, terminal: {}, ...parte })
const exemplo = (dados: unknown) => {
  const leitura = conferirTema(dados)
  if (!leitura.ok) throw new Error(leitura.erro)
  return leitura.tema
}

describe('contraste', () => {
  it('segue a WCAG', () => {
    expect(contraste('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contraste('#777777', '#ffffff')).toBeCloseTo(4.48, 2)
    expect(contraste('#ffffff', '#777777')).toBe(contraste('#777777', '#ffffff'))
  })

  it('os exemplos e as bases do app não têm par fraco', () => {
    for (const tema of [exemplo(mare), exemplo(papel), criar({ colors: CORES_BASE.dark }), criar({ base: 'light', colors: CORES_BASE.light })]) {
      expect(contrastesFracos(tema)).toEqual([])
    }
  })

  it('diz qual par falha, com os nomes das chaves do arquivo', () => {
    const fracos = contrastesFracos(criar({ colors: { ...CORES_BASE.dark, mutedText: '#3a3a3f', onAccent: '#c084fc' }, terminal: { background: '#111111', text: '#333333' } }))
    expect(fracos.map(({ par }) => par)).toEqual(['mutedText-surface', 'onAccent-accent', 'terminal'])
    expect(fracos[0]).toMatchObject({ frente: 'colors.mutedText', fundo: 'colors.surface' })
    expect(fracos[1].razao).toBeCloseTo(1, 5)
  })
})

describe('o que falta no tema', () => {
  it('cai na base quando o tema não diz nada sobre aquilo', () => {
    const { cores } = coresDoTema(criar({ colors: { accent: '#00ff00' } }))
    expect(cores).toMatchObject({ background: CORES_BASE.dark.background, surface: CORES_BASE.dark.surface, text: CORES_BASE.dark.text, mutedText: CORES_BASE.dark.mutedText })
    expect(cores.onAccent).toBe('#101012')
  })

  it('com só fundo e texto, os degraus, o texto de apoio e os estados saem deles e são legíveis', () => {
    for (const [base, background, text] of [['dark', '#1b2b1b', '#f0fff0'], ['light', '#e8f0e4', '#1a241a']] as const) {
      const tema = criar({ base, colors: { background, text } })
      expect(contrastesFracos(tema)).toEqual([])
      const { cores } = coresDoTema(tema)
      expect(new Set([cores.background, cores.surface, cores.elevated, cores.border]).size).toBe(4)
    }
  })

  it('o terminal usa as cores do tema, e as 16 seguem o fundo dele', () => {
    const claro = coresDoTema(criar({ base: 'light', colors: CORES_BASE.light, terminal: { red: '#ff0000' } })).terminal
    expect(claro).toMatchObject({ background: CORES_BASE.light.background, text: CORES_BASE.light.text, cursor: CORES_BASE.light.text, red: '#ff0000' })
    for (const nome of CORES_ANSI.filter((nome) => nome !== 'red')) expect(contraste(claro[nome], claro.background), nome).toBeGreaterThanOrEqual(4.5)
    const escuro = coresDoTema(criar({ colors: CORES_BASE.dark })).terminal
    expect(escuro.brightWhite).toBe('#eeeeec')
  })

  it('em volta de um terminal claro num app escuro, o texto continua legível', () => {
    const { cores, terminal } = coresDoTema(criar({ colors: CORES_BASE.dark, terminal: { background: '#ffffff', text: '#202020' } }))
    const volta = coresEmVoltaDoTerminal(terminal, cores)
    for (const cor of [volta.text, volta.mutedText, volta.success, volta.warning, volta.error, volta.info]) {
      expect(contraste(cor, volta.background)).toBeGreaterThanOrEqual(4.5)
    }
  })
})

describe('a folha do tema', () => {
  it('só tem variável com valor feito pelo app: nada do arquivo entra como texto', () => {
    const css = cssDoTema(criar({ name: '}*{display:none}', author: '</style><script>', colors: CORES_BASE.dark }))
    expect(css).not.toMatch(/display|script|<|url\(/)
    const valor = /^ {2}(?:--[\w-]+|color-scheme): (?:#[0-9a-f]{6}|#000000|dark|light|[\d.]+|[\w ./%,#()-]+);$/
    for (const linha of css.split('\n').filter((linha) => linha.startsWith('  '))) expect(linha).toMatch(valor)
    expect(css.match(/\{/g)).toHaveLength(4)
  })

  // Cor nova com valor literal num estilo, esquecida aqui, ficaria com a cor de fábrica por cima do tema de alguém.
  it('cobre toda variável de cor que os quatro estilos escrevem com cor literal', () => {
    const foraDoTema = [
      // Papel das notas: claro em qualquer tema, com tinta própria.
      /^--papel-/,
      // Sombras: pretas em qualquer tema; a força vem de `--f-shade`.
      /shadow/,
    ]
    // O contorno no minimapa só existe em dois estilos, e tem bloco próprio na folha.
    const conhecidas = new Set([...Object.keys(variaveisDoTema(CORES_BASE.dark, '#000000')), '--f-minimap-node-stroke'])
    const arquivos = ['../../../index.css', ...['acabamento', 'ilhas', 'barras', 'discreto', 'classico'].map((nome) => `./estilos/${nome}.css`)]
    const faltando = new Set<string>()
    for (const arquivo of arquivos) {
      const css = readFileSync(new URL(arquivo, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      for (const [, seletores, corpo] of css.matchAll(/([^{};]*:root[^{};]*)\{([^{}]*)\}/g)) {
        // Só o <html> e a ilha: uma classe com a variável dela é assunto de `tema-proprio.css`.
        if (/ \.(?!felixo-paleta-escura)/.test(seletores)) continue
        for (const [, nome, valor] of corpo.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
          const literal = /#[0-9a-f]{3,8}\b|rgba?\(\s*\d|oklch\(/i.test(valor) || /^\d+ \d+ \d+$/.test(valor)
          if (literal && !conhecidas.has(nome) && !foraDoTema.some((regra) => regra.test(nome))) faltando.add(nome)
        }
      }
    }
    expect([...faltando]).toEqual([])
  })

  it('cobre as cores do Tailwind que as telas usam', () => {
    const paleta = readFileSync(new URL('./paleta-tema-claro.css', import.meta.url), 'utf8')
    const conhecidas = variaveisDoTema(CORES_BASE.light, '#ffffff')
    for (const [, nome] of paleta.matchAll(/(--color-[a-z]+-\d+):/g)) expect(conhecidas, nome).toHaveProperty([nome])
  })

  it('o texto apagado derivado passa de 4,5:1 nos três fundos, nas duas bases', () => {
    for (const tema of [exemplo(mare), exemplo(papel), criar({ colors: CORES_BASE.dark }), criar({ base: 'light', colors: CORES_BASE.light })]) {
      const { cores, terminal } = coresDoTema(tema)
      const variaveis = variaveisDoTema(cores, terminal.background)
      for (const nome of ['--color-zinc-500', '--color-zinc-300', '--f-core-muted', '--control-placeholder', '--color-red-300', '--color-amber-300']) {
        for (const fundo of [cores.background, cores.surface, cores.elevated]) expect(contraste(variaveis[nome], fundo), nome).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})

describe('xterm', () => {
  it('sem tema próprio, é o terminal de sempre', () => {
    expect(temaDoXterm(null)).toEqual({
      background: '#0b0f14',
      scrollbarSliderBackground: 'rgba(255, 255, 255, 0.34)',
      scrollbarSliderHoverBackground: 'rgba(255, 255, 255, 0.5)',
      scrollbarSliderActiveBackground: 'rgba(255, 255, 255, 0.65)',
    })
  })

  it('com tema, leva fundo, texto, cursor, seleção e as 16 cores', () => {
    expect(temaDoXterm(exemplo(papel))).toMatchObject({
      background: papel.terminal.background,
      foreground: papel.terminal.text,
      cursor: papel.terminal.cursor,
      selectionBackground: papel.terminal.selection,
      red: papel.terminal.red,
      brightWhite: papel.terminal.brightWhite,
    })
  })
})

it('misturar vai de uma cor à outra', () => {
  expect([misturar('#000000', '#ffffff', 0), misturar('#000000', '#ffffff', 0.5), misturar('#000000', '#ffffff', 1)]).toEqual(['#000000', '#808080', '#ffffff'])
})

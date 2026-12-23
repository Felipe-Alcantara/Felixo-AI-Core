import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cssDoEstilo, variaveisDoEstilo } from '../test-support/css-do-estilo'
import { ESTILOS_VISUAIS, medidasDoEstilo } from './estilo-visual'

// O jsdom não calcula a cascata nem faz layout: aqui só se fixam as regras dos estilos que quebram sem aviso.
const regra = (css: string, seletor: string) => css.split(`\n${seletor} {\n`)[1]?.split('\n}')[0] ?? ''
const TEMAS = ['dark', 'light', 'high_contrast'] as const

const luz = (cor: string) => {
  const canais = (cor.match(/[0-9a-f]{2}/gi) ?? []).map((par) => parseInt(par, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  expect(canais, cor).toHaveLength(3)
  return 0.2126 * canais[0] + 0.7152 * canais[1] + 0.0722 * canais[2]
}
const contraste = (a: string, b: string) => {
  const [claro, escuro] = [luz(a), luz(b)].sort((x, y) => y - x)
  return (claro + 0.05) / (escuro + 0.05)
}

describe('estilos do app (CSS)', () => {
  it('a fonte dos títulos está embarcada, com a licença ao lado', () => {
    const url = new URL('./estilos/acabamento.css', import.meta.url)
    const arquivo = /src: url\('(.+?\.woff2)'\)/.exec(readFileSync(url, 'utf8'))?.[1] ?? ''
    expect(existsSync(new URL(arquivo, url))).toBe(true)
    expect(existsSync(new URL('./OFL.txt', new URL(arquivo, url)))).toBe(true)
  })

  it.each(ESTILOS_VISUAIS.flatMap((estilo) => TEMAS.map((tema) => [estilo, tema] as const)))('%s no tema %s: o texto se lê sobre os painéis', (estilo, tema) => {
    const v = variaveisDoEstilo(estilo, tema)
    const pares = [
      ...['--f-core-white-soft', '--f-core-secondary', '--f-core-muted', '--color-success', '--color-warning'].flatMap((texto) =>
        ['--f-surface-sidebar', '--f-surface-panel', '--f-core-graphite', '--popover-bg'].map((fundo) => [texto, fundo])),
      ['--control-placeholder', '--control-bg'],
      ['--control-placeholder', '--control-bg-hover'],
    ]
    expect(pares.filter(([texto, fundo]) => contraste(v(texto), v(fundo)) < 4.5).map((par) => par.join(' sobre '))).toEqual([])
  })

  it.each(ESTILOS_VISUAIS)('%s: o texto terciário e a dica de campo se leem no escuro', (estilo) => {
    const css = readFileSync(new URL('../../../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    const cor = /--color-zinc-600: (#[0-9a-f]{6});/.exec(regra(css, ":root:not([data-theme='light']) :is(.text-zinc-600, .placeholder\\:text-zinc-600)"))?.[1] ?? ''
    const v = variaveisDoEstilo(estilo, 'dark')
    for (const fundo of ['--f-surface-sidebar', '--f-surface-panel', '--f-core-graphite', '--popover-bg']) {
      expect(contraste(cor, v(fundo)), fundo).toBeGreaterThanOrEqual(4.5)
    }
  })

  it.each(TEMAS)('Colorido e Preto e branco no tema %s: botão principal e cor do tipo se leem', (tema) => {
    for (const estilo of ['colorido', 'preto-e-branco'] as const) {
      const v = variaveisDoEstilo(estilo, tema)
      expect(contraste(v('--sobre-marca'), v('--marca'))).toBeGreaterThanOrEqual(4.5)
      for (const tipo of ['agente', 'nota', 'arquivo', 'pagina', 'grupo', 'desenho', 'diagrama']) {
        expect(contraste(v(`--tipo-${tipo}`), v('--f-surface-sidebar')), tipo).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it.each(ESTILOS_VISUAIS)('%s: as medidas do layout em JS são as do CSS', (estilo) => {
    const v = variaveisDoEstilo(estilo, 'dark')
    const { topo, rodape } = medidasDoEstilo(estilo)
    expect([v('--felixo-topbar-height'), v('--felixo-statusbar-height')]).toEqual([`${topo / 16}rem`, `${rodape / 16}rem`])
  })

  it.each(['colorido', 'discreto'] as const)('%s: o grupo não mostra a caixa cinza padrão do React Flow', (estilo) => {
    const grupo = regra(cssDoEstilo(estilo), '.react-flow__node-group')
    expect(grupo).toContain('--xy-node-border: 0;')
    expect(grupo).toContain('--xy-node-group-background-color: transparent;')
  })

  it('bloco do canvas não usa backdrop-filter nem filter na seleção', () => {
    for (const estilo of ['colorido', 'discreto'] as const) {
      const css = cssDoEstilo(estilo)
      expect(regra(css, '.felixo-canvas-card')).not.toContain('filter')
      expect(css).not.toMatch(/\.react-flow__node\.selected \{[^}]*filter:/)
    }
  })

  it.each(ESTILOS_VISUAIS)('%s: a nota é papel, não a cor dos outros blocos', (estilo) => {
    // Mesma força de seletor: vence a regra que vem por último.
    const regras = [...cssDoEstilo(estilo).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    const ultimoFundo = (seletor: string) =>
      regras.findLastIndex(([, seletores, corpo]) => seletores.split(',').some((um) => um.trim() === seletor) && /\bbackground:/.test(corpo))
    for (const selecao of ['', '.react-flow__node.selected ']) {
      expect(ultimoFundo(`${selecao}.felixo-canvas-card-note`)).toBeGreaterThan(ultimoFundo(`${selecao}.felixo-canvas-card`))
    }
  })

  it('a entrada da janelinha não mexe em tamanho nem posição: ela mede a si mesma para se posicionar', () => {
    const quadros = cssDoEstilo('colorido').split('@keyframes felixo-surge {')[1].split('\n}')[0]
    expect(quadros).toContain('opacity: 0')
    expect(quadros).not.toMatch(/transform|scale|translate|margin|width|height/)
  })

  it('no papel da nota o anel de foco é tinta escura, não o branco do tema', () => {
    expect(regra(cssDoEstilo('colorido'), '.felixo-canvas-card-note .felixo-node-header')).toContain('--color-accent: #262626;')
  })

  it('o alto contraste reforça as bordas novas', () => {
    for (const estilo of ['colorido', 'preto-e-branco', 'discreto'] as const) {
      const [normal, alto] = [variaveisDoEstilo(estilo, 'dark'), variaveisDoEstilo(estilo, 'high_contrast')]
      for (const nome of ['--f-line', '--f-line-strong', '--f-node-border', '--control-border']) expect(alto(nome), `${estilo} ${nome}`).not.toBe(normal(nome))
    }
  })
})

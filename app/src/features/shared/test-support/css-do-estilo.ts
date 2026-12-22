import { readFileSync } from 'node:fs'
import type { EstiloVisual } from '../theme/estilo-visual'

/**
 * Só para testes: o CSS que vale num estilo, na ordem do app (index.css e depois os arquivos dele), com os blocos
 * `:where(:root…) { }` abertos. Assim a regra se procura pelo próprio seletor, esteja ela em qual arquivo estiver.
 */
const ARQUIVOS: Record<EstiloVisual, readonly string[]> = {
  colorido: ['acabamento', 'ilhas'],
  'preto-e-branco': ['acabamento', 'ilhas'],
  discreto: ['acabamento', 'barras', 'discreto'],
  classico: ['barras', 'classico'],
}

const ler = (caminho: string) => readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n')

export function cssDoEstilo(estilo: EstiloVisual): string {
  const doEstilo = ARQUIVOS[estilo].map((nome) => abrirBlocos(ler(`src/features/shared/theme/estilos/${nome}.css`)))
  return [ler('src/index.css'), ...doEstilo].join('\n')
}

function abrirBlocos(css: string): string {
  const linhas: string[] = []
  let recuo: string | null = null
  for (const linha of css.split('\n')) {
    const abre = /^( *):where\(:root.*\{$/.exec(linha)
    if (abre) recuo = abre[1]
    else if (recuo !== null && linha === `${recuo}}`) recuo = null
    else linhas.push(recuo === null ? linha : linha.replace(/^ {2}/, '').replace(/&:root/g, ':root'))
  }
  return linhas.join('\n')
}

/** Os valores das variáveis no <html> para um estilo e um tema, com `var()` resolvido. */
export function variaveisDoEstilo(estilo: EstiloVisual, tema: 'dark' | 'light' | 'high_contrast'): (nome: string) => string {
  const valores = new Map<string, { forca: number; valor: string }>()
  const css = `${ler('src/features/shared/brand/felixo-brand-tokens.css')}\n${cssDoEstilo(estilo)}`.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const [, seletores, corpo] of css.matchAll(/([^{};]*:root[^{};]*)\{([^{}]*)\}/g)) {
    const forcas = seletores.split(',').map((seletor) => {
      const partes = /^:root((?:\[data-[a-z]+='[^']*'\])*)$/.exec(seletor.trim())
      const atributos = [...(partes?.[1] ?? '').matchAll(/\[data-([a-z]+)='([^']*)'\]/g)]
      return partes && atributos.every(([, nome, valor]) => ({ theme: tema, visual: estilo })[nome] === valor) ? atributos.length : -1
    })
    const forca = Math.max(...forcas)
    if (forca < 0) continue
    for (const [, nome, valor] of corpo.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
      if (forca >= (valores.get(nome)?.forca ?? 0)) valores.set(nome, { forca, valor: valor.trim() })
    }
  }
  const resolver = (valor: string): string => valor.replace(/var\((--[\w-]+)\)/g, (_tudo, nome: string) => resolver(valores.get(nome)?.valor ?? ''))
  return (nome) => resolver(valores.get(nome)?.valor ?? '')
}

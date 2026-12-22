import type { AriaLabelConfig } from '@xyflow/react'
import { getLocale, translate } from '../../i18n/i18n-store'
import type { AppLocale } from '../../i18n/i18n-store'

const DIRECOES = { up: 'blocos.leitor.cima', down: 'blocos.leitor.baixo', left: 'blocos.leitor.esquerda', right: 'blocos.leitor.direita' } as const

const porIdioma = new Map<AppLocale, Partial<AriaLabelConfig>>()

/**
 * O que o leitor de tela ouve do React Flow, que vem em inglês de fábrica. Um objeto por idioma: o React
 * Flow só relê quando a prop muda de identidade, e criar um a cada render regravaria a store dele.
 */
export function textosDoReactFlow(): Partial<AriaLabelConfig> {
  const locale = getLocale()
  let textos = porIdioma.get(locale)
  if (!textos) {
    textos = {
      'node.a11yDescription.default': translate('blocos.leitor.bloco'),
      'node.a11yDescription.keyboardDisabled': translate('blocos.leitor.blocoMover'),
      'node.a11yDescription.ariaLiveMessage': ({ direction, x, y }) =>
        translate('blocos.leitor.movido', { direcao: direction in DIRECOES ? translate(DIRECOES[direction as keyof typeof DIRECOES]) : direction, x, y }),
      'edge.a11yDescription.default': translate('blocos.leitor.conexao'),
      'handle.ariaLabel': translate('blocos.leitor.ponto'),
    }
    porIdioma.set(locale, textos)
  }
  return textos
}

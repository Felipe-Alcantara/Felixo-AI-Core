import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import { describe, expect, it } from 'vitest'
import { CanvasLockContext } from '../hooks/canvas-lock-context'
import { GroupNode } from './GroupNode'
import { NodeHeader } from './NodeHeader'

function render(locked: boolean, child: ReactNode): string {
  return renderToStaticMarkup(
    createElement(ReactFlowProvider, null, createElement(CanvasLockContext.Provider, { value: locked }, child)),
  )
}

const botoes = {
  'Remover nó': createElement(NodeHeader, { title: 'Nota', onRemove: () => {} }),
  'Remover grupo': createElement(GroupNode, { id: 'g', data: {}, selected: false } as unknown as NodeProps),
}

/** A tag de abertura do botão com esse nome acessível. */
const botao = (html: string, nome: string) =>
  html.match(/<button[^>]*>/g)?.find((tag) => tag.includes(`aria-label="${nome}`)) ?? ''

describe('remover com o canvas travado', () => {
  for (const [nome, elemento] of Object.entries(botoes)) {
    it(`"${nome}" fica desabilitado, diz o motivo e continua recebendo o ponteiro`, () => {
      const travado = botao(render(true, elemento), nome)
      expect(travado).toContain('disabled=""')
      expect(travado).toContain(`aria-label="${nome} (canvas travado)"`)
      expect(travado).toContain('title="Destrave o canvas para remover"')
      // O React Flow põe pointer-events: none no bloco travado; sem isto a dica não aparece.
      expect(travado).toContain('disabled:pointer-events-auto')

      const solto = botao(render(false, elemento), nome)
      expect(solto).toContain(`aria-label="${nome}"`)
      expect(solto).not.toContain('disabled=""')
      expect(solto).not.toContain('Destrave')
    })
  }
})

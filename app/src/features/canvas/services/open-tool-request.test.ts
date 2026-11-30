// @vitest-environment jsdom
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'
import { TOOL_LABELS } from '../components/tools/canvas-tool-labels'
import { isCanvasTool, onCanvasToolRequest, requestCanvasTool } from './open-tool-request'

const require = createRequire(import.meta.url)
const esquema = require('../../../../electron/services/mcp/mcp-catalog-entry.schema.json') as {
  definitions: { felixo: { properties: { funcao: { properties: { abre: { enum: string[] } } } } } }
}

describe('abrir uma ferramenta a partir do catálogo de MCPs', () => {
  it('o contrato só aceita ferramentas que o canvas sabe abrir num painel', () => {
    const aceitas = esquema.definitions.felixo.properties.funcao.properties.abre.enum
    expect(aceitas.filter((id) => !isCanvasTool(id))).toEqual([])
    // Notificações não é um painel; o resto das ferramentas pode ser destino.
    expect(Object.keys(TOOL_LABELS).filter((id) => !aceitas.includes(id))).toEqual(['notifications'])
  })

  it('entrega o pedido válido, ignora id desconhecido e para de escutar', () => {
    const abrir = vi.fn()
    const parar = onCanvasToolRequest(abrir)
    requestCanvasTool('projects')
    window.dispatchEvent(new CustomEvent('felixo:abrir-ferramenta', { detail: 'toString' }))
    parar()
    requestCanvasTool('notes')
    expect(abrir.mock.calls).toEqual([['projects']])
  })
})

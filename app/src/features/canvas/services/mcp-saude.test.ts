import { describe, expect, it } from 'vitest'
import { resumoDoAgente, type McpSaude } from './mcp-saude'

const item = (id: string, estado: McpSaude['estado'], emTodoAgente = true): McpSaude => ({
  id,
  nome: id,
  emTodoAgente,
  supervisionado: false,
  estado,
  motivo: '',
})

describe('selo "MCP 3/4" do bloco', () => {
  const servidores = [item('a', 'pronto'), item('b', 'precisa-login'), item('c', 'falhou', false)]

  it('conta só o que o agente recebe e marca o pior estado', () => {
    expect(resumoDoAgente({ servidores, providerId: 'claude' })).toMatchObject({ prontos: 1, total: 2, nivel: 'atencao' })
    expect(resumoDoAgente({ servidores, providerId: 'claude', mcpIds: ['c'] })).toMatchObject({ prontos: 1, total: 3, nivel: 'falha' })
    expect(resumoDoAgente({ servidores, providerId: 'terminal' })).toBeNull()
    expect(resumoDoAgente({ servidores: [item('a', 'desconhecido')], providerId: 'claude' })).toBeNull()
  })

  it('no Codex vale o login da conta do bloco, menos quando o servidor está fora do ar', () => {
    const contas = [
      { accountId: 'c1', conta: 'Trabalho', servidores: { b: { estado: 'pronto' as const, motivo: '' }, c: { estado: 'pronto' as const, motivo: '' } } },
    ]
    const doBloco = { servidores, contas, providerId: 'codex', mcpIds: ['c'] }
    expect(resumoDoAgente({ ...doBloco, accountId: 'c1' })).toMatchObject({ prontos: 2, total: 3, nivel: 'falha' })
    expect(resumoDoAgente(doBloco)).toMatchObject({ prontos: 1, nivel: 'falha' })
  })
})

import { describe, expect, it } from 'vitest'
import { emptyMcpForm, formFromServer, type McpServer } from './mcp-servers'

describe('gravar nas CLIs do sistema', () => {
  it('um MCP novo nasce desligado e editar mantém o que está no cadastro', () => {
    expect(emptyMcpForm().gravarNasClis).toBe(false)
    const server = {
      id: 'x', nome: 'x', transporte: 'http', url: 'http://127.0.0.1:1', segredos: [], segredosConfigurados: [],
      execucao: '', ferramentasQueAgemFora: [], versao: '', emTodoAgente: false, gravarNasClis: true,
    } as unknown as McpServer
    expect(formFromServer(server).gravarNasClis).toBe(true)
  })
})

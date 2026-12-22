import { describe, expect, it } from 'vitest'
import { emptyMcpForm, formFromServer, mcpIdFromName, readMcpForm, type McpServer } from './mcp-servers'

const SERVIDOR: McpServer = {
  id: 'obs',
  nome: 'OBS Studio',
  origem: 'catalogo:obs',
  transporte: 'stdio',
  comando: 'obs-mcp',
  args: ['--porta', '4455'],
  env: { OBS_HOST: '127.0.0.1' },
  segredos: ['OBS_PASSWORD'],
  segredosConfigurados: ['OBS_PASSWORD'],
  execucao: 'por-agente',
  ferramentasQueAgemFora: ['start_stream'],
  versao: '0.2.0',
  emTodoAgente: false, gravarNasClis: false,
}

describe('cadastro de MCP', () => {
  it('gera um id aceito pelo registro a partir do nome', () => {
    expect(mcpIdFromName('  OBS Studio (Áudio_1) ')).toBe('obs-studio-audio-1')
    expect(mcpIdFromName('___')).toBe('')
    expect(mcpIdFromName('a'.repeat(39) + ' b')).toBe('a'.repeat(39))
  })

  it('endereço local com comando vira compartilhado; fora daqui o comando é recusado', () => {
    const form = {
      ...emptyMcpForm(),
      nome: 'Zap',
      transporte: 'http' as const,
      url: 'http://127.0.0.1:8000/mcp',
      comando: 'python',
      args: 'servidor_http.py',
      dependencia: 'http://127.0.0.1:8080/api/health',
    }
    const result = readMcpForm(form)
    if (!result.ok) throw new Error(result.message)
    expect(result.server).toMatchObject({
      execucao: 'compartilhado',
      comando: 'python',
      args: ['servidor_http.py'],
      saude: { tipo: 'dependencia', url: 'http://127.0.0.1:8080/api/health' },
    })
    expect(readMcpForm({ ...form, url: 'https://exemplo.com/mcp' }).ok).toBe(false)
    // Sem o comando, o endereço é só um endereço.
    const semComando = readMcpForm({ ...form, comando: '', dependencia: '' })
    if (!semComando.ok) throw new Error(semComando.message)
    expect(semComando.server.execucao).toBeUndefined()
    expect(semComando.server.saude).toBeUndefined()
  })

  it('editar e salvar sem digitar nada mantém a definição e não reenvia segredo', () => {
    const result = readMcpForm(formFromServer(SERVIDOR))
    if (!result.ok) throw new Error(result.message)
    const { segredosConfigurados, ...definicao } = SERVIDOR
    expect(segredosConfigurados).toHaveLength(1)
    expect(result.server).toEqual(definicao)
    expect(result.secrets).toEqual({})
  })

  it('manda só o segredo digitado e separa cabeçalho no primeiro dois-pontos', () => {
    const result = readMcpForm({
      ...emptyMcpForm(),
      nome: 'WhatsApp',
      transporte: 'http',
      url: 'http://127.0.0.1:8000/mcp',
      cabecalhos: 'X-Origem: http://app:1\n\n',
      segredos: [
        { nome: 'Authorization', valor: 'Bearer x', guardado: false },
        { nome: '', valor: 'sem nome', guardado: false },
      ],
      emTodoAgente: true,
    })
    if (!result.ok) throw new Error(result.message)
    expect(result.server).toMatchObject({ id: 'whatsapp', cabecalhos: { 'X-Origem': 'http://app:1' }, segredos: ['Authorization'], emTodoAgente: true })
    expect(result.secrets).toEqual({ Authorization: 'Bearer x' })
  })

  it.each([
    [{ nome: '' }, /nome/],
    [{ nome: 'x' }, /comando/],
    [{ nome: 'x', comando: 'c', env: 'SEM_IGUAL' }, /NOME=valor/],
    [{ nome: 'x', transporte: 'http' as const, url: 'ftp://a' }, /endereço/],
    [{ nome: 'x', transporte: 'http' as const, url: 'https://a', cabecalhos: 'sem separador' }, /cabeçalho/],
    [
      { nome: 'x', comando: 'c', segredos: [{ nome: 'A', valor: '', guardado: false }, { nome: 'A', valor: '', guardado: false }] },
      /mesmo nome/,
    ],
  ])('recusa o formulário incompleto %o', (campos, mensagem) => {
    const result = readMcpForm({ ...emptyMcpForm(), ...campos })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).toMatch(mensagem)
  })
})

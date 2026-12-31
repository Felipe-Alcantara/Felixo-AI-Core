'use strict'

/**
 * @module n8n-mcp
 * O servidor MCP do n8n para os agentes do canvas (task 3fa91f95-497e-81c0). O token pessoal vem
 * da tela do n8n (Settings → Instance-level MCP → Connect a client → API key) e entra no registro
 * central de MCP, cifrado: dali o app já o põe nos pedidos de Claude, Codex e Gemini, sem passar
 * pelo agente nem gravar na configuração das CLIs (ver `openia-mcp.cjs`).
 *
 * Dois cadastros, para a trava valer por preset sem mexer no caminho do `mcpIds`:
 * - `n8n`: ler e executar; criar, editar, publicar e arquivar ficam fora da sessão;
 * - `n8n-edicao`: tudo. Só existe quando os nós Code rodam num runner à parte (decisão de
 *   25/11/2026), ou numa instância por URL, cujos runners são de quem a mantém.
 */

const { N8N_VERSION } = require('./n8n-service.cjs')

const N8N_MCP_ID = 'n8n'
const N8N_MCP_EDICAO_ID = 'n8n-edicao'
const ORIGEM = 'adicao:n8n'
const CAMINHO = '/mcp-server/http'
/** "Executar" no cadastro travado: rodam o que já existe, sem criar nem mudar nada. */
const EXECUCAO = new Set(['execute_workflow', 'test_workflow', 'call_agent'])
/**
 * Reserva, se a instância não devolver a lista: as que mudam algo no 2.49.9 e no 3.7.4 (`tools/list`
 * de 18 e 22/12/2026, `readOnlyHint` falso, mais as do código da 3.7.4 que só aparecem com o recurso
 * ligado), menos as de execução. A trava de verdade vem da própria instância a cada token salvo, para
 * uma ferramenta nova de outra versão não escapar.
 */
const FERRAMENTAS_DE_EDICAO = [
  'publish_workflow', 'unpublish_workflow', 'create_workflow_from_code', 'update_workflow', 'archive_workflow',
  'restore_workflow_version', 'migrate_workflow', 'set_migration_finding_status',
  'create_data_table', 'rename_data_table', 'add_data_table_column', 'delete_data_table_column', 'rename_data_table_column', 'add_data_table_rows',
  'save_user_preference', 'update_user_preference', 'undo_user_preference',
  'create_agent', 'mutate_agent', 'publish_agent', 'unpublish_agent', 'revert_agent', 'archive_agent', 'update_agent_integration',
  'create_skill', 'update_skill', 'delete_skill',
  // Linha 3.
  'submit_workflow_form', 'update_credential_description', 'import_skills_from_source', 'install_community_node',
  'create_folder', 'update_folder', 'move_workflows_to_folder', 'move_agent',
  'create_custom_mcp_server', 'update_custom_mcp_server', 'delete_custom_mcp_server', 'update_custom_mcp_server_tool',
  'remove_custom_mcp_server_tool', 'add_custom_mcp_server_agent_tool', 'add_custom_mcp_server_node_tool', 'add_custom_mcp_server_workflow_tools',
]
/** Rodam workflows, agentes ou chamam serviços de fora com as credenciais da pessoa. */
const FERRAMENTAS_QUE_AGEM_FORA = [...EXECUCAO, 'explore_node_resources', ...FERRAMENTAS_DE_EDICAO]
const TOKEN_VALIDO = /^[A-Za-z0-9._~+/=-]{20,4096}$/
const PROTOCOLO = '2025-06-18'
const TIMEOUT_MS = 20000

/** Resposta MCP em JSON ou num fluxo SSE (`data: {...}`). */
async function lerResposta(resposta, id) {
  const texto = await resposta.text()
  const candidatos = (resposta.headers.get('content-type') ?? '').includes('text/event-stream')
    ? texto.split('\n').filter((linha) => linha.startsWith('data:')).map((linha) => linha.slice(5))
    : [texto]
  for (const candidato of candidatos) {
    try {
      const mensagem = JSON.parse(candidato)
      if (mensagem?.id === id) return mensagem
    } catch {
      // Linha de evento que não é a resposta.
    }
  }
  return null
}

/**
 * Lê o `tools/list` do MCP com o token: prova que o token vale e devolve as ferramentas com as
 * anotações (`readOnlyHint`). O token só vai no cabeçalho, para o endereço da instância.
 */
function criarLeitorDeFerramentas({ fetchImpl = (...args) => fetch(...args) } = {}) {
  return async function lerFerramentas({ url, autorizacao }) {
    let sessao = null
    const enviar = (corpo) =>
      fetchImpl(url, {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: autorizacao,
          ...(sessao ? { 'mcp-session-id': sessao, 'mcp-protocol-version': PROTOCOLO } : {}),
        },
        body: JSON.stringify(corpo),
      })
    try {
      const inicio = await enviar({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: PROTOCOLO, capabilities: {}, clientInfo: { name: 'felixo-ai-core', version: '1' } } })
      if (inicio.status === 401 || inicio.status === 403) return { ok: false, precisaLogin: true, message: 'Token recusado.' }
      if (!inicio.ok) return { ok: false, message: `O MCP do n8n respondeu ${inicio.status}.` }
      sessao = inicio.headers.get('mcp-session-id')
      if (!(await lerResposta(inicio, 1))?.result) return { ok: false, message: 'O endereço não respondeu como um servidor MCP.' }
      await enviar({ jsonrpc: '2.0', method: 'notifications/initialized' })
      const lista = await enviar({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
      const tools = (await lerResposta(lista, 2))?.result?.tools
      return { ok: true, tools: Array.isArray(tools) ? tools : [] }
    } catch (error) {
      return { ok: false, message: `O MCP do n8n não respondeu: ${String(error?.message ?? error).slice(0, 200)}` }
    }
  }
}

/** Fora do cadastro travado: tudo que não se declara só de leitura, menos executar. */
function bloqueadas(tools) {
  const nomes = tools.filter((tool) => typeof tool?.name === 'string' && tool.annotations?.readOnlyHint !== true && !EXECUCAO.has(tool.name)).map((tool) => tool.name)
  return nomes.length > 0 ? nomes : FERRAMENTAS_DE_EDICAO
}

/**
 * @param {object} deps
 * @param {ReturnType<typeof import('../mcp/mcp-registry.cjs').createMcpRegistry>} deps.registry
 * @param {{ status: () => Promise<{ estado: string, modo: string, url: string, runnersExternos?: boolean }> }} deps.n8n
 * @param {(pedido: { url: string, autorizacao: string }) => Promise<{ ok: boolean, tools?: object[], message?: string, precisaLogin?: boolean }>} [deps.lerFerramentas]
 * @param {{ instalar: () => Promise<{ ok: boolean, message?: string }>, remover: () => Promise<void> }} [deps.skills] - skills oficiais (`n8n-skills.cjs`).
 */
function createN8nMcp({ registry, n8n, lerFerramentas = criarLeitorDeFerramentas(), skills = null }) {
  const doApp = (id) => registry.list().find((server) => server.id === id && server.origem === ORIGEM) ?? null

  function conflito() {
    const outro = registry.list().find((server) => [N8N_MCP_ID, N8N_MCP_EDICAO_ID].includes(server.id) && server.origem !== ORIGEM)
    return outro ? `Já existe um MCP "${outro.id}" cadastrado à mão. Remova ou renomeie em MCPs dos agentes antes.` : null
  }

  const definicao = (id, url, travado, fora) => ({
    id,
    nome: travado ? 'n8n (ler e executar)' : 'n8n (também criar e editar)',
    origem: ORIGEM,
    transporte: 'http',
    url,
    segredos: ['Authorization'],
    execucao: 'remoto',
    ferramentasQueAgemFora: FERRAMENTAS_QUE_AGEM_FORA,
    ferramentasForaDaSessao: travado ? fora : [],
    versao: N8N_VERSION,
    // Trocar o token não desfaz o "em todo agente" que a pessoa marcou.
    emTodoAgente: doApp(id)?.emTodoAgente ?? false,
  })

  const edicaoLiberavel = (status) => status.modo === 'remoto' || status.runnersExternos === true

  async function gravar(url, autorizacao, liberavel, fora) {
    await registry.save(definicao(N8N_MCP_ID, url, true, fora), { Authorization: autorizacao })
    if (liberavel) await registry.save(definicao(N8N_MCP_EDICAO_ID, url, false, []), { Authorization: autorizacao })
    else if (doApp(N8N_MCP_EDICAO_ID)) await registry.remove(N8N_MCP_EDICAO_ID)
  }

  async function status() {
    return {
      configurado: doApp(N8N_MCP_ID)?.segredosConfigurados.includes('Authorization') ?? false,
      edicao: doApp(N8N_MCP_EDICAO_ID) !== null,
    }
  }

  async function salvarToken(bruto) {
    const token = String(bruto ?? '').trim()
    if (!TOKEN_VALIDO.test(token)) return { ok: false, message: 'Cole o token inteiro, como o n8n mostra, sem espaços.' }
    const outro = conflito()
    if (outro) return { ok: false, message: outro }
    const atual = await n8n.status()
    if (atual.estado !== 'rodando') return { ok: false, message: 'O n8n precisa estar rodando para o token ser testado.' }

    const url = `${atual.url}${CAMINHO}`
    const autorizacao = `Bearer ${token}`
    const teste = await lerFerramentas({ url, autorizacao })
    if (!teste.ok) {
      return {
        ok: false,
        message: teste.precisaLogin
          ? 'O n8n recusou o token. Confira se "Enable MCP access" está ligado em Settings → Instance-level MCP e gere outro token.'
          : teste.message,
      }
    }
    await gravar(url, autorizacao, edicaoLiberavel(atual), bloqueadas(teste.tools ?? []))
    const salvo = 'Token salvo. Escolha "n8n" no agente ou no preset para ele receber as ferramentas.'
    // As skills ajudam, mas o MCP vale sem elas: falha no download só avisa.
    const instaladas = (await skills?.instalar().catch((error) => ({ ok: false, message: error.message }))) ?? { ok: true }
    return { ok: true, message: instaladas.ok ? salvo : `${salvo} As skills oficiais não foram baixadas agora (${instaladas.message}); salve o token de novo para tentar.` }
  }

  /**
   * Depois de separar os nós Code ou de atualizar o n8n: refaz os cadastros com o token guardado. A
   * lista travada é relida (versão nova traz ferramenta nova) e só cresce: sem resposta da instância,
   * fica a anterior mais a reserva.
   */
  async function sincronizar() {
    const atual = registry.resolve([N8N_MCP_ID]).find((server) => server.id === N8N_MCP_ID && server.origem === ORIGEM)
    const autorizacao = atual?.secretValues?.Authorization
    if (!autorizacao) return
    const teste = await lerFerramentas({ url: atual.url, autorizacao })
    const fora = new Set([...(atual.ferramentasForaDaSessao ?? []), ...bloqueadas(teste.ok ? (teste.tools ?? []) : [])])
    await gravar(atual.url, autorizacao, edicaoLiberavel(await n8n.status()), [...fora])
  }

  /** Tira os dois cadastros do app (e o token do cofre) e as skills; o de mesmo nome feito à mão fica. */
  async function remover() {
    for (const id of [N8N_MCP_EDICAO_ID, N8N_MCP_ID]) if (doApp(id)) await registry.remove(id)
    await skills?.remover().catch(() => {})
  }

  return { status, salvarToken, sincronizar, remover }
}

module.exports = { createN8nMcp, criarLeitorDeFerramentas, FERRAMENTAS_DE_EDICAO, FERRAMENTAS_QUE_AGEM_FORA, N8N_MCP_EDICAO_ID, N8N_MCP_ID }

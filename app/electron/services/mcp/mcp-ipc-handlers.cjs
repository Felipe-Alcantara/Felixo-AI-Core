'use strict'

const { toErrorResult } = require('../ipc-result.cjs')
const { ID_FELIXO, ambienteDoNotion, completarSegredos } = require('./notion-mcp.cjs')

/**
 * Cadastro e catálogo de MCPs para a interface. O valor de um segredo só entra (em `save`):
 * nenhuma resposta o devolve, só os nomes dos que já estão guardados.
 */
function registerMcpIpcHandlers({ ipcMain = require('electron').ipcMain, registry, catalog = null, cliSync = null, importer = null, codexLogin = null, githubMcp = null, obsMcp = null, blenderMcp = null, saude = null, statusPorConta = [], pickFolder = async () => null, context7Cota = null, youtubeMcp = null, remotion = null, storybook = null, getNotionStore = () => null }) {
  const responder = (canal, falha, acao) =>
    ipcMain.handle(canal, async (event, params) => {
      try {
        return { ok: true, ...(await acao(params, event)) }
      } catch (error) {
        return toErrorResult(error, falha)
      }
    })

  responder('mcp:list', 'Não foi possível carregar os MCPs.', () => ({ servers: registry.list(), nasClis: cliSync?.status() ?? null }))
  responder('mcp:save', 'Não foi possível salvar o MCP.', async (params) => ({
    server: await registry.save(params?.server, params?.secrets),
  }))
  responder('mcp:remove', 'Não foi possível remover o MCP.', async (id) => ({ removed: await registry.remove(id) }))

  if (importer) {
    responder('mcp:import-scan', 'Não foi possível ler as configurações das CLIs.', () => importer.scan())
    responder('mcp:import', 'Não foi possível trazer este MCP.', async (chave) => ({ server: await importer.importar(String(chave ?? '')) }))
  }
  if (codexLogin) {
    responder('mcp:codex-login', 'Não foi possível fazer o login.', (params, event) =>
      codexLogin.entrar(String(params?.id ?? ''), params?.accountId ?? null, {
        onUrl: (url) => {
          if (!event.sender.isDestroyed()) event.sender.send('mcp:codex-login-url', { id: params?.id, url })
        },
      }),
    )
    responder('mcp:codex-login-cancel', 'Não foi possível cancelar o login.', (id) => codexLogin.cancelar(String(id ?? '')))
  }

  if (saude) {
    responder('mcp:health', 'Não foi possível ler o estado dos MCPs.', () => ({ servidores: saude.lista() }))
    responder('mcp:health-check', 'Não foi possível testar o MCP.', async (id) => {
      await saude.verificar(String(id ?? ''))
      return { servidores: saude.lista() }
    })
    responder('mcp:health-restart', 'Não foi possível reiniciar o MCP.', async (id) => {
      await saude.reiniciar(String(id ?? ''))
      return { servidores: saude.lista() }
    })
    responder('mcp:health-log', 'Não foi possível ler o log do MCP.', (id) => ({ log: saude.log(String(id ?? '')) }))
  }
  responder('mcp:health-accounts', 'Não foi possível consultar as contas.', async () => {
    const contas = []
    // Uma CLI de cada vez: cada consulta abre processos pesados.
    for (const status of statusPorConta) contas.push(...(await status.listar()))
    return { contas }
  })
  if (storybook) responder('mcp:storybook', 'Não foi possível conferir o Storybook.', async (cwd) => ({ storybook: await storybook(cwd) }))
  if (context7Cota) responder('mcp:context7-uso', 'Não foi possível consultar o uso do Context7.', () => context7Cota.uso())

  if (!catalog) return
  responder('mcp-catalog:list', 'Não foi possível carregar o catálogo de MCPs.', () => ({ items: catalog.list() }))
  // `preparar` devolve o próprio ok: cancelamento e falha chegam com a mensagem.
  responder('mcp-catalog:prepare', 'Não foi possível instalar o MCP.', ({ id, variante, aceite } = {}, event) =>
    catalog.preparar(id, {
      variante,
      aceite,
      onLog: (text) => {
        if (!event.sender.isDestroyed()) event.sender.send('mcp-catalog:log', { id, text: String(text).slice(-500) })
      },
    }),
  )
  responder('mcp-catalog:login', 'Não foi possível entrar na conta.', (params, event) =>
    catalog.entrar(params?.id, params?.conta, {
      onCodigo: (codigo) => {
        if (!event.sender.isDestroyed()) event.sender.send('mcp-catalog:code', { ...codigo, id: params?.id })
      },
    }),
  )
  responder('mcp-catalog:cancel-login', 'Não foi possível cancelar o login.', (id) => catalog.cancelarLogin(id))
  // O acesso do GitHub vem da conta conectada no app, a chave do Notion da conexão do bloco Tarefas
  // e a senha do OBS do arquivo dele (com a permissão da pessoa): nenhum passa pela tela.
  const comAcesso = async (params) => {
    const doGithub = githubMcp ? await githubMcp.completarSegredos(params?.id, params?.secrets) : params?.secrets
    const segredos = completarSegredos(params, doGithub, getNotionStore())
    const acesso = obsMcp ? obsMcp.completar(params?.id, segredos, params?.usarSenhaDoObs === true) : { segredos }
    return params?.id === ID_FELIXO ? { ...acesso, ambiente: ambienteDoNotion(params, registry) } : acesso
  }
  responder('mcp-catalog:pick-folder', 'Não foi possível escolher a pasta.', async (id) => ({
    pasta: await catalog.escolherPasta(id, pickFolder),
  }))
  responder('mcp-catalog:test', 'Não foi possível testar o MCP.', async (params) => {
    const acesso = await comAcesso(params)
    const health = await catalog.testar(params?.id, {
      segredos: acesso.segredos,
      ambiente: acesso.ambiente,
      somenteLeitura: params?.somenteLeitura === true,
      ...doProjeto(params),
    })
    const doObs = obsMcp ? await obsMcp.explicar(params?.id, health, acesso) : health
    const doBlender = blenderMcp ? await blenderMcp.explicar(params?.id, doObs) : doObs
    return { health: youtubeMcp ? youtubeMcp.explicar(params?.id, doBlender) : doBlender }
  })
  responder('mcp-catalog:finish', 'Não foi possível concluir a instalação.', async (params) => {
    const { segredos, ambiente } = await comAcesso(params)
    const server = await catalog.concluir(params?.id, {
      segredos,
      ambiente,
      emTodoAgente: params?.emTodoAgente === true,
      somenteLeitura: params?.somenteLeitura === true,
      ...doProjeto(params),
    })
    await githubMcp?.sincronizar(params?.id)
    return { server }
  })
  responder('mcp-catalog:discard', 'Não foi possível cancelar.', (id) => catalog.descartar(id))
  responder('mcp-catalog:uninstall', 'Não foi possível desinstalar o MCP.', async (id) => {
    const resultado = await catalog.desinstalar(id)
    await githubMcp?.aoDesinstalar(id)
    return resultado
  })
  responder('mcp-catalog:search', 'Não foi possível buscar no registro oficial.', (params) =>
    catalog.buscar(params?.query, params?.cursor),
  )
  responder('mcp-catalog:draft', 'Não foi possível ler este servidor.', async (name) => ({
    item: await catalog.rascunho(String(name ?? '')),
  }))
  if (githubMcp) {
    responder('github-mcp:status', 'Não foi possível ler o estado do GitHub MCP.', () => githubMcp.status())
    responder('github-mcp:write', 'Não foi possível mudar a escrita do GitHub MCP.', (params) => githubMcp.permitirEscrita(params?.ligar === true))
  }
  if (obsMcp) {
    responder('obs-mcp:check', 'Não foi possível conferir o OBS.', async (params) => ({
      health: await obsMcp.conexao(params?.lerSenha === true),
    }))
  }
  if (blenderMcp) {
    responder('blender-mcp:addon', 'Não foi possível instalar o add-on no Blender.', async (id) => ({
      aviso: await blenderMcp.instalarAddon(String(id ?? '')),
    }))
    responder('blender-mcp:check', 'Não foi possível conferir o Blender.', async (id) => ({
      health: await blenderMcp.conexao(String(id ?? '')),
    }))
  }
  if (youtubeMcp) {
    responder('youtube-mcp:login', 'Não foi possível entrar com o Google.', async (params) => ({
      health: await youtubeMcp.entrar({ outroArquivo: params?.outroArquivo === true }),
    }))
    responder('youtube-mcp:check', 'Não foi possível conferir o YouTube.', async () => ({ health: await youtubeMcp.conexao() }))
    responder('youtube-mcp:cancel', 'Não foi possível cancelar o login.', () => youtubeMcp.cancelar())
  }
  if (remotion) {
    responder('remotion:estado', 'Não foi possível ler o estado do Remotion.', () => remotion.estado())
    responder('remotion:criar', 'Não foi possível criar o projeto de vídeo.', async (params, event) => {
      // A licença é perguntada antes de qualquer download; o app só avisa, não confere.
      if (typeof params?.empresaGrande !== 'boolean') throw new Error('Responda a pergunta da licença antes de criar o projeto.')
      const pasta = await pickFolder('Onde criar o projeto de vídeo')
      if (!pasta) return {}
      return remotion.criar(pasta, {
        onLog: (text) => {
          if (!event.sender.isDestroyed()) event.sender.send('remotion:progresso', text)
        },
      })
    })
    responder('remotion:cancelar', 'Não foi possível cancelar.', () => remotion.cancelar())
    responder('remotion:abrir-studio', 'Não foi possível abrir a prévia.', () => remotion.abrirStudio())
    responder('remotion:parar-studio', 'Não foi possível fechar a prévia.', () => remotion.pararStudio())
    responder('remotion:abrir-pasta', 'Não foi possível abrir a pasta.', () => remotion.abrirPasta())
  }
  responder('mcp-catalog:updates', 'Não foi possível procurar versões novas.', async () => ({
    updates: await catalog.novidades(),
  }))
}

/** Link e escolha de quem instala uma entrada presa a um projeto (`felixo.projeto`); as outras não mandam. */
function doProjeto(params) {
  return params?.projeto === undefined ? {} : { projeto: params.projeto, alterar: params.alterar === true }
}

module.exports = { registerMcpIpcHandlers }

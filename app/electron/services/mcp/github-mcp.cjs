'use strict'

/**
 * @module github-mcp
 * O GitHub MCP oficial para os agentes (task 3fa91f95-497e-8180). O programa vem do catálogo
 * (`resources/mcp-catalogo/github.json`: release fixada, com SHA-256); aqui ficam as três decisões
 * de segurança que o catálogo genérico não tem:
 *
 * - quem entra: o acesso é o da conta do GitHub que a pessoa já conectou em Configurações > GitHub
 *   (`gh auth token`). Nada de criar token pessoal nem colar nada;
 * - o padrão é só leitura (`github`). Escrever é um segundo passo explícito (`github-edicao`), no
 *   mesmo molde do n8n. Mesmo então apagar não chega ao agente, e mesclar e enviar arquivos só
 *   chegam atrás de uma confirmação no app (`github-mcp-confirm.cjs`);
 * - nada disso passa pelo `~/.claude.json`, `config.toml` nem `settings.json`: o token vai para o
 *   cofre do registro e dali só para o ambiente do terminal (ver `mcp-injection.cjs`).
 */

const { execFile } = require('node:child_process')
const path = require('node:path')

const { applyGithubSessionEnv } = require('../github-session-env.cjs')

const GITHUB_MCP_ID = 'github'
const GITHUB_MCP_EDICAO_ID = 'github-edicao'
const ORIGEM_EDICAO = 'adicao:github'
const TOKEN = 'GITHUB_PERSONAL_ACCESS_TOKEN'
const TOKEN_VALIDO = /^[A-Za-z0-9_]{20,4096}$/
const PRAZO_GH_MS = 15_000

/** Nunca chegam ao agente, em nenhum dos dois cadastros. `delete_repository` nem existe na v2.4.1; a trava vale para uma versão que o traga de volta. */
const SEMPRE_FORA = ['delete_repository', 'delete_file']
/** Mudam o código que está no GitHub: na sessão do agente, cada chamada espera "Permitir" no app. */
const COM_CONFIRMACAO = ['merge_pull_request', 'push_files', 'create_or_update_file', 'update_pull_request_branch']

/**
 * O que o cadastro de edição tira do servidor e da sessão. As de `COM_CONFIRMACAO` só voltam por
 * `comConfirmacao`; criar repositório ou acionar o Copilot gasta algo da pessoa e não volta.
 */
const FORA_NA_EDICAO = [
  ...SEMPRE_FORA,
  ...COM_CONFIRMACAO,
  'create_repository', 'fork_repository', 'assign_copilot_to_issue', 'request_copilot_review',
]

/** `--read-only` sai e a lista de exclusão do servidor passa a ser a da edição; o resto (toolsets, lockdown) fica. */
function argsDeEdicao(args) {
  const saida = []
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--read-only') continue
    if (args[i] === '--exclude-tools') {
      i += 1
      continue
    }
    saida.push(args[i])
  }
  return [...saida, '--exclude-tools', FORA_NA_EDICAO.join(',')]
}

/**
 * A edição como vai para a sessão do agente: atrás da ponte de confirmação, que é o único caminho
 * em que mesclar e enviar arquivos existem. Os outros MCPs passam como vieram.
 *
 * @param {object} server definição do registro (`resolve`).
 * @param {{ userData: string, execPath?: string }} opcoes
 */
function comConfirmacao(server, { userData, execPath = process.execPath }) {
  if (server.id !== GITHUB_MCP_EDICAO_ID || server.origem !== ORIGEM_EDICAO) return server
  const volta = (ferramenta) => !COM_CONFIRMACAO.includes(ferramenta)
  const args = [...server.args]
  const lista = args.indexOf('--exclude-tools') + 1
  if (lista > 0) args[lista] = args[lista].split(',').filter(volta).join(',')
  return {
    ...server,
    comando: execPath,
    args: [path.join(__dirname, 'github-mcp-confirm.cjs'), path.join(userData, 'agent-requests'), COM_CONFIRMACAO.join(','), server.comando, ...args],
    env: { ...server.env, ELECTRON_RUN_AS_NODE: '1' },
    ferramentasForaDaSessao: server.ferramentasForaDaSessao.filter(volta),
    // A pessoa demora mais que o prazo padrão de ferramenta do Codex.
    prazoFerramentaSeg: 360,
  }
}

function rodarGh({ ghPath, env }) {
  return new Promise((resolve) => {
    execFile(ghPath, ['auth', 'token'], { env, timeout: PRAZO_GH_MS, windowsHide: true }, (error, stdout) => {
      resolve(error ? { ok: false } : { ok: true, saida: String(stdout) })
    })
  })
}

/**
 * @param {object} deps
 * @param {ReturnType<typeof import('./mcp-registry.cjs').createMcpRegistry>} deps.registry
 * @param {{ buildEnvForChoice: (choice: string, env: object) => { ok: boolean, patch?: object | null, message?: string } }} deps.githubSessions
 * @param {() => string | null} deps.resolveGhPath
 * @param {(opcoes: { ghPath: string, env: object }) => Promise<{ ok: boolean, saida?: string }>} [deps.runGh]
 * @param {() => object} [deps.getEnv] ambiente do `gh` (o PATH muda quando o gh é instalado depois da abertura).
 */
function createGithubMcp({ registry, githubSessions, resolveGhPath, runGh = rodarGh, getEnv = () => process.env }) {
  const doApp = (id) => registry.list().find((server) => server.id === id && server.origem === ORIGEM_EDICAO) ?? null
  const leitura = () => registry.list().find((server) => server.id === GITHUB_MCP_ID) ?? null

  /** O acesso da conta do GitHub que o app já tem (a global, ou o login do sistema), sem a pessoa ver nem colar nada. */
  async function tokenDaConta() {
    const env = getEnv()
    const escolha = githubSessions.buildEnvForChoice('default', env)
    if (!escolha.ok) return { ok: false, message: escolha.message }
    const ghPath = resolveGhPath()
    if (!ghPath) return { ok: false, message: 'O GitHub CLI (gh) não está instalado. Instale em Configurações > GitHub e entre na conta.' }
    const resposta = await runGh({ ghPath, env: escolha.patch ? applyGithubSessionEnv(env, escolha.patch) : { ...env } })
    const token = resposta.ok ? resposta.saida.trim() : ''
    if (!TOKEN_VALIDO.test(token)) {
      return { ok: false, message: 'Não há uma conta do GitHub conectada. Entre em Configurações > GitHub e volte aqui.' }
    }
    return { ok: true, token }
  }

  /** No teste e na conclusão do `github` o acesso vem da conta conectada; os outros MCPs passam como vieram. */
  async function completarSegredos(id, segredos) {
    if (id !== GITHUB_MCP_ID || segredos?.[TOKEN]) return segredos
    const conta = await tokenDaConta()
    if (!conta.ok) throw new Error(conta.message)
    return { ...segredos, [TOKEN]: conta.token }
  }

  async function gravarEdicao() {
    const base = registry.resolve([GITHUB_MCP_ID]).find((server) => server.id === GITHUB_MCP_ID)
    if (!base) throw new Error('Conecte o GitHub antes de liberar a escrita.')
    const existente = registry.list().find((server) => server.id === GITHUB_MCP_EDICAO_ID)
    if (existente && existente.origem !== ORIGEM_EDICAO) {
      throw new Error(`Já existe um MCP "${GITHUB_MCP_EDICAO_ID}" cadastrado à mão. Remova ou renomeie em MCPs dos agentes antes.`)
    }
    await registry.save(
      {
        ...base,
        id: GITHUB_MCP_EDICAO_ID,
        nome: 'GitHub (também criar issues e PRs)',
        origem: ORIGEM_EDICAO,
        args: argsDeEdicao(base.args),
        ferramentasForaDaSessao: FORA_NA_EDICAO,
        // Trocar o acesso não desfaz o "em todo agente" que a pessoa marcou.
        emTodoAgente: doApp(GITHUB_MCP_EDICAO_ID)?.emTodoAgente ?? false,
      },
      base.secretValues[TOKEN] ? { [TOKEN]: base.secretValues[TOKEN] } : {},
    )
  }

  /** Depois de concluir (ou reinstalar) o `github`: trava as ferramentas e refaz a edição, que aponta para a mesma pasta. */
  async function sincronizar(id) {
    if (id !== GITHUB_MCP_ID) return
    const atual = leitura()
    if (!atual) return
    await registry.save({ ...atual, ferramentasForaDaSessao: SEMPRE_FORA }, {})
    if (doApp(GITHUB_MCP_EDICAO_ID)) await gravarEdicao()
  }

  async function permitirEscrita(ligar) {
    if (ligar) await gravarEdicao()
    else if (doApp(GITHUB_MCP_EDICAO_ID)) await registry.remove(GITHUB_MCP_EDICAO_ID)
    return status()
  }

  /** O `github` foi desinstalado: a edição não tem mais programa para rodar. */
  async function aoDesinstalar(id) {
    if (id === GITHUB_MCP_ID && doApp(GITHUB_MCP_EDICAO_ID)) await registry.remove(GITHUB_MCP_EDICAO_ID)
  }

  function status() {
    return {
      conectado: leitura()?.segredosConfigurados.includes(TOKEN) ?? false,
      escrita: doApp(GITHUB_MCP_EDICAO_ID) !== null,
    }
  }

  return { completarSegredos, sincronizar, permitirEscrita, aoDesinstalar, status }
}

module.exports = { createGithubMcp, argsDeEdicao, comConfirmacao, COM_CONFIRMACAO, FORA_NA_EDICAO, GITHUB_MCP_EDICAO_ID, GITHUB_MCP_ID, SEMPRE_FORA }

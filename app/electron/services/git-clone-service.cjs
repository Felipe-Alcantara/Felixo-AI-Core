'use strict'

/**
 * Clonar repositório: validação de URL e destino, o `git clone` e as duas listas
 * do diálogo (repositórios da conta do GitHub e projetos que o app já conhece).
 * Tudo por `execFile`, sem shell; nada daqui vai para log.
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { appText } = require('../core/app-locale.cjs')
const { sanitizeGitErrorText, sanitizeGitRemoteUrl } = require('./git-secret-redaction.cjs')

const URL_MAX = 2000
const CLONE_TIMEOUT_MS = 30 * 60 * 1000
const LIST_TIMEOUT_MS = 60 * 1000
const MAX_BUFFER = 16 * 1024 * 1024

const URL_RECUSADA = () =>
  appText(
    'Endereço não aceito. Use https://, ssh:// ou git@host:caminho.',
    'Address not accepted. Use https://, ssh:// or git@host:path.',
  )

/**
 * Só https://, ssh:// e git@host:caminho. Devolve a URL e o nome da pasta que o
 * clone cria; lança com a mensagem para a tela.
 */
function parseCloneUrl(value) {
  const url = typeof value === 'string' ? value.trim() : ''
  // Espaço, controle e barra invertida não fazem parte de um endereço; `-` no começo seria opção do git.
  if (!url || url.length > URL_MAX || url.startsWith('-') || /[\s\\\p{Cc}]/u.test(url)) throw new Error(URL_RECUSADA())

  let caminho
  const scp = /^git@[A-Za-z0-9][A-Za-z0-9.-]*:(?![-/:])([^:?#]+)$/.exec(url)
  if (scp) {
    caminho = scp[1]
  } else {
    if (!/^(https|ssh):\/\/[^-/]/i.test(url)) throw new Error(URL_RECUSADA())
    let parsed
    try {
      parsed = new URL(url)
    } catch {
      throw new Error(URL_RECUSADA())
    }
    const temSegredo = parsed.password || (parsed.protocol === 'https:' && parsed.username)
    if (temSegredo || parsed.search || parsed.hash) {
      throw new Error(
        appText(
          'Tire o usuário, a senha, o token e os parâmetros do endereço: o acesso vem da conta escolhida.',
          'Remove the user, password, token and parameters from the address: access comes from the chosen account.',
        ),
      )
    }
    if (parsed.hostname.startsWith('-') || parsed.username.startsWith('-')) throw new Error(URL_RECUSADA())
    caminho = parsed.pathname
  }

  let name
  try {
    name = decodeURIComponent(caminho.replace(/\/+$/, '').split('/').pop() ?? '').replace(/\.git$/i, '')
  } catch {
    throw new Error(URL_RECUSADA())
  }
  // O nome vira pasta: nada que suba de nível, vire opção ou o Windows recuse ou troque.
  if (!name || /^[-.]*$|^-|^\.git$|[<>:"/\\|?*\p{Cc}]|[. ]$/iu.test(name)) throw new Error(URL_RECUSADA())
  return { url, name }
}

/** O destino não pode existir com conteúdo: nada é sobrescrito. */
function assertFreeTarget(target) {
  let stat
  try {
    stat = fs.lstatSync(target)
  } catch (error) {
    if (error?.code === 'ENOENT') return target
    throw error
  }
  if (!stat.isDirectory() || fs.readdirSync(target).length > 0) {
    throw new Error(
      appText(
        `Já existe "${target}" e não está vazio. Escolha outro lugar.`,
        `"${target}" already exists and is not empty. Choose another place.`,
      ),
    )
  }
  return target
}

function run(exec, file, args, options) {
  return new Promise((resolve, reject) => {
    exec(file, args, { windowsHide: true, maxBuffer: MAX_BUFFER, ...options }, (error, stdout, stderr) => {
      if (!error) return resolve(String(stdout))
      reject(Object.assign(error, { stderr: String(stderr ?? '') }))
    })
  })
}

/** Mensagem legível do que o git ou o gh recusaram, sem segredo nem a linha de comando. */
function describeFailure(error) {
  // Tirado antes: a redação junta tudo numa linha só.
  const detail = sanitizeGitErrorText(String(error?.stderr ?? '').replace(/^\s*Cloning into .*$/gim, ''))
  let motivo = ''
  if (/host key verification failed/i.test(detail))
    motivo = appText(
      'Servidor SSH ainda não conhecido neste computador: conecte uma vez pelo terminal.',
      'This SSH server is not known on this computer yet: connect once from a terminal.',
    )
  else if (error?.killed) motivo = appText('Demorou demais e foi interrompido.', 'It took too long and was stopped.')
  else if (error?.code === 'ENOENT') motivo = appText('Git não encontrado neste computador.', 'Git was not found on this computer.')
  else if (/authentication failed|could not read username|terminal prompts disabled|permission denied|\b40[13]\b/i.test(detail))
    motivo = appText('Sem acesso. Confira a conta escolhida.', 'No access. Check the chosen account.')
  else if (/not found|does not exist/i.test(detail))
    motivo = appText('Repositório não encontrado, ou a conta não tem acesso.', 'Repository not found, or the account has no access.')
  return [motivo, detail].filter(Boolean).join('\n') || appText('Falha ao clonar.', 'Failed to clone.')
}

/**
 * O `ssh` não tem onde perguntar senha ou servidor novo e ficaria parado até o limite. Quem configurou o
 * próprio comando de SSH fica com ele.
 */
async function withoutSshPrompt(env, exec) {
  if (env.GIT_SSH_COMMAND || env.GIT_SSH) return env
  // Sai com erro quando não há `core.sshCommand`.
  const configured = await run(exec, 'git', ['config', '--get', 'core.sshCommand'], { timeout: 5000, env }).catch(() => '')
  return configured.trim() ? env : { ...env, GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' }
}

/** `target` já validado por `assertFreeTarget`. */
async function cloneRepository({ url, target, env, exec = execFile }) {
  const cloneEnv = /^https:/i.test(url) ? env : await withoutSshPrompt(env, exec)
  try {
    await run(exec, 'git', ['clone', '--', url, target], {
      timeout: CLONE_TIMEOUT_MS,
      // Sem prompt (não há terminal) e nenhum outro protocolo, nem por redirecionamento ou `insteadOf`.
      env: { ...cloneEnv, GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: 'https:ssh' },
    })
  } catch (error) {
    throw new Error(describeFailure(error))
  }
}

/** Repositórios que a conta enxerga (próprios, de organizações e como colaboradora), do mais recente ao mais antigo. */
async function listGithubRepositories({ ghPath, env, exec = execFile }) {
  let output
  try {
    output = await run(
      exec,
      ghPath,
      ['api', '--paginate', 'user/repos?per_page=100&sort=pushed', '--jq', '.[] | {full_name, clone_url, private}'],
      { timeout: LIST_TIMEOUT_MS, env: { ...env, GH_PROMPT_DISABLED: '1' } },
    )
  } catch (error) {
    throw new Error(describeFailure(error))
  }
  return output
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line))
    .map((repo) => ({ name: repo.full_name, url: repo.clone_url, private: Boolean(repo.private) }))
}

/** O `origin` de cada projeto, sem credencial; quem não tem um endereço aceito fica de fora. */
async function listKnownRepositories({ roots, env, exec = execFile }) {
  const found = new Map()
  // Um por vez: uma lista longa de projetos não abre dezenas de processos juntos.
  for (const root of roots) {
    try {
      const origin = await run(exec, 'git', ['-C', root, 'remote', 'get-url', 'origin'], { timeout: 5000, env })
      const trimmed = origin.trim()
      const { url } = parseCloneUrl(/^https:/i.test(trimmed) ? sanitizeGitRemoteUrl(trimmed) : trimmed)
      if (!found.has(url)) found.set(url, { name: path.basename(root), url })
    } catch {
      // Pasta sem git, sem origin ou com endereço que o clone não aceita.
    }
  }
  return [...found.values()]
}

module.exports = {
  assertFreeTarget,
  cloneRepository,
  describeFailure,
  listGithubRepositories,
  listKnownRepositories,
  parseCloneUrl,
}

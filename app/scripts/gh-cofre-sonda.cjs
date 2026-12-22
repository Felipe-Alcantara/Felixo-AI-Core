'use strict'

/**
 * Sonda do login do GitHub: o `gh` de verdade contra um GitHub de mentira em 127.0.0.1
 * (host `github.localhost`, por proxy), com tokens inventados. Usa o cofre do sistema só
 * sob `gh:github.localhost` e sai de tudo o que entrou.
 *
 * Uso: `node app/scripts/gh-cofre-sonda.cjs` (precisa só do Node e do `gh`).
 * Sai com 1 se cair uma garantia de que `electron/services/github-login.cjs` depende e
 * com 2 se não houver cofre do sistema (nada foi provado sobre ele).
 */

const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')

const HOST = 'github.localhost'
const ALFA = 'felixo-sonda-alfa'
const BETA = 'felixo-sonda-beta'
const SEM_LOGIN = '(sem login)'

const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-gh-sonda-'))
const entradas = []
const falhas = []
let proxy = ''
let pastas = 0

const servidor = http.createServer((pedido, resposta) => {
  // O login de mentira é o fim do token inventado.
  const login = String(pedido.headers.authorization || '').split('_').pop()
  resposta.setHeader('Content-Type', 'application/json')
  resposta.setHeader('X-Oauth-Scopes', 'repo, read:org, gist, workflow')
  resposta.end(pedido.url.endsWith('/graphql') ? JSON.stringify({ data: { viewer: { login } } }) : '{}')
})

function gh(pasta, args, entrada = '') {
  // Nada do ambiente de quem roda pode vencer a pasta nem levar o pedido para a internet.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([nome]) => !/^(GH_|GITHUB_|HTTPS?_PROXY|NO_PROXY)/i.test(nome)),
  )
  Object.assign(env, {
    GH_CONFIG_DIR: pasta,
    GH_PROMPT_DISABLED: '1',
    GH_NO_UPDATE_NOTIFIER: '1',
    GIT_CONFIG_GLOBAL: path.join(pasta, 'gitconfig'),
    HTTP_PROXY: proxy,
    HTTPS_PROXY: proxy,
  })
  return new Promise((resolve, reject) => {
    const filho = spawn('gh', args, { env, cwd: raiz, timeout: 20_000, windowsHide: true })
    let saida = ''
    let erro = ''
    filho.stdout.on('data', (parte) => (saida += parte))
    filho.stderr.on('data', (parte) => (erro += parte))
    filho.on('error', reject)
    filho.on('close', (codigo) => resolve({ codigo, saida: saida.trim(), erro: erro.trim() }))
    filho.stdin.end(entrada)
  })
}

function novaPasta() {
  const pasta = path.join(raiz, `conta-${++pastas}`)
  fs.mkdirSync(pasta)
  return pasta
}

async function entrar(dono, login, opcoes = []) {
  const pasta = novaPasta()
  entradas.push([pasta, login])
  const r = await gh(pasta, ['auth', 'login', '--hostname', HOST, '--with-token', ...opcoes], `gho_${dono}_${login}`)
  if (r.codigo !== 0) throw new Error(`gh auth login (${dono}) falhou: ${r.erro}`)
  return pasta
}

async function ler(pasta) {
  const r = await gh(pasta, ['auth', 'token', '--hostname', HOST])
  return r.codigo === 0 ? r.saida : SEM_LOGIN
}

const sair = (pasta, login) => gh(pasta, ['auth', 'logout', '--hostname', HOST, '--user', login])

async function sairDeTudo() {
  for (const [pasta, login] of entradas.splice(0)) await sair(pasta, login)
}

function garantir(nome, ok) {
  console.log(`  ${ok ? 'ok   ' : 'FALHA'} ${nome}`)
  if (!ok) falhas.push(nome)
}

async function sondar() {
  if ((await ler(novaPasta())) !== SEM_LOGIN) {
    throw new Error(`Já existe um login de ${HOST} no cofre; a sonda não mexe nele.`)
  }

  const pessoa = await entrar('pessoa', ALFA)
  const semCofre = fs.readFileSync(path.join(pessoa, 'hosts.yml'), 'utf8').includes('oauth_token')
  await sairDeTudo()
  if (semCofre) {
    console.log('Sem cofre do sistema: o gh gravou o token em texto. Nada foi provado sobre o cofre.')
    process.exitCode = 2
    return
  }

  console.log('Sem --insecure-storage (token no cofre do sistema):')
  const a = await entrar('app', ALFA)
  const b = await entrar('app', BETA)
  console.log(`  contas diferentes ficam separadas: ${(await ler(a)) === `gho_app_${ALFA}` && (await ler(b)) === `gho_app_${BETA}`}`)
  await sairDeTudo()
  const minha = await entrar('pessoa', ALFA)
  const doApp = await entrar('app', ALFA)
  console.log(`  mesma conta: o app troca o token do gh da pessoa: ${(await ler(minha)) === `gho_app_${ALFA}`}`)
  await sair(doApp, ALFA)
  console.log(`  mesma conta: sair no app desloga o gh da pessoa: ${(await ler(minha)) === SEM_LOGIN}`)
  await sairDeTudo()

  console.log('Com --insecure-storage (como o app faz):')
  for (const login of [ALFA, BETA]) {
    const dela = await entrar('pessoa', ALFA)
    const app = await entrar('app', login, ['--insecure-storage'])
    const qual = login === ALFA ? 'mesma conta' : 'outra conta'
    garantir(`${qual}: entrar no app não muda o token da pessoa`, (await ler(dela)) === `gho_pessoa_${ALFA}`)
    // Na mesma conta o `gh` 2.107 passou a preferir o token do cofre ao da pasta (o 2.88 lia o da pasta). É a
    // mesma pessoa no GitHub, então só informa; com outra conta, ler o token errado seria agir em nome de alguém.
    const leuOProprio = (await ler(app)) === `gho_app_${login}`
    if (login === ALFA) console.log(`  mesma conta: o app lê o próprio token, e não o do cofre: ${leuOProprio}`)
    else garantir(`${qual}: o app lê o próprio token`, leuOProprio)
    await fs.promises.rm(app, { recursive: true, force: true })
    garantir(`${qual}: apagar a pasta da conta mantém a pessoa logada`, (await ler(dela)) === `gho_pessoa_${ALFA}`)
    await sairDeTudo()
  }

  const dela = await entrar('pessoa', ALFA)
  const app = await entrar('app', ALFA, ['--insecure-storage'])
  await sair(app, ALFA)
  console.log(`  por que o app não roda "gh auth logout": desloga a pessoa na mesma conta: ${(await ler(dela)) === SEM_LOGIN}`)
}

async function principal() {
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve))
  proxy = `http://127.0.0.1:${servidor.address().port}`
  try {
    console.log(`${(await gh(raiz, ['--version'])).saida.split('\n')[0]} em ${process.platform}`)
    await sondar()
    if (falhas.length > 0) process.exitCode = 1
  } finally {
    await sairDeTudo()
    servidor.close()
    await fs.promises.rm(raiz, { recursive: true, force: true })
  }
}

principal().catch((erro) => {
  console.error(erro.message)
  process.exitCode = 1
})

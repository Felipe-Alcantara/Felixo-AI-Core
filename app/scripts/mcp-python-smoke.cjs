'use strict'

/**
 * Ensaio real, com rede, do caminho de um MCP em Python: baixa o `uv` fixado,
 * instala o Python e a árvore travada do OBS, sobe o servidor e fala MCP com
 * ele, instala o Felixo Notion MCP do commit fixado e confere se o catálogo conhece tudo o que ele
 * grava, recusa um download com outro hash e cancela sem deixar processo vivo.
 * Roda pelo workflow "MCP em Python" ou à mão: `node scripts/mcp-python-smoke.cjs`.
 */

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const spawn = require('cross-spawn')

const { createManagedUv, UV_ARTIFACTS } = require('../electron/core/managed-uv.cjs')
const { runCommand } = require('../electron/services/managed-cli-installer.cjs')
const { createMcpInstallers } = require('../electron/services/mcp/mcp-installers.cjs')
const { checkMcpHealth } = require('../electron/services/mcp/mcp-health.cjs')
const { getBundledMcpCatalogDir } = require('../electron/services/mcp/mcp-catalog.cjs')
const { instalarChaveNoPython } = require('../electron/services/mcp/notion-mcp.cjs')
const { apagarAoSair } = require('./test-support/apagar-ao-sair.cjs')

const MARCA = 'ensaio de mcp em python'

function tamanhoMb(dir) {
  let total = 0
  const pilha = [dir]
  while (pilha.length) {
    const atual = pilha.pop()
    for (const item of fs.readdirSync(atual, { withFileTypes: true })) {
      const alvo = path.join(atual, item.name)
      if (item.isDirectory()) pilha.push(alvo)
      else if (item.isFile()) total += fs.statSync(alvo).size
    }
  }
  return Math.round(total / 1048576)
}

/** Processos cujo executável ou linha de comando aponta para a pasta do ensaio. */
function processosDaPasta() {
  const saida =
    process.platform === 'win32'
      ? execFileSync(
          'powershell',
          ['-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '*${MARCA}*' } | ForEach-Object { $_.ExecutablePath }`],
          { encoding: 'utf8' },
        )
      : execFileSync('ps', ['-A', '-o', 'command='], { encoding: 'utf8' })
          .split('\n')
          .filter((linha) => linha.includes(MARCA) && !linha.startsWith('ps '))
          .join('\n')
  return saida.split('\n').map((linha) => linha.trim()).filter(Boolean)
}

async function cronometrar(rotulo, acao) {
  const inicio = Date.now()
  const resultado = await acao()
  console.log(`${rotulo}: ${((Date.now() - inicio) / 1000).toFixed(1)} s`)
  return resultado
}

/** Nomes do que o servidor não marca como leitura, pelo `tools/list`. */
function ferramentasQueGravam({ comando, args }) {
  return new Promise((ok, falhou) => {
    const filho = spawn(comando, args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true })
    const enviar = (mensagem) => filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...mensagem })}\n`)
    let texto = ''
    let gravam = null
    filho.stdout.on('data', (parte) => {
      const linhas = (texto += parte).split('\n')
      texto = linhas.pop()
      for (const resposta of linhas.map((linha) => JSON.parse(linha))) {
        if (resposta.id === 1) enviar({ method: 'notifications/initialized' })
        if (resposta.id === 1) enviar({ id: 2, method: 'tools/list' })
        if (resposta.id !== 2) continue
        gravam = resposta.result.tools.filter((tool) => !tool.annotations.readOnlyHint).map((tool) => tool.name)
        filho.stdin.end()
      }
    })
    filho.on('error', falhou)
    filho.on('close', (codigo) => (gravam ? ok(gravam) : falhou(new Error(`o servidor saiu com ${codigo} sem listar as ferramentas`))))
    enviar({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ensaio', version: '1' } } })
  })
}

async function main() {
  const base = apagarAoSair(fs.mkdtempSync(path.join(os.tmpdir(), `${MARCA} á-`)))
  console.log(`sistema: ${process.platform} ${process.arch}`)
  const uv = createManagedUv({ baseDir: path.join(base, 'ferramentas'), runCommand, spawn })
  await cronometrar('1) baixar, conferir e extrair o uv', () => uv.ensureUv())
  console.log(`   ${(await uv.run(['--version'])).output}`)

  const catalogDir = getBundledMcpCatalogDir()
  const entrada = JSON.parse(fs.readFileSync(path.join(catalogDir, 'obs.json'), 'utf8'))
  const plano = entrada.felixo.instalacao
  const pasta = path.join(base, 'servidores', 'obs')
  fs.mkdirSync(pasta, { recursive: true })
  const { pypi, wheel } = createMcpInstallers({ userData: base, uv, spawn })
  const lancamento = await cronometrar(`2) Python ${plano.python} e árvore travada do OBS`, () => pypi({ plano, pasta, catalogDir }))
  assert.ok(fs.existsSync(lancamento.comando), 'o programa do obs-mcp não existe')
  console.log(`   tamanho total: ${tamanhoMb(base)} MB`)

  // Porta sem ninguém: o servidor sobe, responde ao MCP e a ferramenta diz que não achou o OBS.
  const saude = await cronometrar('3) subir o servidor e chamar get_version', () =>
    checkMcpHealth({
      server: { transporte: 'stdio', comando: lancamento.comando, args: lancamento.args, env: { OBS_HOST: '127.0.0.1', OBS_PORT: '1' }, secretValues: { OBS_PASSWORD: 'falsa' } },
      saude: entrada.felixo.saude,
      spawn,
      timeoutMs: 90_000,
    }),
  )
  console.log(`   ${saude.message.slice(0, 160)}`)
  assert.equal(saude.ok, false)
  assert.match(saude.message, /connect/i, 'a falha deveria ser a conexão com o OBS, não o servidor')

  const notion = JSON.parse(fs.readFileSync(path.join(catalogDir, 'felixo-notion.json'), 'utf8')).felixo
  const pastaNotion = path.join(base, 'servidores', 'felixo-notion')
  fs.mkdirSync(pastaNotion, { recursive: true })
  const instalado = await cronometrar('   Felixo Notion MCP do commit fixado', () => wheel({ plano: notion.instalacao, pasta: pastaNotion, catalogDir }))
  const { comando, args } = instalarChaveNoPython(instalado, pastaNotion)
  const gravam = await ferramentasQueGravam({ comando, args: args.map((arg) => (arg === 'essencial' ? 'completo' : arg)) })
  // É essa lista que sai no yolo: ferramenta nova que grava e falta nela rodaria sem perguntar.
  assert.deepEqual([...notion.ferramentasQueAgemFora].sort(), gravam.sort())
  console.log(`   ${(await ferramentasQueGravam({ comando, args })).length} das ${gravam.length} que gravam estão no conjunto essencial`)

  const adulterado = createManagedUv({
    baseDir: path.join(base, 'hash-errado'),
    runCommand,
    spawn,
    artifacts: Object.fromEntries(Object.entries(UV_ARTIFACTS).map(([alvo, [arquivo]]) => [alvo, [arquivo, '1'.repeat(64)]])),
  })
  await assert.rejects(adulterado.ensureUv(), /não confere com a assinatura/)
  console.log('4) download com outro hash: recusado')

  const outro = createManagedUv({ baseDir: path.join(base, 'cancelar'), runCommand, spawn })
  await outro.ensureUv()
  const controle = new AbortController()
  setTimeout(() => controle.abort(), 1500)
  const cancelada = await outro.run(['python', 'install', '3.13'], { signal: controle.signal })
  const vivos = processosDaPasta()
  console.log(`5) cancelamento: cancelled=${cancelada.cancelled === true} ok=${cancelada.ok} processos vivos=${vivos.length}`)
  // Numa rede rápida a instalação pode acabar antes do cancelamento; processo vivo é o que reprova.
  assert.ok(cancelada.cancelled === true || cancelada.ok === true)
  assert.deepEqual(vivos, [])

  await fs.promises.rm(base, { recursive: true, force: true })
  console.log('ensaio concluído')
}

main().catch((erro) => {
  console.error(erro)
  process.exitCode = 1
})

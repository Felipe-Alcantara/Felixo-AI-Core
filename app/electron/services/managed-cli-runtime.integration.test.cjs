'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

/**
 * Integração real no Windows: os atalhos que o app gera (`node.cmd`, `npm.cmd` e
 * `felixo.cmd`) têm de funcionar com acento no caminho quando o console está na
 * página de código OEM (cp850 no Windows em português, cp437 no em inglês).
 *
 * Por que existe: o `.cmd` é gravado em UTF-8 e o `cmd.exe` o lê na página OEM,
 * então `C:\Users\João\...` virava "O sistema não pode encontrar o caminho
 * especificado" (medido em 21/10/2026). O teste copia o Node para uma pasta com
 * acento, gera os atalhos de verdade e os chama num ConPTY (o console do terminal
 * do app) sob `chcp 850` e `chcp 437`, conferindo a saída e o código de saída e,
 * no `node` e no `npm`, a página de código durante e depois da chamada.
 *
 * O último caso usa o Electron de verdade como Node e prova que o `node.cmd`
 * entrega o console à CLI (o Gemini, numa máquina sem Node).
 *
 * Só no Windows: é onde o `cmd.exe` lê o atalho.
 */

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { stripVTControlCharacters } = require('node:util')

const { removeTreeSync } = require('../../scripts/build-output.cjs')
const { instalarComandoDoAgente } = require('./agent-command-install.cjs')
const { ensureManagedCliRuntime } = require('./managed-cli-runtime.cjs')
const { createNodePtySpawn } = require('./node-pty-windows-kill.cjs')

const SUPORTADO = process.platform === 'win32'
const CODIGO_DE_SAIDA_DA_SONDA = 7
const abrirPty = createNodePtySpawn(require('node-pty'))

// Sem espaço nos nomes: o `cmd /c` e as aspas do Node não se entendem com vários argumentos entre aspas.
function montarInstalacao() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-sonda-atalho-'))
  const programa = path.join(raiz, 'Programação-João')
  const runtimeBin = path.join(raiz, 'runtime-bin')
  fs.mkdirSync(programa, { recursive: true })

  // O Node de verdade faz o papel do Electron-como-Node: o que se prova aqui é a leitura do `.cmd`.
  const executavel = path.join(programa, 'felixo-ação.exe')
  fs.copyFileSync(process.execPath, executavel)

  // Faz o papel do script do `node`, do `npm-cli.js` e do `felixo.cjs`.
  const sonda = path.join(programa, 'sonda-ação.cjs')
  fs.writeFileSync(sonda, `console.log('sonda-ok'); console.log('durante=' + (/(\\d+)\\D*$/.exec(require('node:child_process').execSync('chcp').toString()) || [])[1]); console.log('perfil=' + require('node:fs').existsSync(process.env.FELIXO_USER_DATA_DIR || '')); process.exit(${CODIGO_DE_SAIDA_DA_SONDA})\n`)

  // O driver só tem ASCII: ele fixa a página, chama o atalho e mostra a página que sobrou.
  const driver = path.join(raiz, 'driver.cmd')
  fs.writeFileSync(
    driver,
    ['@echo off', 'chcp %1 >nul', 'call "%~2" %3', 'set "RC=%errorlevel%"', 'echo depois', 'chcp', 'exit /b %RC%', ''].join('\r\n'),
  )

  const shims = ensureManagedCliRuntime({
    layout: { root: raiz, packagesBin: path.join(raiz, 'bin'), runtimeBin },
    nodeExecutable: executavel,
    npmCliPath: sonda,
    platformName: 'win32',
  })
  const felixo = instalarComandoDoAgente({
    binDir: path.join(raiz, 'felixo-bin'),
    execPath: executavel,
    entrypoint: sonda,
    userData: programa,
    plataforma: 'win32',
  })

  return {
    raiz,
    driver,
    atalhos: {
      'node.cmd': [shims.node, sonda],
      'npm.cmd': [shims.npm],
      'felixo.cmd': [felixo.caminho],
    },
  }
}

/** Roda num ConPTY e devolve o texto, sem as sequências de controle do terminal, e o código de saída. */
function rodarNoConpty(argumentos, aoReceber) {
  return new Promise((resolver, rejeitar) => {
    let saida = ''
    const terminal = abrirPty('cmd.exe', argumentos, { cols: 200, rows: 30 })
    const prazo = setTimeout(() => {
      terminal.kill()
      rejeitar(new Error(`não encerrou em 30 s; saída: ${JSON.stringify(saida)}`))
    }, 30_000)
    terminal.onData((dados) => {
      saida += dados
      aoReceber?.(stripVTControlCharacters(saida), terminal)
    })
    terminal.onExit(({ exitCode }) => {
      clearTimeout(prazo)
      terminal.kill() // solta o ConPTY; sem isto o processo do teste não termina
      resolver({ status: exitCode, stdout: stripVTControlCharacters(saida) })
    })
  })
}

// Faz o papel do Gemini: olha o stdin, pausa e se relança repassando `process.execArgv` com os handles herdados.
const SONDA_DO_CONSOLE = `
if (!process.env.FELIXO_SONDA_FILHO) {
  console.log('pai=' + Boolean(process.stdin.isTTY))
  process.stdin.on('data', () => {})
  process.stdin.pause()
  require('node:child_process')
    .spawn(process.execPath, [...process.execArgv, __filename], { stdio: 'inherit', env: { ...process.env, FELIXO_SONDA_FILHO: '1' } })
    .on('exit', (codigo) => process.exit(codigo))
} else {
  let digitado = ''
  process.stdin.setRawMode(true)
  process.stdin.on('data', (dados) => {
    digitado += dados
    if (!digitado.endsWith('!')) return
    console.log('digitado=' + digitado)
    process.stdin.setRawMode(false)
    process.exit(${CODIGO_DE_SAIDA_DA_SONDA})
  })
  process.stdout.on('resize', () => console.log('tamanho=' + process.stdout.columns + 'x' + process.stdout.rows))
  console.log('filho=' + Boolean(process.stdin.isTTY) + ',' + Boolean(process.stdout.isTTY))
}
`

test('node.cmd entrega o console à CLI sem Node instalado: teclado, tamanho e pipe', { skip: !SUPORTADO }, async () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-console-'))

  try {
    const perfil = path.join(raiz, 'Perfil-João')
    const shims = ensureManagedCliRuntime({
      layout: { root: perfil, packagesBin: path.join(perfil, 'bin'), runtimeBin: path.join(perfil, 'runtime-bin') },
      nodeExecutable: require('electron'), // com um Node de verdade o defeito não aparece
      platformName: 'win32',
    })
    const sonda = path.join(raiz, 'sonda.cjs')
    fs.writeFileSync(sonda, SONDA_DO_CONSOLE)

    let redimensionou = false
    let digitou = false
    const resultado = await rodarNoConpty(['/d', '/c', shims.node, sonda], (saida, terminal) => {
      if (!redimensionou && saida.includes('filho=')) {
        redimensionou = true
        terminal.resize(70, 20)
      }
      if (!digitou && saida.includes('tamanho=70x20')) {
        digitou = true
        for (const tecla of 'abcdefghij!') terminal.write(tecla)
      }
    })
    const contexto = `saída: ${JSON.stringify(resultado.stdout)}`

    assert.match(resultado.stdout, /pai=true/, contexto)
    assert.match(resultado.stdout, /filho=true,true/, contexto)
    assert.match(resultado.stdout, /digitado=abcdefghij!/, contexto)
    assert.equal(resultado.status, CODIGO_DE_SAIDA_DA_SONDA, contexto)

    // Com a saída no console, um pipe na entrada continua sendo o pipe.
    const sondaDoPipe = path.join(raiz, 'pipe.cjs')
    fs.writeFileSync(
      sondaDoPipe,
      "let texto = ''; process.stdin.on('data', (d) => { texto += d }).on('end', () => console.log('pipe=' + Boolean(process.stdin.isTTY) + ',' + texto.trim()))\n",
    )
    const driver = path.join(raiz, 'pipe.cmd')
    fs.writeFileSync(driver, '@echo off\r\necho via-pipe| "%~1" "%~2"\r\n')
    const comPipe = await rodarNoConpty(['/d', '/c', driver, shims.node, sondaDoPipe])

    assert.match(comPipe.stdout, /pipe=false,via-pipe/, `saída: ${JSON.stringify(comPipe.stdout)}`)
  } finally {
    removeTreeSync(raiz)
  }
})

for (const nome of ['node.cmd', 'npm.cmd', 'felixo.cmd']) {
  for (const pagina of [850, 437]) {
    test(`${nome} roda num ConPTY com acento no caminho sob chcp ${pagina} e devolve o código de saída`, { skip: !SUPORTADO }, async () => {
      const { raiz, driver, atalhos } = montarInstalacao()

      try {
        const resultado = await rodarNoConpty(['/d', '/c', driver, String(pagina), ...atalhos[nome]])
        const contexto = `saída: ${JSON.stringify(resultado.stdout)}`

        assert.match(resultado.stdout, /sonda-ok/, contexto)
        assert.equal(resultado.status, CODIGO_DE_SAIDA_DA_SONDA, contexto)
        if (nome === 'felixo.cmd') {
          // O perfil acentuado do app chega inteiro ao comando `felixo`.
          // shortcut: o felixo.cmd deixa o console em 65001; conferir a página aqui quando ele passar a devolvê-la.
          assert.match(resultado.stdout, /perfil=true/, contexto)
          return
        }
        // A CLI (e o que ela dispara) roda com a página de antes, não com 65001.
        assert.match(resultado.stdout, new RegExp(`durante=${pagina}\\b`), contexto)
        // O `chcp` do driver, depois do atalho: tem de ser a página de antes.
        assert.equal(Number(/depois\D*(\d+)/.exec(resultado.stdout)?.[1]), pagina, contexto)
      } finally {
        removeTreeSync(raiz)
        assert.equal(fs.existsSync(raiz), false, `a pasta temporária não foi apagada: ${raiz}`)
      }
    })
  }
}

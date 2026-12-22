'use strict'

/**
 * Executa os testes Node. Sem argumentos, descobre os que não dependem de um
 * runner com uma PTY nativa.
 *
 * As integrações de node-pty ficam no comando `test:native`, pois precisam
 * rodar separadamente em Linux, macOS e Windows/ConPTY. Ele passa por aqui com a
 * própria lista de arquivos (e as opções do `node --test`) para ter o mesmo prazo
 * por arquivo e a mesma pasta temporária. Manter a descoberta aqui em Node, em
 * vez de `find`/glob do shell, preserva o mesmo contrato no Windows e nos
 * sistemas POSIX.
 */

const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const {
  criarTemporario,
  descartarTemporario,
  descreverSobras,
} = require('./test-support/temporario-dos-testes.cjs')
const { VARIAVEL, REGISTRO, derrubarArvore } = require('./test-support/prazo-por-arquivo.cjs')

const RAIZES = ['electron', 'scripts']

// Tetos contra teste que nunca termina. O do arquivo é ~5x o mais lento medido
// (63 s numa máquina carregada, 27/11/2026; no CI o maior teste leva 11 s). O da
// suíte fica abaixo do passo `Test` do CI (15 min) e só vale se o próprio runner
// parar, porque cada arquivo já tem o seu. No passo nativo (10 min), um arquivo
// preso ainda cabe: os nove somam 35 s no Windows do CI (22/12/2026).
const PRAZO_ARQUIVO_MS = Number(process.env[VARIAVEL]) || 5 * 60_000
const PRAZO_SUITE_MS = Number(process.env.FELIXO_TEST_TOTAL_TIMEOUT_MS) || 12 * 60_000
// Separa "parado" do 1 de teste que falhou (124 é o do `timeout` do GNU).
const SAIDA_PARADO = 124

function listarTestes(diretorio) {
  const entradas = fs.readdirSync(diretorio, { withFileTypes: true })
  const arquivos = []

  for (const entrada of entradas) {
    const caminho = path.join(diretorio, entrada.name)
    if (entrada.isDirectory()) {
      arquivos.push(...listarTestes(caminho))
      continue
    }

    if (
      entrada.isFile() &&
      entrada.name.endsWith('.test.cjs') &&
      !entrada.name.endsWith('.integration.test.cjs')
    ) {
      arquivos.push(caminho)
    }
  }

  return arquivos
}

/**
 * `NODE_OPTIONS` com as pré-cargas (SQLite sem fsync e prazo por arquivo): vale
 * para o runner, para cada arquivo de teste e para os processos filhos que os
 * testes criam (os testes de vários processos abrem o banco em workers). Barras
 * normais e aspas: o Node lê `\` dentro de aspas como escape, e o caminho do
 * Windows o perderia.
 */
function nodeOptionsComPreCarga(atual) {
  const preCargas = ['sqlite-sem-fsync.cjs', 'prazo-por-arquivo.cjs'].map(
    (nome) => `--require "${path.resolve(__dirname, 'test-support', nome).replace(/\\/g, '/')}"`,
  )
  return [atual, ...preCargas].filter(Boolean).join(' ')
}

// O `node --test` repassa dezenas de opções a cada filho: do comando, só o arquivo interessa.
const soOArquivo = (comando) => /(?:"[^"]+\.test\.cjs"|\S+\.test\.cjs)\s*$/.exec(comando)?.[0] ?? comando

/** Os arquivos ainda vivos (filhos do `node --test`): há quanto tempo e com quanto de CPU. */
function arquivosVivos(pid) {
  const rodar = (comando, args) => execFileSync(comando, args, { encoding: 'utf8', timeout: 30_000 })
  try {
    if (process.platform === 'win32') {
      const consulta = [
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        `Get-CimInstance Win32_Process -Filter 'ParentProcessId=${pid}' | ForEach-Object { '{0:F0}|{1}|{2}' -f ((Get-Date) - $_.CreationDate).TotalSeconds, ($_.KernelModeTime + $_.UserModeTime), $_.CommandLine }`,
      ].join('; ')
      return [...rodar('powershell', ['-NoProfile', '-NonInteractive', '-Command', consulta]).matchAll(/^(\d+)\|(\d+)\|(.*?)\r?$/gm)]
        // A CPU do CIM vem em unidades de 100 ns.
        .map(([, segundos, cpu, linha]) => `vivo há ${segundos} s, CPU ${(cpu / 1e7).toFixed(1)} s: ${soOArquivo(linha)}`)
    }
    return rodar('ps', ['-A', '-ww', '-o', 'ppid=,etime=,time=,args='])
      .split('\n')
      .map((linha) => /^\s*(\d+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(linha))
      .filter((campos) => Number(campos?.[1]) === pid)
      .map(([, , tempo, cpu, linha]) => `vivo há ${tempo}, CPU ${cpu}: ${soOArquivo(linha)}`)
  } catch (erro) {
    return [`não deu para listar os processos: ${erro.message}`]
  }
}

const argumentos = process.argv.slice(2)
const opcoes = argumentos.filter((argumento) => argumento.startsWith('--'))
const pedidos = argumentos.filter((argumento) => !argumento.startsWith('--'))
const testes = pedidos.length
  ? pedidos.map((arquivo) => path.resolve(arquivo))
  : RAIZES.flatMap((raiz) => listarTestes(path.resolve(raiz))).sort()

if (testes.length === 0) {
  console.error('[test] nenhum teste Node unitário foi encontrado')
  process.exitCode = 1
} else {
  // Pasta temporária só desta execução (ver `test-support/temporario-dos-testes.cjs`):
  // o que os testes não limparem some junto com ela, em vez de ficar no sistema.
  const temporario = criarTemporario()
  const registro = path.join(temporario, 'parados.log')
  const filho = spawn(
    process.execPath,
    ['--test', ...opcoes, ...testes.map((arquivo) => path.relative(process.cwd(), arquivo))],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        TEMP: temporario,
        TMP: temporario,
        TMPDIR: temporario,
        NODE_OPTIONS: nodeOptionsComPreCarga(process.env.NODE_OPTIONS),
        [VARIAVEL]: String(PRAZO_ARQUIVO_MS),
        [REGISTRO]: registro,
      },
    },
  )

  let passouDoTeto = false
  const teto = setTimeout(() => {
    passouDoTeto = true
    // Listar antes de encerrar: depois não sobra o que mostrar.
    const vivos = arquivosVivos(filho.pid).join('\n') || 'nenhum: o runner esperava algo que sobrou de um teste'
    console.error(
      `[test] a suíte passou de ${PRAZO_SUITE_MS / 1000} s e foi encerrada, parada (saída ${SAIDA_PARADO}). Ainda vivos:\n${vivos}`,
    )
    derrubarArvore(filho.pid)
  }, PRAZO_SUITE_MS)

  filho.on('error', (erro) => console.error(`[test] não foi possível iniciar o runner: ${erro.message}`))
  filho.on('close', (codigo) => {
    clearTimeout(teto)
    let parados = ''
    try {
      parados = fs.readFileSync(registro, 'utf8')
      fs.unlinkSync(registro) // não é sobra dos testes
    } catch {
      // Sem registro: nenhum arquivo estourou o prazo.
    }
    const sobras = descreverSobras(descartarTemporario(temporario), temporario)
    if (sobras) console.log(sobras)
    if (parados) {
      console.error(`[test] parado, e não só teste que falhou (saída ${SAIDA_PARADO}):\n${parados.trimEnd()}`)
    }

    // Código negativo ou nulo (não iniciou, morto por sinal) também é falha.
    if (parados || passouDoTeto) process.exitCode = SAIDA_PARADO
    else process.exitCode = codigo === 0 || codigo > 0 ? codigo : 1
  })
}

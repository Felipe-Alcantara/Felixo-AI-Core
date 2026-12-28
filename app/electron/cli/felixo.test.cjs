require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { executar, interpretarArgumentos, VERBOS } = require('./felixo.cjs')
const { VALIDADE_MS, criarRepositorioDePedidos } = require('../services/fetch-all/agent-requests.cjs')
const { AJUDA, AVISO_ESCRITA } = require('./agent-command-output.cjs')
const { montarPermissoes } = require('../__fixtures__/agent-permissions.cjs')

const PLANO = {
  total: 2,
  upToDate: [{ path: '/repos/em-dia' }],
  toPull: [{ path: '/repos/atrasado', state: 'NEEDS_PULL', behind: 3, branch: 'main' }],
  toPush: [],
  problems: [],
}

function dependencias(extras = {}) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-cli-'))

  return {
    pasta,
    deps: {
      criarServico: () => ({
        scan: async () => ({ ok: true, plan: PLANO, scanMode: 'completa (1 raiz)' }),
        getState: () => ({ phase: 'idle', busy: false, plan: PLANO, scanMode: 'completa' }),
        ...extras.servico,
      }),
      criarPedidos: () => criarRepositorioDePedidos({ pasta }),
      diretorioAtual: () => '/projeto/atual',
      gravarRelatorio: async () => '/relatorios/fetch-all/2026.md',
      gravarEstado: async () => '',
      lerEstado: async () => null,
      ...extras.deps,
    },
  }
}

test('interpretarArgumentos separa verbo de opção', () => {
  assert.deepEqual(interpretarArgumentos(['fetch-all', 'varrer', '--cache', '--json']), {
    ferramenta: 'fetch-all',
    verbo: 'varrer',
    argumento: '',
    argumento2: '',
    argumento2Fornecido: false,
    restantes: [],
    opcoes: { cache: true, json: true },
  })
})

test('interpretarArgumentos distingue "argumento2 não veio" de "argumento2 veio vazio"', () => {
  assert.equal(
    interpretarArgumentos(['canvas', 'escrever', 'n1']).argumento2Fornecido,
    false,
  )
  assert.equal(
    interpretarArgumentos(['canvas', 'escrever', 'n1', '']).argumento2Fornecido,
    true,
  )
})

test('browser open registra intenções externas e embutidas na fila compartilhada', async () => {
  const { pasta, deps } = dependencias()

  const externo = await executar(['browser', 'open', 'https://example.com'], deps)
  const embutido = await executar(
    ['navegador', 'abrir', 'http://localhost:4173', '--embutido'],
    deps,
  )

  assert.equal(externo.codigo, 0)
  assert.match(externo.saida, /Pedido registrado/)
  assert.match(externo.saida, /Destino: externo/)
  assert.equal(embutido.codigo, 0)
  assert.match(embutido.saida, /Destino: embutido/)

  const pedidos = criarRepositorioDePedidos({ pasta }).listarPendentes({ acao: 'abrir-pagina' })
  assert.equal(pedidos.length, 2)
  const pedidoExterno = pedidos.find((pedido) => pedido.url === 'https://example.com')
  const pedidoEmbutido = pedidos.find((pedido) => pedido.url === 'http://localhost:4173')
  assert.equal(pedidoExterno?.url, 'https://example.com')
  assert.equal(pedidoEmbutido?.modo, 'embutido')
})

test('browser open recusa protocolo que nao e web', async () => {
  const { deps } = dependencias()

  const resultado = await executar(['browser', 'open', 'file:///tmp/segredo'], deps)

  assert.equal(resultado.codigo, 2)
  assert.match(resultado.erro, /URL http/)
})

test('nenhum verbo de escrita existe no comando', () => {
  // A garantia é estrutural: se alguém acrescentar 'pull'/'push'/'commit' à
  // lista, este teste cai antes de o agente conseguir chamar.
  for (const proibido of ['pull', 'push', 'commit', 'executar', 'aplicar']) {
    assert.equal(VERBOS.includes(proibido), false, `verbo de escrita exposto: ${proibido}`)
  }
})

test('verbo desconhecido devolve ajuda e código de erro, nunca uma tentativa', async () => {
  const { deps } = dependencias()

  const resultado = await executar(['fetch-all', 'push'], deps)

  assert.equal(resultado.codigo, 2)
  assert.match(resultado.saida, /felixo fetch-all/)
  assert.match(resultado.saida, /pedir-execucao/)
})

test('sem argumento nenhum, imprime a ajuda com sucesso', async () => {
  const { deps } = dependencias()

  const resultado = await executar([], deps)

  assert.equal(resultado.codigo, 0)
  assert.match(resultado.saida, /varrer/)
})

test('roteia a leitura de contexto sem inicializar o Fetch All', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-context-route-'))
  const nome = 'felixo-context-1-route.txt'
  fs.writeFileSync(path.join(pasta, nome), 'contexto do teste', 'utf8')

  try {
    const resultado = await executar(['contexto', 'ler', nome], {
      contexto: { getContextDir: () => pasta },
      criarServico: () => {
        throw new Error('o Fetch All não deve ser inicializado')
      },
    })

    assert.equal(resultado.codigo, 0)
    assert.equal(resultado.saida, 'contexto do teste')
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true })
  }
})

test('lê contexto mesmo quando o módulo opcional de DevTools não está empacotado', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-context-packaged-'))
  const nome = 'felixo-context-1-packaged.txt'
  fs.writeFileSync(path.join(pasta, nome), 'contexto empacotado', 'utf8')

  const script = `
    const Module = require('node:module')
    const originalLoad = Module._load
    Module._load = function (request, parent, isMain) {
      if (request.includes('scripts/dev-runner.cjs') && parent?.filename?.endsWith('felixo-devtools.cjs')) {
        const error = new Error('simulated missing dev-runner.cjs')
        error.code = 'MODULE_NOT_FOUND'
        throw error
      }
      return originalLoad.call(this, request, parent, isMain)
    }

    const { executar } = require(process.env.FELIXO_CLI)
    executar(['context', 'read', process.env.FELIXO_CONTEXT_NAME], {
      contexto: { getContextDir: () => process.env.FELIXO_CONTEXT_DIR },
    }).then((result) => {
      process.stdout.write(JSON.stringify(result))
    }).catch((error) => {
      process.stderr.write(error.stack || String(error))
      process.exitCode = 1
    })
  `

  try {
    const child = spawnSync(process.execPath, ['-e', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        FELIXO_CLI: path.join(__dirname, 'felixo.cjs'),
        FELIXO_CONTEXT_DIR: pasta,
        FELIXO_CONTEXT_NAME: nome,
      },
    })

    assert.equal(child.status, 0, child.stderr)
    assert.deepEqual(JSON.parse(child.stdout), { saida: 'contexto empacotado', codigo: 0 })
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true })
  }
})

test('varrer imprime o plano, o relatório e o aviso de escrita', async () => {
  let estadoGravado = null
  const { deps } = dependencias({
    deps: {
      gravarEstado: async (resultado) => {
        estadoGravado = resultado
      },
    },
  })

  const resultado = await executar(['fetch-all', 'varrer'], deps)

  assert.equal(resultado.codigo, 0)
  assert.match(resultado.saida, /2 repositório\(s\) analisado\(s\)/)
  assert.match(resultado.saida, /\/repos\/atrasado — Precisa de pull \(3 atrás, main\)/)
  assert.match(resultado.saida, /\/relatorios\/fetch-all\/2026\.md/)
  // O aviso não é decoração: é o que impede o agente de procurar como escrever.
  assert.ok(resultado.saida.includes(AVISO_ESCRITA))
  assert.equal(estadoGravado.plan, PLANO)
})

test('varrer --json entrega o plano cru com o caminho do relatório', async () => {
  const { deps } = dependencias()

  const resultado = await executar(['fetch-all', 'varrer', '--json'], deps)
  const dados = JSON.parse(resultado.saida)

  assert.equal(dados.plan.total, 2)
  assert.equal(dados.reportPath, '/relatorios/fetch-all/2026.md')
})

test('--todos-discos registra a confirmação explícita do escopo amplo', async () => {
  let recebido = null
  const { deps } = dependencias({
    servico: {
      describeScanScope: async () => ({ scopeKey: 'escopo-atual' }),
      scan: async (params) => {
        recebido = params
        return { ok: true, plan: PLANO, scanMode: 'completa (1 raiz)' }
      },
    },
  })

  const resultado = await executar(['fetch-all', 'varrer', '--todos-discos'], deps)

  assert.equal(resultado.codigo, 0)
  assert.deepEqual(recebido, {
    useCache: false,
    confirmUnconfiguredScope: true,
    scopeKey: 'escopo-atual',
  })
})

test('varredura que falha vira mensagem no stderr e código 1', async () => {
  const { deps } = dependencias({
    servico: { scan: async () => ({ ok: false, message: 'Já existe uma passada em andamento.' }) },
  })

  const resultado = await executar(['fetch-all', 'varrer'], deps)

  assert.equal(resultado.codigo, 1)
  assert.equal(resultado.saida, '')
  assert.match(resultado.erro, /passada em andamento/)
})

test('varredura cancelada não grava relatório nem finge que varreu', async () => {
  let gravou = false
  const { deps } = dependencias({
    servico: { scan: async () => ({ ok: true, cancelled: true }) },
    deps: {
      gravarRelatorio: async () => {
        gravou = true
        return ''
      },
    },
  })

  const resultado = await executar(['fetch-all', 'varrer'], deps)

  assert.match(resultado.saida, /cancelada/)
  assert.equal(gravou, false)
})

test('estado mostra o último plano sem varrer de novo', async () => {
  let varreu = false
  const { deps } = dependencias({
    servico: {
      scan: async () => {
        varreu = true
        return { ok: true, plan: PLANO }
      },
    },
  })

  const resultado = await executar(['fetch-all', 'estado'], deps)

  assert.equal(varreu, false)
  assert.match(resultado.saida, /2 repositório\(s\)/)
})

test('estado lê o plano persistido quando o processo do comando é novo', async () => {
  let varreu = false
  const { deps } = dependencias({
    servico: {
      scan: async () => {
        varreu = true
        return { ok: true, plan: PLANO }
      },
      getState: () => ({ phase: 'idle', busy: false, plan: null, scanMode: '' }),
    },
    deps: {
      lerEstado: async () => ({ plan: PLANO, scanMode: 'completa (1 raiz)', scannedAt: 'agora' }),
    },
  })

  const resultado = await executar(['fetch-all', 'estado'], deps)

  assert.equal(varreu, false)
  assert.match(resultado.saida, /2 repositório\(s\)/)
  assert.match(resultado.saida, /completa \(1 raiz\)/)
})

test('dominio: texto curto com vencimento e DNS, --json com os campos, e erro com código', async () => {
  const registrado = {
    ok: true,
    dominio: 'exemplo.com.br',
    situacao: 'registrado',
    estado: ['ativo'],
    venceEm: '2027-04-12T02:54:57Z',
    servidores: ['b.sec.dns.br', 'c.sec.dns.br'],
    dnssec: true,
    zona: 'Registro.br',
  }
  const nomes = []
  const { deps } = dependencias({
    deps: {
      agora: () => Date.parse('2027-03-13T12:00:00Z'),
      consultarDominio: async (nome) => {
        nomes.push(nome)
        return registrado
      },
    },
  })

  const texto = await executar(['dominio', 'exemplo.com.br'], deps)
  assert.equal(texto.codigo, 0)
  assert.match(texto.saida, /Vence em 12\/04\/2027 \(faltam 30 dia/)
  assert.match(texto.saida, /DNS: no próprio Registro\.br \(b\.sec\.dns\.br, c\.sec\.dns\.br\), com DNSSEC/)
  assert.deepEqual(JSON.parse((await executar(['dominio', 'exemplo.com.br', '--json'], deps)).saida), registrado)
  assert.deepEqual(nomes, ['exemplo.com.br', 'exemplo.com.br'])

  const livre = await executar(['dominio', 'exemplo.com.br'], {
    consultarDominio: async () => ({ ok: true, dominio: 'exemplo.com.br', situacao: 'nao-registrado' }),
  })
  assert.match(livre.saida, /ninguém registrou ainda[\s\S]*não garante[\s\S]*https:\/\/registro\.br/)

  // Com a consulta de verdade: o nome inválido é recusado antes de qualquer rede.
  const longo = await executar(['dominio', `${'a'.repeat(27)}.com.br`], {})
  assert.deepEqual([longo.codigo, longo.saida], [2, ''])
  assert.match(longo.erro, /27 caracteres.*de 2 a 26/)
  assert.equal((await executar(['dominio'], {})).codigo, 2)
  const fora = await executar(['dominio', 'x.com.br'], { consultarDominio: async () => ({ ok: false, message: 'sem internet' }) })
  assert.deepEqual([fora.codigo, fora.erro], [1, 'sem internet'])
})

test('pedir-execucao só registra o pedido — nada é executado', async () => {
  const { pasta, deps } = dependencias({
    servico: {
      execute: () => {
        throw new Error('o comando não pode executar nada')
      },
    },
  })

  const resultado = await executar(['fetch-all', 'pedir-execucao'], deps)

  assert.equal(resultado.codigo, 0)
  assert.match(resultado.saida, /Pedido registrado/)
  assert.match(resultado.saida, /esperando confirmação/)

  const pendentes = criarRepositorioDePedidos({ pasta }).listarPendentes()
  assert.equal(pendentes.length, 1)
  assert.equal(pendentes[0].estado, 'pendente')
  assert.equal(pendentes[0].comCommit, false)
  assert.equal(pendentes[0].origem, '/projeto/atual')
})

test('--com-commit entra no pedido, mas continua sendo só um pedido', async () => {
  const { pasta, deps } = dependencias()

  await executar(['fetch-all', 'pedir-execucao', '--com-commit'], deps)

  const [pedido] = criarRepositorioDePedidos({ pasta }).listarPendentes()
  assert.equal(pedido.comCommit, true)
  assert.equal(pedido.estado, 'pendente')
})

test('ver-pedido conta o desfecho de um pedido já resolvido', async () => {
  const { pasta, deps } = dependencias()
  await executar(['fetch-all', 'pedir-execucao'], deps)
  const repositorio = criarRepositorioDePedidos({ pasta })
  const [pedido] = repositorio.listarPendentes()
  repositorio.resolver(pedido.id, { aceito: true, resultado: { ok: true } })

  const resultado = await executar(['fetch-all', 'ver-pedido', pedido.id], deps)

  assert.match(resultado.saida, /aceito/)
  assert.match(resultado.saida, /executado pelo app/)
})

test('ver-pedido sem id conhecido falha em vez de inventar', async () => {
  const { deps } = dependencias()

  const resultado = await executar(['fetch-all', 'ver-pedido', 'nao-existe'], deps)

  assert.equal(resultado.codigo, 1)
  assert.match(resultado.erro, /não encontrado/)
})

test('canvas listar registra o pedido e, quando o app resolve durante a espera, imprime os elementos', async () => {
  const { pasta, deps } = dependencias()
  let resolveuUmaVez = false
  // Simula o app processando a fila em segundo plano: na primeira "espera",
  // resolve o pedido de listagem que "canvas listar" acabou de registrar.
  const esperar = async () => {
    if (resolveuUmaVez) return
    resolveuUmaVez = true
    const repositorio = criarRepositorioDePedidos({ pasta })
    const [pedido] = repositorio.listarPendentes({ acao: 'canvas-listar' })
    if (pedido) {
      repositorio.resolver(pedido.id, {
        aceito: true,
        resultado: { ok: true, elementos: [{ id: 't1', type: 'terminal', label: 'Shell', leituraSuportada: true }] },
      })
    }
  }

  const resultado = await executar(['canvas', 'listar'], { ...deps, esperar })

  assert.equal(resultado.codigo, 0)
  assert.match(resultado.saida, /t1/)
  assert.match(resultado.saida, /terminal/)
})

test('canvas ler exige o id do elemento', async () => {
  const { deps } = dependencias()
  const resultado = await executar(['canvas', 'ler'], deps)
  assert.equal(resultado.codigo, 2)
  assert.match(resultado.erro, /Informe o id/)
})

test('canvas ler: quando o app resolve com sucesso, imprime o conteúdo com código 0', async () => {
  const { pasta, deps } = dependencias()
  const esperar = (() => {
    let chamado = false
    return async () => {
      if (chamado) return
      chamado = true
      const repositorio = criarRepositorioDePedidos({ pasta })
      const [pedido] = repositorio.listarPendentes({ acao: 'canvas-ler' })
      if (pedido) {
        repositorio.resolver(pedido.id, {
          aceito: true,
          resultado: { ok: true, id: 't1', type: 'terminal', label: 'Shell', content: 'saída do terminal' },
        })
      }
    }
  })()

  const resultado = await executar(['canvas', 'ler', 't1'], { ...deps, esperar })

  assert.equal(resultado.codigo, 0)
  assert.match(resultado.saida, /saída do terminal/)
})

test('canvas ler: quando o app resolve com falha (ex.: id inexistente), código 1 mas não é um erro de uso', async () => {
  const { pasta, deps } = dependencias()
  const esperar = (() => {
    let chamado = false
    return async () => {
      if (chamado) return
      chamado = true
      const repositorio = criarRepositorioDePedidos({ pasta })
      const [pedido] = repositorio.listarPendentes({ acao: 'canvas-ler' })
      if (pedido) {
        repositorio.resolver(pedido.id, { aceito: true, resultado: { ok: false, id: 'x', message: 'Nenhum elemento com id "x" neste canvas.' } })
      }
    }
  })()

  const resultado = await executar(['canvas', 'ler', 'x'], { ...deps, esperar })

  assert.equal(resultado.codigo, 1)
  assert.match(resultado.saida, /Nenhum elemento com id/)
})

test('canvas listar: sem o app responder, avisa o timeout e diz como conferir depois', async () => {
  const { deps } = dependencias()
  const resultado = await executar(['canvas', 'listar'], { ...deps, esperar: async () => {} })

  assert.equal(resultado.codigo, 1)
  assert.match(resultado.saida, /não respondeu a tempo/)
  assert.match(resultado.saida, /canvas ver-pedido/)
})

test('canvas ver-pedido mostra o desfecho de um pedido de leitura já resolvido', async () => {
  const { pasta, deps } = dependencias()
  await executar(['canvas', 'listar'], { ...deps, esperar: async () => {} })
  const repositorio = criarRepositorioDePedidos({ pasta })
  const [pedido] = repositorio.listarPendentes({ acao: 'canvas-listar' })
  repositorio.resolver(pedido.id, { aceito: true, resultado: { ok: true, elementos: [] } })

  const resultado = await executar(['canvas', 'ver-pedido', pedido.id], deps)

  assert.match(resultado.saida, /aceito/)
})

test('canvas escrever exige id e conteúdo', async () => {
  const { deps } = dependencias()

  const semId = await executar(['canvas', 'escrever'], deps)
  assert.equal(semId.codigo, 2)
  assert.match(semId.erro, /Informe o id/)

  const semConteudo = await executar(['canvas', 'escrever', 'n1'], deps)
  assert.equal(semConteudo.codigo, 2)
  assert.match(semConteudo.erro, /conteúdo/)
})

test('canvas escrever: registra o pedido e devolve na hora, sem esperar confirmação humana', async () => {
  const { pasta, deps } = dependencias()
  const resultado = await executar(['canvas', 'escrever', 'n1', 'texto novo da nota'], deps)

  assert.equal(resultado.codigo, 0)
  assert.match(resultado.saida, /Pedido registrado/)
  assert.match(resultado.saida, /canvas ver-pedido/)

  const repositorio = criarRepositorioDePedidos({ pasta })
  const [pedido] = repositorio.listarPendentes({ acao: 'canvas-escrever' })
  assert.equal(pedido.idDoElemento, 'n1')
  assert.equal(pedido.conteudo, 'texto novo da nota')
  assert.equal(pedido.estado, 'pendente')
})

test('canvas escrever aceita conteúdo vazio (limpar a nota) desde que a opção venha explícita', async () => {
  const { pasta, deps } = dependencias()
  const resultado = await executar(['canvas', 'escrever', 'n1', ''], deps)

  assert.equal(resultado.codigo, 0)
  const repositorio = criarRepositorioDePedidos({ pasta })
  const [pedido] = repositorio.listarPendentes({ acao: 'canvas-escrever' })
  assert.equal(pedido.conteudo, '')
})

// `esperar` falso que resolve o pedido de espera como o app faria.
function responderEspera(pasta, resultado) {
  return async () => {
    const repositorio = criarRepositorioDePedidos({ pasta })
    const [pedido] = repositorio.listarPendentes({ acao: 'canvas-esperar' })
    if (pedido) repositorio.resolver(pedido.id, { aceito: true, resultado })
  }
}

test('canvas esperar: registra condição e prazos; 0 = atingida, 2 = ainda não, 1 = erro do app', async () => {
  const casos = [
    [{ ok: true, atingida: true, motivo: 'sem saída há 31 s' }, 0, /Condição atingida: sem saída há 31 s/],
    [{ ok: true, atingida: false, motivo: 'o terminal continua imprimindo' }, 2, /Ainda não.*de novo/s],
    [{ ok: false, message: 'Só dá para esperar por um terminal.' }, 1, /Só dá para esperar/],
  ]
  for (const [resultado, codigo, texto] of casos) {
    const { pasta, deps } = dependencias()
    const saida = await executar(['canvas', 'esperar', 't2', '--ate=ocioso'], { ...deps, esperar: responderEspera(pasta, resultado) })
    assert.equal(saida.codigo, codigo)
    assert.match(saida.saida || saida.erro, texto)
  }

  const { pasta, deps } = dependencias()
  await executar(['canvas', 'esperar', 't2', '--ate=texto:TESTES=OK', '--ociosidade=2m', '--timeout=1s'], { ...deps, esperar: async () => {} })
  const [pedido] = criarRepositorioDePedidos({ pasta }).listarPendentes({ acao: 'canvas-esperar' })
  assert.deepEqual(
    [pedido.condicao, pedido.padrao, pedido.ociosidadeMs, pedido.timeoutMs],
    ['texto', 'TESTES=OK', 120_000, 1000],
  )
})

test('canvas esperar: sem prazo informado o padrão cabe nos 2 min do shell, e uso errado sai com 1 (2 é "ainda não")', async () => {
  const { pasta, deps } = dependencias()
  for (const argumentos of [
    ['canvas', 'esperar'],
    ['canvas', 'esperar', 't2'],
    ['canvas', 'esperar', 't2', '--ate=dormindo'],
    ['canvas', 'esperar', 't2', '--ate=texto:('],
    ['canvas', 'esperar', 't2', '--ate=ocioso', '--timeout=1h'],
    ['canvas', 'esperar', 't2', '--ate=ocioso', '--timeout', '30s'],
  ]) {
    const saida = await executar(argumentos, { ...deps, esperar: async () => {} })
    assert.equal(saida.codigo, 1, argumentos.join(' '))
    assert.ok(saida.erro, argumentos.join(' '))
  }
  const repositorio = criarRepositorioDePedidos({ pasta })
  assert.deepEqual(repositorio.listarPendentes(), [])

  await executar(['canvas', 'esperar', 't2', '--ate=saiu'], { ...deps, esperar: async () => {} })
  assert.equal(repositorio.listarPendentes()[0].timeoutMs, 90_000)
})

test('canvas enviar: deixa o pedido pendente com a origem, sem digitar nada', async () => {
  const { pasta, deps } = dependencias()
  const resultado = await executar(['canvas', 'enviar', 't2', 'rode os testes', '--sem-enter'], {
    ...deps,
    terminalId: 'canvas:t1',
    esperar: async () => {},
  })

  assert.equal(resultado.codigo, 0)
  assert.match(resultado.saida, /Nada é digitado antes de a pessoa confirmar/)
  const [pedido] = criarRepositorioDePedidos({ pasta }).listarPendentes({ acao: 'canvas-enviar' })
  assert.deepEqual(
    [pedido.idDoElemento, pedido.texto, pedido.semEnter, pedido.origemTerminalId],
    ['t2', 'rode os testes', true, 'canvas:t1'],
  )
})

test('canvas enviar: controle, texto sem aspas ou fora do canvas são recusados com mensagem clara', async () => {
  const { pasta, deps } = dependencias()
  const enviar = (argumentos, terminalId = 'canvas:t1') =>
    executar(['canvas', 'enviar', ...argumentos], { ...deps, terminalId, esperar: async () => {} })
  const ESC = String.fromCharCode(27)
  const casos = [
    [await enviar(['t2', `limpa${ESC}[2J`]), /controle ou invisíveis/],
    [await enviar(['t2', 'a\tb']), /controle ou invisíveis/],
    [await enviar(['t2', 'rm -rf \r']), /controle ou invisíveis/],
    // Sobreposição de direção: a pessoa leria uma coisa e o agente receberia outra.
    [await enviar(['t2', `abc${String.fromCodePoint(0x202e)}def`]), /controle ou invisíveis/],
    [await enviar(['t2', 'rode', 'os', 'testes']), /entre aspas/],
    [await enviar(['t2', '']), /Informe o texto/],
    [await enviar(['t2', 'oi'], ''), /dentro de um terminal do canvas/],
  ]
  for (const [resultado, mensagem] of casos) {
    assert.equal(resultado.codigo, 2)
    assert.match(resultado.erro, mensagem)
  }
  assert.deepEqual(criarRepositorioDePedidos({ pasta }).listarPendentes(), [])
})

test('canvas enviar --arquivo: várias linhas chegam inteiras, sem o BOM do PowerShell', async () => {
  const { pasta, deps } = dependencias()
  fs.writeFileSync(path.join(pasta, 'instrucoes.txt'), `${String.fromCharCode(0xfeff)}primeira\r\n  segunda\r\n`, 'utf8')

  const resultado = await executar(['canvas', 'enviar', 't2', '--arquivo=instrucoes.txt'], {
    ...deps,
    diretorioAtual: () => pasta,
    terminalId: 'canvas:t1',
    esperar: async () => {},
  })

  assert.equal(resultado.codigo, 0)
  const [pedido] = criarRepositorioDePedidos({ pasta }).listarPendentes({ acao: 'canvas-enviar' })
  assert.equal(pedido.texto, 'primeira\n  segunda')
})

test('canvas enviar: recusa imediata do app sai com 1 e ver-pedido diz quem recusou e se foi digitado', async () => {
  const { pasta, deps } = dependencias()
  const repositorio = criarRepositorioDePedidos({ pasta })
  const recusar = async () => {
    const [pedido] = repositorio.listarPendentes({ acao: 'canvas-enviar' })
    if (pedido) repositorio.resolver(pedido.id, { aceito: false, resultado: { ok: false, recusadoPor: 'app', message: 'Laço cortado.' } })
  }
  const recusado = await executar(['canvas', 'enviar', 't2', 'oi'], { ...deps, terminalId: 'canvas:t1', esperar: recusar })
  assert.equal(recusado.codigo, 1)
  assert.match(recusado.erro, /Laço cortado/)

  const aceito = repositorio.registrar('canvas-enviar', { idDoElemento: 't2', texto: 'oi', origemTerminalId: 'canvas:t1' })
  repositorio.resolver(aceito.id, { aceito: true, resultado: { ok: true, entregue: true } })
  const visto = await executar(['canvas', 'ver-pedido', aceito.id], deps)
  assert.match(visto.saida, /confirmado e digitado/)
})

function responderPergunta(pasta, resposta) {
  let feito = false
  return async () => {
    if (feito) return
    feito = true
    const repositorio = criarRepositorioDePedidos({ pasta })
    const [pedido] = repositorio.listarPendentes({ acao: 'perguntar' })
    if (pedido) repositorio.resolver(pedido.id, resposta(pedido))
  }
}

test('perguntar: exige a pergunta', async () => {
  const { deps } = dependencias()
  const resultado = await executar(['perguntar'], deps)
  assert.equal(resultado.codigo, 2)
  assert.match(resultado.erro, /Informe a pergunta/)
})

test('perguntar: valida de 2 a 4 opções antes de registrar qualquer pedido', async () => {
  const { pasta, deps } = dependencias()
  const resultado = await executar(['perguntar', 'Qual?', 'só uma'], deps)
  assert.equal(resultado.codigo, 2)
  assert.match(resultado.erro, /2 a 4 opções/)
  assert.deepEqual(criarRepositorioDePedidos({ pasta }).listarPendentes(), [])
})

test('perguntar: bloqueia até a resposta e imprime só o texto da opção escolhida', async () => {
  const { pasta, deps } = dependencias()
  const esperar = responderPergunta(pasta, (pedido) => ({
    aceito: true,
    resultado: { ok: true, indice: 1, label: pedido.opcoes[1].label },
  }))
  const resultado = await executar(['perguntar', 'Qual banco?', 'SQLite', 'Postgres'], { ...deps, esperar })
  assert.equal(resultado.codigo, 0)
  assert.equal(resultado.saida, 'Postgres')
})

test('perguntar --json devolve o resultado estruturado', async () => {
  const { pasta, deps } = dependencias()
  const esperar = responderPergunta(pasta, () => ({ aceito: true, resultado: { ok: true, indice: 0, label: 'SQLite' } }))
  const resultado = await executar(['perguntar', 'Qual?', 'SQLite', 'Postgres', '--json'], { ...deps, esperar })
  assert.deepEqual(JSON.parse(resultado.saida), { ok: true, indice: 0, label: 'SQLite' })
})

test('perguntar: pergunta dispensada sai com código 3 e sem inventar uma escolha', async () => {
  const { pasta, deps } = dependencias()
  const esperar = responderPergunta(pasta, () => ({ aceito: false }))
  const resultado = await executar(['perguntar', 'Qual?', 'a', 'b'], { ...deps, esperar })
  assert.equal(resultado.codigo, 3)
  assert.match(resultado.saida, /dispensou/)
})

test('perguntar: sem resposta no prazo, avisa e diz como conferir depois', async () => {
  const { deps } = dependencias()
  const resultado = await executar(['perguntar', 'Qual?', 'a', 'b'], { ...deps, esperar: async () => {}, esperaMaximaMs: 1000 })
  assert.equal(resultado.codigo, 1)
  assert.match(resultado.saida, /ninguém respondeu ainda/)
  assert.match(resultado.saida, /Rode o mesmo comando de novo/)
  assert.match(resultado.saida, /canvas ver-pedido/)
})

test('browser open --embedded --profile=Nome registra o perfil no pedido', async () => {
  const { pasta, deps } = dependencias()
  const resultado = await executar(['browser', 'open', 'https://example.com', '--embedded', '--profile=Trabalho'], deps)

  assert.equal(resultado.codigo, 0)
  assert.match(resultado.saida, /Perfil: Trabalho/)
  const [pedido] = criarRepositorioDePedidos({ pasta }).listarPendentes({ acao: 'abrir-pagina' })
  assert.equal(pedido.perfil, 'Trabalho')
  assert.equal(pedido.modo, 'embutido')
})

test('--perfil= é aceito como sinônimo e nomes com espaço funcionam entre aspas', async () => {
  const { pasta, deps } = dependencias()
  await executar(['navegador', 'abrir', 'https://example.com', '--embutido', '--perfil=Conta Pessoal'], deps)
  const [pedido] = criarRepositorioDePedidos({ pasta }).listarPendentes({ acao: 'abrir-pagina' })
  assert.equal(pedido.perfil, 'Conta Pessoal')
})

test('--profile sem valor, ou perfil sem --embedded, é erro de uso e não registra pedido', async () => {
  const { pasta, deps } = dependencias()
  const semValor = await executar(['browser', 'open', 'https://example.com', '--embedded', '--profile'], deps)
  assert.equal(semValor.codigo, 2)
  assert.match(semValor.erro, /--profile=<nome>/)

  const externo = await executar(['browser', 'open', 'https://example.com', '--profile=Trabalho'], deps)
  assert.equal(externo.codigo, 2)
  assert.match(externo.erro, /--embedded/)
  assert.deepEqual(criarRepositorioDePedidos({ pasta }).listarPendentes(), [])
})

test('browser status diz quem recusou: a pessoa, ou o app com o motivo', async () => {
  const { pasta, deps } = dependencias()
  const repositorio = criarRepositorioDePedidos({ pasta })
  const recusar = (resultado) => {
    const pedido = repositorio.registrar('abrir-pagina', { url: 'https://example.com' })
    repositorio.resolver(pedido.id, { aceito: false, resultado: { ok: false, ...resultado } })
    return pedido.id
  }
  const status = async (id) => (await executar(['browser', 'status', id], deps)).saida

  const pessoa = await status(recusar({ recusadoPor: 'pessoa', message: 'A pessoa recusou abrir a pagina.' }))
  assert.match(pessoa, /estado: recusado \(recusado pela pessoa\)/)

  const app = await status(recusar({ recusadoPor: 'app', message: 'A URL do pedido nao e http:// ou https://.' }))
  assert.match(app, /estado: recusado \(recusado pelo app: A URL do pedido nao e http:\/\/ ou https:\/\/\.\)/)
  assert.doesNotMatch(app, /pela pessoa/)

  const expirou = await status(recusar({ recusadoPor: 'app', expirou: true, message: 'O pedido expirou sem resposta da pessoa.' }))
  assert.match(expirou, /estado: recusado \(expirou: ninguém respondeu em 1 h\)/)

  // Recusa gravada antes de `recusadoPor` existir: o texto de sempre, com o motivo.
  const antiga = await status(recusar({ message: 'navegador indisponível' }))
  assert.match(antiga, /estado: recusado \(não abriu\)/)
  assert.match(antiga, /motivo: navegador indisponível/)
})

test('browser status de um pendente vencido diz que expirou, mesmo com o app fechado', async () => {
  const { pasta, deps } = dependencias()
  const agora = Date.parse('2026-09-29T12:00:00.000Z')
  const pedido = criarRepositorioDePedidos({ pasta, agora: () => agora - VALIDADE_MS })
    .registrar('abrir-pagina', { url: 'https://example.com' })

  const vencido = await executar(['browser', 'status', pedido.id], { ...deps, agora: () => agora })
  assert.match(vencido.saida, /estado: pendente \(expirou: ninguém respondeu em 1 h; o app não mostra mais/)

  const aindaVale = await executar(['browser', 'status', pedido.id], { ...deps, agora: () => agora - 1000 })
  assert.match(aindaVale.saida, /estado: pendente \(esperando a pessoa escolher/)
})

test('a ajuda do browser diz que só a recusa da pessoa é resposta dela e quando o pedido expira', () => {
  assert.match(AJUDA, /Só "recusado\s+pela pessoa"/)
  assert.match(AJUDA, /não\s+repita o pedido sem ela pedir/)
  assert.match(AJUDA, /"recusado pelo app" \(recusadoPor "app"\)\s+traz o motivo/)
  assert.match(AJUDA, /expira em 1 h sem resposta/)
})

test('browser network registra o pedido de rede com o filtro e recusa filtro mal escrito', async () => {
  const { pasta, deps } = dependencias()
  const semEspera = { ...deps, esperar: async () => {}, esperaMaximaMs: 0 }

  await executar(['browser', 'network', 'web-1', '--url=/api', '--method=post', '--status=4xx'], semEspera)
  const [pedido] = criarRepositorioDePedidos({ pasta }).listarPendentes({ acao: 'pagina-inspecionar' })
  assert.equal(pedido.tipo, 'rede')
  assert.deepEqual(pedido.filtro, { url: '/api', metodo: 'post', status: '4xx' })

  for (const opcao of ['--url', '--status=abc', '--metodo=a b']) {
    const recusado = await executar(['browser', 'network', 'web-1', opcao], semEspera)
    assert.equal(recusado.codigo, 2, opcao)
  }
})

test('flags booleanas de sempre continuam booleanas (--json, --cache)', () => {
  const { opcoes } = interpretarArgumentos(['fetch-all', 'varrer', '--cache', '--json', '--profile=X'])
  assert.equal(opcoes.cache, true)
  assert.equal(opcoes.json, true)
  assert.equal(opcoes.profile, 'X')
})

function responderInspecao(pasta, resposta) {
  return async () => {
    const repositorio = criarRepositorioDePedidos({ pasta })
    const [pedido] = repositorio.listarPendentes({ acao: 'pagina-inspecionar' })
    if (pedido) repositorio.resolver(pedido.id, resposta(pedido))
  }
}

test('browser capture/read: registram o pedido, bloqueiam até a pessoa e imprimem o resultado', async () => {
  const { pasta, deps } = dependencias()
  const captura = await executar(['browser', 'capture', 'w1'], {
    ...deps,
    esperar: responderInspecao(pasta, () => ({
      aceito: true,
      resultado: {
        ok: true,
        tipo: 'captura',
        url: 'https://example.com/',
        arquivo: '/c/1.png',
        imagem: { largura: 1600, altura: 1000 },
        viewport: { largura: 800, altura: 500, devicePixelRatio: 2 },
      },
    })),
  })
  assert.equal(captura.codigo, 0)
  assert.match(captura.saida, /Captura: \/c\/1\.png/)
  assert.match(captura.saida, /devicePixelRatio 2/)
  assert.match(captura.saida, /divida o ponto medido na imagem por 2\./)

  const dom = await executar(['navegador', 'ler', 'w1'], {
    ...deps,
    esperar: responderInspecao(pasta, () => ({
      aceito: true,
      resultado: {
        ok: true,
        tipo: 'dom',
        url: 'https://example.com/',
        titulo: 'Exemplo',
        viewport: { largura: 800, altura: 500, devicePixelRatio: 1, rolagemX: 0, rolagemY: 0 },
        elementos: [{ tag: 'button', papel: '', nome: 'Salvar', retangulo: { x: 10, y: 20, largura: 80, altura: 30 } }],
        texto: 'Olá',
      },
    })),
  })
  assert.equal(dom.codigo, 0)
  assert.match(dom.saida, /\[10,20,80,30\] button "Salvar"/)
})

test('browser capture: recusa da pessoa dá código 3, sem repetir o pedido', async () => {
  const { pasta, deps } = dependencias()
  const resultado = await executar(['browser', 'capture', 'w1'], {
    ...deps,
    esperar: responderInspecao(pasta, () => ({ aceito: false, resultado: { ok: false, recusadoPor: 'pessoa' } })),
  })
  assert.equal(resultado.codigo, 3)
  assert.match(resultado.saida, /A pessoa recusou/)
  assert.equal(criarRepositorioDePedidos({ pasta }).listarPendentes({ acao: 'pagina-inspecionar' }).length, 0)
})

test('browser capture: sem resposta a tempo devolve o id e código 1; sem id é erro de uso', async () => {
  const { deps } = dependencias()
  const semResposta = await executar(['browser', 'read', 'w1'], { ...deps, esperar: async () => {}, esperaMaximaMs: 0 })
  assert.equal(semResposta.codigo, 1)
  assert.match(semResposta.saida, /browser status/)

  const semId = await executar(['browser', 'capture'], deps)
  assert.equal(semId.codigo, 2)
})

test('browser click/type: registram o pedido de ação, esperam o desfecho e nunca imprimem o texto digitado', async () => {
  const { pasta, deps } = dependencias()
  const responder = (resultado) => async () => {
    const repositorio = criarRepositorioDePedidos({ pasta })
    const [pedido] = repositorio.listarPendentes({ acao: 'pagina-agir' })
    if (pedido) repositorio.resolver(pedido.id, { aceito: true, resultado })
  }
  const clique = await executar(['browser', 'click', 'w1', '10', '20'], {
    ...deps,
    esperar: responder({ ok: true, tipo: 'clicar', x: 10, y: 20, url: 'https://example.com/' }),
  })
  assert.equal(clique.codigo, 0)
  assert.match(clique.saida, /Clique em \(10,20\)/)

  const digitado = await executar(['navegador', 'digitar', 'w1', 'minha-senha'], {
    ...deps,
    esperar: responder({ ok: true, tipo: 'digitar', caracteres: 11, campoSensivel: 'senha', url: 'https://example.com/' }),
  })
  assert.equal(digitado.codigo, 0)
  assert.match(digitado.saida, /11 caractere\(s\) digitado\(s\) \(campo senha/)
  assert.doesNotMatch(digitado.saida, /minha-senha/)

  const ruim = await executar(['browser', 'click', 'w1', 'abc', '2'], deps)
  assert.equal(ruim.codigo, 2)
  const semTexto = await executar(['browser', 'type', 'w1'], deps)
  assert.equal(semTexto.codigo, 2)
})

test('canvas abrir-agentes: sem tasks é erro e nada é registrado', async () => {
  const { pasta, deps } = dependencias()
  const resultado = await executar(['canvas', 'abrir-agentes'], deps)

  assert.equal(resultado.codigo, 2)
  assert.match(resultado.erro, /Informe as tasks/)
  assert.deepEqual(criarRepositorioDePedidos({ pasta }).listarPendentes({ acao: 'abrir-agentes' }), [])
})

test('canvas abrir-agentes: registra o lote pendente e devolve na hora, sem abrir nada', async () => {
  const { pasta, deps } = dependencias()
  const resultado = await executar(['canvas', 'abrir-agentes', 'Task A', 'Task B\ncontexto da B', 'Task C'], deps)

  assert.equal(resultado.codigo, 0)
  assert.match(resultado.saida, /Pedido registrado/)
  assert.match(resultado.saida, /Tasks: 3/)
  assert.match(resultado.saida, /A pessoa aceita ou recusa/)
  assert.match(resultado.saida, /canvas ver-pedido/)

  const [pedido] = criarRepositorioDePedidos({ pasta }).listarPendentes({ acao: 'abrir-agentes' })
  assert.equal(pedido.estado, 'pendente')
  assert.deepEqual(pedido.tarefas, [
    { titulo: 'Task A' },
    { titulo: 'Task B', contexto: 'contexto da B' },
    { titulo: 'Task C' },
  ])
})

test('canvas abrir-agentes: lote acima do máximo é recusado com a mensagem do repositório', async () => {
  const { deps } = dependencias()
  const tasks = Array.from({ length: 21 }, (_, indice) => `t${indice}`)
  const resultado = await executar(['canvas', 'abrir-agentes', ...tasks], deps)

  assert.equal(resultado.codigo, 2)
  assert.match(resultado.erro, /Lote grande demais/)
})

// No Windows o `felixo` é um .cmd, que corta o comando na primeira quebra de linha de um argumento.
test('canvas abrir-agentes --arquivo: o exemplo da skill registra todas as tasks, com contexto de várias linhas', async () => {
  const origem = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-tasks-'))
  const { pasta, deps } = dependencias({ deps: { diretorioAtual: () => origem } })
  const skill = fs.readFileSync(path.join(__dirname, '../../resources/skills/abrir-agentes-por-task/SKILL.md'), 'utf8')
  const exemplo = skill.match(/```json\r?\n([\s\S]*?)```/)[1]
  // Com BOM, como o PowerShell 5.1 grava.
  fs.writeFileSync(path.join(origem, 'tasks.json'), String.fromCharCode(0xfeff) + exemplo)

  const resultado = await executar(['canvas', 'abrir-agentes', '--arquivo=tasks.json'], deps)

  assert.equal(resultado.codigo, 0, resultado.erro)
  assert.match(resultado.saida, /Tasks: 3/)
  const [pedido] = criarRepositorioDePedidos({ pasta }).listarPendentes({ acao: 'abrir-agentes' })
  assert.deepEqual(pedido.tarefas, JSON.parse(exemplo))
  assert.match(pedido.tarefas[0].contexto, /\n/)
})

test('canvas abrir-agentes --arquivo: uso ou arquivo errado é erro e nada é registrado', async () => {
  const origem = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-tasks-'))
  const { pasta, deps } = dependencias({ deps: { diretorioAtual: () => origem } })
  fs.writeFileSync(path.join(origem, 'objeto.json'), '{"titulo":"x"}')
  fs.writeFileSync(path.join(origem, 'quebrado.json'), '[{')

  for (const [argumentos, mensagem] of [
    // Com espaço, o caminho viraria uma task.
    [['--arquivo', 'objeto.json'], /com "="/],
    [['--arquivo=objeto.json', 'Task solta'], /não os dois/],
    [['--arquivo=nao-existe.json'], /Não consegui ler o arquivo/],
    [['--arquivo=quebrado.json'], /lista JSON/],
    [['--arquivo=objeto.json'], /lista JSON/],
  ]) {
    const resultado = await executar(['canvas', 'abrir-agentes', ...argumentos], deps)
    assert.equal(resultado.codigo, 2, argumentos.join(' '))
    assert.match(resultado.erro, mensagem)
  }
  assert.deepEqual(criarRepositorioDePedidos({ pasta }).listarPendentes({ acao: 'abrir-agentes' }), [])
})

test('canvas ver-pedido de agentes diz quantos abriram e quais o app recusou pelos tetos', async () => {
  const { pasta, deps } = dependencias()
  await executar(['canvas', 'abrir-agentes', 'Task A', 'Task B', 'Task C', 'Task D'], deps)
  const repositorio = criarRepositorioDePedidos({ pasta })
  const [pedido] = repositorio.listarPendentes({ acao: 'abrir-agentes' })

  assert.match((await executar(['canvas', 'ver-pedido', pedido.id], deps)).saida, /esperando a pessoa aceitar/)

  repositorio.resolver(pedido.id, {
    aceito: true,
    resultado: {
      ok: true,
      abertas: 3,
      recusadas: [{ titulo: 'Task D', motivo: 'Teto "Agentes por rodada" (3) atingido.' }],
    },
  })
  const saida = (await executar(['canvas', 'ver-pedido', pedido.id], deps)).saida

  assert.match(saida, /aceito: 3 agente\(s\) aberto\(s\)/)
  assert.match(saida, /recusada: Task D — Teto "Agentes por rodada" \(3\) atingido\./)
})

function responderGithub(pasta, resposta) {
  let feito = false
  return async () => {
    if (feito) return
    feito = true
    const repositorio = criarRepositorioDePedidos({ pasta })
    const [pedido] = repositorio.listarPendentes({ acao: 'github-comando' })
    if (pedido) repositorio.resolver(pedido.id, resposta(pedido))
  }
}

const PEDIR = ['github', 'pedir', '--conta', 'felipe-trabalho', '--motivo', 'push no cliente', '--']

test('github pedir: registra o comando intacto (--force incluso) com pasta e terminal, e devolve a saída e o código do comando', async () => {
  const { pasta, deps } = dependencias()
  const esperar = responderGithub(pasta, () => ({ aceito: true, resultado: { ok: false, exitCode: 128, stdout: 'saida', stderr: 'fatal: x' } }))
  const resultado = await executar([...PEDIR, 'git', 'push', '--force', 'origin', 'main'], { ...deps, esperar, terminalId: 'term-1' })

  assert.equal(resultado.codigo, 128)
  assert.equal(resultado.saida, 'saida')
  assert.equal(resultado.erro, 'fatal: x')
  const [pedido] = criarRepositorioDePedidos({ pasta }).listarPendentes({ acao: 'github-comando', incluirVencidos: true })
  assert.equal(pedido, undefined) // já resolvido
  const arquivo = fs.readdirSync(pasta).map((nome) => JSON.parse(fs.readFileSync(path.join(pasta, nome), 'utf8')))[0]
  assert.deepEqual(
    [arquivo.conta, arquivo.motivo, arquivo.executavel, arquivo.args, arquivo.cwd, arquivo.terminalId],
    ['felipe-trabalho', 'push no cliente', 'git', ['push', '--force', 'origin', 'main'], '/projeto/atual', 'term-1'],
  )
})

test('github pedir aceita --conta=valor e sai com 0 quando o comando deu certo', async () => {
  const { pasta, deps } = dependencias()
  const esperar = responderGithub(pasta, () => ({ aceito: true, resultado: { ok: true, exitCode: 0, stdout: 'ok', stderr: '' } }))
  const resultado = await executar(['github', 'pedir', '--conta=a', '--motivo=m', '--', 'gh', 'pr', 'list'], { ...deps, esperar })
  assert.equal(resultado.codigo, 0)
  assert.equal(resultado.saida, 'ok')
})

test('github pedir: recusa da pessoa sai com 3 e manda não repetir; ninguém responder sai com 1', async () => {
  const { pasta, deps } = dependencias()
  const recusado = await executar([...PEDIR, 'git', 'status'], {
    ...deps,
    esperar: responderGithub(pasta, () => ({ aceito: false, resultado: { ok: false, recusadoPor: 'pessoa' } })),
  })
  assert.equal(recusado.codigo, 3)
  assert.match(recusado.saida, /não repita sem a pessoa pedir/)

  const semResposta = await executar([...PEDIR, 'git', 'status'], { ...deps, esperar: async () => {}, esperaMaximaMs: 1000 })
  assert.equal(semResposta.codigo, 1)
  assert.match(semResposta.saida, /o resultado ainda não chegou/)
})

test('github pedir: uso errado sai com 2 sem registrar nada', async () => {
  const { pasta, deps } = dependencias()
  for (const argumentos of [
    ['github'],
    ['github', 'pedir', '--conta', 'a', '--motivo', 'm', 'git', 'status'],
    ['github', 'pedir', '--conta', 'a', '--motivo', 'm', '--'],
    ['github', 'pedir', '--motivo', 'm', '--', 'git', 'status'],
    ['github', 'pedir', '--conta', 'a', '--', 'git', 'status'],
    ['github', 'pedir', '--conta', 'a', '--motivo', 'm', '--', 'bash', '-c', 'x'],
  ]) {
    assert.equal((await executar(argumentos, deps)).codigo, 2, argumentos.join(' '))
  }
  assert.deepEqual(fs.existsSync(pasta) ? fs.readdirSync(pasta) : [], [])
})

/**
 * A causa do "permito, mas não chega": o comando esperava 5 min, o terminal do agente o cortava antes (2 min no
 * Claude Code), a resposta ficava num arquivo que ninguém lia e o agente pedia de novo, com outro aviso.
 */
test('resposta que chega depois de o comando ser cortado atende a repetição, sem outro aviso nem outra execução', async () => {
  const { pasta, deps } = dependencias()
  const comando = ['github', 'pedir', '--conta', 'x', '--motivo', 'm', '--', 'git', 'push']
  const cortado = await executar(comando, { ...deps, esperar: async () => {}, esperaMaximaMs: 1000 })
  assert.equal(cortado.codigo, 1)
  assert.match(cortado.saida, /Rode o mesmo comando de novo/)

  const repositorio = criarRepositorioDePedidos({ pasta })
  await executar(comando, { ...deps, esperar: async () => {}, esperaMaximaMs: 1000 })
  const pendentes = repositorio.listarPendentes()
  assert.equal(pendentes.length, 1, 'repetir não pode criar outro aviso')

  repositorio.resolver(pendentes[0].id, { aceito: true, resultado: { ok: true, exitCode: 0, stdout: 'feito', stderr: '' } })
  const retomado = await executar(comando, { ...deps, esperar: async () => {}, esperaMaximaMs: 1000 })
  assert.deepEqual([retomado.codigo, retomado.saida], [0, 'feito'])
  assert.equal(repositorio.listarPendentes().length, 0)
})

test('nenhum comando que espera a pessoa passa dos 2 min em que o terminal do agente corta', async () => {
  const { deps } = dependencias()
  const comandos = [
    ['perguntar', 'Qual?', 'a', 'b'],
    ['browser', 'read', 'w1'],
    ['browser', 'click', 'w1', '1', '2'],
    ['github', 'pedir', '--conta', 'x', '--motivo', 'm', '--', 'git', 'status'],
  ]
  for (const comando of comandos) {
    let esperado = 0
    const resultado = await executar(comando, { ...deps, esperar: async (ms) => { esperado += ms } })
    assert.equal(resultado.codigo, 1)
    assert.ok(esperado < 110_000, `${comando.join(' ')} esperou ${esperado} ms`)
  }
})

test('liberado pela pessoa: o comando que não espera devolve o desfecho em vez de um id para acompanhar', async () => {
  const { pasta, deps } = dependencias()
  const { filaDoTerminal } = await montarPermissoes()
  const criarPedidos = () => filaDoTerminal(pasta, 'canvas:t1', 'claude')
  const atender = async () => {
    const app = criarRepositorioDePedidos({ pasta })
    for (const pedido of app.listarPendentes()) app.resolver(pedido.id, { aceito: true, resultado: { ok: true } })
  }
  const escrito = await executar(['canvas', 'escrever', 'n1', 'oi'], { ...deps, criarPedidos, esperar: atender })
  assert.equal(escrito.codigo, 0)
  assert.match(escrito.saida, /aceito \(confirmado e executado pelo app\)/)

  const semPermissao = await executar(['canvas', 'escrever', 'n1', 'outra'], { ...deps, criarPedidos, esperar: async () => {} })
  assert.match(semPermissao.saida, /Pedido registrado/)
})

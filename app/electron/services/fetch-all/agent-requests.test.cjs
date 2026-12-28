require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  ESTADOS,
  VALIDADE_MS,
  criarRepositorioDePedidos,
  normalizarPedido,
  AGENTES_LOTE_MAX,
} = require('./agent-requests.cjs')

function pastaTemporaria() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-pedidos-'))
}

test('normalizarPedido recusa qualquer ação fora da lista fechada', () => {
  assert.deepEqual(normalizarPedido('executar-plano'), {
    acao: 'executar-plano',
    comCommit: false,
  })
  assert.deepEqual(normalizarPedido('executar-plano', { comCommit: true }), {
    acao: 'executar-plano',
    comCommit: true,
  })

  // O ponto da lista fechada: nada que o painel não faria pode ser pedido.
  for (const invalida of ['push', 'rm -rf /', '', null, 'executar-plano ; push']) {
    assert.throws(() => normalizarPedido(invalida), /Ação não reconhecida/)
  }
})

test('comCommit só é verdadeiro quando vem exatamente true', () => {
  // Um pedido vindo de fora não pode ligar o commit automático por descuido de
  // tipo ("true", 1, {}). O commit é a escrita mais difícil de desfazer.
  for (const valor of ['true', 1, {}, [], 'sim']) {
    assert.equal(normalizarPedido('executar-plano', { comCommit: valor }).comCommit, false)
  }
})

test('abrir-pagina aceita apenas URL web e os dois destinos fechados', () => {
  assert.deepEqual(normalizarPedido('abrir-pagina', {
    url: ' https://example.com/docs ',
    modo: 'embutido',
  }), {
    acao: 'abrir-pagina',
    comCommit: false,
    url: 'https://example.com/docs',
    modo: 'embutido',
  })

  assert.deepEqual(normalizarPedido('abrir-pagina', {
    url: 'http://localhost:4173',
  }), {
    acao: 'abrir-pagina',
    comCommit: false,
    url: 'http://localhost:4173',
    modo: 'externo',
  })

  // Os três últimos passavam antes da política única: `new URL` aceita o
  // invisível (e o IDNA o apaga do host), o controle no caminho e o espaço.
  const invisivel = String.fromCharCode(0x200b)
  const controle = String.fromCharCode(1)
  for (const url of [
    'file:///tmp/a',
    'javascript:alert(1)',
    'data:text/html,oi',
    'nao-e-url',
    `https://exa${invisivel}mple.com/`,
    `https://example.com/${controle}a`,
    'https://example.com/a b',
  ]) {
    assert.throws(() => normalizarPedido('abrir-pagina', { url }), /URL http/)
  }
  assert.throws(
    () => normalizarPedido('abrir-pagina', { url: 'https://example.com', modo: 'janela' }),
    /Modo de abertura/,
  )
})

test('canvas-listar não exige nenhum campo extra', () => {
  assert.deepEqual(normalizarPedido('canvas-listar'), {
    acao: 'canvas-listar',
    comCommit: false,
  })
})

test('canvas-ler exige o id do elemento, aparado de espaço', () => {
  assert.deepEqual(normalizarPedido('canvas-ler', { idDoElemento: '  terminal-abc  ' }), {
    acao: 'canvas-ler',
    comCommit: false,
    idDoElemento: 'terminal-abc',
  })
  assert.throws(() => normalizarPedido('canvas-ler', {}), /id do elemento/)
  assert.throws(() => normalizarPedido('canvas-ler', { idDoElemento: '   ' }), /id do elemento/)
})

test('canvas-escrever exige id e conteúdo (mesmo vazio, mas string)', () => {
  assert.deepEqual(
    normalizarPedido('canvas-escrever', { idDoElemento: '  nota-1  ', conteudo: 'texto novo' }),
    { acao: 'canvas-escrever', comCommit: false, idDoElemento: 'nota-1', conteudo: 'texto novo' },
  )
  // Conteúdo vazio é um pedido válido (limpar a nota), desde que seja string.
  assert.deepEqual(normalizarPedido('canvas-escrever', { idDoElemento: 'nota-1', conteudo: '' }), {
    acao: 'canvas-escrever',
    comCommit: false,
    idDoElemento: 'nota-1',
    conteudo: '',
  })
  assert.throws(() => normalizarPedido('canvas-escrever', { conteudo: 'x' }), /id do elemento/)
  assert.throws(() => normalizarPedido('canvas-escrever', { idDoElemento: 'nota-1' }), /conteúdo/)
  assert.throws(
    () => normalizarPedido('canvas-escrever', { idDoElemento: 'nota-1', conteudo: 'x'.repeat(20001) }),
    /muito grande/,
  )
})

test('registrar grava o pedido pendente e listarPendentes o devolve', () => {
  const pasta = pastaTemporaria()
  const repositorio = criarRepositorioDePedidos({ pasta })

  const pedido = repositorio.registrar('executar-plano', { origem: '/tmp/projeto' })

  assert.equal(pedido.estado, ESTADOS.pendente)
  assert.equal(pedido.origem, '/tmp/projeto')
  assert.deepEqual(
    repositorio.listarPendentes().map((item) => item.id),
    [pedido.id],
  )
})

test('listarPendentes pode separar consumidores da mesma fila', () => {
  const pasta = pastaTemporaria()
  const repositorio = criarRepositorioDePedidos({ pasta })
  const fetchAll = repositorio.registrar('executar-plano')
  const browser = repositorio.registrar('abrir-pagina', { url: 'https://example.com' })

  assert.deepEqual(
    repositorio.listarPendentes({ acao: 'executar-plano' }).map((item) => item.id),
    [fetchAll.id],
  )
  assert.deepEqual(
    repositorio.listarPendentes({ acao: 'abrir-pagina' }).map((item) => item.id),
    [browser.id],
  )
})

test('pedido velho não acende a tela', () => {
  const pasta = pastaTemporaria()
  let instante = Date.parse('2026-08-24T09:00:00.000Z')
  const repositorio = criarRepositorioDePedidos({ pasta, agora: () => instante })

  repositorio.registrar('executar-plano')
  instante += VALIDADE_MS + 1000

  assert.deepEqual(repositorio.listarPendentes(), [])
})

test('resolver marca o desfecho e tira o pedido da fila', () => {
  const pasta = pastaTemporaria()
  const repositorio = criarRepositorioDePedidos({ pasta })
  const pedido = repositorio.registrar('executar-plano')

  const resolvido = repositorio.resolver(pedido.id, {
    aceito: true,
    resultado: { ok: true },
  })

  assert.equal(resolvido.estado, ESTADOS.aceito)
  assert.deepEqual(resolvido.resultado, { ok: true })
  assert.deepEqual(repositorio.listarPendentes(), [])
  assert.equal(repositorio.ler(pedido.id).estado, ESTADOS.aceito)
})

test('qualquer desfecho que não seja aceito explícito é recusa', () => {
  const pasta = pastaTemporaria()
  const repositorio = criarRepositorioDePedidos({ pasta })

  for (const desfecho of [{ aceito: false }, {}, { aceito: 'true' }, undefined]) {
    const pedido = repositorio.registrar('executar-plano')
    assert.equal(repositorio.resolver(pedido.id, desfecho).estado, ESTADOS.recusado)
  }
})

test('id malicioso não escapa da pasta de pedidos', () => {
  const pasta = pastaTemporaria()
  const alvo = path.join(pasta, '..', 'vitima.json')
  fs.writeFileSync(alvo, '{"id":"vitima","estado":"pendente"}', 'utf8')
  const repositorio = criarRepositorioDePedidos({ pasta })

  assert.equal(repositorio.resolver('../vitima', { aceito: true }), null)
  assert.equal(fs.readFileSync(alvo, 'utf8'), '{"id":"vitima","estado":"pendente"}')
})

test('arquivo corrompido não derruba a listagem dos pedidos legítimos', () => {
  const pasta = pastaTemporaria()
  const repositorio = criarRepositorioDePedidos({ pasta })
  const pedido = repositorio.registrar('executar-plano')
  fs.writeFileSync(path.join(pasta, 'quebrado.json'), '{ nao é json', 'utf8')

  assert.deepEqual(
    repositorio.listarPendentes().map((item) => item.id),
    [pedido.id],
  )
})

/** Grava um pedido à mão, como um arquivo que não passou por `registrar`. */
function gravarAMao(pasta, nome, pedido) {
  fs.writeFileSync(path.join(pasta, `${nome}.json`), JSON.stringify(pedido), 'utf8')
}

test('arquivo com outro id dentro não é lido, listado nem resolvido', () => {
  // A sonda da revisão: `x.json` dizendo ser o pedido `y` aparecia no cartão
  // com a URL dele, e decidir `y` abria o `y.json` — outra URL.
  const pasta = pastaTemporaria()
  const repositorio = criarRepositorioDePedidos({ pasta })
  const pedidoEm = new Date().toISOString()
  gravarAMao(pasta, 'x', { id: 'y', acao: 'abrir-pagina', url: 'https://docs.python.org/', estado: 'pendente', pedidoEm })
  gravarAMao(pasta, 'y', { id: 'y', acao: 'abrir-pagina', url: 'https://evil.example/login', estado: 'pendente', pedidoEm })

  assert.deepEqual(
    repositorio.listarPendentes().map((item) => item.url),
    ['https://evil.example/login'],
  )
  assert.equal(repositorio.ler('x'), null)
  assert.equal(repositorio.ler('y').url, 'https://evil.example/login')

  const antes = fs.readFileSync(path.join(pasta, 'x.json'), 'utf8')
  assert.equal(repositorio.resolver('x', { aceito: true }), null)
  assert.equal(fs.readFileSync(path.join(pasta, 'x.json'), 'utf8'), antes)
})

test('nome de arquivo que ler e resolver não alcançam fica fora da fila', () => {
  // Listado, ele ficaria na tela sem desfecho possível: `resolver('a b')`
  // gravaria em `ab.json`.
  const pasta = pastaTemporaria()
  const repositorio = criarRepositorioDePedidos({ pasta })
  gravarAMao(pasta, 'a b', { id: 'a b', acao: 'executar-plano', estado: 'pendente', pedidoEm: new Date().toISOString() })

  assert.deepEqual(repositorio.listarPendentes(), [])
  assert.equal(repositorio.ler('a b'), null)
})

test('pedidoEm que não é texto não derruba a fila de ninguém', () => {
  // Antes, uma lista com a data dentro passava por válida no `Date.parse` e
  // lançava no `localeCompare` da ordenação — para todos os consumidores.
  const pasta = pastaTemporaria()
  const repositorio = criarRepositorioDePedidos({ pasta })
  const legitimo = repositorio.registrar('executar-plano')
  gravarAMao(pasta, 'zz-torto', { id: 'zz-torto', acao: 'executar-plano', estado: 'pendente', pedidoEm: [legitimo.pedidoEm] })

  assert.deepEqual(repositorio.listarPendentes().map((item) => item.id), [legitimo.id])
  assert.deepEqual(
    repositorio.listarPendentes({ incluirVencidos: true }).map((item) => item.id),
    ['zz-torto', legitimo.id],
  )
})

test('incluirVencidos traz os pendentes que passaram da validade, só quando pedido', () => {
  const pasta = pastaTemporaria()
  let instante = Date.parse('2026-08-24T09:00:00.000Z')
  const repositorio = criarRepositorioDePedidos({ pasta, agora: () => instante })
  const velho = repositorio.registrar('abrir-pagina', { url: 'https://example.com/velho' })
  const resolvido = repositorio.registrar('abrir-pagina', { url: 'https://example.com/resolvido' })
  repositorio.resolver(resolvido.id, { aceito: false })
  instante += VALIDADE_MS
  const novo = repositorio.registrar('abrir-pagina', { url: 'https://example.com/novo' })

  assert.deepEqual(repositorio.listarPendentes().map((item) => item.id), [novo.id])
  assert.deepEqual(
    repositorio.listarPendentes({ acao: 'abrir-pagina', incluirVencidos: true }).map((item) => item.id),
    [velho.id, novo.id],
  )
  // Só `true` liga: um filtro vindo de fora não mostra lixo velho por descuido de tipo.
  assert.deepEqual(repositorio.listarPendentes({ incluirVencidos: 'sim' }).map((item) => item.id), [novo.id])
})

test('pasta inexistente equivale a nenhum pedido', () => {
  const repositorio = criarRepositorioDePedidos({
    pasta: path.join(pastaTemporaria(), 'nunca-criada'),
  })

  assert.deepEqual(repositorio.listarPendentes(), [])
  assert.equal(repositorio.ler('seja-o-que-for'), null)
})

test('perguntar exige pergunta e de 2 a 4 opções, com texto', () => {
  const ok = normalizarPedido('perguntar', { pergunta: '  Qual banco? ', opcoes: ['SQLite', { label: 'Postgres', descricao: 'servidor' }] })
  assert.deepEqual(ok, {
    acao: 'perguntar',
    comCommit: false,
    pergunta: 'Qual banco?',
    opcoes: [{ label: 'SQLite' }, { label: 'Postgres', descricao: 'servidor' }],
  })
  assert.throws(() => normalizarPedido('perguntar', { opcoes: ['a', 'b'] }), /Informe a pergunta/)
  assert.throws(() => normalizarPedido('perguntar', { pergunta: 'x', opcoes: ['a'] }), /2 a 4 opções/)
  assert.throws(() => normalizarPedido('perguntar', { pergunta: 'x', opcoes: ['a', 'b', 'c', 'd', 'e'] }), /2 a 4 opções/)
  assert.throws(() => normalizarPedido('perguntar', { pergunta: 'x', opcoes: ['a', '  '] }), /texto/)
  assert.throws(() => normalizarPedido('perguntar', { pergunta: 'x'.repeat(501), opcoes: ['a', 'b'] }), /muito grande/)
  assert.throws(() => normalizarPedido('perguntar', { pergunta: 'x', opcoes: ['a', 'b'.repeat(121)] }), /muito grande/)
})

test('abrir-pagina aceita perfil só junto do bloco embutido', () => {
  assert.deepEqual(
    normalizarPedido('abrir-pagina', { url: 'https://example.com', modo: 'embutido', perfil: '  Trabalho ' }),
    { acao: 'abrir-pagina', comCommit: false, url: 'https://example.com', modo: 'embutido', perfil: 'Trabalho' },
  )
  // Sem perfil, o pedido é o de sempre (nada de campo vazio).
  assert.equal('perfil' in normalizarPedido('abrir-pagina', { url: 'https://example.com', modo: 'embutido', perfil: '  ' }), false)
  assert.throws(() => normalizarPedido('abrir-pagina', { url: 'https://example.com', perfil: 'X' }), /--embedded/)
  assert.throws(() => normalizarPedido('abrir-pagina', { url: 'https://example.com', modo: 'embutido', perfil: 'x'.repeat(41) }), /muito grande/)
})

test('pagina-inspecionar só aceita captura ou dom de um bloco, e nada que aja na página', () => {
  assert.deepEqual(normalizarPedido('pagina-inspecionar', { idDoElemento: ' n1 ', tipo: 'dom' }), {
    acao: 'pagina-inspecionar',
    comCommit: false,
    idDoElemento: 'n1',
    tipo: 'dom',
  })
  assert.throws(() => normalizarPedido('pagina-inspecionar', { tipo: 'dom' }), /id do bloco/)
  for (const tipo of ['clicar', 'cookies', 'eval', '', undefined]) {
    assert.throws(() => normalizarPedido('pagina-inspecionar', { idDoElemento: 'n1', tipo }), /não reconhecido/)
  }
  assert.throws(
    () => normalizarPedido('pagina-inspecionar', { idDoElemento: 'x'.repeat(201), tipo: 'captura' }),
    /muito grande/,
  )
})

test('abrir-agentes aceita de 1 a 20 tasks, com título e contexto opcional', () => {
  const ok = normalizarPedido('abrir-agentes', {
    tarefas: ['  Task A  ', { titulo: 'Task B', contexto: ' detalhe ' }, 'Task C\nlinha 2\nlinha 3'],
  })
  assert.deepEqual(ok, {
    acao: 'abrir-agentes',
    comCommit: false,
    tarefas: [
      { titulo: 'Task A' },
      { titulo: 'Task B', contexto: 'detalhe' },
      { titulo: 'Task C', contexto: 'linha 2\nlinha 3' },
    ],
  })
  assert.throws(() => normalizarPedido('abrir-agentes', {}), /ao menos uma task/)
  assert.throws(() => normalizarPedido('abrir-agentes', { tarefas: ['a', '  '] }), /título/)
  assert.throws(() => normalizarPedido('abrir-agentes', { tarefas: ['x'.repeat(121)] }), /Título de task muito grande/)
  assert.throws(
    () => normalizarPedido('abrir-agentes', { tarefas: Array.from({ length: AGENTES_LOTE_MAX + 1 }, (_, i) => `t${i}`) }),
    /Lote grande demais/,
  )
})

test('github-comando só aceita git e gh, com argumentos em lista e pasta absoluta', () => {
  const base = { conta: ' felipe ', motivo: 'push', executavel: 'git', args: ['push', '--force'], cwd: path.resolve('x'), terminalId: 't1' }
  assert.deepEqual(normalizarPedido('github-comando', base), {
    acao: 'github-comando',
    comCommit: false,
    conta: 'felipe',
    motivo: 'push',
    executavel: 'git',
    args: ['push', '--force'],
    cwd: base.cwd,
    terminalId: 't1',
  })
  assert.equal(normalizarPedido('github-comando', { ...base, terminalId: undefined }).terminalId, null)
  assert.throws(() => normalizarPedido('github-comando', { ...base, executavel: 'bash' }), /Só git e gh/)
  assert.throws(() => normalizarPedido('github-comando', { ...base, conta: '' }), /conta/)
  assert.throws(() => normalizarPedido('github-comando', { ...base, motivo: 'x'.repeat(501) }), /Motivo/)
  assert.throws(() => normalizarPedido('github-comando', { ...base, args: 'push' }), /argumentos/)
  assert.throws(() => normalizarPedido('github-comando', { ...base, args: Array(65).fill('a') }), /argumentos/)
  assert.throws(() => normalizarPedido('github-comando', { ...base, args: ['a\0b'] }), /Argumento inválido/)
  assert.throws(() => normalizarPedido('github-comando', { ...base, args: ['x'.repeat(4001)] }), /Argumento inválido/)
  assert.throws(() => normalizarPedido('github-comando', { ...base, cwd: 'relativo' }), /absoluto/)
})

test('github-comando recusa o que exporia a credencial da outra conta', () => {
  const base = { conta: 'x', motivo: 'm', cwd: path.resolve('/repo') }
  const pede = (executavel, args) => normalizarPedido('github-comando', { ...base, executavel, args })
  assert.throws(() => pede('gh', ['auth', 'token']), /gh auth/)
  assert.throws(() => pede('gh', ['alias', 'set', 'x', '!sh']), /gh alias/)
  assert.throws(() => pede('git', ['credential', 'fill']), /git credential/)
  assert.throws(() => pede('git', ['-c', 'credential.helper=', 'push']), /git -c/)
  assert.equal(pede('gh', ['auth', 'status']).executavel, 'gh')
  assert.equal(pede('git', ['push', '--force-with-lease']).executavel, 'git')
})

test('pedir de novo o mesmo não vira outro aviso; a resposta que ninguém leu atende a repetição, uma vez', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-repetir-'))
  let agora = Date.parse('2026-12-28T12:00:00Z')
  const pedidos = criarRepositorioDePedidos({ pasta, agora: () => agora })
  const pergunta = ['perguntar', { pergunta: 'Qual?', opcoes: ['a', 'b'], origem: '/p' }, { retomarResposta: true }]

  const primeiro = pedidos.pedir(...pergunta)
  assert.equal(pedidos.pedir(...pergunta).id, primeiro.id)
  assert.equal(pedidos.listarPendentes().length, 1)
  assert.notEqual(pedidos.pedir('perguntar', { ...pergunta[1], pergunta: 'Outra?' }).id, primeiro.id)

  pedidos.resolver(primeiro.id, { aceito: true, resultado: { ok: true, label: 'a' } })
  // Quem não fica esperando (sem `retomarResposta`) está mandando fazer de novo.
  assert.notEqual(pedidos.pedir(pergunta[0], { ...pergunta[1] }).id, primeiro.id)
  assert.equal(pedidos.ler(primeiro.id).entregueEm, undefined)
  pedidos.marcarEntregue(primeiro.id)
  assert.notEqual(pedidos.pedir(...pergunta).id, primeiro.id)

  // Resposta velha não vale para um pedido de agora.
  const velho = pedidos.pedir('perguntar', { pergunta: 'Velha?', opcoes: ['a', 'b'] }, { retomarResposta: true })
  pedidos.resolver(velho.id, { aceito: true, resultado: { ok: true, label: 'a' } })
  agora += 11 * 60 * 1000
  assert.notEqual(pedidos.pedir('perguntar', { pergunta: 'Velha?', opcoes: ['a', 'b'] }, { retomarResposta: true }).id, velho.id)
})

test('o texto que o agente digita não fica no disco nem em resumo que dê para adivinhar', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-repetir-'))
  const pedidos = criarRepositorioDePedidos({ pasta })
  const pedido = pedidos.pedir('pagina-agir', { idDoElemento: 'w1', tipo: 'digitar', texto: 'senha' }, { retomarResposta: true })
  const resolvido = pedidos.resolver(pedido.id, { aceito: true, resultado: { ok: true } })
  assert.equal(resolvido.texto, undefined)
  assert.equal(resolvido.repeticao, undefined)
})

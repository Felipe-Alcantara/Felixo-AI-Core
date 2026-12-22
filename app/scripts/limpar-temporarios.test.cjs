require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { limpar, querApagar } = require('./limpar-temporarios.cjs')

const DIA = 24 * 60 * 60_000
const amanha = () => Date.now() + DIA + 60_000

const ANTIGAS = ['felixo-cli-Ab12Cd', 'felixo-testes-123-Zy98Xw', 'felixo-gitfx-qwerty-remoto.git']
const FIXAS = ['felixo-ai-core', 'felixo-ai-core-devtools', 'felixo-downloads', 'outra-pasta-Ab12Cd']

function montar() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'limpar-'))
  for (const nome of [...ANTIGAS, ...FIXAS]) {
    fs.mkdirSync(path.join(base, nome, 'Programação'), { recursive: true })
    fs.writeFileSync(path.join(base, nome, 'Programação', 'f.txt'), 'x')
  }
  fs.writeFileSync(path.join(base, 'felixo-solto-Ab12Cd'), 'arquivo')
  return base
}

test('sem --apagar só lista e conta por prefixo', () => {
  const base = montar()
  const linhas = []
  const resultado = limpar({ dir: base, agora: amanha(), escrever: (l) => linhas.push(l) })
  assert.deepEqual(resultado, { antes: 6, antigas: 3, apagadas: 0, depois: 6 })
  for (const nome of ANTIGAS) assert.ok(linhas.includes(nome))
  assert.ok(linhas.includes('  1 felixo-cli'))
  assert.ok(linhas.includes('  1 felixo-testes'))
})

test('com apagar tira só as antigas e não segue junção para fora', () => {
  const base = montar()
  const fora = fs.mkdtempSync(path.join(os.tmpdir(), 'fora-'))
  fs.writeFileSync(path.join(fora, 'fica.txt'), 'x')
  fs.symlinkSync(fora, path.join(base, ANTIGAS[0], 'link'), 'junction')
  const leitura = path.join(base, ANTIGAS[0], 'so-leitura')
  fs.writeFileSync(leitura, 'x', { mode: 0o444 })
  const nova = path.join(base, 'felixo-nova-Ab12Cd')
  fs.mkdirSync(nova)
  const depois = new Date(Date.now() + DIA)
  fs.utimesSync(nova, depois, depois)

  const resultado = limpar({ dir: base, apagar: true, agora: amanha(), escrever: () => {} })

  assert.deepEqual(resultado, { antes: 7, antigas: 3, apagadas: 3, depois: 4 })
  assert.deepEqual(
    fs.readdirSync(base).sort(),
    [...FIXAS, 'felixo-nova-Ab12Cd', 'felixo-solto-Ab12Cd'].sort(),
  )
  assert.equal(fs.existsSync(path.join(fora, 'fica.txt')), true)
})

test('pasta em uso fica inteira', { skip: process.platform !== 'win32' }, () => {
  const base = montar()
  const emUso = path.join(base, ANTIGAS[0])
  const aberto = fs.openSync(path.join(emUso, 'Programação', 'aberto.txt'), 'w')
  fs.writeFileSync(path.join(emUso, 'antes.txt'), 'x')
  const linhas = []
  try {
    const resultado = limpar({ dir: base, apagar: true, agora: amanha(), escrever: (l) => linhas.push(l) })
    assert.equal(resultado.apagadas, 2)
    assert.equal(fs.existsSync(path.join(emUso, 'antes.txt')), true)
    assert.equal(fs.existsSync(path.join(emUso, 'Programação', 'f.txt')), true)
    assert.ok(linhas.some((linha) => linha.startsWith(`ficou ${ANTIGAS[0]} (`)))
  } finally {
    fs.closeSync(aberto)
  }
})

test('só --apagar apaga; --dry-run vence e opção desconhecida é recusada', () => {
  assert.equal(querApagar([]), false)
  assert.equal(querApagar(['--apagar']), true)
  assert.equal(querApagar(['--apagar', '--dry-run']), false)
  assert.throws(() => querApagar(['--apgar']), /opção desconhecida/)
})

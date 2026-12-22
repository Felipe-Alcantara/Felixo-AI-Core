'use strict'

const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const path = require('node:path')
const test = require('node:test')

// O repositório é público. A lista é a dos nomes permitidos, e não a dos
// proibidos, para o nome real de ninguém precisar ficar escrito aqui.
const NOMES_FICTICIOS = new Set([
  'a', 'alguem', 'ana', 'ana maria', 'ana paula', 'ana silva', 'ana%20maria', 'bia', 'carla',
  'carlos', 'd', 'demo', 'eu', 'exemplo', 'felixo teste', 'joão', 'joão antônio', 'josé álvaro',
  'maria', 'me', 'missing-project', 'node', 'nome sobrenome', 'nome~1', 'other', 'outra-maquina',
  'outro', 'p', 'pedro', 'pessoa', 'pessoa exemplo', 'pessoa teste', 'pessoa%7e1', 'pessoa~1',
  'runner', 'runneradmin', 'runner~1', 'u', 'user', 'usuário', 'x',
])

// `home` só em minúsculas: "setas/Home/End" é tecla, não pasta.
// shortcut: não pega o nome codificado em pasta (`C--Users-nome`); somar aqui se aparecer.
const PASTA_DE_PERFIL = /[\\/](?:[Uu][Ss][Ee][Rr][Ss]|home)[\\/]+([\p{L}\p{N}_][\p{L}\p{N}_.~% -]*)/gu

function nomesForaDaLista(texto) {
  return [...texto.matchAll(PASTA_DE_PERFIL)]
    .map(([, nome]) => nome.replace(/[. ]+$/, ''))
    .filter((nome) => !NOMES_FICTICIOS.has(nome.toLowerCase()))
}

test('acusa pasta de perfil real num comentário e aceita a fictícia', () => {
  // Montado em pedaços para este arquivo não acusar a si mesmo.
  const nome = ['Fulano', 'de Tal'].join(' ')
  const curto = ['FULANO', '1'].join('~')

  for (const [comentario, achado] of [
    [`// C:\\Users\\${nome}\\AppData`, nome],
    [`'C:\\\\Users\\\\${nome}\\\\npm'`, nome],
    [`// c:/users/${nome}.`, nome],
    [`# /c/Users/${curto}/AppData`, curto],
    [`// /home/${nome}/.config`, nome],
  ]) {
    assert.deepEqual(nomesForaDaLista(comentario), [achado], comentario)
  }

  assert.deepEqual(nomesForaDaLista('// C:\\Users\\Pessoa Exemplo\\AppData e /home/pessoa'), [])
  assert.deepEqual(nomesForaDaLista('// /home/$USER, C:\\Users\\<nome> e setas/Home/End'), [])
})

test('app/ e scripts/ não trazem pasta de perfil fora dos nomes fictícios', () => {
  // `--untracked` pega o arquivo novo antes do commit; `-I` pula os binários.
  const busca = spawnSync(
    'git',
    ['grep', '-I', '-n', '-i', '--untracked', '-E', '[\\/](users|home)[\\/]', '--', 'app', 'scripts'],
    { cwd: path.resolve(__dirname, '..', '..'), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  )
  // Os testes têm caminhos fictícios: busca sem nenhum resultado é busca quebrada.
  assert.equal(busca.status, 0, busca.error?.message || busca.stderr || 'a busca não achou nada')

  // Só arquivo e linha, para o nome não ir parar no log público do CI.
  const achados = busca.stdout
    .split('\n')
    .filter((linha) => nomesForaDaLista(linha).length > 0)
    .map((linha) => linha.split(':', 2).join(':'))

  assert.deepEqual(
    achados,
    [],
    'use um nome fictício seguido de barra ou aspas (ex.: C:\\Users\\Pessoa Exemplo\\), ou acrescente o inventado a NOMES_FICTICIOS',
  )
})

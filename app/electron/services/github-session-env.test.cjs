'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  GITHUB_TOKEN_VARIABLES,
  applyGithubSessionEnv,
  buildGithubSessionEnv,
} = require('./github-session-env.cjs')

const BASE = Object.freeze({
  profileDir: 'C:\\dados\\cli-profiles\\github\\abc',
  ghPath: 'C:\\Tools\\gh.exe',
  commitName: 'Felipe Martins',
  commitEmail: '1+felipe@users.noreply.github.com',
  inheritedEnv: {},
})

test('a sessão devolve as chaves exatas: pasta do gh, autor e as quatro entradas do git', () => {
  const patch = buildGithubSessionEnv(BASE)

  assert.deepEqual(patch, {
    GH_CONFIG_DIR: 'C:\\dados\\cli-profiles\\github\\abc',
    GIT_AUTHOR_NAME: 'Felipe Martins',
    GIT_COMMITTER_NAME: 'Felipe Martins',
    GIT_AUTHOR_EMAIL: '1+felipe@users.noreply.github.com',
    GIT_COMMITTER_EMAIL: '1+felipe@users.noreply.github.com',
    GIT_CONFIG_COUNT: '4',
    GIT_CONFIG_KEY_0: 'credential.https://github.com.helper',
    GIT_CONFIG_VALUE_0: '',
    GIT_CONFIG_KEY_1: 'credential.https://github.com.helper',
    GIT_CONFIG_VALUE_1: '!"C:/Tools/gh.exe" auth git-credential',
    GIT_CONFIG_KEY_2: 'url.https://github.com/.insteadOf',
    GIT_CONFIG_VALUE_2: 'git@github.com:',
    GIT_CONFIG_KEY_3: 'url.https://github.com/.insteadOf',
    GIT_CONFIG_VALUE_3: 'ssh://git@github.com/',
  })
})

test('GIT_CONFIG_COUNT herdado: as entradas novas vêm depois das existentes', () => {
  const patch = buildGithubSessionEnv({
    ...BASE,
    inheritedEnv: { GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'a.b', GIT_CONFIG_VALUE_0: '1' },
  })

  assert.equal(patch.GIT_CONFIG_COUNT, '6')
  assert.equal(patch.GIT_CONFIG_KEY_2, 'credential.https://github.com.helper')
  assert.equal(patch.GIT_CONFIG_VALUE_2, '')
  assert.equal(patch.GIT_CONFIG_KEY_5, 'url.https://github.com/.insteadOf')
  assert.equal(patch.GIT_CONFIG_VALUE_5, 'ssh://git@github.com/')
  assert.ok(!('GIT_CONFIG_KEY_0' in patch), 'não reescreve as entradas herdadas')
})

test('GIT_CONFIG_COUNT herdado inválido conta como zero', () => {
  const patch = buildGithubSessionEnv({ ...BASE, inheritedEnv: { GIT_CONFIG_COUNT: 'lixo' } })
  assert.equal(patch.GIT_CONFIG_COUNT, '4')
  assert.equal(patch.GIT_CONFIG_KEY_0, 'credential.https://github.com.helper')
})

test('gh com espaço no caminho sai entre aspas e com barras normais', () => {
  const patch = buildGithubSessionEnv({
    ...BASE,
    ghPath: 'C:\\Program Files\\GitHub CLI\\gh.exe',
  })

  assert.equal(
    patch.GIT_CONFIG_VALUE_1,
    '!"C:/Program Files/GitHub CLI/gh.exe" auth git-credential',
  )
})

test('applyGithubSessionEnv tira os tokens (gh_token minúsculo no win32) e aplica o patch', () => {
  const env = applyGithubSessionEnv(
    { Path: 'C:\\bin', gh_token: 'ghp_x', GITHUB_TOKEN: 'ghp_y', GH_ENTERPRISE_TOKEN: 'z' },
    { GH_CONFIG_DIR: 'C:\\pasta' },
    'win32',
  )

  assert.deepEqual(env, { Path: 'C:\\bin', GH_CONFIG_DIR: 'C:\\pasta' })
})

test('fora do win32 o nome do token é exato e o objeto de entrada não é alterado', () => {
  const entrada = { gh_token: 'minusculo', GH_TOKEN: 'ghp_x' }
  const env = applyGithubSessionEnv(entrada, { A: '1' }, 'linux')

  assert.deepEqual(env, { gh_token: 'minusculo', A: '1' })
  assert.equal(entrada.GH_TOKEN, 'ghp_x')
})

test('a lista de variáveis de token é a do contrato', () => {
  assert.deepEqual(
    [...GITHUB_TOKEN_VARIABLES],
    ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN'],
  )
})

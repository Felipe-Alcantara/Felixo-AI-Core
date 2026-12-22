'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const { juntarDisallowedTools } = require('./claude-disallowed-tools.cjs')

test('junta as opções repetidas numa só, sem repetir regra, onde estava a primeira', () => {
  const args = ['--mcp-config', 'm.json', '--disallowedTools=mcp__a__x,mcp__a__y', '--resume', 'abc', '--disallowed-tools=mcp__a__x,Edit(//c/a, b (x86)/**)', '--disallowedTools', 'Bash', 'Write', '--model', 'opus']
  assert.deepEqual(juntarDisallowedTools(args), [
    '--mcp-config',
    'm.json',
    '--disallowedTools=mcp__a__x,mcp__a__y,Edit(//c/a, b (x86)/**),Bash,Write',
    '--resume',
    'abc',
    '--model',
    'opus',
  ])
})

test('com uma opção ou nenhuma não mexe, e depois de -- tudo é texto', () => {
  for (const args of [['--model', 'opus'], ['--disallowedTools', 'Bash', 'Edit'], ['--disallowedTools=Bash', '--', '--disallowedTools=Edit']]) {
    assert.equal(juntarDisallowedTools(args), args)
  }
})

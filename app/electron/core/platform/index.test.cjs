require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const { describe, it } = require('node:test')
const assert = require('node:assert/strict')

const { getAdapter } = require('./index.cjs')

// O PTY usa estes três métodos dos adaptadores reais para montar o shell de
// cada sessão (ver pty-process-manager.cjs). Os testes do PTY trocam o
// adaptador por dublês, então as regras de cada SO ficam cobertas aqui.
describe('adaptadores de plataforma: shell do PTY', () => {
  describe('getDefaultShell()', () => {
    it('no Linux usa $SHELL e cai para /bin/bash sem ele', () => {
      const linux = getAdapter('linux')
      assert.equal(linux.getDefaultShell({ SHELL: '/bin/zsh' }), '/bin/zsh')
      assert.equal(linux.getDefaultShell({}), '/bin/bash')
    })

    it('no macOS usa $SHELL e cai para /bin/zsh sem ele', () => {
      const darwin = getAdapter('darwin')
      assert.equal(darwin.getDefaultShell({ SHELL: '/bin/bash' }), '/bin/bash')
      assert.equal(darwin.getDefaultShell({}), '/bin/zsh')
    })

    it('no Windows cai para cmd.exe quando não há PowerShell', () => {
      assert.equal(getAdapter('win32').getDefaultShell({}, () => false), 'cmd.exe')
    })

    it('no Windows sem PowerShell o cmd.exe sai com caminho absoluto quando existe', () => {
      const cmd = 'D:\\Win\\System32\\cmd.exe'
      assert.equal(
        getAdapter('win32').getDefaultShell({ SystemRoot: 'D:\\Win' }, (candidate) => candidate === cmd),
        cmd,
      )
    })

    it('SO desconhecido usa as regras POSIX do adaptador base', () => {
      const fallback = getAdapter('freebsd')
      assert.equal(fallback.name, 'linux')
      assert.equal(fallback.getDefaultShell({}), '/bin/bash')
    })
  })

  describe('getCmdPath()', () => {
    // O node-pty devolve "File not found: " vazio para nome relativo que existe
    // na pasta atual do processo (app aberto no login costuma nascer no System32).
    it('no Windows devolve o cmd.exe do SystemRoot com caminho absoluto', () => {
      const cmd = 'D:\\Win\\System32\\cmd.exe'
      assert.equal(getAdapter('win32').getCmdPath({ SystemRoot: 'D:\\Win' }, (candidate) => candidate === cmd), cmd)
    })

    it('no Windows sem nenhum cmd.exe no disco devolve o nome solto, como antes', () => {
      assert.equal(getAdapter('win32').getCmdPath({}, () => false), 'cmd.exe')
    })
  })

  describe('getShellArgs()', () => {
    it('no POSIX roda o comando com -c', () => {
      assert.deepEqual(getAdapter('linux').getShellArgs('/bin/bash'), ['-c'])
      assert.deepEqual(getAdapter('darwin').getShellArgs('/bin/zsh'), ['-c'])
    })

    it('no Windows mantém o shell interativo e sem perfil/AutoRun, com a política de execução liberada só nele', () => {
      const win32 = getAdapter('win32')
      // O PowerShell prefere o `codex.ps1` ao `codex.cmd` da pasta clis, e a política
      // padrão de uma máquina cliente (Restricted) recusa o .ps1: sem o Bypass, `codex`,
      // `claude` e `gemini` digitados num Shell do app davam "execução de scripts desabilitada".
      assert.deepEqual(win32.getShellArgs('C:\\Program Files\\PowerShell\\7\\pwsh.exe'), [
        '-NoLogo',
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
      ])
      assert.deepEqual(win32.getShellArgs('powershell.exe'), ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass'])
      assert.deepEqual(win32.getShellArgs('cmd.exe'), ['/d'])
    })
  })

  describe('escapeArg()', () => {
    it('no POSIX devolve aspas vazias para argumento vazio', () => {
      assert.equal(getAdapter('linux').escapeArg(''), '""')
    })

    it('no POSIX não mexe em argumento sem caractere especial, com acento inclusive', () => {
      const linux = getAdapter('linux')
      assert.equal(linux.escapeArg('hello'), 'hello')
      assert.equal(linux.escapeArg('/home/usuário/código'), '/home/usuário/código')
    })

    it('no POSIX envolve em aspas simples e escapa a aspa simples interna', () => {
      const linux = getAdapter('linux')
      assert.equal(linux.escapeArg('hello world'), "'hello world'")
      assert.equal(linux.escapeArg("it's"), "'it'\\''s'")
      assert.equal(linux.escapeArg('$(rm -rf ~)'), "'$(rm -rf ~)'")
    })

    it('no macOS herda o escape POSIX do adaptador base', () => {
      assert.equal(getAdapter('darwin').escapeArg('hello world'), "'hello world'")
    })

    it('no Windows envolve em aspas duplas e escapa a aspa dupla interna', () => {
      const win32 = getAdapter('win32')
      assert.equal(win32.escapeArg(''), '""')
      assert.equal(win32.escapeArg('hello'), 'hello')
      assert.equal(win32.escapeArg('hello world'), '"hello world"')
      assert.equal(win32.escapeArg('say "oi" & sai'), '"say \\"oi\\" & sai"')
    })
  })
})

it('POSIX: grupo que acabou de terminar não vira erro para quem encerra', (t) => {
  const { killProcess } = require('./base.cjs')
  // O macOS responde EPERM, e não ESRCH, quando só restam zumbis no grupo.
  for (const code of ['ESRCH', 'EPERM']) {
    t.mock.method(process, 'kill', () => { throw Object.assign(new Error(`kill ${code}`), { code }) })
    const sinais = []
    assert.equal(killProcess({ pid: 4242, kill: (sinal) => sinais.push(sinal) > 0 }, 'SIGTERM'), true, code)
    assert.deepEqual(sinais, ['SIGTERM'], code)
  }
  t.mock.method(process, 'kill', () => { throw Object.assign(new Error('kill EINVAL'), { code: 'EINVAL' }) })
  assert.throws(() => killProcess({ pid: 4242, kill: () => true }, 'SIGTERM'), /EINVAL/)
})

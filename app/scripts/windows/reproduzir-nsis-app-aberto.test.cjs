'use strict'

// A espera de `Abrir-App`, do roteiro do instalador, com relógio e processos falsos:
// o roteiro inteiro só roda no runner descartável do GitHub.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { criarTemporario, descartarTemporario } = require('../test-support/temporario-dos-testes.cjs')

const roteiro = path.join(__dirname, 'reproduzir-nsis-app-aberto.ps1')

/** Abre o app falso, vivo de `apareceEm` até `caiEm` (segundos depois de aberto). */
function abrirApp(pasta, apareceEm, caiEm) {
  const harness = `
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    [Console]::OutputEncoding = [Text.Encoding]::UTF8
    $ast = [Management.Automation.Language.Parser]::ParseInput(
      [IO.File]::ReadAllText('${roteiro}', [Text.Encoding]::UTF8), [ref]$null, [ref]$null)
    Invoke-Expression $ast.Find({ param($n) $n.Name -eq 'Abrir-App' }, $true).Extent.Text
    $script:t = 0
    function Get-Date { ([datetime]'2026-01-01').AddSeconds($script:t) }
    function Start-Sleep($Seconds) { $script:t += $Seconds }
    function Start-Process([switch]$PassThru, $FilePath) { }
    function Processos-Do-App {
      if ($script:t -ge ${apareceEm} -and $script:t -lt ${caiEm}) { [pscustomobject]@{ ExecutablePath = 'app.exe' } }
    }
    $Dados = '${pasta}\\dados'
    $Saida = '${pasta}\\saida'
    $script:CenarioAtual = 'I'
    try { "ok $((Abrir-App 'app.exe' -PerfilPadrao).apareceuEm)" } catch { "erro $($_.Exception.Message)" }
  `
  const { stdout, stderr } = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(harness, 'utf16le').toString('base64')],
    { encoding: 'utf8' },
  )
  return stdout.trim().split(/\r?\n/).pop() || stderr
}

test('espera o app aparecer e exige que ele continue aberto', { skip: process.platform !== 'win32' }, (t) => {
  const pasta = criarTemporario()
  t.after(() => descartarTemporario(pasta))
  fs.mkdirSync(path.join(pasta, 'dados', 'logs'), { recursive: true })
  fs.writeFileSync(path.join(pasta, 'dados', 'logs', 'app.jsonl'), '{}')
  fs.mkdirSync(path.join(pasta, 'saida'))

  // Runner frio: só aparece depois dos 20 s que antes eram o prazo inteiro.
  assert.equal(abrirApp(pasta, 35, 9999), 'ok 35')
  assert.match(abrirApp(pasta, 9999, 9999), /^erro .*nunca apareceu em 90 s/)
  assert.match(abrirApp(pasta, 3, 10), /^erro .*apareceu em 3 s e caiu/)
  assert.ok(fs.existsSync(path.join(pasta, 'saida', 'I-logs', 'app.jsonl')), 'o log do app vai para o relatório')
})

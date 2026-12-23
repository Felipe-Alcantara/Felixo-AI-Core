/**
 * @module platform/win32
 * Windows platform adapter.
 */

const os = require('node:os')
// `path.win32`, e nao `path`: este adaptador descreve o Windows, e as regras
// de caminho tem que ser as do alvo mesmo quando o codigo roda noutro SO —
// senao os caminhos saiam com barras trocadas ("C:\Program Files/PowerShell")
// e o PATH era separado por ":" em vez de ";".
const path = require('node:path').win32
const fs = require('node:fs')
const { killProcessTree } = require('../process-tree.cjs')

/** @returns {string} */
function getDefaultShell(env, exists = fs.existsSync) {
  return findPowerShell(env, exists) || getCmdPath(env, exists)
}

/**
 * Caminho absoluto do `cmd.exe` para entregar ao node-pty.
 *
 * Nunca o nome solto: o node-pty (1.1.0 e 1.2.0-beta.19, `src/win/path_util.cc`,
 * `get_shell_path`) procura um nome relativo e, quando ele existe na pasta
 * atual do processo, devolve o caminho VAZIO em vez do achado; o spawn falha
 * com "File not found: " sem caminho nenhum. App aberto pelo Windows no
 * login costuma nascer com a pasta atual no System32, onde o `cmd.exe` mora:
 * é o erro recorrente relatado em 15/10/2026 ao abrir agentes. Caminho
 * absoluto pula essa busca inteira.
 *
 * @param {Record<string, string>} env
 * @param {(candidate: string) => boolean} [exists]
 * @returns {string}
 */
function getCmdPath(env, exists = fs.existsSync) {
  const systemRoot = env.SystemRoot || env.WINDIR || 'C:\\Windows'
  // O ComSpec só vale quando é mesmo um cmd.exe: trocado por outro shell
  // (TCC, Clink), ele receberia `/d /s /c call ...` sem entender as flags.
  const comSpec = env.ComSpec || env.COMSPEC
  const candidates = [
    path.join(systemRoot, 'System32', 'cmd.exe'),
    comSpec && path.basename(comSpec).toLowerCase() === 'cmd.exe' ? comSpec : null,
  ].filter(Boolean)

  for (const candidate of candidates) {
    try {
      if (exists(candidate)) return candidate
    } catch {
      continue
    }
  }

  // Sem nenhum no disco, o nome solto de antes: melhor que recusar o spawn.
  return 'cmd.exe'
}

/** @returns {string[]} */
function getShellArgs(shell) {
  const lower = shell.toLowerCase()
  if (lower.includes('powershell') || lower.includes('pwsh')) {
    // Keep a PTY interactive, but avoid user profiles that may contain a
    // stale `cd` or startup script and make the terminal fail at launch.
    // `-ExecutionPolicy Bypass` vale só para este processo: o PowerShell prefere
    // o `codex.ps1` ao `codex.cmd` da pasta clis do app, e a política padrão de uma
    // máquina cliente recusa o .ps1 ("a execução de scripts foi desabilitada").
    // Uma política de grupo (MachinePolicy/UserPolicy) ainda vence este flag.
    return [...POWERSHELL_SCRIPT_FLAGS]
  }

  // Disable CMD AutoRun registry commands for the same reason. Do not add
  // `/c`: an interactive PTY must keep the shell process alive.
  return ['/d']
}

/** @returns {string} */
function escapeArg(arg) {
  if (!arg) return '""'

  if (/[" &|<>^%]/.test(arg)) {
    return `"${arg.replace(/"/g, '\\"')}"`
  }

  return arg
}

/** @returns {boolean} */
function shouldDetachProcess() {
  return false
}

/**
 * No Windows não há grupo de processos: `child.kill` derruba só o `cmd.exe` que o `cross-spawn` põe na
 * frente do `claude.cmd`, e a CLI segue respondendo (e gastando). `taskkill /T` desce a árvore.
 */
function killProcess(childProcess, signal) {
  if (!childProcess.pid) return childProcess.kill(signal)
  void killProcessTree({ pid: childProcess.pid, platformName: 'win32' })
  return true
}

/** @returns {string[]} */
function getSystemCliPaths() {
  const candidates = []
  const env = process.env

  for (const baseName of ['ProgramFiles', 'ProgramFiles(x86)']) {
    const base = env[baseName]
    if (base) {
      candidates.push(path.join(base, 'nodejs'))
    }
  }

  return candidates
}

/**
 * @param {string} home
 * @returns {string[]}
 */
function getUserCliPaths(home) {
  const env = process.env
  const candidates = []

  if (env.APPDATA) {
    candidates.push(path.join(env.APPDATA, 'npm'))
  }

  if (env.LOCALAPPDATA) {
    candidates.push(path.join(env.LOCALAPPDATA, 'Programs', 'nodejs'))
    // Antigravity CLI: o instalador oficial grava o `agy.exe` aqui e só põe a
    // pasta no PATH do usuário, que um app já aberto não enxerga.
    candidates.push(path.join(env.LOCALAPPDATA, 'agy', 'bin'))
    // Hermes Agent: o `install.ps1` põe o comando aqui, também só no PATH do usuário.
    candidates.push(path.join(env.LOCALAPPDATA, 'hermes', 'bin'))
  }

  // OpenCode instalado pelo script (Git Bash); o do npm já está em `APPDATA\npm`.
  candidates.push(path.join(home, '.opencode', 'bin'))

  candidates.push(path.join(home, 'AppData', 'Roaming', 'npm'))
  // Onde o pipx grava (como no Linux e no macOS): um app já aberto não vê o PATH que ele muda.
  candidates.push(path.join(home, '.local', 'bin'))

  return candidates
}

/** @returns {string} */
function getCacheBase() {
  return process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
}

/**
 * Build a terminal launch plan using cmd.exe on Windows.
 */
function createTerminalLaunchPlan({ command, args }) {
  const commandLine = [command, ...args]
    .map((arg) => escapeArg(String(arg)))
    .join(' ')

  return {
    ok: true,
    command: 'cmd.exe',
    args: ['/d', '/s', '/c', 'start', '', 'cmd.exe', '/k', commandLine],
  }
}

/**
 * Ordem em que testamos as extensões de um comando no Windows.
 *
 * `''` fica por último de propósito: o npm cria, para cada CLI instalada
 * globalmente, três arquivos com o mesmo nome base — `claude` (shim POSIX,
 * sem extensão), `claude.cmd` e `claude.ps1`. Com `''` primeiro, o resolvedor
 * achava o shim POSIX antes do `.cmd` e devolvia esse caminho; `detectCli` só
 * liga `shell: true` para caminho terminado em `.cmd`/`.bat`, então o
 * `execFile` tentava rodar um script Unix como binário nativo do Windows e
 * falhava — a CLI aparecia como "não instalada" mesmo instalada de verdade
 * (medido ao vivo: `claude`/`codex`/`gemini` instaladas via npm, todas
 * reportando `detected: false`).
 *
 * @returns {string[]}
 */
function getExecutableExtensions() {
  return ['.exe', '.cmd', '.bat', '.ps1', '']
}

/**
 * Resolve the preferred PATH environment variable key.
 * Windows may have "Path" or "PATH" — prefer "Path".
 */
function getPathEnvKey(env) {
  return Object.keys(env).find((key) => key === 'Path')
    ?? Object.keys(env).find((key) => key.toLowerCase() === 'path')
    ?? 'Path'
}

// -- internal helpers --------------------------------------------------------

// `exists` é injetável para os testes poderem descrever uma máquina sem
// PowerShell: os candidatos caem em C:\Program Files mesmo com env vazio, e
// checar o disco real fazia o teste do fallback depender de quem instalou o
// quê na máquina que roda a suíte.
function findPowerShell(env, exists = fs.existsSync) {
  const systemRoot = env.SystemRoot || env.WINDIR || 'C:\\Windows'
  const programFiles = env.ProgramFiles || 'C:\\Program Files'
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path')
  const pathEntries = String(pathKey ? env[pathKey] : '')
    .split(';')
    .filter(Boolean)
  const candidates = [
    path.join(programFiles, 'PowerShell', '7', 'pwsh.exe'),
    path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ...pathEntries.flatMap((entry) => [
      path.join(entry, 'pwsh.exe'),
      path.join(entry, 'powershell.exe'),
    ]),
  ]

  for (const candidate of candidates) {
    try {
      if (exists(candidate)) return candidate
    } catch {
      continue
    }
  }

  return null
}

/**
 * Flags para rodar um `.ps1` resolvido no PATH.
 *
 * O `cmd.exe` não executa `.ps1` (`.PS1` não está no PATHEXT padrão) e o
 * `child_process` também não; quem roda é o PowerShell, com `-File`.
 * `-ExecutionPolicy Bypass` vale só para este processo: a política padrão de
 * uma máquina cliente recusa script local não assinado, e o script já foi
 * escolhido pela pessoa ao colocá-lo no PATH. `-NoProfile`, como nos
 * terminais do canvas: um `$PROFILE` com `cd`/erro não pode decidir se a CLI
 * existe. Decisão do Felipe (07/10/2026): suportar o alias `.ps1` do Openia.
 */
const POWERSHELL_SCRIPT_FLAGS = Object.freeze(['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass'])

/** @returns {boolean} */
function isPowerShellScript(executable) {
  return typeof executable === 'string' && /\.ps1$/i.test(executable)
}

/**
 * Comando e argumentos para rodar um `.ps1` pelo PowerShell.
 *
 * `interactive: false` (detecção, contratos `--json`) acrescenta
 * `-NonInteractive`, para um script que pergunte algo falhar em vez de ficar
 * esperando até o tempo limite. No terminal do canvas o script conversa com a
 * pessoa, então a flag fica de fora; `keepOpen` mantém o PowerShell vivo
 * depois do script, como o `/k` do `cmd.exe` numa sessão de "rodar arquivo".
 *
 * @param {string} scriptPath - Caminho absoluto do `.ps1`.
 * @param {string[]} args - Argumentos repassados ao script.
 * @param {Record<string, string>} [env]
 * @param {{ interactive?: boolean, keepOpen?: boolean, exists?: (candidate: string) => boolean }} [options]
 * @returns {{ command: string, args: string[] } | null} `null` sem PowerShell na máquina.
 */
function createPowerShellScriptLaunch(scriptPath, args = [], env = process.env, options = {}) {
  const powerShell = findPowerShell(env || {}, options.exists ?? fs.existsSync)
  if (!powerShell) return null

  return {
    command: powerShell,
    args: [
      ...POWERSHELL_SCRIPT_FLAGS,
      ...(options.interactive ? [] : ['-NonInteractive']),
      ...(options.keepOpen ? ['-NoExit'] : []),
      '-File',
      scriptPath,
      ...args,
    ],
  }
}

module.exports = {
  name: 'win32',
  POWERSHELL_SCRIPT_FLAGS,
  createPowerShellScriptLaunch,
  createTerminalLaunchPlan,
  isPowerShellScript,
  escapeArg,
  getCacheBase,
  getCmdPath,
  getDefaultShell,
  getExecutableExtensions,
  getPathEnvKey,
  getShellArgs,
  getSystemCliPaths,
  getUserCliPaths,
  killProcess,
  shouldDetachProcess,
}

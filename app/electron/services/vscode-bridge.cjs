'use strict'

/**
 * Ponte com o VS Code. Quem leva seleção, diffs e erros ao agente é a extensão oficial de cada
 * CLI; o app só faz o que é dele: achar o editor pelo caminho de instalação (nunca pelo `code` do
 * PATH, que pode ser o do Cursor), abrir um arquivo nele, ler dos arquivos de conexão o que não é
 * segredo e tirar do ambiente do agente o que o terminal do VS Code deixou.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { isPathInside } = require('./projects-path-security.cjs')

const NOT_FOUND_MESSAGE = 'VS Code não encontrado neste computador. Instale em code.visualstudio.com e tente de novo.'
const FAILED_MESSAGE = 'Não foi possível abrir o VS Code.'

/** Onde o instalador oficial põe o VS Code, a versão estável antes da Insiders. */
function vsCodeCandidates({ platform = process.platform, env = process.env, home = os.homedir() } = {}) {
  if (platform === 'win32') {
    const roots = [
      env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Programs'),
      env.ProgramFiles,
      env['ProgramFiles(x86)'],
    ].filter(Boolean)
    return [['Microsoft VS Code', 'Code.exe'], ['Microsoft VS Code Insiders', 'Code - Insiders.exe']]
      .flatMap(([folder, exe]) => roots.map((root) => path.win32.join(root, folder, exe)))
  }
  if (platform === 'darwin') {
    return ['Visual Studio Code', 'Visual Studio Code - Insiders'].flatMap((name) =>
      ['/Applications', path.posix.join(home, 'Applications')].map((root) =>
        path.posix.join(root, `${name}.app`, 'Contents/Resources/app/bin/code')))
  }
  return ['/usr/bin/code', '/usr/share/code/bin/code', '/snap/bin/code', '/usr/bin/code-insiders']
}

function findVsCode({ exists = fs.existsSync, ...options } = {}) {
  return vsCodeCandidates(options).find((candidate) => exists(candidate)) ?? null
}

/**
 * O ambiente sem o que o terminal integrado do VS Code (ou do Cursor) põe nele. Herdado quando o
 * app é aberto desse terminal, fazia o agente se conectar sozinho ao editor e pedir a senha do Git
 * numa janela dele. O `GIT_ASKPASS` só sai quando é o do VS Code.
 */
function withoutVsCodeTerminalEnv(env) {
  const next = { ...env }
  if (next.VSCODE_GIT_ASKPASS_MAIN || next.VSCODE_GIT_ASKPASS_NODE) delete next.GIT_ASKPASS
  if (next.TERM_PROGRAM === 'vscode') {
    delete next.TERM_PROGRAM
    delete next.TERM_PROGRAM_VERSION
  }
  for (const key of Object.keys(next)) {
    if (/^(CLAUDE_CODE_SSE_PORT$|ENABLE_IDE_INTEGRATION$|GEMINI_CLI_IDE_|VSCODE_(INJECTION|GIT_|IPC_|NONCE|SHELL|STABLE|INSPECTOR_OPTIONS))/.test(key)) {
      delete next[key]
    }
  }
  return next
}

/**
 * Abre um arquivo (na linha dada) ou uma pasta. O caminho já chega autorizado por quem chama. Sem
 * shell e sem link `vscode:`; `spawn` solto, porque o VS Code continua aberto depois.
 */
function openInVsCode(
  { target, line, isDirectory = false },
  { editor = findVsCode(), spawnProcess = spawn, env = process.env } = {},
) {
  if (!editor) return Promise.resolve({ ok: false, message: NOT_FOUND_MESSAGE })
  const position = Number.isInteger(line) && line > 0 ? `:${line}` : ''
  // Pasta sem `--reuse-window`: ele trocaria o projeto que já está aberto na janela.
  const args = isDirectory ? [target] : ['--reuse-window', '--goto', `${target}${position}`]
  const childEnv = withoutVsCodeTerminalEnv(env)
  delete childEnv.ELECTRON_RUN_AS_NODE
  return new Promise((resolve) => {
    const failed = () => resolve({ ok: false, message: FAILED_MESSAGE })
    try {
      const child = spawnProcess(editor, args, { detached: true, stdio: 'ignore', env: childEnv })
      child.once('error', failed)
      child.once('spawn', () => {
        child.unref()
        resolve({ ok: true })
      })
    } catch {
      failed()
    }
  })
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/**
 * Nome do editor com a ponte no ar e a pasta aberta que contém `folder`, ou `null`. Lê os arquivos
 * `~/.claude/ide/<porta>.lock` da extensão do Claude. Eles trazem o token da conexão: só
 * `ideName`, `workspaceFolders` e `pid` saem daqui, e erro de leitura nunca vai para log (a
 * mensagem do `JSON.parse` cita o conteúdo).
 */
function findIdeForFolder(folder, { lockDir = path.join(os.homedir(), '.claude', 'ide'), isAlive = isProcessAlive } = {}) {
  if (typeof folder !== 'string' || !folder.trim()) return null
  let names = []
  try {
    names = fs.readdirSync(lockDir).filter((name) => name.endsWith('.lock'))
  } catch {
    return null
  }
  for (const name of names) {
    try {
      const { ideName, workspaceFolders, pid } = JSON.parse(fs.readFileSync(path.join(lockDir, name), 'utf8'))
      if (!workspaceFolders.some((root) => isPathInside(root, folder))) continue
      // Sobra de um editor que fechou sem apagar o arquivo.
      if (Number.isInteger(pid) && !isAlive(pid)) continue
      return typeof ideName === 'string' && ideName ? ideName : 'VS Code'
    } catch {
      // Arquivo ilegível ou em formato desconhecido: não conta.
    }
  }
  return null
}

module.exports = {
  NOT_FOUND_MESSAGE,
  findIdeForFolder,
  findVsCode,
  openInVsCode,
  vsCodeCandidates,
  withoutVsCodeTerminalEnv,
}

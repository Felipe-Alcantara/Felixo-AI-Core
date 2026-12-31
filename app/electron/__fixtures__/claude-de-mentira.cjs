'use strict'

/**
 * Um `claude` de mentira para as sessões do celular. Imita o que foi medido no Claude Code 2.1.358:
 * `claude remote-control` é um servidor que fica no ar; cada conversa é um processo filho sem tela; os
 * ganchos do `--settings` disparam nela; e a conversa fica em
 * `projects/<pasta>/<id>/remote-control/<id>.jsonl`. Não fala com serviço nenhum.
 *
 * Quem testa faz o papel do celular pela pasta `FELIXO_FAKE_CLAUDE_DIR`:
 * - `servidores.log`: uma linha por servidor e por sessão que nasceu (`{ papel, pid, cwd, args }`);
 * - `recusar.txt`: enquanto existir, o servidor imprime o texto dele e sai com 1. Num terminal ele pergunta,
 *   e um "y" apaga o arquivo e sobe, como o Claude faz com a confiança na pasta;
 * - `celular/<nome>.json`: `{ cwd, sessao, passos }`, consumido pelo servidor daquela pasta. Passos:
 *   `{ pessoa }`, `{ claude }`, `{ ferramenta, entrada }`, `{ resultado }`, `{ gancho, dados }`.
 */

const { spawn, spawnSync } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const readline = require('node:readline')

const CONTROL = process.env.FELIXO_FAKE_CLAUDE_DIR
const args = process.argv.slice(2)
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const log = (role) =>
  fs.appendFileSync(path.join(CONTROL, 'servidores.log'), `${JSON.stringify({ papel: role, pid: process.pid, cwd: process.cwd(), args })}\n`)

if (args[0] === '--version') console.log('2.1.358 (Claude Code)')
else if (args[0] === 'remote-control') server()
else if (args[0] === '--print') session()
else process.exit(0)

function server() {
  const refusal = path.join(CONTROL, 'recusar.txt')
  if (fs.existsSync(refusal) && process.stdin.isTTY) {
    const question = readline.createInterface({ input: process.stdin, output: process.stdout })
    question.question(`Trust ${process.cwd()}? [y/N] `, (answer) => {
      question.close()
      if (answer.trim().toLowerCase() !== 'y') process.exit(1)
      fs.unlinkSync(refusal)
      serve()
    })
    return
  }
  if (fs.existsSync(refusal)) {
    console.error(fs.readFileSync(refusal, 'utf8'))
    process.exit(1)
  }
  serve()
}

function serve() {
  log('servidor')
  const settings = fs.readFileSync(option('--settings'), 'utf8')
  const sessions = new Map()
  const sessionFor = (id) => {
    if (!sessions.has(id)) {
      const child = spawn(
        process.execPath,
        [__filename, '--print', '--sdk-url', 'mentira', '--session-id', id, '--settings', option('--settings'), '--permission-mode', option('--permission-mode')],
        { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true },
      )
      sessions.set(id, child)
    }
    return sessions.get(id)
  }
  // Sem `--no-create-session-in-dir`, o servidor já abre uma sessão vazia.
  sessionFor(randomUUID())
  console.log('Continue coding in the Claude app or https://claude.ai/code/session_mentira')

  const inbox = path.join(CONTROL, 'celular')
  fs.mkdirSync(inbox, { recursive: true })
  setInterval(() => {
    for (const name of fs.readdirSync(inbox).filter((item) => item.endsWith('.json')).sort()) {
      const file = path.join(inbox, name)
      let message
      try {
        message = JSON.parse(fs.readFileSync(file, 'utf8'))
      } catch {
        continue // outro servidor já pegou, ou ainda está sendo gravado
      }
      if (fs.realpathSync(message.cwd) !== fs.realpathSync(process.cwd())) continue
      fs.unlinkSync(file)
      if (fs.readFileSync(option('--settings'), 'utf8') !== settings) {
        console.error('Session failed: Error: The settings file has changed since Remote Control started')
        continue
      }
      sessionFor(message.sessao).stdin.write(`${JSON.stringify(message.passos)}\n`)
    }
  }, 100)
}

function session() {
  log('sessao')
  const id = option('--session-id')
  const { hooks = {} } = JSON.parse(fs.readFileSync(option('--settings'), 'utf8'))
  const root = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')
  const file = path.join(root, 'projects', process.cwd().replace(/[^A-Za-z0-9_-]/g, '-'), id, 'remote-control', `${id}.jsonl`)
  fs.mkdirSync(path.dirname(file), { recursive: true })

  const fire = (event, data) => {
    const input = JSON.stringify({ session_id: id, transcript_path: file, cwd: process.cwd(), permission_mode: option('--permission-mode'), hook_event_name: event, ...data })
    // No Windows o Claude roda os ganchos pelo Git Bash; quem testa diz onde ele está.
    const bash = process.env.FELIXO_FAKE_CLAUDE_BASH
    for (const { command } of (hooks[event] ?? []).flatMap((group) => group.hooks)) {
      const run = bash ? spawnSync(bash, ['-c', command], { input, windowsHide: true }) : spawnSync(command, { shell: true, input, windowsHide: true })
      if (run.status !== 0) fs.appendFileSync(path.join(CONTROL, 'ganchos-com-erro.log'), `${event} ${run.status} ${run.stderr}\n`)
    }
  }
  const write = (type, content) =>
    fs.appendFileSync(file, `${JSON.stringify({ type, sessionId: id, cwd: process.cwd(), message: { role: type, content } })}\n`)

  let tool = 0
  fire('SessionStart', { source: 'startup' })
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    for (const step of JSON.parse(line)) {
      if (step.pessoa) {
        fire('UserPromptSubmit', { prompt: step.pessoa })
        write('user', step.pessoa)
      }
      if (step.claude) write('assistant', [{ type: 'text', text: step.claude }])
      if (step.ferramenta) write('assistant', [{ type: 'tool_use', id: `t${(tool += 1)}`, name: step.ferramenta, input: step.entrada ?? {} }])
      if (step.resultado) write('user', [{ type: 'tool_result', tool_use_id: `t${tool}`, content: step.resultado }])
      if (step.gancho) fire(step.gancho, step.dados)
    }
  })
}

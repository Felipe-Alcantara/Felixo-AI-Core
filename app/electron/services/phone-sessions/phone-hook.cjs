'use strict'

/**
 * Gancho das conversas criadas no celular: grava um arquivo por evento na pasta que o app observa.
 * O app copia este arquivo para a pasta dele e o Claude o roda com o Node, com a pasta dos eventos e
 * a chave do servidor nos argumentos. Não imprime nada (a saída entraria na conversa) e nunca falha:
 * um aviso perdido não pode atrapalhar o trabalho da pessoa.
 */

const fs = require('node:fs')
const path = require('node:path')

const [eventsDir, server] = process.argv.slice(2)
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (part) => (input += part))
process.stdin.on('end', () => {
  try {
    const data = JSON.parse(input)
    const at = Date.now()
    const event = {
      event: data.hook_event_name,
      server,
      sessionId: data.session_id,
      cwd: data.cwd,
      file: data.transcript_path,
      // Só o começo, para o título do bloco; a conversa é lida do arquivo do Claude.
      ...(typeof data.prompt === 'string' ? { title: data.prompt.replace(/\s+/g, ' ').trim().slice(0, 200) } : {}),
      ...(data.permission_mode ? { mode: data.permission_mode } : {}),
      ...(data.notification_type ? { kind: data.notification_type } : {}),
      at,
    }
    const name = `${at}-${process.hrtime.bigint()}`
    const temporary = path.join(eventsDir, `${name}.tmp`)
    fs.writeFileSync(temporary, JSON.stringify(event), { encoding: 'utf8', mode: 0o600 })
    fs.renameSync(temporary, path.join(eventsDir, `${name}.json`))
  } catch {
    // Ver o cabeçalho.
  }
})

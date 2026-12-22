'use strict'

/**
 * Hook PreToolUse das ferramentas de MCP que só rodam com o sim da pessoa. O app copia este arquivo
 * para a pasta dele e o Claude o roda com o Node; as regras chegam no argumento, em base64url.
 * Pede a confirmação com o aviso e preenche o que o agente não disse. Se falhar, quem bloqueia é o
 * `onFailure` do settings.
 */

const regras = JSON.parse(Buffer.from(process.argv[2], 'base64url').toString('utf8'))
let entrada = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (parte) => (entrada += parte))
process.stdin.on('end', () => {
  const { tool_name: nome, tool_input: pedido } = JSON.parse(entrada)
  const regra = regras.find((item) => item.ferramentas.includes(nome))
  if (!regra) return
  const ditos = Object.entries(pedido ?? {}).filter(([, valor]) => valor !== null && valor !== '')
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'ask',
        permissionDecisionReason: regra.aviso,
        updatedInput: { ...regra.padroes, ...Object.fromEntries(ditos) },
      },
    }),
  )
})

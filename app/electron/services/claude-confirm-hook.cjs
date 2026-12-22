'use strict'

/**
 * Hook PreToolUse das ferramentas de MCP que só rodam com o sim da pessoa. O app copia este arquivo
 * para a pasta dele e o Claude o roda com o Node; as regras chegam no argumento, em base64url.
 * Pede a confirmação com o aviso e preenche o que o agente não disse; num MCP de lista fechada,
 * recusa o que não está nela. Se falhar, quem bloqueia é o `onFailure` do settings.
 */

const regras = JSON.parse(Buffer.from(process.argv[2], 'base64url').toString('utf8'))
let entrada = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (parte) => (entrada += parte))
process.stdin.on('end', () => {
  const { tool_name: nome, tool_input: pedido } = JSON.parse(entrada)
  const regra = regras.find((item) => item.ferramentas.includes(nome))
  if (regra) {
    const ditos = Object.entries(pedido ?? {}).filter(([, valor]) => valor !== null && valor !== '')
    return decidir('ask', regra.aviso, { updatedInput: { ...regra.padroes, ...Object.fromEntries(ditos) } })
  }
  // Lista fechada: o que o app não conhece neste MCP não roda (o servidor ganha ferramentas sem avisar).
  for (const { fechada } of regras) {
    const servidor = fechada?.servidores.find((item) => nome.startsWith(`${item}__`))
    if (servidor && !fechada.livres.includes(nome.slice(servidor.length + 2))) {
      return decidir('deny', 'O app não libera esta ferramenta deste MCP. Não procure outro caminho: diga à pessoa que isso se faz no site do serviço.')
    }
  }
})

function decidir(permissionDecision, permissionDecisionReason, extra) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason, ...extra } }))
}

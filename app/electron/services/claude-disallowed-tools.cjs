'use strict'

// Vários pontos do app acrescentam o seu `--disallowedTools` (pasta só leitura, MCPs, conectores do
// Google). Vão todos num só: se a CLI ficasse com o último, as travas anteriores sumiriam sem aviso.

const FLAG = /^--(?:disallowedTools|disallowed-tools)(?:=(.*))?$/s

/** Separa nas vírgulas fora de parênteses: `Edit(//c/a,b/**)` é uma regra só. */
function separar(valor) {
  const regras = ['']
  let nivel = 0
  for (const letra of valor) {
    if (letra === '(') nivel += 1
    else if (letra === ')') nivel = Math.max(0, nivel - 1)
    if (letra === ',' && nivel === 0) regras.push('')
    else regras[regras.length - 1] += letra
  }
  return regras.map((regra) => regra.trim()).filter(Boolean)
}

/** Os argumentos com um `--disallowedTools` só, sem regra repetida. Com um ou nenhum, como vieram. */
function juntarDisallowedTools(args) {
  const outros = []
  const regras = new Set()
  let posicao = null
  let vezes = 0
  for (let i = 0; i < args.length; i += 1) {
    const arg = String(args[i])
    if (arg === '--') {
      outros.push(...args.slice(i))
      break
    }
    const achado = FLAG.exec(arg)
    if (!achado) {
      outros.push(args[i])
      continue
    }
    posicao ??= outros.length
    vezes += 1
    const valores = achado[1] === undefined ? [] : [achado[1]]
    // Sem `=`, a opção vale para os argumentos seguintes até a próxima opção.
    if (achado[1] === undefined) {
      while (i + 1 < args.length && !String(args[i + 1]).startsWith('-')) valores.push(String(args[(i += 1)]))
    }
    for (const regra of valores.flatMap(separar)) regras.add(regra)
  }
  if (vezes < 2) return args
  outros.splice(posicao, 0, `--disallowedTools=${[...regras].join(',')}`)
  return outros
}

module.exports = { juntarDisallowedTools }

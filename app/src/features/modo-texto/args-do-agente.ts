import { buildAgentArgs, type AgentDefinition, type EffortLevel } from '../canvas/services/agent-launch-options'

/** O que o `configurar` muda num agente que já existe. Tudo mora nos argumentos do bloco. */
export type EscolhasDoAgente = { modelo: string; esforco: string; acessoTotal: boolean }

const ACESSO_TOTAL = new Set(['--dangerously-skip-permissions', '--dangerously-bypass-approvals-and-sandbox', '--yolo', '--auto'])
const COM_VALOR = new Set(['--model', '-m', '--effort'])
const ESFORCO_CODEX = 'model_reasoning_effort='

/** Lê e separa: as três escolhas e os argumentos que o modo texto não mexe (pastas, fast, remoto…). */
export function lerArgsDoAgente(args: readonly string[] = []): EscolhasDoAgente & { resto: string[] } {
  const lido = { modelo: '', esforco: '', acessoTotal: false, resto: [] as string[] }
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    const valor = args[i + 1]
    // Depois de `--` é texto, não opção.
    if (arg === '--') {
      lido.resto.push(...args.slice(i))
      break
    }
    if (COM_VALOR.has(arg) && valor !== undefined) {
      if (arg === '--effort') lido.esforco = valor
      else lido.modelo = valor
      i += 1
    } else if (arg.startsWith('--model=')) {
      lido.modelo = arg.slice('--model='.length)
    } else if (arg === '-c' && valor?.startsWith(ESFORCO_CODEX)) {
      lido.esforco = valor.slice(ESFORCO_CODEX.length)
      i += 1
    } else if (ACESSO_TOTAL.has(arg)) {
      lido.acessoTotal = true
    } else {
      lido.resto.push(arg)
    }
  }
  return lido
}

/** Os argumentos com as escolhas novas; o que não é delas fica como estava. */
export function trocarArgsDoAgente(agente: AgentDefinition, args: readonly string[] | undefined, mudanca: Partial<EscolhasDoAgente>): string[] {
  const { resto, ...atual } = lerArgsDoAgente(args)
  const { modelo, esforco, acessoTotal } = { ...atual, ...mudanca }
  const novos = buildAgentArgs({ agentId: agente.id, model: modelo || undefined, effort: (esforco || undefined) as EffortLevel | undefined, yolo: acessoTotal }, agente)
  return [...(novos ?? []), ...resto]
}

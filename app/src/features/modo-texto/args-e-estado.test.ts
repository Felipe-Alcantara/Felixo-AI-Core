import { describe, expect, it } from 'vitest'
import { buildAgentArgs, getAgent } from '../canvas/services/agent-launch-options'
import { lerArgsDoAgente, trocarArgsDoAgente } from './args-do-agente'
import { descreverEstado, estaVivo, lerSaida } from './estado-dos-agentes'

const claude = getAgent('claude')!
const codex = getAgent('codex')!

describe('argumentos do agente', () => {
  it('lê de volta o que o app monta', () => {
    expect(lerArgsDoAgente(buildAgentArgs({ agentId: 'claude', model: 'opus', effort: 'high', yolo: true }) ?? [])).toEqual({
      modelo: 'opus', esforco: 'high', acessoTotal: true, resto: [],
    })
    expect(lerArgsDoAgente(buildAgentArgs({ agentId: 'codex', effort: 'low', fast: true }) ?? [])).toEqual({
      modelo: '', esforco: 'low', acessoTotal: false, resto: ['-c', 'service_tier=priority'],
    })
  })

  it('troca só o que foi pedido e preserva pastas, fast e o resto', () => {
    const args = ['--model', 'opus', '--add-dir', 'C:/outra', '--remote-control', 'Nome', '--dangerously-skip-permissions']
    expect(trocarArgsDoAgente(claude, args, { modelo: 'sonnet' })).toEqual([
      '--model', 'sonnet', '--dangerously-skip-permissions', '--add-dir', 'C:/outra', '--remote-control', 'Nome',
    ])
    expect(trocarArgsDoAgente(claude, args, { modelo: '', acessoTotal: false })).toEqual(['--add-dir', 'C:/outra', '--remote-control', 'Nome'])
    expect(trocarArgsDoAgente(codex, ['-c', 'model_reasoning_effort=low', '-c', 'service_tier=priority'], { esforco: 'high' })).toEqual([
      '-c', 'model_reasoning_effort=high', '-c', 'service_tier=priority',
    ])
  })

  it('não mexe no que vem depois de --', () => {
    expect(trocarArgsDoAgente(claude, ['--', '--model', 'x'], { modelo: 'opus' })).toEqual(['--model', 'opus', '--', '--model', 'x'])
  })
})

describe('estado sem xterm', () => {
  const osc = (corpo: string) => `texto\x1b]7501;${corpo}\x1b\\mais`

  it('segue o anúncio do programa e o título', () => {
    const vivo = { vivo: true }
    expect(descreverEstado(undefined, vivo)).toBe('rodando')
    const trabalhando = lerSaida(vivo, osc('state=working'))
    expect(trabalhando.situacao).toBe('trabalhando')
    expect(lerSaida(trabalhando, osc('state=blocked:kind=question'))).toMatchObject({ situacao: 'pede', pedido: 'question' })
    expect(lerSaida(vivo, '\x1b]0;◐ Corrigir o botão\x07')).toMatchObject({ situacao: 'trabalhando', assunto: 'Corrigir o botão' })
  })

  it('devolve o mesmo objeto quando nada muda, para não repintar a cada pedaço', () => {
    const vivo = { vivo: true }
    expect(lerSaida(vivo, 'saída comum')).toBe(vivo)
    const trabalhando = lerSaida(vivo, osc('state=working'))
    expect(lerSaida(trabalhando, osc('state=working'))).toBe(trabalhando)
  })

  it('a saída que chega depois do fim não ressuscita o processo', () => {
    const morto = { vivo: false, codigo: 0 }
    expect(lerSaida(morto, osc('state=working'))).toBe(morto)
  })

  it('o terminal aberto vence, e quem saiu não está vivo', () => {
    expect(estaVivo({ activity: 'exited', previewLines: [] }, { vivo: true })).toBe(false)
    expect(estaVivo(undefined, { vivo: true })).toBe(true)
    expect(estaVivo(undefined, undefined)).toBe(false)
    expect(descreverEstado(undefined, { vivo: false, codigo: 1 })).toContain('(1)')
    expect(descreverEstado(undefined, undefined)).toBe('parado')
  })
})

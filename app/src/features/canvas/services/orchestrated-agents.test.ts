import { describe, expect, it } from 'vitest'

import { CHAIN_ACCOUNT_VALUE, SHELL_AGENT_VALUE, readAgentLaunchPreferences } from './agent-launch-preferences'
import { buildOrchestratedAgentOptions, orchestratedAgentReportsCost } from './orchestrated-agents'

const defaults = readAgentLaunchPreferences({ getItem: () => null })
const TASKS = [{ titulo: 'Task A' }, { titulo: 'Task B', contexto: 'detalhe da B' }, { titulo: 'Task C' }]

describe('buildOrchestratedAgentOptions', () => {
  it('abre um terminal por task, com a mesma CLI, o mesmo modelo e a pasta do coordenador', () => {
    const options = buildOrchestratedAgentOptions(
      TASKS,
      { ...defaults, agentValue: 'codex', model: 'gpt-5.5', effort: 'high' },
      'P:/projeto',
    )

    expect(options).toHaveLength(3)
    for (const option of options) {
      expect(option.command).toBe('codex')
      expect(option.providerId).toBe('codex')
      expect(option.cwd).toBe('P:/projeto')
      expect(option.args).toEqual(options[0].args)
      expect(option.preset?.color).toBe('violet')
    }
    expect(options[0].args?.join(' ')).toContain('gpt-5.5')
  })

  it('task do bloco Tarefas Notion sai como no "Enviar para agente", sem trocar a das outras', () => {
    const tasks = [{ titulo: 'Do Notion', contexto: 'corpo da task', notionConnectionId: 'conn-1' }, { titulo: 'Escrita à mão' }]
    const [notion, typed] = buildOrchestratedAgentOptions(tasks, { ...defaults, agentValue: 'claude', accountId: 'conta-1' })
    expect(notion).toMatchObject({ command: 'codex', notionConnectionId: 'conn-1', preset: { id: 'native:tasks-notion' } })
    expect(notion.label).toBe('Orquestração 1/2 · Do Notion')
    expect(notion.preset?.contextPrompt).toContain('corpo da task')
    expect(notion.preset?.firstRequest).toBeUndefined()
    expect(notion.accountId).toBeUndefined()
    expect(typed).toMatchObject({ command: 'claude', accountId: 'conta-1' })
    expect(typed.notionConnectionId).toBeUndefined()
    // A task do Notion abre na pasta do repositório dela e na conta lembrada do Codex.
    const [placed, other] = buildOrchestratedAgentOptions(
      [{ ...tasks[0], pasta: 'P:/repo' }, tasks[1]],
      { ...defaults, accountByProvider: { codex: { accountId: 'codex-2' } } },
      'P:/coordenador',
    )
    expect(placed).toMatchObject({ cwd: 'P:/repo', accountId: 'codex-2' })
    expect(other.cwd).toBe('P:/coordenador')
    // Aberta pela fila, o pedido já vai enviado, como nas demais.
    const [queued] = buildOrchestratedAgentOptions(tasks, defaults, undefined, true)
    expect(queued.preset?.firstRequest).toContain('Execute agora')
  })

  it('numera o lote no rótulo e corta título comprido', () => {
    const [first, , last] = buildOrchestratedAgentOptions(
      [{ titulo: 'x'.repeat(100) }, { titulo: 'b' }, { titulo: 'c' }],
      defaults,
    )

    expect(first.label.startsWith('Orquestração 1/3 · ')).toBe(true)
    expect(first.label.length).toBeLessThan(70)
    expect(first.label.endsWith('…')).toBe(true)
    expect(last.label).toBe('Orquestração 3/3 · c')
  })

  it('o contexto da task vai no preset e proíbe abrir outros agentes', () => {
    const [, second] = buildOrchestratedAgentOptions(TASKS, defaults)

    expect(second.preset?.contextPrompt).toContain('Título: Task B')
    expect(second.preset?.contextPrompt).toContain('detalhe da B')
    expect(second.preset?.contextPrompt).toContain('não abra outros agentes')
    expect(second.preset?.skillIds).toEqual([])
  })

  it('shell no launcher cai no Claude, porque sub-agente precisa de uma CLI de agente', () => {
    const [option] = buildOrchestratedAgentOptions([{ titulo: 'a' }], { ...defaults, agentValue: SHELL_AGENT_VALUE })

    expect(option.command).toBe('claude')
    expect(option.providerId).toBe('claude')
  })

  it('conta fixa segue para o terminal; a cadeia e a conta vazia não', () => {
    const [fixed] = buildOrchestratedAgentOptions([{ titulo: 'a' }], { ...defaults, accountId: 'conta-1' })
    const [chain] = buildOrchestratedAgentOptions([{ titulo: 'a' }], { ...defaults, accountId: CHAIN_ACCOUNT_VALUE })
    const [none] = buildOrchestratedAgentOptions([{ titulo: 'a' }], { ...defaults, accountId: '' })

    expect(fixed.accountId).toBe('conta-1')
    expect(chain.accountId).toBeUndefined()
    expect(none.accountId).toBeUndefined()
  })

  it('os sub-agentes herdam a sessão do GitHub do último lançamento', () => {
    const [chosen] = buildOrchestratedAgentOptions([{ titulo: 'a' }], { ...defaults, githubSessionChoice: 'sessao-1' })
    const [none] = buildOrchestratedAgentOptions([{ titulo: 'a' }], defaults)

    expect(chosen.githubSessionChoice).toBe('sessao-1')
    expect(none).not.toHaveProperty('githubSessionChoice')
  })

  it('esforço que o modelo não aceita é descartado em vez de quebrar a linha de comando', () => {
    const [option] = buildOrchestratedAgentOptions(
      [{ titulo: 'a' }],
      { ...defaults, agentValue: 'claude', model: '', effort: 'nao-existe' },
    )

    expect(option.args?.join(' ')).not.toContain('nao-existe')
  })

  it('só a task aberta pela fila sai com o pedido enviado', () => {
    const [byPerson] = buildOrchestratedAgentOptions([{ titulo: 'a' }], defaults)
    const [byQueue] = buildOrchestratedAgentOptions([{ titulo: 'a' }], defaults, undefined, true)

    expect(byPerson.preset).not.toHaveProperty('firstRequest')
    expect(byQueue.preset?.firstRequest).toContain('Execute agora a task')
  })

  it('lote vazio não abre nada', () => {
    expect(buildOrchestratedAgentOptions([], defaults)).toEqual([])
  })
})

it('só o Claude Code informa custo; o Terminal do launcher cai na CLI padrão', () => {
  expect(orchestratedAgentReportsCost({ ...defaults, agentValue: 'claude' })).toBe(true)
  expect(orchestratedAgentReportsCost({ ...defaults, agentValue: SHELL_AGENT_VALUE })).toBe(true)
  expect(orchestratedAgentReportsCost({ ...defaults, agentValue: 'codex' })).toBe(false)
})

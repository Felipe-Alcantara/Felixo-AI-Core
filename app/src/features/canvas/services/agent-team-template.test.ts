import { describe, expect, it } from 'vitest'
import { parseModuleFile, type AgentModule } from './agent-module'
import { readAgentLaunchPreferences } from './agent-launch-preferences'
import { buildModuleTeamLaunch, buildTeamEdges, buildTeamLaunch, withTeamPlan } from './agent-team-template'

function moduloComTime(): AgentModule {
  const preset = (name: string, agentId: string, extra: object = {}) => ({
    role: 'agente', name, agentId, yolo: false, contextPrompt: `Contexto de ${name}.`, ...extra,
  })
  const parsed = parseModuleFile(
    JSON.stringify({
      format: 'felixo-module', version: 1, id: 'dupla', name: 'Dupla', description: 'x', areas: ['programacao'],
      moduleVersion: '1.0.0', minAppVersion: '0.1.0', author: 'x', license: 'MIT',
      presets: [
        preset('Avulso', 'claude'),
        preset('Autor', 'codex', { role: 'produtor', color: 'sky', model: 'gpt-x' }),
        preset('Revisor', 'claude', { role: 'checador', mcpIds: ['notion'], execution: { confirmRisky: true } }),
      ],
      team: { links: [[1, 2], [1, 2]] },
      requirements: {}, cost: { text: 'x' }, permissions: {},
    }),
    { skillIds: new Set<string>(), promptIds: new Set<string>() },
  )
  if (!parsed.ok) throw new Error(parsed.message)
  return parsed.module
}

describe('agent-team-template', () => {
  it('cria coordenador, dois produtores e checador com a configuração escolhida', () => {
    const { options } = buildTeamLaunch({
      command: 'claude',
      cwd: 'proj',
      label: 'x',
      chainTicket: 't',
      accountMode: 'chain',
      preset: { name: 'p', contextPrompt: 'Extra.', skillIds: ['s'] },
    })
    expect(options.map((item) => item.label)).toEqual([
      'Coordenador',
      'Produtor 1',
      'Produtor 2',
      'Checador',
    ])
    expect(options.every((item) => item.command === 'claude' && item.cwd === 'proj')).toBe(true)
    expect(options.some((item) => item.chainTicket)).toBe(false)
    expect(options[3].preset?.contextPrompt).toContain('CHECADOR')
    expect(options[3].preset?.contextPrompt).toContain('Extra.')
    expect(options[1].preset?.skillIds).toEqual(['s'])
    expect(options[1].preset?.contextPrompt).toContain('felixo revisao enviar')
    expect(options[3].preset?.contextPrompt).toContain('felixo revisao recusar')
  })

  it('avisa cada agente com quem está ligado e cita o plano compartilhado, sem pedido que rode sozinho', () => {
    const { options } = buildTeamLaunch({ label: 'x', preset: { name: 'p', contextPrompt: 'Extra.', skillIds: [] } })
    const prompts = withTeamPlan(options, 'C:/dados app/plano.md').map((item) => item.preset?.contextPrompt ?? '')

    expect(prompts[0]).toContain('Você está ligado no canvas a: Produtor 1, Produtor 2.')
    expect(prompts[1]).toContain('Você está ligado no canvas a: Coordenador, Checador.')
    expect(prompts[2]).toContain('Você está ligado no canvas a: Coordenador, Checador.')
    expect(prompts[3]).toContain('Você está ligado no canvas a: Produtor 1, Produtor 2.')
    expect(prompts.every((prompt) => prompt.includes('"C:/dados app/plano.md"') && prompt.includes('Extra.'))).toBe(true)
    expect(prompts.some((prompt) => prompt.endsWith('\r'))).toBe(false)
    expect(options.some((item) => item.preset?.firstRequest)).toBe(false)
  })

  it('liga o bloco de plano aos quatro agentes', () => {
    let n = 0
    const edges = buildTeamEdges(['a', 'b', 'c', 'd'], [[0, 1]], () => `e${n++}`, 'plano')

    expect(edges.map((edge) => `${edge.source}>${edge.target}`)).toEqual(['a>b', 'plano>a', 'plano>b', 'plano>c', 'plano>d'])
    expect(new Set(edges.map((edge) => edge.id)).size).toBe(edges.length)
  })

  it('abre o time de um módulo: um preset por papel, só os ligados, na pasta e na conta do último agente', () => {
    const saved = { ...readAgentLaunchPreferences(), accountByProvider: { codex: { accountId: 'conta-codex' } } }
    const built = buildModuleTeamLaunch(moduloComTime(), saved, 'proj')
    if (!built.ok) throw new Error(built.message)
    const { options, links } = built.team

    expect(options.map((item) => [item.label, item.command, item.cwd, item.accountId])).toEqual([
      ['Autor', 'codex', 'proj', 'conta-codex'],
      ['Revisor', 'claude', 'proj', undefined],
    ])
    expect(links).toEqual([[0, 1]])
    expect(options[0].args).toEqual(['--model', 'gpt-x'])
    expect(options[0].preset?.color).toBe('sky')
    expect(options[0].preset?.contextPrompt).toContain('Contexto de Autor.')
    expect(options[0].preset?.contextPrompt).toContain('Você está ligado no canvas a: Revisor.')
    expect(options[1].preset?.contextPrompt).toContain('Você está ligado no canvas a: Autor.')
    expect(options[1]).toMatchObject({ mcpIds: ['notion'], confirmRisky: true, presetSource: { name: 'Revisor', yolo: false } })
    expect(options[0]).not.toHaveProperty('presetSource')
  })

  it('não abre o time de módulo quando a conta lembrada é a cadeia, em vez de cair no login do sistema', () => {
    const saved = { ...readAgentLaunchPreferences(), accountByProvider: { claude: { accountId: '@cadeia' } } }

    expect(buildModuleTeamLaunch(moduloComTime(), saved)).toMatchObject({ ok: false, message: expect.stringContaining('cadeia') })
  })

  it('o time inteiro herda a sessão do GitHub escolhida', () => {
    const { options } = buildTeamLaunch({ label: 'x', githubSessionChoice: 'sessao-1', githubSessionLogin: 'ana' })

    expect(options.every((item) => item.githubSessionChoice === 'sessao-1' && item.githubSessionLogin === 'ana')).toBe(true)
  })

  it('liga coordenador aos produtores e os produtores ao checador', () => {
    const { links } = buildTeamLaunch({ label: 'x' })
    expect(links).toEqual([
      [0, 1],
      [0, 2],
      [1, 3],
      [2, 3],
    ])
    let n = 0
    const edges = buildTeamEdges(['a', 'b', 'c', 'd'], links, () => `e${n++}`)
    expect(edges.map((edge) => `${edge.source}>${edge.target}`)).toEqual(['a>b', 'a>c', 'b>d', 'c>d'])
  })
})

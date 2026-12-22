import { describe, expect, it, vi } from 'vitest'
import { defaultAutomations } from '../../shared/data/automations'
import type { AutomationDefinition } from '../../shared/types/automations'
import type { AgentPreset } from './agent-preset'
import { applyPresetLaunch, decodeNotionChoice, describeCanvasBlock, describeNotionDatabase, encodeNotionChoice, findLocalPrompts, findMissingPromptIds, needsLaunchStep, preparePresetLaunch, presetAllowsYolo } from './preset-launch'
import { buildTerminalNodeData } from './terminal-node-data'
import { resolveTerminalInitialText } from './quality-standard-prompt'
import { contextFileKindForPrompt, splitInitialContext } from './context-file-delivery'
import { buildTerminalHandoffPrompt } from './terminal-handoff'
import { resolveVisiblePrompts } from './prompt-overrides'

const prompt = (id: string, name: string, texto: string): AutomationDefinition => ({ id, name, prompt: texto, description: '', scope: 'chat', isDefault: false }) as unknown as AutomationDefinition
const PROMPTS = [prompt('p-1', 'Um', 'Texto um editado.\n\nSkills disponíveis neste sistema (citado no prompt)'), prompt('p-2', 'Dois', 'Texto dois.')]

const PRESET: AgentPreset = {
  id: 'x',
  name: 'Escritor',
  description: '',
  icon: '',
  agentId: 'claude',
  model: '',
  effort: '',
  fast: false,
  yolo: true,
  contextPrompt: 'Escreva tasks.',
  skillIds: ['s-do-preset'],
  mcpIds: ['obs'],
  cwd: '',
  promptIds: ['p-1', 'sumiu', 'p-2'],
  inputs: [
    { id: 'anotacoes', label: 'Anotações', type: 'texto', required: true, main: true },
    { id: 'tom', label: 'Tom', type: 'escolha', options: ['direto'], default: 'direto', required: false },
    { id: 'obs', label: 'Observação', type: 'linha', required: false },
  ],
  requirements: ['notion-tasks'],
  limits: { maxSubagents: 10 },
  contextArtifacts: { skillsManifest: 'preset' },
}

const ok = vi.fn(async (ids: string[]) => ids.map((id) => ({ id, ok: true, name: id, message: '' })))
const deps = { prompts: PROMPTS, checkRequirements: ok }

describe('prompts que o arquivo do preset não leva', () => {
  it('lista os próprios e os de fábrica editados que o preset cita, e só eles', () => {
    const [editado, igual] = defaultAutomations
    const catalogo = resolveVisiblePrompts(defaultAutomations, [
      { ...editado, prompt: 'texto meu' },
      // Gravado por cima sem mudar nada: o outro computador já tem este texto.
      { ...igual, isDefault: false },
      ...PROMPTS,
    ])
    const promptIds = [editado.id, igual.id, 'p-1', 'sumiu']
    expect(findLocalPrompts({ promptIds }, catalogo).map((item) => item.id)).toEqual([editado.id, 'p-1'])
    expect(findLocalPrompts({}, catalogo)).toEqual([])
  })
})

describe('preparar a abertura de um preset', () => {
  it('resolve prompts com a edição da pessoa, separa o pedido e ignora o que sumiu', async () => {
    const resultado = await preparePresetLaunch(PRESET, { anotacoes: '  faça isto  ' }, deps)
    expect(resultado.ok).toBe(true)
    if (!resultado.ok) return
    expect(ok).toHaveBeenCalledWith(['notion-tasks'])
    expect(findMissingPromptIds(PRESET, PROMPTS)).toEqual(['sumiu'])
    expect(resultado.preset.catalogPrompt).toContain('Texto um editado.')
    expect(resultado.preset.catalogPrompt).toContain('Texto dois.')
    expect(resultado.preset.firstRequest).toBe('faça isto')
    expect(resultado.preset.entries).toEqual([{ label: 'Tom', value: 'direto' }])
    expect(resultado.preset.maxSubagents).toBe(10)
  })

  it('não abre com entrada obrigatória vazia, ferramenta ausente ou perfil ainda sem suporte', async () => {
    expect(await preparePresetLaunch(PRESET, { anotacoes: '   ' }, deps)).toEqual({ ok: false, message: 'Preencha: Anotações.' })
    const falta = await preparePresetLaunch(PRESET, { anotacoes: 'a' }, { ...deps, checkRequirements: async () => [{ id: 'notion-tasks', ok: false, name: 'CLI do Notion', message: 'Instale com pip.' }] })
    expect(falta).toEqual({ ok: false, message: 'Falta para abrir: CLI do Notion — Instale com pip.' })
    const semConferir = await preparePresetLaunch(PRESET, { anotacoes: 'a' }, { ...deps, checkRequirements: async () => [] })
    expect(semConferir).toMatchObject({ ok: false })
    expect(await preparePresetLaunch({ ...PRESET, execution: { mode: 'quick-question' } }, { anotacoes: 'a' }, deps)).toMatchObject({ ok: false, message: expect.stringContaining('pergunta rápida') })
    expect(await preparePresetLaunch({ ...PRESET, execution: { folder: 'isolated' } }, { anotacoes: 'a' }, deps)).toMatchObject({ ok: false })
  })

  it('permissões mínimas não deixam o yolo ligar; preset sem campo v2 abre direto', () => {
    expect(presetAllowsYolo({ execution: { permissions: 'minimal' } })).toBe(false)
    expect(presetAllowsYolo(PRESET)).toBe(true)
    expect(presetAllowsYolo(null)).toBe(true)
    expect(needsLaunchStep(PRESET)).toBe(true)
    expect(needsLaunchStep({ id: 'v', name: 'v1', description: '', icon: '', agentId: 'codex', model: '', effort: '', fast: false, yolo: false, contextPrompt: '', skillIds: [], mcpIds: [], cwd: '' })).toBe(false)
  })

  it('o que a abertura prepara entra sem trocar o que o configurador decidiu', () => {
    const opcoes = applyPresetLaunch(
      { label: 'A', command: 'claude', presetSource: PRESET, preset: { name: 'Escritor', contextPrompt: 'editado no formulário', skillIds: [] } },
      { name: 'Escritor', contextPrompt: 'original', skillIds: ['x'], catalogPrompt: 'cat', firstRequest: 'pedido' },
    )
    expect(opcoes).not.toHaveProperty('presetSource')
    expect(opcoes.preset).toEqual({ name: 'Escritor', contextPrompt: 'editado no formulário', skillIds: [], catalogPrompt: 'cat', firstRequest: 'pedido' })
    expect(describeCanvasBlock({ id: 'n1', type: 'file', label: 'Plano' }, 'C:/p.md')).toBe('Bloco "Plano" do canvas (arquivo: C:/p.md)')
    expect(describeCanvasBlock({ id: 'n2', type: 'note', label: 'Nota' })).toBe('Bloco "Nota" do canvas (tipo note, id n2)')
  })

  it('o terminal recebe artefatos separados, o pedido enviado uma vez e só as skills do preset', async () => {
    const resultado = await preparePresetLaunch(PRESET, { anotacoes: 'faça isto' }, deps)
    if (!resultado.ok) throw new Error(resultado.message)
    const skills = [
      { id: 's-do-preset', name: 'Do preset', description: '', path: '/s/a.md', source: 'builtin' },
      { id: 's-outra', name: 'Outra skill', description: '', path: '/s/b.md', source: 'builtin' },
    ] as never
    const dados = buildTerminalNodeData(
      { label: 'A', command: 'claude', preset: resultado.preset },
      { quality: { prompt: 'q', enabled: true }, qualityPrompt: 'PADRÃO DE QUALIDADE', availableSkills: skills },
    )
    const texto = dados.handoffText ?? ''
    expect(texto.endsWith('\r')).toBe(true)
    expect(dados.initialText ?? '').not.toContain('faça isto')
    // O relançamento usa o mesmo contexto, sem o pedido.
    expect(dados.contextWithoutRequest).toBe(dados.initialText)
    expect(texto).not.toContain('Outra skill')
    // O spawn não acrescenta nada depois do pedido nem tira o Enter.
    expect(resolveTerminalInitialText({ isRestoredAgent: false, qualityStandardEnabled: true, qualityStandardPrompt: 'PADRÃO DE QUALIDADE', hasCommand: true, existingInitialText: texto, identity: { agentName: 'A' } })).toBe(texto)
    // É o que a sessão do terminal pergunta antes de partir o texto em arquivos.
    expect(contextFileKindForPrompt(texto)).toBe('initial-context')
    const partes = splitInitialContext(texto)
    const por = (kind: string) => partes.filter((parte) => parte.kind === kind).map((parte) => parte.content).join('\n')
    expect(por('agent-preset')).toContain('Entradas:\n- Tom: direto')
    expect(por('agent-preset')).toContain('max 10 sub-agentes no total')
    // Um marcador citado dentro de um prompt não parte o artefato do catálogo.
    expect(por('catalog-prompt')).toContain('(citado no prompt)')
    expect(por('catalog-prompt')).toContain('Texto dois.')
    expect(por('manual-prompt')).toContain('faça isto')
  })

  it('uma passagem de responsabilidade que cita o marcador continua sendo passagem', () => {
    const passagem = buildTerminalHandoffPrompt({ targetLabel: 'B', transcript: 'antes\n\n=== Primeiro pedido ===\ncitado' })
    expect(contextFileKindForPrompt(`${passagem}\r`)).toBe('handoff')
    // Sem nenhum contexto antes (lembrete desligado), a abertura com pedido continua partida em arquivos.
    expect(contextFileKindForPrompt('=== Primeiro pedido ===\nsó o pedido\r')).toBe('initial-context')
  })

  it('sem o padrão de qualidade o agente ainda recebe identidade e skills', async () => {
    const dados = buildTerminalNodeData(
      { label: 'A', command: 'claude', preset: { name: 'P', contextPrompt: 'c', skillIds: [], qualityStandard: false } },
      { quality: { prompt: 'q', enabled: true }, qualityPrompt: 'PADRÃO DE QUALIDADE', availableSkills: [] },
    )
    expect(dados.initialText).not.toContain('PADRÃO DE QUALIDADE')
    expect(dados.initialText).toContain('Sua identidade no canvas')
    expect(dados.handoffText).toBeUndefined()
  })
})

describe('entrada "Database do Notion"', () => {
  const NOTION: AgentPreset = {
    ...PRESET,
    promptIds: undefined,
    requirements: undefined,
    inputs: [
      { id: 'anotacoes', label: 'Anotações', type: 'texto', required: true, main: true },
      { id: 'database', label: 'Database do Notion', type: 'notion', required: true },
    ],
  }
  const deps = { prompts: [], checkRequirements: async () => [] }

  it('codifica e decodifica conexão e database; escolha pela metade fica vazia', () => {
    expect(decodeNotionChoice(encodeNotionChoice('con-1', 'ds-9'))).toEqual({ connectionId: 'con-1', dataSourceId: 'ds-9' })
    expect(encodeNotionChoice('con-1', '')).toBe('')
    expect(decodeNotionChoice(undefined)).toEqual({ connectionId: '', dataSourceId: '' })
  })

  it('o agente lê o database_id (o que a CLI recebe) e a conexão vai para o terminal, fora do texto', async () => {
    const texto = describeNotionDatabase({ connectionLabel: 'Pessoal', name: 'Tarefas', databaseId: 'db-1', dataSourceId: 'ds-1' })
    expect(texto).toContain('database_id db-1')
    const launch = await preparePresetLaunch(NOTION, { anotacoes: 'fazer X', database: texto }, deps, 'con-1')
    if (!launch.ok) throw new Error(launch.message)
    const options = applyPresetLaunch({ label: 'Escritor', presetSource: NOTION }, launch.preset)
    expect(options.notionConnectionId).toBe('con-1')
    expect(options.preset?.entries).toEqual([{ label: 'Database do Notion', value: texto }])
    expect(JSON.stringify(options.preset)).not.toContain('con-1')
  })

  it('sem database escolhido não abre', async () => {
    const launch = await preparePresetLaunch(NOTION, { anotacoes: 'fazer X', database: '' }, deps)
    expect(launch).toEqual({ ok: false, message: 'Preencha: Database do Notion.' })
  })
})

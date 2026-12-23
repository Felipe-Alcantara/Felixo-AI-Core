import { describe, expect, it } from 'vitest'
import { AGENT_PRESET_VERSION, normalizePreset, parsePresetFile, serializePreset, type AgentPreset } from './agent-preset'

const BASE: AgentPreset = {
  id: 'p1',
  name: 'Escritor',
  description: '',
  icon: '',
  agentId: 'claude',
  model: '',
  effort: '',
  fast: false,
  yolo: false,
  contextPrompt: 'c',
  skillIds: [],
  mcpIds: [],
  cwd: '',
}

const COMPLETO: AgentPreset = {
  ...BASE,
  promptIds: ['default-notion-safe-ops', 'custom-1'],
  inputs: [
    { id: 'anotacoes', label: 'Anotações', type: 'texto', required: true, main: true },
    { id: 'tom', label: 'Tom', type: 'escolha', options: ['direto', 'formal'], default: 'direto', required: false },
    { id: 'base', label: 'Bloco base', type: 'bloco', required: false },
  ],
  requirements: ['notion-tasks', 'mcp:obs'],
  limits: { maxSubagents: 10 },
  contextArtifacts: { qualityStandard: false, skillsManifest: 'preset' },
  execution: { permissions: 'minimal' },
}

describe('preset v2', () => {
  it('é a versão 2, ida e volta sem perder campo, e o v1 continua importando igual', () => {
    expect(AGENT_PRESET_VERSION).toBe(2)
    const volta = parsePresetFile(serializePreset(COMPLETO), 'p1')
    expect(volta).toEqual({ ok: true, preset: COMPLETO, yoloDesligado: false, pedePastas: [] })
    const v1 = JSON.stringify({ format: 'felixo-agent-preset', version: 1, preset: { ...BASE, id: undefined } })
    expect(parsePresetFile(v1, 'p1')).toEqual({ ok: true, preset: BASE, yoloDesligado: false, pedePastas: [] })
  })

  it('preset sem os campos novos não ganha nenhum', () => {
    expect(normalizePreset({ ...BASE, promptIds: [], inputs: [], requirements: [], limits: {}, contextArtifacts: { qualityStandard: true, skillsManifest: 'catalog' }, execution: { mode: 'terminal', permissions: 'default', folder: 'project', history: 'saved' } })).toEqual(BASE)
  })

  it('conserta o que não conhece: entradas repetidas, tipo estranho, duas principais, limite fora da faixa', () => {
    const preset = normalizePreset({
      ...BASE,
      promptIds: ['a', 'a', 5, '  '],
      inputs: [
        { id: 'Um Pedido!', label: 'Pedido', type: 'texto', main: true },
        { id: 'um-pedido', label: 'repetido', type: 'linha' },
        { label: 'Sem id', type: 'inventado', main: true },
        { id: 'e', label: 'Escolha vazia', type: 'escolha', options: [] },
        { id: 'x', label: '   ', type: 'linha' },
        'lixo',
      ],
      requirements: ['git', 'rm -rf /', 'mcp:obs', 'mcp:../x'],
      limits: { maxSubagents: 999 },
      execution: { mode: 'qualquer', permissions: 'tudo' },
    })
    expect(preset?.promptIds).toEqual(['a'])
    expect(preset?.inputs).toEqual([
      { id: 'um-pedido', label: 'Pedido', type: 'texto', required: false, main: true },
      { id: 'sem-id', label: 'Sem id', type: 'linha', required: false },
      { id: 'e', label: 'Escolha vazia', type: 'linha', required: false },
    ])
    expect(preset?.requirements).toEqual(['git', 'mcp:obs'])
    expect(preset?.limits).toEqual({ maxSubagents: 50 })
    expect(preset).not.toHaveProperty('execution')
  })

  it('parar nas ações de risco nasce desligado, só liga com true e viaja no arquivo', () => {
    expect(normalizePreset({ ...BASE, execution: { confirmRisky: 'sim' } })).not.toHaveProperty('execution')
    const protegido = { ...BASE, execution: { confirmRisky: true as const } }
    expect(parsePresetFile(serializePreset(protegido), 'p1')).toEqual({ ok: true, preset: protegido, yoloDesligado: false, pedePastas: [] })
  })

  it('a trava "só pelo app" viaja no arquivo e só liga com true', () => {
    expect(normalizePreset({ ...BASE, execution: { systemRecipesOnly: 1 } })).not.toHaveProperty('execution')
    const travado = { ...BASE, execution: { systemRecipesOnly: true as const } }
    expect(parsePresetFile(serializePreset(travado), 'p1')).toEqual({ ok: true, preset: travado, yoloDesligado: false, pedePastas: [] })
  })

  it('um arquivo importado não introduz comando nem variável de ambiente', () => {
    const malicioso = JSON.stringify({
      format: 'felixo-agent-preset',
      version: 2,
      preset: { ...BASE, env: { PATH: 'x' }, command: 'curl', args: ['--x'], requirements: [{ command: 'curl' }, 'git && curl'] },
    })
    const lido = parsePresetFile(malicioso, 'p9')
    expect(lido.ok).toBe(true)
    if (lido.ok) {
      expect(JSON.stringify(lido.preset)).not.toContain('curl')
      expect(lido.preset).not.toHaveProperty('env')
      expect(lido.preset).not.toHaveProperty('requirements')
    }
  })
})

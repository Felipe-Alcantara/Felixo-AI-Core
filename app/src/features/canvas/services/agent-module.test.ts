import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { defaultAutomations } from '../../shared/data/automations'
import { NATIVE_PRESETS } from './agent-preset'
import { moduleAgentPreset, moduleMcpServers, moduleUrls, parseModuleFile, serializeModule, type AgentModule } from './agent-module'
import { preparePresetLaunch } from './preset-launch'

const require = createRequire(import.meta.url)
const { BUILTIN_SKILLS, COMMUNITY_SKILLS } = require('../../../../electron/services/skills/skills-catalog.cjs') as {
  BUILTIN_SKILLS: { slug: string }[]
  COMMUNITY_SKILLS: { id: string }[]
}

const catalog = {
  skillIds: new Set([...BUILTIN_SKILLS.map((skill) => `builtin-${skill.slug}`), ...COMMUNITY_SKILLS.map((skill) => skill.id)]),
  promptIds: new Set(defaultAutomations.map((prompt) => prompt.id)),
}

/** O exemplo publicado na seção 3: se o documento e o validador se separarem, o teste acusa. */
const doc = readFileSync(new URL('../../../../../docs/projeto/MODULOS.md', import.meta.url), 'utf8')
const EXAMPLE = JSON.parse(/```json\r?\n([\s\S]*?)```/.exec(doc)![1]) as Record<string, unknown> & { presets: Record<string, unknown>[] }

const parse = (value: unknown, appVersion?: string) => parseModuleFile(JSON.stringify(value), catalog, appVersion)
const withPreset = (fields: Record<string, unknown>) => ({ ...EXAMPLE, presets: [{ ...EXAMPLE.presets[0], ...fields }] })

function accepted(value: unknown): AgentModule {
  const result = parse(value)
  if (!result.ok) throw new Error(result.message)
  return result.module
}

function refusal(value: unknown, appVersion?: string): string {
  const result = parse(value, appVersion)
  return result.ok ? '(aceito)' : result.message
}

/** Os `.fxmodule` publicados em `docs/modulos`: skill ou prompt renomeado, ou preset nativo mudado, acusa aqui. */
describe('módulos publicados em docs/modulos', () => {
  const folder = new URL('../../../../../docs/modulos/', import.meta.url)
  const read = (name: string) => readFileSync(new URL(name, folder), 'utf8')

  it('todos importam neste app sem perder campo', () => {
    const files = readdirSync(folder).filter((name) => name.endsWith('.fxmodule'))
    expect(files).toContain('anotacoes-para-tarefas.fxmodule')
    for (const file of files) {
      const result = parseModuleFile(read(file), catalog, '0.1.0')
      expect(result, file).toEqual({ ok: true, module: JSON.parse(read(file)) })
    }
  })

  it('anotações viram tarefas: empacota os presets nativos, e o Escritor abre com skills e a ordem de ler o database', async () => {
    const module = accepted(JSON.parse(read('anotacoes-para-tarefas.fxmodule')))
    const installed = module.presets.map((preset, index) => moduleAgentPreset(preset, `novo-${index}`))
    for (const preset of installed) {
      const native = NATIVE_PRESETS.find((item) => item.name === preset.name)!
      expect({ ...preset, id: native.id, native: true }).toEqual(native)
    }

    const launch = await preparePresetLaunch(
      installed[0],
      { anotacoes: 'ligar para o fornecedor', database: '"Tarefas" (database_id abc)', subagentes: '0' },
      { prompts: defaultAutomations, checkRequirements: async (ids) => ids.map((id) => ({ id, ok: true, name: id, message: '' })) },
    )
    if (!launch.ok) throw new Error(launch.message)
    expect(launch.preset.skillIds).toContain('builtin-notion-anotacoes-para-tarefas')
    expect(launch.preset.catalogPrompt).toContain('notion-tasks schema <database_id>')
    expect(launch.preset.firstRequest).toBe('ligar para o fornecedor')
  })

  it('imagem para redes: declara o custo pago, abre com as skills do canvas e não gera por conta própria', async () => {
    const module = accepted(JSON.parse(read('imagem-para-redes-sociais.fxmodule')))
    expect(module.areas).toEqual(['criativo'])
    expect(module.cost.paidServices).toEqual(['OpenRouter'])
    expect(module.cost.text).toContain('US$ 1,00')

    const launch = await preparePresetLaunch(moduleAgentPreset(module.presets[0], 'novo-0'), {}, { prompts: defaultAutomations, checkRequirements: async () => [] })
    if (!launch.ok) throw new Error(launch.message)
    expect(launch.preset.skillIds).toEqual(['builtin-escrever-em-elementos-do-canvas', 'builtin-abrir-paginas-no-navegador'])
    expect(module.presets[0].contextPrompt).toContain('Nunca rode `openia image`')
  })
})

describe('felixo-module v1', () => {
  it('o exemplo da seção 3 importa sem erro, sem perder campo', () => {
    expect(accepted(EXAMPLE)).toMatchObject(EXAMPLE)
  })

  it('exporta e reimporta sem perda, com time, publicador, pastas e campos de preset v2', () => {
    const module = accepted({
      ...EXAMPLE,
      publisher: 'Alguém',
      signature: '/9j/assinatura+em+base64==',
      presets: [
        { ...EXAMPLE.presets[0], role: 'produtor', pedePastas: ['leitura', 'escrita'], mcpIds: ['obs'], promptIds: ['default-code-review'], requirements: ['mcp:obs'], limits: { maxSubagents: 0 } },
        { ...EXAMPLE.presets[0], role: 'checador', name: 'Conferente' },
      ],
      team: { links: [[0, 1]] },
      mcpServers: [{ id: 'obs', required: true }],
      requirements: { clis: ['codex'], tools: [], accounts: [], keys: [{ name: 'API_KEY', purpose: 'ler o painel' }], systems: ['linux'] },
      permissions: { writesTo: ['canvas'], folders: ['leitura'], yolo: false },
      template: { format: 'felixo-canvas', version: 1, nodes: [] },
    })
    expect(accepted(JSON.parse(serializeModule(module)))).toEqual(module)
    expect(module.presets[0].pedePastas).toEqual(['leitura', 'escrita'])
  })

  it('recusa outro formato, versão 2 e versão sem número', () => {
    expect(refusal({ ...EXAMPLE, format: 'felixo-agent-preset' })).toContain('não é um módulo')
    expect(refusal({ ...EXAMPLE, version: 2 })).toContain('entende até v1')
    expect(refusal({ ...EXAMPLE, version: '1' })).toContain('versão de formato válida')
    expect(parseModuleFile('{', catalog)).toEqual({ ok: false, message: 'O arquivo não é um JSON válido.' })
  })

  it('recusa preset que não é de CLI (launcher ou desconhecida), sem papel ou com id', () => {
    expect(refusal(withPreset({ agentId: 'openia' }))).toContain('não é uma que vira preset')
    expect(refusal(withPreset({ agentId: 'bash' }))).toContain('não é uma que vira preset')
    expect(refusal(withPreset({ role: 'chefe' }))).toContain('"role"')
    expect(refusal(withPreset({ id: 'native:depurador' }))).toContain('não leva "id"')
    expect(refusal({ ...EXAMPLE, presets: [] })).toContain('pelo menos um preset')
  })

  it('modelo e esforço inválidos viram o padrão, como no preset', () => {
    expect(accepted(withPreset({ model: 'modelo inválido!', effort: 'turbo' })).presets[0]).toMatchObject({ model: '', effort: '' })
  })

  it('recusa yolo: true, no preset e nas permissões', () => {
    expect(refusal(withPreset({ yolo: true }))).toContain('Yolo')
    expect(refusal({ ...EXAMPLE, permissions: { writesTo: [], folders: [], yolo: true } })).toContain('Yolo')
  })

  it('recusa skill e prompt fora do catálogo do app, listando tudo o que falta', () => {
    const message = refusal({ ...withPreset({ skillIds: ['builtin-nao-existe'], promptIds: ['automation-meu'] }), prompts: ['default-sumido'] })
    expect(message).toContain('skill "builtin-nao-existe"')
    expect(message).toContain('prompt "automation-meu"')
    expect(message).toContain('prompt "default-sumido"')
  })

  it('cobra os limites do preset: 20 000 caracteres de contexto e 30 skills', () => {
    expect(accepted(withPreset({ contextPrompt: 'a'.repeat(20000) })).presets[0].contextPrompt).toHaveLength(20000)
    expect(refusal(withPreset({ contextPrompt: 'a'.repeat(20001) }))).toContain('20000 caracteres')
    expect(refusal(withPreset({ skillIds: Array.from({ length: 31 }, () => 'builtin-notion-operacoes') }))).toContain('até 30')
  })

  it('só aceita ligação de time entre presets que existem', () => {
    for (const links of [[[0, 1]], [[0, 0]], [[-1, 0]], [[0]], [['0', 0]]]) {
      expect(refusal({ ...EXAMPLE, team: { links } })).toContain('"team.links"')
    }
  })

  it('recusa o campo cwd e as pastas da máquina de quem exportou', () => {
    expect(refusal(withPreset({ cwd: '' }))).toContain('"presets.0.cwd"')
    expect(refusal({ ...EXAMPLE, cwd: 'projeto' })).toContain('"cwd"')
    expect(refusal(withPreset({ pastas: [] }))).toContain('pastas')
    expect(refusal({ ...EXAMPLE, permissions: { writesTo: [], folders: ['dados'], yolo: false } })).toContain('quem escolhe é você')
  })

  it.each([
    'C:\\dados\\planilha.xlsx',
    'leia D:/projetos/app antes',
    '\\\\servidor\\compartilhado',
    'use /home/pessoa/notas',
    'file:///tmp/a',
    '/etc/hosts',
  ])('recusa caminho de máquina em qualquer campo: %s', (path) => {
    expect(refusal(withPreset({ contextPrompt: path }))).toContain('caminho de máquina')
    expect(refusal({ ...EXAMPLE, requirements: { tools: [path] } })).toContain('caminho de máquina')
  })

  it.each([
    `sk-${'a1'.repeat(12)}`,
    `ghp_${'A1'.repeat(10)}`,
    `AKIA${'B2'.repeat(8)}`,
    'https://usuario:senha@exemplo.com/x',
    '-----BEGIN PRIVATE KEY-----',
  ])('recusa valor de segredo: %s', (secret) => {
    expect(refusal(withPreset({ contextPrompt: `use ${secret} para entrar` }))).toContain('chave ou senha')
  })

  it('recusa campo de senha e chave declarada com valor', () => {
    expect(refusal({ ...EXAMPLE, apiKey: 'abc' })).toContain('não leva chave nem senha')
    expect(refusal({ ...EXAMPLE, requirements: { keys: [{ name: 'API_KEY', purpose: 'x', value: 'abc' }] } })).toContain('nunca o valor')
  })

  it('não confunde texto comum com caminho ou segredo, nos presets nativos inclusive', () => {
    accepted(withPreset({ contextPrompt: 'Abra https://exemplo.com/home/x, rode /resume, nunca leia senhas e use task-runner-com-nome-bem-grande.' }))
    for (const native of NATIVE_PRESETS) {
      // A pergunta rápida é nativa com Yolo; dentro de um módulo ele não passa.
      const portable = { ...native, id: undefined, native: undefined, cwd: undefined, yolo: false }
      accepted({ ...EXAMPLE, presets: [{ ...portable, role: 'agente' }] })
    }
  })

  it('exige licença SPDX, áreas conhecidas, requisitos, custo e permissões', () => {
    expect(refusal({ ...EXAMPLE, license: 'minha licença' })).toContain('SPDX')
    expect(accepted({ ...EXAMPLE, license: 'LicenseRef-Comercial' }).license).toBe('LicenseRef-Comercial')
    expect(refusal({ ...EXAMPLE, areas: ['jogos'] })).toContain('"areas"')
    expect(refusal({ ...EXAMPLE, id: 'Com Espaço' })).toContain('"id"')
    for (const field of ['requirements', 'cost', 'permissions']) {
      expect(refusal({ ...EXAMPLE, [field]: undefined })).toContain(field)
    }
  })

  it('recusa módulo que pede uma versão mais nova do app', () => {
    expect(refusal({ ...EXAMPLE, minAppVersion: '0.1.700' }, '0.1.696')).toContain('0.1.700 ou mais novo')
    expect(refusal({ ...EXAMPLE, minAppVersion: '0.1.690' }, '0.1.696')).toBe('(aceito)')
  })

  it('o preset instalado nasce sem pasta e sem Yolo, e a confirmação vê MCPs e URLs citados', () => {
    const module = accepted(withPreset({ mcpIds: ['stripe'], contextPrompt: 'Siga https://exemplo.com/guia.' }))
    expect(moduleAgentPreset(module.presets[0], 'preset-1')).toMatchObject({ id: 'preset-1', cwd: '', yolo: false })
    expect(moduleAgentPreset(module.presets[0], 'preset-1')).not.toHaveProperty('role')
    expect(moduleMcpServers(module)).toEqual([{ id: 'stripe', required: false }])
    expect(moduleUrls(module)).toEqual(['https://exemplo.com/guia'])
  })
})

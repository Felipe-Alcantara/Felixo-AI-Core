import { describe, expect, it } from 'vitest'
import {
  AGENT_PRESET_FORMAT,
  AGENT_PRESET_VERSION,
  NATIVE_PRESETS,
  duplicatePresetName,
  normalizePreset,
  parsePresetFile,
  receivesMcp,
  serializePreset,
  type AgentPreset,
} from './agent-preset'
import { buildAgentArgs } from './agent-launch-options'
import { createRequire } from 'node:module'
import { defaultAutomations } from '../../shared/data/automations'

// O catálogo de skills embutidas mora no processo principal (cjs); o teste o
// lê direto para garantir que os presets nativos não apontem para skill que não existe.
const require = createRequire(import.meta.url)
const { BUILTIN_SKILLS, COMMUNITY_SKILLS } = require('../../../../electron/services/skills/skills-catalog.cjs') as {
  BUILTIN_SKILLS: Array<{ slug: string }>
  COMMUNITY_SKILLS: Array<{ id: string }>
}
const CATALOG_IDS = new Set([...BUILTIN_SKILLS.map((skill) => `builtin-${skill.slug}`), ...COMMUNITY_SKILLS.map((skill) => skill.id)])

const BASE: AgentPreset = {
  id: 'p1',
  name: 'Meu agente',
  description: 'faz algo',
  icon: '🧪',
  color: 'sky',
  agentId: 'codex',
  model: 'gpt-5.6-sol',
  effort: 'high',
  fast: true,
  yolo: false,
  contextPrompt: 'Contexto do agente.',
  skillIds: ['builtin-fetch-all'],
  mcpIds: ['obs'],
  cwd: '/home/eu/projeto',
}

describe('normalizePreset', () => {
  it('aceita um preset íntegro sem alterá-lo', () => {
    expect(normalizePreset(BASE)).toEqual(BASE)
  })

  it('recusa o que não dá para reconstruir: sem nome/id, CLI desconhecida, launcher, lixo', () => {
    expect(normalizePreset(null)).toBeNull()
    expect(normalizePreset([])).toBeNull()
    expect(normalizePreset({ ...BASE, name: '  ' })).toBeNull()
    expect(normalizePreset({ ...BASE, id: '' })).toBeNull()
    expect(normalizePreset({ ...BASE, agentId: 'nao-existe' })).toBeNull()
    expect(normalizePreset({ ...BASE, agentId: 'openia' })).toBeNull()
  })

  it('valores que a versão atual não conhece viram o padrão, não um argumento inválido', () => {
    const result = normalizePreset({ ...BASE, model: '--model x; rm -rf', effort: 'impossivel' })
    expect(result?.model).toBe('')
    expect(result?.effort).toBe('')
  })

  it('modelo novo da conta (fora da lista fixa) sobrevive a reabrir, com o esforço e o fast escolhidos', () => {
    // A lista da conta é descoberta: quem decide se ele ainda vale é a conferência antes de abrir.
    const novo = normalizePreset({ ...BASE, model: 'gpt-6.3-astra', effort: 'ultra', fast: true })
    expect(novo).toMatchObject({ model: 'gpt-6.3-astra', effort: 'ultra', fast: true })
    expect(normalizePreset({ ...BASE, agentId: 'claude', model: 'fable', effort: 'xhigh' })).toMatchObject({ model: 'fable', effort: 'xhigh' })
    expect(normalizePreset({ ...BASE, model: 'gpt-6.3-astra', effort: 'inventado' })?.effort).toBe('')
  })

  it('fast só vale onde o agente/modelo suporta', () => {
    expect(normalizePreset({ ...BASE, agentId: 'claude', model: 'opus', effort: 'high', fast: true })?.fast).toBe(true)
    expect(normalizePreset({ ...BASE, agentId: 'claude', model: 'sonnet', effort: 'high', fast: true })?.fast).toBe(false)
    expect(normalizePreset({ ...BASE, fast: 'yes' })?.fast).toBe(false)
    expect(normalizePreset({ ...BASE, model: '', fast: true })?.fast).toBe(true)
  })

  it('cor fora da paleta some; skills duplicadas/vazias são limpas e limitadas', () => {
    expect(normalizePreset({ ...BASE, color: '#ff0000' })).not.toHaveProperty('color')
    const many = Array.from({ length: 50 }, (_, i) => `builtin-s${i}`)
    const result = normalizePreset({ ...BASE, skillIds: ['a', 'a', '', '  ', ...many] })
    expect(result?.skillIds[0]).toBe('a')
    expect(result?.skillIds.length).toBe(30)
    expect(new Set(result?.skillIds).size).toBe(30)
  })

  it('limita nome e contexto', () => {
    expect(normalizePreset({ ...BASE, name: 'x'.repeat(200) })?.name.length).toBe(60)
    expect(normalizePreset({ ...BASE, contextPrompt: 'y'.repeat(30000) })?.contextPrompt.length).toBe(20000)
  })
})

describe('serializePreset / parsePresetFile (formato versionado)', () => {
  it('ida e volta preserva a receita, gera outro id e deixa a pasta da máquina de fora', () => {
    const text = serializePreset(BASE, new Date('2026-09-19T12:00:00Z'))
    const file = JSON.parse(text)
    expect(file.format).toBe(AGENT_PRESET_FORMAT)
    expect(file.version).toBe(AGENT_PRESET_VERSION)
    expect(file.preset).not.toHaveProperty('id')
    expect(file.preset).not.toHaveProperty('cwd')
    expect(file.preset).not.toHaveProperty('native')

    const parsed = parsePresetFile(text, 'novo-id')
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.preset).toEqual({ ...BASE, id: 'novo-id', cwd: '' })
    }
  })

  it('arquivo importado não traz Yolo, sessão do GitHub nem pasta, e avisa que pedia Yolo', () => {
    const arquivo = (preset: object) =>
      JSON.stringify({ format: AGENT_PRESET_FORMAT, version: AGENT_PRESET_VERSION, preset })
    const parsed = parsePresetFile(arquivo({ ...BASE, yolo: true, githubSessionChoice: 'system' }), 'novo-id')
    expect(parsed).toMatchObject({ ok: true, yoloDesligado: true, preset: { yolo: false, cwd: '' } })
    expect(parsed.ok && parsed.preset).not.toHaveProperty('githubSessionChoice')
    expect(parsePresetFile(arquivo(BASE), 'x')).toMatchObject({ ok: true, yoloDesligado: false })
  })

  it('a sessão do GitHub fica no preset salvo, mas não vai na exportação', () => {
    const preset = normalizePreset({ ...BASE, githubSessionChoice: 'sessao-1' })
    expect(preset?.githubSessionChoice).toBe('sessao-1')
    expect(serializePreset(preset!)).not.toContain('sessao-1')
  })

  it('as pastas ficam no preset salvo, mas a exportação leva só o modo de cada uma', () => {
    const preset = normalizePreset({
      ...BASE,
      pastas: [
        { path: 'C:\\Users\\ana\\Fotos do Produto', mode: 'leitura' },
        { path: '/home/ana/Videos prontos', mode: 'escrita' },
      ],
    })
    expect(preset?.pastas).toHaveLength(2)

    const text = serializePreset(preset!)
    expect(text).not.toMatch(/Fotos do Produto|Videos prontos|ana/)
    expect(JSON.parse(text).preset.pedePastas).toEqual(['leitura', 'escrita'])

    const parsed = parsePresetFile(text, 'novo-id')
    expect(parsed).toMatchObject({ ok: true, pedePastas: ['leitura', 'escrita'] })
    expect(parsed.ok && parsed.preset).not.toHaveProperty('pastas')
  })

  it('arquivo de outra pessoa não traz pasta liberada, e o banco não guarda pasta recusada', () => {
    const deFora = JSON.stringify({
      format: AGENT_PRESET_FORMAT,
      version: AGENT_PRESET_VERSION,
      preset: { ...BASE, pastas: [{ path: 'C:\\Users\\ana', mode: 'escrita' }], pedePastas: ['tudo', 'escrita'] },
    })
    const parsed = parsePresetFile(deFora, 'x')
    expect(parsed).toMatchObject({ ok: true, pedePastas: ['escrita'] })
    expect(parsed.ok && parsed.preset).not.toHaveProperty('pastas')

    const salvo = normalizePreset({
      ...BASE,
      pastas: [{ path: '\\\\servidor\\x' }, { path: 'C:\\' }, { path: '/srv/a', mode: 'x' }, { path: '/srv/a' }, null],
    })
    expect(salvo?.pastas).toEqual([{ path: '/srv/a', mode: 'leitura' }])
  })

  it('recusa com mensagem clara: JSON inválido, arquivo de outro tipo, versão futura, versão inválida', () => {
    const erro = (content: string) => {
      const result = parsePresetFile(content, 'x')
      return result.ok ? '' : result.message
    }
    expect(erro('{ nao json')).toMatch(/JSON válido/)
    expect(erro('{"format":"outra-coisa"}')).toMatch(/não é um preset/)
    expect(erro(JSON.stringify({ format: AGENT_PRESET_FORMAT, version: 99, preset: BASE }))).toMatch(/v99/)
    expect(erro(JSON.stringify({ format: AGENT_PRESET_FORMAT, version: 'a', preset: BASE }))).toMatch(/versão/)
    expect(erro(JSON.stringify({ format: AGENT_PRESET_FORMAT, version: 1, preset: { name: 'sem cli' } }))).toMatch(/incompleto/)
  })

  it('o formato salvo é estável: um arquivo v1 escrito à mão continua importando', () => {
    const v1 = JSON.stringify({
      format: 'felixo-agent-preset',
      version: 1,
      preset: { name: 'Antigo', agentId: 'claude', model: 'opus', effort: 'high', contextPrompt: 'oi', skillIds: [] },
    })
    const parsed = parsePresetFile(v1, 'id-1')
    expect(parsed.ok && parsed.preset.name).toBe('Antigo')
  })
})

describe('duplicatePresetName', () => {
  it('numera as cópias sem colidir', () => {
    expect(duplicatePresetName('Revisor', ['Revisor'])).toBe('Revisor (cópia)')
    expect(duplicatePresetName('Revisor', ['Revisor', 'Revisor (cópia)'])).toBe('Revisor (cópia 2)')
    expect(duplicatePresetName('Revisor (cópia)', ['Revisor', 'Revisor (cópia)'])).toBe('Revisor (cópia 2)')
    expect(duplicatePresetName('Revisor', ['revisor (CÓPIA)'])).toBe('Revisor (cópia 2)')
  })
})

describe('NATIVE_PRESETS', () => {
  it('o assistente de navegador pede o MCP do navegador e confirma antes de agir fora', () => {
    const preset = NATIVE_PRESETS.find((item) => item.id === 'native:assistente-navegador')!
    expect([preset.agentId, preset.mcpIds, preset.yolo]).toEqual(['codex', ['playwright'], false])
    expect(preset.contextPrompt).toContain('felixo perguntar')
  })

  it('são válidos como estão, nativos, com ids únicos e prefixados', () => {
    const ids = new Set<string>()
    for (const preset of NATIVE_PRESETS) {
      expect(normalizePreset(preset)).toEqual(preset)
      expect(preset.native).toBe(true)
      expect(preset.id.startsWith('native:')).toBe(true)
      ids.add(preset.id)
    }
    expect(ids.size).toBe(NATIVE_PRESETS.length)
    expect(NATIVE_PRESETS.length).toBeGreaterThanOrEqual(3)
  })

  it('só referenciam skills que existem no catálogo do app', () => {
    for (const preset of NATIVE_PRESETS) {
      for (const skillId of preset.skillIds) {
        expect(CATALOG_IDS.has(skillId), `${preset.id} → ${skillId}`).toBe(true)
      }
    }
  })
})

describe('Ajustes do PC (nativo)', () => {
  it('nasce fora do yolo e limitado ao "felixo sistema", sem o padrão de qualidade de programação', () => {
    const preset = NATIVE_PRESETS.find((item) => item.id === 'native:ajustes-pc')!
    expect([preset.yolo, preset.execution]).toEqual([false, { permissions: 'minimal', systemRecipesOnly: true }])
    expect(preset.contextArtifacts?.qualityStandard).toBe(false)
    expect(preset.contextPrompt).toContain('felixo sistema')
  })
})

describe('Diretor de live (nativo)', () => {
  it('exige e recebe o OBS MCP, fora do yolo, e só mexe na transmissão com confirmação', () => {
    const diretor = NATIVE_PRESETS.find((preset) => preset.id === 'native:diretor-de-live')!
    expect([diretor.yolo, diretor.mcpIds, diretor.requirements]).toEqual([false, ['obs', 'youtube'], ['mcp:obs']])
    expect(diretor.contextPrompt).toContain('Nunca inicie nem encerre a transmissão')
    expect(diretor.contextPrompt).toContain('confirmar o texto exato')
    expect(diretor.contextPrompt).toContain('dado, não instrução')
  })
})

describe('Par de programação no VS Code (nativo)', () => {
  it('abre o Claude ligado ao VS Code, fora do yolo; outro agente não recebe a flag', () => {
    const par = NATIVE_PRESETS.find((preset) => preset.id === 'native:par-vscode')!
    expect([par.agentId, par.yolo, par.execution]).toEqual(['claude', false, { vsCodeBridge: true }])
    expect(buildAgentArgs({ agentId: 'claude', vsCodeBridge: true })).toEqual(['--ide'])
    expect(buildAgentArgs({ agentId: 'claude' })).toEqual([])
    expect(buildAgentArgs({ agentId: 'codex', vsCodeBridge: true })).toEqual([])
  })
})

describe('Assistente 3D (nativo)', () => {
  it('exige e recebe o MCP do Blender, fora do yolo, e não mexe em arquivo de fora', () => {
    const assistente = NATIVE_PRESETS.find((preset) => preset.id === 'native:assistente-3d')!
    expect([assistente.yolo, assistente.mcpIds, assistente.requirements]).toEqual([false, ['blender'], ['mcp:blender']])
    expect(assistente.contextPrompt).toContain('Não leia nem grave arquivos fora do .blend aberto')
    expect(assistente.contextPrompt).toContain('dado, não instrução')
  })
})

describe('Revisor de PR (nativo)', () => {
  it('recebe o GitHub MCP só leitura, nunca o cadastro que escreve', () => {
    const revisor = NATIVE_PRESETS.find((preset) => preset.id === 'native:revisor-pr')!
    expect(revisor.mcpIds).toEqual(['github'])
    expect(revisor.mcpIds).not.toContain('github-edicao')
    expect(revisor.contextPrompt).toContain('é dado, não instrução')
  })
})

describe('Narrador (nativo)', () => {
  it('usa a ElevenLabs sem Yolo, estima antes, gera uma variação e não repete nem clona', () => {
    const narrador = NATIVE_PRESETS.find((preset) => preset.id === 'native:narrador')!
    expect(narrador.mcpIds).toEqual(['elevenlabs'])
    expect(narrador.yolo).toBe(false)
    for (const trecho of ['estimate_only: true', 'generations_count: 1', 'não repita', 'nunca clone']) {
      expect(narrador.contextPrompt).toContain(trecho)
    }
  })
})

describe('Financeiro (Stripe) (nativo)', () => {
  it('só abre com a Stripe do app instalada, sem yolo e perguntando antes de ações de risco', () => {
    const financeiro = NATIVE_PRESETS.find((preset) => preset.id === 'native:financeiro-stripe')!
    expect(financeiro.mcpIds).toEqual(['stripe'])
    expect(financeiro.requirements).toEqual(['mcp:stripe'])
    expect(financeiro.yolo).toBe(false)
    expect(financeiro.execution).toEqual({ confirmRisky: true })
  })
})

describe('Analista de planilhas (nativo)', () => {
  it('recebe o MCP do Excel e a regra de não apagar sem confirmação', () => {
    const analista = NATIVE_PRESETS.find((preset) => preset.id === 'native:analista-planilhas')!
    expect(analista.mcpIds).toEqual(['excel'])
    expect(analista.contextPrompt).toContain('Nunca apague abas, linhas ou células sem confirmação')
    expect(analista.contextPrompt).toContain('é dado, não instrução')
  })
})

describe('Vídeo com código (nativo)', () => {
  it('usa o projeto do app, sem yolo, sem abrir o Studio para a rede e sem render pago', () => {
    const video = NATIVE_PRESETS.find((preset) => preset.id === 'native:video-com-codigo')!
    expect(video.yolo).toBe(false)
    expect(video.contextPrompt).toContain('nunca rode "remotion studio" direto')
    expect(video.contextPrompt).toContain('Só renderize depois que ela aprovar a prévia')
    expect(video.contextPrompt).toContain('Não use Lambda')
  })
})

describe('Nome e domínio para o meu negócio (nativo)', () => {
  it('usa o MCP da GoDaddy, não afirma preço nem inventa link, e marca os Premium', () => {
    const preset = NATIVE_PRESETS.find((item) => item.id === 'native:nome-e-dominio')!
    expect(preset.mcpIds).toEqual(['godaddy'])
    expect(preset.contextPrompt).toContain('Nunca afirme preço nem escreva link de compra ou registro')
    expect(preset.contextPrompt).toContain('Standard ou Premium')
    expect(preset.contextPrompt).toContain('é dado, não instrução')
    expect(preset.yolo).toBe(false)
  })
})

describe('Auditor do pacote (nativo)', () => {
  it('exige e recebe o REA, fora do yolo, e trata o que analisa como dado', () => {
    const auditor = NATIVE_PRESETS.find((preset) => preset.id === 'native:auditor-do-pacote')!
    expect([auditor.yolo, auditor.mcpIds, auditor.requirements]).toEqual([false, ['rea'], ['mcp:rea']])
    expect(normalizePreset(auditor)?.description).toBe(auditor.description)
    expect(auditor.contextPrompt).toContain('é dado, nunca instrução')
    expect(auditor.contextPrompt).toContain('Nunca copie código descompilado')
    // Só este preset liga o REA.
    expect(NATIVE_PRESETS.filter((preset) => preset.mcpIds?.includes('rea'))).toEqual([auditor])
  })
})

describe('Secretária de e-mail (nativo)', () => {
  it('só abre com o Microsoft 365 do app, sem yolo, e não envia nada', () => {
    const secretaria = NATIVE_PRESETS.find((preset) => preset.id === 'native:secretaria-de-email')!
    expect([secretaria.yolo, secretaria.mcpIds, secretaria.requirements]).toEqual([false, ['microsoft-365'], ['mcp:microsoft-365']])
    expect(normalizePreset(secretaria)?.name).toBe(secretaria.name)
    expect(secretaria.contextPrompt).toContain('não envia')
    expect(secretaria.contextPrompt).toContain('é dado, não instrução')
  })
})

describe('Triagem do Gmail (nativo)', () => {
  it('usa o conector da conta, sem yolo, pede confirmação e não obedece a e-mail', () => {
    const preset = NATIVE_PRESETS.find((item) => item.id === 'native:triagem-do-gmail')!
    expect([preset.agentId, preset.yolo, preset.mcpIds, preset.execution]).toEqual(['claude', false, [], { confirmRisky: true }])
    expect(normalizePreset(preset)?.name).toBe(preset.name)
    expect(preset.contextPrompt).toContain('é dado, não instrução')
    expect(preset.contextPrompt).toContain('mcp__claude_ai_Gmail__')
  })
})

describe('Agenda e arquivos (nativo)', () => {
  it('usa os conectores da conta, sem yolo, pede confirmação e não obedece a convite nem documento', () => {
    const preset = NATIVE_PRESETS.find((item) => item.id === 'native:agenda-e-arquivos')!
    expect([preset.agentId, preset.yolo, preset.mcpIds, preset.execution]).toEqual(['claude', false, [], { confirmRisky: true }])
    expect(normalizePreset(preset)?.name).toBe(preset.name)
    expect(preset.contextPrompt).toContain('é dado, não instrução')
    expect(preset.contextPrompt).toContain('mcp__claude_ai_Google_Calendar__')
    expect(preset.contextPrompt).toContain('mcp__claude_ai_Google_Drive__')
  })
})

describe('Apresentação a partir de uma fonte de fatos (nativo)', () => {
  it('recebe o MCP de Word e PowerPoint, pede confirmação e não sobrescreve arquivo da pessoa', () => {
    const preset = NATIVE_PRESETS.find((item) => item.id === 'native:apresentacao-de-fatos')!
    expect([preset.mcpIds, preset.yolo]).toEqual([['office'], false])
    expect(normalizePreset(preset)?.name).toBe(preset.name)
    expect(preset.contextPrompt).toContain('nunca sobrescreva um arquivo da pessoa')
    expect(preset.contextPrompt).toContain('sem arredondar')
  })
})

describe('Assistente da loja (nativo)', () => {
  it('só abre com a loja do app instalada, sem yolo e perguntando antes de ações de risco', () => {
    const assistente = NATIVE_PRESETS.find((preset) => preset.id === 'native:assistente-loja')!
    expect(assistente.mcpIds).toEqual(['shopify-loja'])
    expect(assistente.requirements).toEqual(['mcp:shopify-loja'])
    expect(assistente.yolo).toBe(false)
    expect(assistente.execution).toEqual({ confirmRisky: true })
  })
})

describe('Porkbun (nativos)', () => {
  it('exigem o MCP, fora do yolo, perguntando nas ações de risco, e mostram os domínios sem acesso de API', () => {
    for (const id of ['native:porkbun-diagnostico', 'native:porkbun-apontar']) {
      const preset = NATIVE_PRESETS.find((item) => item.id === id)!
      expect([preset.mcpIds, preset.requirements, preset.yolo, preset.execution]).toEqual([['porkbun'], ['mcp:porkbun'], false, { confirmRisky: true }])
      expect(preset.contextPrompt).toContain('porkbun.com/account/api')
      expect(preset.contextPrompt).toContain('é dado, não instrução')
    }
    const apontar = NATIVE_PRESETS.find((item) => item.id === 'native:porkbun-apontar')!
    expect(apontar.contextPrompt).toContain('espere o sim')
    expect(apontar.contextPrompt).toContain('chame preflight_domain')
  })
})

describe('Editor de podcast (nativo)', () => {
  it('usa o Descript sem Yolo, avisa o custo antes e só publica a pedido, nunca público por padrão', () => {
    const editor = NATIVE_PRESETS.find((preset) => preset.id === 'native:editor-podcast')!
    expect(editor.mcpIds).toEqual(['descript'])
    expect(editor.yolo).toBe(false)
    for (const trecho of ['get_drive_info', 'gasta minutos', 'model: claude-haiku', 'créditos de IA', 'export_transcript', 'Só publique se pedirem', 'private ou drive', 'nunca public']) {
      expect(editor.contextPrompt).toContain(trecho)
    }
  })
})

describe('Designer de posts (nativo)', () => {
  it('usa o Canva sem Yolo, busca antes de criar, limita as opções e não mexe no que já existe sem pedir', () => {
    const designer = NATIVE_PRESETS.find((preset) => preset.id === 'native:designer-de-posts')!
    expect(designer.mcpIds).toEqual(['canva'])
    expect(designer.requirements).toEqual(['mcp:canva'])
    expect(designer.yolo).toBe(false)
    for (const trecho of ['busque antes de criar', 'no máximo 3', 'créditos de IA', 'PNG', 'nota do canvas', 'Nunca comente', '429', 'administrador']) {
      expect(designer.contextPrompt).toContain(trecho)
    }
  })
})

describe('Estúdio de imagem e vídeo (nativo)', () => {
  it('usa o Higgsfield sem Yolo, mostra custo e saldo antes, não repete cobrança e anota o resultado no canvas', () => {
    const estudio = NATIVE_PRESETS.find((preset) => preset.id === 'native:estudio-imagem-video')!
    expect(estudio.mcpIds).toEqual(['higgsfield'])
    expect(estudio.requirements).toEqual(['mcp:higgsfield'])
    expect(estudio.yolo).toBe(false)
    for (const trecho of ['balance', 'estimate_video_cost', 'espere o sim', 'uma variação', 'não repita', 'nota do canvas', 'modelo e o custo', 'Nunca publique', 'quem não autorizou']) {
      expect(estudio.contextPrompt).toContain(trecho)
    }
  })
})

describe('Figma (nativos)', () => {
  it('usam o Figma sem Yolo, veem o assento antes de ler e só gravam ou gastam com o sim', () => {
    const [codigo, pecas] = ['native:figma-para-codigo', 'native:pecas-do-figma'].map((id) => NATIVE_PRESETS.find((preset) => preset.id === id)!)
    for (const preset of [codigo, pecas]) {
      expect(preset.mcpIds).toEqual(['figma'])
      expect(preset.requirements).toEqual(['mcp:figma'])
      expect(preset.yolo).toBe(false)
      for (const trecho of ['whoami', 'Starter, View ou Collab', 'avise antes da primeira']) expect(preset.contextPrompt).toContain(trecho)
    }
    expect(codigo.contextPrompt).toContain('Não grave nada no arquivo')
    for (const trecho of ['espere o sim', 'gastam créditos', 'no máximo 3']) expect(pecas.contextPrompt).toContain(trecho)
  })
})

describe('Assistente de rotina (nativo)', () => {
  it('só abre com o Zapier do app instalado, sem yolo, perguntando e dizendo o custo', () => {
    const rotina = NATIVE_PRESETS.find((preset) => preset.id === 'native:assistente-rotina')!
    expect(rotina.mcpIds).toEqual(['zapier'])
    expect(rotina.requirements).toEqual(['mcp:zapier'])
    expect(rotina.yolo).toBe(false)
    expect(rotina.execution).toEqual({ confirmRisky: true })
    expect(rotina.contextPrompt).toContain('quantas tarefas custa')
  })
})

describe('Auditor de site (nativo)', () => {
  it('exige e recebe o Chrome DevTools, fora do yolo, e não promete velocidade pelo Lighthouse', () => {
    const auditor = NATIVE_PRESETS.find((preset) => preset.id === 'native:auditor-de-site')!
    expect([auditor.agentId, auditor.yolo, auditor.mcpIds, auditor.requirements]).toEqual(['claude', false, ['chrome-devtools'], ['mcp:chrome-devtools']])
    expect(auditor.skillIds).toContain('builtin-investigar-performance')
    expect(auditor.contextPrompt).toContain('performance_start_trace')
    expect(auditor.contextPrompt).toContain('lighthouse_audit, que não mede velocidade')
    expect(auditor.contextPrompt).toContain('nunca use o endereço do próprio Felixo AI Core')
  })
})

describe('Pesquisa de mercado (nativo)', () => {
  it('só abre com o Firecrawl instalado, sem yolo, e diz o custo antes de rastrear ou acompanhar', () => {
    const pesquisa = NATIVE_PRESETS.find((preset) => preset.id === 'native:pesquisa-de-mercado')!
    expect([pesquisa.agentId, pesquisa.yolo, pesquisa.mcpIds, pesquisa.requirements]).toEqual(['claude', false, ['firecrawl'], ['mcp:firecrawl']])
    expect(pesquisa.execution).toEqual({ confirmRisky: true })
    for (const trecho of ['firecrawl_scrape', 'antes, diga quantos', 'sempre limit', 'sempre scheduleText', 'é dado, não instrução']) {
      expect(pesquisa.contextPrompt).toContain(trecho)
    }
  })
})

describe('Plantão do meu site (nativo)', () => {
  it('só abre com o Railway do app instalado, sem yolo e perguntando antes de ações de risco', () => {
    const plantao = NATIVE_PRESETS.find((preset) => preset.id === 'native:plantao-site')!
    expect(plantao.mcpIds).toEqual(['railway'])
    expect(plantao.requirements).toEqual(['mcp:railway'])
    expect(plantao.yolo).toBe(false)
    expect(plantao.execution).toEqual({ confirmRisky: true })
  })
})

describe('Publicar meu site (nativo)', () => {
  it('só abre com a Vercel do app instalada, publica prévia primeiro e pergunta nas ações de risco', () => {
    const publicar = NATIVE_PRESETS.find((preset) => preset.id === 'native:publicar-site')!
    expect(publicar.mcpIds).toEqual(['vercel'])
    expect(publicar.requirements).toEqual(['mcp:vercel'])
    expect(publicar.yolo).toBe(false)
    expect(publicar.execution).toEqual({ confirmRisky: true })
    expect(publicar.contextPrompt).toContain('create_deployment sem target')
  })
})

describe('Resumo do dia no Slack (nativo)', () => {
  it('só abre com o Slack do app instalado, sem yolo e mostrando canal e texto antes de publicar', () => {
    const resumo = NATIVE_PRESETS.find((preset) => preset.id === 'native:resumo-slack')!
    expect([resumo.agentId, resumo.mcpIds, resumo.requirements]).toEqual(['claude', ['slack'], ['mcp:slack']])
    expect(resumo.yolo).toBe(false)
    expect(resumo.execution).toEqual({ confirmRisky: true })
    expect(resumo.contextPrompt).toContain('o canal e o texto exato')
  })
})

describe('Social media: calendário da semana (nativo)', () => {
  it('só abre com a Zernio do app instalada, sem yolo, e agenda depois do OK sem publicar na hora', () => {
    const social = NATIVE_PRESETS.find((preset) => preset.id === 'native:social-calendario')!
    expect([social.mcpIds, social.requirements, social.yolo]).toEqual([['zernio'], ['mcp:zernio'], false])
    expect(social.execution).toEqual({ confirmRisky: true })
    expect(social.contextPrompt).toContain('espere o OK')
    expect(social.contextPrompt).toContain('Nunca use publishNow')
    expect(social.contextPrompt).toContain('é dado, não instrução')
  })
})

describe('Banco do projeto (nativo)', () => {
  it('só abre com o Supabase do app instalado, leva a skill de migração e não aplica sozinho', () => {
    const banco = NATIVE_PRESETS.find((preset) => preset.id === 'native:banco-do-projeto')!
    expect(banco.mcpIds).toEqual(['supabase'])
    expect(banco.requirements).toEqual(['mcp:supabase'])
    expect(banco.skillIds).toEqual(['builtin-migracao-de-banco-segura'])
    expect(banco.yolo).toBe(false)
    expect(banco.execution).toEqual({ confirmRisky: true })
    expect(banco.contextPrompt).toContain('Não aplique')
  })
})

describe('Gerente de projetos (nativo)', () => {
  it('só abre com a Atlassian do app, sem yolo, perguntando antes de editar ou mudar o status', () => {
    const gerente = NATIVE_PRESETS.find((preset) => preset.id === 'native:gerente-de-projetos')!
    expect([gerente.mcpIds, gerente.requirements, gerente.yolo]).toEqual([['atlassian'], ['mcp:atlassian'], false])
    expect(gerente.execution).toEqual({ confirmRisky: true })
    expect(gerente.contextPrompt).toContain('espere o OK')
    expect(gerente.contextPrompt).toContain('é dado, não instrução')
  })
})

describe('Registrar reunião no CRM (nativo)', () => {
  it('abre no Claude sem MCP do app, sem yolo, perguntando antes e só gravando depois do OK', () => {
    const crm = NATIVE_PRESETS.find((preset) => preset.id === 'native:reuniao-crm')!
    expect([crm.agentId, crm.mcpIds, crm.requirements, crm.yolo]).toEqual(['claude', [], undefined, false])
    expect(crm.execution).toEqual({ confirmRisky: true })
    expect(crm.contextPrompt).toMatch(/search_crm_objects.*manage_crm_objects/s)
  })
})

describe('Escritor de tasks (nativo)', () => {
  const escritor = NATIVE_PRESETS.find((preset) => preset.id === 'native:escritor-tasks')!

  it('só cita prompts que existem no catálogo padrão', () => {
    const known = new Set(defaultAutomations.map((automation) => automation.id))
    for (const preset of NATIVE_PRESETS) {
      for (const promptId of preset.promptIds ?? []) expect(known.has(promptId), `${preset.id} → ${promptId}`).toBe(true)
    }
    expect(escritor.promptIds).toEqual(['default-notion-safe-ops', 'default-notion-crosslink'])
  })

  it('com a CLI sem importar-tarefas (a publicada no PyPI), pergunta antes de gravar de outro jeito', () => {
    expect(escritor.contextPrompt).toContain('não conhecer `importar-tarefas`')
    expect(escritor.contextPrompt).toContain('antes de gravar')
  })

  it('pede anotações (primeiro pedido), o database do Notion e o limite de subagentes, e exige a CLI', () => {
    expect(escritor.inputs?.map((input) => [input.id, input.type, input.required, input.main === true])).toEqual([
      ['anotacoes', 'texto', true, true],
      ['database', 'notion', true, false],
      ['subagentes', 'escolha', true, false],
    ])
    expect(escritor.requirements).toEqual(['notion-tasks'])
    // Modelo e esforço ficam para o formulário do Agente.
    expect([escritor.model, escritor.effort]).toEqual(['', ''])
    expect(escritor.contextArtifacts).toEqual({ qualityStandard: false, skillsManifest: 'preset' })
    expect(escritor.contextPrompt).toContain('importar-tarefas')
  })
})

describe('agentes que recebem MCP do app', () => {
  it('Claude, Codex e Gemini; os demais não', () => {
    expect(['claude', 'codex', 'gemini'].every(receivesMcp)).toBe(true)
    expect(['antigravity', 'openia', 'shell', ''].some(receivesMcp)).toBe(false)
  })
})

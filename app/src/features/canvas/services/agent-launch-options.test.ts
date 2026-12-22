import { describe, expect, it } from 'vitest'
import {
  AGENTS,
  buildAgentArgs,
  codexRejectedRepeatedYolo,
  describeLaunch,
  dropRepeatedYoloFlags,
  getAgent,
  getEffortLevels,
  isDirectOpeniaLaunch,
  isKnownAgentCommand,
  normalizeSavedModelChoice,
  supportsFastMode,
  supportsResume,
  fastModeUnavailableNote,
  withoutCodexYoloFlags,
} from './agent-launch-options'
import { applyDiscoveredCatalog } from './agent-model-overlay'

describe('Openia como launcher configurado pela interface', () => {
  it('fica disponível no seletor sem virar um modelo nativo do Felixo', () => {
    const openia = getAgent('openia')

    expect(openia).toMatchObject({
      command: 'openia',
      isLauncher: true,
      models: [],
    })
    expect(AGENTS.some((agent) => agent.id === 'openia')).toBe(true)
  })

  it('não injeta modelo, esforço ou yolo no comando do Openia', () => {
    expect(
      buildAgentArgs({
        agentId: 'openia',
        model: 'provider/modelo',
        effort: 'high',
        yolo: true,
      }),
    ).toEqual([])
  })

  it('separa o comando manual antigo do spawn direto configurado', () => {
    expect(isKnownAgentCommand('openia')).toBe(false)
    expect(isDirectOpeniaLaunch('openia', ['run', 'orchat'])).toBe(true)
    expect(isDirectOpeniaLaunch('openia', [])).toBe(false)
    expect(isKnownAgentCommand('codex')).toBe(true)
  })
})

describe('modo fast do Codex', () => {
  const codex = getAgent('codex')

  it('passa service_tier=priority só para Codex em modelo compatível', () => {
    expect(buildAgentArgs({ agentId: 'codex', model: 'gpt-5.6-sol', fast: true })).toEqual([
      '--model', 'gpt-5.6-sol', '-c', 'service_tier=priority',
    ])
    // Modelo padrão (vazio) também aceita: todo modelo listado suporta o tier.
    expect(buildAgentArgs({ agentId: 'codex', fast: true })).toEqual(['-c', 'service_tier=priority'])
  })

  it('sem fast, ou fast desligado, não envia nada', () => {
    expect(buildAgentArgs({ agentId: 'codex', model: 'gpt-5.6-sol' })).toEqual(['--model', 'gpt-5.6-sol'])
    expect(buildAgentArgs({ agentId: 'codex', model: 'gpt-5.6-sol', fast: false })).toEqual(['--model', 'gpt-5.6-sol'])
  })

  it('ignora fast em modelo fora da lista e em agente sem o modo', () => {
    expect(buildAgentArgs({ agentId: 'codex', model: 'modelo-antigo', fast: true })).toEqual(['--model', 'modelo-antigo'])
    // No Claude o fast vai como marcador: o processo principal tira, pergunta e liga (só no Opus).
    expect(buildAgentArgs({ agentId: 'claude', model: 'opus', fast: true })).toEqual(['--model', 'opus', '--felixo-claude-fast'])
    expect(buildAgentArgs({ agentId: 'claude', model: 'sonnet', fast: true })).toEqual(['--model', 'sonnet'])
    expect(buildAgentArgs({ agentId: 'gemini', fast: true })).toEqual([])
  })

  it('fica junto de esforço e yolo sem se misturar', () => {
    expect(
      buildAgentArgs({ agentId: 'codex', model: 'gpt-5.6-sol', effort: 'high', fast: true, yolo: true }),
    ).toEqual([
      '--model', 'gpt-5.6-sol',
      '-c', 'model_reasoning_effort=high',
      '-c', 'service_tier=priority',
      '--dangerously-bypass-approvals-and-sandbox',
    ])
  })

  it('supportsFastMode: Codex com modelo da lista ou padrão, e o Claude no Opus ou no padrão', () => {
    expect(supportsFastMode(codex, 'gpt-5.6-terra')).toBe(true)
    expect(supportsFastMode(codex, '')).toBe(true)
    expect(supportsFastMode(codex, 'outro')).toBe(false)
    expect(supportsFastMode(getAgent('claude'), 'opus')).toBe(true)
    expect(supportsFastMode(getAgent('claude'), '')).toBe(true)
    expect(supportsFastMode(getAgent('claude'), 'sonnet')).toBe(false)
    expect(supportsFastMode(getAgent('gemini'), '')).toBe(false)
    expect(supportsFastMode(undefined, '')).toBe(false)
  })

  it('o rótulo do terminal mostra o fast (gasta mais limite) e só quando ele vale', () => {
    expect(describeLaunch({ agentId: 'codex', model: 'gpt-5.6-sol', fast: true })).toBe('Codex gpt-5.6-sol ⚡ fast')
    expect(describeLaunch({ agentId: 'codex', model: 'gpt-5.6-sol' })).toBe('Codex gpt-5.6-sol')
    expect(describeLaunch({ agentId: 'claude', model: 'opus', fast: true })).toBe('Claude opus ⚡ fast')
    expect(describeLaunch({ agentId: 'claude', model: 'sonnet', fast: true })).toBe('Claude sonnet')
  })

  it('o rótulo do terminal mostra o esforço escolhido, depois do modelo', () => {
    expect(describeLaunch({ agentId: 'claude', model: 'opus', effort: 'high' })).toBe('Claude opus high')
    expect(describeLaunch({ agentId: 'codex', model: 'gpt-5.6-sol', effort: 'xhigh', fast: true, yolo: true })).toBe(
      'Codex gpt-5.6-sol xhigh ⚡ fast yolo',
    )
  })
})

describe('Antigravity CLI (agy)', () => {
  it('monta as flags do `agy --help` 1.5.8: modelo, esforço e yolo', () => {
    expect(getAgent('antigravity')?.command).toBe('agy')
    expect(
      buildAgentArgs({ agentId: 'antigravity', model: 'gemini-3.8-flash-high', effort: 'high', yolo: true }),
    ).toEqual(['--model', 'gemini-3.8-flash-high', '--effort', 'high', '--dangerously-skip-permissions'])
    expect(buildAgentArgs({ agentId: 'antigravity', fast: true })).toEqual([])
  })

  it('é agente nativo: recebe a instrução padrão depois de subir', () => {
    expect(isKnownAgentCommand('agy')).toBe(true)
  })
})

describe('OpenCode e Hermes: só terminal', () => {
  it('não levam modelo (nem o de um preset importado); o Yolo vira a flag de cada um', () => {
    expect(buildAgentArgs({ agentId: 'opencode', model: 'gpt-x', effort: 'high', fast: true, yolo: true })).toEqual(['--auto'])
    expect(buildAgentArgs({ agentId: 'hermes', model: 'gpt-x', yolo: true })).toEqual(['--yolo'])
    expect(buildAgentArgs({ agentId: 'hermes' })).toEqual([])
    expect(normalizeSavedModelChoice(getAgent('hermes'), { model: 'gpt-x', effort: 'high', fast: true })).toEqual({
      model: '',
      effort: '',
      fast: false,
    })
  })

  it('recebem a instrução padrão, mas o app não os retoma', () => {
    for (const command of ['opencode', 'hermes']) {
      expect(isKnownAgentCommand(command)).toBe(true)
      expect(supportsResume(command)).toBe(false)
    }
    expect(supportsResume('agy')).toBe(true)
    expect(supportsResume('openia')).toBe(false)
  })
})

describe('effort do Claude Code', () => {
  it('oferece os níveis do `claude --help` 2.1.285, na mesma ordem, com xhigh', () => {
    expect(getEffortLevels(getAgent('claude')!, 'opus')).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    expect(buildAgentArgs({ agentId: 'claude', model: 'opus', effort: 'xhigh' })).toEqual([
      '--model',
      'opus',
      '--effort',
      'xhigh',
    ])
  })
})


describe('flag de yolo repetida no Codex', () => {
  const LONGA = '--dangerously-bypass-approvals-and-sandbox'

  // Medido com o `codex` 0.162.1: duas flags de yolo antes do subcomando fazem a
  // CLI recusar o lançamento ("cannot be used multiple times") antes de olhar
  // conta ou modelo, e o `--yolo` é apelido da mesma opção. Relato real: um
  // bloco Codex em conta free, com yolo, nasceu "encerrado" com esse erro.
  it('mantém uma só ocorrência da flag longa e diz o que descartou', () => {
    expect(dropRepeatedYoloFlags('codex', ['--model', 'gpt-5', LONGA, LONGA])).toEqual({
      args: ['--model', 'gpt-5', LONGA],
      removed: [LONGA],
    })
  })

  it('trata o apelido --yolo como a mesma opção e mantém a primeira grafia', () => {
    expect(dropRepeatedYoloFlags('codex', [LONGA, '--yolo'])).toEqual({ args: [LONGA], removed: ['--yolo'] })
    expect(dropRepeatedYoloFlags('codex', ['--yolo', LONGA])).toEqual({ args: ['--yolo'], removed: [LONGA] })
  })

  it('funciona nos argumentos de retomada, com o ID no fim', () => {
    expect(dropRepeatedYoloFlags('codex', ['resume', LONGA, LONGA, 'id-da-conversa'])).toEqual({
      args: ['resume', LONGA, 'id-da-conversa'],
      removed: [LONGA],
    })
  })

  it('não mexe no que não está repetido', () => {
    const args = ['--model', 'gpt-5', '-c', 'a=1', '-c', 'b=2', LONGA]
    expect(dropRepeatedYoloFlags('codex', args)).toEqual({ args, removed: [] })
    expect(dropRepeatedYoloFlags('codex', ['--yolo'])).toEqual({ args: ['--yolo'], removed: [] })
    expect(dropRepeatedYoloFlags('codex', [])).toEqual({ args: [], removed: [] })
  })

  it('só vale para o Codex: o Claude e o Gemini aceitam a repetição e ficam como vieram', () => {
    const claude = ['--dangerously-skip-permissions', '--dangerously-skip-permissions']
    const gemini = ['--yolo', '--yolo']
    expect(dropRepeatedYoloFlags('claude', claude).args).toEqual(claude)
    expect(dropRepeatedYoloFlags('gemini', gemini).args).toEqual(gemini)
    expect(dropRepeatedYoloFlags(undefined, [LONGA, LONGA]).args).toEqual([LONGA, LONGA])
  })

  it('não toca no que vem depois de "--", que já é texto e não opção', () => {
    expect(dropRepeatedYoloFlags('codex', [LONGA, '--', LONGA, LONGA])).toEqual({
      args: [LONGA, '--', LONGA, LONGA],
      removed: [],
    })
  })

  it('não altera a lista recebida', () => {
    const args = [LONGA, LONGA]
    dropRepeatedYoloFlags('codex', args)
    expect(args).toEqual([LONGA, LONGA])
  })
})

describe('recusa do Codex à flag de yolo repetida', () => {
  const LONGA = '--dangerously-bypass-approvals-and-sandbox'

  // A saída que a CLI imprime, copiada das capturas do relato (Windows).
  const ERRO = `error: the argument '${LONGA}' cannot be used multiple times\n\nUsage: codex [OPTIONS] [PROMPT]\n       codex [OPTIONS] <COMMAND> [ARGS]\n\nFor more information, try '--help'.`

  it('reconhece a mensagem, inclusive quebrada nas colunas do terminal', () => {
    expect(codexRejectedRepeatedYolo(ERRO)).toBe(true)
    expect(codexRejectedRepeatedYolo(ERRO.replace('cannot be used multiple', 'cannot be used\nmultiple'))).toBe(true)
    expect(codexRejectedRepeatedYolo(ERRO.replace('--dangerously-bypass-', '--dangerously-by\npass-'))).toBe(true)
    expect(codexRejectedRepeatedYolo(ERRO.replaceAll(LONGA, '--yolo'))).toBe(true)
  })

  it('não confunde com a recusa de outra opção nem com texto qualquer', () => {
    expect(codexRejectedRepeatedYolo("error: the argument '--model <MODEL>' cannot be used multiple times")).toBe(false)
    expect(codexRejectedRepeatedYolo("error: unexpected argument '--yolo' found")).toBe(false)
    expect(codexRejectedRepeatedYolo('Not logged in')).toBe(false)
    expect(codexRejectedRepeatedYolo('')).toBe(false)
  })

  it('withoutCodexYoloFlags tira as duas grafias e preserva o resto, só no Codex', () => {
    expect(withoutCodexYoloFlags('codex', ['--model', 'gpt-5', LONGA, '-c', 'a=1', '--yolo'])).toEqual([
      '--model',
      'gpt-5',
      '-c',
      'a=1',
    ])
    expect(withoutCodexYoloFlags('codex', [])).toEqual([])
    expect(withoutCodexYoloFlags('claude', ['--dangerously-skip-permissions'])).toEqual([
      '--dangerously-skip-permissions',
    ])
    expect(withoutCodexYoloFlags('gemini', ['--yolo'])).toEqual(['--yolo'])
  })

  it('withoutCodexYoloFlags não toca no que vem depois de "--" nem altera a lista recebida', () => {
    const args = [LONGA, '--', LONGA]
    expect(withoutCodexYoloFlags('codex', args)).toEqual(['--', LONGA])
    expect(args).toEqual([LONGA, '--', LONGA])
  })
})

describe('aviso de agente sem modo fast', () => {
  it('só o Gemini diz que não tem; Codex, Claude e Antigravity ficam sem frase', () => {
    expect(fastModeUnavailableNote(getAgent('gemini'))).toMatch(/não tem modo fast/)
    expect(fastModeUnavailableNote(getAgent('codex'))).toBeNull()
    expect(fastModeUnavailableNote(getAgent('claude'))).toBeNull()
    expect(fastModeUnavailableNote(getAgent('antigravity'))).toBeNull()
    expect(fastModeUnavailableNote(undefined)).toBeNull()
  })
})

describe('Remote Control do Claude', () => {
  it('acrescenta --remote-control com o nome só para o Claude', () => {
    expect(buildAgentArgs({ agentId: 'claude', remoteControl: ' Bloco A ' })).toEqual([
      '--remote-control',
      'Bloco A',
    ])
    expect(buildAgentArgs({ agentId: 'codex', remoteControl: 'Bloco A' })).toEqual([])
  })

  it('sem nome ou desligado, o lançamento não muda', () => {
    expect(buildAgentArgs({ agentId: 'claude' })).toEqual([])
    expect(buildAgentArgs({ agentId: 'claude', remoteControl: '  ' })).toEqual([])
  })
})

describe('lista descoberta da conta no lançamento', () => {
  const [claude, codex] = ['claude', 'codex'].map((id) =>
    applyDiscoveredCatalog(AGENTS, {
      claude: { models: ['opus', 'fable'], labels: { opus: 'Opus 5.5', fable: 'Fable 5.2' }, fastModels: ['opus', 'fable'], defaultLabel: 'Opus 5.5' },
      codex: { models: ['gpt-6.3-astra'], labels: { 'gpt-6.3-astra': 'GPT-6.3-Astra' }, effortLevels: { 'gpt-6.3-astra': ['low', 'ultra'] }, fastModels: ['gpt-6.3-astra'] },
    }).find((a) => a.id === id)!,
  )

  it('o cabeçalho mostra a versão real do apelido e o que o Padrão abre', () => {
    expect(describeLaunch({ agentId: 'claude', model: 'opus', effort: 'high' }, claude)).toBe('Claude opus (Opus 5.5) high')
    expect(describeLaunch({ agentId: 'claude', model: '' }, claude)).toBe('Claude (Opus 5.5)')
    expect(describeLaunch({ agentId: 'codex', model: 'gpt-6.3-astra' }, codex)).toBe('Codex gpt-6.3-astra')
    expect(describeLaunch({ agentId: 'claude', model: 'opus' })).toBe('Claude opus')
  })

  it('modelo novo da conta leva o esforço e o fast que a CLI diz que ele aceita', () => {
    expect(buildAgentArgs({ agentId: 'codex', model: 'gpt-6.3-astra', effort: 'ultra', fast: true }, codex)).toEqual([
      '--model', 'gpt-6.3-astra', '-c', 'model_reasoning_effort=ultra', '-c', 'service_tier=priority',
    ])
    expect(buildAgentArgs({ agentId: 'codex', model: 'gpt-6.3-astra', fast: true })).toEqual(['--model', 'gpt-6.3-astra'])
  })
})

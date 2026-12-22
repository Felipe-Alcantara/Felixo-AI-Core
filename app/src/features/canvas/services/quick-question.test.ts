import { describe, expect, it } from 'vitest'
import { NATIVE_PRESETS, type AgentPreset } from './agent-preset'
import { shortcutFromEvent } from './dictation'
import { unsupportedProfileMessage } from './preset-launch'
import {
  DEFAULT_QUICK_QUESTION_SETTINGS,
  QUICK_QUESTION_NATIVE_ID,
  RECENT_MAX,
  appendStreamText,
  buildQuickQuestionPrompt,
  continueAsAgentPreset,
  quickQuestionModel,
  quickQuestionModules,
  readQuickQuestionSettings,
  readRecentConversations,
  rememberConversation,
  resolveQuickQuestionRun,
} from './quick-question'

const nativo = NATIVE_PRESETS.find((preset) => preset.id === QUICK_QUESTION_NATIVE_ID)!
const meu: AgentPreset = {
  ...nativo,
  id: 'preset-meu',
  name: 'Tradutor',
  native: false,
  agentId: 'codex',
  model: 'gpt-5.6-luna',
  effort: 'low',
  contextPrompt: 'Traduza.',
}

describe('configurações da pergunta rápida', () => {
  it('sem nada guardado: Claude, padrão da CLI e Ctrl+Shift+Espaço', () => {
    expect(readQuickQuestionSettings(null)).toEqual(DEFAULT_QUICK_QUESTION_SETTINGS)
    expect(DEFAULT_QUICK_QUESTION_SETTINGS.shortcut).toBe('Mod+Shift+Space')
  })

  it('campo estranho volta ao padrão sem perder os outros', () => {
    expect(readQuickQuestionSettings('{"cli":"agy","model":"sonnet","shortcut":"M"}')).toEqual({
      ...DEFAULT_QUICK_QUESTION_SETTINGS,
      model: 'sonnet',
    })
    expect(readQuickQuestionSettings('{quebrado')).toEqual(DEFAULT_QUICK_QUESTION_SETTINGS)
  })

  it('a barra de espaço vira "Space" no atalho gravado', () => {
    const espaco = { key: ' ', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true }
    expect(shortcutFromEvent(espaco, 'win32')).toBe('Mod+Shift+Space')
    expect(readQuickQuestionSettings(JSON.stringify({ shortcut: shortcutFromEvent(espaco, 'win32') })).shortcut).toBe('Mod+Shift+Space')
  })
})

describe('módulos', () => {
  it('a caixa oferece o nativo primeiro e só presets com o modo pergunta rápida', () => {
    const outro = { ...meu, id: 'x', execution: undefined }
    expect(quickQuestionModules([meu, outro, ...NATIVE_PRESETS]).map((p) => p.id)).toEqual([QUICK_QUESTION_NATIVE_ID, 'preset-meu'])
  })

  it('o terminal recusa o módulo e manda para a caixa', () => {
    expect(unsupportedProfileMessage(nativo)).toContain('caixa Perguntar')
  })

  it('o nativo segue as Configurações; o da pessoa, o próprio preset', () => {
    const settings = { ...DEFAULT_QUICK_QUESTION_SETTINGS, cli: 'gemini' as const, model: 'gemini-3-flash' }
    expect(resolveQuickQuestionRun(nativo, settings)).toEqual({ cli: 'gemini', model: 'gemini-3-flash', effort: '' })
    expect(resolveQuickQuestionRun(meu, settings)).toEqual({ cli: 'codex', model: 'gpt-5.6-luna', effort: 'low' })
    expect(resolveQuickQuestionRun({ ...meu, agentId: 'antigravity' }, settings).cli).toBe('gemini')
  })

  it('o modelo enviado é sempre a variante com processo persistente', () => {
    expect(quickQuestionModel({ cli: 'claude', model: '', effort: '' })).toMatchObject({ cliType: 'claude', command: 'claude' })
    expect(quickQuestionModel({ cli: 'codex', model: 'gpt-5.6-luna', effort: 'low' })).toMatchObject({
      cliType: 'codex-app-server',
      providerModel: 'gpt-5.6-luna',
      reasoningEffort: 'low',
    })
    expect(quickQuestionModel({ cli: 'gemini', model: '', effort: 'qualquer' })).not.toHaveProperty('reasoningEffort')
    expect(quickQuestionModel({ cli: 'gemini', model: '', effort: '' }).cliType).toBe('gemini-acp')
  })
})

describe('pedido e streaming', () => {
  it('processo novo leva o papel; processo aquecido leva só a pergunta', () => {
    expect(buildQuickQuestionPrompt(meu, ' Oi? ', [])).toBe('Traduza.\n\n## Pergunta\nOi?')
    expect(buildQuickQuestionPrompt(meu, 'Oi?', null)).toBe('Oi?')
  })

  it('conversa reaberta leva o que já foi dito', () => {
    const prompt = buildQuickQuestionPrompt(meu, 'E agora?', [{ question: 'Q1', answer: 'R1' }])
    expect(prompt).toContain('## Conversa até aqui\nPergunta: Q1\nResposta: R1')
    expect(prompt.endsWith('## Pergunta\nE agora?')).toBe(true)
  })

  it('streamItemId novo abre parágrafo; pedaço vazio dele é ignorado', () => {
    let atual = appendStreamText({ text: '' }, 'Olá', 'a')
    atual = appendStreamText(atual, ' mundo', 'a')
    expect(appendStreamText(atual, '  ', 'b')).toBe(atual)
    expect(appendStreamText(atual, 'Fim', 'b')).toEqual({ text: 'Olá mundo\n\nFim', itemId: 'b' })
  })
})

describe('recentes e continuação', () => {
  const conversa = (id: string) => ({ id, moduleId: meu.id, moduleName: meu.name, at: 1, turns: [{ question: 'q', answer: 'r' }] })

  it('a lista é curta, sem repetir a mesma conversa, e ignora lixo', () => {
    let lista = Array.from({ length: RECENT_MAX }, (_, i) => conversa(`c${i}`))
    lista = rememberConversation(lista, conversa('nova'))
    expect(lista).toHaveLength(RECENT_MAX)
    expect(lista[0].id).toBe('nova')
    expect(rememberConversation(lista, conversa('c3')).filter((c) => c.id === 'c3')).toHaveLength(1)
    expect(rememberConversation([], { ...conversa('vazia'), turns: [] })).toEqual([])
    expect(readRecentConversations('[{"id":1},null]')).toEqual([])
    expect(readRecentConversations(JSON.stringify([conversa('ok')]))).toHaveLength(1)
  })

  it('continuar como agente: preset de terminal comum, com a conversa no contexto e a CLI que respondeu', () => {
    const settings = { ...DEFAULT_QUICK_QUESTION_SETTINGS, cli: 'codex' as const, model: 'gpt-5.6-sol' }
    const preset = continueAsAgentPreset(nativo, settings, [{ question: 'Qual?', answer: 'Esta.' }])
    expect(preset).not.toHaveProperty('execution')
    expect(preset).not.toHaveProperty('native')
    expect(unsupportedProfileMessage(preset)).toBeNull()
    expect([preset.agentId, preset.model, preset.cwd]).toEqual(['codex', 'gpt-5.6-sol', ''])
    expect(preset.contextPrompt).toContain('**Pergunta:** Qual?\n\nEsta.')
  })

  it('o agente que continua mantém a parada nas ações de risco do módulo', () => {
    const protegido = { ...meu, execution: { mode: 'quick-question' as const, confirmRisky: true as const } }
    const preset = continueAsAgentPreset(protegido, DEFAULT_QUICK_QUESTION_SETTINGS, [])
    expect(preset.execution).toEqual({ confirmRisky: true })
  })
})

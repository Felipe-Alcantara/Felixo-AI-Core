import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildQuickQuestionPrompt } from '../canvas/services/quick-question'
import { buildSkillActivationPrompt } from '../canvas/services/skill-prompt'
import { buildTerminalNodeData } from '../canvas/services/terminal-node-data'
import { HANDOFF_OPENING } from '../canvas/services/terminal-handoff'
import { DEFAULT_LOCALE, setLocale } from './i18n-store'
import { ENGLISH_REPLY_NOTE } from './reply-language'

const LEMBRETE = 'Siga o padrão de qualidade do projeto.'
const SKILL = { id: 's', name: 'Revisar', description: 'Revisa um PR', path: '/skills/revisar/SKILL.md', source: 'builtin' as const }
const ligado = { quality: { prompt: LEMBRETE, enabled: true }, qualityPrompt: LEMBRETE, availableSkills: [SKILL] }
const desligado = { ...ligado, quality: { prompt: LEMBRETE, enabled: false } }
const agente = { label: 'Revisor', command: 'claude' }
const pasta = { ...agente, folders: [{ path: '/fotos', mode: 'leitura' as const }] }
const avisos = (texto = '') => texto.split(ENGLISH_REPLY_NOTE).length - 1

/** O que o app manda ao agente, por caminho de entrega. */
const entregas = () => ({
  'terminal novo, com skills': buildTerminalNodeData(agente, ligado).initialText,
  'terminal novo sem lembrete': buildTerminalNodeData(pasta, desligado).initialText,
  passagem: buildTerminalNodeData({ ...agente, handoffText: `${HANDOFF_OPENING}outro.` }, desligado).handoffText,
  'ativar skill': buildSkillActivationPrompt(SKILL),
  'pergunta rápida': buildQuickQuestionPrompt({ contextPrompt: 'Responda curto.' }, 'What time is it?', []),
})

describe('idioma de resposta do agente', () => {
  beforeEach(() => setLocale('en', null))
  afterEach(() => setLocale(DEFAULT_LOCALE, null))

  it('em inglês, tudo o que o app manda leva o aviso, uma vez só', () => {
    for (const [caminho, texto] of Object.entries(entregas())) expect(avisos(texto), caminho).toBe(1)
  })

  it('a passagem continua começando pela abertura dela, que decide como ela é entregue', () => {
    expect(entregas().passagem?.startsWith(HANDOFF_OPENING)).toBe(true)
  })

  it('sem nada do app para mandar, o terminal sobe sem texto', () => {
    expect(buildTerminalNodeData(agente, desligado)).not.toHaveProperty('initialText')
  })

  it('em português nada muda', () => {
    setLocale('pt-BR', null)
    for (const [caminho, texto] of Object.entries(entregas())) expect(avisos(texto), caminho).toBe(0)
  })
})

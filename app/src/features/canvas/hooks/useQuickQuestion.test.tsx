// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NATIVE_PRESETS } from '../services/agent-preset'
import { DEFAULT_QUICK_QUESTION_SETTINGS, QUICK_QUESTION_NATIVE_ID, QUICK_QUESTION_RECENT_KEY } from '../services/quick-question'
import type { ChatAccountSelection } from '../../chat/services/chat-account'
import { useQuickQuestion } from './useQuickQuestion'

const nativo = NATIVE_PRESETS.find((preset) => preset.id === QUICK_QUESTION_NATIVE_ID)!
type Evento = { type: string; sessionId: string; text?: string; message?: string }

function montar() {
  let ouvir: (evento: Evento) => void = () => {}
  const send = vi.fn(async (params: { sessionId: string; prompt: string }) => ({ ok: true, params }))
  ;(window as unknown as { felixo: unknown }).felixo = {
    cli: {
      send,
      stop: vi.fn(),
      resetThread: vi.fn(),
      onStream: (callback: typeof ouvir) => {
        ouvir = callback
        return () => {}
      },
    },
  }
  const hook = renderHook(
    (props: { account: ChatAccountSelection; model: string }) =>
      useQuickQuestion({ module: nativo, settings: { ...DEFAULT_QUICK_QUESTION_SETTINGS, model: props.model }, account: props.account }),
    { initialProps: { account: { mode: 'system' } as ChatAccountSelection, model: '' } },
  )
  const ultimo = () => send.mock.calls.at(-1)![0]
  const emitir = (evento: Omit<Evento, 'sessionId'>) => act(() => ouvir({ ...evento, sessionId: ultimo().sessionId }))
  const perguntar = async (pergunta: string, resposta: string) => {
    await act(async () => void (await hook.result.current.ask(pergunta)))
    emitir({ type: 'text', text: resposta })
    emitir({ type: 'done' })
  }
  return { ...hook, ultimo, emitir, perguntar }
}

describe('useQuickQuestion', () => {
  afterEach(() => {
    cleanup()
    window.localStorage?.removeItem?.(QUICK_QUESTION_RECENT_KEY)
  })

  it('reabrir uma recente continua a mesma conversa, sem duplicar na lista', async () => {
    const { result, perguntar, ultimo } = montar()
    await perguntar('Minha cor é azul', 'Anotado')
    act(() => result.current.reset())
    act(() => result.current.reopen(result.current.recent[0]))
    await perguntar('Qual é a minha cor?', 'Azul')

    expect(ultimo().prompt).toContain('Resposta: Anotado')
    expect(result.current.recent).toHaveLength(1)
    expect(result.current.recent[0].turns).toHaveLength(2)
  })

  it('trocar de conta ou de modelo no meio leva a conversa ao processo novo', async () => {
    const { perguntar, ultimo, rerender } = montar()
    await perguntar('Minha cor é azul', 'Anotado')
    await perguntar('E o dobro de 2?', '4')
    expect(ultimo().prompt).toBe('E o dobro de 2?')
    // Fora da trava de delegação do chat, que engolia o fim da resposta.
    expect(ultimo()).toMatchObject({ direct: true })

    rerender({ account: { mode: 'pinned', accountId: 'conta-1' }, model: '' })
    await perguntar('Qual é a minha cor?', 'Azul')
    expect(ultimo().prompt).toContain('Resposta: Anotado')

    rerender({ account: { mode: 'pinned', accountId: 'conta-1' }, model: 'haiku' })
    await perguntar('E agora?', 'Azul')
    expect(ultimo().prompt).toContain('Resposta: Azul')
  })

  it('o último pedaço e o fim chegando juntos não perdem a resposta', async () => {
    const { result, emitir } = montar()
    await act(async () => void (await result.current.ask('Oi?')))
    // No mesmo `act` o React não redesenha entre os dois eventos, como quando a CLI os manda colados.
    act(() => {
      emitir({ type: 'text', text: 'Tudo certo.' })
      emitir({ type: 'done' })
    })
    expect(result.current.turns).toEqual([{ question: 'Oi?', answer: 'Tudo certo.' }])
  })

  it('depois de um erro, o pedido seguinte leva de novo o papel e a conversa', async () => {
    const { result, emitir, perguntar, ultimo } = montar()
    await perguntar('Minha cor é azul', 'Anotado')
    await act(async () => void (await result.current.ask('Falha')))
    emitir({ type: 'error', message: 'sem limite' })
    emitir({ type: 'done' })
    await perguntar('Qual é a minha cor?', 'Azul')

    expect(ultimo().prompt).toContain(nativo.contextPrompt.trim())
    expect(ultimo().prompt).toContain('Resposta: Anotado')
  })
})

// @vitest-environment jsdom
import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '../../i18n/i18n-store'
import type { PhoneConversation } from '../../shared/types/phone-sessions'
import { PhoneSessionNode } from './PhoneSessionNode'

let conversation: PhoneConversation
let notify: (session: { id: string }) => void
const read = vi.fn(async () => conversation)
const stop = vi.fn()

async function show(data = { label: 'Celular · Arrume o login', phoneSessionId: 'sessao-1' }) {
  const props = { id: 'bloco-1', data, selected: false } as unknown as NodeProps
  const view = render(<ReactFlowProvider><PhoneSessionNode {...props} /></ReactFlowProvider>)
  await act(async () => {})
  return view
}

beforeEach(() => {
  setLocale('pt-BR')
  vi.stubGlobal('ResizeObserver', undefined)
  conversation = {
    ok: true, state: 'working', mode: 'default', omitted: 0,
    items: [
      { id: 1, role: 'user', text: 'Arrume o login' },
      { id: 2, role: 'assistant', text: 'Vou olhar o **arquivo**.' },
      { id: 3, role: 'tool', name: 'Read', text: 'auth/login.ts' },
      { id: 4, role: 'tool', name: 'mcp__notion__buscar', text: '' },
    ],
  }
  window.felixo = {
    phoneSessions: { conversation: read, onSession: (callback: typeof notify) => ((notify = callback), stop) },
  } as unknown as typeof window.felixo
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('bloco da sessão do celular', () => {
  it('mostra as mensagens dos dois lados e uma linha por ferramenta, sem campo de texto', async () => {
    await show()
    expect(read).toHaveBeenCalledWith('sessao-1')
    expect(screen.getByText('Arrume o login')).toBeTruthy()
    expect((await screen.findByText('arquivo')).tagName).toBe('STRONG')
    expect(screen.getByText('Leu auth/login.ts')).toBeTruthy()
    expect(screen.getByText('Usou mcp__notion__buscar')).toBeTruthy()
    // Só o nome do bloco se edita: no PC a conversa é só leitura.
    expect(screen.getAllByRole('textbox')).toHaveLength(1)
    expect(document.querySelector('textarea')).toBeNull()
  })

  it.each([
    ['working', 'default', 'Trabalhando', 'Pergunta no celular antes de agir'],
    ['waiting', 'default', 'Esperando você no celular', 'Pergunta no celular antes de agir'],
    ['idle', 'bypassPermissions', 'Parado', 'Acesso total'],
    ['ended', null, 'Encerrado', null],
  ] as const)('estado %s', async (state, mode, text, access) => {
    conversation = { ...conversation, state, mode } as PhoneConversation
    await show()
    expect(screen.getByRole('status').textContent).toContain(text)
    if (access) expect(screen.getByText(access)).toBeTruthy()
    else expect(screen.queryByText('Acesso total')).toBeNull()
  })

  it('a conversa que anda no celular aparece sozinha; a de outro bloco não relê', async () => {
    await show()
    await act(async () => notify({ id: 'sessao-2' }))
    expect(read).toHaveBeenCalledTimes(1)

    if (conversation.ok) conversation = { ...conversation, state: 'idle', items: [...conversation.items, { id: 5, role: 'user', text: 'Obrigada!' }] }
    await act(async () => notify({ id: 'sessao-1' }))
    expect(screen.getByText('Obrigada!')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('Parado')
  })

  it('diz quantas mensagens antigas ficaram só no celular', async () => {
    conversation = { ...conversation, omitted: 12 } as PhoneConversation
    await show()
    expect(screen.getByText('12 mensagens mais antigas não aparecem aqui.')).toBeTruthy()
  })

  it('conversa que não dá para ler diz isso, e volta quando der', async () => {
    const good = conversation
    conversation = { ok: false, state: 'working', message: 'Não consegui ler esta conversa. Ela continua normal no celular.' }
    await show()
    expect(screen.getByRole('alert').textContent).toContain('continua normal no celular')
    conversation = good
    await act(async () => notify({ id: 'sessao-1' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('para de escutar quando o bloco fecha', async () => {
    const view = await show()
    view.unmount()
    expect(stop).toHaveBeenCalledTimes(1)
  })
})

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '../../i18n/i18n-store'
import { ThemeProvider } from '../../shared/theme/ThemeProvider'
import type { Model } from '../types'
import { ChatWorkspace } from './ChatWorkspace'

const HAIKU: Model = {
  id: 'claude-barato',
  name: 'Claude',
  command: 'claude',
  source: 'CLI instalada no sistema',
  cliType: 'claude',
  providerModel: 'haiku',
}

/** Monta o chat com `modelo` escolhido e devolve o que foi mandado para a CLI. */
function montar(modelo: Model) {
  vi.stubGlobal('localStorage', {
    getItem: (chave: string) => (chave === 'felixo-ai-core.models' ? JSON.stringify([modelo]) : null),
    setItem: () => {},
    removeItem: () => {},
  })
  const send = vi.fn<(pedido: { model: Model }) => Promise<{ ok: boolean }>>(async () => ({ ok: true }))
  ;(window as unknown as { felixo: unknown }).felixo = {
    cli: { send, onStream: () => () => {}, stop: vi.fn(), resetThread: vi.fn() },
    versions: {},
  }
  render(
    <ThemeProvider>
      <ChatWorkspace onBack={() => {}} />
    </ThemeProvider>,
  )
  return send
}

const aviso = () => document.querySelector('[data-chat-model-notice]')?.textContent ?? ''

function escrever(texto: string) {
  fireEvent.change(screen.getByPlaceholderText('Envie uma mensagem para o Felixo...'), {
    target: { value: texto },
  })
}

async function enviar() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))
  })
}

describe('ChatWorkspace: o modelo mostrado é o modelo usado', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    Element.prototype.scrollIntoView = () => {}
    Element.prototype.scrollTo = () => {}
  })

  afterEach(() => {
    cleanup()
    setLocale('pt-BR', null)
    vi.unstubAllGlobals()
  })

  it('avisa antes e durante a resposta quando o orquestrador troca o modelo', async () => {
    const send = montar(HAIKU)

    escrever('analise o auth.py')
    expect(aviso()).toBe(
      'Orquestrador: esta mensagem vai usar o modelo opus, esforço Medium, no lugar da sua escolha.',
    )

    await enviar()
    expect(send.mock.calls[0][0].model).toMatchObject({ providerModel: 'opus', reasoningEffort: 'medium' })
    expect(aviso()).toBe(
      'Orquestrador: esta resposta usa o modelo opus, esforço Medium, no lugar da sua escolha.',
    )
  })

  it('manda para a CLI o acesso escolhido no seletor, que nasce em acesso total', async () => {
    const send = montar(HAIKU)
    const seletor = () => screen.getByRole('combobox', { name: 'Acesso dos agentes' })
    expect(seletor().textContent).toContain('Acesso total')

    fireEvent.click(seletor())
    fireEvent.click(screen.getByRole('option', { name: 'Só leitura' }))
    escrever('oi')
    await enviar()

    expect(send.mock.calls[0][0]).toMatchObject({ orchestratorSettings: { accessLevel: 'read' } })
  })

  it('não avisa na conversa simples, que roda no modelo escolhido', async () => {
    const send = montar(HAIKU)

    escrever('oi')
    expect(aviso()).toBe('')

    await enviar()
    expect(send.mock.calls[0][0].model).toMatchObject({ providerModel: 'haiku' })
    expect(aviso()).toBe('')
  })

  it('não avisa quando a escolha já é a do orquestrador', () => {
    montar({ ...HAIKU, providerModel: 'opus', reasoningEffort: 'medium' })

    escrever('analise o auth.py')
    expect(aviso()).toBe('')
  })

  it('trocar o idioma com o chat aberto troca o título e o botão de voltar', () => {
    montar(HAIKU)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('O que vamos construir hoje?')

    act(() => void setLocale('en', null))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('What shall we build today?')
    expect(screen.getByTitle('Back to the canvas')).toBeTruthy()
  })

  it('no Gemini não promete um esforço que a CLI não recebe', () => {
    montar({ ...HAIKU, name: 'Gemini', command: 'gemini', cliType: 'gemini', providerModel: 'gemini-2.5-flash' })

    escrever('analise o auth.py')
    expect(aviso()).toBe(
      'Orquestrador: esta mensagem vai usar o modelo gemini-3-pro-preview, no lugar da sua escolha.',
    )
  })
})

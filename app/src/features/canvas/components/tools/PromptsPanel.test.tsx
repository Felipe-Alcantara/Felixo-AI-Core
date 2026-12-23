// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AutomationDefinition } from '../../../shared/types/automations'
import { setLocale } from '../../../i18n/i18n-store'
import { ENGLISH_REPLY_NOTE } from '../../../i18n/reply-language'
import { serializePromptMarkdown } from '../../services/prompt-markdown'
import { PromptsPanel } from './PromptsPanel'

const LOCAL = 'felixo-ai-core.customAutomations'

function prompt(id: string, extra: Partial<AutomationDefinition> = {}): AutomationDefinition {
  return { id, name: id, description: '', prompt: `texto de ${id}`, scope: 'git', isDefault: false, ...extra }
}

function montarBanco(inicial: AutomationDefinition[]) {
  const linhas = new Map(inicial.map((item) => [item.id, item]))
  const automations = {
    list: vi.fn(async (): Promise<unknown> => ({ ok: true, automations: [...linhas.values()] })),
    save: vi.fn(async (item: AutomationDefinition) => {
      linhas.set(item.id, item)
      return { ok: true, automation: item }
    }),
    delete: vi.fn(async (id: string) => ({ ok: true, deleted: linhas.delete(id) })),
  }
  ;(window as unknown as { felixo: unknown }).felixo = { automations }
  return { linhas, automations }
}

const abrir = () => render(<PromptsPanel onClose={() => {}} onInsertPrompt={async () => 'sent'} />)

/** O título do tópico em que o cartão do prompt está. */
async function topicoDe(nome: string) {
  const campo = await screen.findByDisplayValue(nome)
  return campo.closest('section')?.querySelector('h2 span')?.textContent
}

/** O Node 25 traz um `localStorage` global próprio, sem métodos, por cima do jsdom. */
function instalarLocalStorage() {
  const valores = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (chave: string) => valores.get(chave) ?? null,
    setItem: (chave: string, valor: string) => valores.set(chave, valor),
  })
}

// O jsdom não tem scrollIntoView, que o seletor de tópico usa ao abrir.
Element.prototype.scrollIntoView ??= () => {}

describe('PromptsPanel: prompts personalizados', () => {
  beforeEach(instalarLocalStorage)
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('perfil antigo: o prompt que só existia no localStorage aparece e vai para o banco, sem passar pelo chat', async () => {
    window.localStorage.setItem(LOCAL, JSON.stringify([prompt('da-versao-antiga', { scope: 'security' })]))
    const { linhas } = montarBanco([prompt('ja-no-banco')])

    abrir()

    expect(await topicoDe('da-versao-antiga')).toBe('Segurança')
    expect(await topicoDe('ja-no-banco')).toBe('Git')
    await waitFor(() => expect([...linhas.keys()].sort()).toEqual(['da-versao-antiga', 'ja-no-banco']))
  })

  it('trocar o tópico e editar o texto continuam valendo ao fechar e reabrir o painel', async () => {
    const { linhas } = montarBanco([prompt('meu')])
    const { unmount } = abrir()
    expect(await topicoDe('meu')).toBe('Git')

    const cartao = () => document.querySelector('[data-felixo-prompt-id="meu"]') as HTMLElement
    fireEvent.click(cartao().querySelector('[aria-label="Escopo do prompt"]') as HTMLElement)
    fireEvent.click(await screen.findByRole('option', { name: 'Notion' }))
    fireEvent.change(cartao().querySelector('textarea') as HTMLElement, { target: { value: 'texto novo' } })
    expect(await topicoDe('meu')).toBe('Notion')
    unmount()
    await act(async () => {})

    expect(linhas.get('meu')).toMatchObject({ scope: 'notion', prompt: 'texto novo' })
    abrir()
    expect(await topicoDe('meu')).toBe('Notion')
  })

  it('em inglês, o prompt inserido vai com o pedido para o agente responder em inglês', async () => {
    montarBanco([prompt('meu')])
    const onInsertPrompt = vi.fn(async () => 'sent' as const)
    setLocale('en', null)
    try {
      render(<PromptsPanel onClose={() => {}} onInsertPrompt={onInsertPrompt} />)
      await screen.findByDisplayValue('meu')
      fireEvent.click(document.querySelector('[data-felixo-prompt-id="meu"] [data-felixo-prompt-insert]') as HTMLElement)
      await waitFor(() => expect(onInsertPrompt).toHaveBeenCalledWith(
        expect.objectContaining({ content: `${ENGLISH_REPLY_NOTE}\n\ntexto de meu` }),
      ))
    } finally {
      setLocale('pt-BR', null)
    }
  })

  it('os prompts marcados continuam marcados ao fechar e abrir o painel, até desmarcar', async () => {
    montarBanco([prompt('meu'), prompt('outro')])
    const marcado = async (nome: string) => (await screen.findByLabelText<HTMLInputElement>(`Selecionar ${nome}`)).checked
    const primeira = abrir()
    fireEvent.click(await screen.findByLabelText('Selecionar meu'))
    primeira.unmount()

    const segunda = abrir()
    expect(await marcado('meu')).toBe(true)
    expect(await marcado('outro')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Desmarcar todos' }))
    segunda.unmount()

    abrir()
    expect(await marcado('meu')).toBe(false)
  })

  it('fechar o app dentro do debounce grava a edição pendente', async () => {
    const { linhas } = montarBanco([prompt('meu')])
    abrir()
    fireEvent.change(await screen.findByDisplayValue('texto de meu'), { target: { value: 'última edição' } })
    window.dispatchEvent(new Event('pagehide'))

    expect(linhas.get('meu')?.prompt).toBe('última edição')
  })

  it('falha ao carregar aparece na tela, em vez de parecer que os prompts sumiram', async () => {
    const { automations } = montarBanco([])
    automations.list.mockResolvedValue({ ok: false, message: 'banco ocupado' })
    abrir()

    expect((await screen.findByText(/Não foi possível carregar os seus prompts/)).textContent).toContain('continuam guardados')
  })

  it('o .md de um prompt do gerador, importado em outro perfil, mantém "Editar no gerador" com os campos', async () => {
    const generatorFields = { objetivo: 'Revisar o PR', contexto: 'Contexto de origem' }
    const arquivo = serializePromptMarkdown(prompt('do-gerador', { generatorFields }), 'personalizado')
    const { linhas } = montarBanco([])
    abrir()

    fireEvent.change(screen.getByLabelText('Importar prompts de arquivos .md'), {
      // O File do jsdom não tem text().
      target: { files: [{ name: 'do-gerador.md', size: arquivo.length, text: async () => arquivo }] },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Importar 1' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Editar no gerador' }))

    expect(screen.getByDisplayValue('Revisar o PR')).toBeTruthy()
    expect(screen.getByDisplayValue('Contexto de origem')).toBeTruthy()
    expect(linhas.get('do-gerador')?.generatorFields).toEqual(generatorFields)
  })
})

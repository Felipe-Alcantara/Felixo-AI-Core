// @vitest-environment jsdom
import { useEffect } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SettingsDialogHost } from './SettingsDialogHost'
import { openSettings } from './settings-events'

// Os tópicos reais falam com o processo principal e têm testes próprios (`topicos/`): aqui basta o contrato do diálogo.
vi.mock('./topicos', () => ({
  TOPIC_VIEWS: {
    aparencia: () => (
      <div data-settings-id="tema" tabIndex={-1}>
        <h3>Tema do app</h3>
        <button type="button">Escolher tema</button>
      </div>
    ),
    github: () => (
      <div data-settings-id="github" tabIndex={-1}>
        <h3>Contas do GitHub</h3>
      </div>
    ),
  },
}))

const mounts = vi.fn()
function Sibling() {
  useEffect(() => {
    mounts()
  }, [])
  return <button type="button">Terminal vivo</button>
}

function App() {
  return (
    <>
      <button type="button" onClick={() => openSettings()}>
        Abrir configurações
      </button>
      <Sibling />
      <SettingsDialogHost />
    </>
  )
}

async function abrir() {
  const opener = screen.getByRole('button', { name: 'Abrir configurações' })
  opener.focus()
  fireEvent.click(opener)
  const dialog = await screen.findByRole('dialog', { name: 'Configurações' })
  await screen.findByText('Tema do app')
  return { opener, dialog }
}

describe('SettingsDialog', () => {
  beforeEach(() => {
    mounts.mockClear()
    // O jsdom não tem layout: sem isto nenhum botão conta como visível para o foco preso.
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(() => [{}] as unknown as DOMRectList)
    HTMLElement.prototype.scrollIntoView = vi.fn()
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('abre por openSettings como diálogo modal rotulado, com busca e a lateral de tópicos', async () => {
    render(<App />)
    expect(screen.queryByRole('dialog')).toBeNull()
    const { dialog } = await abrir()
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(within(dialog).getByRole('searchbox', { name: 'Buscar configurações' })).toBe(document.activeElement)
    const topicos = within(dialog).getByRole('navigation', { name: 'Tópicos de configurações' })
    expect(within(topicos).getByRole('button', { name: 'Aparência' }).getAttribute('aria-current')).toBe('page')
  })

  it('abre com a animação de entrada, no diálogo e no fundo', async () => {
    render(<App />)
    const { dialog } = await abrir()
    expect(dialog.classList.contains('felixo-anim-dialog-in')).toBe(true)
    expect(dialog.parentElement?.classList.contains('felixo-anim-backdrop-in')).toBe(true)
  })

  it('o fundo que anima não leva desfoque (borrar o canvas vivo a cada quadro é o que mais pesa)', async () => {
    render(<App />)
    const { dialog } = await abrir()
    expect(dialog.parentElement?.className).not.toContain('backdrop-blur')
  })

  it('o cabeçalho diz o tópico e o que há nele, e cada tópico da lateral tem ícone sem mudar o nome do botão', async () => {
    render(<App />)
    const { dialog } = await abrir()
    expect(within(dialog).getByText('O estilo do app (cores, cantos e painéis), o tema (claro, escuro, alto contraste ou o do sistema) e o zoom.')).toBeTruthy()
    const topicos = within(dialog).getByRole('navigation', { name: 'Tópicos de configurações' })
    const botao = within(topicos).getByRole('button', { name: 'Aparência' })
    expect(botao.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
    expect(botao.textContent).toBe('Aparência')
    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'tema' } })
    expect(within(dialog).getByText('Resultados para "tema"')).toBeTruthy()
    expect(within(dialog).queryByText('O estilo do app (cores, cantos e painéis), o tema (claro, escuro, alto contraste ou o do sistema) e o zoom.')).toBeNull()
  })

  it.each([
    ['Esc', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['o botão Fechar', () => fireEvent.click(screen.getByRole('button', { name: 'Fechar configurações' }))],
  ])('%s toca a animação de saída antes de tirar o diálogo da tela', async (_nome, fechar) => {
    render(<App />)
    const { dialog } = await abrir()
    fechar()
    expect(dialog.isConnected).toBe(true)
    expect(dialog.classList.contains('felixo-anim-dialog-out')).toBe(true)
    expect(dialog.parentElement?.classList.contains('felixo-anim-backdrop-out')).toBe(true)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('Esc fecha e devolve o foco a quem abriu', async () => {
    render(<App />)
    const { opener } = await abrir()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(opener))
  })

  it('o Esc que um menu já tratou (defaultPrevented) não fecha o diálogo', async () => {
    render(<App />)
    await abrir()
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    event.preventDefault()
    act(() => {
      document.dispatchEvent(event)
    })
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('o botão Fechar também fecha', async () => {
    render(<App />)
    await abrir()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar configurações' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('prende o Tab no diálogo, nos dois sentidos', async () => {
    render(<App />)
    const { dialog } = await abrir()
    const focaveis = [...dialog.querySelectorAll<HTMLElement>('button, input')].filter((el) => !el.closest('[hidden]'))
    const primeiro = focaveis[0]
    const ultimo = focaveis[focaveis.length - 1]
    ultimo.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(primeiro)
    primeiro.focus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(ultimo)
  })

  it('a busca filtra por rótulo, descrição e palavras, e escolher um resultado leva à seção', async () => {
    render(<App />)
    const { dialog } = await abrir()
    const busca = within(dialog).getByRole('searchbox', { name: 'Buscar configurações' })

    fireEvent.change(busca, { target: { value: 'placa de video' } })
    const resultados = within(dialog).getByRole('list')
    expect(within(resultados).getAllByRole('listitem')).toHaveLength(1)
    expect(within(resultados).getByText('Modo gráfico e placa de vídeo')).toBeTruthy()
    expect(within(resultados).getByText('Vale ao reabrir o app')).toBeTruthy()

    fireEvent.change(busca, { target: { value: 'zzzxyz' } })
    expect(within(dialog).getByText('Nenhuma configuração encontrada. Tente outra palavra.')).toBeTruthy()

    fireEvent.change(busca, { target: { value: 'tema' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /^Tema/ }))
    const secao = dialog.querySelector<HTMLElement>('[data-settings-id="tema"]')
    await waitFor(() => expect(document.activeElement).toBe(secao))
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled()
    expect((busca as HTMLInputElement).value).toBe('')
  })

  it('openSettings(topico, configuracao) leva direto à seção pedida', async () => {
    render(<App />)
    act(() => openSettings('github', 'github'))
    const dialog = await screen.findByRole('dialog', { name: 'Configurações' })
    await waitFor(() => expect(document.activeElement).toBe(dialog.querySelector('[data-settings-id="github"]')))
  })

  it('abrir, usar e fechar não remonta o que está por baixo (terminais, gaveta)', async () => {
    render(<App />)
    const terminal = screen.getByRole('button', { name: 'Terminal vivo' })
    await abrir()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'tema' } })
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: 'Terminal vivo' })).toBe(terminal)
    expect(mounts).toHaveBeenCalledTimes(1)
  })
})

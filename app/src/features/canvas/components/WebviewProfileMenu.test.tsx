// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ReactFlowProvider, useStoreApi } from '@xyflow/react'
import { useEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SuperficieContexto } from '../../shared/janelas/superficie-contexto'
import { WebviewProfileMenu } from './WebviewProfileMenu'

const remove = vi.hoisted(() => vi.fn())

vi.mock('../hooks/useWebviewProfiles', () => ({
  useWebviewProfiles: () => ({ profiles: [{ id: 'p1', name: 'Trabalho', color: 'blue' }], ready: true, create: vi.fn(), remove }),
}))
vi.mock('../hooks/useWebviewSitePermissions', () => ({
  useWebviewSitePermissions: () => ({ decisions: [], revoke: vi.fn() }),
}))

let fluxo: ReturnType<typeof useStoreApi>
function Sonda() {
  const store = useStoreApi()
  useEffect(() => {
    fluxo = store
  }, [store])
  return null
}

const botao = () => screen.getByRole('button', { name: 'Padrão' })
const abrir = () => {
  render(
    <ReactFlowProvider>
      <Sonda />
      <WebviewProfileMenu profileId={undefined} onChange={() => {}} />
    </ReactFlowProvider>,
  )
  fireEvent.click(botao())
}
const mover = (transform: [number, number, number]) => act(() => fluxo.setState({ transform }))

describe('menu de perfil da Página Web', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('fecha quando o canvas se move e devolve o foco de quem digitava ao botão, sem apagar o nome', () => {
    abrir()
    const campo = screen.getByRole('textbox', { name: 'Nome do novo perfil' })
    fireEvent.change(campo, { target: { value: 'Novo' } })
    campo.focus()

    mover([0, 0, 1])
    expect(screen.queryByRole('menu')).not.toBeNull()

    mover([0, 0, 2])
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(botao())
    // `nokey`: com o foco no botão, o Backspace não chega ao React Flow.
    expect(botao().classList.contains('nokey')).toBe(true)

    fireEvent.click(botao())
    expect((screen.getByRole('textbox', { name: 'Nome do novo perfil' }) as HTMLInputElement).value).toBe('Novo')
  })

  it('fecha com clique fora que não borbulha (bloco do canvas) e ao clicar dentro da página web (blur)', () => {
    abrir()
    const bloco = document.body.appendChild(document.createElement('div'))
    bloco.addEventListener('pointerdown', (event) => event.stopPropagation())
    fireEvent.pointerDown(bloco)
    expect(screen.queryByRole('menu')).toBeNull()
    bloco.remove()

    fireEvent.click(botao())
    fireEvent.blur(window)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('continua mostrando o erro da exclusão mesmo se o confirm nativo tirar o foco da janela', async () => {
    remove.mockResolvedValue({ ok: false, message: 'Não foi possível excluir.' })
    vi.spyOn(window, 'confirm').mockImplementation(() => {
      fireEvent.blur(window)
      return true
    })
    abrir()

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Excluir o perfil Trabalho' })))

    expect(screen.getByRole('alert').textContent).toBe('Não foi possível excluir.')
  })

  it('com o bloco em outra janela, abre nela e não fecha com o canvas da principal', () => {
    const outra = document.implementation.createHTMLDocument()
    render(
      <ReactFlowProvider>
        <Sonda />
        <SuperficieContexto.Provider value={{ destacada: true, documento: outra, destacar: () => {}, voltar: () => {} }}>
          <WebviewProfileMenu profileId={undefined} onChange={() => {}} />
        </SuperficieContexto.Provider>
      </ReactFlowProvider>,
      { container: outra.body.appendChild(outra.createElement('div')) },
    )
    // `click()` direto: o fireEvent exige uma janela, e este documento não tem.
    act(() => (outra.querySelector('[aria-haspopup="menu"]') as HTMLElement).click())

    mover([10, 0, 2])

    expect(outra.querySelector('[role="menu"]')).not.toBeNull()
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })
})

// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../test-support/jsdom-storage'
import { ThemeProvider } from './ThemeProvider'
import { useAppTheme } from './theme-context'
import { THEME_STORAGE_KEY } from './theme-storage'

/** `prefers-color-scheme` controlável: o teste liga e desliga o escuro do "sistema" com o app montado. */
function stubSystemTheme(initialDark: boolean) {
  let dark = initialDark
  const listeners = new Set<(event: { matches: boolean }) => void>()
  window.matchMedia = vi.fn(() => ({
    get matches() {
      return dark
    },
    addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => listeners.delete(listener),
  })) as unknown as typeof window.matchMedia
  return {
    change(next: boolean) {
      dark = next
      act(() => listeners.forEach((listener) => listener({ matches: next })))
    },
    listeners,
  }
}

function Probe() {
  const { theme, resolvedTheme, setTheme } = useAppTheme()
  return (
    <>
      <output data-testid="estado">{`${theme}/${resolvedTheme}`}</output>
      <button type="button" onClick={() => setTheme('system')}>
        Sistema
      </button>
      <button type="button" onClick={() => setTheme('light')}>
        Claro
      </button>
    </>
  )
}

const mirror = { setTheme: vi.fn(), getTheme: vi.fn<() => Promise<string | null>>() }

beforeEach(() => {
  instalarLocalStorageEmMemoria()
  delete document.documentElement.dataset.theme
  mirror.setTheme.mockClear()
  mirror.getTheme.mockReset().mockResolvedValue(null)
  ;(window as unknown as { felixo: unknown }).felixo = { settings: mirror }
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

describe('ThemeProvider', () => {
  it('"Sistema" aplica o tema do sistema e acompanha a mudança sem recarregar', () => {
    const system = stubSystemTheme(true)
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    act(() => screen.getByRole('button', { name: 'Sistema' }).click())

    expect(screen.getByTestId('estado').textContent).toBe('system/dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('system')

    system.change(false)
    expect(screen.getByTestId('estado').textContent).toBe('system/light')
    expect(document.documentElement.dataset.theme).toBe('light')

    system.change(true)
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('com tema fixo o sistema não mexe em nada, e sair do "Sistema" para de ouvi-lo', () => {
    const system = stubSystemTheme(true)
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    act(() => screen.getByRole('button', { name: 'Claro' }).click())
    system.change(false)
    system.change(true)
    expect(screen.getByTestId('estado').textContent).toBe('light/light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('espelha a escolha no processo principal ao mudar (inclusive "system", que ele resolve pelo sistema)', () => {
    stubSystemTheme(true)
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(mirror.setTheme).not.toHaveBeenCalled()
    act(() => screen.getByRole('button', { name: 'Sistema' }).click())
    expect(mirror.setTheme).toHaveBeenLastCalledWith('system')
    act(() => screen.getByRole('button', { name: 'Claro' }).click())
    expect(mirror.setTheme).toHaveBeenLastCalledWith('light')
  })

  it('quem já tinha tema salvo continua com ele e o espelho é atualizado, sem consultar o processo principal', () => {
    stubSystemTheme(true)
    window.localStorage.setItem(THEME_STORAGE_KEY, 'high_contrast')
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(screen.getByTestId('estado').textContent).toBe('high_contrast/high_contrast')
    expect(document.documentElement.dataset.theme).toBe('high_contrast')
    expect(mirror.setTheme).toHaveBeenCalledWith('high_contrast')
    expect(mirror.getTheme).not.toHaveBeenCalled()
  })

  it('localStorage vazio mas espelho com escolha: a escolha volta, sem a pessoa cair no escuro', async () => {
    stubSystemTheme(true)
    mirror.getTheme.mockResolvedValue('light')
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    await waitFor(() => expect(screen.getByTestId('estado').textContent).toBe('light/light'))
    // A gravação e o data-theme saem num efeito depois desse render: sob carga ainda não rodaram.
    await waitFor(() => {
      expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('light')
      expect(document.documentElement.dataset.theme).toBe('light')
    })
  })

  it('localStorage e espelho vazios: segue no escuro de sempre e não grava nada em nenhum dos dois', async () => {
    stubSystemTheme(true)
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    await waitFor(() => expect(mirror.getTheme).toHaveBeenCalled())
    expect(screen.getByTestId('estado').textContent).toBe('dark/dark')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
    expect(mirror.setTheme).not.toHaveBeenCalled()
  })

  it('espelho com valor desconhecido é ignorado', async () => {
    stubSystemTheme(true)
    mirror.getTheme.mockResolvedValue('sepia')
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    await waitFor(() => expect(mirror.getTheme).toHaveBeenCalled())
    expect(screen.getByTestId('estado').textContent).toBe('dark/dark')
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
  })

  it('"Sistema" gravado de uma sessão anterior volta como "Sistema" e acompanha o sistema já na abertura', () => {
    stubSystemTheme(false)
    window.localStorage.setItem(THEME_STORAGE_KEY, 'system')
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(screen.getByTestId('estado').textContent).toBe('system/light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('sem matchMedia (ambiente sem a API) "Sistema" cai no escuro e não quebra', () => {
    ;(window as unknown as { matchMedia?: unknown }).matchMedia = undefined
    window.localStorage.setItem(THEME_STORAGE_KEY, 'system')
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(screen.getByTestId('estado').textContent).toBe('system/dark')
  })
})

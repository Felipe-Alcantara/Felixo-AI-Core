// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OpenInVsCodeButton, VsCodeBridgeBadge } from './OpenInVsCodeButton'

afterEach(() => cleanup())

const ponte = (textFiles: Record<string, unknown>) => {
  ;(window as unknown as { felixo: unknown }).felixo = { textFiles }
}

describe('Abrir no VS Code', () => {
  it('manda o caminho e a linha do clique; a recusa vira aviso com o motivo', async () => {
    const openInVsCode = vi.fn(async () => ({ ok: false, message: 'VS Code não encontrado neste computador.' }))
    ponte({ openInVsCode })
    render(<OpenInVsCodeButton path="/p/a.ts" getLine={() => 3} className="x" />)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Abrir no VS Code' }))
    })

    expect(openInVsCode).toHaveBeenCalledWith({ path: '/p/a.ts', line: 3 })
    expect(screen.getByRole('alert').textContent).toBe('VS Code não encontrado neste computador.')
  })

  it('o selo diz se há editor na pasta e confere de novo ao voltar para o app', async () => {
    let ide: string | null = null
    ponte({ ideWindow: vi.fn(async () => ({ ok: true, ide })) })
    await act(async () => {
      render(<VsCodeBridgeBadge folder="/projetos/loja" />)
    })
    expect(screen.getByText('VS Code fechado').getAttribute('title')).toContain('loja')

    ide = 'Visual Studio Code'
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(screen.getByText('VS Code aberto').getAttribute('title')).toContain('Visual Studio Code')
  })
})

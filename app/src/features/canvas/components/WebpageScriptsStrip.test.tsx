// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onOpenSettingsRequest } from '../../settings/settings-events'
import type { UserScriptRun } from '../types'
import { WebpageScriptsStrip } from './WebpageScriptsStrip'

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

describe('faixa de scripts do bloco Página Web', () => {
  it('diz quantos e quais rodaram, acompanha a navegação e leva às Configurações', async () => {
    let avisar: (aviso: { webContentsId: number; scripts: UserScriptRun[] }) => void = () => {}
    Object.assign(window, {
      felixo: {
        userscripts: {
          ranIn: vi.fn(async () => ({ ok: true, scripts: [{ id: 'us-a', nome: 'Sem banner', falhou: false }] })),
          onRan: (callback: typeof avisar) => ((avisar = callback), () => {}),
        },
      },
    })
    const pedidos: unknown[] = []
    const parar = onOpenSettingsRequest((pedido) => pedidos.push(pedido))
    render(<WebpageScriptsStrip webContentsId={7} />)

    expect((await screen.findByRole('status')).textContent).toContain('1 script nesta página: Sem banner')
    act(() => avisar({ webContentsId: 7, scripts: [{ id: 'us-a', nome: 'Sem banner', falhou: false }, { id: 'us-b', nome: 'Tema', falhou: true }] }))
    expect(screen.getByRole('status').textContent).toContain('2 scripts nesta página: Sem banner, Tema (não rodou)')
    // Aviso de outro bloco não mexe neste; página sem script esconde a faixa.
    act(() => avisar({ webContentsId: 8, scripts: [] }))
    expect(screen.getByRole('status')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Gerenciar scripts de usuário' }))
    expect(pedidos).toEqual([{ topico: 'navegador', configuracao: 'scripts-de-usuario' }])
    act(() => avisar({ webContentsId: 7, scripts: [] }))
    expect(screen.queryByRole('status')).toBeNull()
    parar()
  })
})

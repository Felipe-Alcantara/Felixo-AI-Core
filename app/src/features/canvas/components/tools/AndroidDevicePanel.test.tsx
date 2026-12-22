// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AndroidDevicePanel } from './AndroidDevicePanel'
import type { AndroidStatusResult } from '../../../shared/types/android-device'

function abrir(status: Partial<Extract<AndroidStatusResult, { ok: true }>>) {
  const androidDevice = {
    status: vi.fn(async () => ({ ok: true, platform: 'win32', adb: true, scrcpy: true, devices: [], ...status })),
    mirror: vi.fn(async () => ({ ok: false, message: 'O scrcpy fechou com erro.' })),
    screenshot: vi.fn(async () => ({ ok: true, message: 'Captura adicionada ao canvas.' })),
  }
  ;(window as unknown as { felixo: unknown }).felixo = { androidDevice }
  render(<AndroidDevicePanel onClose={() => {}} />)
  return androidDevice
}

/** O Node 25 traz um `localStorage` global próprio, sem métodos, por cima do jsdom. */
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })

describe('AndroidDevicePanel', () => {
  afterEach(cleanup)

  it('sem os programas e sem aparelho, diz o que instalar e como ligar a depuração USB', async () => {
    abrir({ scrcpy: false })

    expect(await screen.findByText('Falta instalar: scrcpy')).toBeTruthy()
    expect(screen.getByText(/winget install --exact Genymobile\.scrcpy/)).toBeTruthy()
    expect(screen.getByText('Nenhum aparelho encontrado')).toBeTruthy()
    expect(screen.getByText(/ligue "Depuração USB"/)).toBeTruthy()
  })

  it('só o aparelho pronto tem ações; o resto explica o estado', async () => {
    const bridge = abrir({
      devices: [
        { serial: 'R58M', state: 'ready', model: 'Pixel 7' },
        { serial: 'ABC', state: 'unauthorized', model: '' },
      ],
    })

    fireEvent.click(await screen.findByRole('button', { name: 'Capturar a tela de Pixel 7 para o canvas' }))

    expect((await screen.findByRole('status')).textContent).toBe('Captura adicionada ao canvas.')
    expect(bridge.screenshot).toHaveBeenCalledWith({ serial: 'R58M' })
    expect(screen.getByText('Não autorizado')).toBeTruthy()
    expect(screen.getByText(/aceite "Permitir depuração USB"\. Depois/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /ABC/ })).toBeNull()
    await waitFor(() => expect(bridge.status).toHaveBeenCalledTimes(2))
  })

  it('mostra a falha do espelhamento e desliga o botão sem scrcpy', async () => {
    abrir({ devices: [{ serial: 'R58M', state: 'ready', model: 'Pixel 7' }] })
    fireEvent.click(await screen.findByRole('button', { name: 'Espelhar a tela de Pixel 7' }))
    expect((await screen.findByRole('status')).textContent).toBe('O scrcpy fechou com erro.')
    cleanup()

    abrir({ scrcpy: false, devices: [{ serial: 'R58M', state: 'ready', model: 'Pixel 7' }] })
    const espelhar = await screen.findByRole('button', { name: 'Espelhar a tela de Pixel 7' })
    expect((espelhar as HTMLButtonElement).disabled).toBe(true)
  })
})

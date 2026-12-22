// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../../../shared/test-support/jsdom-storage'
import { onNotificationPreferencesChanged, readNotificationPreferences } from '../../services/notification-preferences'
import { NotificationSoundSettings, SystemNotificationSettings } from './NotificationSettingsSection'

beforeEach(() => {
  instalarLocalStorageEmMemoria()
  ;(window as unknown as { felixo: unknown }).felixo = { desktopAttention: {} }
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

describe('som das notificações', () => {
  it('o volume grava na hora e avisa o canvas', () => {
    const canvas = vi.fn()
    const parar = onNotificationPreferencesChanged(canvas)
    render(<NotificationSoundSettings />)
    fireEvent.change(screen.getByRole('slider', { name: 'Volume das notificações' }), { target: { value: '40' } })
    parar()
    expect(readNotificationPreferences().volume).toBe(0.4)
    expect(canvas).toHaveBeenCalledWith(expect.objectContaining({ volume: 0.4 }))
    expect(screen.getByText('40%')).toBeTruthy()
  })

  it('no zero aparece "Mudo", não há o que testar e o volume de volta é lembrado', () => {
    render(<NotificationSoundSettings />)
    const volume = screen.getByRole('slider', { name: 'Volume das notificações' })
    fireEvent.change(volume, { target: { value: '70' } })
    fireEvent.change(volume, { target: { value: '0' } })
    expect(screen.getByText('Mudo')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Testar som' }) as HTMLButtonElement).disabled).toBe(true)
    expect(readNotificationPreferences().lastVolume).toBe(0.7)
  })
})

describe('avisos pelo sistema', () => {
  it('ligar mostra as categorias, e cada uma grava', () => {
    render(<SystemNotificationSettings />)
    expect(screen.queryByRole('switch', { name: /Avisar o sistema:/ })).toBeNull()
    fireEvent.click(screen.getByRole('switch', { name: 'Avisar pelo sistema com o app fora de foco' }))
    const categorias = screen.getAllByRole('switch', { name: /Avisar o sistema:/ })
    expect(categorias).toHaveLength(3)
    fireEvent.click(categorias[2])
    expect(readNotificationPreferences().system).toEqual({
      enabled: true,
      categories: { 'needs-response': true, failed: true, finished: true },
      finishedMinSeconds: 60,
    })

    const minimo = screen.getByRole('spinbutton', { name: /Tempo mínimo de trabalho/ })
    fireEvent.change(minimo, { target: { value: '15' } })
    expect(readNotificationPreferences().system.finishedMinSeconds).toBe(15)
    // Campo apagado para digitar outro número não grava 0.
    fireEvent.change(minimo, { target: { value: '' } })
    expect(readNotificationPreferences().system.finishedMinSeconds).toBe(15)
  })
})

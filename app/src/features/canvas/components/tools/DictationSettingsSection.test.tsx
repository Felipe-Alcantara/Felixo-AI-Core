// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOCAL_SERVER_SUGGESTION } from '../../services/dictation'
import { DictationSettingsSection } from './DictationSettingsSection'

function ligar(language = 'pt') {
  const config = { baseUrl: 'https://api.openai.com/v1', model: 'whisper-1', language, keyConfigured: false, keyRequired: true }
  const speech = {
    getConfig: vi.fn(async () => ({ ok: true, config })),
    saveConfig: vi.fn(async (next: Record<string, string>) => ({ ok: true, config: { ...config, ...next } })),
    getMicrophoneStatus: vi.fn(async () => ({ ok: true, status: 'granted' })),
    setKey: vi.fn(),
    clearKey: vi.fn(),
    requestMicrophone: vi.fn(),
  }
  window.felixo = { platform: 'win32', speech } as unknown as typeof window.felixo
  return speech
}

const escondido = (el: Element) => Boolean(el.closest('[hidden]'))

// O jsdom não tem layout; o menu do FelixoSelect rola a opção ativa para a vista.
HTMLElement.prototype.scrollIntoView = vi.fn()

afterEach(() => {
  cleanup()
  window.felixo = undefined
})

describe('Ditado nas Configurações', () => {
  it('deixa endereço, modelo e idioma atrás de "Mostrar opções avançadas"', async () => {
    ligar()
    render(<DictationSettingsSection />)
    const salvar = await screen.findByRole('button', { name: 'Salvar endereço, modelo e idioma', hidden: true })
    expect(escondido(salvar)).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar opções avançadas' }))
    expect(escondido(salvar)).toBe(false)
  })

  it('escolhe o idioma num seletor com "Automático" e grava com o Salvar único', async () => {
    const speech = ligar()
    render(<DictationSettingsSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Mostrar opções avançadas' }))
    fireEvent.click(await screen.findByRole('combobox', { name: 'Idioma do ditado' }))
    expect(screen.getByRole('option', { name: /Automático/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('option', { name: 'Inglês (en)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar endereço, modelo e idioma' }))
    await waitFor(() => expect(speech.saveConfig).toHaveBeenCalledWith(expect.objectContaining({ language: 'en' })))
  })

  it('mostra no seletor um idioma salvo que não está na lista', async () => {
    ligar('nl')
    render(<DictationSettingsSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Mostrar opções avançadas' }))
    expect((await screen.findByRole('combobox', { name: 'Idioma do ditado' })).textContent).toContain('nl')
  })

  it('trocar o motor grava na hora, sem depender do Salvar escondido', async () => {
    const speech = ligar()
    render(<DictationSettingsSection />)
    fireEvent.click(await screen.findByRole('radio', { name: /Servidor local/ }))
    await waitFor(() => expect(speech.saveConfig).toHaveBeenCalledWith(expect.objectContaining({ baseUrl: LOCAL_SERVER_SUGGESTION })))
    expect(await screen.findByText(/Motor salvo/)).toBeTruthy()
  })
})

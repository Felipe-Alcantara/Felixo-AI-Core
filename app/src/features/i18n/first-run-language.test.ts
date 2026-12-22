// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captureOnboardingBootSignals, resetOnboardingBootSignalsForTests } from '../onboarding/onboarding-boot-signals'
import { mayAskLanguage, preferredLocale, shouldAskLanguage } from './first-run-language'
import { getLocale, loadLocale, setLocale } from './i18n-store'
import { LanguageQuestion } from './LanguageQuestion'

function memoria(inicial: Record<string, string> = {}): Storage {
  const dados = new Map(Object.entries(inicial))
  return {
    get length() {
      return dados.size
    },
    key: (index) => [...dados.keys()][index] ?? null,
    getItem: (key) => dados.get(key) ?? null,
    setItem: (key, value) => void dados.set(key, value),
    removeItem: (key) => void dados.delete(key),
    clear: () => dados.clear(),
  }
}

const abrir = (storage: Storage) => shouldAskLanguage(captureOnboardingBootSignals(storage), storage)

describe('pergunta de idioma da primeira abertura', () => {
  beforeEach(() => {
    resetOnboardingBootSignalsForTests()
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    // O jsdom não implementa o modal nativo.
    HTMLDialogElement.prototype.showModal ??= function () {
      this.open = true
    }
    HTMLDialogElement.prototype.close ??= function () {
      this.open = false
    }
  })
  afterEach(() => setLocale('pt-BR', null))

  it('perfil novo pergunta; depois de responder, a segunda abertura não pergunta', () => {
    const storage = memoria()
    expect(abrir(storage)).toBe(true)
    setLocale('en', storage)
    expect(loadLocale(storage)).toBe('en')
    expect(abrir(storage)).toBe(false)
  })

  it('quem já usa não vê e continua em português', () => {
    const storage = memoria({ 'felixo-ai-core.theme': 'dark' })
    expect(abrir(storage)).toBe(false)
    expect(loadLocale(storage)).toBe('pt-BR')
  })

  it('fechado o app sem responder, pergunta de novo mesmo com o tema já gravado', () => {
    const storage = memoria()
    abrir(storage)
    storage.setItem('felixo-ai-core.theme', 'dark')
    expect(abrir(storage)).toBe(true)
  })

  it('só o app pergunta: a automação fica de fora, a não ser que peça a primeira abertura', () => {
    expect(mayAskLanguage({})).toBe(true)
    expect(mayAskLanguage({ devtools: {} })).toBe(false)
    expect(mayAskLanguage({ devtools: { onboarding: false } })).toBe(false)
    expect(mayAskLanguage({ devtools: { onboarding: true } })).toBe(true)
    expect(mayAskLanguage(undefined)).toBe(false)
  })

  it('o idioma do computador só escolhe o botão focado', () => {
    expect(preferredLocale('pt-PT')).toBe('pt-BR')
    expect(preferredLocale('de-DE')).toBe('en')
  })

  it('mostra os dois idiomas, foca o do computador e devolve a escolha; Esc fica em português', async () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US')
    const host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    const onChoose = vi.fn()
    await act(async () => root.render(createElement(LanguageQuestion, { onChoose })))
    const dialog = host.querySelector('dialog')!
    expect(dialog.textContent).toContain('Em que idioma você quer usar o app?')
    expect(dialog.textContent).toContain('Which language do you want to use?')
    expect(document.activeElement?.textContent).toBe('English')
    await act(async () => (document.activeElement as HTMLButtonElement).click())
    expect(onChoose).toHaveBeenLastCalledWith('en')
    await act(async () => void dialog.dispatchEvent(new Event('cancel', { cancelable: true })))
    expect(onChoose).toHaveBeenLastCalledWith('pt-BR')
    await act(async () => root.unmount())
    host.remove()
    expect(getLocale()).toBe('pt-BR')
  })
})

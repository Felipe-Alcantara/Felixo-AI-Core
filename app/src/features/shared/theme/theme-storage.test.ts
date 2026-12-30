import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

import papel from './exemplos/papel.felixo-theme.json'
import { idDoTema, TEMAS_STORAGE_KEY } from './temas-importados'
import { THEME_OPTIONS } from './theme-options'
import { SYSTEM_DARK_QUERY, THEME_STORAGE_KEY, isAppTheme, loadTheme, readStoredTheme, resolveTheme, saveTheme } from './theme-storage'

function installLocalStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  })
  return values
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('tema salvo', () => {
  it('guarda o claro e devolve o claro na próxima abertura', () => {
    const values = installLocalStorage()

    saveTheme('light')

    expect(values.get(THEME_STORAGE_KEY)).toBe('light')
    expect(loadTheme()).toBe('light')
  })

  it('mantém os temas que já existiam', () => {
    installLocalStorage({ [THEME_STORAGE_KEY]: 'high_contrast' })
    expect(loadTheme()).toBe('high_contrast')
  })

  it('cai no escuro quando não há escolha ou o valor salvo é desconhecido', () => {
    installLocalStorage()
    expect(loadTheme()).toBe('dark')

    installLocalStorage({ [THEME_STORAGE_KEY]: 'sepia' })
    expect(loadTheme()).toBe('dark')
  })

  it('cai no escuro quando o localStorage não está disponível', () => {
    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new Error('bloqueado')
      },
    })
    expect(loadTheme()).toBe('dark')
    expect(() => saveTheme('light')).not.toThrow()
  })

  it('reconhece só os quatro temas', () => {
    expect(['dark', 'light', 'high_contrast', 'system'].every(isAppTheme)).toBe(true)
    expect(isAppTheme('Light')).toBe(false)
    expect(isAppTheme(undefined)).toBe(false)
  })

  it('"Sistema" é guardado como escolha própria e só a leitura distingue "sem escolha" de "escuro"', () => {
    const values = installLocalStorage()
    expect(readStoredTheme()).toBeNull()
    saveTheme('system')
    expect(values.get(THEME_STORAGE_KEY)).toBe('system')
    expect(loadTheme()).toBe('system')
    expect(readStoredTheme()).toBe('system')

    installLocalStorage({ [THEME_STORAGE_KEY]: 'sepia' })
    expect(readStoredTheme()).toBeNull()
  })

  it('resolve "Sistema" pelo tema do sistema e deixa os outros como estão', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('high_contrast', false)).toBe('high_contrast')
  })
})

describe('opções do seletor', () => {
  it('oferece Sistema, Escuro, Claro e Alto contraste, nessa ordem, todas válidas', () => {
    expect(THEME_OPTIONS.map((option) => [option.value, option.label])).toEqual([
      ['system', 'Sistema'],
      ['dark', 'Escuro'],
      ['light', 'Claro'],
      ['high_contrast', 'Alto contraste'],
    ])
    expect(THEME_OPTIONS.every((option) => isAppTheme(option.value))).toBe(true)
  })
})

describe('tema antes do React', () => {
  it('o script do index.html lê a mesma chave e aplica só temas conhecidos', () => {
    const html = readFileSync(new URL('../../../../index.html', import.meta.url), 'utf8')
    const head = html.slice(0, html.indexOf('</head>'))

    expect(head).toContain(`localStorage.getItem('${THEME_STORAGE_KEY}')`)
    expect(head).toContain("temaSalvo === 'light' || temaSalvo === 'high_contrast'")
  })

  it('o script do index.html resolve "Sistema" pela mesma consulta do ThemeProvider, antes da primeira pintura', () => {
    const html = readFileSync(new URL('../../../../index.html', import.meta.url), 'utf8')
    const head = html.slice(0, html.indexOf('</head>'))

    expect(head).toContain("temaSalvo === 'system'")
    expect(head).toContain(`window.matchMedia('${SYSTEM_DARK_QUERY}')`)
  })

  it('o script do index.html aplica a base e o fundo do tema importado, e ignora o que não é cor', () => {
    const html = readFileSync(new URL('../../../../index.html', import.meta.url), 'utf8')
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]
    const abrir = (background: string) => {
      const guardado: Record<string, string> = {
        [THEME_STORAGE_KEY]: idDoTema(papel),
        [TEMAS_STORAGE_KEY]: JSON.stringify([{ ...papel, colors: { background } }]),
      }
      const raiz = { dataset: {} as Record<string, string>, style: { setProperty: vi.fn() } }
      new Function('window', 'document', script)({ localStorage: { getItem: (chave: string) => guardado[chave] ?? null } }, { documentElement: raiz })
      return raiz
    }
    const raiz = abrir('#f3ecdf')
    expect(raiz.dataset.theme).toBe('light')
    expect(raiz.style.setProperty).toHaveBeenCalledWith('--boot-fundo', '#f3ecdf')
    expect(abrir('url(x)').style.setProperty).not.toHaveBeenCalled()
  })
})

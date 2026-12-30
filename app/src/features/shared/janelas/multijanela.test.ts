// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TerminalSessionStore } from '../../canvas/terminal/terminal-session-store'
import mare from '../theme/exemplos/mare.felixo-theme.json'
import papel from '../theme/exemplos/papel.felixo-theme.json'
import type { Tema } from '../theme/tema-arquivo'
import { aplicarTemaProprio } from '../theme/temas-importados'
import { AUX_FRAME_PREFIX, abrirJanelaAuxiliar, acompanharJanela, clonarEstilos, documentoDe, estaEmJanelaAuxiliar, janelaDe } from './multijanela'

function outraJanela(): Document {
  return document.implementation.createHTMLDocument('aux')
}

describe('documentoDe / janelaDe', () => {
  it('devolvem o global para um nó solto ou ausente e o da janela onde o nó está', () => {
    expect(documentoDe(null)).toBe(document)
    expect(documentoDe(document.createElement('div'))).toBe(document)
    expect(janelaDe(document.body)).toBe(window)

    const aux = outraJanela()
    const no = aux.createElement('div')
    aux.body.appendChild(no)
    expect(documentoDe(no)).toBe(aux)
    expect(documentoDe(aux)).toBe(aux)
    // Sem `defaultView` (documento solto), cai no global em vez de lançar.
    expect(janelaDe(no)).toBe(window)
  })

  it('estaEmJanelaAuxiliar é falso para a janela global', () => {
    expect(estaEmJanelaAuxiliar(document.body)).toBe(false)
  })
})

describe('acompanharJanela', () => {
  it('a confirmação sai na janela em foco, e a original volta quando a última fecha', () => {
    const original = vi.fn(() => false)
    window.confirm = original
    const janela = (emFoco: boolean) => ({ closed: false, document: { hasFocus: () => emFoco }, confirm: vi.fn(() => true), navigator: {} }) as unknown as Window
    const fundo = janela(false)
    const frente = janela(true)
    const soltarFundo = acompanharJanela(fundo)
    expect(window.confirm('a')).toBe(false)
    const soltarFrente = acompanharJanela(frente)
    expect(window.confirm('b')).toBe(true)
    expect(frente.confirm).toHaveBeenCalledWith('b')
    expect(fundo.confirm).not.toHaveBeenCalled()
    soltarFrente()
    soltarFundo()
    expect(window.confirm).toBe(original)
  })
})

describe('abrirJanelaAuxiliar', () => {
  afterEach(() => vi.restoreAllMocks())

  it('usa só about:blank e o prefixo fixo que o processo principal aceita', () => {
    const abrir = vi.spyOn(window, 'open').mockReturnValue(null)
    abrirJanelaAuxiliar('t1')
    expect(abrir).toHaveBeenCalledWith('about:blank', `${AUX_FRAME_PREFIX}t1`)
  })
})

describe('clonarEstilos', () => {
  it('copia os estilos, acompanha o que entra e sai e para ao desligar', async () => {
    const aux = outraJanela()
    const estilo = document.createElement('style')
    estilo.textContent = '.a{color:red}'
    document.head.appendChild(estilo)
    try {
      const parar = clonarEstilos(document, aux)
      expect(aux.head.querySelectorAll('style')).toHaveLength(1)
      expect(aux.head.querySelector('style')?.textContent).toBe('.a{color:red}')

      const novo = document.createElement('style')
      novo.textContent = '.b{}'
      document.head.appendChild(novo)
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(aux.head.querySelectorAll('style')).toHaveLength(2)

      estilo.remove()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(aux.head.querySelectorAll('style')).toHaveLength(1)

      parar()
      document.head.appendChild(document.createElement('style'))
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(aux.head.querySelectorAll('style')).toHaveLength(1)
      novo.remove()
    } finally {
      estilo.remove()
    }
  })

  it('leva o tema e o Modo Performance do <html>, na abertura e quando mudam', async () => {
    const aux = outraJanela()
    const raiz = document.documentElement
    raiz.dataset.theme = 'light'
    raiz.dataset.performanceMode = 'on'
    raiz.dataset.visual = 'classico'
    try {
      const parar = clonarEstilos(document, aux)
      expect(aux.documentElement.dataset).toMatchObject({ theme: 'light', performanceMode: 'on', visual: 'classico' })

      raiz.dataset.theme = 'high_contrast'
      delete raiz.dataset.performanceMode
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(aux.documentElement.dataset.theme).toBe('high_contrast')
      expect(aux.documentElement.hasAttribute('data-performance-mode')).toBe(false)
      parar()
    } finally {
      delete raiz.dataset.theme
      delete raiz.dataset.performanceMode
      delete raiz.dataset.visual
    }
  })
})

it('a janela solta ganha o tema importado, segue a troca e o perde junto com a principal', async () => {
  const aux = document.implementation.createHTMLDocument('aux')
  const parar = clonarEstilos(document, aux)
  const proximaTarefa = () => new Promise((resolve) => setTimeout(resolve, 0))
  try {
    for (const tema of [papel, mare] as Tema[]) {
      aplicarTemaProprio(tema)
      await proximaTarefa()
      expect(aux.documentElement.hasAttribute('data-tema-proprio')).toBe(true)
      expect(aux.head.textContent).toContain(`--marca: ${tema.colors.accent}`)
    }
    aplicarTemaProprio(null)
    await proximaTarefa()
    expect(aux.documentElement.hasAttribute('data-tema-proprio')).toBe(false)
    expect(aux.head.textContent).not.toContain('--marca')
  } finally {
    parar()
    aplicarTemaProprio(null)
  }
})

describe('TerminalSessionStore: hostOf / moveTo (um dono por xterm vivo)', () => {
  function storeComSessao() {
    const origem = document.createElement('div')
    const elemento = document.createElement('div')
    origem.appendChild(elemento)
    const kill = vi.fn()
    ;(window as unknown as { felixo: unknown }).felixo = { pty: { kill }, contextFiles: { release: vi.fn() } }
    const store = new TerminalSessionStore()
    const sessoes = (store as unknown as { sessions: Map<string, unknown> }).sessions
    sessoes.set('t1', { terminal: { element: elemento }, ptySessionId: 'canvas:t1' })
    return { store, origem, elemento, kill }
  }

  it('hostOf é o container atual; sem sessão ou sem montagem, null', () => {
    const { store, origem } = storeComSessao()
    expect(store.hostOf('t1')).toBe(origem)
    expect(store.hostOf('nao-existe')).toBeNull()
  })

  it('moveTo recusa sessão inexistente e nunca encerra o PTY', () => {
    const { store, kill } = storeComSessao()
    const destino = outraJanela().createElement('div')
    expect(store.moveTo('nao-existe', destino)).toBe(false)
    expect(kill).not.toHaveBeenCalled()
  })

  it('o xterm passa a registrar o "soltar o botão" no documento da janela onde está, na ida e na volta', () => {
    const { store, origem, elemento } = storeComSessao()
    const aux = document.implementation.createHTMLDocument('aux')
    Object.defineProperty(aux, 'defaultView', { value: window })
    const destino = aux.createElement('div')
    aux.body.appendChild(destino)
    const core = { _document: document }
    const terminal = { element: elemento, _core: core, open: vi.fn() }
    ;(store as unknown as { sessions: Map<string, { terminal: unknown }> }).sessions.get('t1')!.terminal = terminal
    const seguir = (store as unknown as { seguirJanela: (t: unknown) => void }).seguirJanela.bind(store)
    destino.appendChild(elemento)
    seguir(terminal)
    expect(core._document).toBe(aux)
    origem.appendChild(elemento)
    seguir(terminal)
    expect(core._document).toBe(document)
  })

  it('moveTo leva o mesmo elemento do xterm para o container da outra janela', () => {
    const { store, elemento, kill } = storeComSessao()
    const aux = outraJanela()
    const destino = aux.createElement('div')
    aux.body.appendChild(destino)
    const attach = vi.spyOn(store, 'attach').mockImplementation((_id, container) => {
      container.appendChild(elemento) // o `attach` real faz o mesmo `appendChild`
    })

    expect(store.moveTo('t1', destino)).toBe(true)
    expect(attach).toHaveBeenCalledWith('t1', destino)
    expect(store.hostOf('t1')).toBe(destino)
    expect(documentoDe(elemento)).toBe(aux)
    expect(kill).not.toHaveBeenCalled()
  })
})

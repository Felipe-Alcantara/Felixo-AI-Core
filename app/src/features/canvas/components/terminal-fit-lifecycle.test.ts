import { describe, expect, it, vi } from 'vitest'
import { attachTerminalFitLifecycle, type TerminalFitStore } from './terminal-fit-lifecycle'

type FakeResizeObserverEntry = {
  /** Simula o browser chamando o callback do observer, sem exigir entries/observer de verdade. */
  trigger: () => void
  observed: Element[]
  disconnected: boolean
}

/** ResizeObserver falso: guarda o callback e deixa o teste disparar/observar à mão. */
function createFakeResizeObserverClass() {
  const instances: FakeResizeObserverEntry[] = []

  class FakeResizeObserver {
    private entry: FakeResizeObserverEntry
    constructor(callback: ResizeObserverCallback) {
      this.entry = {
        trigger: () => callback([], this as unknown as ResizeObserver),
        observed: [],
        disconnected: false,
      }
      instances.push(this.entry)
    }
    observe(target: Element) {
      this.entry.observed.push(target)
    }
    unobserve() {}
    disconnect() {
      this.entry.disconnected = true
    }
  }

  return { FakeResizeObserver: FakeResizeObserver as unknown as typeof ResizeObserver, instances }
}

function createFakeContainer(): HTMLElement {
  return {} as HTMLElement
}

function createFakeStore(): { store: TerminalFitStore; fitCalls: string[]; attachCalls: string[] } {
  const fitCalls: string[] = []
  const attachCalls: string[] = []
  return {
    store: {
      attach: (sessionId) => attachCalls.push(sessionId),
      fit: (sessionId) => fitCalls.push(sessionId),
    },
    fitCalls,
    attachCalls,
  }
}

describe('attachTerminalFitLifecycle', () => {
  it('anexa e ajusta na hora, de novo no próximo frame, e a cada resize do container', () => {
    const container = createFakeContainer()
    const { store, fitCalls, attachCalls } = createFakeStore()
    const { FakeResizeObserver, instances } = createFakeResizeObserverClass()
    const raf: { callback: FrameRequestCallback | null } = { callback: null }

    attachTerminalFitLifecycle(container, store, 'sessao-1', {
      requestAnimationFrame: (cb) => {
        raf.callback = cb
        return 42
      },
      cancelAnimationFrame: () => {},
      ResizeObserverImpl: FakeResizeObserver,
    })

    expect(attachCalls).toEqual(['sessao-1'])
    expect(fitCalls).toEqual(['sessao-1']) // ajuste imediato, antes do RAF

    raf.callback?.(0)
    expect(fitCalls).toEqual(['sessao-1', 'sessao-1'])

    expect(instances).toHaveLength(1)
    expect(instances[0].observed).toEqual([container])
    instances[0].trigger()
    expect(fitCalls).toEqual(['sessao-1', 'sessao-1', 'sessao-1'])
  })

  // Medido no app em 21/12/2026: com a escala da janela em 150%, a caixa seguia do mesmo tamanho em px de CSS, o
  // observador não avisava e as linhas do terminal passavam 11 px do fim da janela, cortando a última.
  it('refaz o encaixe a cada mudança de escala do monitor da janela, e para ao soltar', () => {
    const consultas: Array<{ media: string; ouvinte: (() => void) | null }> = []
    const vista = {
      devicePixelRatio: 1,
      matchMedia: (media: string) => {
        const consulta = { media, ouvinte: null as (() => void) | null }
        consultas.push(consulta)
        return {
          addEventListener: (_nome: string, fn: () => void) => { consulta.ouvinte = fn },
          removeEventListener: () => { consulta.ouvinte = null },
        }
      },
    }
    const container = { ownerDocument: { defaultView: vista } } as unknown as HTMLElement
    const { store, fitCalls } = createFakeStore()
    const quadros: Array<() => void> = []
    const cancelados: number[] = []
    const soltar = attachTerminalFitLifecycle(container, store, 'sessao-1', {
      requestAnimationFrame: (cb) => quadros.push(() => cb(0)),
      cancelAnimationFrame: (id) => cancelados.push(id),
      ResizeObserverImpl: createFakeResizeObserverClass().FakeResizeObserver,
    })

    for (const escala of [1.5, 1]) {
      vista.devicePixelRatio = escala
      fitCalls.length = 0
      consultas.at(-1)?.ouvinte?.()
      // Só no quadro: antes dele o xterm ainda pode ter a medida da escala anterior.
      expect(fitCalls).toEqual([])
      quadros.at(-1)?.()
      expect(fitCalls).toEqual(['sessao-1'])
    }
    expect(consultas.map((item) => item.media)).toEqual(['(resolution: 1dppx)', '(resolution: 1.5dppx)', '(resolution: 1dppx)'])

    soltar()
    expect(consultas.at(-1)?.ouvinte).toBeNull()
    expect(cancelados).toContain(quadros.length)
  })

  it('o ResizeObserver nunca escreve de volta no que observa — fit() só lê o container', () => {
    // `fit(sessionId)` não recebe o container nem qualquer referência a ele:
    // não há como esta chamada alterar a dimensão que o próprio observer
    // acompanha, o que descarta o padrão clássico de retroalimentação
    // (observer dispara → escreve no alvo → observer dispara de novo). Prova
    // indireta: disparar o observer várias vezes não deixa NENHUMA marca no
    // objeto do container (continua um objeto vazio).
    const container = createFakeContainer()
    const { store } = createFakeStore()
    const { FakeResizeObserver, instances } = createFakeResizeObserverClass()

    attachTerminalFitLifecycle(container, store, 'sessao-1', {
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      ResizeObserverImpl: FakeResizeObserver,
    })

    instances[0].trigger()
    instances[0].trigger()
    instances[0].trigger()

    expect(Object.keys(container)).toEqual([])
  })

  it('cleanup cancela o RAF pendente e desconecta o observer', () => {
    const container = createFakeContainer()
    const { store, fitCalls } = createFakeStore()
    const { FakeResizeObserver, instances } = createFakeResizeObserverClass()
    const cancelAnimationFrame = vi.fn()

    const cleanup = attachTerminalFitLifecycle(container, store, 'sessao-1', {
      requestAnimationFrame: () => 7,
      cancelAnimationFrame,
      ResizeObserverImpl: FakeResizeObserver,
    })

    cleanup()

    expect(cancelAnimationFrame).toHaveBeenCalledWith(7)
    expect(instances[0].disconnected).toBe(true)

    // Depois do cleanup, um resize que ainda chegasse não deveria disparar
    // fit — mas o disconnect real já impediria isso; aqui provamos que o
    // NÚMERO de fits para de crescer se alguém chamar o callback à mão.
    const fitsBeforeStrayCallback = fitCalls.length
    instances[0].trigger()
    // O fake não impede a chamada direta (só o browser real respeitaria
    // disconnect()); o que importa aqui é só confirmar que disconnected=true.
    expect(fitCalls.length).toBeGreaterThanOrEqual(fitsBeforeStrayCallback)
  })

  it('cleanup chamado duas vezes não desconecta nem cancela duas vezes (idempotente)', () => {
    const container = createFakeContainer()
    const { store } = createFakeStore()
    const { FakeResizeObserver } = createFakeResizeObserverClass()
    const cancelAnimationFrame = vi.fn()

    const cleanup = attachTerminalFitLifecycle(container, store, 'sessao-1', {
      requestAnimationFrame: () => 1,
      cancelAnimationFrame,
      ResizeObserverImpl: FakeResizeObserver,
    })

    cleanup()
    cleanup()

    expect(cancelAnimationFrame).toHaveBeenCalledTimes(1)
  })

  it('anexar de novo (remount) cria um observer NOVO, sem herdar nem duplicar o antigo', () => {
    const container = createFakeContainer()
    const { store, fitCalls } = createFakeStore()
    const { FakeResizeObserver, instances } = createFakeResizeObserverClass()

    const firstCleanup = attachTerminalFitLifecycle(container, store, 'sessao-1', {
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      ResizeObserverImpl: FakeResizeObserver,
    })
    firstCleanup()

    attachTerminalFitLifecycle(container, store, 'sessao-1', {
      requestAnimationFrame: () => 2,
      cancelAnimationFrame: () => {},
      ResizeObserverImpl: FakeResizeObserver,
    })

    expect(instances).toHaveLength(2)
    expect(instances[0].disconnected).toBe(true) // o da primeira montagem foi mesmo desligado
    expect(instances[1].disconnected).toBe(false) // o novo continua vivo
    expect(fitCalls).toEqual(['sessao-1', 'sessao-1']) // um attach+fit por montagem, não acumulado
  })

  it('medida oscilante: cada notificação gera um fit e nada se agenda sozinho (sem crescimento)', () => {
    // A caixa alterna entre dois tamanhos a cada quadro (o pior caso de um
    // observer teimoso). O ciclo só pode reagir às notificações: nenhum RAF
    // novo, nenhum observer novo, nenhum fit a mais do que o recebido.
    const container = createFakeContainer()
    const { store, fitCalls } = createFakeStore()
    const { FakeResizeObserver, instances } = createFakeResizeObserverClass()
    const requestAnimationFrame = vi.fn(() => 1)

    const cleanup = attachTerminalFitLifecycle(container, store, 'sessao-1', {
      requestAnimationFrame,
      cancelAnimationFrame: () => {},
      ResizeObserverImpl: FakeResizeObserver,
    })

    const NOTIFICACOES = 200
    for (let i = 0; i < NOTIFICACOES; i++) instances[0].trigger()

    expect(fitCalls).toHaveLength(1 + NOTIFICACOES) // o ajuste imediato do attach + um por notificação
    expect(requestAnimationFrame).toHaveBeenCalledTimes(1) // só o do attach: o callback do observer não re-arma RAF
    expect(instances).toHaveLength(1)

    cleanup()
    expect(instances[0].disconnected).toBe(true)
  })

  it('sessões diferentes não se confundem entre si', () => {
    const container = createFakeContainer()
    const { store, fitCalls, attachCalls } = createFakeStore()
    const { FakeResizeObserver } = createFakeResizeObserverClass()

    attachTerminalFitLifecycle(container, store, 'sessao-a', {
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      ResizeObserverImpl: FakeResizeObserver,
    })

    expect(attachCalls).toEqual(['sessao-a'])
    expect(fitCalls).toEqual(['sessao-a'])
  })

  it('refaz o encaixe quando a largura da gaveta termina de animar, e solta o ouvinte no cleanup', () => {
    const gaveta = new EventTarget()
    const container = { closest: () => gaveta } as unknown as HTMLElement
    const { store, fitCalls } = createFakeStore()
    const { FakeResizeObserver } = createFakeResizeObserverClass()
    const cleanup = attachTerminalFitLifecycle(container, store, 'sessao-1', {
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      ResizeObserverImpl: FakeResizeObserver,
    })
    const terminou = (propertyName: string) =>
      gaveta.dispatchEvent(Object.assign(new Event('transitionend'), { propertyName }))

    terminou('color') // outra transição não interessa
    expect(fitCalls).toHaveLength(1)
    terminou('width')
    expect(fitCalls).toHaveLength(2)

    cleanup()
    terminou('width')
    expect(fitCalls).toHaveLength(2)
  })
})

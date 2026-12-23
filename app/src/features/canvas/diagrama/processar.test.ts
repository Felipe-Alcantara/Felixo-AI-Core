import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dizer } from './dizer'
import { montarPedido } from './pedido'
import { LIMITE_DE_CAIXAS, processar } from './processar'

// Fora de um worker, o arquivo do ELK entrega um worker de mentira que calcula no próprio processo.
const WorkerDoElk = createRequire(import.meta.url)('elkjs/lib/elk-worker.min.js').Worker

describe('processar', () => {
  beforeEach(() => void vi.stubGlobal('Worker', WorkerDoElk))
  afterEach(() => void vi.unstubAllGlobals())

  it('lê texto com BOM e CRLF, como o que o Windows grava', async () => {
    const { desenho, erros } = await processar('\uFEFFtitulo T\r\nservico a "A"\r\nservico b\r\na -> b : usa\r\n')
    expect(erros).toEqual([])
    expect(desenho!.diagrama.titulo).toBe('T')
    expect(desenho!.diagrama.ligacoes).toEqual([{ de: 'a', para: 'b', rotulo: 'usa' }])
    expect(desenho!.posicoes.largura).toBeGreaterThan(0)
  })

  it('recusa diagrama grande demais, com o limite na mensagem', async () => {
    const texto = Array.from({ length: LIMITE_DE_CAIXAS + 1 }, (_, i) => `servico n${i}`).join('\n')
    const { desenho, erros } = await processar(texto)
    expect(desenho).toBeNull()
    expect(erros[0].linha).toBe(0)
    expect(dizer(erros[0].mensagem)).toContain(`O limite é ${LIMITE_DE_CAIXAS} caixas`)
  })

  it('não se perde com ids que são nomes internos do JavaScript', async () => {
    const { desenho } = await processar('servico __proto__\nservico constructor\nconstructor -> __proto__')
    const copia = structuredClone(desenho!)
    for (const { id } of copia.diagrama.nos) expect(Object.hasOwn(copia.posicoes.caixas, id), id).toBe(true)
  })
})

describe('desenhar', () => {
  class WorkerFalso {
    static criados: WorkerFalso[] = []
    onmessage?: (evento: { data: unknown }) => void
    onerror?: () => void
    pedidos: unknown[] = []
    encerrado = false
    constructor() {
      WorkerFalso.criados.push(this)
    }
    postMessage(pedido: unknown) {
      this.pedidos.push(pedido)
    }
    terminate() {
      this.encerrado = true
    }
  }
  const livre = () => new AbortController().signal

  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
    WorkerFalso.criados = []
    vi.stubGlobal('Worker', WorkerFalso)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('texto acima do limite nem chega ao worker', async () => {
    const { LIMITE_DE_LETRAS, desenhar } = await import('./desenhar')
    const resposta = await desenhar('x'.repeat(LIMITE_DE_LETRAS + 1), undefined, livre())
    expect(dizer(resposta!.erros[0].mensagem)).toContain('Texto grande demais: 200.001 letras')
    expect(WorkerFalso.criados).toHaveLength(0)
  })

  it('um desenho que trava vira aviso, e o seguinte ganha um worker novo', async () => {
    const { desenhar } = await import('./desenhar')
    const travado = desenhar('a', undefined, livre())
    const seguinte = desenhar('b', undefined, livre())
    await vi.advanceTimersByTimeAsync(20_000)
    expect(dizer((await travado)!.erros[0].mensagem)).toContain('demorou demais')
    const [primeiro, segundo] = WorkerFalso.criados
    expect(primeiro.encerrado).toBe(true)
    expect(segundo.pedidos).toEqual([{ texto: 'b', arquivo: undefined }])
    segundo.onmessage!({ data: { desenho: null, erros: [] } })
    expect(await seguinte).toEqual({ desenho: null, erros: [] })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(segundo.encerrado).toBe(true)
  })

  it('worker que cai vira falha passageira, sem culpar o texto', async () => {
    const { desenhar } = await import('./desenhar')
    const resposta = desenhar('a', undefined, livre())
    await vi.advanceTimersByTimeAsync(0)
    WorkerFalso.criados[0].onerror!()
    expect(await resposta).toMatchObject({ desenho: null, passageira: true })
    expect(WorkerFalso.criados[0].encerrado).toBe(true)
  })

  it('pedido cancelado antes da vez não é calculado', async () => {
    const { desenhar } = await import('./desenhar')
    const cancelar = new AbortController()
    const primeiro = desenhar('a', undefined, livre())
    const velho = desenhar('b', undefined, cancelar.signal)
    cancelar.abort()
    await vi.advanceTimersByTimeAsync(0)
    WorkerFalso.criados[0].onmessage!({ data: { desenho: null, erros: [] } })
    await primeiro
    expect(await velho).toBeNull()
    expect(WorkerFalso.criados[0].pedidos).toHaveLength(1)
  })
})

describe('montarPedido', () => {
  it('leva o caminho, o guia e o formato que a extensão pede', () => {
    const pedido = montarPedido('/projeto/diagramas/app.json')
    expect(pedido).toContain('Grave em: /projeto/diagramas/app.json')
    expect(pedido).toContain('no formato JSON')
    expect(pedido).toContain('# Como escrever um diagrama')
    expect(montarPedido('/x/diagrama-1.md')).not.toContain('no formato')
  })
})

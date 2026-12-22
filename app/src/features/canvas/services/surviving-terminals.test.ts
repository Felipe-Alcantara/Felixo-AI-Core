// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { captureRestoredTerminals } from './surviving-terminals'
import { createTerminalRunRegistry, type RestoredTerminalsCapture } from './terminal-run-registry'

const registry = () => createTerminalRunRegistry(() => null)
const lists = (capture: RestoredTerminalsCapture) => ({ restored: [...capture.restored], holdable: [...capture.holdable] })

afterEach(() => {
  delete window.felixo
})

describe('captura dos terminais restaurados', () => {
  it('sem o serviço de terminais é síncrona, como sempre: todos vêm do disco e podem ser segurados', () => {
    let capture: RestoredTerminalsCapture | undefined
    captureRestoredTerminals(registry(), ['a', 'b'], (result) => (capture = result))
    expect(lists(capture!)).toEqual({ restored: ['a', 'b'], holdable: ['a', 'b'] })
  })

  it('quem continuou vivo segue o plano de retomada no Reiniciar, mas não é segurado', async () => {
    window.felixo = { pty: { survivors: async () => ({ ok: true, sessionIds: ['canvas:a', 'canvas:outro'] }) } } as unknown as Window['felixo']
    const capture = await new Promise<RestoredTerminalsCapture>((resolve) => captureRestoredTerminals(registry(), ['a', 'b'], resolve))
    expect(lists(capture)).toEqual({ restored: ['a', 'b'], holdable: ['b'] })
  })

  it('se a pergunta ao processo principal falha, vale a captura de sempre', async () => {
    window.felixo = { pty: { survivors: async () => Promise.reject(new Error('IPC caído')) } } as unknown as Window['felixo']
    const capture = await new Promise<RestoredTerminalsCapture>((resolve) => captureRestoredTerminals(registry(), ['a'], resolve))
    expect(lists(capture)).toEqual({ restored: ['a'], holdable: ['a'] })
  })
})

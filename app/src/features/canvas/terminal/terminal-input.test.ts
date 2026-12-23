import { describe, expect, it, vi } from 'vitest'
import {
  isSubmittedTerminalText,
  splitTerminalSubmission,
  stripTerminalSubmission,
  toSubmittedTerminalText,
  writeWithSeparateEnter,
} from './terminal-input'

describe('toSubmittedTerminalText', () => {
  it('submits a prompt with CR instead of leaving a trailing LF in the PTY', () => {
    expect(toSubmittedTerminalText('Leia o plano\n')).toBe('Leia o plano\r')
    expect(toSubmittedTerminalText('Leia o plano\r\n')).toBe('Leia o plano\r')
  })

  it('preserves internal line breaks while normalizing the final submission key', () => {
    expect(toSubmittedTerminalText('Primeira linha\nSegunda linha')).toBe(
      'Primeira linha\nSegunda linha\r',
    )
  })

  it('separates prompt text from the Enter key for delayed submission', () => {
    expect(splitTerminalSubmission('/resume\n')).toEqual({
      text: '/resume',
      submit: '\r',
    })
  })

  // Contexto que só prepara o agente chega sem quebra final: é digitado na
  // entrada da CLI e espera o usuário escrever a tarefa. Enviá-lo sozinho
  // fazia o agente subir executando sem pedido nenhum.
  it('não inventa Enter para um prompt que não pede execução', () => {
    expect(splitTerminalSubmission('Contexto do canvas: ...')).toEqual({
      text: 'Contexto do canvas: ...',
      submit: null,
    })
    expect(isSubmittedTerminalText('Contexto do canvas: ...')).toBe(false)
    expect(isSubmittedTerminalText(toSubmittedTerminalText('Contexto do canvas: ...'))).toBe(
      true,
    )
  })

  // Blocos salvos antes desta mudança guardaram o contexto já com o Enter no
  // fim; ao reabrir o canvas eles voltariam a executar sozinhos.
  it('tira o Enter do contexto gravado no formato antigo', () => {
    expect(stripTerminalSubmission('Siga o padrão.\r')).toBe('Siga o padrão.')
    expect(stripTerminalSubmission('Siga o padrão.')).toBe('Siga o padrão.')
    expect(stripTerminalSubmission(undefined)).toBeUndefined()
  })
})

describe('writeWithSeparateEnter', () => {
  const CRU = { delayMs: 0, bracketed: false }
  const accepts = () => vi.fn(async (data: string, last: boolean) => ({ ok: true, delivered: true, data, last }))

  it('manda o texto e, à parte, o Enter; só a última escrita fecha a entrega', async () => {
    const write = accepts()
    await expect(writeWithSeparateEnter('linha 1\nlinha 2\r', CRU, () => false, write)).resolves.toMatchObject({ delivered: true })
    expect(write.mock.calls).toEqual([['linha 1\nlinha 2', false], ['\r', true]])
  })

  it('texto de várias linhas é um envio só, mesmo com quebras do Windows no meio', async () => {
    const write = accepts()
    await writeWithSeparateEnter('linha 1\r\nlinha 2\rlinha 3\r\n', CRU, () => false, write)
    expect(write.mock.calls).toEqual([['linha 1\nlinha 2\nlinha 3', false], ['\r', true]])
  })

  it('texto sem Enter, ou só o Enter, vai numa escrita', async () => {
    const write = accepts()
    await writeWithSeparateEnter('só digitado', CRU, () => false, write)
    await writeWithSeparateEnter('\r', CRU, () => false, write)
    expect(write.mock.calls).toEqual([['só digitado', true], ['\r', true]])
  })

  it('com as marcas de colagem ligadas, o texto vai entre elas e o Enter, fora', async () => {
    const write = accepts()
    await writeWithSeparateEnter('linha 1\r\nlinha 2\r', { delayMs: 0, bracketed: true }, () => false, write)
    expect(write.mock.calls).toEqual([['\u001b[200~linha 1\rlinha 2\u001b[201~', false], ['\r', true]])
  })

  it('não põe entre as marcas um texto com Esc (fecharia a colagem) nem o que é só digitado', async () => {
    const write = accepts()
    const marcado = { delayMs: 0, bracketed: true }
    await writeWithSeparateEnter('a\u001b[201~b\r', marcado, () => false, write)
    await writeWithSeparateEnter('só digitado', marcado, () => false, write)
    expect(write.mock.calls).toEqual([['a\u001b[201~b', false], ['\r', true], ['só digitado', true]])
  })

  it('não aperta Enter quando o texto foi recusado nem quando a sessão acabou na pausa', async () => {
    const refuses = vi.fn(async () => ({ ok: false }))
    await expect(writeWithSeparateEnter('oi\r', CRU, () => false, refuses)).resolves.toEqual({ ok: false })
    expect(refuses).toHaveBeenCalledTimes(1)

    const write = accepts()
    await expect(writeWithSeparateEnter('oi\r', CRU, () => true, write)).resolves.toMatchObject({ ok: true, delivered: false })
    expect(write).toHaveBeenCalledTimes(1)
  })
})

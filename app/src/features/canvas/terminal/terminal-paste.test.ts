import { expect, it, vi } from 'vitest'
import { pasteIntoTerminal, type PasteTarget } from './terminal-paste'

const ESC = String.fromCharCode(27)

function alvo(extra: Partial<PasteTarget> = {}) {
  const write = vi.fn<PasteTarget['write']>(async () => ({ ok: true }))
  const target = { bracketedPaste: () => true, isDisposed: () => false, write, onPasted: vi.fn(), onSubmitted: vi.fn(), ...extra }
  return { target, write: target.write as typeof write }
}
const colar = (texto: string, target: PasteTarget, submit = true) => pasteIntoTerminal(texto, { submit, submitDelayMs: 0 }, target)

it('cola entre as marcas, com a quebra como CR, e aperta um Enter só, à parte', async () => {
  const { target, write } = alvo()
  expect(await colar('um\ndois', target)).toEqual({ delivered: true })
  expect(write.mock.calls).toEqual([[`${ESC}[200~um\rdois${ESC}[201~`, false], ['\r', true]])
  expect(target.onSubmitted).toHaveBeenCalledTimes(1)
})

it('sem Enter pedido, só cola', async () => {
  const { target, write } = alvo()
  await colar('git status', target, false)
  expect(write).toHaveBeenCalledTimes(1)
  expect(target.onSubmitted).not.toHaveBeenCalled()
})

it('recusa Esc no texto e várias linhas num terminal sem colagem, sem escrever nada', async () => {
  const comEsc = alvo()
  expect(await colar(`oi${ESC}[201~\rrm`, comEsc.target)).toMatchObject({ delivered: false, reason: 'rejected' })
  const semColagem = alvo({ bracketedPaste: () => false })
  expect(await colar('um\ndois', semColagem.target)).toMatchObject({ delivered: false, reason: 'rejected' })
  expect(comEsc.write).not.toHaveBeenCalled()
  expect(semColagem.write).not.toHaveBeenCalled()
})

it('colagem recusada pelo PTY não é seguida de Enter', async () => {
  const { target, write } = alvo({ write: vi.fn(async () => ({ ok: false, message: 'cheio' })) })
  expect(await colar('oi', target)).toEqual({ delivered: false, reason: 'rejected', message: 'cheio' })
  expect(write).toHaveBeenCalledTimes(1)
  expect(target.onPasted).not.toHaveBeenCalled()
})

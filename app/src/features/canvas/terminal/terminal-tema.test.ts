// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import type { Terminal } from '@xterm/xterm'
import papel from '../../shared/theme/exemplos/papel.felixo-theme.json'
import type { Tema } from '../../shared/theme/tema-arquivo'
import { aplicarTemaProprio } from '../../shared/theme/temas-importados'
import { TerminalSessionStore } from './terminal-session-store'

afterEach(() => aplicarTemaProprio(null))

const terminalDe = (store: TerminalSessionStore, id: string) =>
  (store as unknown as { sessions: Map<string, { terminal: Terminal }> }).sessions.get(id)!.terminal

it('trocar de tema repinta os terminais já abertos, sem recriar nenhum, e o próximo já nasce com o tema', () => {
  const store = new TerminalSessionStore()
  store.ensure('aberto', { command: 'cmd' })
  const terminal = terminalDe(store, 'aberto')
  expect(terminal.options).toMatchObject({ theme: { background: '#0b0f14' }, minimumContrastRatio: 1 })

  aplicarTemaProprio(papel as Tema)
  expect(terminalDe(store, 'aberto')).toBe(terminal)
  expect(terminal.options).toMatchObject({
    theme: { background: papel.terminal.background, foreground: papel.terminal.text, red: papel.terminal.red },
    minimumContrastRatio: 4.5,
  })
  store.ensure('novo', { command: 'cmd' })
  expect(terminalDe(store, 'novo').options.theme?.background).toBe(papel.terminal.background)

  aplicarTemaProprio(null)
  expect(terminal.options).toMatchObject({ theme: { background: '#0b0f14' }, minimumContrastRatio: 1 })
  expect(terminal.options.theme?.foreground).toBeUndefined()
})

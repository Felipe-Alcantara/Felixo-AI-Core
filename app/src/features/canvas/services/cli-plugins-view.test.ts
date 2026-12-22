import { describe, expect, it } from 'vitest'
import type { CliPluginEntry } from '../../shared/types/cli-plugins'
import { canChangeEntry, describeConfirmation, filterPlugins, marketplaceOrigin } from './cli-plugins-view'

const entry = (over: Partial<CliPluginEntry>): CliPluginEntry => ({
  id: 'a@mk',
  name: 'a',
  description: '',
  version: '',
  marketplace: 'mk',
  origin: '',
  installed: false,
  enabled: null,
  scope: null,
  ...over,
})

describe('plugins das CLIs na tela', () => {
  it('a busca olha nome, descrição e marketplace e limita as linhas, dizendo o total', () => {
    const list = Array.from({ length: 250 }, (_, i) => entry({ id: `p${i}@mk`, name: `p${i}`, description: i % 2 ? 'Stripe' : '' }))
    expect(filterPlugins(list, '')).toMatchObject({ total: 250, rows: expect.any(Array) })
    expect(filterPlugins(list, '').rows).toHaveLength(100)
    expect(filterPlugins(list, 'stripe', 10)).toMatchObject({ total: 125 })
    expect(filterPlugins(list, ' MK ').total).toBe(250)
  })

  it('só altera o que está no escopo user (ou sem escopo)', () => {
    expect(canChangeEntry(entry({ scope: 'user' }))).toBe(true)
    expect(canChangeEntry(entry({ scope: null }))).toBe(true)
    expect(canChangeEntry(entry({ scope: 'project' }))).toBe(false)
  })

  it('marketplace: só dono/repo ou https vira origem, e o caminho local não', () => {
    expect(marketplaceOrigin(' dono/repo ')).toBe('https://github.com/dono/repo')
    expect(marketplaceOrigin('https://git.exemplo.com/mk.git')).toBe('https://git.exemplo.com/mk.git')
    for (const bad of ['', 'repo', './mk', 'C:/mk', '/srv/mk', 'http://x/y', 'https://u:p@x.com/r', 'https://x.com/a b']) {
      expect(marketplaceOrigin(bad), bad).toBeNull()
    }
  })

  it('marketplace: a confirmação mostra origem e conta, e a de remover diz o que acontece com os plugins', () => {
    const base = { accountLabel: 'Pessoal', target: 'mk', origin: 'https://github.com/o/mk' }
    const add = describeConfirmation({ ...base, action: 'add-marketplace', providerId: 'codex' })
    expect(add.body).toContain('https://github.com/o/mk')
    expect(add.body).toContain('Codex, Pessoal')
    expect(add.body).toContain('código de terceiros')
    expect(describeConfirmation({ ...base, action: 'remove-marketplace', providerId: 'claude' }).body).toContain(
      'também desinstala os plugins',
    )
    expect(describeConfirmation({ ...base, action: 'remove-marketplace', providerId: 'codex' }).body).toContain(
      'não os apaga',
    )
  })

  it('a confirmação de instalar mostra origem, conta e o aviso de código de terceiros', () => {
    const text = describeConfirmation({
      action: 'install',
      providerId: 'claude',
      accountLabel: 'Pessoal',
      target: 'demo',
      origin: 'https://github.com/o/r',
    })
    expect(text.body).toContain('https://github.com/o/r')
    expect(text.body).toContain('Claude Code, Pessoal')
    expect(text.body).toContain('código de terceiros')
    expect(describeConfirmation({ action: 'install', providerId: 'codex', accountLabel: 'x', target: 't', origin: '' }).body).toContain(
      'não informou a origem',
    )
  })
})

import { describe, expect, it } from 'vitest'
import { mesmaPasta } from './same-folder'

describe('mesmaPasta', () => {
  it('ignora barra final e, no Windows, maiúsculas; no POSIX não', () => {
    expect(mesmaPasta('C:\\Projetos\\App\\', 'c:/projetos/app')).toBe(true)
    expect(mesmaPasta('/home/eu/App', '/home/eu/app')).toBe(false)
    expect(mesmaPasta('/home/eu/app/', '/home/eu/app')).toBe(true)
  })

  it('vazio ou ausente nunca combina', () => {
    expect(mesmaPasta('', '')).toBe(false)
    expect(mesmaPasta(undefined, '/x')).toBe(false)
  })
})

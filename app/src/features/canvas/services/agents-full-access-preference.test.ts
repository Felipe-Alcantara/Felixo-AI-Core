import { describe, expect, it } from 'vitest'
import { loadAgentsFullAccess, saveAgentsFullAccess } from './agents-full-access-preference'

function createStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}

const KEY = 'felixo:agents-full-access-default'
const LEMBRADA = 'felixo:last-agent-launch-preferences'

describe('Agentes nascem com acesso total (D4)', () => {
  it('migra a última escolha lembrada: yolo ligado vira preferência ligada e fica gravada', () => {
    const storage = createStorage({ [LEMBRADA]: JSON.stringify({ agentValue: 'claude', yolo: true }) })
    expect(loadAgentsFullAccess(storage)).toBe(true)
    expect(storage.getItem(KEY)).toBe('on')
  })

  it('migra a última escolha lembrada: yolo desligado vira preferência desligada', () => {
    const storage = createStorage({ [LEMBRADA]: JSON.stringify({ agentValue: 'claude', yolo: false }) })
    expect(loadAgentsFullAccess(storage)).toBe(false)
    expect(storage.getItem(KEY)).toBe('off')
  })

  it('sem nada lembrado, nasce desligada (acesso total só por escolha)', () => {
    expect(loadAgentsFullAccess(createStorage())).toBe(false)
  })

  it('o valor gravado vence a escolha lembrada e não é migrado de novo', () => {
    const storage = createStorage({ [LEMBRADA]: JSON.stringify({ yolo: true }) })
    saveAgentsFullAccess(false, storage)
    expect(loadAgentsFullAccess(storage)).toBe(false)
    saveAgentsFullAccess(true, storage)
    expect(loadAgentsFullAccess(storage)).toBe(true)
  })
})

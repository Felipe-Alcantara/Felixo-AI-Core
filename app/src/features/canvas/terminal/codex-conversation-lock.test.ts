import { describe, expect, it } from 'vitest'

import { codexLockStep } from './codex-conversation-lock'

const LOCKED = '🔒 This conversation is open in another app\nClose it there and press R to continue here.\nr retry  f fork'

describe('codexLockStep', () => {
  const session = () => ({ command: 'codex', inputTouched: false, spawnedAt: Date.now() })

  it('conversa presa: espera e, com a tela quieta, tenta de novo', () => {
    expect(codexLockStep(session(), LOCKED, 2_000)).toBe('wait')
    expect(codexLockStep(session(), LOCKED, 5_000)).toBe('retry')
  })

  it('não mexe depois de a pessoa digitar, depois do prazo, em outra tela nem em outro agente', () => {
    expect(codexLockStep({ ...session(), inputTouched: true }, LOCKED, 5_000)).toBe('open')
    expect(codexLockStep({ ...session(), spawnedAt: Date.now() - 90_000 }, LOCKED, 5_000)).toBe('open')
    expect(codexLockStep(session(), '› Ask Codex to do anything', 5_000)).toBe('open')
    expect(codexLockStep({ ...session(), command: 'claude' }, LOCKED, 5_000)).toBe('open')
  })
})

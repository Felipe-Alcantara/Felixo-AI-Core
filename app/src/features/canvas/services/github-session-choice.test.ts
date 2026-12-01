import { describe, expect, it } from 'vitest'
import type { GithubSession } from '../../shared/types/github-sessions'
import { describeGithubChoice, normalizeGithubChoice } from './github-session-choice'

const sessao = (id: string, login: string, loggedIn = true): GithubSession => ({
  id,
  login,
  name: null,
  avatarUrl: null,
  commitName: null,
  commitEmail: null,
  loggedIn,
  isGlobal: false,
})
const snapshot = { sessions: [sessao('a', 'ana'), sessao('b', 'beto', false)], globalSessionId: 'a' }

describe('describeGithubChoice', () => {
  it('ausente e "default" seguem a global', () => {
    expect(normalizeGithubChoice(undefined)).toBe('default')
    expect(describeGithubChoice(undefined, snapshot)).toEqual({ label: 'ana', login: 'ana', issue: null })
  })

  it('sem global, o padrão é o Login do sistema', () => {
    expect(describeGithubChoice('default', { sessions: [], globalSessionId: null })).toEqual({ label: 'Login do sistema', issue: null })
    expect(describeGithubChoice('system', snapshot).issue).toBeNull()
  })

  it('sessão deslogada ou removida bloqueia com motivo, sem cair na global', () => {
    expect(describeGithubChoice('b', snapshot).issue).toContain('saiu')
    expect(describeGithubChoice('zzz', snapshot).issue).toContain('não existe mais')
    expect(describeGithubChoice('default', { sessions: [sessao('a', 'ana', false)], globalSessionId: 'a' }).issue).toContain('padrão')
  })
})

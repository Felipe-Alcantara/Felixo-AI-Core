import { useCallback, useEffect, useState } from 'react'
import type { GithubSessionsSnapshot } from '../services/github-session-choice'

export type GithubSessionsState = {
  /** `null` até a lista chegar (ou se não deu para lê-la): nesse caso nada bloqueia a abertura. */
  snapshot: GithubSessionsSnapshot | null
  reload: () => Promise<void>
}

/** Sessões do GitHub do app, lidas ao montar e relidas quando o main avisa que as contas mudaram. */
export function useGithubSessions(): GithubSessionsState {
  const [snapshot, setSnapshot] = useState<GithubSessionsSnapshot | null>(null)

  const readBridge = () => window.felixo?.githubSessions

  const reload = useCallback(async () => {
    try {
      const result = await readBridge()?.list()
      if (result?.ok) setSnapshot({ sessions: result.sessions, globalSessionId: result.globalSessionId })
    } catch {
      // Sem a lista a abertura segue: o main recusa com motivo se a escolha não valer.
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    // Sem a ponte (ou com ela falhando) o snapshot fica nulo e nada bloqueia.
    void Promise.resolve(readBridge()?.list())
      .then((result) => {
        if (!cancelled && result?.ok) setSnapshot({ sessions: result.sessions, globalSessionId: result.globalSessionId })
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  // Quem fica montado (o formulário da barra lateral) acompanha as Configurações.
  useEffect(() => readBridge()?.onChanged?.(() => void reload()), [reload])

  return { snapshot, reload }
}

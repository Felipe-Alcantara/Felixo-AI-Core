import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CHAT_ACCOUNT_STORAGE_KEY,
  chatProviderForCliType,
  effectiveChatAccount,
  readChatAccountSelection,
  type ChatAccountOption,
  type ChatAccountSelection,
} from '../services/chat-account'

/** Avisa as outras telas que mostram a mesma escolha (o Perguntar do canvas e as Configurações) para não ficarem defasadas. */
const CHANGED_EVENT = 'felixo:chat-account-changed'

function readStored(storageKey: string): ChatAccountSelection {
  try {
    return readChatAccountSelection(window.localStorage.getItem(storageKey))
  } catch {
    return { mode: 'system' }
  }
}

/**
 * Escolha de conta do chat, lembrada entre sessões, e as contas do provedor da
 * CLI selecionada. `notice` é o aviso do último envio (ex.: nenhuma conta da
 * cadeia apta, foi pelo Login do sistema).
 *
 * `reloadKey`: mudar relê as contas, para quem fica montado enquanto a pessoa cria contas em outra tela.
 */
export function useChatAccount(cliType: string | null | undefined, storageKey = CHAT_ACCOUNT_STORAGE_KEY, reloadKey?: unknown) {
  const providerId = chatProviderForCliType(cliType)
  const [selection, setSelectionState] = useState<ChatAccountSelection>(() => readStored(storageKey))
  // As contas valem só para o provedor que as carregou: trocar de CLI não mostra as da anterior.
  const [loaded, setLoaded] = useState<{ providerId: string | null; accounts: ChatAccountOption[] }>({
    providerId: null,
    accounts: [],
  })
  const [chainEnabled, setChainEnabled] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const chainAvailable = Boolean(window.felixo?.accountChain)
  const [accountsVersion, setAccountsVersion] = useState(0)

  useEffect(() => window.felixo?.cliAccounts?.onChanged?.(() => setAccountsVersion((version) => version + 1)), [])

  useEffect(() => {
    let alive = true
    const list = window.felixo?.cliAccounts?.list
    if (!providerId || !list) return undefined
    void list(providerId)
      .then((result) => {
        const accounts = result?.ok ? (result.accounts ?? []).map(({ id, label }) => ({ id, label })) : []
        if (alive) setLoaded({ providerId, accounts })
      })
      .catch(() => {
        if (alive) setLoaded({ providerId, accounts: [] })
      })
    return () => {
      alive = false
    }
  }, [providerId, reloadKey, accountsVersion])
  const accounts = useMemo(
    () => (providerId && loaded.providerId === providerId ? loaded.accounts : []),
    [loaded, providerId],
  )

  useEffect(() => {
    const chain = window.felixo?.accountChain
    if (!chain) return undefined
    let alive = true
    void chain
      .getState()
      .then((state) => {
        if (alive) setChainEnabled(state.ok && state.settings.enabled === true)
      })
      .catch(() => {})
    const unsubscribe = chain.onChanged((state) => setChainEnabled(state.settings.enabled === true))
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    const onChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ storageKey: string; selection: ChatAccountSelection }>).detail
      if (detail?.storageKey === storageKey) setSelectionState(detail.selection)
    }
    window.addEventListener(CHANGED_EVENT, onChanged)
    return () => window.removeEventListener(CHANGED_EVENT, onChanged)
  }, [storageKey])

  const setSelection = useCallback((next: ChatAccountSelection) => {
    setSelectionState(next)
    setNotice(null)
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      // Sem armazenamento, a escolha vale até fechar o app.
    }
    window.dispatchEvent(new CustomEvent(CHANGED_EVENT, { detail: { storageKey, selection: next } }))
  }, [storageKey])

  const effective = useMemo(() => effectiveChatAccount(selection, accounts), [selection, accounts])

  return { providerId, selection: effective, accounts, chainAvailable, chainEnabled, notice, setNotice, setSelection }
}

export type ChatAccount = ReturnType<typeof useChatAccount>

import { useCallback, useEffect, useState } from 'react'
import type { CliAccount } from '../shared/types/cli-accounts'

/** Contas de todas as CLIs. `null` enquanto carrega; `falhou` = não deu para ler (não é "sem contas"). */
export function useContas() {
  const [contas, setContas] = useState<CliAccount[] | null>(null)
  const [falhou, setFalhou] = useState(false)
  const carregar = useCallback(async () => {
    const resultado = await window.felixo?.cliAccounts?.list().catch(() => undefined)
    setFalhou(resultado?.ok !== true)
    setContas((atuais) => (resultado?.ok ? (resultado.accounts ?? []) : (atuais ?? [])))
  }, [])
  useEffect(() => {
    const timer = window.setTimeout(() => void carregar(), 0)
    const parar = window.felixo?.cliAccounts?.onChanged?.(() => void carregar())
    return () => {
      window.clearTimeout(timer)
      parar?.()
    }
  }, [carregar])
  return { contas, falhou, carregar }
}

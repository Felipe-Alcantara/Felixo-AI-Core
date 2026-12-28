import { useEffect, useSyncExternalStore } from 'react'
import { useI18n } from '../i18n/useI18n'
import { agentUsageLiveStore as store } from '../shared/agent-usage/agent-usage-live-store'
import { Linhas } from './LinhasDeTexto'
import { telaDeUso } from './telas'

/** Limites das contas, da mesma leitura do painel "Limites e uso". Só consulta com esta tela aberta. */
export function TelaDeUso() {
  useI18n()
  const quadro = useSyncExternalStore(store.subscribe, store.board)
  useEffect(() => {
    void store.open()
  }, [])
  return <Linhas linhas={telaDeUso(quadro)} />
}

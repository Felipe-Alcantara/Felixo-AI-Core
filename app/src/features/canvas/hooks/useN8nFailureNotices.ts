import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { N8nFailure } from '../../settings/topicos/n8n-types'
import { planDesktopAttention } from '../services/desktop-attention'
import { dataDaFalha, falhasNovas } from '../services/n8n-executions'
import type { SystemNotificationPreferences } from '../services/notification-preferences'
import type { N8nExecutionsNodeData } from '../types'

/**
 * Avisa as falhas do n8n com o bloco fora da tela. Quem consulta é o main; aqui vale a mesma regra
 * do bloco (marca `falhasVistasAte` e filtro de workflow), então marcar num lugar apaga nos dois.
 * Sem bloco "Execuções do n8n" no canvas, nada é consultado.
 */
export function useN8nFailureNotices(
  bloco: { id: string; data: unknown } | undefined,
  salvar: (nodeId: string, patch: Partial<N8nExecutionsNodeData>) => void,
  preferencias: SystemNotificationPreferences,
) {
  const [lidas, setLidas] = useState<N8nFailure[] | null>(null)
  const blocoId = bloco?.id
  const { falhasVistasAte, workflowId } = (bloco?.data ?? {}) as N8nExecutionsNodeData

  useEffect(() => {
    const n8n = window.felixo?.n8n
    if (!n8n?.watchFailures || !blocoId) return undefined
    const parar = n8n.onFailures(setLidas)
    const consultar = () => void n8n.watchFailures(true).catch(() => {})
    // Configurações do n8n mudaram (chave, endereço, ligar): o que estava na tela pode não valer mais.
    const reconsultar = () => {
      setLidas(null)
      consultar()
    }
    consultar()
    window.addEventListener('felixo:n8n-mudou', reconsultar)
    return () => {
      window.removeEventListener('felixo:n8n-mudou', reconsultar)
      parar()
      void n8n.watchFailures(false).catch(() => {})
    }
  }, [blocoId])

  const novas = useMemo(
    () =>
      blocoId
        ? falhasNovas((lidas ?? []).filter((f) => !workflowId || f.workflowId === workflowId), falhasVistasAte)
        : [],
    [blocoId, lidas, workflowId, falhasVistasAte],
  )

  // Como no bloco: na primeira leitura, o que já tinha falhado antes não conta como novidade.
  const semMarca = Boolean(blocoId && lidas) && !falhasVistasAte
  useEffect(() => {
    if (semMarca && blocoId) salvar(blocoId, { falhasVistasAte: new Date().toISOString() })
  }, [semMarca, blocoId, salvar])

  // Aviso do sistema: uma vez por falha, pelas mesmas preferências dos agentes ("Falhou").
  const avisadas = useRef(new Set<string>())
  useEffect(() => {
    const ineditas = novas.filter((f) => !avisadas.current.has(f.id))
    if (!blocoId || ineditas.length === 0) return
    for (const f of ineditas) avisadas.current.add(f.id)
    const nomes = [...new Set(ineditas.map((f) => f.workflowName))].join(', ')
    const plano = planDesktopAttention(
      [{ nodeId: blocoId, label: `n8n: ${nomes}`, category: 'failed' }],
      preferencias,
      document.hasFocus(),
    )
    if (plano) void window.felixo?.desktopAttention?.notify(plano).catch(() => {})
  }, [novas, blocoId, preferencias])

  const marcarVistas = useCallback(() => {
    if (blocoId && novas.length) salvar(blocoId, { falhasVistasAte: dataDaFalha(novas) })
  }, [blocoId, novas, salvar])

  return { blocoId, novas, marcarVistas }
}

// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { useCallback, useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { N8nFailure } from '../../settings/topicos/n8n-types'
import type { SystemNotificationPreferences } from '../services/notification-preferences'
import { useN8nFailureNotices } from './useN8nFailureNotices'

const PREFERENCIAS: SystemNotificationPreferences = {
  enabled: true,
  categories: { 'needs-response': true, failed: true, finished: false },
  finishedMinSeconds: 60,
}

const falha = (id: string, startedAt: string, workflowId = 'w1'): N8nFailure => ({
  id, workflowId, workflowName: `Workflow ${workflowId}`, status: 'error', startedAt,
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (window as unknown as { felixo?: unknown }).felixo
})

function montar(dataInicial: { falhasVistasAte?: string; workflowId?: string } | null) {
  let receber: (falhas: N8nFailure[]) => void = () => {}
  const watchFailures = vi.fn(async () => ({ ok: true }))
  const notify = vi.fn(async () => ({ shown: true }))
  vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  ;(window as unknown as { felixo: unknown }).felixo = {
    desktopAttention: { notify },
    n8n: { watchFailures, onFailures: (callback: typeof receber) => ((receber = callback), () => {}) },
  }
  const { result } = renderHook(() => {
    const [data, setData] = useState(dataInicial)
    const salvar = useCallback((_id: string, patch: object) => setData((atual) => ({ ...atual, ...patch })), [])
    return { data, ...useN8nFailureNotices(data ? { id: 'n8n-1', data } : undefined, salvar, PREFERENCIAS) }
  })
  return { result, watchFailures, notify, chegar: (falhas: N8nFailure[]) => act(() => receber(falhas)) }
}

it('sem bloco no canvas não liga a checagem', () => {
  const { watchFailures } = montar(null)
  expect(watchFailures).not.toHaveBeenCalled()
})

it('avisa uma vez a falha nova, e marcar como vista apaga o aviso e grava a marca do bloco', () => {
  const { result, watchFailures, notify, chegar } = montar({ falhasVistasAte: '2026-12-12T10:00:00.000Z' })
  expect(watchFailures).toHaveBeenCalledWith(true)

  const lista = [falha('2', '2026-12-12T11:00:00.000Z'), falha('1', '2026-12-12T09:00:00.000Z')]
  chegar(lista)
  chegar([...lista]) // a consulta seguinte traz a mesma falha
  expect(result.current.novas.map((f) => f.id)).toEqual(['2'])
  expect(notify).toHaveBeenCalledTimes(1)
  expect(notify).toHaveBeenCalledWith({ title: 'Falhou', body: 'n8n: Workflow w1', nodeId: 'n8n-1' })

  act(() => result.current.marcarVistas())
  expect(result.current.data?.falhasVistasAte).toBe('2026-12-12T11:00:00.000Z')
  expect(result.current.novas).toEqual([])
})

it('segue o filtro do bloco; na primeira leitura sem marca, o que já falhou não é novidade', () => {
  const filtrado = montar({ falhasVistasAte: '2026-12-12T10:00:00.000Z', workflowId: 'w2' })
  filtrado.chegar([falha('2', '2026-12-12T11:00:00.000Z', 'w1'), falha('3', '2026-12-12T11:00:00.000Z', 'w2')])
  expect(filtrado.result.current.novas.map((f) => f.id)).toEqual(['3'])
  cleanup()

  const semMarca = montar({})
  semMarca.chegar([falha('1', '2026-12-12T09:00:00.000Z')])
  expect(semMarca.result.current.data?.falhasVistasAte).toBeDefined()
  expect(semMarca.result.current.novas).toEqual([])
  expect(semMarca.notify).not.toHaveBeenCalled()
})

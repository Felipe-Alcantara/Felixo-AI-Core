// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  readNotificationPreferences,
  saveNotificationPreferences,
} from '../services/notification-preferences'
import type { SessionSnapshot, TerminalSessionStoreApi } from '../terminal/terminal-session-api'
import { TerminalSessionContext } from '../terminal/terminal-session-context'
import { useCanvasNotifications } from './useCanvasNotifications'

const notify = vi.fn(() => Promise.resolve())

beforeEach(() => {
  vi.useFakeTimers()
  notify.mockClear()
  instalarLocalStorageEmMemoria()
  saveNotificationPreferences({
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    volume: 0,
    system: { enabled: true, categories: { 'needs-response': true, failed: true, finished: true }, finishedMinSeconds: 30 },
  })
  vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  vi.spyOn(window.HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  ;(window as unknown as { felixo: unknown }).felixo = { desktopAttention: { notify } }
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  delete (window as unknown as { felixo?: unknown }).felixo
})

function setup(ids: string[]) {
  const working: SessionSnapshot = { activity: 'working', previewLines: [] }
  let snapshots: Record<string, SessionSnapshot> = Object.fromEntries(ids.map((id) => [id, working]))
  const listeners = new Set<() => void>()
  const store = {
    getSnapshots: () => snapshots,
    getSnapshot: (id: string) => snapshots[id],
    subscribeAll: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  } as unknown as TerminalSessionStoreApi
  const nodes = ids.map((id) => ({ id, type: 'terminal', position: { x: 0, y: 0 }, data: { label: id } }))
  const { result } = renderHook(() => useCanvasNotifications({ hydrated: true, nodes: nodes as never, store }), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(TerminalSessionContext.Provider, { value: store }, children),
  })
  const report = (id: string, snapshot: Partial<SessionSnapshot>) =>
    act(() => {
      snapshots = { ...snapshots, [id]: { previewLines: [], activity: 'working', ...snapshot } }
      listeners.forEach((listener) => listener())
    })
  return { result, report }
}

it('50 relatos em 1 s geram um aviso só: um no painel, um som e um no sistema', () => {
  saveNotificationPreferences({ ...readNotificationPreferences(), volume: 1 })
  const play = vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue()
  const { result, report } = setup(['agente'])
  const states = ['waiting_approval', 'working', 'idle', 'working'] as const

  for (let index = 0; index < 50; index += 1) {
    report('agente', { activity: states[index % states.length], statusSource: 'osc7501' })
    act(() => void vi.advanceTimersByTime(20))
  }
  act(() => void vi.advanceTimersByTime(1000))

  expect(result.current.notificationHistory).toHaveLength(1)
  expect(play).toHaveBeenCalledTimes(1)
  expect(notify).toHaveBeenCalledExactlyOnceWith({ title: 'Precisa de resposta', body: 'agente', nodeId: 'agente' })
})

it('abrir o agente ainda trabalhando não engole o pedido de permissão que vem depois', () => {
  const { result, report } = setup(['agente'])

  act(() => result.current.acknowledgeNodeNotifications('agente'))
  report('agente', { activity: 'waiting_approval' })
  act(() => void vi.advanceTimersByTime(1000))

  expect(notify).toHaveBeenCalledExactlyOnceWith({ title: 'Precisa de resposta', body: 'agente', nodeId: 'agente' })
})

it('abrir o agente que já avisou consome o aviso: o redesenho da tela não avisa de novo', () => {
  const { result, report } = setup(['agente'])

  report('agente', { activity: 'waiting_approval' })
  act(() => void vi.advanceTimersByTime(1000))
  act(() => result.current.acknowledgeNodeNotifications('agente'))
  report('agente', { activity: 'working' })
  report('agente', { activity: 'waiting_approval' })
  act(() => void vi.advanceTimersByTime(1000))

  expect(notify).toHaveBeenCalledTimes(1)
})

it('o fim do turno ainda avisa depois de a pessoa ver o pedido de permissão (estado anunciado)', () => {
  const { result, report } = setup(['agente'])
  const announced = (activity: SessionSnapshot['activity']) => report('agente', { activity, statusSource: 'osc7501' })

  announced('waiting_approval')
  act(() => void vi.advanceTimersByTime(1000))
  act(() => result.current.acknowledgeNodeNotifications('agente'))
  announced('working')
  announced('idle')
  act(() => void vi.advanceTimersByTime(1000))

  expect(notify).toHaveBeenLastCalledWith({ title: 'Terminou', body: 'agente', nodeId: 'agente' })
})

it('um aviso não lido não engole a permissão do turno seguinte', () => {
  const { result, report } = setup(['agente'])

  report('agente', { activity: 'idle' })
  act(() => void vi.advanceTimersByTime(1000))
  report('agente', { activity: 'working', lastPrompt: 'outra tarefa' })
  report('agente', { activity: 'waiting_approval', lastPrompt: 'outra tarefa' })
  act(() => void vi.advanceTimersByTime(1000))

  expect(notify).toHaveBeenLastCalledWith({ title: 'Precisa de resposta', body: 'agente', nodeId: 'agente' })
  expect(result.current.notificationHistory.map((item) => item.snapshot.activity)).toEqual(['waiting_approval'])
})

it('"Terminou" só chega ao sistema depois do tempo mínimo de trabalho', () => {
  const { report } = setup(['rapido', 'longo'])
  const finish = (id: string, workedSeconds: number) =>
    report(id, { activity: 'idle', workingSince: Date.now() - workedSeconds * 1000 })

  finish('rapido', 5)
  act(() => void vi.advanceTimersByTime(1000))
  expect(notify).not.toHaveBeenCalled()

  finish('longo', 45)
  act(() => void vi.advanceTimersByTime(1000))
  expect(notify).toHaveBeenCalledExactlyOnceWith({ title: 'Terminou', body: 'longo', nodeId: 'longo' })
})

it('permissão respondida no terminal sai dos não lidos sozinha, e a próxima do mesmo turno avisa de novo', () => {
  const { result, report } = setup(['agente'])
  const announced = (activity: SessionSnapshot['activity']) => report('agente', { activity, statusSource: 'osc7501' })

  announced('waiting_approval')
  expect(result.current.notificationHistory.filter((item) => item.readAt === null)).toHaveLength(1)
  announced('working')
  act(() => void vi.advanceTimersByTime(2000))
  expect(result.current.notificationHistory.filter((item) => item.readAt === null)).toHaveLength(1)
  act(() => void vi.advanceTimersByTime(1500))
  expect(result.current.notificationHistory.filter((item) => item.readAt === null)).toHaveLength(0)

  announced('waiting_approval')
  expect(result.current.notificationHistory.filter((item) => item.readAt === null)).toHaveLength(1)
})

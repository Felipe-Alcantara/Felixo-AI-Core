// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react'
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  saveNotificationPreferences,
} from '../services/notification-preferences'
import type { SessionSnapshot, TerminalSessionStoreApi } from '../terminal/terminal-session-api'
import { TerminalSessionContext } from '../terminal/terminal-session-context'
import { useCanvasNotifications } from './useCanvasNotifications'

const notify = vi.fn(() => Promise.resolve())

beforeEach(() => {
  vi.useFakeTimers()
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

it('"Terminou" só chega ao sistema depois do tempo mínimo de trabalho', () => {
  const working: SessionSnapshot = { activity: 'working', previewLines: [] }
  let snapshots: Record<string, SessionSnapshot> = { rapido: working, longo: working }
  const listeners = new Set<() => void>()
  const store = {
    getSnapshots: () => snapshots,
    getSnapshot: (id: string) => snapshots[id],
    subscribeAll: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  } as unknown as TerminalSessionStoreApi
  const nodes = ['rapido', 'longo'].map((id) => ({ id, type: 'terminal', position: { x: 0, y: 0 }, data: { label: id } }))
  renderHook(() => useCanvasNotifications({ hydrated: true, nodes: nodes as never, store }), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(TerminalSessionContext.Provider, { value: store }, children),
  })
  const finish = (id: string, workedSeconds: number) =>
    act(() => {
      snapshots = {
        ...snapshots,
        [id]: { activity: 'idle', previewLines: [], workingSince: Date.now() - workedSeconds * 1000 },
      }
      listeners.forEach((listener) => listener())
    })

  finish('rapido', 5)
  act(() => void vi.advanceTimersByTime(1000))
  expect(notify).not.toHaveBeenCalled()

  finish('longo', 45)
  act(() => void vi.advanceTimersByTime(1000))
  expect(notify).toHaveBeenCalledExactlyOnceWith({ title: 'Terminou', body: 'longo', nodeId: 'longo' })
})

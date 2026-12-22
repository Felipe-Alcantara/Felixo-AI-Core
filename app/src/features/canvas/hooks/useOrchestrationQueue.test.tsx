// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { useCallback, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { countOccupiedSlots, createOrchestration, patchOrchestrationTask, startQueuedTasks } from '../services/orchestration-batch'
import { TerminalSessionContext } from '../terminal/terminal-session-context'
import type { SessionSnapshot, TerminalSessionStoreApi } from '../terminal/terminal-session-api'
import type { GroupOrchestration } from '../types'
import { QUEUE_SETTLE_MS, useOrchestrationQueue } from './useOrchestrationQueue'

/** Só o que o hook lê do store. */
function fakeStore() {
  let snapshots: Record<string, SessionSnapshot> = {}
  const listeners = new Set<() => void>()
  return {
    api: {
      getSnapshots: () => snapshots,
      subscribeAll: (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    } as unknown as TerminalSessionStoreApi,
    emit(id: string, patch: Partial<SessionSnapshot>) {
      snapshots = { ...snapshots, [id]: { ...(snapshots[id] ?? { activity: 'starting', previewLines: [] }), ...patch } }
      listeners.forEach((listener) => listener())
    },
  }
}

const CAP = 3

function mount(autoOpen: boolean) {
  const store = fakeStore()
  let ids = 0
  const initial: GroupOrchestration = {
    ...createOrchestration({
      tasks: ['a', 'b', 'c', 'd', 'e'].map((titulo) => ({ titulo })),
      terminalIds: ['t-a', 't-b', 't-c'],
      now: new Date('2026-12-22T00:00:00Z'),
      newId: () => `task-${++ids}`,
    }),
    autoOpen,
  }
  let opened = 0
  const calls = vi.fn()
  const view = renderHook(
    () => {
      const [orchestration, setOrchestration] = useState(initial)
      useOrchestrationQueue({
        nodes: [{ id: 'g', type: 'group', data: { orchestration } }],
        onPatchTask: useCallback((_group, taskId, patch) => {
          setOrchestration((current) => patchOrchestrationTask(current, taskId, patch) ?? current)
        }, []),
        // O que o canvas e o main fazem: abre o que couber no teto.
        onOpenWaiting: async (groupId) => {
          calls(groupId)
          setOrchestration((current) => {
            const free = CAP - countOccupiedSlots(current.tasks)
            const next = current.tasks.filter((task) => task.state === 'waiting').slice(0, Math.max(0, free))
            return startQueuedTasks(current, new Map(next.map((task) => [task.id, `t-novo-${++opened}`])))
          })
        },
      })
      return orchestration
    },
    { wrapper: ({ children }: { children: ReactNode }) => <TerminalSessionContext.Provider value={store.api}>{children}</TerminalSessionContext.Provider> },
  )
  const emit = (id: string, patch: Partial<SessionSnapshot>) => act(() => store.emit(id, patch))
  const wait = (ms = QUEUE_SETTLE_MS) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  const states = () => view.result.current.tasks.map((task) => task.state)
  return { emit, wait, states, calls }
}

/** A CLI sobe, a task é enviada, o agente trabalha e volta a esperar. */
function conclude(emit: (id: string, patch: Partial<SessionSnapshot>) => void, id: string) {
  emit(id, { activity: 'working', submitted: true })
  emit(id, { activity: 'idle' })
}

describe('useOrchestrationQueue', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('lote de 5 com teto 3: as outras 2 abrem sozinhas conforme as primeiras concluem', async () => {
    const { emit, wait, states } = mount(true)
    for (const id of ['t-a', 't-b', 't-c']) {
      emit(id, { activity: 'working' })
      emit(id, { activity: 'idle' })
    }
    // A CLI só iniciando não conclui nada.
    await wait()
    expect(states()).toEqual(['running', 'running', 'running', 'waiting', 'waiting'])

    conclude(emit, 't-a')
    await wait(QUEUE_SETTLE_MS - 1)
    expect(states()).toEqual(['done', 'running', 'running', 'waiting', 'waiting'])
    await wait(1)
    expect(states()).toEqual(['done', 'running', 'running', 'running', 'waiting'])

    conclude(emit, 't-b')
    await wait()
    expect(states()).toEqual(['done', 'done', 'running', 'running', 'running'])
  })

  it('o agente que volta a trabalhar antes do prazo não libera a vaga', async () => {
    const { emit, wait, states } = mount(true)
    conclude(emit, 't-a')
    await wait(QUEUE_SETTLE_MS / 2)
    emit('t-a', { activity: 'working' })
    await wait(QUEUE_SETTLE_MS * 2)

    expect(states()).toEqual(['running', 'running', 'running', 'waiting', 'waiting'])
  })

  it('sem a autorização da pessoa o estado é gravado, mas nada abre', async () => {
    const { emit, wait, states, calls } = mount(false)
    conclude(emit, 't-a')
    await wait(QUEUE_SETTLE_MS * 2)

    expect(states()).toEqual(['done', 'running', 'running', 'waiting', 'waiting'])
    expect(calls).not.toHaveBeenCalled()
  })
})

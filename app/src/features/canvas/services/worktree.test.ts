import type { Node } from '@xyflow/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CanvasNodeData, TerminalWorktree } from '../types'
import { getPersistenceFailures, resetPersistenceFailuresForTests } from './canvas-persistence-status'
import type { NewTerminalOptions } from './new-terminal-options'
import { groupByRepository } from './repository-grouping'
import { buildTerminalNodeData } from './terminal-node-data'
import { resolveTerminalRelaunch, terminalResumeActionPatch } from './terminal-resume-banner'
import { resolveTerminalSpawnPlan, terminalSpawnData, type TerminalSpawnContext } from './terminal-spawn-plan'
import { activeWorktree, describeWorktreeStatus, guidesFolder, inheritWorktree, isolateLaunch } from './worktree'

const worktree: TerminalWorktree = {
  repoRoot: '/r/app',
  path: '/r/app.wt/claude',
  branch: 'felixo/claude',
  baseBranch: 'main',
}
const reference = { version: 1 as const, provider: 'claude' as const, sessionId: 'sessao-0001', cwd: worktree.path, capturedAt: 1 }

const context = (holdable: string[]): TerminalSpawnContext => ({
  nodeId: 'n1',
  qualityStandard: { prompt: 'LEMBRETE', enabled: false },
  qualityInputs: { stored: null, source: null },
  projectGuides: { projects: {}, settled: {} },
  connectedFileNames: [],
  canvasFilePaths: [],
  restoredAgentTerminals: { captured: true, ids: new Set(holdable), holdable: new Set(holdable) },
  edgesHydrated: true,
  agentCliVersions: {},
})

const restored = (patch: Partial<CanvasNodeData> = {}) => {
  const data = { label: 'A', command: 'claude', cwd: worktree.path, worktree, agentSession: reference, ...patch } as CanvasNodeData
  return terminalSpawnData(data, resolveTerminalSpawnPlan(data, context(['n1'])))
}

afterEach(() => {
  vi.unstubAllGlobals()
  resetPersistenceFailuresForTests()
})

describe('agente isolado numa worktree', () => {
  it('só está isolado enquanto a pasta do bloco é a da worktree', () => {
    expect(activeWorktree({ cwd: worktree.path, worktree })).toBe(worktree)
    expect(activeWorktree({ cwd: '/outra', worktree })).toBeUndefined()
    expect(activeWorktree(undefined)).toBeUndefined()
    // Os guias do projeto vêm do repositório: a escolha feita no app vale para ele.
    expect(guidesFolder({ cwd: worktree.path, worktree })).toBe('/r/app')
    expect(guidesFolder({ cwd: '/outra' })).toBe('/outra')
  })

  it('agrupa no repositório de onde saiu, junto com quem está nele', () => {
    const node = (id: string, data: Record<string, unknown>): Node => ({ id, position: { x: 0, y: 0 }, data })
    const bands = groupByRepository([node('1', { cwd: '/r/app' }), node('2', { cwd: worktree.path, worktree })])
    expect(bands.map((band) => [band.label, band.nodes.map((item) => item.id)])).toEqual([['app', ['1', '2']]])
  })

  it('grava a worktree no bloco e diz ao agente onde ele está', () => {
    const data = buildTerminalNodeData(
      { label: 'A', command: 'claude', cwd: worktree.path, worktree },
      { quality: { prompt: 'LEMBRETE', enabled: true }, qualityPrompt: 'LEMBRETE', availableSkills: [] },
    )
    expect(data.worktree).toBe(worktree)
    expect(data.initialText).toContain('isolado numa worktree do git, na branch `felixo/claude`, criada a partir de `main`')
    expect(data.initialText).not.toContain('possivelmente no mesmo repositório')
  })

  it('quem continua o trabalho fica na worktree, a não ser que escolha outra pasta', () => {
    const source = { cwd: worktree.path, worktree }
    expect(inheritWorktree({ label: 'B' }, source)).toMatchObject({ cwd: worktree.path, worktree })
    expect(inheritWorktree({ label: 'B', cwd: worktree.repoRoot }, source)).toMatchObject({ cwd: worktree.path, worktree })
    const outra = inheritWorktree<NewTerminalOptions>({ label: 'B', cwd: '/outro' }, source)
    expect(outra).toMatchObject({ cwd: '/outro' })
    expect(outra.worktree).toBeUndefined()
    expect(inheritWorktree({ label: 'B' }, { cwd: '/r/app' })).toEqual({ label: 'B', cwd: '/r/app' })
  })

  it('cria a worktree antes do bloco; se não der, o bloco não nasce no checkout principal', async () => {
    const worktreeCreate = vi.fn(async () => ({ ok: true, ...worktree, warnings: [] }))
    vi.stubGlobal('window', { felixo: { git: { worktreeCreate } } })
    const pedido = { label: 'A', cwd: '/r/app', isolate: { name: 'claude', base: 'head' as const } }

    await expect(isolateLaunch(pedido)).resolves.toEqual({ label: 'A', cwd: worktree.path, worktree })
    expect(worktreeCreate).toHaveBeenCalledWith({ projectPath: '/r/app', name: 'claude', base: 'head' })
    await expect(isolateLaunch({ label: 'sem pedido' })).resolves.toEqual({ label: 'sem pedido' })

    vi.stubGlobal('window', { felixo: { git: { worktreeCreate: async () => ({ ok: false, message: 'branch em uso' }) } } })
    await expect(isolateLaunch(pedido)).resolves.toBeNull()
    expect(getPersistenceFailures()).toEqual(['branch em uso'])
  })

  it('bloco restaurado espera saber se a pasta existe, e retoma nela', () => {
    expect(restored().initialTextReady).toBe(false)
    expect(restored({ worktreeRemoved: false })).toMatchObject({ initialTextReady: true, resumeAgentSession: true })
  })

  it('worktree removida segura o bloco com o motivo próprio, até sem conversa gravada', () => {
    for (const patch of [{}, { agentSession: undefined }]) {
      const data = restored({ worktreeRemoved: true, ...patch })
      expect(data.initialTextReady).toBe(false)
      expect(data.resumeBanner?.title).toBe('A worktree deste agente foi removida')
      expect(data.resumeBanner?.actions.map((action) => action.id)).toEqual(['repository'])
    }
  })

  it('"Abrir no repositório principal" tira o isolamento e sobe conversa nova lá', () => {
    const patch = terminalResumeActionPatch('repository', { worktree })
    expect(patch).toMatchObject({ cwd: '/r/app', worktree: undefined, resumeChoice: 'new' })
    expect(
      resolveTerminalRelaunch({
        followsResumePlan: true,
        command: 'claude',
        cwd: patch.cwd,
        reference,
        choice: patch.resumeChoice,
      }),
    ).toMatchObject({ kind: 'spawn', resumeAgentSession: false })
  })

  it('resume o estado em uma linha', () => {
    expect(describeWorktreeStatus({ changes: 0, ahead: 0 })).toBe('sem mudança')
    expect(describeWorktreeStatus({ changes: 2, ahead: 1 })).toBe('2 por commitar · 1 commit à frente')
    expect(describeWorktreeStatus({ ahead: 3 })).toBe('3 commits à frente')
  })
})

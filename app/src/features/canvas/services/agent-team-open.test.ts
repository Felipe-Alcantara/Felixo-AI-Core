import { afterEach, describe, expect, it, vi } from 'vitest'
import { openAgentTeam } from './agent-team-open'
import { buildTeamLaunch } from './agent-team-template'
import type { NewTerminalOptions } from './new-terminal-options'
import { getPersistenceFailures, resetPersistenceFailuresForTests } from './canvas-persistence-status'

function canvas(ids = ['a', 'b', 'c', 'd']) {
  return {
    addTerminals: vi.fn<(options: NewTerminalOptions[]) => Promise<string[]>>(async () => ids),
    addPlanBlock: vi.fn(),
    addEdges: vi.fn(),
  }
}

function stubFiles(write: () => Promise<{ ok: boolean; message?: string }>) {
  const canvasFiles = {
    resolve: vi.fn(async ({ name }: { name: string }) => ({ ok: true, path: `/dados/${name}` })),
    write: vi.fn(write),
  }
  vi.stubGlobal('window', { felixo: { canvasFiles } })
  return canvasFiles
}

const plano = (edges: Array<{ source: string; target: string }>, planId: string) =>
  edges.filter((edge) => edge.source === planId).map((edge) => edge.target)

describe('agent-team-open', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    resetPersistenceFailuresForTests()
  })

  it('cria o plano ligado aos quatro e cada agente recebe o caminho dele', async () => {
    const files = stubFiles(async () => ({ ok: true }))
    const target = canvas()

    await openAgentTeam(buildTeamLaunch({ label: 'x' }), target)

    const [planId, fileName] = target.addPlanBlock.mock.calls[0]
    expect(files.write).toHaveBeenCalledWith({ name: fileName, content: expect.stringContaining('## Objetivo') })
    const prompts = target.addTerminals.mock.calls[0][0].map((item) => item.preset?.contextPrompt)
    expect(prompts).toHaveLength(4)
    expect(prompts.every((prompt) => prompt?.includes(`"/dados/${fileName}"`))).toBe(true)
    expect(plano(target.addEdges.mock.calls[0][0], planId)).toEqual(['a', 'b', 'c', 'd'])
    expect(target.addEdges.mock.calls[0][0]).toHaveLength(8)
  })

  it('se o plano não grava, o time abre sem o bloco e a falha aparece', async () => {
    stubFiles(async () => ({ ok: false, message: 'disco cheio' }))
    const target = canvas()

    await openAgentTeam(buildTeamLaunch({ label: 'x' }), target)

    expect(target.addPlanBlock).not.toHaveBeenCalled()
    expect(target.addEdges.mock.calls[0][0]).toHaveLength(4)
    expect(getPersistenceFailures().join()).toContain('disco cheio')
  })

  it('abertura cancelada não grava o plano nem liga nada', async () => {
    const files = stubFiles(async () => ({ ok: true }))
    const target = canvas([])

    await openAgentTeam(buildTeamLaunch({ label: 'x' }), target)

    expect(files.write).not.toHaveBeenCalled()
    expect(target.addPlanBlock).not.toHaveBeenCalled()
    expect(target.addEdges).not.toHaveBeenCalled()
  })
})

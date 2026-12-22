// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TerminalWorktreeStrip } from './TerminalWorktreeStrip'

const worktree = { repoRoot: '/r/app', path: '/r/app.wt/claude', branch: 'felixo/claude', baseBranch: 'main' }

function ponte(respostas: Record<string, unknown>[] = []) {
  const git = {
    worktreeStatus: vi.fn(async () => ({ ok: true, exists: true, changes: 1, ahead: 2 })),
    worktreeMerge: vi.fn(async () => ({ ok: false, message: 'Junte no terminal: git merge felixo/claude' })),
    worktreeRemove: vi.fn(async () => respostas.shift() ?? { ok: true, removed: true }),
    worktreeDiff: vi.fn(async () => ({ ok: true, diff: '@@ -1 +1 @@\n-a\n+b\n', truncated: false, untracked: ['novo.txt'] })),
  }
  const pty = { kill: vi.fn(async () => ({ ok: true })) }
  Object.assign(window, { felixo: { git, pty } })
  return { git, pty }
}

function faixa(props: Partial<Parameters<typeof TerminalWorktreeStrip>[0]> = {}) {
  const onRemovedChange = vi.fn()
  render(
    <TerminalWorktreeStrip
      nodeId="n1"
      worktree={worktree}
      activity="idle"
      hasProcess={false}
      removed={undefined}
      onRemovedChange={onRemovedChange}
      {...props}
    />,
  )
  return onRemovedChange
}

const clicar = (nome: RegExp) => fireEvent.click(screen.getByRole('button', { name: nome }))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (window as { felixo?: unknown }).felixo
})

describe('faixa da worktree', () => {
  it('mostra branch e estado, e conta ao cartão que a pasta existe', async () => {
    ponte()
    const onRemovedChange = faixa()
    await screen.findByText('1 por commitar · 2 commits à frente')
    expect(screen.getByText('felixo/claude')).toBeTruthy()
    expect(onRemovedChange).toHaveBeenCalledWith(false)
  })

  it('recusa do Juntar aparece na faixa', async () => {
    ponte()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    faixa({ removed: false })
    clicar(/Juntar/)
    expect((await screen.findByRole('alert')).textContent).toContain('git merge felixo/claude')
  })

  it('descartar suja com terminal aberto pede as duas confirmações e só então encerra e força', async () => {
    const { git, pty } = ponte([
      { ok: true, removed: false, reason: 'dirty', message: 'A worktree tem 1 alteração(ões) por commitar.' },
      { ok: true, removed: false, reason: 'live', message: 'terminal aberto' },
    ])
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    faixa({ removed: false, hasProcess: true })
    clicar(/Descartar worktree/)
    await waitFor(() => expect(git.worktreeRemove).toHaveBeenCalledTimes(3))
    expect(confirm).toHaveBeenCalledTimes(3)
    expect(pty.kill).toHaveBeenCalledTimes(1)
    expect(git.worktreeRemove.mock.calls.at(-1)).toEqual([{ worktree, force: true }])
  })

  it('negar a confirmação não apaga nada', async () => {
    const { git } = ponte([{ ok: true, removed: false, reason: 'dirty', message: 'suja' }])
    vi.spyOn(window, 'confirm').mockReturnValueOnce(true).mockReturnValueOnce(false)
    faixa({ removed: false })
    clicar(/Descartar worktree/)
    await waitFor(() => expect(git.worktreeRemove).toHaveBeenCalledTimes(1))
    await new Promise((done) => setTimeout(done, 20))
    expect(git.worktreeRemove).toHaveBeenCalledTimes(1)
  })

  it('abre as diferenças num diálogo, e a pasta removida tira os botões', async () => {
    ponte()
    HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
      this.setAttribute('open', '')
    }
    faixa({ removed: false })
    clicar(/Ver diferenças/)
    expect((await screen.findByRole('dialog')).textContent).toContain('novo.txt')
    clicar(/Fechar/)
    expect(screen.queryByRole('dialog')).toBeNull()

    cleanup()
    faixa({ removed: true })
    expect(screen.getByText('worktree removida')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

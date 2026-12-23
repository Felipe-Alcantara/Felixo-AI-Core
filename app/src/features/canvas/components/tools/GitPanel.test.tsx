// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitCommit, GitProjectSummary } from '../../../chat/types'
import { GitPanel } from './GitPanel'

const RESUMO: GitProjectSummary = {
  projectPath: '/p/app',
  branch: 'main',
  upstream: 'origin/main',
  ahead: 0,
  behind: 0,
  hasOrigin: true,
  merging: false,
  statusLines: [' M a.txt', '?? b.txt'],
  diffStat: '',
  recentCommits: [],
  isClean: false,
}

const COMMIT: GitCommit = {
  hash: 'abc1234def',
  shortHash: 'abc1234',
  author: 'Pessoa Exemplo',
  date: '2026-12-01T10:00:00Z',
  subject: 'feat: primeiro',
  body: 'o porquê',
}

function montar({ resumo = RESUMO, root = '/p/app' as string | null } = {}) {
  const git = {
    resolveFolder: vi.fn(async () => ({ ok: true, root })),
    init: vi.fn(async () => ({ ok: true, summary: resumo })),
    getSummary: vi.fn(async () => ({ ok: true, summary: resumo })),
    listFiles: vi.fn(async () => ({ ok: true, tree: { files: ['a.txt'], total: 1, truncated: false } })),
    listBranches: vi.fn(async () => ({ ok: true, branches: ['main'] })),
    getLog: vi.fn(async () => ({ ok: true, commits: [COMMIT] })),
    getFileDiff: vi.fn(async () => ({ ok: true, diff: { path: 'a.txt', untracked: false, diff: '@@ -1 +1 @@\n-velha\n+nova' } })),
    getCommit: vi.fn(async () => ({ ok: true, files: [{ status: 'M', path: 'c.txt', originalPath: null }] })),
    getCommitDiff: vi.fn(async () => ({ ok: true, diff: { path: 'c.txt', untracked: false, diff: '@@ -1 +1 @@\n+do commit' } })),
    commit: vi.fn(async () => ({ ok: true, output: 'feito', summary: resumo })),
    discardFile: vi.fn(async () => ({ ok: true, summary: resumo })),
    createBranch: vi.fn(async () => ({ ok: false, message: 'a branch ja existe' })),
    fetch: vi.fn(async () => ({ ok: true })),
    pull: vi.fn(async () => ({ ok: true })),
    push: vi.fn(async () => ({ ok: false, message: 'rejected' })),
  }
  const projects = { list: vi.fn(async () => ({ ok: true, projects: [] })), pickFolder: vi.fn(async () => '/p/app') }
  window.felixo = { git, projects } as unknown as Window['felixo']
  render(<GitPanel onClose={() => {}} />)
  return { git, projects }
}

const botao = (nome: string | RegExp) => screen.getByRole('button', { name: nome }) as HTMLButtonElement
const abrirPasta = () => fireEvent.click(botao('Abrir pasta'))

beforeEach(() => {
  // O Node 25 traz um `localStorage` global próprio, sem métodos, por cima do jsdom.
  const guardado = new Map<string, string>()
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v) },
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Source Control', () => {
  it('pasta sem git: só cria o repositório depois da confirmação', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const { git } = montar({ root: null })
    abrirPasta()
    const criar = await screen.findByRole('button', { name: 'Criar repositório (git init)' })

    fireEvent.click(criar)
    expect(git.init).not.toHaveBeenCalled()

    confirmar.mockReturnValue(true)
    fireEvent.click(criar)
    await waitFor(() => expect(git.init).toHaveBeenCalledWith({ projectPath: '/p/app' }))
    expect(await screen.findByRole('button', { name: 'Commit em main' })).toBeTruthy()
  })

  it('o commit leva só os marcados, com título e descrição, e o primeiro arquivo já abre', async () => {
    const { git } = montar()
    abrirPasta()
    await screen.findByText('nova')
    const commit = botao('Commit em main')
    expect(commit.disabled).toBe(true)

    fireEvent.click(screen.getByRole('checkbox', { name: 'Incluir no commit: b.txt' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Título do commit' }), { target: { value: ' feat: a ' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Descrição do commit' }), { target: { value: 'porque sim' } })
    fireEvent.click(commit)

    await waitFor(() =>
      expect(git.commit).toHaveBeenCalledWith({ projectPath: '/p/app', message: 'feat: a', description: 'porque sim', files: ['a.txt'] }),
    )
  })

  it('descartar pede confirmação', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const { git } = montar()
    abrirPasta()
    const descartar = await screen.findByRole('button', { name: 'Descartar alterações: a.txt' })

    fireEvent.click(descartar)
    expect(confirmar).toHaveBeenCalledOnce()
    expect(git.discardFile).not.toHaveBeenCalled()

    confirmar.mockReturnValue(true)
    fireEvent.click(descartar)
    await waitFor(() => expect(git.discardFile).toHaveBeenCalledWith(expect.objectContaining({ filePath: 'a.txt', untracked: false })))
  })

  it.each([
    [{ upstream: null }, 'Publicar branch'],
    [{ behind: 2, ahead: 1 }, 'Puxar ↑1 ↓2'],
    [{ ahead: 3 }, 'Enviar ↑3'],
    [{}, 'Buscar'],
  ])('o botão do remoto segue o estado %o', async (estado, rotulo) => {
    montar({ resumo: { ...RESUMO, ...estado } })
    abrirPasta()
    expect(await screen.findByRole('button', { name: rotulo })).toBeTruthy()
    // Sem "Buscar" à mão, um envio recusado porque o remoto andou não teria saída.
    expect(botao(rotulo === 'Buscar' ? 'Atualizar' : 'Buscar')).toBeTruthy()
  })

  it('envio recusado mostra o motivo do git', async () => {
    montar({ resumo: { ...RESUMO, ahead: 1 } })
    abrirPasta()
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar ↑1' }))
    expect((await screen.findByRole('alert')).textContent).toBe('rejected')
  })

  it('branch recusada mantém o nome digitado', async () => {
    const { git } = montar()
    abrirPasta()
    fireEvent.click(await screen.findByRole('button', { name: 'Nova branch' }))
    const campo = screen.getByRole('textbox', { name: 'Nome da nova branch' }) as HTMLInputElement
    fireEvent.change(campo, { target: { value: 'feat/x' } })
    fireEvent.click(botao('Criar branch'))

    await waitFor(() => expect(git.createBranch).toHaveBeenCalledWith({ projectPath: '/p/app', branch: 'feat/x' }))
    expect((await screen.findByRole('alert')).textContent).toBe('a branch ja existe')
    expect(campo.value).toBe('feat/x')
  })

  it('no Histórico, o commit escolhido mostra descrição, arquivos e diff', async () => {
    const { git } = montar()
    abrirPasta()
    fireEvent.click(await screen.findByRole('tab', { name: 'Histórico' }))

    expect(await screen.findByText('o porquê')).toBeTruthy()
    expect(await screen.findByText('do commit')).toBeTruthy()
    expect(git.getCommitDiff).toHaveBeenCalledWith({ projectPath: '/p/app', hash: COMMIT.hash, filePath: 'c.txt', originalPath: undefined })
  })
})

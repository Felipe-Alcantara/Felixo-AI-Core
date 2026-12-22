// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NotionTasksPanel } from './NotionTasksPanel'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete (window as { felixo?: unknown }).felixo
})

const task = { id: '1', title: 'Task 1', completed: false, status: 'Entrada', dueDate: '', priority: '', text: '', url: '', archived: false, createdAt: null, updatedAt: null, fields: {} }

async function sendWithoutCli(installCli: () => Promise<{ ok: boolean; message?: string }>, confirm: boolean) {
  const notion = {
    listConnections: vi.fn(async () => ({ ok: true, connections: [{ id: 'conn-1', label: 'Conexão' }] })),
    listDatabases: vi.fn(async () => ({ ok: true, databases: [{ id: 'db-1', title: 'Tasks' }] })),
    getCachedTasks: vi.fn(async () => ({ ok: false })),
    listTasks: vi.fn(async () => ({ ok: true, tasks: [task], schema: {}, hasMore: false })),
    cliStatus: vi.fn(async () => ({ ok: true, cli: { installed: false, installHint: 'pipx install notion-automacoes' } })),
    installCli: vi.fn(installCli),
    getTaskContent: vi.fn(async () => ({ ok: true, content: 'corpo' })),
  }
  Object.assign(window, { felixo: { notion } })
  window.confirm = vi.fn(() => confirm)
  const onSendToAgent = vi.fn()
  render(<NotionTasksPanel savedSelection={{ connectionId: 'conn-1', dataSourceId: 'db-1' }} savedAutoSync={false} onSendToAgent={onSendToAgent} />)
  fireEvent.click(await screen.findByRole('tab', { name: /^Para fazer/ }))
  fireEvent.click(await screen.findByRole('button', { name: 'Enviar Task 1 para um agente' }))
  return { notion, onSendToAgent }
}

describe('pasta e conta do agente aberto com a task', () => {
  async function send(repo: string) {
    const saved = JSON.stringify({ agentValue: 'claude', accountByProvider: { codex: { accountId: 'codex-2' } } })
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === 'felixo:last-agent-launch-preferences' ? saved : null), setItem: () => {}, removeItem: () => {} })
    const notion = {
      listConnections: vi.fn(async () => ({ ok: true, connections: [{ id: 'conn-1', label: 'Conexão' }] })),
      listDatabases: vi.fn(async () => ({ ok: true, databases: [{ id: 'db-1', title: 'Tasks' }] })),
      getCachedTasks: vi.fn(async () => ({ ok: false })),
      listTasks: vi.fn(async () => ({
        ok: true,
        tasks: [{ ...task, fields: { Repositório: repo } }],
        schema: { Repositório: { id: 'r', name: 'Repositório', type: 'select' } },
        hasMore: false,
      })),
      cliStatus: vi.fn(async () => ({ ok: true, cli: { installed: true } })),
      getTaskContent: vi.fn(async () => ({ ok: true, content: 'corpo' })),
    }
    const projects = { list: vi.fn(async () => ({ ok: true, projects: [{ name: 'Meu repo', path: '/projetos/meu-repo' }] })) }
    Object.assign(window, { felixo: { notion, projects } })
    const onSendToAgent = vi.fn()
    render(<NotionTasksPanel savedSelection={{ connectionId: 'conn-1', dataSourceId: 'db-1' }} savedAutoSync={false} onSendToAgent={onSendToAgent} />)
    fireEvent.click(await screen.findByRole('tab', { name: /^Para fazer/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar Task 1 para um agente' }))
    await waitFor(() => expect(onSendToAgent).toHaveBeenCalledOnce())
    return onSendToAgent.mock.calls[0][0]
  }

  it('abre na pasta do repositório da task e na conta lembrada do Codex', async () => {
    expect(await send('meu-repo')).toMatchObject({ cwd: '/projetos/meu-repo', providerId: 'codex', accountId: 'codex-2' })
  })

  it('sem projeto com o nome do repositório, abre sem pasta e avisa', async () => {
    expect((await send('outro-repo')).cwd).toBeUndefined()
    expect(await screen.findByText(/Nenhum projeto se chama "outro-repo"/)).toBeTruthy()
  })
})

describe('envio de task sem a CLI notion-tasks', () => {
  it('com o sim da pessoa, instala e segue o envio no mesmo clique', async () => {
    const { notion, onSendToAgent } = await sendWithoutCli(async () => ({ ok: true }), true)

    await waitFor(() => expect(onSendToAgent).toHaveBeenCalledOnce())
    expect(notion.installCli).toHaveBeenCalledOnce()
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('não está instalada'))
  })

  it('com o não, nada é instalado e fica o comando para instalar à mão', async () => {
    const { notion, onSendToAgent } = await sendWithoutCli(async () => ({ ok: true }), false)

    expect((await screen.findByRole('alert')).textContent).toContain('pipx install notion-automacoes')
    expect(notion.installCli).not.toHaveBeenCalled()
    expect(onSendToAgent).not.toHaveBeenCalled()
  })

  it('instalação que falha mostra o motivo e não abre o agente', async () => {
    const { onSendToAgent } = await sendWithoutCli(async () => ({ ok: false, message: 'O pipx não foi encontrado neste computador.' }), true)

    expect((await screen.findByRole('alert')).textContent).toContain('O pipx não foi encontrado')
    expect(onSendToAgent).not.toHaveBeenCalled()
  })
})

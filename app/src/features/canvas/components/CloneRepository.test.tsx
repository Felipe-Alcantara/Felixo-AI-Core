// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'
import { onCanvasToolRequest } from '../services/open-tool-request'
import { onRepositoryCloned, readRememberedRepos } from '../services/repository-opening'
import { CloneRepositoryButton } from './CloneRepository'

// O jsdom não implementa o modal do `<dialog>`.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function close() {
    this.open = false
  }
})
beforeEach(() => instalarLocalStorageEmMemoria())
afterEach(cleanup)

const API = 'https://github.com/acme/api.git'

function bridge({ accounts = true } = {}) {
  const git = {
    cloneListKnown: vi.fn(async () => ({ ok: true, repositories: [{ name: 'antigo', url: 'git@github.com:acme/antigo.git' }] })),
    cloneListGithub: vi.fn(async ({ accountId }: { accountId: string }) =>
      accounts
        ? { ok: true, repositories: [{ name: `${accountId}/api`, url: API, private: true }] }
        : { ok: false, message: 'GitHub CLI (gh) não encontrado.' },
    ),
    clonePreview: vi.fn(async ({ url, parentDir }: { url: string; parentDir: string }) =>
      url.startsWith('file:')
        ? { ok: false, message: 'Endereço não aceito.' }
        : { ok: true, name: 'api', target: parentDir ? `${parentDir}/api` : null },
    ),
    clone: vi.fn(async (): Promise<{ ok: boolean; message?: string; path?: string; name?: string }> => ({
      ok: true,
      path: '/destino/api',
      name: 'api',
    })),
  }
  const projects = {
    pickFolder: vi.fn(async () => '/destino'),
    list: vi.fn(async () => ({ ok: true, projects: [] })),
    save: vi.fn(async () => ({ ok: true })),
  }
  const githubSessions = {
    list: vi.fn(async () =>
      accounts
        ? { ok: true, sessions: [{ id: 'a', login: 'ana' }, { id: 'b', login: 'bia' }], globalSessionId: 'b' }
        : { ok: true, sessions: [], globalSessionId: null },
    ),
  }
  Object.assign(window, { felixo: { git, projects, githubSessions } })
  return { git, projects }
}

async function open() {
  render(createElement(CloneRepositoryButton, { className: 'x' }))
  fireEvent.click(screen.getByRole('button', { name: 'Clonar repositório' }))
  await screen.findByRole('dialog')
}

const cloneButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Clonar' })

it('escolhe da conta padrão, mostra o caminho final, clona, registra o projeto e abre no Source Control', async () => {
  const { git, projects } = bridge()
  const tool = vi.fn()
  const cloned = vi.fn()
  const stopTool = onCanvasToolRequest(tool)
  const stopCloned = onRepositoryCloned(cloned)
  await open()

  expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Buscar repositório' }))
  fireEvent.click(await screen.findByRole('radio', { name: /b\/api/ }))
  expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Conta' }).value).toBe('b')
  expect(cloneButton().disabled).toBe(true)

  fireEvent.click(screen.getByRole('button', { name: 'Escolher pasta…' }))
  await screen.findByText('Será criado em: /destino/api')
  fireEvent.click(cloneButton())

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(git.clone).toHaveBeenCalledWith({ url: API, parentDir: '/destino', accountId: 'b' })
  expect(projects.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'api', path: '/destino/api' }))
  expect(tool).toHaveBeenCalledWith('git')
  expect(cloned).toHaveBeenCalledWith('/destino/api')
  expect(readRememberedRepos().last).toBe('/destino/api')
  stopTool()
  stopCloned()
})

it('sem conta nem gh, colar o endereço clona; a busca filtra e a recusa aparece', async () => {
  const { git, projects } = bridge({ accounts: false })
  await open()

  await screen.findByText('GitHub CLI (gh) não encontrado.')
  expect(screen.queryByRole('combobox', { name: 'Conta' })).toBeNull()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nada' } })
  expect(screen.queryByRole('radio')).toBeNull()

  const address = screen.getByRole('textbox', { name: /Ou cole o endereço/ })
  fireEvent.change(address, { target: { value: 'file:///x' } })
  expect((await screen.findByRole('alert')).textContent).toBe('Endereço não aceito.')

  git.clone.mockResolvedValueOnce({ ok: false, message: 'Repositório não encontrado.' })
  fireEvent.change(address, { target: { value: API } })
  fireEvent.click(screen.getByRole('button', { name: 'Escolher pasta…' }))
  await screen.findByText('Será criado em: /destino/api')
  fireEvent.click(cloneButton())
  await screen.findByText('Repositório não encontrado.')
  expect(git.clone).toHaveBeenCalledWith({ url: API, parentDir: '/destino', accountId: 'system' })
  expect(projects.save).not.toHaveBeenCalled()
  expect(screen.getByRole('dialog')).toBeTruthy()
})

it('durante o clone não fecha; fora dele o Esc fecha sem passar para o painel de trás', async () => {
  const { git } = bridge()
  git.clone.mockReturnValueOnce(new Promise(() => {}))
  const panelKey = vi.fn()
  render(createElement('div', { onKeyDown: panelKey }, createElement(CloneRepositoryButton, { className: 'x' })))
  fireEvent.click(screen.getByRole('button', { name: 'Clonar repositório' }))
  const dialog = await screen.findByRole('dialog')

  fireEvent.keyDown(dialog, { key: 'Escape' })
  expect(panelKey).not.toHaveBeenCalled()
  fireEvent(dialog, new Event('cancel', { cancelable: true }))
  expect(screen.queryByRole('dialog')).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Clonar repositório' }))
  fireEvent.click(await screen.findByRole('radio', { name: /b\/api/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Escolher pasta…' }))
  await screen.findByText('Será criado em: /destino/api')
  fireEvent.click(cloneButton())
  await screen.findByText(/Clonando… pode levar/)
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
  expect(screen.getByRole('dialog')).toBeTruthy()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cancelar' }).disabled).toBe(true)
})

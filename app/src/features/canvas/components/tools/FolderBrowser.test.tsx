// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '../../../i18n/i18n-store'
import { FolderBrowser } from './FolderBrowser'
import type { DirectoryEntry } from './folder-view'

const item = (name: string, isDirectory = false, dir = '/proj'): DirectoryEntry => ({
  name,
  path: `${dir}/${name}`,
  isDirectory,
  size: isDirectory ? null : 2048,
  modifiedAt: new Date(2026, 11, 22).getTime(),
  hidden: name.startsWith('.'),
})

let tree: Record<string, DirectoryEntry[]>
const listDirectory = vi.fn()
const openInProject = vi.fn()
const resolveEditor = vi.fn()
const thumbnail = vi.fn()
const onRunFile = vi.fn()
const onOpenFileInCanvas = vi.fn()
const onClose = vi.fn()
const onExit = vi.fn()

beforeEach(() => {
  // O `localStorage` global do Node 25 encobre o do jsdom: um em memória, igual em qualquer versão.
  const stored = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
  })
  tree = {
    '': [item('src', true), item('foto.png'), item('leia.md'), item('rodar.js'), item('.env')],
    src: [item('a.txt', false, '/proj/src')],
  }
  listDirectory.mockImplementation(async ({ subPath }: { subPath: string }) => ({
    ok: true,
    path: subPath ? `/proj/${subPath}` : '/proj',
    entries: tree[subPath],
  }))
  openInProject.mockImplementation(async ({ path }: { path: string }) => ({ ok: true, path }))
  resolveEditor.mockResolvedValue({ ok: true, editor: { command: 'nano', args: [] } })
  thumbnail.mockResolvedValue({ ok: true, dataUrl: 'data:image/png;base64,AAAA' })
  window.felixo = {
    projects: { listDirectory, thumbnail },
    textFiles: { openInProject, resolveEditor },
  } as unknown as typeof window.felixo
})

afterEach(() => {
  cleanup()
  setLocale('pt-BR', null)
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

function abrir() {
  const view = render(
    <div className="overflow-auto">
      <FolderBrowser
        root={{ name: 'proj', path: '/proj' }}
        onExit={onExit}
        onClose={onClose}
        onRunFile={onRunFile}
        onOpenFileInCanvas={onOpenFileInCanvas}
      />
    </div>,
  )
  return view
}

const linha = (name: RegExp) => screen.findByRole('button', { name })
const botao = (name: string) => screen.getByRole('button', { name })

describe('navegador de arquivos', () => {
  it('entra na pasta, mostra o caminho clicável e volta', async () => {
    abrir()
    fireEvent.click(await linha(/^src/))
    await linha(/^a\.txt/)
    expect(listDirectory).toHaveBeenLastCalledWith({ rootPath: '/proj', subPath: 'src' })
    expect(botao('src').getAttribute('aria-current')).toBe('page')

    fireEvent.click(botao('proj'))
    await linha(/^leia\.md/)
    fireEvent.click(await linha(/^src/))
    fireEvent.click(botao('Voltar para a pasta anterior'))
    await linha(/^leia\.md/)
    expect(onExit).not.toHaveBeenCalled()
    fireEvent.click(botao('Voltar para a pasta anterior'))
    expect(onExit).toHaveBeenCalledOnce()
  })

  it('a barra de ações nomeia o que dá para fazer com o arquivo escolhido', async () => {
    abrir()
    fireEvent.click(await linha(/^rodar\.js/))
    expect(botao('Abrir rodar.js num editor de terminal').textContent).toBe('Editor')
    expect(botao('Abrir rodar.js no canvas').textContent).toBe('No canvas')
    expect(botao('Abrir rodar.js no VS Code').textContent).toBe('VS Code')
    fireEvent.click(botao('Rodar rodar.js'))
    expect(onRunFile).toHaveBeenLastCalledWith({ command: 'node', args: ['rodar.js'], cwd: '/proj', label: 'rodar.js · proj' })
    expect(onClose).toHaveBeenCalled()

    // Um texto não roda; uma imagem não se edita.
    fireEvent.click(await linha(/^leia\.md/))
    expect(screen.queryByRole('button', { name: /^Rodar leia/ })).toBeNull()
    fireEvent.click(botao('Abrir leia.md no canvas'))
    await waitFor(() => expect(onOpenFileInCanvas).toHaveBeenCalledWith('/proj/leia.md', 'leia.md'))
    fireEvent.click(await linha(/^foto\.png/))
    expect(screen.queryByRole('button', { name: /editor de terminal/ })).toBeNull()
  })

  it('a recusa do processo principal aparece na tela', async () => {
    openInProject.mockResolvedValue({ ok: false, message: 'Arquivo fora dos projetos.' })
    abrir()
    fireEvent.click(await linha(/^leia\.md/))
    fireEvent.click(botao('Abrir leia.md no canvas'))
    expect((await screen.findByRole('alert')).textContent).toBe('Arquivo fora dos projetos.')
    expect(onOpenFileInCanvas).not.toHaveBeenCalled()
  })

  it('na árvore, o arquivo de uma subpasta roda na pasta dele', async () => {
    abrir()
    fireEvent.click(await linha(/^src/))
    fireEvent.click(botao('proj'))
    fireEvent.click(botao('Árvore'))
    fireEvent.click(await screen.findByRole('treeitem', { name: /^src/ }))
    expect(screen.getByRole('treeitem', { name: /^src/ }).getAttribute('aria-expanded')).toBe('true')
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: /^a\.txt/ }))
    // Duplo clique sem o primeiro clique no mesmo item não abre nada.
    expect(resolveEditor).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('treeitem', { name: /^a\.txt/ }))
    fireEvent.doubleClick(screen.getByRole('treeitem', { name: /^a\.txt/ }))
    await waitFor(() =>
      expect(onRunFile).toHaveBeenCalledWith({ command: 'nano', args: ['a.txt'], cwd: '/proj/src', label: 'a.txt · proj' }),
    )
  })

  it('o segundo clique de um duplo clique numa pasta não roda o que apareceu no lugar', async () => {
    tree.src = [item('instalar.exe', false, '/proj/src')]
    abrir()
    fireEvent.click(await linha(/^src/), { detail: 1 })
    const novo = await linha(/^instalar\.exe/)
    fireEvent.click(novo, { detail: 2 })
    fireEvent.doubleClick(novo)
    expect(onRunFile).not.toHaveBeenCalled()
  })

  it('filtra pelo nome, mostra os ocultos e ordena', async () => {
    const { container } = abrir()
    await linha(/^leia\.md/)
    const nomes = () => [...container.querySelectorAll('ul[aria-label="proj"] li button > span.flex-1')].map((el) => el.textContent)
    expect(nomes()).toEqual(['src', 'foto.png', 'leia.md', 'rodar.js'])
    fireEvent.click(botao('Ocultos'))
    expect(nomes()).toContain('.env')
    fireEvent.change(screen.getByRole('combobox', { name: 'Ordenar por' }), { target: { value: 'type' } })
    fireEvent.click(botao('Ordem crescente. Clique para inverter.'))
    expect(nomes()).toEqual(['src', 'foto.png', 'leia.md', 'rodar.js', '.env'])
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filtrar por nome' }), { target: { value: 'LEI' } })
    expect(nomes()).toEqual(['leia.md'])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } })
    expect(screen.getByText('Nenhum item com esse nome.')).toBeTruthy()
  })

  it('o cabeçalho das colunas segue a ordem das células', async () => {
    abrir()
    const celulas = [...(await linha(/^leia\.md/)).querySelectorAll('span')].map((el) => el.textContent)
    expect(celulas).toEqual(['leia.md', '2 KB', '22/12/26', 'Arquivo MD'])
    const cabecalho = [...botao('Tamanho').parentElement!.children].map((el) => el.textContent)
    expect(cabecalho).toEqual(['Nome', 'Tamanho', 'Data', 'Tipo'])
  })

  it('na grade a imagem tem miniatura, e a vista escolhida fica lembrada', async () => {
    const primeira = abrir()
    await linha(/^leia\.md/)
    fireEvent.click(botao('Ícones'))
    await waitFor(() => expect(primeira.container.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,AAAA'))
    expect(thumbnail).toHaveBeenCalledExactlyOnceWith({ rootPath: '/proj', path: '/proj/foto.png' })
    cleanup()

    abrir()
    await linha(/^leia\.md/)
    expect(botao('Ícones').getAttribute('aria-pressed')).toBe('true')
  })

  it('uma pasta com milhares de itens não vira milhares de elementos', async () => {
    tree[''] = Array.from({ length: 20_000 }, (_, index) => item(`arquivo-${index}.txt`))
    const { container } = abrir()
    await linha(/^arquivo-0\.txt/)
    expect(container.querySelectorAll('li').length).toBeLessThan(80)
    expect(screen.getByText(/Itens: 20000/)).toBeTruthy()
  })

  it('a falha ao listar aparece no lugar da lista, também quando o IPC rejeita', async () => {
    listDirectory.mockRejectedValue(new Error('disco fora'))
    abrir()
    expect((await screen.findByRole('alert')).textContent).toBe('disco fora')
  })
})

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'
import { conferirTema, TEMA_BYTES_MAXIMO } from '../../shared/theme/tema-arquivo'
import { listarTemas, removerTema } from '../../shared/theme/temas-importados'
import { ThemeProvider } from '../../shared/theme/ThemeProvider'
import { ThemeField } from './Aparencia'

const saveTextFile = vi.fn<(params: { defaultPath?: string; content: string }) => Promise<{ ok: boolean }>>(async () => ({ ok: true }))

beforeEach(() => {
  instalarLocalStorageEmMemoria()
  saveTextFile.mockClear()
  ;(window as unknown as { felixo: unknown }).felixo = { files: { saveTextFile } }
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  render(<ThemeProvider><ThemeField /></ThemeProvider>)
})

afterEach(() => {
  for (const { name, author } of listarTemas()) removerTema(`tema:${name}/${author}`)
  cleanup()
  vi.restoreAllMocks()
  delete (window as unknown as { felixo?: unknown }).felixo
})

const escolherArquivo = (conteudo: string) =>
  fireEvent.change(screen.getByLabelText('Importar tema…'), { target: { files: [new File([conteudo], 'x.json', { type: 'application/json' })] } })
const temaDaRaiz = () => document.documentElement.dataset.theme
const noite = { format: 'felixo-theme', version: 1, name: 'Noite', author: 'Ana', base: 'dark', colors: { background: '#101010', text: '#eeeeee', accent: '#ffcc00' } }

describe('importar um tema', () => {
  it('mostra a prévia sem mudar nada; "Usar este tema" aplica, e o tema entra na lista com o botão de remover', async () => {
    escolherArquivo(JSON.stringify(noite))
    const previa = await screen.findByRole('group', { name: 'Prévia do tema Noite' })
    expect(within(previa).getByText('por Ana')).toBeTruthy()
    expect(within(previa).getByText(/Contraste bom/)).toBeTruthy()
    expect(document.documentElement.hasAttribute('data-tema-proprio')).toBe(false)
    expect(listarTemas()).toEqual([])

    fireEvent.click(within(previa).getByRole('button', { name: 'Usar este tema' }))
    expect(document.documentElement.hasAttribute('data-tema-proprio')).toBe(true)
    expect((screen.getByRole('radio', { name: 'Noite' }) as HTMLInputElement).checked).toBe(true)
    expect(screen.queryByRole('group', { name: /Prévia/ })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Remover o tema Noite' }))
    expect(screen.queryByRole('radio', { name: 'Noite' })).toBeNull()
    expect((screen.getByRole('radio', { name: 'Escuro' }) as HTMLInputElement).checked).toBe(true)
    expect(temaDaRaiz()).toBe('dark')
  })

  it('avisa o par abaixo de 4,5:1 e o que do arquivo não entrou, sem impedir de usar', async () => {
    escolherArquivo(JSON.stringify({ ...noite, colors: { ...noite.colors, mutedText: '#333333', error: 'vermelho' }, fonte: 'Comic' }))
    const previa = await screen.findByRole('group', { name: 'Prévia do tema Noite' })
    expect(within(previa).getByText(/Contraste baixo/).parentElement!.textContent).toMatch(/Texto de apoio sobre os painéis: 1,\d:1 \(colors\.mutedText \/ colors\.surface\)/)
    expect(within(previa).getByText('colors.error: a cor precisa ser no formato #rrggbb')).toBeTruthy()
    expect(within(previa).getByText('fonte: chave que o app não conhece')).toBeTruthy()
    fireEvent.click(within(previa).getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('group', { name: /Prévia/ })).toBeNull()
    expect(listarTemas()).toEqual([])
  })

  it('arquivo recusado diz por quê, e o grande demais nem é lido', async () => {
    escolherArquivo('{}')
    expect((await screen.findByRole('alert')).textContent).toMatch(/não é um tema do Felixo/)
    const grande = new File(['x'.repeat(TEMA_BYTES_MAXIMO + 1)], 'x.json')
    const ler = vi.spyOn(grande, 'text')
    fireEvent.change(screen.getByLabelText('Importar tema…'), { target: { files: [grande] } })
    expect((await screen.findByRole('alert')).textContent).toMatch(/passa de 16 KB/)
    expect(ler).not.toHaveBeenCalled()
  })

  it('o nome do arquivo é texto, nunca HTML', async () => {
    escolherArquivo(JSON.stringify({ ...noite, name: '<img src=x onerror=1>' }))
    const previa = await screen.findByRole('group', { name: 'Prévia do tema <img src=x onerror=1>' })
    expect(previa.querySelector('img')).toBeNull()
  })
})

it('os exemplos abrem a prévia, e o tema em uso é exportado como modelo completo', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Papel' }))
  fireEvent.click(screen.getByRole('button', { name: 'Usar este tema' }))
  expect(temaDaRaiz()).toBe('light')
  fireEvent.click(screen.getByRole('button', { name: 'Exportar tema atual' }))
  expect((await screen.findByText(/Tema salvo/)).getAttribute('role')).toBe('status')
  const { defaultPath, content } = saveTextFile.mock.calls[0][0]
  expect(defaultPath).toBe('papel.felixo-theme.json')
  expect(conferirTema(JSON.parse(content))).toMatchObject({ ok: true, avisos: [], tema: { name: 'Papel', base: 'light' } })
})

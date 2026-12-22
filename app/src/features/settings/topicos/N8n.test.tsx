// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { N8nSection } from './N8n'
import type { N8nProgress, N8nStatus } from './n8n-types'

const IMAGEM = { nome: 'docker.io/n8nio/n8n:2.49.9', versao: '2.49.9', tamanhoMb: 374 }

function ligar(status: Partial<N8nStatus>) {
  const atual: N8nStatus = { modo: 'nenhum', estado: 'nao-instalado', url: 'http://127.0.0.1:5678', imagem: IMAGEM, ...status }
  const n8n = {
    status: vi.fn(async () => ({ ok: true, status: atual })),
    install: vi.fn(async () => ({ ok: true, message: 'n8n instalado e rodando.' })),
    enableExternalRunners: vi.fn(async () => ({ ok: true, message: 'Os nós Code agora rodam à parte.' })),
    update: vi.fn(async () => ({ ok: true, message: 'n8n atualizado.' })),
    start: vi.fn(async () => ({ ok: true })),
    stop: vi.fn(async () => ({ ok: true })),
    setAutostart: vi.fn(async () => ({ ok: true })),
    uninstall: vi.fn(async () => ({ ok: true })),
    deleteData: vi.fn(async () => ({ ok: true })),
    connectUrl: vi.fn(async () => ({ ok: true })),
    disconnect: vi.fn(async () => ({ ok: true })),
    openEditor: vi.fn(async () => ({ ok: true })),
    setMcpToken: vi.fn(async () => ({ ok: true, message: 'Token salvo.' })),
    clearMcpToken: vi.fn(async () => ({ ok: true })),
    onProgress: vi.fn<(callback: (progresso: N8nProgress | null) => void) => () => void>(() => () => {}),
  }
  const webviewProfiles = { list: vi.fn(async () => ({ ok: true, profiles: [{ id: 'n8n', name: 'n8n' }] })) }
  window.felixo = { n8n, webviewProfiles } as unknown as typeof window.felixo
  return Object.assign(n8n, { webviewProfiles })
}

afterEach(() => {
  cleanup()
  window.felixo = undefined
})

describe('Workflows do n8n', () => {
  it('sem Docker, diz o que falta e não oferece instalar', async () => {
    ligar({ estado: 'sem-docker' })
    render(<N8nSection />)
    expect(await screen.findByText(/Docker Desktop/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Instalar o n8n' })).toBeNull()
  })

  it('instalar mostra o que vai baixar e só instala depois de confirmar', async () => {
    const n8n = ligar({ estado: 'nao-instalado' })
    render(<N8nSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Instalar o n8n' }))
    expect(screen.getByText(/docker\.io\/n8nio\/n8n:2\.49\.9/)).toBeTruthy()
    expect(screen.getByText(/374 MB/)).toBeTruthy()
    expect(n8n.install).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Baixar e instalar' }))
    await waitFor(() => expect(n8n.install).toHaveBeenCalledWith({ confirmed: true }))
    expect(await screen.findByText('n8n instalado e rodando.')).toBeTruthy()
  })

  it('rodando: abre o editor, desliga e troca o início com o computador', async () => {
    const n8n = ligar({ modo: 'local', estado: 'rodando', iniciaComComputador: true })
    render(<N8nSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir editor do n8n' }))
    await waitFor(() => expect(n8n.openEditor).toHaveBeenCalled())
    // O main pode ter acabado de criar o perfil "n8n": sem reler, o bloco mostraria "Perfil removido".
    await waitFor(() => expect(n8n.webviewProfiles.list).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('switch', { name: 'Iniciar com o computador' }))
    await waitFor(() => expect(n8n.setAutostart).toHaveBeenCalledWith(false))
    fireEvent.click(screen.getByRole('button', { name: 'Desligar' }))
    await waitFor(() => expect(n8n.stop).toHaveBeenCalled())
  })

  it('apagar os dados pede uma confirmação própria', async () => {
    const n8n = ligar({ modo: 'local', estado: 'parado', iniciaComComputador: true })
    render(<N8nSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Ligar' }))
    await waitFor(() => expect(n8n.start).toHaveBeenCalled())
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar opções avançadas' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apagar os dados do n8n' }))
    expect(n8n.deleteData).not.toHaveBeenCalled()
    // Teclado: o foco cai no Cancelar, nunca no botão que apaga.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancelar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apagar workflows e credenciais' }))
    await waitFor(() => expect(n8n.deleteData).toHaveBeenCalledWith({ confirmed: true }))
  })

  it('conecta a um n8n que a pessoa já tem, pela URL', async () => {
    const n8n = ligar({ estado: 'nao-instalado' })
    render(<N8nSection />)
    fireEvent.change(await screen.findByLabelText('Endereço do seu n8n'), { target: { value: 'https://n8n.exemplo.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Conectar' }))
    await waitFor(() => expect(n8n.connectUrl).toHaveBeenCalledWith('https://n8n.exemplo.com'))
  })

  it('enquanto o n8n está ligando, a tela relê o estado sozinha até ele responder', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const n8n = ligar({ modo: 'local', estado: 'ligando', iniciaComComputador: true })
      render(<N8nSection />)
      expect(await screen.findByText(/Ligando/)).toBeTruthy()
      n8n.status.mockResolvedValue({ ok: true, status: { modo: 'local', estado: 'rodando', url: 'http://127.0.0.1:5678', imagem: IMAGEM, iniciaComComputador: true } })
      await vi.advanceTimersByTimeAsync(3500)
      expect(await screen.findByText('Rodando.')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('durante o download mostra quanto já veio, numa barra, e some quando acaba', async () => {
    const n8n = ligar({})
    render(<N8nSection />)
    await screen.findByRole('button', { name: 'Instalar o n8n' })
    const avisar = n8n.onProgress.mock.calls[0][0]

    act(() => avisar({ baixadoMb: 120, totalMb: 567 }))
    expect(screen.getByText('120 de 567 MB baixados')).toBeTruthy()
    expect(screen.getByRole('progressbar', { name: 'Download do n8n' }).getAttribute('aria-valuenow')).toBe('120')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Instalar o n8n' }).disabled).toBe(true)

    act(() => avisar({ baixadoMb: 567, totalMb: 567 }))
    expect(screen.getByText('Download concluído (567 MB). Preparando o n8n…')).toBeTruthy()

    const leituras = n8n.status.mock.calls.length
    await act(async () => avisar(null))
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(n8n.status.mock.calls.length).toBe(leituras + 1)
  })

  it('instalação antiga, com os nós Code dentro do n8n: explica e só recria depois de confirmar', async () => {
    const n8n = ligar({ modo: 'local', estado: 'rodando', iniciaComComputador: true, runnersExternos: false })
    render(<N8nSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Separar os nós Code' }))
    expect(n8n.enableExternalRunners).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Recriar e separar' }))
    await waitFor(() => expect(n8n.enableExternalRunners).toHaveBeenCalledWith({ confirmed: true }))
    expect(await screen.findByText('Os nós Code agora rodam à parte.')).toBeTruthy()
  })

  it('instalação com runner externo não mostra o aviso', async () => {
    ligar({ modo: 'local', estado: 'rodando', iniciaComComputador: true, runnersExternos: true })
    render(<N8nSection />)
    expect(await screen.findByText('Rodando.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Separar os nós Code' })).toBeNull()
  })

  it('versão anterior à do app: avisa o que muda e só atualiza depois de confirmar', async () => {
    const n8n = ligar({ modo: 'local', estado: 'parado', versaoInstalada: '2.48.0', podeAtualizar: true })
    render(<N8nSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Atualizar o n8n' }))
    expect(screen.getByText(/nós antigos .* deixam de funcionar/)).toBeTruthy()
    expect(n8n.update).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Copiar os dados e atualizar' }))
    await waitFor(() => expect(n8n.update).toHaveBeenCalledWith({ confirmed: true }))
    expect(await screen.findByText('n8n atualizado.')).toBeTruthy()
  })

  it('MCP para os agentes: salva o token digitado e depois só oferece remover', async () => {
    const n8n = ligar({ modo: 'local', estado: 'rodando', iniciaComComputador: true, runnersExternos: true, mcp: { configurado: false, edicao: false } })
    render(<N8nSection />)
    fireEvent.change(await screen.findByLabelText('Token do MCP do n8n'), { target: { value: ' token-do-n8n ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar token' }))
    await waitFor(() => expect(n8n.setMcpToken).toHaveBeenCalledWith('token-do-n8n'))
    expect(await screen.findByText('Token salvo.')).toBeTruthy()
    cleanup()

    const salvo = ligar({ modo: 'local', estado: 'rodando', runnersExternos: false, mcp: { configurado: true, edicao: false } })
    render(<N8nSection />)
    expect(await screen.findByText('Token guardado neste computador.')).toBeTruthy()
    expect(screen.queryByLabelText('Token do MCP do n8n')).toBeNull()
    expect(screen.getByText(/depois de separar os nós Code/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remover token' }))
    await waitFor(() => expect(salvo.clearMcpToken).toHaveBeenCalled())
  })

  it('instância por URL: mostra o endereço e permite desconectar', async () => {
    const n8n = ligar({ modo: 'remoto', estado: 'rodando', url: 'https://n8n.exemplo.com' })
    render(<N8nSection />)
    expect(await screen.findByText(/https:\/\/n8n\.exemplo\.com/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Desconectar' }))
    await waitFor(() => expect(n8n.disconnect).toHaveBeenCalled())
  })
})

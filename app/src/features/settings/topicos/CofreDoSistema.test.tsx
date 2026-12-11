// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CofreDoSistemaSection } from './CofreDoSistema'

type Resumo = Awaited<ReturnType<NonNullable<NonNullable<typeof window.felixo>['vault']>['status']>>

function ligar(resumo: Resumo) {
  window.felixo = { vault: { status: async () => resumo } } as unknown as typeof window.felixo
}

afterEach(() => {
  cleanup()
  window.felixo = undefined
})

describe('estado do cofre no tópico Privacidade', () => {
  it('com a cópia desligada, diz onde as chaves ficam e onde a cópia existe', async () => {
    ligar({ copia: false })
    render(<CofreDoSistemaSection />)
    expect(await screen.findByText(/ficam só no arquivo do app, cifrado pelo sistema/)).toBeTruthy()
    expect(screen.getByText(/só no app instalado do Windows/)).toBeTruthy()
  })

  it('com a cópia no chaveiro, mostra quantas chaves de cada área foram copiadas', async () => {
    ligar({ copia: true, modo: 'nativo', disponivel: true, areas: { 'cli-accounts': 2, notion: 1, mcp: null, speech: 0 } })
    render(<CofreDoSistemaSection />)
    expect(await screen.findByText(/cópia no Gerenciador de Credenciais do Windows/)).toBeTruthy()
    expect(screen.getByText('Contas das CLIs: 2 chaves')).toBeTruthy()
    expect(screen.getByText('Notion: 1 chave')).toBeTruthy()
    expect(screen.getByText('Servidores MCP: não deu para contar')).toBeTruthy()
    expect(screen.getByText('Ditado: nenhuma')).toBeTruthy()
  })

  it('sem o chaveiro nesta abertura, avisa que nada foi copiado', async () => {
    ligar({ copia: true, modo: 'reserva', disponivel: true, areas: { notion: 0 } })
    render(<CofreDoSistemaSection />)
    expect(await screen.findByText(/não carregou nesta abertura/)).toBeTruthy()
    expect(screen.queryByText(/Notion:/)).toBeNull()
  })

  it('com o cofre sem responder, diz isso e que as chaves seguem no arquivo', async () => {
    ligar({ copia: true, modo: null, disponivel: false, areas: null, erro: 'VAULT_INDISPONIVEL' })
    render(<CofreDoSistemaSection />)
    expect(await screen.findByText(/não respondeu/)).toBeTruthy()
  })
})

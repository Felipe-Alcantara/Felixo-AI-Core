// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AgentPermissionsSection } from './AgentPermissionsSection'
import type { AgentKind, AgentPermissions } from '../../types'

const ACOES = ['canvas-escrever', 'pagina-agir']

/** O main de mentira: guarda e devolve como `agent-permissions.cjs`. */
function montar(liberadasDoClaude: string[] = [], persistente = true, antesDoClaude: string[] = [], aguardando = false) {
  let avisar: (lista: AgentPermissions) => void = () => {}
  const estado = new Map<AgentKind, string[]>([['claude', liberadasDoClaude], ['codex', []]])
  const listar = (): AgentPermissions => ({ acoes: ACOES, agentes: [...estado].map(([agente, liberadas]) => ({ agente, liberadas, antes: agente === 'claude' ? antesDoClaude : [] })), persistente, aguardando })
  const set = vi.fn(async ({ agente, acoes, liberar }: { agente: AgentKind; acoes: string[]; liberar: boolean }) => {
    const antes = (estado.get(agente) ?? []).filter((acao) => !acoes.includes(acao))
    estado.set(agente, liberar ? [...antes, ...acoes] : antes)
    return { ok: true, permissoes: listar() }
  })
  vi.stubGlobal('felixo', { agentPermissions: { list: async () => ({ ok: true, permissoes: listar() }), set, onChanged: (ouvir: (lista: AgentPermissions) => void) => { avisar = ouvir; return () => {} } } })
  const { container } = render(<AgentPermissionsSection />)
  const responderChaveiro = () => act(() => avisar({ ...listar(), aguardando: false }))
  const linha = (agente: AgentKind) => container.querySelector(`[data-agent-permissions="${agente}"] summary`)?.textContent
  return { set, linha, responderChaveiro }
}

describe('O que os agentes fazem sem perguntar', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('começa perguntando tudo e diz o que pergunta sempre', async () => {
    const { linha } = montar()
    await waitFor(() => expect(linha('claude')).toContain('Pergunta sempre'))
    expect(screen.queryByRole('button', { name: 'Voltar a perguntar tudo' })).toBeNull()
    expect(screen.getByText(/sempre pergunta antes de: digitar em campo de senha/)).toBeTruthy()
  })

  it('"Liberar tudo" vale só para aquele agente e se desfaz', async () => {
    const { set, linha } = montar()
    const tudo = await screen.findByRole('switch', { name: 'Liberar tudo: Claude', hidden: true })
    fireEvent.click(tudo)
    await waitFor(() => expect(linha('claude')).toContain('Tudo liberado'))
    expect(set).toHaveBeenLastCalledWith({ agente: 'claude', acoes: ACOES, liberar: true })
    expect(linha('codex')).toContain('Pergunta sempre')

    fireEvent.click(screen.getByRole('button', { name: 'Voltar a perguntar tudo' }))
    await waitFor(() => expect(linha('claude')).toContain('Pergunta sempre'))
  })

  it('desligar "Liberar tudo" tira só o que ele acrescentou à escolha de antes', async () => {
    const { set, linha } = montar(['canvas-escrever', 'pagina-agir', 'github-comando:trabalho'], true, ['canvas-escrever', 'github-comando:trabalho'])
    fireEvent.click(await screen.findByRole('switch', { name: 'Liberar tudo: Claude', hidden: true }))
    await waitFor(() => expect(linha('claude')).toContain('Liberado: 2'))
    expect(set).toHaveBeenLastCalledWith({ agente: 'claude', acoes: ['pagina-agir'], liberar: false })
  })

  it('mostra a conta do GitHub liberada pelo cartão e deixa tirar só ela', async () => {
    const { set, linha } = montar(['pagina-agir', 'github-comando:trabalho'])
    const conta = await screen.findByRole('switch', { name: 'Claude: Rodar git e gh com a conta do GitHub trabalho', hidden: true })
    expect(linha('claude')).toContain('Liberado: 2')
    fireEvent.click(conta)
    await waitFor(() => expect(linha('claude')).toContain('Liberado: 1'))
    expect(set).toHaveBeenLastCalledWith({ agente: 'claude', acoes: ['github-comando:trabalho'], liberar: false })
  })

  it('avisa quando a escolha não vai sobreviver a fechar o app', async () => {
    montar([], false)
    expect(await screen.findByText(/valem só até fechar o app/)).toBeTruthy()
  })

  it('enquanto o chaveiro pede a senha, diz que as escolhas continuam guardadas, e para de dizer com a resposta', async () => {
    const { responderChaveiro } = montar([], true, [], true)
    expect(await screen.findByText(/Suas escolhas continuam guardadas/)).toBeTruthy()
    responderChaveiro()
    expect(screen.queryByText(/Suas escolhas continuam guardadas/)).toBeNull()
  })
})

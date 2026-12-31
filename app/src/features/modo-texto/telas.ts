import { configuredAgentModel, providerIdentity } from '../shared/brand/provider-identity'
import type { AgentUsageBoard } from '../shared/agent-usage/agent-usage-live-store'
import { describeUsageBoard, type UsageMeter } from '../shared/agent-usage/usage-view'
import type { CliAccount } from '../shared/types/cli-accounts'
import type { CanvasProject } from '../canvas/hooks/useCanvasProjects'
import type { CanvasFlowNode } from '../canvas/hooks/useCanvasPersistence'
import { lerArgsDoAgente } from './args-do-agente'
import { activeWorktree } from '../canvas/services/worktree'
import type { TerminalSessionStoreApi } from '../canvas/terminal/terminal-session-api'
import type { MessageKey } from '../i18n/messages.pt-BR'
import { translate } from '../i18n/i18n-store'
import { descreverEstado, type EstadosLeves } from './estado-dos-agentes'
import { numerada, tabela, type Linha } from './linhas'
import type { ItemDeConfig } from './useConfigTexto'

export type DadosDaTela = {
  nodes: readonly CanvasFlowNode[]
  terminais: readonly CanvasFlowNode[]
  estados: EstadosLeves
  store: Pick<TerminalSessionStoreApi, 'getSnapshot'>
  projetos: readonly CanvasProject[]
  contas: readonly CliAccount[] | null
}

const titulo = (chave: MessageKey, total?: number): Linha => ({
  texto: total === undefined ? translate(chave) : `${translate(chave)} (${total})`,
  tom: 'titulo',
})
const fraco = (texto: string): Linha => ({ texto, tom: 'fraco' })
const VAZIA: Linha = { texto: '' }

export function nomeDoBloco(node: CanvasFlowNode): string {
  const { label, fileLabel, url } = node.data as { label?: string; fileLabel?: string; url?: string }
  return label?.trim() || fileLabel || url || tipoDoBloco(node)
}

const TIPOS: Record<string, MessageKey> = {
  terminal: 'texto.tipo.terminal', note: 'texto.tipo.nota', group: 'texto.tipo.grupo', file: 'texto.tipo.arquivo',
  webpage: 'texto.tipo.pagina', notionTasks: 'texto.tipo.notion', n8nExecutions: 'texto.tipo.n8n', drawing: 'texto.tipo.desenho',
  excalidrawDrawing: 'texto.tipo.desenho', diagram: 'texto.tipo.diagrama', 'cloud-session': 'texto.tipo.nuvem', 'claude-api': 'texto.tipo.conversa',
  'phone-session': 'texto.tipo.celular',
}

export function tipoDoBloco(node: CanvasFlowNode): string {
  const chave = TIPOS[node.type ?? '']
  return chave ? translate(chave) : (node.type ?? '')
}

const agenteDe = (node: CanvasFlowNode) =>
  [providerIdentity(node.data.command).label, configuredAgentModel(node.data.command, node.data.args)].filter(Boolean).join(' ')

function contaDe(node: CanvasFlowNode, contas: readonly CliAccount[] | null): string {
  const { accountId } = node.data
  if (!accountId) return translate('agentes.conta.loginSistema')
  return contas?.find((conta) => conta.id === accountId)?.label ?? translate('agentes.detalhes.contaSemNome')
}

const pastaCurta = (caminho?: string) => caminho?.split(/[\\/]/).filter(Boolean).at(-1) ?? '-'

export function telaDeAgentes({ terminais, estados, store, contas }: DadosDaTela): Linha[] {
  if (terminais.length === 0) return [titulo('texto.tela.agentes', 0), fraco(`  ${translate('texto.agente.nenhum')}`)]
  return [
    titulo('texto.tela.agentes', terminais.length),
    ...tabela(
      ['#', translate('texto.coluna.estado'), translate('texto.campo.nome'), translate('texto.campo.agente'), translate('texto.campo.conta'), translate('texto.campo.pasta')],
      terminais.map((node, indice) => [
        String(indice + 1),
        descreverEstado(store.getSnapshot(node.id), estados[node.id]),
        nomeDoBloco(node),
        agenteDe(node),
        contaDe(node, contas),
        pastaCurta(activeWorktree(node.data)?.repoRoot ?? node.data.cwd),
      ]),
    ),
    fraco(`  ${translate('texto.agente.dicaLista')}`),
  ]
}

export function telaDeBlocos({ nodes }: DadosDaTela): Linha[] {
  if (nodes.length === 0) return [titulo('texto.tela.blocos', 0), fraco(`  ${translate('texto.bloco.nenhum')}`)]
  const nomes = new Map(nodes.map((node) => [node.id, nomeDoBloco(node)]))
  return [
    titulo('texto.tela.blocos', nodes.length),
    ...tabela(
      ['#', translate('texto.coluna.tipo'), translate('texto.campo.nome'), translate('texto.tipo.grupo'), translate('texto.coluna.resumo')],
      nodes.map((node, indice) => [String(indice + 1), tipoDoBloco(node), nomeDoBloco(node), (node.parentId && nomes.get(node.parentId)) || '-', resumo(node) || '-']),
      40,
    ),
  ]
}

function resumo(node: CanvasFlowNode): string {
  const { text, url, filePath, fileName, cwd } = node.data as Record<string, unknown>
  return [text, url, filePath, fileName, cwd].find((valor): valor is string => typeof valor === 'string' && valor.trim() !== '') ?? ''
}

export function telaDeProjetos({ projetos }: DadosDaTela): Linha[] {
  if (projetos.length === 0) return [titulo('texto.tela.projetos', 0), fraco(`  ${translate('texto.projeto.nenhum')}`)]
  return [titulo('texto.tela.projetos', projetos.length), ...numerada(projetos.map((item) => ({ rotulo: item.name, detalhe: item.path })))]
}

export function telaDeContas({ contas }: DadosDaTela, falhou: boolean): Linha[] {
  if (contas === null) return [titulo('texto.tela.contas'), fraco(`  ${translate('texto.carregando')}`)]
  return [
    titulo('texto.tela.contas', contas.length),
    ...(falhou ? [{ texto: `  ${translate('texto.conta.falhaLer')}`, tom: 'aviso' } as const] : []),
    ...(contas.length === 0 && !falhou ? [fraco(`  ${translate('texto.conta.nenhuma')}`)] : numerada(contas.map((conta) => ({ rotulo: conta.label, detalhe: conta.providerId })))),
  ]
}

export function telaDeConfig(itens: readonly ItemDeConfig[]): Linha[] {
  return [
    titulo('texto.tela.config'),
    ...numerada(itens.map((item) => ({ rotulo: item.rotulo, detalhe: item.opcoes.find((opcao) => opcao.valor === item.atual)?.rotulo ?? item.atual }))),
    VAZIA,
    fraco(translate('texto.config.dica')),
  ]
}

const medidor = ({ name, text, when }: UsageMeter) => `${name}: ${text}${when ? ` (${when})` : ''}`

/** Quanto resta em cada conta, com as palavras do painel "Limites e uso". */
export function telaDeUso({ dashboard, loaded, refreshing, message, now }: Omit<AgentUsageBoard, 'sessions' | 'progress'>): Linha[] {
  const { tools, needsYou, notes } = describeUsageBoard(dashboard, now)
  const contas = [...tools.flatMap((ferramenta) => ferramenta.accounts), ...needsYou]
  return [
    titulo('texto.tela.uso', loaded ? contas.length : undefined),
    ...(contas.length > 0
      ? tabela(
          [translate('texto.campo.conta'), translate('texto.coluna.estado'), translate('texto.coluna.limites')],
          contas.map((conta) => [conta.fullName, conta.label, conta.meters.map(medidor).join(' · ') || conta.problem || '-']),
          100,
        )
      : [fraco(`  ${translate(loaded ? 'texto.uso.nenhuma' : 'texto.carregando')}`)]),
    ...notes.map((nota) => fraco(`  ${nota}`)),
    ...(refreshing ? [fraco(`  ${translate('texto.uso.atualizando')}`)] : []),
    ...(message ? [{ texto: `  ${message}`, tom: 'aviso' } as const] : []),
  ]
}

export function telaDeInicio(dados: DadosDaTela): Linha[] {
  const outros = dados.nodes.filter((node) => node.type !== 'terminal')
  const porTipo = new Map<string, number>()
  for (const node of outros) porTipo.set(tipoDoBloco(node), (porTipo.get(tipoDoBloco(node)) ?? 0) + 1)
  const lista = (itens: string[]) => fraco(`  ${itens.join(' · ') || '-'}`)
  return [
    ...telaDeAgentes(dados),
    VAZIA,
    titulo('texto.tela.outrosBlocos', outros.length),
    lista([...porTipo].map(([tipo, total]) => `${tipo}: ${total}`)),
    VAZIA,
    titulo('texto.tela.projetos', dados.projetos.length),
    lista(dados.projetos.map((item) => item.name)),
    VAZIA,
    titulo('texto.tela.contas', dados.contas?.length),
    lista((dados.contas ?? []).map((conta) => `${conta.label} (${conta.providerId})`)),
  ]
}

export function telaDoAgente(node: CanvasFlowNode, numero: number, { store, estados, contas }: DadosDaTela): Linha[] {
  const { data } = node
  const snapshot = store.getSnapshot(node.id)
  const { esforco, acessoTotal } = lerArgsDoAgente(data.args)
  const worktree = activeWorktree(data)
  const campos: [string, string | undefined][] = [
    [translate('texto.coluna.estado'), descreverEstado(snapshot, estados[node.id])],
    [translate('texto.campo.assunto'), snapshot?.subject ?? estados[node.id]?.assunto],
    [translate('texto.campo.agente'), agenteDe(node)],
    [translate('texto.campo.esforco'), esforco || undefined],
    [translate('texto.campo.acesso'), translate(acessoTotal ? 'texto.sim' : 'texto.nao')],
    [translate('texto.campo.conta'), contaDe(node, contas)],
    [translate('texto.campo.pasta'), data.cwd],
    [translate('texto.campo.worktree'), worktree?.branch],
    [translate('texto.campo.responsavel'), data.responsible],
    [translate('texto.campo.conversa'), translate(data.agentSession ? 'texto.sim' : 'texto.nao')],
    [translate('agentes.detalhes.argumentos'), data.args?.join(' ')],
  ]
  return [
    { texto: `#${numero} ${nomeDoBloco(node)}`, tom: 'titulo' },
    ...listaDeCampos(campos),
    ...(snapshot?.previewLines.length ? [VAZIA, fraco(translate('texto.agente.ultimasLinhas')), ...snapshot.previewLines.map((texto) => ({ texto: `  ${texto}` }))] : []),
    VAZIA,
    fraco(translate('texto.agente.dica', { n: numero })),
  ]
}

export function telaDoBloco(node: CanvasFlowNode, numero: number): Linha[] {
  const { text, url, filePath, fileName } = node.data as { text?: string; url?: string; filePath?: string; fileName?: string }
  return [
    { texto: `${translate('texto.bloco.titulo', { n: numero })} ${nomeDoBloco(node)}`, tom: 'titulo' },
    ...listaDeCampos([
      [translate('texto.coluna.tipo'), tipoDoBloco(node)],
      ['URL', url],
      [translate('texto.tipo.arquivo'), filePath ?? fileName],
    ]),
    ...(text ? [VAZIA, ...text.split('\n').map((texto) => ({ texto: `  ${texto}` }))] : []),
    VAZIA,
    fraco(translate(node.type === 'note' ? 'texto.bloco.dicaNota' : node.type === 'terminal' ? 'texto.bloco.dicaTerminal' : 'texto.bloco.dica', { n: numero })),
  ]
}

function listaDeCampos(campos: readonly (readonly [string, string | undefined])[]): Linha[] {
  const presentes = campos.filter((campo): campo is [string, string] => Boolean(campo[1]))
  const largura = Math.max(...presentes.map(([rotulo]) => rotulo.length))
  return presentes.map(([rotulo, valor]) => ({ texto: `  ${rotulo.padEnd(largura)}  ${valor}` }))
}

/** A lista de comandos. Cada linha do catálogo é `comando | o que faz`. */
export function telaDeAjuda(atalhos: { alternar: string; voltar: string }): Linha[] {
  const linhas = translate('texto.ajuda.lista', atalhos).split('\n').map((linha) => linha.split('|').map((parte) => parte.trim()))
  const largura = Math.max(...linhas.map(([comando, efeito]) => (efeito ? comando.length : 0)))
  return [
    titulo('texto.tela.ajuda'),
    ...linhas.map(([comando, efeito]): Linha => (efeito ? { texto: `  ${comando.padEnd(largura)}  ${efeito}` } : { texto: comando, tom: 'fraco' })),
  ]
}

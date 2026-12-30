import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { soltarAusentes } from '../canvas/components/janelas-encaixadas'
import { useCanvasNotifications } from '../canvas/hooks/useCanvasNotifications'
import { useCanvasProjects } from '../canvas/hooks/useCanvasProjects'
import type { CanvasFlowNode } from '../canvas/hooks/useCanvasPersistence'
import { removeAccountWithConfirmation } from '../canvas/services/account-removal'
import { isSchedulableAgent } from '../canvas/services/agent-schedule'
import { AGENTS } from '../canvas/services/agent-launch-options'
import { usePersistenceFailures } from '../canvas/services/canvas-persistence-status'
import { formatShortcutKeys } from '../canvas/services/canvas-shortcuts'
import { markCanvasNotificationsReadForNode } from '../canvas/terminal/canvas-notifications'
import { TerminalSessionProvider } from '../canvas/terminal/TerminalSessionProvider'
import { useTerminalSessions } from '../canvas/terminal/terminal-session-context'
import { openSettings } from '../settings/settings-events'
import { mensagemDeFalha } from '../shared/ipc/ipc-result'
import { useI18n } from '../i18n/useI18n'
import { ATALHO_VOLTAR, useAtalhoGlobal } from './atalhos'
import { escolherOpcao, lerComando, lerNumero, type Comando, type Tela } from './comandos'
import { ConversaTexto } from './ConversaTexto'
import { descreverEstado } from './estado-dos-agentes'
import { FormularioAgente, type FormularioAberto } from './FormularioAgente'
import { numerada, type Linha } from './linhas'
import { Linhas } from './LinhasDeTexto'
import { ATALHO_MODO_TEXTO, trocarModoInterface } from './modo-interface'
import { usePerguntas } from './perguntas'
import { linhasDaRetomada } from './retomada'
import {
  nomeDoBloco, telaDeAgentes, telaDeAjuda, telaDeBlocos, telaDeConfig, telaDeContas, telaDeInicio, telaDeProjetos, telaDoAgente, telaDoBloco,
  type DadosDaTela,
} from './telas'
import { TelaDeUso } from './TelaDeUso'
import { TerminalTexto } from './TerminalTexto'
import { useAgentesTexto } from './useAgentesTexto'
import { useConfigTexto } from './useConfigTexto'
import { useContas } from './useContas'

/** O que a área principal mostra: uma lista, um item, a conversa de um agente ou o formulário de agente novo. */
type Visao = { tela: Tela } | { conversa: string } | { bloco: string; comoAgente: boolean } | { novo: true }

const MAX_MENSAGENS = 6
const MAX_HISTORICO = 100

export function ModoTexto() {
  return (
    <TerminalSessionProvider>
      <Console />
    </TerminalSessionProvider>
  )
}

/**
 * O app em texto: uma tela que se atualiza sozinha, os últimos avisos e uma linha de comando.
 * Sem botão, ícone nem animação, e sem carregar o canvas (React Flow).
 */
function Console() {
  const { t } = useI18n()
  const store = useTerminalSessions()
  // Repinta quando um terminal aberto muda de estado.
  useSyncExternalStore(useCallback((aviso) => store.subscribeAll(aviso), [store]), () => store.getSnapshots())
  const { atual: pergunta, aviso: avisoDaPergunta, perguntas, responder, cancelar } = usePerguntas()
  const [visao, setVisao] = useState<Visao>({ tela: 'inicio' })
  const [mensagens, setMensagens] = useState<{ id: number; texto: string }[]>([])
  const proximaMensagem = useRef(0)
  const avisar = useCallback((texto: string) => {
    proximaMensagem.current += 1
    const id = proximaMensagem.current
    setMensagens((atuais) => [...atuais, { id, texto }].slice(-MAX_MENSAGENS))
  }, [])

  const agentes = useAgentesTexto(perguntas, avisar)
  const { nodes, terminais, aberto, voltar, retomada } = agentes
  // O mesmo histórico, som e aviso do sistema do canvas, com as mesmas preferências.
  const { acknowledgeNodeNotifications, markAllNotificationsRead, notificationHistory, setNotificationHistory } = useCanvasNotifications({
    hydrated: agentes.pronto, loadFailed: agentes.loadFailed, nodes, store,
  })
  const marcarVisto = useCallback((id: string) => {
    acknowledgeNodeNotifications(id)
    setNotificationHistory((atual) => markCanvasNotificationsReadForNode(atual, id))
  }, [acknowledgeNodeNotifications, setNotificationHistory])
  const { projects, addProjectFolder, removeProjectFolder } = useCanvasProjects()
  const { contas, falhou: contasFalharam, carregar: recarregarContas } = useContas()
  const configuracoes = useConfigTexto()
  const falhas = usePersistenceFailures()

  const [linha, setLinha] = useState('')
  const historico = useRef<string[]>([])
  const posicao = useRef(0)
  const entrada = useRef<HTMLInputElement>(null)
  const rolagem = useRef<HTMLDivElement>(null)
  const formulario = useRef<FormularioAberto>(null)
  const conversando = 'conversa' in visao ? terminais.find((node) => node.id === visao.conversa) : undefined
  const numeroDe = (id: string) => terminais.findIndex((node) => node.id === id) + 1
  const plataforma = window.felixo?.platform ?? 'linux'
  const teclas = { alternar: formatShortcutKeys(ATALHO_MODO_TEXTO, plataforma), voltar: formatShortcutKeys(ATALHO_VOLTAR, plataforma) }

  // Ao sair do terminal (ou entrar no modo) o teclado volta à linha de comando.
  useEffect(() => {
    if (!aberto) entrada.current?.focus()
  }, [aberto])
  useAtalhoGlobal(ATALHO_VOLTAR, () => {
    voltar()
    entrada.current?.focus()
  })
  useEffect(() => {
    // A conversa rola sozinha até o fim.
    if (!('conversa' in visao)) rolagem.current?.scrollTo({ top: 0 })
  }, [visao])
  // Aqui não há mesa: a janela de outro programa que estava encaixada volta para a pessoa.
  useEffect(() => soltarAusentes([]), [])
  // Arquivo que o sistema mandou abrir: fica guardado até o canvas voltar.
  useEffect(() => window.felixo?.fileOpen?.onOpened(() => avisar(t('texto.arquivoAberto'))), [avisar, t])

  const executar = async (comando: Comando): Promise<void> => {
    switch (comando.tipo) {
      case 'vazio': return
      case 'desconhecido': return avisar(t('texto.erro.desconhecido', { texto: comando.texto }))
      case 'falta-numero': return avisar(t('texto.erro.faltaNumero', { objeto: comando.objeto }))
      case 'tela': return setVisao({ tela: comando.tela })
      case 'grafico': return trocarModoInterface('grafico')
      case 'limpar':
        markAllNotificationsRead()
        return setMensagens([])
      case 'config-completas': return openSettings()
      case 'config': return mudarConfig(comando.alvo, comando.valor)
      case 'projeto-novo': {
        const ids = await addProjectFolder()
        if (ids.length > 0) avisar(t('texto.projeto.adicionado', { total: ids.length }))
        return setVisao({ tela: 'projetos' })
      }
      case 'projeto-remover': {
        const projeto = projects[comando.numero - 1]
        if (!projeto) return avisar(t('texto.erro.numero', { n: comando.numero }))
        if (!(await perguntas.confirmar(t('texto.projeto.confirmar', { nome: projeto.name })))) return
        return avisar(t((await removeProjectFolder(projeto.id)) ? 'texto.projeto.removido' : 'texto.projeto.falhou', { nome: projeto.name }))
      }
      case 'conta-nova': return criarConta(comando.provedor, comando.nome)
      case 'conta': return mudarConta(comando)
      default:
    }

    // Daqui em diante é sobre blocos: sem a leitura do disco, "vazio" não é verdade e nada pode ser mudado.
    if (agentes.loadFailed) return avisar(t('texto.erro.semLeitura'))
    if (!agentes.pronto) return avisar(t('texto.carregando'))
    if (comando.tipo === 'continuar' || comando.tipo === 'dispensar') {
      const semConversa = comando.tipo === 'dispensar' ? (retomada?.unlinked.length ?? 0) : 0
      if (!retomada || retomada.run || retomada.interrupted.length + semConversa === 0) {
        // Ninguém parou no meio, e as conversas já voltaram com os agentes: "continuar" leva até elas.
        const comConversa = comando.tipo === 'continuar' ? terminais.filter((node) => isSchedulableAgent(node.data.command, node.data.args)) : []
        if (comConversa.length === 1) return agirNoAgente(comConversa[0], { tipo: 'agente', numero: numeroDe(comConversa[0].id), acao: 'conversar', texto: '' })
        return avisar(t(comConversa.length > 1 ? 'texto.retomada.jaVoltaram' : 'texto.retomada.nada'))
      }
      return comando.tipo === 'continuar' ? retomada.resume() : retomada.dismiss()
    }
    if (comando.tipo === 'agente-novo') return setVisao({ novo: true })
    if (comando.tipo === 'nota-nova') {
      agentes.criarBloco('note', { text: comando.texto })
      avisar(t('texto.nota.criada'))
      return setVisao({ tela: 'blocos' })
    }
    const node = (comando.tipo === 'agente' ? terminais : nodes)[comando.numero - 1]
    if (!node) return avisar(t('texto.erro.numero', { n: comando.numero }))
    return comando.tipo === 'agente' ? agirNoAgente(node, comando) : agirNoBloco(node, comando)
  }

  const agirNoAgente = async (node: CanvasFlowNode, { acao, texto }: Extract<Comando, { tipo: 'agente' }>): Promise<void> => {
    const nome = nomeDoBloco(node)
    switch (acao) {
      case 'ver': return setVisao({ bloco: node.id, comoAgente: true })
      case 'abrir': return agentes.abrir(node)
      case 'conversar':
        // Num shell não há conversa: a mensagem seria executada como comando.
        if (!isSchedulableAgent(node.data.command, node.data.args)) return agentes.abrir(node)
        if (await agentes.garantir(node)) setVisao({ conversa: node.id })
        return
      case 'configurar': return agentes.configurar(node.id)
      case 'renomear': return renomear(node, texto)
      case 'dizer':
        await agentes.dizer(node, texto)
        return
      case 'reiniciar': return agentes.reiniciar(node)
      case 'parar': return agentes.parar(node, nome)
      case 'remover': return agentes.remover(node, nome)
      case 'esquecer': return agentes.esquecerConversa(node)
    }
  }

  const agirNoBloco = async (node: CanvasFlowNode, { acao, texto }: Extract<Comando, { tipo: 'bloco' }>): Promise<void> => {
    if (acao === 'renomear') return renomear(node, texto)
    if (acao === 'remover') return agentes.remover(node, nomeDoBloco(node))
    if (acao === 'escrever') {
      if (node.type !== 'note') return avisar(t('texto.bloco.soNota'))
      const novo = texto || (await perguntas.texto(t('texto.nota.texto')))
      if (!novo) return
      const antigo = (node.data as { text?: string }).text ?? ''
      // Uma linha nova no fim: o texto que já estava na nota nunca é trocado.
      agentes.mudarDados(node.id, () => ({ text: antigo ? `${antigo}\n${novo}` : novo }))
    }
    setVisao({ bloco: node.id, comoAgente: false })
  }

  const renomear = async (node: CanvasFlowNode, texto: string) => {
    const nome = texto || (await perguntas.texto(t('texto.campo.nome')))
    if (nome) agentes.renomear(node, nome)
  }

  const mudarConfig = async (alvo: string, valor: string) => {
    const numero = lerNumero(alvo)
    const item = numero !== null ? configuracoes[numero - 1] : configuracoes.find((opcao) => opcao.chave === alvo)
    if (!item) return avisar(t('texto.config.naoExiste', { nome: alvo }))
    let escolha: string | null
    if (valor) {
      const indice = escolherOpcao(valor, item.opcoes.map((opcao) => opcao.rotulo), item.opcoes.map((opcao) => opcao.valor))
      if (indice === null) return avisar(t('texto.pergunta.valorInvalido', { campo: item.rotulo, valor }))
      escolha = item.opcoes[indice].valor
    } else {
      escolha = await perguntas.escolher(item.rotulo, item.opcoes)
    }
    if (escolha === null) return
    const falha = await item.gravar(escolha)
    avisar(falha ?? t('texto.config.salva', { nome: item.rotulo }))
    setVisao({ tela: 'config' })
  }

  const criarConta = async (provedor: string, nomePedido: string) => {
    const provedores = AGENTS.map((item) => ({ valor: item.id, rotulo: item.label }))
    const indice = provedor ? escolherOpcao(provedor, provedores.map((item) => item.rotulo), provedores.map((item) => item.valor)) : null
    if (provedor && indice === null) return avisar(t('texto.pergunta.valorInvalido', { campo: t('texto.campo.agente'), valor: provedor }))
    const providerId = indice === null ? await perguntas.escolher(t('texto.campo.agente'), provedores) : provedores[indice].valor
    if (!providerId) return
    // Conta do Openia vive de uma chave: digitá-la aqui a deixaria à vista e no histórico.
    if (providerId === 'openia') return avisar(t('texto.conta.chaveNoDialogo'))
    const label = nomePedido || (await perguntas.texto(t('texto.campo.nome')))
    if (!label) return
    const criada = await window.felixo?.cliAccounts?.create({ providerId, label })
    avisar(criada?.ok ? t('texto.conta.criada', { nome: label }) : (criada?.message ?? t('agentes.conta.falhaCriar')))
    await recarregarContas()
    setVisao({ tela: 'contas' })
  }

  const mudarConta = async ({ numero, acao, texto }: Extract<Comando, { tipo: 'conta' }>) => {
    const conta = contas?.[numero - 1]
    const bridge = window.felixo?.cliAccounts
    if (!conta || !bridge) return avisar(t('texto.erro.numero', { n: numero }))
    if (acao === 'renomear') {
      const label = texto || (await perguntas.texto(t('texto.campo.nome')))
      if (!label) return
      const resultado = await bridge.rename({ accountId: conta.id, label })
      avisar(resultado.ok ? t('texto.conta.renomeada', { nome: label }) : (resultado.message ?? t('texto.conta.falhouRenomear')))
    } else {
      const resultado = await removeAccountWithConfirmation({ accountLabel: conta.label, remove: (options) => bridge.remove(conta.id, options), confirm: perguntas.confirmar })
      if (resultado.status === 'removed') avisar(t('texto.conta.removida', { nome: conta.label }))
      if (resultado.status === 'failed') avisar(resultado.message)
    }
    await recarregarContas()
  }

  const falhou = (error: unknown) => avisar(mensagemDeFalha(error, t('texto.erro.falhou')))

  /** Na conversa a linha é a mensagem. Sem texto, abre o terminal (é nele que se responde uma permissão). */
  const enviarNaConversa = async (node: CanvasFlowNode, digitado: string) => {
    if (!digitado.trim()) return agentes.abrir(node)
    // Não saiu: o texto volta para a linha, se a pessoa ainda não começou outro.
    if (!(await agentes.dizer(node, digitado.trim()))) setLinha((atual) => atual || digitado)
  }

  const enviar = () => {
    const digitado = linha
    setLinha('')
    if (pergunta) {
      responder(digitado)
      return
    }
    const comando = lerComando(digitado)
    // O aviso na tela manda digitar "continuar" ou "dispensar": dentro da conversa também vale para todos.
    const comAviso = retomada && !retomada.run && retomada.interrupted.length + retomada.unlinked.length > 0
    const respondeAoAviso = comAviso && (comando.tipo === 'continuar' || comando.tipo === 'dispensar')
    if (conversando && !respondeAoAviso) {
      enviarNaConversa(conversando, digitado).catch(falhou)
      return
    }
    if (digitado.trim()) {
      historico.current = [...historico.current.filter((item) => item !== digitado), digitado].slice(-MAX_HISTORICO)
      posicao.current = historico.current.length
      avisar(`> ${digitado.trim()}`)
    }
    if (formulario.current) return formulario.current.executar(digitado)
    executar(comando).catch(falhou)
  }

  const aoTeclar = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      enviar()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      if (pergunta) cancelar()
      else if (linha) setLinha('')
      else setVisao({ tela: 'inicio' })
    } else if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !pergunta && !conversando) {
      event.preventDefault()
      posicao.current = Math.min(historico.current.length, Math.max(0, posicao.current + (event.key === 'ArrowUp' ? -1 : 1)))
      setLinha(historico.current[posicao.current] ?? '')
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault()
      const caixa = rolagem.current
      caixa?.scrollBy({ top: (event.key === 'PageUp' ? -0.9 : 0.9) * caixa.clientHeight })
    }
  }

  const dados: DadosDaTela = { nodes, terminais, estados: agentes.estados, store, projetos: projects, contas }
  const mostrado = 'bloco' in visao ? nodes.find((node) => node.id === visao.bloco) : undefined
  const telaDe = (tela: Tela): Linha[] => {
    if (tela === 'ajuda') return telaDeAjuda(teclas)
    if (tela === 'contas') return telaDeContas(dados, contasFalharam)
    if (tela === 'projetos') return telaDeProjetos(dados)
    if (tela === 'config') return telaDeConfig(configuracoes)
    if (agentes.loadFailed) return [{ texto: t('texto.erro.semLeitura'), tom: 'aviso' }]
    if (!agentes.pronto) return [{ texto: t('texto.carregando'), tom: 'fraco' }]
    if (tela === 'agentes') return telaDeAgentes(dados)
    return tela === 'blocos' ? telaDeBlocos(dados) : telaDeInicio(dados)
  }
  const linhasDaTela = (): Linha[] => {
    if ('tela' in visao) return telaDe(visao.tela)
    // O item mostrado saiu: volta ao começo.
    if (!mostrado) return telaDe('inicio')
    return 'comoAgente' in visao && visao.comoAgente ? telaDoAgente(mostrado, numeroDe(mostrado.id), dados) : telaDoBloco(mostrado, nodes.indexOf(mostrado) + 1)
  }

  const vendo = aberto ?? conversando?.id
  const chamando = notificationHistory
    .filter((aviso) => aviso.readAt === null && aviso.nodeId !== vendo)
    .flatMap(({ nodeId, snapshot }) => {
      const n = numeroDe(nodeId)
      return n > 0 ? [`${n} ${nomeDoBloco(terminais[n - 1])} (${descreverEstado(snapshot, undefined)})`] : []
    })
  const fixas: Linha[] = [
    ...falhas.map((texto): Linha => ({ texto, tom: 'aviso' })),
    ...(retomada ? linhasDaRetomada(retomada) : []),
    ...(chamando.length > 0 ? [{ texto: t('texto.aviso.agentes', { lista: chamando.join(' · ') }), tom: 'aviso' } as const] : []),
  ]

  const terminalAberto = aberto ? nodes.find((node) => node.id === aberto) : undefined

  return (
    <main
      data-modo-texto
      aria-label={t('texto.titulo')}
      className="flex h-full flex-col bg-(--color-main-bg) font-mono text-[13px] leading-relaxed text-zinc-200"
      // Clicar no vazio devolve o teclado à linha de comando, sem atrapalhar quem seleciona texto.
      onClick={(event) => {
        if (!aberto && event.target !== entrada.current && !window.getSelection()?.toString()) entrada.current?.focus()
      }}
    >
      {terminalAberto ? (
        <TerminalTexto
          key={terminalAberto.id}
          id={terminalAberto.id}
          cabecalho={t('texto.terminal.cabecalho', { n: numeroDe(terminalAberto.id), nome: nomeDoBloco(terminalAberto), teclas: teclas.voltar })}
          aoComecar={agentes.registrarInicio}
          aoVer={marcarVisto}
        />
      ) : (
        <>
          {conversando ? (
            <ConversaTexto
              key={conversando.id}
              id={conversando.id}
              cabecalho={t('texto.conversa.cabecalho', {
                n: numeroDe(conversando.id), nome: nomeDoBloco(conversando), estado: descreverEstado(store.getSnapshot(conversando.id), agentes.estados[conversando.id]),
              })}
              providerId={conversando.data.providerId}
              comando={conversando.data.command}
              atividade={store.getSnapshot(conversando.id)?.activity}
              caixaRef={rolagem}
              aoVer={marcarVisto}
            />
          ) : (
            <div ref={rolagem} className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words px-3 pt-2" data-modo-texto-tela>
              <Linhas linhas={[{ texto: t('texto.cabecalho', teclas), tom: 'fraco' }, { texto: '' }]} />
              {'novo' in visao ? (
                <FormularioAgente
                  projetos={projects}
                  adicionarPasta={addProjectFolder}
                  perguntas={perguntas}
                  avisar={avisar}
                  aoCriar={agentes.criarAgente}
                  aoSair={() => setVisao({ tela: 'inicio' })}
                  ref={formulario}
                />
              ) : 'tela' in visao && visao.tela === 'uso' ? (
                <TelaDeUso />
              ) : (
                <Linhas linhas={linhasDaTela()} />
              )}
            </div>
          )}
          <div role="log" aria-live="polite" className="max-h-[45%] shrink-0 overflow-auto whitespace-pre-wrap break-words border-t border-white/10 px-3 pt-1" data-modo-texto-avisos>
            <Linhas linhas={fixas} />
            {!pergunta && mensagens.map((mensagem) => <div key={mensagem.id}>{mensagem.texto}</div>)}
            {pergunta && (
              <Linhas
                linhas={[
                  ...pergunta.titulo.split('\n').map((texto): Linha => ({ texto, tom: 'aviso' })),
                  ...(pergunta.tipo === 'escolher' ? numerada(pergunta.opcoes) : []),
                  { texto: t(`texto.pergunta.${pergunta.tipo}`), tom: 'fraco' },
                  ...(avisoDaPergunta ? [{ texto: avisoDaPergunta, tom: 'aviso' } as const] : []),
                ]}
              />
            )}
          </div>
          <label className="flex shrink-0 items-center gap-2 px-3 py-2">
            <span aria-hidden="true">{pergunta ? '?' : '>'}</span>
            <input
              ref={entrada}
              value={linha}
              onChange={(event) => setLinha(event.target.value)}
              onKeyDown={aoTeclar}
              aria-label={conversando && !pergunta ? t('texto.conversa.entrada', { nome: nomeDoBloco(conversando) }) : t('texto.entrada')}
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent text-(--f-core-white) outline-none"
              data-modo-texto-entrada
            />
          </label>
        </>
      )}
    </main>
  )
}

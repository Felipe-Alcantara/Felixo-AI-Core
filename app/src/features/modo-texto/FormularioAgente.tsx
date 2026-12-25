import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { useAgentConfig, type AgentConfig, type AgentConfigProject } from '../canvas/hooks/useAgentConfig'
import { useMcpServers } from '../canvas/hooks/useMcpServers'
import { CHAIN_ACCOUNT_VALUE, SHELL_AGENT_VALUE, type AgentConfigValue } from '../canvas/services/agent-launch-preferences'
import { modelOption } from '../canvas/services/agent-model-overlay'
import { receivesMcp } from '../canvas/services/agent-preset'
import { buildGithubChoiceOptions } from '../canvas/services/github-session-choice'
import type { NewTerminalOptions } from '../canvas/services/new-terminal-options'
import { needsLaunchStep } from '../canvas/services/preset-launch'
import { mensagemDeFalha } from '../shared/ipc/ipc-result'
import { useI18n } from '../i18n/useI18n'
import { escolherOpcao, normalizar } from './comandos'
import { numerada, type Linha } from './linhas'
import { Linhas } from './LinhasDeTexto'
import type { Opcao, Perguntas } from './perguntas'

type Campo = {
  chave: string
  rotulo: string
  detalhe: string
  /** `agora` lê a configuração do momento da resposta, não a de quando a pergunta abriu. */
  mudar: (direto: string, agora: () => AgentConfig) => Promise<void> | void
}

/** Quem recebe a linha digitada enquanto o formulário está aberto. */
export type FormularioAberto = { executar: (linha: string) => void }

type Props = {
  projetos: readonly AgentConfigProject[]
  adicionarPasta: () => Promise<string[]>
  perguntas: Perguntas
  avisar: (texto: string) => void
  aoCriar: (options: NewTerminalOptions) => Promise<void>
  aoSair: () => void
  ref: Ref<FormularioAberto>
}

const NOVA_PASTA = '@nova-pasta'

/**
 * `agente novo`: o mesmo formulário do menu Agente (`useAgentConfig`, com as mesmas preferências
 * lembradas), em lista numerada. O número (ou o nome) do campo o muda; "criar" abre o agente.
 */
export function FormularioAgente({ projetos, adicionarPasta, perguntas, avisar, aoCriar, aoSair, ref }: Props) {
  const { t } = useI18n()
  const config = useAgentConfig(projetos)
  const { servers } = useMcpServers()
  const criando = useRef(false)
  const configRef = useRef<AgentConfig>(config)
  useEffect(() => {
    configRef.current = config
  })

  const escolher = async (rotulo: string, opcoes: readonly Opcao[], direto: string): Promise<string | null> => {
    if (!direto) return perguntas.escolher(rotulo, opcoes)
    const indice = escolherOpcao(direto, opcoes.map((opcao) => opcao.rotulo), opcoes.map((opcao) => opcao.valor))
    if (indice === null) avisar(t('texto.pergunta.valorInvalido', { campo: rotulo, valor: direto }))
    return indice === null ? null : opcoes[indice].valor
  }
  const simNao = (valor: boolean) => t(valor ? 'texto.sim' : 'texto.nao')

  const agente = config.agent
  const terminalNativo = agente && !agente.isLauncher
  const opcoesDeModelo: Opcao[] = agente
    ? ['', ...agente.models, ...(config.model && !agente.models.includes(config.model) ? [config.model] : [])].map((id) => {
        const opcao = modelOption(agente, id)
        return { valor: opcao.value, rotulo: opcao.label, detalhe: opcao.description }
      })
    : []
  const github = config.githubSessions ? buildGithubChoiceOptions(config.githubSessions, config.githubSessionChoice) : []
  const contas: Opcao[] = [
    { valor: '', rotulo: t('agentes.conta.loginSistema') },
    ...(config.chainLaunchAvailable || config.accountId === CHAIN_ACCOUNT_VALUE ? [{ valor: CHAIN_ACCOUNT_VALUE, rotulo: t('agentes.conta.cadeia') }] : []),
    ...config.accounts.map((conta) => ({ valor: conta.id, rotulo: conta.label })),
  ]
  const rotuloDe = (opcoes: readonly Opcao[], valor: string) => opcoes.find((opcao) => opcao.valor === valor)?.rotulo ?? (valor || '-')

  const campos: Campo[] = [
    {
      chave: 'agente', rotulo: t('texto.campo.agente'), detalhe: agente?.label ?? t('agentes.nenhumShell'),
      mudar: async (direto, agora) => {
        const valor = await escolher(t('texto.campo.agente'), [
          { valor: SHELL_AGENT_VALUE, rotulo: t('agentes.nenhumShell') },
          ...config.agents.map((item) => ({ valor: item.id, rotulo: item.label })),
        ], direto)
        if (valor) agora().changeAgent(valor as AgentConfigValue)
      },
    },
    {
      chave: 'pasta', rotulo: t('texto.campo.pasta'), detalhe: projetos.find((item) => item.id === config.projectId)?.path ?? t('agentes.projeto.local'),
      mudar: async (direto, agora) => {
        const valor = await escolher(t('texto.campo.pasta'), [
          { valor: '', rotulo: t('agentes.projeto.local') },
          ...projetos.map((item) => ({ valor: item.id, rotulo: item.name, detalhe: item.path })),
          { valor: NOVA_PASTA, rotulo: t('agentes.projeto.adicionar') },
        ], direto)
        if (valor === null) return
        const novo = valor === NOVA_PASTA ? (await adicionarPasta())[0] : valor
        if (novo !== undefined) agora().setProjectId(novo)
      },
    },
  ]
  const alternar = (chave: string, rotulo: string, ligado: boolean, mudar: (valor: boolean) => void): Campo => ({
    chave, rotulo, detalhe: simNao(ligado), mudar: () => mudar(!ligado),
  })
  const texto = (chave: string, rotulo: string, valor: string, mudar: (agora: AgentConfig, valor: string) => void): Campo => ({
    chave, rotulo, detalhe: valor || '-',
    mudar: async (direto, agora) => {
      const novo = direto || (await perguntas.texto(rotulo))
      if (novo !== null) mudar(agora(), novo)
    },
  })

  if (agente) {
    campos.push({
      chave: 'conta', rotulo: t('texto.campo.conta'), detalhe: rotuloDe(contas, config.accountId),
      mudar: async (direto, agora) => {
        const valor = await escolher(t('texto.campo.conta'), contas, direto)
        if (valor !== null) agora().setAccountId(valor)
      },
    })
  }
  if (terminalNativo) {
    if (!agente.terminalOnly) {
      campos.push({
        chave: 'modelo', rotulo: t('texto.campo.modelo'), detalhe: rotuloDe(opcoesDeModelo, config.model),
        mudar: async (direto, agora) => {
          const valor = await escolher(t('texto.campo.modelo'), opcoesDeModelo, direto)
          if (valor !== null) agora().changeModel(valor)
        },
      })
    }
    if (config.effortLevels) {
      const niveis = [{ valor: '', rotulo: t('agentes.esforco.padrao') }, ...config.effortLevels.map((nivel) => ({ valor: nivel, rotulo: nivel }))]
      campos.push({
        chave: 'esforco', rotulo: t('texto.campo.esforco'), detalhe: rotuloDe(niveis, config.effort),
        mudar: async (direto, agora) => {
          const valor = await escolher(t('texto.campo.esforco'), niveis, direto)
          if (valor !== null) agora().setEffort(valor)
        },
      })
    }
    campos.push(alternar('acesso', t('texto.campo.acesso'), config.yolo, config.setYolo))
    if (config.fastSupported) campos.push(alternar('rapido', t('agentes.fast.titulo'), config.fast, config.setFast))
    if (config.remoteControlSupported) campos.push(alternar('remoto', t('agentes.remoto.titulo'), config.remoteControl, config.setRemoteControl))
    if (agente.id === 'claude') campos.push(alternar('vscode', t('agentes.vscode.titulo'), config.vsCodeBridge, config.setVsCodeBridge))
    if (receivesMcp(agente.id) && servers.length > 0) {
      campos.push({
        chave: 'mcp', rotulo: 'MCP', detalhe: servers.filter((item) => config.mcpIds.includes(item.id)).map((item) => item.nome).join(', ') || '-',
        mudar: async (direto, agora) => {
          const valor = await escolher(t('texto.novo.mcp'), servers.map((item) => ({ valor: item.id, rotulo: item.nome, detalhe: simNao(config.mcpIds.includes(item.id)) })), direto)
          if (valor) agora().setMcpIds((atuais) => (atuais.includes(valor) ? atuais.filter((id) => id !== valor) : [...atuais, valor]))
        },
      })
    }
    // Preset que pergunta entradas ou confere ferramentas antes de abrir ainda precisa do diálogo do canvas.
    const presets = config.presets.presets.filter((preset) => !needsLaunchStep(preset))
    campos.push({
      chave: 'preset', rotulo: t('texto.campo.preset'), detalhe: config.activePreset?.name ?? '-',
      mudar: async (direto, agora) => {
        const valor = await escolher(t('texto.campo.preset'), [
          { valor: '', rotulo: t('texto.novo.semPreset') },
          ...presets.map((preset) => ({ valor: preset.id, rotulo: preset.name, detalhe: preset.description })),
        ], direto)
        if (valor !== null) agora().applyPreset(presets.find((preset) => preset.id === valor) ?? null)
      },
    })
    campos.push(texto('contexto', t('texto.campo.contexto'), config.contextDraft, (agora, valor) => agora.setContextDraft(valor)))
    campos.push(texto('planejamento', t('texto.campo.planejamento'), config.planningFile, (agora, valor) => agora.setPlanningFile(valor)))
    if (config.worktree.info) campos.push(alternar('worktree', t('texto.campo.worktree'), config.worktree.enabled, config.worktree.setEnabled))
  } else if (agente) {
    const interfaces = config.openiaInterfaces.map((item) => ({ valor: item.key, rotulo: item.name, detalhe: item.description }))
    const modelos = [{ valor: '', rotulo: t('agentes.openia.padraoInterface') }, ...config.openiaModels.map((item) => ({ valor: item.id, rotulo: item.name, detalhe: item.vendor }))]
    campos.push({
      chave: 'interface', rotulo: 'Interface', detalhe: rotuloDe(interfaces, config.openiaInterfaceKey),
      mudar: async (direto, agora) => {
        const valor = await escolher('Interface', interfaces, direto)
        if (valor) agora().setOpeniaInterfaceKey(valor)
      },
    }, {
      chave: 'modelo', rotulo: t('texto.campo.modelo'), detalhe: rotuloDe(modelos, config.openiaModel),
      mudar: async (direto, agora) => {
        const valor = await escolher(t('texto.campo.modelo'), modelos, direto)
        if (valor !== null) agora().changeOpeniaModel(valor)
      },
    })
  }
  if (github.length > 0) {
    campos.push({
      chave: 'github', rotulo: 'GitHub', detalhe: github.find((item) => item.value === config.githubSessionChoice)?.label ?? '-',
      mudar: async (direto, agora) => {
        const valor = await escolher('GitHub', github.filter((item) => !item.disabled).map((item) => ({ valor: item.value, rotulo: item.label, detalhe: item.description })), direto)
        if (valor !== null) agora().setGithubSessionChoice(valor)
      },
    })
  }
  campos.push(texto('nome', t('texto.campo.nome'), config.name, (agora, valor) => agora.setName(valor)))
  campos.push(texto('responsavel', t('texto.campo.responsavel'), config.responsible, (agora, valor) => agora.setResponsible(valor.slice(0, 60))))

  const criar = async () => {
    if (criando.current) return
    if (config.isClaudeApi) return avisar(t('texto.novo.contaPorChave'))
    if (config.accountSelectionIssue) return avisar(config.accountSelectionIssue.message)
    criando.current = true
    avisar(t('texto.novo.criando'))
    try {
      // Recusa (modelo fora da conta, chave do Openia, cadeia): o motivo aparece no próprio formulário.
      if (!(await config.prepareForLaunch())) return avisar(t('texto.novo.naoAbriu'))
      const options = config.buildOptions()
      config.savePreferences()
      aoSair()
      await aoCriar(options)
    } catch (error) {
      avisar(mensagemDeFalha(error, t('agentes.menu.falhaPreparar')))
    } finally {
      criando.current = false
    }
  }

  const receber = (linha: string) => {
    // O nome do campo pode ter mais de uma palavra ("acesso total", "contexto inicial …").
    const inteiro = campos.find((campo) => campo.rotulo.includes(' ') && normalizar(linha).startsWith(normalizar(campo.rotulo)))
    const [primeira, ...resto] = inteiro ? [inteiro.chave, linha.trim().slice(inteiro.rotulo.length)] : linha.trim().split(/\s+/)
    const palavra = normalizar(primeira ?? '')
    if (!palavra) return
    if (/^(criar|abrir|ok|create|open)$/.test(palavra)) return void criar()
    if (/^(cancelar|sair|voltar|cancel|quit|back)$/.test(palavra)) return aoSair()
    if (config.modelOffer && /^(usar|use)$/.test(palavra)) return config.acceptModelOffer()
    if (config.modelOffer && /^(manter|keep)$/.test(palavra)) return config.keepModel()
    const indice = escolherOpcao(palavra, campos.map((campo) => campo.rotulo), campos.map((campo) => campo.chave))
    if (indice === null) return avisar(t('texto.novo.campoInvalido', { valor: primeira }))
    void campos[indice].mudar(resto.join(' ').trim(), () => configRef.current)
  }
  useImperativeHandle(ref, () => ({ executar: receber }))

  const avisos: (string | null | undefined)[] = [
    config.accountSelectionIssue?.message,
    config.isClaudeApi ? t('texto.novo.contaPorChave') : null,
    config.modelOffer && t('texto.novo.modeloSaiu', { modelo: config.modelOffer.model, novo: config.modelOffer.suggestionLabel }),
    config.chainLaunchError,
    config.accountId === CHAIN_ACCOUNT_VALUE && config.chainPreview?.status === 'ready' ? t('agentes.conta.cadeiaPronta', { resumo: config.chainPreview.summary }) : null,
    config.agentValue === 'openia' ? config.openiaError : null,
    config.worktree.enabled ? config.worktree.info?.warning : null,
    agente?.note,
  ]
  const linhas: Linha[] = [
    { texto: t('texto.novo.titulo'), tom: 'titulo' },
    ...numerada(campos),
    { texto: '' },
    ...avisos.flatMap((aviso): Linha[] => (aviso ? [{ texto: aviso, tom: 'aviso' }] : [])),
    { texto: t('texto.novo.dica'), tom: 'fraco' },
  ]
  return <Linhas linhas={linhas} />
}

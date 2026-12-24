import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react'
import {
  isClaudeApiKeyAccount,
  type CliAccount,
  type CliAccountAuthKind,
} from '../../shared/types/cli-accounts'
import {
  buildAgentArgs,
  describeLaunch,
  getAgent,
  getEffortLevels,
  isEffortValidForModel,
  supportsFastMode,
  type AgentDefinition,
  type EffortLevel,
} from '../services/agent-launch-options'
import { useWorktreeChoice } from './useWorktreeChoice'
import { usableFolders, type AgentFolder } from '../services/agent-folders'
import {
  CHAIN_ACCOUNT_VALUE,
  CLOUD_AGENT_VALUE,
  providerIdOf,
  readAgentLaunchPreferences,
  rememberProviderAccount,
  saveAgentLaunchPreferences,
  SHELL_AGENT_VALUE,
  type AgentConfigValue,
} from '../services/agent-launch-preferences'
import { loadAgentsFullAccess, onAgentsFullAccessChanged } from '../services/agents-full-access-preference'
import { useAccountChain } from './useAccountChain'
import {
  confirmChainLaunch,
  getAccountChainBridge,
  discardChainPreview,
  previewChainLaunch,
  type ChainLaunchPreview,
  type ChainLaunchTicket,
} from '../services/account-chain-client'
import type { AccountChainProviderId } from '../../shared/types/account-chain'
import { readAccountModelEntry, useAgentModelCatalog } from './useAgentModelCatalog'
import { describeAccountListStatus, describeModelListStatus, modelSwitchOffer, modelUpgrade, type ModelSwitchOffer } from '../services/agent-model-overlay'
import { changePresetModel } from '../services/agent-preset-editor'
import { useAgentPresets } from './useAgentPresets'
import { useGithubSessions } from './useGithubSessions'
import {
  GITHUB_DEFAULT_CHOICE,
  describeGithubChoice,
  normalizeGithubChoice,
} from '../services/github-session-choice'
import { receivesMcp, type AgentPreset, type AgentPresetAgentId } from '../services/agent-preset'
import { canLaunch, createDraft } from '../services/cloud-session-state'
import type {
  NewClaudeApiOptions,
  NewCloudSessionOptions,
  NewTerminalOptions,
} from '../services/new-terminal-options'
import {
  removeAccountWithConfirmation,
  type AccountRemovalOutcome,
} from '../services/account-removal'
import {
  buildOpeniaRunArgs,
  normalizeOpeniaInterfaces,
  normalizeOpeniaModels,
  type OpeniaInterfaceDefinition,
  type OpeniaModel,
} from '../services/openia-launch-config'
import {
  resolveOpeniaKeyStatus,
  describeAccountSelectionIssue,
  describeChainSelectionIssue,
  resolveIssueAfterExplicitChoice,
  selectAccountFromList,
  selectionAfterAccountRemoved,
  shouldApplyAccountListResult,
  type AccountListing,
  type AccountSelectionIssue,
} from '../services/agent-account-selection'
import { needsLaunchStep, presetAllowsYolo } from '../services/preset-launch'
import { translate } from '../../i18n/i18n-store'

export type AgentConfigProject = { id: string; name: string; path: string }

type UseAgentConfigOptions = {
  /** Persiste alterações enquanto o formulário é preenchido. */
  persistPreferences?: boolean
}

/** Sentinel do select de projeto que dispara o seletor de pasta. */
export const ADD_FOLDER_VALUE = '__add_folder__'

type OpeniaLoadResult = {
  interfaces: OpeniaInterfaceDefinition[]
  models: OpeniaModel[]
}

/**
 * Estado de "como abrir um agente": qual CLI, modelo, esforço, projeto, nome.
 *
 * Vive num hook, e não dentro do menu da toolbar, porque a mesma configuração
 * é pedida em dois lugares — abrir um agente novo e passar responsabilidade
 * para outro agente. Enquanto isso morava só no `TerminalMenu`, o segundo caso
 * não tinha como oferecer as mesmas opções sem copiar o formulário inteiro.
 */
export function useAgentConfig(
  projects: readonly AgentConfigProject[],
  { persistPreferences = true }: UseAgentConfigOptions = {},
) {
  const [inicial] = useState(readAgentLaunchPreferences)
  const [agentValue, setAgentValue] = useState<AgentConfigValue>(inicial.agentValue)
  // Contas com login próprio do provedor escolhido. Vazio = só o login do
  // sistema, que continua sendo o padrão.
  const accountIdRef = useRef(inicial.accountId)
  const [accountId, setAccountIdState] = useState(inicial.accountId)
  // Conta lembrada de cada provedor, lida uma vez na montagem e atualizada a
  // cada gravação: trocar de agente devolve a conta daquele provedor. Em ref
  // para o efeito da lista não reagir a ela.
  const contasSalvasRef = useRef(inicial.accountByProvider ?? {})
  // Provedor cuja seleção de conta já foi decidida (pela lista ou pela pessoa).
  // Até a lista do provedor novo chegar o campo fica vazio, e esse vazio não
  // pode ser gravado como "Login do sistema" por cima da conta lembrada.
  const contaDecididaRef = useRef('')
  const [accounts, setAccounts] = useState<CliAccount[]>([])
  // Conta que não pode abrir (lista ilegível ou conta salva que sumiu). Com
  // ele a abertura fica bloqueada até uma escolha explícita ou uma nova carga.
  const [accountSelectionIssue, setAccountSelectionIssueState] =
    useState<AccountSelectionIssue | null>(null)
  const accountSelectionIssueRef = useRef<AccountSelectionIssue | null>(null)
  // Sessão do GitHub do terminal: 'default' (a global), 'system' ou o id da sessão.
  const [githubSessionChoice, setGithubSessionChoice] = useState(() => normalizeGithubChoice(inicial.githubSessionChoice))
  const [githubSessionNotice, setGithubSessionNotice] = useState('')
  const { snapshot: githubSnapshot, reload: reloadGithubSessions } = useGithubSessions()
  const [model, setModel] = useState(inicial.model)
  const [effort, setEffort] = useState(inicial.effort)
  // Bloco novo nasce com a preferência "Agentes nascem com acesso total" (D4).
  const [yolo, setYolo] = useState(() => loadAgentsFullAccess())
  const [fast, setFast] = useState(inicial.fast)
  // Só vale para o Claude e nunca é lembrado: expõe o agente na conta claude.ai, então liga-se bloco a bloco.
  const [remoteControl, setRemoteControl] = useState(false)
  // Ponte com o VS Code, só do Claude. Desligada por padrão e nunca lembrada: a seleção do editor vai junto.
  const [vsCodeBridge, setVsCodeBridge] = useState(false)
  // Pastas extras do agente. Não são lembradas entre aberturas, só vêm de um preset: o padrão é nenhuma.
  const [folders, setFolders] = useState<AgentFolder[]>([])
  // Preset aplicado + o contexto editável do agente. O contexto é um rascunho
  // próprio (não o do preset): dá para ajustá-lo antes de abrir e salvar o
  // resultado como um preset novo.
  const agentPresets = useAgentPresets()
  const [activePreset, setActivePreset] = useState<AgentPreset | null>(null)
  // O formulário da barra lateral não remonta: o padrão mudado nas Configurações vale já no próximo agente.
  // Com preset aplicado, o acesso total é o dele.
  useEffect(
    () => onAgentsFullAccessChanged((padrao) => { if (!activePreset) setYolo(padrao) }),
    [activePreset],
  )
  // "X não está mais nesta conta — usar Y?": vale só para a conta e o modelo em que foi feita.
  const [ofertaDeTroca, setOfertaDeTroca] = useState<{ chave: string; offer: ModelSwitchOffer } | null>(null)
  /** Conta + modelo que a pessoa decidiu manter mesmo fora da lista. */
  const manterModeloRef = useRef('')
  const [contextDraft, setContextDraft] = useState('')
  // MCPs do registro para este agente; o preset preenche, a pessoa ajusta.
  const [mcpIds, setMcpIds] = useState<string[]>([])
  const [projectId, setProjectId] = useState(inicial.projectId)
  const [planningFile, setPlanningFile] = useState(inicial.planningFile)
  const [name, setName] = useState('')
  const worktree = useWorktreeChoice(
    projects.find((item) => item.id === projectId)?.path,
    name.trim() || agentValue,
  )
  const isolate = worktree.isolate
  // Quem responde por este agente no resumo do dia; vazio = sem responsável.
  const [responsible, setResponsible] = useState('')
  const [openiaInterfaceKey, setOpeniaInterfaceKeyState] = useState(inicial.openiaInterface)
  const [openiaModel, setOpeniaModelState] = useState(inicial.openiaModel)
  const [openiaInterfaces, setOpeniaInterfaces] = useState<OpeniaInterfaceDefinition[]>([])
  const [openiaModels, setOpeniaModels] = useState<OpeniaModel[]>([])
  const [openiaKeyDraft, setOpeniaKeyDraft] = useState('')
  const [openiaKeyConfigured, setOpeniaKeyConfiguredState] = useState(false)
  const [openiaLoading, setOpeniaLoading] = useState(false)
  const [openiaSaving, setOpeniaSaving] = useState(false)
  const [openiaError, setOpeniaError] = useState<string | undefined>()
  const openiaInterfaceRef = useRef(inicial.openiaInterface)
  const openiaModelRef = useRef(inicial.openiaModel)
  const openiaKeyConfiguredRef = useRef(false)
  const openiaLoadRef = useRef<Promise<OpeniaLoadResult> | null>(null)
  const accountListRequestRef = useRef(0)
  const openiaKeyStatusRequestRef = useRef(0)

  // Tarefa do agente na nuvem. Não é gravada: é texto de um uso só.
  const [cloudTask, setCloudTask] = useState('')
  // A nuvem exige uma pasta: sem projeto escolhido vale o primeiro da lista.
  const cloudProjectId = projectId || projects[0]?.id || ''
  const cloudProject = projects.find((item) => item.id === cloudProjectId)
  // O botão do menu só habilita quando o cartão aceitaria disparar: a regra é a do cartão.
  const cloudReady = canLaunch(createDraft({ cwd: cloudProject?.path ?? '', task: cloudTask }))

  // Modelos que as CLIs oferecem agora; cai na lista fixa se a descoberta não
  // trouxer nada, para o formulário nunca aparecer sem opções.
  // Com a conta escolhida, a lista é a daquela conta; a cadeia não é uma conta só e fica com a global.
  const { agents, refreshing, refresh, agentStatus, refreshError, accountListAt } = useAgentModelCatalog(
    accountId === CHAIN_ACCOUNT_VALUE ? null : { providerId: agentValue, accountId },
  )
  const agent: AgentDefinition | undefined =
    agentValue === SHELL_AGENT_VALUE || agentValue === CLOUD_AGENT_VALUE
      ? undefined
      : (agents.find((item) => item.id === agentValue) ?? getAgent(agentValue))
  const effortLevels = agent ? getEffortLevels(agent, model) : null
  const fastSupported = supportsFastMode(agent, model)

  const setOpeniaInterfaceKey = useCallback((value: string) => {
    openiaInterfaceRef.current = value
    setOpeniaInterfaceKeyState(value)
  }, [])

  const changeOpeniaModel = useCallback((value: string) => {
    openiaModelRef.current = value
    setOpeniaModelState(value)
  }, [])

  const loadOpenia = useCallback((refreshModels = false): Promise<OpeniaLoadResult> => {
    const bridge = window.felixo?.openia
    if (!bridge) {
      const result = Promise.resolve({ interfaces: [], models: [] })
      setOpeniaError(translate('agentes.openia.semIntegracao'))
      return result
    }
    if (openiaLoadRef.current && !refreshModels) {
      return openiaLoadRef.current
    }

    setOpeniaLoading(true)
    const request = Promise.allSettled([
      bridge.listInterfaces(),
      bridge.listModels({ refresh: refreshModels }),
    ]).then(([interfacesResult, modelsResult]) => {
      const errors: string[] = []
      const interfaces = interfacesResult.status === 'fulfilled' && interfacesResult.value.ok
        ? normalizeOpeniaInterfaces(interfacesResult.value.interfaces)
        : []
      const models = modelsResult.status === 'fulfilled' && modelsResult.value.ok
        ? normalizeOpeniaModels(modelsResult.value.models)
        : []

      if (interfaces.length > 0) {
        setOpeniaInterfaces(interfaces)
        setOpeniaInterfaceKeyState((current) => {
          const next = interfaces.some((item) => item.key === current)
            ? current
            : interfaces[0].key
          openiaInterfaceRef.current = next
          return next
        })
      } else {
        errors.push(
          interfacesResult.status === 'fulfilled'
            ? interfacesResult.value.message ?? translate('agentes.openia.semInterfaces')
            : translate('agentes.openia.falhaInterfaces'),
        )
      }

      if (models.length > 0) {
        setOpeniaModels(models)
        setOpeniaModelState((current) => {
          const next = models.some((item) => item.id === current) ? current : ''
          openiaModelRef.current = next
          return next
        })
      } else if (modelsResult.status === 'fulfilled' && !modelsResult.value.ok) {
        errors.push(modelsResult.value.message ?? translate('agentes.openia.falhaModelos'))
      }

      setOpeniaError(errors.length > 0 ? errors.join(' ') : undefined)
      return { interfaces, models }
    }).finally(() => {
      setOpeniaLoading(false)
      if (openiaLoadRef.current === request) {
        openiaLoadRef.current = null
      }
    })
    openiaLoadRef.current = request
    return request
  }, [])

  useEffect(() => {
    if (agentValue !== 'openia') return undefined

    // A consulta externa é iniciada depois do commit do formulário; além de
    // evitar uma renderização em cascata no effect, isso deixa o clique imediato
    // em "Agente" usar a mesma promessa via prepareForLaunch.
    const timer = window.setTimeout(() => {
      void loadOpenia()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [agentValue, loadOpenia])

  const providerId = providerIdOf(agentValue)
  const providerIdRef = useRef(providerId)

  useEffect(() => {
    providerIdRef.current = providerId
  }, [providerId])

  // "Automática (cadeia)": o main escolhe a conta e a abertura confirma. A
  // prévia é pedida uma vez por provedor (e de novo depois de cada abertura
  // ou recusa); cada pedido cria uma proposta `launch` no main, descartada
  // quando sai da tela sem virar abertura nem item da fila.
  const { snapshot: chainSnapshot } = useAccountChain()
  const chainState = chainSnapshot.state
  const chainEnabled = chainState?.settings.enabled === true
  const providerHasChainCheck = Boolean(
    providerId &&
      chainState?.members.some((member) => member.providerId === providerId && !member.locked),
  )
  const chainLaunchAvailable = chainEnabled && providerHasChainCheck
  const isChainSelection = accountId === CHAIN_ACCOUNT_VALUE
  const [chainPreviewNonce, setChainPreviewNonce] = useState(0)
  const chainPreviewKey = `${providerId}:${chainPreviewNonce}`
  const [chainPreviewEntry, setChainPreviewEntry] = useState<{
    key: string
    preview: ChainLaunchPreview
  } | null>(null)
  const chainPreview =
    chainPreviewEntry && chainPreviewEntry.key === chainPreviewKey ? chainPreviewEntry.preview : null
  const [chainLaunchError, setChainLaunchError] = useState<string | undefined>()
  const chainLaunchRef = useRef<ChainLaunchTicket | null>(null)
  // Prévias que viraram abertura ou item da fila: sair da tela não as descarta.
  const keptChainPreviewsRef = useRef(new Set<string>())

  useEffect(() => {
    if (!isChainSelection || !chainLaunchAvailable || !providerId) return
    let cancelled = false
    void previewChainLaunch(getAccountChainBridge(), providerId as AccountChainProviderId).then(
      (preview) => {
        if (!cancelled) setChainPreviewEntry({ key: chainPreviewKey, preview })
        // Chegou depois de a pessoa mudar de provedor ou de conta: ninguém vai vê-la.
        else if (preview.status === 'ready') void discardChainPreview(getAccountChainBridge(), preview.proposal.id)
      },
    )
    return () => {
      cancelled = true
    }
  }, [chainLaunchAvailable, chainPreviewKey, isChainSelection, providerId])

  // A prévia que sai da tela (outro provedor, outra conta, prévia nova ou o
  // configurador desmontado, como o Handoff fechado) é descartada no main, em
  // vez de ficar aberta 30 min e ocupar o registro de trocas.
  const heldChainProposalId =
    isChainSelection && chainPreview?.status === 'ready' ? chainPreview.proposal.id : null
  useEffect(() => {
    if (!heldChainProposalId) return
    const kept = keptChainPreviewsRef.current
    return () => {
      // Voltar a "Automática (cadeia)" pede outra prévia, em vez de mostrar a descartada.
      setChainPreviewEntry((current) =>
        current?.preview.status === 'ready' && current.preview.proposal.id === heldChainProposalId ? null : current,
      )
      if (kept.delete(heldChainProposalId)) return
      void discardChainPreview(getAccountChainBridge(), heldChainProposalId)
    }
  }, [heldChainProposalId])

  // Escolha de sessão do GitHub que não vale (saiu ou foi removida) bloqueia a abertura com
  // motivo; nunca cai na global em silêncio. A nuvem não abre PTY, então não usa a sessão.
  const githubIssueMessage =
    githubSnapshot && agentValue !== CLOUD_AGENT_VALUE ? describeGithubChoice(githubSessionChoice, githubSnapshot).issue : null
  const githubSelectionIssue: AccountSelectionIssue | null = githubIssueMessage
    ? { status: 'github-blocked', message: githubIssueMessage }
    : null

  const chainSelectionIssue = describeChainSelectionIssue(accountId, {
    chainStatus: chainSnapshot.status,
    enabled: chainEnabled,
    providerHasLoginCheck: providerHasChainCheck,
    preview: chainPreview
      ? chainPreview.status === 'ready'
        ? { status: 'ready' }
        : chainPreview
      : { status: 'pending' },
  })

  /** `keepCurrent`: a prévia atual foi para a fila, que a confirma ao iniciar. */
  const refreshChainPreview = useCallback(
    ({ keepCurrent = false }: { keepCurrent?: boolean } = {}) => {
      if (keepCurrent && chainPreview?.status === 'ready') keptChainPreviewsRef.current.add(chainPreview.proposal.id)
      setChainLaunchError(undefined)
      setChainPreviewNonce((value) => value + 1)
    },
    [chainPreview],
  )

  /** Abrir com "Automática (cadeia)" é a confirmação: `confirm` e ticket. */
  const confirmarCadeia = useCallback(async (): Promise<boolean> => {
    chainLaunchRef.current = null
    setChainLaunchError(undefined)
    if (chainSelectionIssue) return false
    if (!chainPreview || chainPreview.status !== 'ready') {
      setChainLaunchError(translate('agentes.conta.cadeiaAindaEscolhendo'))
      return false
    }
    const result = await confirmChainLaunch(getAccountChainBridge(), chainPreview.proposal)
    if (result.ok) {
      keptChainPreviewsRef.current.add(chainPreview.proposal.id)
      chainLaunchRef.current = result.launch
      return true
    }
    setChainLaunchError(result.message)
    if (result.preview) {
      setChainPreviewEntry({ key: chainPreviewKey, preview: result.preview })
    } else {
      setChainPreviewNonce((value) => value + 1)
    }
    return false
  }, [chainPreview, chainPreviewKey, chainSelectionIssue])

  /**
   * Fila do botão Agente: a conta da cadeia tem de estar mostrada, mas a
   * confirmação fica para "Iniciar fila" — o ticket venceria em 2 min na fila.
   */
  const cadeiaProntaParaFila = useCallback((): boolean => {
    setChainLaunchError(undefined)
    if (chainSelectionIssue) return false
    if (!chainPreview || chainPreview.status !== 'ready') {
      setChainLaunchError(translate('agentes.conta.cadeiaAindaEscolhendo'))
      return false
    }
    return true
  }, [chainPreview, chainSelectionIssue])

  const setAccountSelectionIssue = useCallback((issue: AccountSelectionIssue | null) => {
    accountSelectionIssueRef.current = issue
    setAccountSelectionIssueState(issue)
  }, [])

  /**
   * Escolha explícita da conta (o campo, criar ou remover conta). Só ela
   * resolve o aviso de conta ausente; a carga da lista usa
   * `aplicarListagem`, que nunca troca a seleção para o login do sistema.
   */
  const setAccountId = useCallback(
    (value: SetStateAction<string>) => {
      // A seleção do campo e o clique em abrir podem acontecer em eventos
      // consecutivos antes de a renderização que contém o novo state. O ref
      // evita que esse intervalo use a conta anterior, e é a base da forma
      // funcional porque acompanha toda escrita no state.
      const proxima = typeof value === 'function' ? value(accountIdRef.current) : value
      accountIdRef.current = proxima
      contaDecididaRef.current = providerIdRef.current
      setAccountIdState(proxima)
      setAccountSelectionIssue(
        resolveIssueAfterExplicitChoice(accountSelectionIssueRef.current, proxima),
      )
    },
    [setAccountSelectionIssue],
  )

  /**
   * Aplica a listagem ao campo. Lista ilegível mantém a seleção; conta que
   * sumiu continua escolhida (o campo mostra "Selecionar…"). Nos dois casos o
   * aviso bloqueia a abertura: nunca cai no login do sistema em silêncio, e
   * como a seleção não muda, a preferência salva também não vira ''.
   */
  const aplicarListagem = useCallback(
    (provedor: string, listing: AccountListing) => {
      if (listing.ok) {
        setAccounts([...listing.accounts])
      }
      const salva = contasSalvasRef.current[provedor]
      const selection = selectAccountFromList(listing, accountIdRef.current, salva?.accountId ?? '')
      accountIdRef.current = selection.accountId
      contaDecididaRef.current = provedor
      setAccountIdState(selection.accountId)
      setAccountSelectionIssue(
        describeAccountSelectionIssue(
          selection,
          salva && selection.accountId === salva.accountId ? (salva.accountLabel ?? '') : '',
        ),
      )
    },
    [setAccountSelectionIssue],
  )

  /** Lista as contas do provedor; só a resposta mais recente do provedor atual vale. */
  const listarContasDoProvedor = useCallback(
    (provedor: string) => {
      const requestId = ++accountListRequestRef.current
      const bridge = window.felixo?.cliAccounts
      // Sem a ponte (versão sem contas) nada muda, como antes: o processo
      // principal ainda confere a conta no nascimento do terminal.
      if (!bridge) return

      const aindaVale = () =>
        shouldApplyAccountListResult({
          requestProviderId: provedor,
          currentProviderId: providerIdRef.current,
          requestId,
          latestRequestId: accountListRequestRef.current,
        })

      void bridge.list(provedor).then(
        (resultado) => {
          if (!aindaVale()) return
          aplicarListagem(
            provedor,
            resultado?.ok
              ? { ok: true, accounts: resultado.accounts ?? [] }
              : { ok: false, message: resultado?.message },
          )
        },
        () => {
          if (!aindaVale()) return
          aplicarListagem(provedor, { ok: false })
        },
      )
    },
    [aplicarListagem],
  )

  // Conta renomeada, removida ou com chave nova nas Configurações: relê sem trocar de agente.
  useEffect(
    () =>
      window.felixo?.cliAccounts?.onChanged?.(() => {
        if (providerIdRef.current) listarContasDoProvedor(providerIdRef.current)
      }),
    [listarContasDoProvedor],
  )

  /** "Tentar de novo" do aviso de lista ilegível. */
  const retryAccountList = useCallback(() => {
    if (providerIdRef.current) {
      listarContasDoProvedor(providerIdRef.current)
    }
  }, [listarContasDoProvedor])

  const carregarContas = useCallback(async () => {
    if (!providerId) {
      return [] as CliAccount[]
    }

    const requestId = ++accountListRequestRef.current
    const resultado = await window.felixo?.cliAccounts?.list(providerId)
    if (
      !shouldApplyAccountListResult({
        requestProviderId: providerId,
        currentProviderId: providerIdRef.current,
        requestId,
        latestRequestId: accountListRequestRef.current,
      })
    ) {
      return [] as CliAccount[]
    }

    const lista = resultado?.ok ? (resultado.accounts ?? []) : []
    setAccounts(lista)
    return lista
  }, [providerId])

  /**
   * Atualiza o indicador sem misturar a chave global com a conta escolhida.
   * A lista traz apenas `secretConfigured`; o segredo continua no processo
   * principal e nunca atravessa o IPC.
   */
  const syncOpeniaKeyStatus = useCallback(
    async (availableAccounts: readonly CliAccount[] = accounts): Promise<boolean> => {
      const requestId = ++openiaKeyStatusRequestRef.current
      const selectedAccountId = accountIdRef.current.trim()

      if (selectedAccountId) {
        const resolved = resolveOpeniaKeyStatus(availableAccounts, selectedAccountId, false)
        if (
          requestId !== openiaKeyStatusRequestRef.current ||
          accountIdRef.current.trim() !== selectedAccountId ||
          providerIdRef.current !== 'openia'
        ) {
          return resolved.configured
        }
        openiaKeyConfiguredRef.current = resolved.configured
        setOpeniaKeyConfiguredState(resolved.configured)
        return resolved.configured
      }

      const bridge = window.felixo?.openia
      if (!bridge) {
        setOpeniaError(translate('agentes.openia.semIntegracao'))
        return false
      }

      try {
        const status = await bridge.keyStatus()
        if (
          requestId !== openiaKeyStatusRequestRef.current ||
          accountIdRef.current.trim() !== '' ||
          providerIdRef.current !== 'openia'
        ) {
          return false
        }
        const resolved = resolveOpeniaKeyStatus([], '', status.ok && status.configured === true)
        openiaKeyConfiguredRef.current = resolved.configured
        setOpeniaKeyConfiguredState(resolved.configured)
        return resolved.configured
      } catch {
        if (
          requestId === openiaKeyStatusRequestRef.current &&
          accountIdRef.current.trim() === '' &&
          providerIdRef.current === 'openia'
        ) {
          setOpeniaError(translate('agentes.openia.falhaConsultarChave'))
        }
        return false
      }
    },
    [accounts],
  )

  useEffect(() => {
    if (agentValue !== 'openia') return undefined
    void syncOpeniaKeyStatus(accounts)
    return undefined
  }, [accountId, accounts, agentValue, syncOpeniaKeyStatus])

  /**
   * Cria a conta e já a deixa escolhida — quem acabou de cadastrar quer abrir
   * o terminal nela, não escolher de novo numa lista.
   */
  const createAccount = useCallback(
    async (label: string, secret?: string, authKind?: CliAccountAuthKind) => {
      if (!providerId) {
        return { ok: false, message: translate('agentes.conta.escolhaAgente') }
      }
      if (authKind && !secret?.trim()) {
        return { ok: false, message: translate('agentes.conta.coleChave') }
      }

      const criada = await window.felixo?.cliAccounts?.create({
        providerId,
        label,
        ...(authKind ? { authKind } : {}),
      })

      if (!criada?.ok || !criada.account) {
        return { ok: false, message: criada?.message ?? translate('agentes.conta.falhaCriar') }
      }

      if (secret?.trim()) {
        const guardada = await window.felixo?.cliAccounts?.setSecret({
          accountId: criada.account.id,
          secret: secret.trim(),
        })

        if (!guardada?.ok) {
          // A conta existe, mas sem a chave ela não serve: desfaz para não
          // deixar uma conta pela metade na lista.
          // Desfazer a criação não é uma remoção escolhida pela pessoa: a
          // conta acabou de nascer e nenhum terminal abriu nela.
          await window.felixo?.cliAccounts?.remove(criada.account.id, { confirmed: true })
          return { ok: false, message: guardada?.message ?? translate('agentes.conta.falhaGuardarChave') }
        }
      }

      await carregarContas()
      // A conta pode ter sido criada enquanto o usuário trocava de agente;
      // nesse caso ela existe, mas não pode virar a seleção do agente atual.
      if (providerIdRef.current !== providerId) {
        return { ok: true, message: null }
      }
      setAccountId(criada.account.id)
      return { ok: true, message: null }
    },
    [carregarContas, providerId, setAccountId],
  )

  /**
   * Remove a conta depois da confirmação que nomeia os terminais vivos nela.
   * `confirm` é quem pergunta (o componente decide como); a trava que exige a
   * resposta fica no processo principal.
   */
  const removeAccount = useCallback(
    async (
      id: string,
      label: string,
      confirm: (message: string) => boolean | Promise<boolean>,
    ): Promise<AccountRemovalOutcome> => {
      const bridge = window.felixo?.cliAccounts
      if (!bridge) {
        return { status: 'failed', message: translate('agentes.conta.falhaRemover') }
      }

      const resultado = await removeAccountWithConfirmation({
        accountLabel: label,
        remove: (options) => bridge.remove(id, options),
        confirm,
      })
      if (resultado.status !== 'removed') {
        return resultado
      }

      const provedorDaOperacao = providerId
      await carregarContas()
      if (providerIdRef.current !== provedorDaOperacao) {
        return resultado
      }
      // Só a remoção da conta escolhida mexe na seleção, e mesmo assim não
      // vira login do sistema: a seleção fica na conta removida ("Selecionar…")
      // e a abertura fica bloqueada até uma escolha explícita. Decidir pela
      // lista recarregada faria uma falha de listagem derrubar outra conta.
      const depois = selectionAfterAccountRemoved(accountIdRef.current, id, label)
      if (depois) {
        setAccountSelectionIssue(depois.issue)
      }
      return resultado
    },
    [carregarContas, providerId, setAccountSelectionIssue],
  )

  useEffect(() => {
    const provedor = providerId

    if (!provedor) {
      accountListRequestRef.current += 1
      // O timeout tira o setState do corpo do efeito: sem ele o lint acusa
      // renderização em cascata, e com razão.
      const limpar = window.setTimeout(() => {
        setAccounts([])
        setAccountId('')
      }, 0)

      return () => window.clearTimeout(limpar)
    }

    listarContasDoProvedor(provedor)

    return () => {
      // O token é a guarda principal; o cleanup ainda invalida imediatamente
      // uma resposta que esteja prestes a continuar a cadeia de microtasks.
      accountListRequestRef.current += 1
    }
  }, [listarContasDoProvedor, providerId, setAccountId])

  const changeAgent = useCallback((valor: AgentConfigValue) => {
    // O seletor avisa também quando se escolhe o agente que já está: sem isto a conta voltava ao
    // Login do sistema sem aviso, com a lista vazia.
    if (valor === agentValue) return
    // Claude e "Agente na nuvem" são o mesmo provedor: a lista não é relida, então ela e a conta
    // continuam. A cadeia e a conta por chave de API não vão junto: a nuvem não abre pela primeira, e
    // na segunda a sessão sairia cobrada na chave.
    const mesmoProvedor = providerIdOf(valor) === providerIdRef.current
    if (!mesmoProvedor) {
      // Limpa antes de a nova lista chegar. Assim nenhum clique no mesmo ciclo
      // consegue carregar a conta do agente anterior para o novo processo.
      accountListRequestRef.current += 1
      openiaKeyStatusRequestRef.current += 1
      providerIdRef.current = providerIdOf(valor)
      contaDecididaRef.current = ''
      setAccounts([])
      // O aviso era do provedor anterior; a lista do novo decide de novo.
      setAccountSelectionIssue(null)
    }
    if (
      !mesmoProvedor ||
      accountIdRef.current === CHAIN_ACCOUNT_VALUE ||
      isClaudeApiKeyAccount(accounts.find((account) => account.id === accountIdRef.current))
    ) {
      accountIdRef.current = ''
      setAccountIdState('')
    }
    setAgentValue(valor)
    setModel('')
    setEffort('')
    setFast(false)
    // Um preset descreve uma CLI: trocar de agente sai do preset.
    setActivePreset((atual) => (atual && atual.agentId === valor ? atual : null))
  }, [accounts, agentValue, setAccountSelectionIssue])

  const refreshOpenia = useCallback(() => {
    void Promise.all([loadOpenia(true), carregarContas()]).then(([, lista]) => {
      void syncOpeniaKeyStatus(lista)
    })
  }, [carregarContas, loadOpenia, syncOpeniaKeyStatus])

  const saveOpeniaKey = useCallback(async (): Promise<boolean> => {
    const key = openiaKeyDraft.trim()
    const selectedAccountId = accountIdRef.current.trim()
    const openiaBridge = window.felixo?.openia
    const accountsBridge = window.felixo?.cliAccounts

    if (selectedAccountId && !accountsBridge) {
      setOpeniaError(translate('agentes.openia.semContas'))
      return false
    }
    if (!selectedAccountId && !openiaBridge) {
      setOpeniaError(translate('agentes.openia.semIntegracao'))
      return false
    }
    if (!key) {
      setOpeniaError(translate('agentes.openia.informeChave'))
      return false
    }

    setOpeniaSaving(true)
    setOpeniaError(undefined)
    try {
      const result = selectedAccountId
        ? await accountsBridge!.setSecret({ accountId: selectedAccountId, secret: key })
        : await openiaBridge!.setKey({ name: 'felixo', key })
      if (!result.ok) {
        setOpeniaError(
          result.message ??
            (selectedAccountId
              ? translate('agentes.openia.falhaSalvarConta')
              : translate('agentes.openia.falhaSalvar')),
        )
        return false
      }
      if (selectedAccountId) {
        await carregarContas()
      }
      openiaKeyConfiguredRef.current = true
      setOpeniaKeyConfiguredState(true)
      setOpeniaKeyDraft('')
      // A lista de modelos pode ter vindo vazia antes da chave existir (perfil novo):
      // recarrega sem o usuário precisar clicar em "Atualizar".
      void loadOpenia(true)
      return true
    } catch (error) {
      setOpeniaError(
        error instanceof Error ? error.message : translate('agentes.openia.falhaSalvar'),
      )
      return false
    } finally {
      setOpeniaSaving(false)
    }
  }, [carregarContas, loadOpenia, openiaKeyDraft])

  /**
   * Garante que a configuração da interface já foi feita antes de criar o node.
   * `confirmChain: false` é a fila: "Automática (cadeia)" só precisa da conta
   * mostrada, e a confirmação acontece ao iniciar a fila.
   */
  const prepareForLaunch = useCallback(async ({ confirmChain = true }: { confirmChain?: boolean } = {}): Promise<boolean> => {
    // Conta que não pode ser conferida nunca abre, nem cai no login do sistema.
    if (accountSelectionIssueRef.current || githubIssueMessage) return false
    const viaCadeia = accountIdRef.current === CHAIN_ACCOUNT_VALUE
    const cadeia = () => (confirmChain ? confirmarCadeia() : cadeiaProntaParaFila())
    // Modelo que a conta não oferece mais: pergunta antes de abrir, em vez de a CLI falhar na primeira mensagem.
    // A cadeia escolhe a conta só na hora de abrir; a continuação confere a conta de destino.
    const chave = `${accountIdRef.current}|${model}`
    if (agent && !agent.isLauncher && !viaCadeia && model && manterModeloRef.current !== chave) {
      const offer = modelSwitchOffer(await readAccountModelEntry(agent.id, accountIdRef.current), model)
      if (offer) {
        setOfertaDeTroca({ chave, offer })
        return false
      }
    }
    if (!agent?.isLauncher) return viaCadeia ? cadeia() : true

    let interfaces = openiaInterfaces
    let models = openiaModels
    const pendingLoad = openiaLoadRef.current ?? (interfaces.length === 0 ? loadOpenia() : null)
    if (pendingLoad) {
      // A seleção do agente e o clique em "abrir" podem acontecer no mesmo
      // ciclo de renderização, antes do effect que dispara a carga inicial.
      // Iniciar a carga aqui evita transformar essa corrida num falso erro de
      // instalação e ainda mantém uma única requisição em andamento.
      const loaded = await pendingLoad
      if (interfaces.length === 0) interfaces = loaded.interfaces
      if (loaded.models.length > 0) models = loaded.models
    }
    if (interfaces.length === 0) {
      setOpeniaError(translate('agentes.openia.falhaCarregarInterfaces'))
      return false
    }

    if (!interfaces.some((item) => item.key === openiaInterfaceRef.current)) {
      openiaInterfaceRef.current = interfaces[0].key
      setOpeniaInterfaceKeyState(interfaces[0].key)
    }

    const selectedInterface = interfaces.find(
      (item) => item.key === openiaInterfaceRef.current,
    )
    const project = projects.find((item) => item.id === projectId)
    if (selectedInterface?.isCodeAgent && !project?.path) {
      setOpeniaError(translate('agentes.openia.escolhaProjeto'))
      return false
    }

    if (models.length > 0 && !models.some((item) => item.id === openiaModelRef.current)) {
      openiaModelRef.current = ''
      setOpeniaModelState('')
    }

    // Pela cadeia, a chave é da conta que o main escolher: a elegibilidade
    // dele já exclui conta Openia sem chave ('sem-chave').
    if (viaCadeia) {
      return cadeia()
    }

    if (openiaKeyDraft.trim()) {
      return saveOpeniaKey()
    }

    const selectedAccountId = accountIdRef.current.trim()
    if (selectedAccountId) {
      const freshAccounts = await carregarContas()
      const selectedAccount = freshAccounts.find((item) => item.id === selectedAccountId)
      const resolved = resolveOpeniaKeyStatus(freshAccounts, selectedAccountId, false)
      openiaKeyConfiguredRef.current = resolved.configured
      setOpeniaKeyConfiguredState(resolved.configured)

      if (!selectedAccount) {
        setOpeniaError(translate('agentes.openia.contaSumiu'))
        return false
      }
      if (!resolved.configured) {
        setOpeniaError(translate('agentes.openia.configureConta'))
        return false
      }
      return true
    }

    const bridge = window.felixo?.openia
    if (!bridge) {
      setOpeniaError(translate('agentes.openia.semIntegracao'))
      return false
    }
    try {
      const status = await bridge.keyStatus()
      const resolved = resolveOpeniaKeyStatus([], '', status.ok && status.configured === true)
      openiaKeyConfiguredRef.current = resolved.configured
      setOpeniaKeyConfiguredState(resolved.configured)
      if (resolved.configured) {
        return true
      }
    } catch {
      // A mensagem abaixo é a mesma para ausência de chave e falha de consulta;
      // não expõe detalhes do processo nem transforma o segredo em diagnóstico.
    }
    setOpeniaError(translate('agentes.openia.configureInterface'))
    return false
  }, [agent, cadeiaProntaParaFila, carregarContas, confirmarCadeia, githubIssueMessage, loadOpenia, model, openiaInterfaces, openiaKeyDraft, openiaModels, projectId, projects, saveOpeniaKey])

  const changeModel = useCallback(
    (valor: string) => {
      setModel(valor)
      // Um modelo pode não aceitar o nível de esforço escolhido para o
      // anterior; deixar o valor inválido aí produziria um argumento que a CLI
      // recusa na hora de subir.
      if (agent && !isEffortValidForModel(agent, valor, effort)) {
        setEffort('')
      }
      if (!supportsFastMode(agent, valor)) {
        setFast(false)
      }
    },
    [agent, effort],
  )

  const modelOffer = ofertaDeTroca?.chave === `${accountId}|${model}` ? ofertaDeTroca.offer : null

  /** "Usar Y": troca o modelo; num preset, a troca só é gravada agora, depois do sim (preset nativo não muda). */
  const acceptModelOffer = useCallback(() => {
    if (!modelOffer) return
    changeModel(modelOffer.suggestion)
    if (activePreset && !activePreset.native && activePreset.model === modelOffer.model) {
      void agentPresets.save(changePresetModel(activePreset, modelOffer.suggestion, agent)).then((saved) => {
        if (saved) setActivePreset(saved)
      })
    }
    setOfertaDeTroca(null)
  }, [activePreset, agent, agentPresets, changeModel, modelOffer])

  /** "Manter X": abre com o modelo escolhido nesta conta, sem perguntar de novo. */
  const keepModel = useCallback(() => {
    if (!modelOffer) return
    manterModeloRef.current = `${accountIdRef.current}|${modelOffer.model}`
    setOfertaDeTroca(null)
  }, [modelOffer])

  /** Carrega a receita de um preset no formulário (`null` = voltar ao manual). */
  const applyPreset = useCallback(
    (preset: AgentPreset | null) => {
      if (!preset) {
        setActivePreset(null)
        setContextDraft('')
        setMcpIds([])
        setFolders([])
        setVsCodeBridge(false)
        return
      }
      // Trocar de CLI zera conta/modelo/esforço; só chama quando muda de fato,
      // para não perder a conta escolhida ao aplicar um preset da mesma CLI.
      if (agentValue !== preset.agentId) {
        changeAgent(preset.agentId)
      }
      setModel(preset.model)
      setEffort(preset.effort)
      setFast(preset.fast)
      setYolo(preset.yolo && presetAllowsYolo(preset))
      const project = preset.cwd ? projects.find((item) => item.path === preset.cwd) : undefined
      if (project) setProjectId(project.id)
      setContextDraft(preset.contextPrompt)
      setMcpIds(preset.mcpIds)
      setFolders(preset.pastas ?? [])
      setVsCodeBridge(preset.execution?.vsCodeBridge === true)
      // Preset com sessão do GitHub que sumiu: volta para a global, com aviso.
      if (preset.githubSessionChoice) {
        const sumiu =
          githubSnapshot &&
          preset.githubSessionChoice !== GITHUB_DEFAULT_CHOICE &&
          preset.githubSessionChoice !== 'system' &&
          !githubSnapshot.sessions.some((item) => item.id === preset.githubSessionChoice)
        setGithubSessionChoice(sumiu ? GITHUB_DEFAULT_CHOICE : preset.githubSessionChoice)
        setGithubSessionNotice(sumiu ? translate('agentes.github.presetSumiu') : '')
      }
      setActivePreset(preset)
    },
    [agentValue, changeAgent, githubSnapshot, projects],
  )

  /** Salva a configuração atual como preset novo (mantém as skills do preset ativo). */
  const saveAsPreset = useCallback(
    async (presetName: string) => {
      if (!agent || agent.isLauncher || agentValue === SHELL_AGENT_VALUE) return null
      const project = projects.find((item) => item.id === projectId)
      const execution = {
        // A proteção do preset ativo não se perde ao salvar um novo a partir dele.
        ...(activePreset?.execution?.confirmRisky ? { confirmRisky: true as const } : {}),
        ...(activePreset?.execution?.permissions ? { permissions: activePreset.execution.permissions } : {}),
        ...(activePreset?.execution?.systemRecipesOnly ? { systemRecipesOnly: true as const } : {}),
        ...(vsCodeBridge && agent.id === 'claude' ? { vsCodeBridge: true as const } : {}),
      }
      const saved = await agentPresets.create({
        name: presetName,
        description: '',
        icon: activePreset?.icon ?? '',
        ...(activePreset?.color ? { color: activePreset.color } : {}),
        agentId: agent.id as AgentPresetAgentId,
        model,
        effort,
        fast: fast && fastSupported,
        yolo,
        contextPrompt: contextDraft,
        skillIds: activePreset?.skillIds ?? [],
        mcpIds,
        ...(folders.length ? { pastas: folders } : {}),
        cwd: project?.path ?? '',
        ...(Object.keys(execution).length ? { execution } : {}),
        ...(githubSessionChoice !== GITHUB_DEFAULT_CHOICE ? { githubSessionChoice } : {}),
      })
      if (saved) setActivePreset(saved)
      return saved
    },
    [activePreset, agent, agentPresets, agentValue, contextDraft, effort, fast, fastSupported, folders, githubSessionChoice, mcpIds, model, projectId, projects, vsCodeBridge, yolo],
  )

  const savePreferences = useCallback(() => {
    // O botão "Agente" reabre a última configuração com um clique; uma nuvem
    // sem tarefa não teria o que abrir, então a nuvem fica de fora.
    if (agentValue === CLOUD_AGENT_VALUE) return
    const conta = accountIdRef.current
    const provedor = providerIdOf(agentValue)
    const salva = contasSalvasRef.current[provedor]
    // O nome acompanha o id para o aviso de conta ausente. Se a conta já não
    // está na lista, fica o nome guardado antes (nunca some junto com ela).
    const accountLabel =
      accounts.find((item) => item.id === conta)?.label ??
      (conta && conta === salva?.accountId ? (salva.accountLabel ?? '') : '')
    contasSalvasRef.current = rememberProviderAccount({
      saved: contasSalvasRef.current,
      providerId: provedor,
      decidedProviderId: contaDecididaRef.current,
      accountId: conta,
      accountLabel,
    })
    saveAgentLaunchPreferences({
      agentValue,
      model,
      effort,
      yolo,
      fast: fast && fastSupported,
      projectId,
      planningFile,
      openiaInterface: openiaInterfaceRef.current,
      openiaModel: openiaModelRef.current,
      accountId: conta,
      ...(accountLabel ? { accountLabel } : {}),
      accountByProvider: contasSalvasRef.current,
      ...(githubSessionChoice !== GITHUB_DEFAULT_CHOICE ? { githubSessionChoice } : {}),
    })
  }, [
    accounts,
    agentValue,
    effort,
    fast,
    fastSupported,
    githubSessionChoice,
    model,
    planningFile,
    projectId,
    yolo,
  ])

  // A configuração do botão principal acompanha a última escolha feita no
  // formulário, mesmo quando a pessoa apenas fecha o painel sem iniciar um
  // terminal. O nome fica de fora de propósito: ele é uma identificação
  // pontual do próximo node, não uma preferência global.
  useEffect(() => {
    if (!persistPreferences) return
    savePreferences()
  }, [
    accountId,
    effort,
    fast,
    githubSessionChoice,
    model,
    openiaInterfaceKey,
    openiaModel,
    persistPreferences,
    planningFile,
    projectId,
    savePreferences,
    yolo,
  ])

  /** Traduz a configuração atual nas opções do cartão "Agente na nuvem". */
  const buildCloudOptions = useCallback((): NewCloudSessionOptions => {
    const customName = name.trim()
    return {
      label: customName || translate('agentes.nuvem.tituloBloco', { name: cloudProject ? cloudProject.name : translate('agentes.nuvem.semPasta') }),
      task: cloudTask.trim(),
      cwd: cloudProject?.path ?? '',
      accountId: accountIdRef.current || undefined,
    }
  }, [cloudProject, cloudTask, name])

  const selectedAccount = accounts.find((account) => account.id === accountId)
  const isClaudeApi = agent?.id === 'claude' && isClaudeApiKeyAccount(selectedAccount)

  // Conta que o main disse não servir ao Remote Control (chave de API ou endereço próprio).
  // Na cadeia vale a conta recomendada pela prévia.
  const remoteControlAccount = isChainSelection
    ? (chainPreview?.status === 'ready' ? chainPreview.proposal.recommendedAccountId : null)
    : accountId
  const [remoteControlRefused, setRemoteControlRefused] = useState<string | null>(null)
  useEffect(() => {
    if (agentValue !== 'claude' || remoteControlAccount === null) return
    let active = true
    void window.felixo?.cliAccounts
      ?.claudeRemoteControl?.(remoteControlAccount)
      .then((result) => {
        if (active && result.ok) setRemoteControlRefused(result.available ? null : remoteControlAccount)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [agentValue, remoteControlAccount])
  const remoteControlSupported =
    agent?.id === 'claude' &&
    !isClaudeApi &&
    (remoteControlRefused === null || remoteControlRefused !== remoteControlAccount)

  /** Traduz a configuração atual nas opções de abertura de um terminal. */
  const buildOptions = useCallback((): NewTerminalOptions => {
    const project = projects.find((item) => item.id === projectId)
    const place = project ? project.name : 'local'
    const customName = name.trim()
    const responsibleField = responsible.trim() ? { responsible: responsible.trim() } : {}
    // Vai também no lançador opaco: lá as regras não existem, e o main recusa em vez de abrir sem elas.
    const riskField = {
      ...(activePreset?.execution?.confirmRisky ? { confirmRisky: true } : {}),
      ...(activePreset?.execution?.systemRecipesOnly ? { systemRecipesOnly: true } : {}),
    }
    // A escolha vai sempre (inclusive 'default'): o main resolve na hora do spawn.
    // O login é só rótulo para o contexto do agente; quem autentica é o main.
    const githubLogin = githubSnapshot ? describeGithubChoice(githubSessionChoice, githubSnapshot).login : undefined
    const githubField = {
      githubSessionChoice,
      ...(githubLogin ? { githubSessionLogin: githubLogin } : {}),
    }

    if (!agent) {
      return { cwd: project?.path, label: customName || `Shell · ${place}`, ...responsibleField, ...githubField }
    }

    // A conta escolhida acompanha o terminal desde o nascimento: é ela que
    // decide em qual login a CLI abre. Pela cadeia, vale a conta confirmada,
    // com o ticket de uso único; o ticket é consumido aqui para que uma
    // segunda abertura peça uma prévia e uma confirmação próprias. Sem ticket,
    // o valor especial segue adiante e o main o recusa — nunca vira Login do
    // sistema.
    const cadeia = chainLaunchRef.current
    if (cadeia) {
      chainLaunchRef.current = null
      setChainPreviewNonce((value) => value + 1)
    }
    const conta = cadeia ? cadeia.accountId : accountIdRef.current || undefined
    const modoDaConta = cadeia
      ? { accountMode: 'chain' as const, chainTicket: cadeia.ticket }
      : {}

    const choices = {
      agentId: agent.id,
      model: model || undefined,
      effort: (effort || undefined) as EffortLevel | undefined,
      yolo: yolo && presetAllowsYolo(activePreset),
      fast: fast && fastSupported,
      remoteControl:
        remoteControl && remoteControlSupported ? customName || `Felixo · ${place}` : undefined,
      folders: usableFolders(agent.id, folders),
      vsCodeBridge,
    }
    if (agent.isLauncher) {
      const launcherArgs = buildOpeniaRunArgs(
        openiaInterfaceRef.current,
        openiaModelRef.current,
        project?.path,
      )
      const selectedInterface = openiaInterfaces.find(
        (item) => item.key === openiaInterfaceRef.current,
      )
      const modelLabel = openiaModelRef.current ? ` · ${openiaModelRef.current}` : ''
      return {
        accountId: conta,
        providerId: agent.id,
        ...modoDaConta,
        command: agent.command,
        args: launcherArgs ?? undefined,
        cwd: project?.path,
        label:
          customName ||
          `${agent.label} · ${selectedInterface?.name ?? openiaInterfaceRef.current}${modelLabel} · ${place}`,
        launchMode: 'launcher',
        ...responsibleField,
        ...githubField,
        ...riskField,
      }
    }
    // Contexto/skills/cor do preset acompanham o terminal desde o nascimento.
    // Sem preset nem contexto digitado, nada é acrescentado.
    const context = contextDraft.trim()
    const preset =
      activePreset || context
        ? {
            id: activePreset?.id,
            name: activePreset?.name ?? translate('agentes.api.contextoNome'),
            contextPrompt: context,
            skillIds: activePreset?.skillIds ?? [],
            ...(activePreset?.color ? { color: activePreset.color } : {}),
          }
        : undefined
    return {
      accountId: conta,
      providerId: agent.id,
      ...modoDaConta,
      command: agent.command,
      args: buildAgentArgs(choices, agent) ?? undefined,
      cwd: project?.path,
      label:
        customName ||
        (activePreset ? `${activePreset.name} · ${place}` : `${describeLaunch(choices, agent)} · ${place}`),
      planningFile: planningFile.trim() || undefined,
      ...(preset ? { preset } : {}),
      ...(activePreset && needsLaunchStep(activePreset) ? { presetSource: activePreset } : {}),
      ...(mcpIds.length && receivesMcp(agent.id) ? { mcpIds } : {}),
      ...(choices.folders.length ? { folders: choices.folders } : {}),
      // Lançador opaco fica de fora: a pasta vai nos argumentos dele, não no `cwd`.
      ...(isolate ? { isolate } : {}),
      ...riskField,
      ...responsibleField,
      ...githubField,
    }
  }, [
    activePreset,
    agent,
    contextDraft,
    effort,
    fast,
    fastSupported,
    githubSessionChoice,
    githubSnapshot,
    isolate,
    mcpIds,
    model,
    name,
    openiaInterfaces,
    planningFile,
    projectId,
    projects,
    remoteControl,
    remoteControlSupported,
    folders,
    responsible,
    vsCodeBridge,
    yolo,
  ])

  // Conta do Claude por chave de API: abre o bloco de conversa, não o terminal.
  const claudeApiProject = projects.find((item) => item.id === projectId)
  const claudeApiIssue =
    isClaudeApi && !claudeApiProject?.path
      ? translate('agentes.nuvem.escolhaProjeto')
      : isClaudeApi && selectedAccount?.secretConfigured === false
        ? translate('agentes.api.semChave')
        : null

  const buildClaudeApiOptions = useCallback((): NewClaudeApiOptions => {
    const terminalOptions = buildOptions()
    const account = accounts.find((item) => item.id === accountIdRef.current)
    return {
      label: name.trim() || translate('agentes.api.tituloBloco', { projeto: claudeApiProject?.name ?? translate('agentes.nuvem.semPasta') }),
      accountId: accountIdRef.current,
      accountLabel: account?.label,
      cwd: claudeApiProject?.path ?? '',
      model: model || undefined,
      effort: effort || undefined,
      yolo,
      terminalOptions,
    }
  }, [accounts, buildOptions, claudeApiProject, effort, model, name, yolo])

  return {
    isClaudeApi,
    claudeApiIssue,
    buildClaudeApiOptions,
    agents,
    agent,
    agentValue,
    changeAgent,
    model,
    changeModel,
    effort,
    setEffort,
    effortLevels,
    yolo,
    setYolo,
    fast,
    setFast,
    fastSupported,
    remoteControl,
    setRemoteControl,
    remoteControlSupported,
    vsCodeBridge,
    setVsCodeBridge,
    folders,
    setFolders,
    presets: agentPresets,
    activePreset,
    applyPreset,
    saveAsPreset,
    contextDraft,
    setContextDraft,
    mcpIds,
    setMcpIds,
    projectId,
    setProjectId,
    planningFile,
    setPlanningFile,
    name,
    setName,
    worktree,
    responsible,
    setResponsible,
    refreshing,
    refresh,
    modelListNote:
      refreshError ??
      (accountListAt !== null
        ? describeAccountListStatus(accountListAt || undefined)
        : describeModelListStatus(agentStatus[agentValue])),
    modelOffer,
    acceptModelOffer,
    keepModel,
    /** Sucessor indicado pela CLI para o modelo escolhido, que ainda está na conta mas vai sair de linha. */
    modelRetirement: agent ? modelUpgrade(agent, model) : null,
    openiaInterfaceKey,
    setOpeniaInterfaceKey,
    openiaInterfaces,
    openiaModel,
    changeOpeniaModel,
    openiaModels,
    openiaKeyDraft,
    setOpeniaKeyDraft,
    openiaKeyConfigured,
    openiaLoading,
    openiaSaving,
    openiaError,
    refreshOpenia,
    saveOpeniaKey,
    accountId,
    setAccountId,
    accounts,
    // O bloqueio da cadeia entra no mesmo aviso: os botões de abrir já
    // respeitam `accountSelectionIssue` em todo lugar que usa este hook.
    accountSelectionIssue: accountSelectionIssue ?? chainSelectionIssue ?? githubSelectionIssue,
    githubSessionChoice,
    setGithubSessionChoice: (value: string) => {
      setGithubSessionChoice(value)
      setGithubSessionNotice('')
    },
    githubSessions: githubSnapshot,
    githubSessionNotice,
    reloadGithubSessions,
    chainLaunchAvailable,
    chainPreview,
    chainLaunchError,
    refreshChainPreview,
    retryAccountList,
    createAccount,
    removeAccount,
    prepareForLaunch,
    savePreferences,
    buildOptions,
    buildCloudOptions,
    cloudTask,
    setCloudTask,
    cloudProjectId,
    cloudReady,
  }
}

export type AgentConfig = ReturnType<typeof useAgentConfig>

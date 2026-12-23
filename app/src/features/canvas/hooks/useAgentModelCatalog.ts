import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AGENTS,
  type AgentDefinition,
  type EffortLevel,
} from '../services/agent-launch-options'
import {
  applyAccountEntry,
  applyDiscoveredCatalog,
  type AgentModelCatalog,
  type AgentModelEntry,
  type AgentModelRefreshResult,
  type AgentModelStatus,
} from '../services/agent-model-overlay'
import { translate } from '../../i18n/i18n-store'

/** Só estas CLIs têm lista por conta (ver `agent-model-accounts.cjs`). */
const PROVEDORES_POR_CONTA = new Set(['claude', 'codex'])
/** Contas já consultadas nesta sessão do app: o Claude leva segundos por consulta. */
const contasConsultadas = new Set<string>()
/**
 * A consulta global (login do sistema) roda uma vez por sessão do app e é
 * compartilhada: o menu do canvas, o handoff e o chat montam o hook, e cada
 * consulta do Claude abre um processo que leva segundos.
 */
let rodadaDaSessao: Promise<AgentModelRefreshResult | undefined> | null = null

function rodadaGlobal(forcar: boolean): Promise<AgentModelRefreshResult | undefined> | null {
  const bridge = window.felixo?.agentModels
  if (!bridge) return null
  if (forcar || !rodadaDaSessao) {
    rodadaDaSessao = bridge.refresh()
  }
  return rodadaDaSessao
}

/** As atualizações de CLI já vistas, para que cada uma esqueça a rodada uma vez só (há vários menus montados). */
let atualizacoesVistas = ''

/**
 * Chamado a cada status da instalação automática das CLIs: uma atualização
 * ainda não vista esquece a rodada da sessão e as contas consultadas (a
 * próxima leitura vai às CLIs de novo). Devolve se o status traz atualização.
 */
export function marcarAtualizacaoDasClis(updates: ReadonlyArray<{ id: string; to: string }> | undefined): boolean {
  if (!updates?.length) return false
  const marca = updates.map((item) => `${item.id}@${item.to}`).join(',')
  if (marca !== atualizacoesVistas) {
    atualizacoesVistas = marca
    rodadaDaSessao = null
    contasConsultadas.clear()
  }
  return true
}

/**
 * A lista guardada para uma conta, sem consultar nada: a do login do sistema
 * é a do catálogo global. `null` quando ainda não se sabe.
 */
export async function readAccountModelEntry(providerId: string, accountId: string): Promise<AgentModelEntry | null> {
  const bridge = window.felixo?.agentModels
  if (!bridge || !PROVEDORES_POR_CONTA.has(providerId)) return null
  try {
    const daConta = (await bridge.getAccount?.({ providerId, accountId }))?.entry
    if (daConta?.models?.length) return daConta
    if (accountId) return null
    // Login do sistema ainda sem entrada própria: o catálogo global é dele.
    const global = (await bridge.get())?.catalog?.[providerId]
    return global?.models?.length ? global : null
  } catch {
    return null
  }
}

/**
 * Agentes com a lista de modelos que as CLIs oferecem agora.
 *
 * A lista fixa em `agent-launch-options` envelhecia a cada release das
 * empresas. Aqui ela vira apenas o último recurso: o cache em disco responde
 * de imediato (o menu abre com a lista certa), e a consulta às CLIs roda em
 * background e substitui assim que chega.
 *
 * `conta`: o agente e a conta escolhidos. Com uma conta do app, a lista do
 * agente passa a ser a daquela conta; o login do sistema (conta vazia) é o
 * catálogo global.
 *
 * Sem `window.felixo` — testes, execução via navegador — o hook devolve a
 * lista fixa e nunca tenta descobrir nada.
 */
export function useAgentModelCatalog(conta?: { providerId: string; accountId: string } | null): {
  agents: AgentDefinition[]
  refreshing: boolean
  refresh: () => void
  discoveredAt: string | null
  /** Situação de cada agente na última rodada (vazio até a primeira terminar). */
  agentStatus: Record<string, AgentModelStatus>
  /** Mensagem quando a rodada inteira falhou; `null` quando deu certo. */
  refreshError: string | null
  /** Quando a lista da conta escolhida foi lida (`''` sem data); `null` quando a lista é a global. */
  accountListAt: string | null
} {
  const [discovered, setDiscovered] = useState<AgentModelCatalog | null>(null)
  const [agentStatus, setAgentStatus] = useState<Record<string, AgentModelStatus>>({})
  const [refreshError, setRefreshError] = useState<string | null>(null)
  // Já nasce `true` quando há ponte: o efeito abaixo dispara a descoberta no
  // primeiro render, e ligar o estado lá dentro obrigaria a um render extra só
  // para refletir algo que se sabe desde o início.
  const [refreshing, setRefreshing] = useState(() => Boolean(window.felixo?.agentModels))
  const [entradaDaConta, setEntradaDaConta] = useState<{ chave: string; entry: AgentModelEntry } | null>(null)
  const [consultandoConta, setConsultandoConta] = useState(false)
  const providerId = conta?.providerId ?? ''
  const accountId = conta?.accountId ?? ''
  // O Claude do login do sistema já vem na rodada global (o initialize custa segundos);
  // o Codex é só ler um arquivo, então toda conta dele, inclusive a do sistema, tem a própria.
  const chaveDaConta =
    PROVEDORES_POR_CONTA.has(providerId) && (accountId || providerId === 'codex') ? `${providerId}:${accountId}` : ''

  const consultarConta = useCallback((chave: string, forcar: boolean) => {
    const bridge = window.felixo?.agentModels
    // Codex relê o cache a cada abertura: a CLI o renova sozinha (fetched_at) e a leitura é instantânea.
    const umaVezPorSessao = !chave.startsWith('codex:')
    if (!chave || !bridge?.refreshAccount || (!forcar && umaVezPorSessao && contasConsultadas.has(chave))) return
    contasConsultadas.add(chave)
    const [provedor, ...resto] = chave.split(':')
    setConsultandoConta(true)
    void bridge
      .refreshAccount({ providerId: provedor, accountId: resto.join(':') })
      .then((r) => {
        if (r?.ok && r.entry?.models?.length) setEntradaDaConta({ chave, entry: r.entry })
      })
      .catch(() => {})
      .finally(() => setConsultandoConta(false))
  }, [])

  useEffect(() => {
    if (!chaveDaConta) return undefined
    let cancelado = false
    const [provedor, ...resto] = chaveDaConta.split(':')
    // Guardado primeiro (instantâneo), depois a consulta, uma vez por conta nesta sessão.
    void readAccountModelEntry(provedor, resto.join(':')).then((entry) => {
      if (cancelado) return
      if (entry) setEntradaDaConta({ chave: chaveDaConta, entry })
      consultarConta(chaveDaConta, false)
    })
    return () => {
      cancelado = true
    }
  }, [chaveDaConta, consultarConta])

  const applyCatalog = useCallback((catalog: AgentModelCatalog | undefined) => {
    // Catálogo vazio significa "não descobri" — manter o que já está na tela
    // é melhor do que regredir para a lista fixa.
    if (catalog && Object.keys(catalog).length > 0) {
      setDiscovered(catalog)
    }
  }, [])

  const applyRefresh = useCallback(
    (result: AgentModelRefreshResult | undefined) => {
      applyCatalog(result?.catalog)
      if (result?.ok === false) {
        setRefreshError(result.message ?? translate('modelos.erroCli'))
        return
      }
      setRefreshError(null)
      if (result?.agents) {
        setAgentStatus(result.agents)
      }
    },
    [applyCatalog],
  )

  // `refreshing` já nasce ligado; só o "Atualizar" (fora de efeito) precisa religá-lo.
  const acompanhar = useCallback(
    (rodada: Promise<AgentModelRefreshResult | undefined> | null, vivo: () => boolean) => {
      if (!rodada) return
      void rodada
        .then((result) => vivo() && applyRefresh(result))
        .catch(() => vivo() && setRefreshError(translate('modelos.erroCli')))
        .finally(() => vivo() && setRefreshing(false))
    },
    [applyRefresh],
  )

  const refresh = useCallback(() => {
    setRefreshing(true)
    acompanhar(rodadaGlobal(true), () => true)
    // "Atualizar" também consulta de novo a conta escolhida.
    consultarConta(chaveDaConta, true)
  }, [acompanhar, chaveDaConta, consultarConta])

  useEffect(() => {
    const bridge = window.felixo?.agentModels
    if (!bridge) {
      return
    }

    let cancelled = false
    const vivo = () => !cancelled

    // Cache primeiro: é o que faz o menu abrir já com a lista certa.
    void bridge.get().then((result) => {
      if (vivo()) applyCatalog(result?.catalog)
    })
    // E a consulta às CLIs, uma vez por sessão do app (compartilhada entre os menus).
    acompanhar(rodadaGlobal(false), vivo)

    return () => {
      cancelled = true
    }
  }, [applyCatalog, acompanhar])

  // CLI atualizada pelo app: a lista pode ter mudado (modelo novo, apelido apontando para outra versão).
  useEffect(() => {
    return window.felixo?.cliSetup?.onStatus?.((status) => {
      if (!marcarAtualizacaoDasClis(status?.updates)) return
      // Os menus montados seguem a mesma rodada nova; cada conta é consultada uma vez.
      acompanhar(rodadaGlobal(false), () => true)
      consultarConta(chaveDaConta, false)
    })
  }, [acompanhar, chaveDaConta, consultarConta])

  // A lista de outra conta nunca vale para esta: só a entrada da conta escolhida agora.
  const daConta = entradaDaConta && entradaDaConta.chave === chaveDaConta ? entradaDaConta.entry : null
  const agents = useMemo(() => {
    const global = applyDiscoveredCatalog(AGENTS, discovered)
    return daConta ? applyAccountEntry(global, providerId, daConta) : global
  }, [discovered, daConta, providerId])

  return {
    agents,
    accountListAt: daConta ? (daConta.discoveredAt ?? '') : null,
    refreshing: refreshing || consultandoConta,
    refresh,
    discoveredAt: typeof discovered?.discoveredAt === 'string' ? discovered.discoveredAt : null,
    agentStatus,
    refreshError,
  }
}

export type { AgentDefinition, EffortLevel }

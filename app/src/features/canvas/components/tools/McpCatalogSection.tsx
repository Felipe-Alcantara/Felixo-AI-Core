import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, LayoutGrid, LoaderCircle } from 'lucide-react'
import { useMcpCatalog } from '../../hooks/useMcpCatalog'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { categoryLabel, describeAccess, type McpCatalogItem, type McpHealth } from '../../services/mcp-catalog'
import { McpRegistrySearch } from './McpRegistrySearch'
import { McpContaLogin } from './McpContaLogin'
import { TOOL_LABELS } from './canvas-tool-labels'
import type { CanvasTool } from './CanvasToolsMenu'
import { isCanvasTool, requestCanvasTool } from '../../services/open-tool-request'
import { GithubMcpEscrita } from './GithubMcpEscrita'
import { ObsConexao } from './ObsConexao'
import { NotionChaveMcp, type ChaveDoNotion } from './NotionChaveMcp'
import { MeusDominios } from './MeusDominios'
import { GmailEnvio } from './GmailEnvio'
import { ClaudeConector } from './ClaudeConector'
import { Context7Uso } from './Context7Uso'
import { BlenderConexao } from './BlenderConexao'
import { RemotionProjeto } from './RemotionProjeto'
import { YoutubeConexao } from './YoutubeConexao'
import { closeSettings, openSettings } from '../../../settings/settings-events'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'
import type { MessageKey } from '../../../i18n/messages.pt-BR'

const CAMPO = 'felixo-control w-full text-xs'
const BOTAO = 'felixo-btn felixo-settings-btn'
const TITULO = 'mt-4 text-xs font-semibold text-zinc-200'

/**
 * Vitrine do catálogo curado: o que cada MCP faz, de onde vem e o que pode dar
 * errado, e o passo a passo para instalar sem terminal.
 */
export function McpCatalogSection() {
  const { t } = useI18n()
  const { items, updates, error, refresh } = useMcpCatalog()
  const [openId, setOpenId] = useState<string | null>(null)
  /** Rascunho aberto a partir da busca no registro (não curado). */
  const [draft, setDraft] = useState<McpCatalogItem | null>(null)
  const [notice, setNotice] = useState<string[] | null>(null)
  const open = draft ?? items.find((item) => item.entrada.felixo.id === openId)
  // Item avançado só aparece a quem pede (ou já instalou): a lista de partida é a de quem não é técnico.
  const [avancados, setAvancados] = useState(false)
  const temAvancado = items.some((item) => item.entrada.felixo.avancado && !item.instalado)
  const vitrine = items.filter((item) => avancados || item.instalado || !item.entrada.felixo.avancado)
  const categories = [...new Set(vitrine.map((item) => categoryLabel(item.entrada.felixo.categoria)))].sort()

  async function handleUninstall(item: McpCatalogItem) {
    const { nome, id } = item.entrada.felixo
    if (!window.confirm(translate('mcp.desinstalar.confirmar', { nome }))) return
    const result = await window.felixo?.mcpCatalog?.uninstall(id)
    if (!result?.ok) {
      setNotice([result?.message ?? translate('mcp.desinstalar.erro')])
      return
    }
    setNotice([
      translate('mcp.desinstalar.feito', { nome }),
      ...(result.aviso ? [result.aviso] : []),
      ...(result.foraDoApp ?? []).map((step) => translate('mcp.desinstalar.fora', { passo: step })),
    ])
    refresh()
  }

  return (
    <section>
      <SettingsHeader icon={LayoutGrid} title={t('mcp.catalogo.titulo')}>
        {t('mcp.catalogo.explica')}
      </SettingsHeader>
      {items.length === 0 && !error && <p className="mt-2 text-xs text-zinc-500">{t('mcp.catalogo.vazio')}</p>}

      {open?.entrada.felixo.tipo && open.entrada.felixo.tipo !== 'servidor' ? (
        // A busca no registro também leva aqui: entrada sem instalação mostra só o cartão.
        <>
          <ul className="mt-3">
            <McpInfoCard item={open} />
          </ul>
          <button type="button" onClick={() => setOpenId(null)} className={`${BOTAO} mt-2`}>
            {t('mcp.catalogo.voltar')}
          </button>
        </>
      ) : open ? (
        <McpInstallFlow
          key={open.entrada.felixo.id}
          item={open}
          onClose={() => {
            setOpenId(null)
            setDraft(null)
            refresh()
          }}
        />
      ) : (
        categories.map((category) => (
          <div key={category}>
            <p className={TITULO}>{category}</p>
            <ul className="mt-2 space-y-1.5" aria-label={t('mcp.catalogo.categoria', { nome: category })}>
              {vitrine
                .filter((item) => categoryLabel(item.entrada.felixo.categoria) === category)
                .map((item) => {
                  const { felixo, description } = item.entrada
                  if (felixo.tipo && felixo.tipo !== 'servidor') return <McpInfoCard key={felixo.id} item={item} />
                  return (
                    <li key={felixo.id} className="felixo-settings-item">
                      <p className="text-xs font-medium text-zinc-100">
                        {felixo.nome}
                        <span className="font-normal text-zinc-500">
                          {' · '}
                          {felixo.origem.oficial ? t('mcp.origem.oficial') : t('mcp.origem.comunidade')}
                          {felixo.avancado ? t('mcp.selo.avancado') : ''}
                          {item.instalado ? t('mcp.selo.instalado') : ''}
                        </span>
                      </p>
                      <p className="text-xs text-zinc-500">{description}</p>
                      {item.peloConector && (
                        <p className="text-xs text-zinc-400">{t('mcp.jaPeloConector')}</p>
                      )}
                      {item.peloPlugin && (
                        <p className="text-xs text-zinc-400">
                          {t('mcp.jaPeloPlugin', { agentes: item.peloPlugin.join(t('mcp.eNo')) })}
                        </p>
                      )}
                      {item.peloClaudeAi && (
                        <p className="text-xs text-zinc-400">
                          {t('mcp.jaPeloClaudeAi')}
                        </p>
                      )}
                      {updates
                        .filter((update) => update.id === felixo.id)
                        .map((update) => (
                          <p key={update.nova} className="text-xs text-(--color-warning)">
                            {t('mcp.haVersao', { nova: update.nova, atual: update.atual })}{' '}
                            <a href={update.link} target="_blank" rel="noreferrer" className="underline decoration-dotted">
                              {t('mcp.verMudancas')}
                            </a>
                          </p>
                        ))}
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={!item.compativel}
                          onClick={() => {
                            setNotice(null)
                            setOpenId(felixo.id)
                          }}
                          aria-label={t('mcp.verInstalarNome', { nome: felixo.nome })}
                          className={BOTAO}
                        >
                          {!item.compativel ? t('mcp.naoRoda') : item.instalado ? t('mcp.reinstalar') : t('mcp.verInstalar')}
                        </button>
                        {item.instalado && (
                          <button
                            type="button"
                            onClick={() => void handleUninstall(item)}
                            aria-label={t('mcp.desinstalarNome', { nome: felixo.nome })}
                            className={`${BOTAO} felixo-settings-btn-danger`}
                          >
                            {t('mcp.desinstalar')}
                          </button>
                        )}
                      </div>
                      {felixo.id === 'github' && item.instalado && <GithubMcpEscrita />}
                      {felixo.id === 'obs' && item.instalado && <ObsConexao />}
                      {felixo.id.startsWith('blender') && item.instalado && <BlenderConexao id={felixo.id} />}
                      {felixo.id === 'youtube' && item.instalado && <YoutubeConexao />}
                      {felixo.id === 'porkbun' && item.instalado && <PorkbunLiberarDominios />}
                    </li>
                  )
                })}
            </ul>
          </div>
        ))
      )}

      {!open && temAvancado && (
        <label className="mt-4 flex items-start gap-2 text-xs text-zinc-300">
          <input type="checkbox" checked={avancados} onChange={(event) => setAvancados(event.target.checked)} className="mt-0.5" />
          <span>{t('mcp.mostrarAvancados')}</span>
        </label>
      )}

      {!open && (
        <McpRegistrySearch
          onOpen={(item) => {
            setNotice(null)
            setDraft(item)
          }}
          onOpenCurated={setOpenId}
        />
      )}

      {notice && (
        <ul role="status" className="felixo-settings-notice mt-3 space-y-1">
          {notice.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-3">
          {error}
        </p>
      )}
    </section>
  )
}

const SEM_INSTALACAO = { nativo: 'mcp.tipo.nativo', recusado: 'mcp.tipo.recusado', modulo: 'mcp.tipo.modulo', externo: 'mcp.tipo.externo' } as const

/** O passo que o login não resolve: o Porkbun recusa o domínio sem o acesso de API ligado. */
function PorkbunLiberarDominios() {
  const { t } = useI18n()
  return (
    <div className="mt-2 text-xs text-zinc-400">
      <p className="font-semibold text-zinc-200">{t('mcp.porkbun.titulo')}</p>
      <p className="mt-1">
        {t('mcp.porkbun.texto')}
      </p>
      <a href="https://porkbun.com/account/api" target="_blank" rel="noreferrer" className={`${BOTAO} mt-2`}>
        {t('mcp.porkbun.abrir')}
      </a>
      <p className="mt-2">{t('mcp.porkbun.quais')}</p>
    </div>
  )
}

/** Entradas que não instalam servidor: função do app, recusa explicada, módulo sem MCP ou conexão feita fora. */
function McpInfoCard({ item }: { item: McpCatalogItem }) {
  const { felixo, description } = item.entrada
  const { t } = useI18n()
  const tipo = felixo.tipo as keyof typeof SEM_INSTALACAO
  return (
    <li className="felixo-settings-item">
      <p className="text-xs font-medium text-zinc-100">
        {felixo.nome}
        <span className="font-normal text-zinc-500"> · {t(SEM_INSTALACAO[tipo])}</span>
      </p>
      <p className="text-xs text-zinc-500">{description}</p>
      {felixo.motivo && <p className="text-xs text-(--color-warning)">{t('mcp.porQueNao')} {felixo.motivo}</p>}
      {felixo.funcao && <p className="text-xs whitespace-pre-line text-zinc-400">{felixo.funcao.descricao}</p>}
      {felixo.id === 'registro-br' && <MeusDominios />}
      {felixo.id === 'gmail' && <GmailEnvio />}
      {(felixo.id === 'google-drive' || felixo.id === 'google-agenda') && <ClaudeConector id={felixo.id} />}
      {felixo.id === 'remotion' && <RemotionProjeto />}
      {isCanvasTool(felixo.funcao?.abre) && (
        <button
          type="button"
          onClick={() => {
            // O painel abre atrás do diálogo de Configurações: fecha antes de pedir.
            closeSettings()
            requestCanvasTool(felixo.funcao?.abre as CanvasTool)
          }}
          className={`${BOTAO} mr-2 mt-1`}
        >
          {t('mcp.abrirFerramenta', { nome: t(TOOL_LABELS[felixo.funcao?.abre as CanvasTool]) })}
        </button>
      )}
      {felixo.conteudo && <p className="text-xs text-zinc-400">{t('mcp.inclui')} {felixo.conteudo.join(', ')}.</p>}
      {felixo.riscos && <p className="text-xs text-(--color-warning)">{felixo.riscos.join(' ')}</p>}
      {felixo.naoOferecidos && (
        <p className="text-xs text-zinc-500">{t('mcp.naoOferecidos')} {felixo.naoOferecidos.join('; ')}.</p>
      )}
      <a
        href={felixo.fontes[0]}
        target="_blank"
        rel="noreferrer"
        className="text-xs text-zinc-400 underline decoration-dotted hover:text-zinc-200"
      >
        {t('mcp.verFonte')}
      </a>
    </li>
  )
}

const INSTALL_STEPS = ['mcp.etapa.conferir', 'mcp.etapa.configurar', 'mcp.etapa.pronto'] as const
const AGENTES = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' }

/** Em que ponto da instalação a pessoa está. */
function InstallSteps({ current }: { current: number }) {
  const { t } = useI18n()
  return (
    <ol className="mt-3 flex flex-wrap gap-2 text-xs" aria-label={t('mcp.etapas')}>
      {INSTALL_STEPS.map((label, index) => {
        const done = index < current || current === INSTALL_STEPS.length - 1
        return (
          <li
            key={label}
            aria-current={index === current ? 'step' : undefined}
            className={`felixo-settings-pill aria-[current=step]:text-zinc-50 ${done ? 'text-(--color-success)' : ''}`}
          >
            {done ? <Check size={11} aria-hidden="true" /> : `${index + 1}.`} {t(label)}
          </li>
        )
      })}
    </ol>
  )
}

type Step = 'confianca' | 'instalando' | 'configurar' | 'testando' | 'testado' | 'concluindo' | 'pronto'

/** Endereço https escrito num passo vira link: é onde a pessoa conecta os apps do serviço. */
function comLinks(texto: string) {
  return texto.split(/(https:\/\/[^\s]*[^\s.,;])/).map((parte, index) =>
    index % 2 === 0 ? (
      parte
    ) : (
      <a key={parte} href={parte} target="_blank" rel="noreferrer" className="underline decoration-dotted hover:text-zinc-200">
        {parte}
      </a>
    ),
  )
}

// Nestes o yolo tira o que age fora (mcp-injection.cjs).
const SO_LEITURA_NO_YOLO: Record<string, MessageKey> = {
  notion: 'mcp.yolo.notion',
  'notion-oauth': 'mcp.yolo.notion',
  'whatsapp-business': 'mcp.yolo.whatsapp',
}

function McpInstallFlow({ item, onClose }: { item: McpCatalogItem; onClose: () => void }) {
  const { t } = useI18n()
  // Variante com endereço muda o login e os segredos: a tela inteira passa a ler a entrada escolhida.
  const opcoes = item.entrada.felixo.variantes?.filter((opcao) => opcao.url) ?? []
  const [variante, setVariante] = useState('')
  const escolhida = opcoes.find((opcao) => opcao.id === variante) ?? opcoes[0]
  const entrada = escolhida
    ? {
        ...item.entrada,
        felixo: {
          ...item.entrada.felixo,
          autorizacao: escolhida.autorizacao ?? item.entrada.felixo.autorizacao,
          segredos: escolhida.segredos ?? item.entrada.felixo.segredos,
        },
      }
    : item.entrada
  const { felixo } = entrada
  const [step, setStep] = useState<Step>('confianca')
  const [accepted, setAccepted] = useState(false)
  const [acceptedUncurated, setAcceptedUncurated] = useState(false)
  const uncurated = felixo.naoCurado === true
  const bloqueadas = felixo.ferramentasBloqueadas ?? []
  const liberadas = felixo.ferramentasLiberadas ?? []
  const confirmadas = felixo.ferramentasComConfirmacao ?? []
  const agemFora = felixo.ferramentasQueAgemFora.filter((tool) => !bloqueadas.includes(tool))
  const pedemSim = felixo.confirmacao?.ferramentas ?? []
  const semSuporte = felixo.agentes
    ? Object.entries(AGENTES).flatMap(([id, nome]) => (felixo.agentes?.some((agente) => agente.id === id) ? [] : [nome]))
    : []
  // O processo principal não entrega o controle da tela a agente em yolo (mcp-injection.cjs).
  const semYolo = felixo.id === 'controle-da-tela' && !uncurated
  const soLeituraNoYolo = uncurated ? undefined : SO_LEITURA_NO_YOLO[felixo.id]
  const [chaveNotion, setChaveNotion] = useState<ChaveDoNotion>({ conexaoNotion: '', podeEscrever: false })
  const felixoNotion = felixo.id === 'felixo-notion' && !uncurated
  const [bancoNotion, setBancoNotion] = useState('')
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const page = [entrada.repository?.url, entrada.websiteUrl].find((url) => url?.startsWith('https://'))
  const [secrets, setSecrets] = useState<Record<string, string>>({})
  // Permissão para o app ler a senha no arquivo do OBS. Só na entrada curada, e só se a pessoa marcar.
  const podeLerDoObs = felixo.id === 'obs' && !uncurated
  const [usarSenhaDoObs, setUsarSenhaDoObs] = useState(false)
  const [health, setHealth] = useState<McpHealth | null>(null)
  const [everyAgent, setEveryAgent] = useState(false)
  const [folder, setFolder] = useState<string | null>(null)
  const [readOnly, setReadOnly] = useState(false)
  /** Conta conectada pelo login por código; sem ela não há o que testar. */
  const [conta, setConta] = useState<string | null>(null)
  const [projectLink, setProjectLink] = useState('')
  const [allowWrite, setAllowWrite] = useState(false)
  const [log, setLog] = useState('')
  const [error, setError] = useState<string | null>(null)
  const finishedRef = useRef(false)
  const aliveRef = useRef(true)

  useEffect(() => {
    aliveRef.current = true
    const stop = window.felixo?.mcpCatalog?.onLog((line) => {
      if (line.id === felixo.id) setLog(line.text.trim().split('\n').slice(-1)[0] ?? '')
    })
    return () => {
      aliveRef.current = false
      stop?.()
      // Fechar o painel ou voltar no meio do caminho não deixa resto.
      if (!finishedRef.current) void window.felixo?.mcpCatalog?.discard(felixo.id)
    }
  }, [felixo.id])

  /** Chama o processo principal e mostra a recusa; `null` quando não deu. */
  const call = useCallback(async <T extends { ok: boolean; message?: string }>(action: () => Promise<T> | undefined, fallback: string) => {
    setError(null)
    try {
      const result = await action()
      if (!aliveRef.current) return null
      if (result?.ok) return result
      setError(result?.message ?? fallback)
    } catch (failure) {
      if (aliveRef.current) setError(failure instanceof Error && failure.message ? failure.message : fallback)
    }
    return null
  }, [])

  async function install() {
    setStep('instalando')
    // O nome não é `opcoes`: esse já é o das variantes da entrada.
    const pedido = { ...(escolhida && { variante: escolhida.id }), ...(felixo.aceiteDeTermos && acceptedTerms && { aceite: felixo.aceiteDeTermos.versao }) }
    const result = await call(
      () => (Object.keys(pedido).length ? window.felixo?.mcpCatalog?.prepare(felixo.id, pedido) : window.felixo?.mcpCatalog?.prepare(felixo.id)),
      translate('mcp.erro.instalar'),
    )
    if (aliveRef.current) setStep(result ? 'configurar' : 'confianca')
  }

  /** O que a pessoa marcou; o caminho da pasta e a senha do OBS ficam no processo principal. */
  const marcadas = { usarSenhaDoObs, somenteLeitura: readOnly, ...(felixo.projeto && { projeto: projectLink, alterar: allowWrite }), ...(chaveNotion.conexaoNotion ? chaveNotion : {}), ...(felixoNotion && { bancoNotion }) }

  /** O que mudou precisa ser testado de novo antes de concluir. */
  function retest() {
    setHealth(null)
    setStep('configurar')
  }

  const escolherChave = useCallback((chave: ChaveDoNotion) => {
    setChaveNotion(chave)
    setHealth(null)
    setStep('configurar')
  }, [setHealth, setStep])

  async function pickFolder() {
    const result = await call(() => window.felixo?.mcpCatalog?.pickFolder(felixo.id), translate('mcp.erro.pasta'))
    if (result?.pasta && result.pasta !== folder) {
      setFolder(result.pasta)
      retest()
    }
  }

  async function test() {
    setStep('testando')
    const result = await call(() => window.felixo?.mcpCatalog?.test(felixo.id, secrets, marcadas), translate('mcp.erro.testar'))
    if (!aliveRef.current) return
    setHealth(result?.health ?? null)
    setStep(result ? 'testado' : 'configurar')
  }

  async function finish() {
    setStep('concluindo')
    const result = await call(
      () => window.felixo?.mcpCatalog?.finish(felixo.id, secrets, { ...marcadas, emTodoAgente: everyAgent }),
      translate('mcp.erro.concluir'),
    )
    if (result) finishedRef.current = true
    if (aliveRef.current) setStep(result ? 'pronto' : 'configurar')
  }

  const busy = step === 'instalando' || step === 'testando' || step === 'concluindo'
  const needsLogin = felixo.autorizacao.tipo === 'oauth' || felixo.autorizacao.tipo === 'qr'
  const configuring = step === 'configurar' || step === 'testando' || step === 'testado' || step === 'concluindo'
  const needsFolder = !!felixo.pasta && !folder
  const needsAccount = felixo.autorizacao.tipo === 'codigo' && !conta
  const needsProject = !!felixo.projeto && !projectLink.trim()
  const faltaPermitirEscrita = !!chaveNotion.conexaoNotion && !chaveNotion.podeEscrever

  return (
    <div className="felixo-settings-item felixo-anim-settings-in mt-3 p-4" aria-label={t('mcp.instalacaoDe', { nome: felixo.nome })} role="group">
      <p className="text-sm font-semibold text-zinc-50">{felixo.nome}</p>
      <p className="mt-0.5 text-xs text-zinc-400">{entrada.description}</p>
      <InstallSteps current={configuring ? 1 : step === 'pronto' ? 2 : 0} />

      {(step === 'confianca' || step === 'instalando') && (
        <>
          {uncurated && (
            <p role="note" data-tone="error" className="felixo-settings-notice mt-3">
              {t('mcp.naoCurado')}
            </p>
          )}
          <p className={TITULO}>{t('mcp.deOndeVem')}</p>
          <p className="text-xs text-zinc-400">
            {uncurated ? t('mcp.publicadoPor') : felixo.origem.oficial ? t('mcp.feitoDono') : t('mcp.feitoComunidade')}:{' '}
            {felixo.origem.mantenedor}. {t('mcp.licenca')} {felixo.origem.licenca}. {t('mcp.versao')} {entrada.version}.{' '}
            {!uncurated && `${t('mcp.conferidoEm', { data: felixo.verificadoEm.split('-').reverse().join('/') })} `}
            {page && (
              <a href={page} target="_blank" rel="noreferrer" className="underline decoration-dotted hover:text-zinc-200">
                {t('mcp.verOrigem')}
              </a>
            )}
          </p>
          {escolhida && opcoes.length > 1 && (
            <fieldset className="mt-4" disabled={step === 'instalando'}>
              <legend className="text-xs font-semibold text-zinc-200">{t('mcp.comoUsar')}</legend>
              <div className="mt-1 grid gap-2">
                {opcoes.map((opcao) => (
                  <label key={opcao.id} className="felixo-settings-item felixo-settings-choice">
                    <span className="flex items-center gap-2 text-xs font-medium text-zinc-100">
                      <input
                        type="radio"
                        name={`mcp-${felixo.id}-variante`}
                        checked={escolhida.id === opcao.id}
                        onChange={() => setVariante(opcao.id)}
                      />
                      {opcao.nome}
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-zinc-400">{opcao.descricao}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <p className={TITULO}>{t('mcp.oQueAcessa')}</p>
          <p className="text-xs text-zinc-400">{describeAccess(entrada)}</p>
          {item.navegador !== undefined && (
            <>
              <p className={TITULO}>{t('mcp.navegador')}</p>
              <p className="text-xs text-zinc-400">
                {item.navegador
                  ? t('mcp.navegador.usa', { nome: item.navegador === 'msedge' ? 'Microsoft Edge' : 'Google Chrome' })
                  : felixo.navegador === 'chrome'
                    ? t('mcp.navegador.semChrome')
                    : t('mcp.navegador.nenhum')}
              </p>
            </>
          )}
          {semSuporte.length > 0 && (
            <p role="note" data-tone="warn" className="felixo-settings-notice mt-2">
              {t(semSuporte.length > 1 ? 'mcp.semSuporte.varios' : 'mcp.semSuporte.um', { agentes: semSuporte.join(t('mcp.eO')) })}
            </p>
          )}
          <p className={TITULO}>{t('mcp.riscos')}</p>
          <ul data-tone="warn" className="felixo-settings-notice mt-1.5 list-disc space-y-1" style={{ paddingLeft: 28 }}>
            {felixo.riscos.map((risk) => (
              <li key={risk}>{risk}</li>
            ))}
          </ul>
          {agemFora.length > 0 && (
            <details className="mt-2 text-xs text-zinc-400">
              <summary className="cursor-pointer">
                {t(agemFora.length === 1 ? 'mcp.agemFora.um' : 'mcp.agemFora.varios', { total: agemFora.length })}
              </summary>
              <p className="mt-1 break-words">{agemFora.join(', ')}</p>
            </details>
          )}
          {bloqueadas.length > 0 && (
            <p className="mt-2 break-words text-xs text-zinc-300">
              {t('mcp.bloqueadas')} {bloqueadas.join(', ')}.
            </p>
          )}
          {liberadas.length > 0 && (
            <details className="mt-2 text-xs text-zinc-300">
              <summary className="cursor-pointer">
                {confirmadas.length > 0
                  ? t('mcp.liberadas.comConfirmacao', { total: liberadas.length, confirmadas: confirmadas.length })
                  : t('mcp.liberadas.soConsulta', { modo: felixo.projeto?.aoAlterar ? t('mcp.liberadas.comoVem') : t('mcp.liberadas.consulta'), total: liberadas.length })}
              </summary>
              <p className="mt-1 break-words text-zinc-400">{liberadas.join(', ')}</p>
            </details>
          )}
          <p className="mt-2 text-xs text-(--color-warning)">
            {semYolo
              ? t('mcp.semYolo')
              : felixo.confirmarSempre
              ? `${t('mcp.confirmarSempre')}${semSuporte.length < 2 ? t('mcp.confirmarSempre.outros') : ''}`
              : felixo.exigeConfirmacao
              ? t('mcp.exigeConfirmacao')
              : felixo.confirmacao
              ? `${t(pedemSim.length > 1 ? 'mcp.pedemSim.varios' : 'mcp.pedemSim.um', { ferramentas: pedemSim.length > 8 ? t('mcp.pedemSim.muitas', { total: pedemSim.length }) : pedemSim.join(', ') })} ${felixo.ferramentasLivres ? t('mcp.pedemSim.livres', { total: felixo.ferramentasLivres.length }) : t('mcp.pedemSim.outras')}`
              : confirmadas.length > 0
              ? t('mcp.yolo.comConfirmadas')
              : (soLeituraNoYolo ? t(soLeituraNoYolo) : t(liberadas.length > 0 ? 'mcp.yolo.essas' : bloqueadas.length > 0 ? 'mcp.yolo.demais' : 'mcp.yolo.todas'))}
          </p>
          {felixo.autorizacao.tipo === 'conta-github' && (
            <p className="mt-1 text-xs text-zinc-400">
              {t('mcp.github.padrao')}
            </p>
          )}
          {(felixo.ferramentasForaDaSessao?.length ?? 0) > 0 && (
            <p className="mt-1 break-words text-xs text-(--color-warning)">
              {t('mcp.revelaSegredo', { lista: String(felixo.ferramentasForaDaSessao?.join(', ')) })}
            </p>
          )}
          <p className="mt-1 text-xs text-zinc-400">
            {felixo.autorizacao.tipo.startsWith('conta-')
              ? t('mcp.segredo.conta')
              : bloqueadas.length > 0 || liberadas.length > 0 || felixo.exigeConfirmacao
                ? t('mcp.segredo.soApp')
                : felixo.confirmacao
                ? t('mcp.segredo.confirmacao')
                : t('mcp.segredo.cofre')}
          </p>
          {felixo.avancado && (
            <p className="mt-2 text-xs text-(--color-warning)">{t('mcp.itemAvancado')}</p>
          )}
          {felixo.jobLongo && <p className="mt-2 text-xs text-zinc-400">{felixo.jobLongo.descricao}</p>}
          {(felixo.preRequisitos?.length ?? 0) > 0 && (
            <>
              <p className={TITULO}>{t('mcp.antesConfira')}</p>
              <ul className="list-disc pl-4 text-xs text-zinc-400">
                {felixo.preRequisitos?.map((need) => <li key={need}>{need}</li>)}
              </ul>
            </>
          )}
          {felixo.aceiteDeTermos?.regras && (
            <>
              <p className={TITULO}>{t('mcp.antesRegras')}</p>
              <ul data-tone="warn" className="felixo-settings-notice mt-1.5 list-disc space-y-1" style={{ paddingLeft: 28 }}>
                {felixo.aceiteDeTermos.regras.map((regra) => <li key={regra}>{regra}</li>)}
              </ul>
            </>
          )}
          <label className="mt-2 flex items-start gap-2 text-xs text-zinc-300">
            <input
              type="checkbox"
              checked={accepted}
              disabled={busy}
              onChange={(event) => setAccepted(event.target.checked)}
              className="mt-0.5"
            />
            <span>{t('mcp.liRiscos')}</span>
          </label>
          {felixo.aceiteDeTermos && (
            <label className="mt-1 flex items-start gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={acceptedTerms}
                disabled={busy}
                onChange={(event) => setAcceptedTerms(event.target.checked)}
                className="mt-0.5"
              />
              <span>
                {felixo.aceiteDeTermos.texto}{' '}
                <a href={felixo.aceiteDeTermos.url} target="_blank" rel="noreferrer" className="underline decoration-dotted">
                  {t('mcp.lerTermos')}
                </a>
              </span>
            </label>
          )}
          {uncurated && (
            <label className="mt-1 flex items-start gap-2 text-xs text-(--color-error)">
              <input
                type="checkbox"
                checked={acceptedUncurated}
                disabled={busy}
                onChange={(event) => setAcceptedUncurated(event.target.checked)}
                className="mt-0.5"
              />
              <span>
                {t('mcp.entendo')}
                {felixo.transporte === 'stdio' ? t('mcp.entendo.executa') : '.'}
              </span>
            </label>
          )}
        </>
      )}

      {configuring && (
        <>
          {felixo.pasta && (
            <div className="felixo-settings-notice mt-4">
              <p className="font-medium text-zinc-100">{felixo.pasta.pergunta}</p>
              <p className="mt-1 break-all text-xs text-zinc-400" role="status">
                {folder ?? t('mcp.pasta.nenhuma')}
              </p>
              <button type="button" onClick={() => void pickFolder()} disabled={busy} className={`${BOTAO} mt-1`}>
                {folder ? t('mcp.pasta.trocar') : t('mcp.pasta.escolher')}
              </button>
              {felixo.pasta.somenteLeitura && (
                <label className="mt-2 flex items-start gap-2 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={readOnly}
                    disabled={busy}
                    onChange={(event) => {
                      setReadOnly(event.target.checked)
                      retest()
                    }}
                    className="mt-0.5"
                  />
                  <span>{t('mcp.pasta.soAnalisar')}</span>
                </label>
              )}
            </div>
          )}
          {felixo.projeto && (
            <div className="mt-3">
              <label className="felixo-field-label" htmlFor={`mcp-${felixo.id}-projeto`}>
                {felixo.projeto.pergunta}
              </label>
              <input
                id={`mcp-${felixo.id}-projeto`}
                type="url"
                autoComplete="off"
                value={projectLink}
                onChange={(event) => {
                  setProjectLink(event.target.value)
                  retest()
                }}
                disabled={busy}
                className={CAMPO}
              />
              <p className="mt-1 break-all text-xs text-zinc-500">{t('mcp.formato')} {felixo.projeto.exemplo}</p>
              {felixo.projeto.aoAlterar && (
                <>
                  <label className="mt-2 flex items-start gap-2 text-xs text-zinc-300">
                    <input
                      type="checkbox"
                      checked={allowWrite}
                      disabled={busy}
                      onChange={(event) => {
                        setAllowWrite(event.target.checked)
                        retest()
                      }}
                      aria-describedby={`mcp-${felixo.id}-alterar`}
                      className="mt-0.5"
                    />
                    <span>{felixo.projeto.aoAlterar.pergunta}</span>
                  </label>
                  <p id={`mcp-${felixo.id}-alterar`} data-tone="warn" className="felixo-settings-notice mt-1.5">
                    {felixo.projeto.aoAlterar.aviso}
                  </p>
                </>
              )}
            </div>
          )}
          {felixo.autorizacao.tipo === 'conta-github' && (
            <div className="felixo-settings-notice mt-4">
              <p className="font-medium text-zinc-100">{t('mcp.contaGithub')}</p>
              <ol className="mt-1 list-decimal pl-4 text-xs text-zinc-400">
                {felixo.autorizacao.passos?.map((passo) => <li key={passo}>{passo}</li>)}
              </ol>
              <button type="button" onClick={() => openSettings('github')} className={`${BOTAO} mt-1`}>
                {t('mcp.abrirGithub')}
              </button>
            </div>
          )}
          {felixo.autorizacao.tipo === 'codigo' && (
            <McpContaLogin
              entrada={entrada}
              disabled={busy}
              onConta={(nova) => {
                setConta(nova)
                retest()
              }}
            />
          )}
          {podeLerDoObs && (
            <div className="felixo-settings-notice mt-4">
              <p className="text-xs text-zinc-400">
                {t('mcp.obs.antes')}
              </p>
              <label className="mt-2 flex items-start gap-2 text-xs text-zinc-100">
                <input
                  type="checkbox"
                  checked={usarSenhaDoObs}
                  disabled={busy}
                  onChange={(event) => {
                    setUsarSenhaDoObs(event.target.checked)
                    setHealth(null)
                    setStep('configurar')
                  }}
                  className="mt-0.5"
                />
                <span>
                  {t('mcp.obs.usarSenha')}
                </span>
              </label>
            </div>
          )}
          {felixo.autorizacao.tipo === 'conta-google' && (
            <div className="felixo-settings-notice mt-4">
              <p className="font-medium text-zinc-100">{t('mcp.contaGoogle')}</p>
              <ol className="mt-1 list-decimal pl-4 text-xs text-zinc-400">
                {felixo.autorizacao.passos?.map((passo) => <li key={passo}>{passo}</li>)}
              </ol>
            </div>
          )}
          {(felixoNotion || (felixo.id === 'notion' && !uncurated)) && <NotionChaveMcp value={chaveNotion} disabled={busy} onChange={escolherChave} />}
          {!felixo.autorizacao.tipo.startsWith('conta-') && !usarSenhaDoObs && !chaveNotion.conexaoNotion && felixo.segredos?.map((secret) => (
            <div key={secret.nome} className="mt-2">
              <label className="felixo-field-label" htmlFor={`mcp-${felixo.id}-${secret.nome}`}>
                {secret.rotulo}
                {secret.obrigatorio ? '' : t('mcp.opcional')}
              </label>
              <input
                id={`mcp-${felixo.id}-${secret.nome}`}
                type="password"
                autoComplete="off"
                value={secrets[secret.nome] ?? ''}
                onChange={(event) => {
                  setSecrets((current) => ({ ...current, [secret.nome]: event.target.value }))
                  setHealth(null)
                  setStep('configurar')
                }}
                disabled={busy}
                className={CAMPO}
              />
              <p className="mt-1 text-xs text-zinc-500">{t('mcp.ondeAchar')} {secret.comoObter}</p>
            </div>
          ))}
          {felixoNotion && (
            <div className="mt-2">
              <label className="felixo-field-label" htmlFor="mcp-notion-banco">{t('mcp.notion.banco')}</label>
              <input
                id="mcp-notion-banco"
                autoComplete="off"
                value={bancoNotion}
                onChange={(event) => {
                  setBancoNotion(event.target.value)
                  retest()
                }}
                disabled={busy}
                className={CAMPO}
              />
              <p className="mt-1 text-xs text-zinc-500">{t('mcp.notion.bancoAjuda')}</p>
            </div>
          )}
          {felixo.autorizacao.tipo === 'nenhuma' && felixo.autorizacao.passos && (
            <>
              <p className={TITULO}>{t('mcp.entrarConta')}</p>
              <ul className="list-disc pl-4 text-xs text-zinc-400">
                {felixo.autorizacao.passos.map((passo) => <li key={passo}>{passo}</li>)}
              </ul>
            </>
          )}
          {needsLogin && (
            <>
              <p className={TITULO}>{t('mcp.comoEntrar')}</p>
              <ol className="list-decimal pl-4 text-xs text-zinc-400">
                {felixo.autorizacao.passos?.map((passo) => <li key={passo}>{comLinks(passo)}</li>)}
                <li>{t('mcp.loginClaude', { id: felixo.id })}</li>
              </ol>
              <p className="mt-1 text-xs text-zinc-500">
                {felixo.transporte === 'http'
                  ? t('mcp.loginCodex')
                  : t('mcp.loginCodexSem')}
              </p>
            </>
          )}
          {felixo.aceiteDeTermos ? (
            <p className="mt-2 text-xs text-zinc-400">{t('mcp.soEscolhido')}</p>
          ) : (
            <label className="mt-2 flex items-start gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={everyAgent}
                disabled={busy}
                onChange={(event) => setEveryAgent(event.target.checked)}
                className="mt-0.5"
              />
              <span>{t('mcp.todoAgente')}</span>
            </label>
          )}
        </>
      )}

      {health && (
        <p role="status" data-tone={health.ok ? 'ok' : 'warn'} className="felixo-settings-notice mt-3">
          {health.ok ? t('mcp.teste.ok') : health.precisaLogin ? '' : t('mcp.teste.falhou')}
          {health.message}
        </p>
      )}
      {health?.imagem && (
        <img
          src={health.imagem}
          alt={t('mcp.capturaTeste')}
          className="mt-2 max-w-full rounded-md border border-white/10"
        />
      )}
      {step === 'pronto' && (
        <p role="status" data-tone="ok" className="felixo-settings-notice mt-4">
          {t('mcp.instalado')}
        </p>
      )}
      {step === 'pronto' && felixo.id === 'github' && <GithubMcpEscrita />}
      {step === 'pronto' && felixo.id === 'context7' && <Context7Uso />}
      {step === 'pronto' && felixo.id === 'porkbun' && <PorkbunLiberarDominios />}
      {step === 'pronto' && felixo.id === 'godaddy' && (
        <p className="mt-2 text-xs text-zinc-400">
          {t('mcp.godaddy')}
        </p>
      )}
      {step === 'pronto' && felixoNotion && <p className="mt-2 text-xs text-zinc-400">{t('mcp.notion.completo')}</p>}
      {step === 'pronto' && !uncurated && felixo.id.startsWith('blender') && <BlenderConexao id={felixo.id} />}
      {step === 'pronto' && !uncurated && felixo.id === 'youtube' && <YoutubeConexao />}
      {busy && (
        <p className="mt-3 flex items-center gap-2 text-xs text-zinc-400" aria-live="polite">
          <LoaderCircle size={13} aria-hidden="true" className="shrink-0 animate-spin" />
          {step === 'instalando' ? log || t('mcp.instalando') : step === 'testando' ? t('mcp.testando') : t('mcp.concluindo')}
        </p>
      )}
      {error && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-3 break-words">
          {error}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {(step === 'confianca' || step === 'instalando') && (
          <button type="button" onClick={() => void install()} disabled={!accepted || (uncurated && !acceptedUncurated) || (!!felixo.aceiteDeTermos && !acceptedTerms) || (felixo.navegador === 'chrome' && item.navegador === null) || busy} className={`${BOTAO} felixo-settings-btn-primary`}>
            {t('mcp.instalar')}
          </button>
        )}
        {configuring && (
          <>
            <button type="button" onClick={() => void test()} disabled={busy || needsFolder || needsAccount || needsProject || faltaPermitirEscrita} className={step === 'testado' ? BOTAO : `${BOTAO} felixo-settings-btn-primary`}>
              {health ? t('mcp.testarNovo') : t('mcp.testar')}
            </button>
            {step === 'testado' && (
              <button type="button" onClick={() => void finish()} disabled={busy} className={`${BOTAO} felixo-settings-btn-primary`}>
                {health?.ok || health?.precisaLogin ? t('mcp.concluir') : t('mcp.cadastrarComFalha')}
              </button>
            )}
          </>
        )}
        <button type="button" onClick={onClose} className={BOTAO}>
          {step === 'pronto' ? t('mcp.catalogo.voltar') : t('mcp.cancelar')}
        </button>
      </div>
    </div>
  )
}

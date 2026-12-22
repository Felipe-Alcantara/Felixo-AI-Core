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

const CAMPO = 'felixo-control w-full text-xs'
const BOTAO = 'felixo-btn felixo-settings-btn'
const TITULO = 'mt-4 text-xs font-semibold text-zinc-200'

/**
 * Vitrine do catálogo curado: o que cada MCP faz, de onde vem e o que pode dar
 * errado, e o passo a passo para instalar sem terminal.
 */
export function McpCatalogSection() {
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
    if (!window.confirm(`Desinstalar "${nome}"? Os arquivos e os segredos dele são apagados.`)) return
    const result = await window.felixo?.mcpCatalog?.uninstall(id)
    if (!result?.ok) {
      setNotice([result?.message ?? 'Não foi possível desinstalar.'])
      return
    }
    setNotice([
      `"${nome}" foi desinstalado.`,
      ...(result.aviso ? [result.aviso] : []),
      ...(result.foraDoApp ?? []).map((step) => `Faça também, fora do app: ${step}`),
    ])
    refresh()
  }

  return (
    <section>
      <SettingsHeader icon={LayoutGrid} title="Catálogo de MCPs">
        MCPs conferidos pela equipe do app, com instalação guiada. Nenhum é instalado sem você ver a origem e os riscos.
      </SettingsHeader>
      {items.length === 0 && !error && <p className="mt-2 text-xs text-zinc-500">O catálogo está vazio.</p>}

      {open?.entrada.felixo.tipo && open.entrada.felixo.tipo !== 'servidor' ? (
        // A busca no registro também leva aqui: entrada sem instalação mostra só o cartão.
        <>
          <ul className="mt-3">
            <McpInfoCard item={open} />
          </ul>
          <button type="button" onClick={() => setOpenId(null)} className={`${BOTAO} mt-2`}>
            Voltar ao catálogo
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
            <ul className="mt-2 space-y-1.5" aria-label={`Catálogo: ${category}`}>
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
                          {felixo.origem.oficial ? 'oficial' : 'comunidade'}
                          {felixo.avancado ? ' · avançado' : ''}
                          {item.instalado ? ' · instalado' : ''}
                        </span>
                      </p>
                      <p className="text-xs text-zinc-500">{description}</p>
                      {item.peloConector && (
                        <p className="text-xs text-zinc-400">Já conectado pelo claude.ai na sua conta do Claude: ali o app não liga um segundo.</p>
                      )}
                      {item.peloPlugin && (
                        <p className="text-xs text-zinc-400">
                          Já instalado pelo plugin no {item.peloPlugin.join(' e no ')}: ali o app não liga um segundo.
                        </p>
                      )}
                      {item.peloClaudeAi && (
                        <p className="text-xs text-zinc-400">
                          Já conectado pelo claude.ai: o Claude usa essa conexão, com as travas do app, e o app não liga uma segunda.
                        </p>
                      )}
                      {updates
                        .filter((update) => update.id === felixo.id)
                        .map((update) => (
                          <p key={update.nova} className="text-xs text-(--color-warning)">
                            Há a versão {update.nova} (instalada: {update.atual}).{' '}
                            <a href={update.link} target="_blank" rel="noreferrer" className="underline decoration-dotted">
                              Ver o que mudou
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
                          aria-label={`Ver e instalar ${felixo.nome}`}
                          className={BOTAO}
                        >
                          {!item.compativel ? 'Não roda neste sistema' : item.instalado ? 'Reinstalar' : 'Ver e instalar'}
                        </button>
                        {item.instalado && (
                          <button
                            type="button"
                            onClick={() => void handleUninstall(item)}
                            aria-label={`Desinstalar ${felixo.nome}`}
                            className={`${BOTAO} felixo-settings-btn-danger`}
                          >
                            Desinstalar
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
          <span>Mostrar itens avançados, que pedem conhecimento técnico</span>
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

const SEM_INSTALACAO = { nativo: 'função do app', recusado: 'não oferecido', modulo: 'sem MCP', externo: 'pelo claude.ai' }

/** O passo que o login não resolve: o Porkbun recusa o domínio sem o acesso de API ligado. */
function PorkbunLiberarDominios() {
  return (
    <div className="mt-2 text-xs text-zinc-400">
      <p className="font-semibold text-zinc-200">Liberar seus domínios</p>
      <p className="mt-1">
        No login, escolha “Manage, but no purchases” (ou “Read-only”). Depois ligue o acesso de API nos domínios que o agente pode gerenciar.
      </p>
      <a href="https://porkbun.com/account/api" target="_blank" rel="noreferrer" className={`${BOTAO} mt-2`}>
        Abrir o acesso de API no Porkbun
      </a>
      <p className="mt-2">Para saber quais faltam, abra o preset “Meu domínio não funciona (Porkbun)” e pergunte.</p>
    </div>
  )
}

/** Entradas que não instalam servidor: função do app, recusa explicada, módulo sem MCP ou conexão feita fora. */
function McpInfoCard({ item }: { item: McpCatalogItem }) {
  const { felixo, description } = item.entrada
  const tipo = felixo.tipo as keyof typeof SEM_INSTALACAO
  return (
    <li className="felixo-settings-item">
      <p className="text-xs font-medium text-zinc-100">
        {felixo.nome}
        <span className="font-normal text-zinc-500"> · {SEM_INSTALACAO[tipo]}</span>
      </p>
      <p className="text-xs text-zinc-500">{description}</p>
      {felixo.motivo && <p className="text-xs text-(--color-warning)">Por que não: {felixo.motivo}</p>}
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
          Abrir {TOOL_LABELS[felixo.funcao?.abre as CanvasTool]}
        </button>
      )}
      {felixo.conteudo && <p className="text-xs text-zinc-400">Inclui: {felixo.conteudo.join(', ')}.</p>}
      {felixo.riscos && <p className="text-xs text-(--color-warning)">{felixo.riscos.join(' ')}</p>}
      {felixo.naoOferecidos && (
        <p className="text-xs text-zinc-500">Não oferecidos: {felixo.naoOferecidos.join('; ')}.</p>
      )}
      <a
        href={felixo.fontes[0]}
        target="_blank"
        rel="noreferrer"
        className="text-xs text-zinc-400 underline decoration-dotted hover:text-zinc-200"
      >
        Ver a fonte
      </a>
    </li>
  )
}

const INSTALL_STEPS = ['Conferir', 'Configurar e testar', 'Pronto']
const AGENTES = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' }

/** Em que ponto da instalação a pessoa está. */
function InstallSteps({ current }: { current: number }) {
  return (
    <ol className="mt-3 flex flex-wrap gap-2 text-xs" aria-label="Etapas da instalação">
      {INSTALL_STEPS.map((label, index) => {
        const done = index < current || current === INSTALL_STEPS.length - 1
        return (
          <li
            key={label}
            aria-current={index === current ? 'step' : undefined}
            className={`felixo-settings-pill aria-[current=step]:text-zinc-50 ${done ? 'text-(--color-success)' : ''}`}
          >
            {done ? <Check size={11} aria-hidden="true" /> : `${index + 1}.`} {label}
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
const SO_LEITURA_NOTION = 'No modo yolo o agente só lê o Notion: o que cria, edita ou comenta fica de fora.'
const SO_LEITURA_NO_YOLO: Record<string, string> = {
  notion: SO_LEITURA_NOTION,
  'notion-oauth': SO_LEITURA_NOTION,
  'whatsapp-business': 'No modo yolo o agente só consulta a conta: não envia mensagem nem muda nada nela.',
}

function McpInstallFlow({ item, onClose }: { item: McpCatalogItem; onClose: () => void }) {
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
      'Não foi possível instalar.',
    )
    if (aliveRef.current) setStep(result ? 'configurar' : 'confianca')
  }

  /** O que a pessoa marcou; o caminho da pasta e a senha do OBS ficam no processo principal. */
  const marcadas = { usarSenhaDoObs, somenteLeitura: readOnly, ...(felixo.projeto && { projeto: projectLink, alterar: allowWrite }), ...(chaveNotion.conexaoNotion ? chaveNotion : {}) }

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
    const result = await call(() => window.felixo?.mcpCatalog?.pickFolder(felixo.id), 'Não foi possível escolher a pasta.')
    if (result?.pasta && result.pasta !== folder) {
      setFolder(result.pasta)
      retest()
    }
  }

  async function test() {
    setStep('testando')
    const result = await call(() => window.felixo?.mcpCatalog?.test(felixo.id, secrets, marcadas), 'Não foi possível testar.')
    if (!aliveRef.current) return
    setHealth(result?.health ?? null)
    setStep(result ? 'testado' : 'configurar')
  }

  async function finish() {
    setStep('concluindo')
    const result = await call(
      () => window.felixo?.mcpCatalog?.finish(felixo.id, secrets, { ...marcadas, emTodoAgente: everyAgent }),
      'Não foi possível concluir.',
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
    <div className="felixo-settings-item felixo-anim-settings-in mt-3 p-4" aria-label={`Instalação de ${felixo.nome}`} role="group">
      <p className="text-sm font-semibold text-zinc-50">{felixo.nome}</p>
      <p className="mt-0.5 text-xs text-zinc-400">{entrada.description}</p>
      <InstallSteps current={configuring ? 1 : step === 'pronto' ? 2 : 0} />

      {(step === 'confianca' || step === 'instalando') && (
        <>
          {uncurated && (
            <p role="note" data-tone="error" className="felixo-settings-notice mt-3">
              Não curado: veio do registro oficial, onde qualquer pessoa publica. Ninguém da equipe do app conferiu o
              que ele faz.
            </p>
          )}
          <p className={TITULO}>De onde vem</p>
          <p className="text-xs text-zinc-400">
            {uncurated ? 'Publicado por' : felixo.origem.oficial ? 'Feito pelo dono do serviço' : 'Feito pela comunidade'}:{' '}
            {felixo.origem.mantenedor}. Licença: {felixo.origem.licenca}. Versão {entrada.version}.{' '}
            {!uncurated && `Conferido em ${felixo.verificadoEm.split('-').reverse().join('/')}. `}
            {page && (
              <a href={page} target="_blank" rel="noreferrer" className="underline decoration-dotted hover:text-zinc-200">
                Ver a origem
              </a>
            )}
          </p>
          {escolhida && opcoes.length > 1 && (
            <fieldset className="mt-4" disabled={step === 'instalando'}>
              <legend className="text-xs font-semibold text-zinc-200">Como usar</legend>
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
          <p className={TITULO}>O que ele acessa</p>
          <p className="text-xs text-zinc-400">{describeAccess(entrada)}</p>
          {item.navegador !== undefined && (
            <>
              <p className={TITULO}>Navegador</p>
              <p className="text-xs text-zinc-400">
                {item.navegador
                  ? `Usa o ${item.navegador === 'msedge' ? 'Microsoft Edge' : 'Google Chrome'} deste computador, numa janela separada e sem o seu perfil. Nada a baixar.`
                  : felixo.navegador === 'chrome'
                    ? 'Este computador não tem o Google Chrome. Instale o Chrome e volte aqui; o Edge não serve para este MCP.'
                    : 'Este computador não tem Edge nem Chrome: ao instalar, o app baixa o Chromium do Playwright (cerca de 350 MB).'}
              </p>
            </>
          )}
          {semSuporte.length > 0 && (
            <p role="note" data-tone="warn" className="felixo-settings-notice mt-2">
              O {semSuporte.join(' e o ')} ainda {semSuporte.length > 1 ? 'não conseguem entrar neste conector e não o recebem' : 'não consegue entrar neste conector e não o recebe'}.
            </p>
          )}
          <p className={TITULO}>Riscos</p>
          <ul data-tone="warn" className="felixo-settings-notice mt-1.5 list-disc space-y-1" style={{ paddingLeft: 28 }}>
            {felixo.riscos.map((risk) => (
              <li key={risk}>{risk}</li>
            ))}
          </ul>
          {agemFora.length > 0 && (
            <details className="mt-2 text-xs text-zinc-400">
              <summary className="cursor-pointer">
                {agemFora.length === 1 ? '1 ferramenta age' : `${agemFora.length} ferramentas agem`} fora do app (publica, gasta, apaga…)
              </summary>
              <p className="mt-1 break-words">{agemFora.join(', ')}</p>
            </details>
          )}
          {bloqueadas.length > 0 && (
            <p className="mt-2 break-words text-xs text-zinc-300">
              O app não entrega ao agente, nem no modo yolo: {bloqueadas.join(', ')}.
            </p>
          )}
          {liberadas.length > 0 && (
            <details className="mt-2 text-xs text-zinc-300">
              <summary className="cursor-pointer">
                {confirmadas.length > 0
                  ? `O agente lê com ${liberadas.length} ferramentas. No Claude, mais ${confirmadas.length} que mudam algo ou mostram dado sensível, cada uma só com o seu sim; Codex e Gemini só consultam. Nenhuma outra chega, nem a que o serviço criar depois.`
                  : `${felixo.projeto?.aoAlterar ? 'Como vem, só consulta' : 'Só consulta'}: o agente recebe ${liberadas.length} ferramentas de leitura e nenhuma outra, nem a que o serviço criar depois.`}
              </summary>
              <p className="mt-1 break-words text-zinc-400">{liberadas.join(', ')}</p>
            </details>
          )}
          <p className="mt-2 text-xs text-(--color-warning)">
            {semYolo
              ? 'Agente aberto no modo yolo não recebe este MCP.'
              : felixo.confirmarSempre
              ? `No Claude, o app faz o agente perguntar antes de cada ferramenta, mesmo no modo yolo.${semSuporte.length < 2 ? ' No Codex e no Gemini em yolo ele não pergunta: abra sem yolo.' : ''}`
              : felixo.exigeConfirmacao
              ? 'No modo yolo as ferramentas que agem fora ficam de fora do agente; sem yolo, a CLI pede a sua confirmação antes de cada uma.'
              : felixo.confirmacao
              ? `${pedemSim.length > 8 ? `${pedemSim.length} das ferramentas que agem fora` : pedemSim.join(', ')} ${pedemSim.length > 1 ? 'sempre pedem a sua confirmação no Claude, até no modo yolo, e não são entregues' : 'sempre pede a sua confirmação no Claude, até no modo yolo, e não é entregue'} ao Codex nem ao Gemini. ${felixo.ferramentasLivres ? `Só ${felixo.ferramentasLivres.length} ferramentas de consulta rodam sem perguntar; as que o app não conferiu não rodam.` : 'No modo yolo o agente usa as outras ferramentas sem perguntar.'}`
              : confirmadas.length > 0
              ? 'No modo yolo o agente lê sem perguntar; no Claude, o que muda algo continua pedindo o seu sim.'
              : (soLeituraNoYolo ?? `No modo yolo o agente usa ${liberadas.length > 0 ? 'essas' : bloqueadas.length > 0 ? 'as demais' : 'todas as'} ferramentas sem perguntar.`)}
          </p>
          {felixo.autorizacao.tipo === 'conta-github' && (
            <p className="mt-1 text-xs text-zinc-400">
              Por padrão o agente só lê. Essas ferramentas só existem na sessão se você liberar a escrita depois de
              instalar. Mesclar e enviar arquivos pedem o seu “Permitir” no app, a cada vez; as de apagar repositório
              ou arquivo nunca chegam ao agente.
            </p>
          )}
          {(felixo.ferramentasForaDaSessao?.length ?? 0) > 0 && (
            <p className="mt-1 break-words text-xs text-(--color-warning)">
              Atenção: o agente também recebe {felixo.ferramentasForaDaSessao?.join(', ')}, que revela um segredo.
            </p>
          )}
          <p className="mt-1 text-xs text-zinc-400">
            {felixo.autorizacao.tipo.startsWith('conta-')
              ? 'O acesso fica no cofre do app e só chega ao agente pelo ambiente do terminal: não é gravado nos arquivos das CLIs nem aparece na linha de comando.'
              : bloqueadas.length > 0 || liberadas.length > 0
                ? 'Este MCP só chega aos agentes abertos pelo app: nada é gravado nos arquivos das CLIs.'
                : felixo.confirmacao
                ? 'Este MCP não é gravado nos arquivos das CLIs do sistema, onde ninguém pediria a confirmação: só os agentes abertos pelo app o recebem.'
                : 'Senha ou chave fica no cofre do app e chega ao agente pelo ambiente do terminal. Só se você marcar “Também gravar nas CLIs do sistema”, em Meus MCPs, ela vai em texto para a configuração das CLIs.'}
          </p>
          {felixo.avancado && (
            <p className="mt-2 text-xs text-(--color-warning)">Item avançado: pede conhecimento técnico.</p>
          )}
          {felixo.jobLongo && <p className="mt-2 text-xs text-zinc-400">{felixo.jobLongo.descricao}</p>}
          {(felixo.preRequisitos?.length ?? 0) > 0 && (
            <>
              <p className={TITULO}>Antes de instalar, confira</p>
              <ul className="list-disc pl-4 text-xs text-zinc-400">
                {felixo.preRequisitos?.map((need) => <li key={need}>{need}</li>)}
              </ul>
            </>
          )}
          {felixo.aceiteDeTermos?.regras && (
            <>
              <p className={TITULO}>Regras antes de instalar</p>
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
            <span>Li os riscos e conferi o que é preciso.</span>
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
                  Ler os termos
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
                Entendo que ninguém conferiu este servidor
                {felixo.transporte === 'stdio' ? ' e que ele vai executar código neste computador.' : '.'}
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
                {folder ?? 'Nenhuma pasta escolhida. Sem ela, o MCP não é ligado.'}
              </p>
              <button type="button" onClick={() => void pickFolder()} disabled={busy} className={`${BOTAO} mt-1`}>
                {folder ? 'Trocar pasta' : 'Escolher pasta'}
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
                  <span>Só analisar (não alterar arquivos).</span>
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
              <p className="mt-1 break-all text-xs text-zinc-500">Formato: {felixo.projeto.exemplo}</p>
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
              <p className="font-medium text-zinc-100">O app usa a conta do GitHub que você já conectou. Nada para colar.</p>
              <ol className="mt-1 list-decimal pl-4 text-xs text-zinc-400">
                {felixo.autorizacao.passos?.map((passo) => <li key={passo}>{passo}</li>)}
              </ol>
              <button type="button" onClick={() => openSettings('github')} className={`${BOTAO} mt-1`}>
                Abrir Configurações do GitHub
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
                Antes de testar, abra o OBS e confira em Ferramentas → Configurações do servidor WebSocket se “Ativar
                servidor WebSocket” está marcado.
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
                  Usar a senha que o OBS criou. O app lê a configuração do OBS neste computador e guarda a senha no cofre;
                  ela não aparece na tela.
                </span>
              </label>
            </div>
          )}
          {felixo.autorizacao.tipo === 'conta-google' && (
            <div className="felixo-settings-notice mt-4">
              <p className="font-medium text-zinc-100">Nada para colar aqui. O login vem depois de concluir.</p>
              <ol className="mt-1 list-decimal pl-4 text-xs text-zinc-400">
                {felixo.autorizacao.passos?.map((passo) => <li key={passo}>{passo}</li>)}
              </ol>
            </div>
          )}
          {felixo.id === 'notion' && !uncurated && <NotionChaveMcp value={chaveNotion} disabled={busy} onChange={escolherChave} />}
          {!felixo.autorizacao.tipo.startsWith('conta-') && !usarSenhaDoObs && !chaveNotion.conexaoNotion && felixo.segredos?.map((secret) => (
            <div key={secret.nome} className="mt-2">
              <label className="felixo-field-label" htmlFor={`mcp-${felixo.id}-${secret.nome}`}>
                {secret.rotulo}
                {secret.obrigatorio ? '' : ' (opcional)'}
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
              <p className="mt-1 text-xs text-zinc-500">Onde achar: {secret.comoObter}</p>
            </div>
          ))}
          {felixo.autorizacao.tipo === 'nenhuma' && felixo.autorizacao.passos && (
            <>
              <p className={TITULO}>Entrar na sua conta (opcional)</p>
              <ul className="list-disc pl-4 text-xs text-zinc-400">
                {felixo.autorizacao.passos.map((passo) => <li key={passo}>{passo}</li>)}
              </ul>
            </>
          )}
          {needsLogin && (
            <>
              <p className={TITULO}>Como entrar</p>
              <ol className="list-decimal pl-4 text-xs text-zinc-400">
                {felixo.autorizacao.passos?.map((passo) => <li key={passo}>{comLinks(passo)}</li>)}
                <li>No Claude, digite /mcp no terminal do agente, escolha “{felixo.id}” e Authenticate.</li>
              </ol>
              <p className="mt-1 text-xs text-zinc-500">
                {felixo.transporte === 'http'
                  ? 'No Codex, depois de concluir, use “Entrar pelo Codex” na linha deste MCP, na aba Meus MCPs.'
                  : 'No Codex, o app ainda não faz esse login.'}
              </p>
            </>
          )}
          {felixo.aceiteDeTermos ? (
            <p className="mt-2 text-xs text-zinc-400">Só chega ao agente em que você escolher este MCP, ou cujo preset já o pede.</p>
          ) : (
            <label className="mt-2 flex items-start gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={everyAgent}
                disabled={busy}
                onChange={(event) => setEveryAgent(event.target.checked)}
                className="mt-0.5"
              />
              <span>Entregar a todo agente. Sem marcar, escolha o MCP ao abrir o agente ou no preset.</span>
            </label>
          )}
        </>
      )}

      {health && (
        <p role="status" data-tone={health.ok ? 'ok' : 'warn'} className="felixo-settings-notice mt-3">
          {health.ok ? 'Teste aprovado: ' : health.precisaLogin ? '' : 'O teste falhou: '}
          {health.message}
        </p>
      )}
      {health?.imagem && (
        <img
          src={health.imagem}
          alt="Captura da página de teste, tirada pelo navegador do agente"
          className="mt-2 max-w-full rounded-md border border-white/10"
        />
      )}
      {step === 'pronto' && (
        <p role="status" data-tone="ok" className="felixo-settings-notice mt-4">
          Instalado. Vale para os agentes abertos a partir de agora.
        </p>
      )}
      {step === 'pronto' && felixo.id === 'github' && <GithubMcpEscrita />}
      {step === 'pronto' && felixo.id === 'context7' && <Context7Uso />}
      {step === 'pronto' && felixo.id === 'porkbun' && <PorkbunLiberarDominios />}
      {step === 'pronto' && felixo.id === 'godaddy' && (
        <p className="mt-2 text-xs text-zinc-400">
          Abra o preset “Nome e domínio para o meu negócio” e peça ideias de nome ou se um domínio está livre.
        </p>
      )}
      {step === 'pronto' && !uncurated && felixo.id.startsWith('blender') && <BlenderConexao id={felixo.id} />}
      {step === 'pronto' && !uncurated && felixo.id === 'youtube' && <YoutubeConexao />}
      {busy && (
        <p className="mt-3 flex items-center gap-2 text-xs text-zinc-400" aria-live="polite">
          <LoaderCircle size={13} aria-hidden="true" className="shrink-0 animate-spin" />
          {step === 'instalando' ? log || 'Instalando…' : step === 'testando' ? 'Testando…' : 'Concluindo…'}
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
            Instalar
          </button>
        )}
        {configuring && (
          <>
            <button type="button" onClick={() => void test()} disabled={busy || needsFolder || needsAccount || needsProject || faltaPermitirEscrita} className={step === 'testado' ? BOTAO : `${BOTAO} felixo-settings-btn-primary`}>
              {health ? 'Testar de novo' : 'Testar'}
            </button>
            {step === 'testado' && (
              <button type="button" onClick={() => void finish()} disabled={busy} className={`${BOTAO} felixo-settings-btn-primary`}>
                {health?.ok || health?.precisaLogin ? 'Concluir' : 'Cadastrar mesmo com a falha'}
              </button>
            )}
          </>
        )}
        <button type="button" onClick={onClose} className={BOTAO}>
          {step === 'pronto' ? 'Voltar ao catálogo' : 'Cancelar'}
        </button>
      </div>
    </div>
  )
}

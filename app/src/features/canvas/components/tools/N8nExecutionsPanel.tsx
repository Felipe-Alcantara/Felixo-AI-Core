import { useEffect, useRef, useState } from 'react'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import { openSettings } from '../../../settings/settings-events'
import type { N8nActionResult, N8nExecution, N8nExecutionsResult } from '../../../settings/topicos/n8n-types'
import { webviewProfilesStore } from '../../services/webview-profiles-store'
import { dataDaFalha, falhasNovas } from '../../services/n8n-executions'
import type { N8nExecutionsNodeData } from '../../types'
import type { MessageKey } from '../../../i18n/messages.pt-BR'
import { useI18n } from '../../../i18n/useI18n'
import { getLocale, translate } from '../../../i18n/i18n-store'

const INTERVALO_MS = 15_000
const RECUO_MAX_MS = 5 * 60_000

const SITUACAO: Record<string, { chave: MessageKey; cor: string }> = {
  success: { chave: 'n8n.sucesso', cor: 'text-emerald-400' },
  error: { chave: 'n8n.erro', cor: 'text-red-400' },
  crashed: { chave: 'n8n.travou', cor: 'text-red-400' },
  running: { chave: 'n8n.rodando', cor: 'text-sky-400' },
  waiting: { chave: 'n8n.esperando', cor: 'text-amber-400' },
  canceled: { chave: 'n8n.cancelada', cor: 'text-zinc-400' },
  new: { chave: 'n8n.naFila', cor: 'text-zinc-400' },
}

const FORA: Record<string, MessageKey> = {
  'sem-docker': 'n8nExecucoes.semDocker',
  'docker-parado': 'n8n.dockerParado',
  'nao-instalado': 'n8n.naoInstalado',
  parado: 'n8n.desligado',
  ligando: 'n8nExecucoes.ligando',
  'com-erro': 'n8n.conteiner',
  'sem-resposta': 'n8n.semResposta',
}

const BOTAO = 'felixo-btn rounded-md bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 ring-1 ring-white/10 hover:bg-zinc-700 disabled:opacity-50'

function duracao(ms: number | null) {
  if (ms === null) return '—'
  if (ms < 100) return '<0,1 s'
  if (ms < 60_000) return `${(ms / 1000).toLocaleString(getLocale(), { maximumFractionDigits: 1 })} s`
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`
}

const inicio = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(getLocale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'

type Props = {
  workflowId?: string
  falhasVistasAte?: string
  onChange: (patch: Partial<N8nExecutionsNodeData>) => void
  /** Quantas falhas a pessoa ainda não viu, para o bloco se destacar. */
  onFalhasNovas: (quantas: number) => void
}

/**
 * Conteúdo do bloco "Execuções do n8n". Consulta só com o bloco na tela e o app em primeiro plano,
 * e recua enquanto o n8n está fora, sem chave ou respondendo com erro.
 */
export function N8nExecutionsPanel({ workflowId, falhasVistasAte, onChange, onFalhasNovas }: Props) {
  const { t } = useI18n()
  const n8n = window.felixo?.n8n
  const raiz = useRef<HTMLDivElement>(null)
  const [naTela, setNaTela] = useState(true)
  const [appVisivel, setAppVisivel] = useState(() => document.visibilityState !== 'hidden')
  const [dados, setDados] = useState<N8nExecutionsResult | null>(null)
  const [versao, setVersao] = useState(0)
  const [aviso, setAviso] = useState<string | null>(null)
  const [confirmar, setConfirmar] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    const aoMudarVisibilidade = () => setAppVisivel(document.visibilityState !== 'hidden')
    const aoMudarConfiguracao = () => setVersao((v) => v + 1)
    document.addEventListener('visibilitychange', aoMudarVisibilidade)
    window.addEventListener('felixo:n8n-mudou', aoMudarConfiguracao)
    const observador =
      typeof IntersectionObserver === 'undefined' || !raiz.current
        ? null
        : new IntersectionObserver((entradas) => setNaTela(entradas.some((e) => e.isIntersecting)))
    if (raiz.current) observador?.observe(raiz.current)
    return () => {
      document.removeEventListener('visibilitychange', aoMudarVisibilidade)
      window.removeEventListener('felixo:n8n-mudou', aoMudarConfiguracao)
      observador?.disconnect()
    }
  }, [])

  const consultando = naTela && appVisivel
  useEffect(() => {
    if (!n8n || !consultando) return undefined
    let cancelado = false
    let timer: number | undefined
    let falhas = 0
    const consultar = async () => {
      const r: N8nExecutionsResult = await n8n
        .executions({ workflowId })
        .catch(() => ({ ok: false, message: translate('n8n.falhaPrincipal') }))
      if (cancelado) return
      // Numa falha passageira a última lista continua na tela, com o aviso em cima.
      setDados((atual) => (!r.ok && atual?.execucoes ? { ...atual, ok: false, message: r.message } : r))
      falhas = r.ok && r.estado === 'rodando' && !r.semChave ? 0 : falhas + 1
      timer = window.setTimeout(consultar, Math.min(INTERVALO_MS * 2 ** falhas, RECUO_MAX_MS))
    }
    void consultar()
    return () => {
      cancelado = true
      window.clearTimeout(timer)
    }
  }, [n8n, consultando, workflowId, versao])

  const execucoes = dados?.execucoes
  const novas = falhasNovas(execucoes ?? [], falhasVistasAte)
  const quantasNovas = novas.length

  useEffect(() => {
    onFalhasNovas(quantasNovas)
  }, [quantasNovas, onFalhasNovas])

  // Primeira leitura do bloco: o que já tinha falhado antes não conta como novidade.
  const semMarca = Boolean(execucoes) && !falhasVistasAte
  useEffect(() => {
    if (semMarca) onChange({ falhasVistasAte: new Date().toISOString() })
  }, [semMarca, onChange])

  if (!n8n) return <p className="text-xs text-zinc-500">{t('n8n.soApp')}</p>

  async function executar(acao: () => Promise<N8nActionResult>) {
    setOcupado(true)
    setAviso(null)
    setConfirmar(null)
    const r = await acao().catch(() => ({ ok: false, message: translate('n8n.falhaPrincipal') }))
    setAviso(r.message ?? (r.ok ? null : translate('n8nExecucoes.naoDeuCerto')))
    setOcupado(false)
    setVersao((v) => v + 1)
  }

  async function abrir(execucao?: N8nExecution) {
    const r = await n8n!
      .openEditor(execucao ? { workflowId: execucao.workflowId, executionId: execucao.id } : undefined)
      .catch(() => ({ ok: false, message: translate('n8n.falhaEditor') }))
    if (!r.ok) return setAviso(r.message ?? translate('n8n.falhaEditor'))
    // O main pode ter criado o perfil "n8n" agora.
    void webviewProfilesStore.refresh()
  }

  const estado = dados?.estado
  const fora = estado && estado !== 'rodando'
  const configurar = (
    <button type="button" onClick={() => openSettings('integracoes', 'n8n')} className={BOTAO}>
      {t('n8n.abrirConfiguracoes')}
    </button>
  )

  return (
    <div ref={raiz} className="flex h-full min-h-0 flex-col gap-2 text-xs">
      {!dados && <p className="text-zinc-500">{t('n8n.lendo')}</p>}

      {(aviso || (dados && !dados.ok && dados.message)) && (
        <p role="status" className="rounded-sm bg-amber-500/10 p-2 text-[11px] text-amber-300">
          {aviso ?? dados?.message}
        </p>
      )}

      {fora && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-zinc-300">{t(FORA[estado] ?? 'n8n.indisponivel')}</p>
          {estado === 'parado' && (
            <button type="button" disabled={ocupado} onClick={() => void executar(() => n8n.start())} className={BOTAO}>
              {t('n8nExecucoes.ligar')}
            </button>
          )}
          <button type="button" disabled={ocupado} onClick={() => setVersao((v) => v + 1)} className={BOTAO}>
            {t('n8n.verificar')}
          </button>
          {estado === 'nao-instalado' && configurar}
        </div>
      )}

      {(dados?.semChave || dados?.chaveRecusada) && (
        <div className="space-y-2 text-zinc-300">
          <p>
            {t('n8n.precisaChave')}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => void abrir()} className={BOTAO}>
              {t('n8nExecucoes.abrirEditor')}
            </button>
            {configurar}
          </div>
        </div>
      )}

      {execucoes && !fora && !dados?.semChave && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-48 flex-1">
              <FelixoSelect
                aria-label={t('n8n.filtrar')}
                value={workflowId ?? ''}
                onChange={(id) => onChange({ workflowId: id || undefined })}
                options={[
                  { value: '', label: t('n8n.todos') },
                  ...(dados?.workflows ?? []).map((w) => ({ value: w.id, label: w.name })),
                ]}
                searchable
              />
            </div>
            <button type="button" onClick={() => setVersao((v) => v + 1)} className={BOTAO}>
              {t('n8nExecucoes.atualizar')}
            </button>
            {quantasNovas > 0 && (
              <button type="button" onClick={() => onChange({ falhasVistasAte: dataDaFalha(novas) })} className={BOTAO}>
                {quantasNovas === 1 ? t('n8n.marcarUma') : t('n8n.marcarVarias', { quantasNovas })}
              </button>
            )}
          </div>

          {execucoes.length === 0 ? (
            <p className="text-zinc-500">{t('n8n.nenhuma')}</p>
          ) : (
            <ul aria-label={t('n8n.recentes')} className="min-h-0 flex-1 divide-y divide-white/5 overflow-auto">
              {execucoes.map((execucao) => {
                const situacao = SITUACAO[execucao.status]
                const emCurso = execucao.status === 'running' || execucao.status === 'waiting'
                const falhou = execucao.status === 'error' || execucao.status === 'crashed' || execucao.status === 'canceled'
                const verbo = emCurso ? t('n8n.parar') : t('n8n.repetir')
                return (
                  <li key={execucao.id} className="flex items-start gap-2 py-1.5">
                    <button
                      type="button"
                      onClick={() => void abrir(execucao)}
                      title={t('n8n.abrirNoEditor')}
                      className="min-w-0 flex-1 rounded-sm text-left hover:bg-white/5"
                    >
                      <span className="flex items-center gap-2">
                        <span className={`w-16 shrink-0 font-medium ${situacao?.cor ?? 'text-zinc-400'}`}>{situacao ? t(situacao.chave) : execucao.status}</span>
                        <span className="min-w-0 flex-1 truncate text-zinc-100">{execucao.workflowName}</span>
                        <span className="shrink-0 text-zinc-500">{inicio(execucao.startedAt)}</span>
                        <span className="w-20 shrink-0 text-right text-zinc-500">{duracao(execucao.durationMs)}</span>
                      </span>
                      {execucao.erro && <span className="block truncate pl-18 text-[11px] text-red-300/80">{execucao.erro}</span>}
                    </button>
                    {/* Largura fixa também sem botão, para as colunas alinharem. */}
                    {!(emCurso || falhou) && <span className="w-18 shrink-0" />}
                    {(emCurso || falhou) &&
                      (confirmar === execucao.id ? (
                        <span className="flex shrink-0 gap-1">
                          <button
                            type="button"
                            disabled={ocupado}
                            onClick={() =>
                              void executar(() =>
                                (emCurso ? n8n.stopExecution : n8n.retryExecution)({ id: execucao.id, confirmed: true }),
                              )
                            }
                            className={BOTAO}
                          >
                            {t('n8n.confirmar')}
                          </button>
                          <button type="button" onClick={() => setConfirmar(null)} className={BOTAO}>
                            {t('n8n.cancelar')}
                          </button>
                        </span>
                      ) : (
                        <button type="button" onClick={() => setConfirmar(execucao.id)} className={`${BOTAO} w-18 shrink-0`}>
                          {verbo}
                        </button>
                      ))}
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

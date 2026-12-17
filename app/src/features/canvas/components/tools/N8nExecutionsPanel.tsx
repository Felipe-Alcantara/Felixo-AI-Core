import { useEffect, useRef, useState } from 'react'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import { openSettings } from '../../../settings/settings-events'
import type { N8nActionResult, N8nExecution, N8nExecutionsResult } from '../../../settings/topicos/n8n-types'
import { webviewProfilesStore } from '../../services/webview-profiles-store'
import { dataDaFalha, falhasNovas } from '../../services/n8n-executions'
import type { N8nExecutionsNodeData } from '../../types'

const INTERVALO_MS = 15_000
const RECUO_MAX_MS = 5 * 60_000

const SITUACAO: Record<string, { texto: string; cor: string }> = {
  success: { texto: 'Sucesso', cor: 'text-emerald-400' },
  error: { texto: 'Erro', cor: 'text-red-400' },
  crashed: { texto: 'Travou', cor: 'text-red-400' },
  running: { texto: 'Rodando', cor: 'text-sky-400' },
  waiting: { texto: 'Esperando', cor: 'text-amber-400' },
  canceled: { texto: 'Cancelada', cor: 'text-zinc-400' },
  new: { texto: 'Na fila', cor: 'text-zinc-400' },
}

const FORA: Record<string, string> = {
  'sem-docker': 'O Docker não está instalado neste computador.',
  'docker-parado': 'O Docker não está rodando. Abra o Docker Desktop.',
  'nao-instalado': 'O n8n ainda não foi instalado nem conectado.',
  parado: 'O n8n está desligado.',
  ligando: 'O n8n está ligando…',
  'com-erro': 'O contêiner do n8n está com erro.',
  'sem-resposta': 'O endereço do seu n8n não respondeu.',
}

const BOTAO = 'felixo-btn rounded-md bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 ring-1 ring-white/10 hover:bg-zinc-700 disabled:opacity-50'

function duracao(ms: number | null) {
  if (ms === null) return '—'
  if (ms < 100) return '<0,1 s'
  if (ms < 60_000) return `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`
}

const inicio = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'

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
        .catch(() => ({ ok: false, message: 'Não foi possível falar com o processo principal.' }))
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

  if (!n8n) return <p className="text-xs text-zinc-500">O n8n só está disponível no aplicativo.</p>

  async function executar(acao: () => Promise<N8nActionResult>) {
    setOcupado(true)
    setAviso(null)
    setConfirmar(null)
    const r = await acao().catch(() => ({ ok: false, message: 'Não foi possível falar com o processo principal.' }))
    setAviso(r.message ?? (r.ok ? null : 'Não deu certo.'))
    setOcupado(false)
    setVersao((v) => v + 1)
  }

  async function abrir(execucao?: N8nExecution) {
    const r = await n8n!
      .openEditor(execucao ? { workflowId: execucao.workflowId, executionId: execucao.id } : undefined)
      .catch(() => ({ ok: false, message: 'Não foi possível abrir o editor.' }))
    if (!r.ok) return setAviso(r.message ?? 'Não foi possível abrir o editor.')
    // O main pode ter criado o perfil "n8n" agora.
    void webviewProfilesStore.refresh()
  }

  const estado = dados?.estado
  const fora = estado && estado !== 'rodando'
  const configurar = (
    <button type="button" onClick={() => openSettings('integracoes', 'n8n')} className={BOTAO}>
      Abrir Configurações
    </button>
  )

  return (
    <div ref={raiz} className="flex h-full min-h-0 flex-col gap-2 text-xs">
      {!dados && <p className="text-zinc-500">Lendo as execuções…</p>}

      {(aviso || (dados && !dados.ok && dados.message)) && (
        <p role="status" className="rounded-sm bg-amber-500/10 p-2 text-[11px] text-amber-300">
          {aviso ?? dados?.message}
        </p>
      )}

      {fora && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-zinc-300">{FORA[estado] ?? 'O n8n não está disponível.'}</p>
          {estado === 'parado' && (
            <button type="button" disabled={ocupado} onClick={() => void executar(() => n8n.start())} className={BOTAO}>
              Ligar
            </button>
          )}
          <button type="button" disabled={ocupado} onClick={() => setVersao((v) => v + 1)} className={BOTAO}>
            Verificar de novo
          </button>
          {estado === 'nao-instalado' && configurar}
        </div>
      )}

      {(dados?.semChave || dados?.chaveRecusada) && (
        <div className="space-y-2 text-zinc-300">
          <p>
            Para listar as execuções, o app precisa de uma chave de API: no editor do n8n, em Settings → n8n API, crie a
            chave e cole nas Configurações do app.
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => void abrir()} className={BOTAO}>
              Abrir editor do n8n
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
                aria-label="Filtrar por workflow"
                value={workflowId ?? ''}
                onChange={(id) => onChange({ workflowId: id || undefined })}
                options={[
                  { value: '', label: 'Todos os workflows' },
                  ...(dados?.workflows ?? []).map((w) => ({ value: w.id, label: w.name })),
                ]}
                searchable
              />
            </div>
            <button type="button" onClick={() => setVersao((v) => v + 1)} className={BOTAO}>
              Atualizar
            </button>
            {quantasNovas > 0 && (
              <button type="button" onClick={() => onChange({ falhasVistasAte: dataDaFalha(novas) })} className={BOTAO}>
                Marcar {quantasNovas === 1 ? 'a falha' : `as ${quantasNovas} falhas`} como vista{quantasNovas === 1 ? '' : 's'}
              </button>
            )}
          </div>

          {execucoes.length === 0 ? (
            <p className="text-zinc-500">Nenhuma execução ainda.</p>
          ) : (
            <ul aria-label="Execuções recentes" className="min-h-0 flex-1 divide-y divide-white/5 overflow-auto">
              {execucoes.map((execucao) => {
                const situacao = SITUACAO[execucao.status] ?? { texto: execucao.status, cor: 'text-zinc-400' }
                const emCurso = execucao.status === 'running' || execucao.status === 'waiting'
                const falhou = execucao.status === 'error' || execucao.status === 'crashed' || execucao.status === 'canceled'
                const verbo = emCurso ? 'Parar' : 'Repetir'
                return (
                  <li key={execucao.id} className="flex items-start gap-2 py-1.5">
                    <button
                      type="button"
                      onClick={() => void abrir(execucao)}
                      title="Abrir no editor do n8n"
                      className="min-w-0 flex-1 rounded-sm text-left hover:bg-white/5"
                    >
                      <span className="flex items-center gap-2">
                        <span className={`w-16 shrink-0 font-medium ${situacao.cor}`}>{situacao.texto}</span>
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
                            Confirmar
                          </button>
                          <button type="button" onClick={() => setConfirmar(null)} className={BOTAO}>
                            Cancelar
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

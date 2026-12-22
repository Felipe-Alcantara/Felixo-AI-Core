import { useCallback, useEffect, useId, useState } from 'react'
import { Workflow } from 'lucide-react'
import { webviewProfilesStore } from '../../canvas/services/webview-profiles-store'
import { translate } from '../../i18n/i18n-store'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import { useI18n } from '../../i18n/useI18n'
import { FelixoToggle } from '../../shared/components/FelixoToggle'
import { SettingsHeader } from '../SettingsSection'
import { closeSettings } from '../settings-events'
import { AdvancedOptions } from './comum'
import { N8nAgentesSection } from './N8nAgentes'
import type { N8nActionResult, N8nProgress, N8nStatus } from './n8n-types'

const ESTADO: Record<N8nStatus['estado'], MessageKey> = {
  'sem-docker': 'n8n.estado.semDocker',
  'docker-parado': 'n8n.estado.dockerParado',
  'nao-instalado': 'n8n.estado.naoInstalado',
  parado: 'n8n.estado.parado',
  ligando: 'n8n.estado.ligando',
  rodando: 'n8n.estado.rodando',
  'com-erro': 'n8n.estado.comErro',
  'sem-resposta': 'n8n.estado.semResposta',
}

const BOTAO = 'felixo-btn felixo-settings-btn'
const PERIGO = 'felixo-btn felixo-settings-btn felixo-settings-btn-danger'

/**
 * Workflows do n8n: a instância oficial do n8n, instalada pelo Docker ou conectada por URL, e o
 * editor dela num bloco Página Web. O n8n tem licença própria (Sustainable Use): uso pessoal ou interno.
 */
export function N8nSection() {
  const { t } = useI18n()
  const n8n = window.felixo?.n8n
  const urlId = useId()
  const [status, setStatus] = useState<N8nStatus | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [mensagem, setMensagem] = useState<{ ok: boolean; texto: string } | null>(null)
  const [confirmar, setConfirmar] = useState<'instalar' | 'apagar' | 'runners' | 'atualizar' | null>(null)
  const [url, setUrl] = useState('')
  const [chave, setChave] = useState('')
  const chaveId = useId()
  const [progresso, setProgresso] = useState<N8nProgress | null>(null)

  const aplicar = useCallback((r: Awaited<ReturnType<NonNullable<typeof n8n>['status']>> | null) => {
    if (r?.ok && r.status) setStatus(r.status)
    else setMensagem({ ok: false, texto: r?.message ?? translate('n8n.erroEstado') })
  }, [])

  const recarregar = async () => aplicar((await n8n?.status().catch(() => null)) ?? null)

  useEffect(() => {
    let cancelado = false
    n8n
      ?.status()
      .catch(() => null)
      .then((r) => {
        if (!cancelado) aplicar(r)
      })
    return () => {
      cancelado = true
    }
  }, [n8n, aplicar])

  // Vem do main, então a barra reaparece se a tela for reaberta no meio do download.
  useEffect(
    () =>
      n8n?.onProgress((novo) => {
        setProgresso(novo)
        // Acabou (ou passou a baixar sem contagem): quem reabriu a tela não tem o resultado da ação.
        if (!novo) n8n.status().catch(() => null).then(aplicar)
      }),
    [n8n, aplicar],
  )

  // "Ligando" não é estado final: o n8n leva alguns segundos para responder ao /healthz.
  const ligando = status?.estado === 'ligando'
  useEffect(() => {
    if (!ligando) return undefined
    const timer = window.setInterval(() => {
      n8n?.status().catch(() => null).then(aplicar)
    }, 3000)
    return () => window.clearInterval(timer)
  }, [ligando, n8n, aplicar])

  if (!n8n) return <p className="text-xs text-zinc-500">{t('n8n.soNoApp')}</p>

  async function executar(rotulo: string, acao: () => Promise<N8nActionResult>) {
    setOcupado(rotulo)
    setMensagem(null)
    setConfirmar(null)
    try {
      const r = await acao()
      if (r.message || !r.ok) setMensagem({ ok: r.ok, texto: r.message ?? t('n8n.naoDeuCerto') })
    } catch {
      setMensagem({ ok: false, texto: t('n8n.semProcesso') })
    } finally {
      setOcupado(null)
      // O bloco de execuções relê na hora (ligou, desligou ou salvou a chave).
      window.dispatchEvent(new Event('felixo:n8n-mudou'))
      await recarregar()
    }
  }

  async function abrirEditor() {
    const r = await n8n!.openEditor().catch(() => ({ ok: false, message: t('n8n.erroEditor') }))
    if (!r.ok) return setMensagem({ ok: false, texto: r.message ?? t('n8n.erroEditor') })
    // O main pode ter criado o perfil "n8n" agora: sem reler a lista, o bloco diria "Perfil removido".
    void webviewProfilesStore.refresh()
    // A Página Web nasce no canvas, atrás deste diálogo.
    closeSettings()
  }

  const travado = ocupado !== null || progresso !== null
  const baixouTudo = progresso !== null && progresso.baixadoMb >= progresso.totalMb
  const local = status?.modo === 'local'
  const remoto = status?.modo === 'remoto'
  const ligado = status?.estado === 'rodando' || status?.estado === 'ligando'

  return (
    <section aria-label={t('n8n.titulo')}>
      <SettingsHeader icon={Workflow} title={t('n8n.titulo')}>
        {t('n8n.ajuda')}
      </SettingsHeader>

      <p role="status" data-tone={status?.estado === 'rodando' ? 'ok' : undefined} className="felixo-settings-notice mt-3 font-medium">
        {status ? (remoto ? `${t('n8n.conectadoA', { url: status.url })} ${t(ESTADO[status.estado])}` : t(ESTADO[status.estado])) : t('config.lendo')}
        {ocupado && <span className="ml-1">{ocupado}</span>}
      </p>
      {/* Fora do role="status": o leitor de tela não repete a cada MB. */}
      {progresso && (
        <div className="mt-2 text-xs text-zinc-400">
          <p>
            {baixouTudo
              ? t('n8n.baixado', { total: progresso.totalMb })
              : t('n8n.baixando', { baixado: progresso.baixadoMb, total: progresso.totalMb })}
          </p>
          <div
            className="mt-1 h-1 overflow-hidden rounded-full bg-white/10"
            role="progressbar"
            aria-label={t('n8n.download')}
            aria-valuenow={progresso.baixadoMb}
            aria-valuemin={0}
            aria-valuemax={progresso.totalMb}
            aria-valuetext={t('n8n.progresso', { baixado: progresso.baixadoMb, total: progresso.totalMb })}
          >
            <div
              className="h-full rounded-full bg-(--f-core-active) transition-[width] duration-300"
              style={{ width: `${Math.min(100, (progresso.baixadoMb / progresso.totalMb) * 100)}%` }}
            />
          </div>
        </div>
      )}
      {mensagem && (
        <p data-tone={mensagem.ok ? 'ok' : 'error'} className="felixo-settings-notice mt-2">
          {mensagem.texto}
        </p>
      )}

      {status?.estado === 'sem-docker' && (
        <p className="mt-2 text-xs leading-relaxed text-zinc-400">
          {t('n8n.semDocker')}
        </p>
      )}
      {status?.estado === 'docker-parado' && (
        <button type="button" disabled={travado} onClick={() => void executar(t('n8n.verificando'), async () => ({ ok: true }))} className={`${BOTAO} mt-2`}>
          {t('n8n.verificarDeNovo')}
        </button>
      )}

      {status?.estado === 'nao-instalado' && confirmar !== 'instalar' && (
        <button type="button" disabled={travado} onClick={() => setConfirmar('instalar')} className={`${BOTAO} felixo-settings-btn-primary mt-3`}>
          {t('n8n.instalar')}
        </button>
      )}
      {confirmar === 'instalar' && status && (
        <div className="felixo-settings-item felixo-anim-settings-in mt-3 text-xs leading-relaxed text-zinc-300">
          <p>
            {t('n8n.instalar.antes')} <code>{status.imagem.nome}</code> {t('n8n.instalar.depois', { mb: status.imagem.tamanhoMb })}
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => void executar(t('n8n.instalando'), () => n8n.install({ confirmed: true }))} className={`${BOTAO} felixo-settings-btn-primary`}>
              {t('n8n.baixarInstalar')}
            </button>
            <button type="button" autoFocus onClick={() => setConfirmar(null)} className={BOTAO}>
              {t('config.cancelar')}
            </button>
          </div>
        </div>
      )}

      {(local || remoto) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {(ligado || remoto) && (
            <button type="button" disabled={travado} onClick={() => void abrirEditor()} className={`${BOTAO} felixo-settings-btn-primary`}>
              {t('n8n.abrirEditor')}
            </button>
          )}
          {local && status?.estado === 'parado' && (
            <button type="button" disabled={travado} onClick={() => void executar(t('n8n.ligando'), () => n8n.start())} className={`${BOTAO} felixo-settings-btn-primary`}>
              {t('n8n.ligar')}
            </button>
          )}
          {local && ligado && (
            <button type="button" disabled={travado} onClick={() => void executar(t('n8n.desligando'), () => n8n.stop())} className={BOTAO}>
              {t('n8n.desligar')}
            </button>
          )}
          {remoto && (
            <button type="button" disabled={travado} onClick={() => void executar('', () => n8n.disconnect())} className={BOTAO}>
              {t('n8n.desconectar')}
            </button>
          )}
        </div>
      )}

      {(local || remoto) && status && (
        <N8nAgentesSection status={status} travado={travado} executar={executar} setMcpToken={n8n.setMcpToken} clearMcpToken={n8n.clearMcpToken} />
      )}

      {local && status?.runnersExternos === false && (
        <div data-tone="warn" className="felixo-settings-notice mt-3">
          <p>
            {t('n8n.runners.ajuda')}
          </p>
          {confirmar !== 'runners' ? (
            <button type="button" disabled={travado} onClick={() => setConfirmar('runners')} className={`${BOTAO} mt-2`}>
              {t('n8n.runners.separar')}
            </button>
          ) : (
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => void executar(t('n8n.runners.recriando'), () => n8n.enableExternalRunners({ confirmed: true }))}
                className={BOTAO}
              >
                {t('n8n.runners.recriar')}
              </button>
              <button type="button" autoFocus onClick={() => setConfirmar(null)} className={BOTAO}>
                {t('config.cancelar')}
              </button>
            </div>
          )}
        </div>
      )}

      {local && status?.podeAtualizar && (
        <div data-tone="warn" className="felixo-settings-notice mt-3">
          <p>
            {t('n8n.versaoNova', { nova: status.imagem.versao, atual: status.versaoInstalada ?? '' })}
          </p>
          {confirmar !== 'atualizar' ? (
            <button type="button" disabled={travado} onClick={() => setConfirmar('atualizar')} className={`${BOTAO} mt-2`}>
              {t('n8n.atualizar')}
            </button>
          ) : (
            <>
              <p className="mt-2">
                {t('n8n.atualizar.ajuda', { mb: status.imagem.tamanhoMb })}
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => void executar(t('n8n.atualizando'), () => n8n.update({ confirmed: true }))}
                  className={BOTAO}
                >
                  {t('n8n.copiarAtualizar')}
                </button>
                <button type="button" autoFocus onClick={() => setConfirmar(null)} className={BOTAO}>
                  {t('config.cancelar')}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {local && status && (
        <>
          <div className="felixo-settings-item my-3 flex items-center justify-between gap-3">
            <span className="text-xs text-zinc-200">
              {t('n8n.iniciarAjuda')}
            </span>
            <FelixoToggle
              checked={status.iniciaComComputador ?? true}
              onChange={(ligar) => void executar('', () => n8n.setAutostart(ligar))}
              label={t('n8n.iniciar')}
              disabled={travado}
            />
          </div>
          <AdvancedOptions>
            <p className="text-xs text-zinc-500">
              {t('n8n.versao', { versao: status.versaoInstalada ?? status.imagem.versao })}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={travado} onClick={() => void executar(t('n8n.desinstalando'), () => n8n.uninstall())} className={BOTAO}>
                {t('n8n.desinstalar')}
              </button>
              {confirmar !== 'apagar' ? (
                <button type="button" disabled={travado} onClick={() => setConfirmar('apagar')} className={PERIGO}>
                  {t('n8n.apagarDados')}
                </button>
              ) : (
                <>
                  <button type="button" onClick={() => void executar(t('n8n.apagando'), () => n8n.deleteData({ confirmed: true }))} className={PERIGO}>
                    {t('n8n.apagarTudo')}
                  </button>
                  <button type="button" autoFocus onClick={() => setConfirmar(null)} className={BOTAO}>
                    {t('config.cancelar')}
                  </button>
                </>
              )}
            </div>
          </AdvancedOptions>
        </>
      )}

      {status && (local || remoto) && status.estado !== 'nao-instalado' && (
        <div className="mt-3">
          <label htmlFor={chaveId} className="felixo-field-label">
            {t('n8n.chave.rotulo')}
          </label>
          {status.temChave ? (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span>{t('n8n.chave.salva')}</span>
              <button type="button" disabled={travado} onClick={() => void executar('', () => n8n.clearApiKey())} className={BOTAO}>
                {t('n8n.chave.remover')}
              </button>
            </div>
          ) : (
            <>
              <div className="flex gap-2">
                <input
                  id={chaveId}
                  type="password"
                  autoComplete="off"
                  value={chave}
                  onChange={(event) => setChave(event.target.value)}
                  className="felixo-control min-w-0 flex-1 text-xs"
                />
                <button
                  type="button"
                  disabled={travado || !chave.trim()}
                  onClick={() => void executar(t('n8n.chave.testando'), () => n8n.setApiKey(chave.trim())).then(() => setChave(''))}
                  className={BOTAO}
                >
                  {t('n8n.chave.salvar')}
                </button>
              </div>
              <p className="mt-1 text-xs text-zinc-500">
                {t('n8n.chave.onde')}
              </p>
            </>
          )}
        </div>
      )}

      {status && !local && !remoto && (
        <div className="mt-3">
          <label htmlFor={urlId} className="felixo-field-label">
            {t('n8n.endereco')}
          </label>
          <div className="flex gap-2">
            <input
              id={urlId}
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder={t('n8n.enderecoExemplo')}
              className="felixo-control min-w-0 flex-1 text-xs"
            />
            <button
              type="button"
              disabled={travado || !url.trim()}
              onClick={() => void executar(t('n8n.conectando'), () => n8n.connectUrl(url.trim()))}
              className={BOTAO}
            >
              {t('n8n.conectar')}
            </button>
          </div>
          <p className="mt-1 text-xs text-zinc-500">{t('n8n.enderecoAjuda')}</p>
        </div>
      )}
    </section>
  )
}

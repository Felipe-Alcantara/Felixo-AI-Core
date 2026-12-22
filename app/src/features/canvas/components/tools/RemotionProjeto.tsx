import { useCallback, useEffect, useState } from 'react'
import { closeSettings } from '../../../settings/settings-events'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import { getWebpageOpener } from '../../../shared/links/link-chooser-store'
import { acompanharPrevia } from '../../hooks/usePreviaDoRemotion'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

const BOTAO = 'felixo-btn felixo-settings-btn'
const LICENCA = 'https://www.remotion.pro/license'

type Estado = { pasta: string | null; renderiza: boolean; criando: boolean; studio: string | null }

/**
 * O projeto de vídeo do Remotion: pergunta a licença, cria o projeto na pasta que a pessoa escolhe
 * e abre a prévia num bloco Página Web. Tudo roda no processo principal (`remotion-projeto.cjs`).
 */
export function RemotionProjeto() {
  const { t } = useI18n()
  const [estado, setEstado] = useState<Estado | null>(null)
  const [empresaGrande, setEmpresaGrande] = useState<boolean | null>(null)
  const [ocupado, setOcupado] = useState<'criar' | 'previa' | 'outro' | null>(null)
  const [andamento, setAndamento] = useState('')
  const [aviso, setAviso] = useState<{ ok: boolean; message: string } | null>(null)

  const ler = useCallback(
    () =>
      window.felixo?.remotion?.estado().then((lido) => {
        if (!lido.ok) return
        setEstado({ pasta: lido.pasta ?? null, renderiza: lido.renderiza !== false, criando: lido.criando === true, studio: lido.studio ?? null })
      }),
    [],
  )

  useEffect(() => {
    void ler()
  }, [ler])
  // Reaberta com a criação em andamento, a tela não tem o pedido para esperar: relê até terminar.
  const acompanhar = estado?.criando === true && ocupado === null
  useEffect(() => {
    if (!acompanhar) return
    const relogio = window.setInterval(() => void ler(), 2000)
    return () => window.clearInterval(relogio)
  }, [acompanhar, ler])
  useEffect(
    () =>
      window.felixo?.remotion?.onProgresso((texto) => {
        const linha = texto.trim().split('\n').at(-1)
        if (linha) setAndamento(linha)
      }),
    [],
  )

  async function pedir<T extends { ok: boolean; message?: string }>(quem: 'criar' | 'previa' | 'outro', acao: () => Promise<T> | undefined, falha: string) {
    setOcupado(quem)
    setAviso(null)
    try {
      const resposta = await acao()
      if (resposta?.ok) return resposta
      setAviso({ ok: false, message: resposta?.message ?? falha })
    } catch (erro) {
      setAviso({ ok: false, message: mensagemDeFalha(erro, falha) })
    } finally {
      setOcupado(null)
      await ler()
    }
    return null
  }

  async function criar() {
    setAndamento('')
    const feito = await pedir('criar', () => window.felixo?.remotion?.criar(empresaGrande === true), translate('remotion.falhaCriar'))
    if (feito?.pasta) setAviso({ ok: true, message: feito.message ?? translate('remotion.criado') })
  }

  async function abrirPrevia() {
    const aberta = await pedir('previa', () => window.felixo?.remotion?.abrirStudio(), translate('remotion.falhaPrevia'))
    if (!aberta?.url) return
    const abrirPagina = getWebpageOpener()
    if (!abrirPagina) {
      setAviso({ ok: true, message: translate('remotion.previaNoAr', { url: aberta.url }) })
      return
    }
    acompanharPrevia(aberta.url)
    // O bloco nasce no canvas, atrás do diálogo de Configurações.
    closeSettings()
    abrirPagina(aberta.url)
  }

  async function fecharPrevia() {
    acompanharPrevia(null)
    await pedir('outro', () => window.felixo?.remotion?.pararStudio(), translate('remotion.falhaFechar'))
  }

  if (!estado) return null
  if (!estado.renderiza) {
    return <p className="mt-2 text-xs text-(--color-warning)">{t('remotion.arm')}</p>
  }

  const criando = ocupado === 'criar' || estado.criando
  const formulario = (
    <>
      <fieldset disabled={criando} className="mt-2 text-xs text-zinc-400">
        <legend className="font-medium text-zinc-200">{t('remotion.licenca')}</legend>
        <p>{t('remotion.gratis')}</p>
        <div className="mt-1 flex gap-4">
          {[false, true].map((resposta) => (
            <label key={String(resposta)} className="flex items-center gap-1.5">
              <input type="radio" name="remotion-licenca" checked={empresaGrande === resposta} onChange={() => setEmpresaGrande(resposta)} />
              {resposta ? t('remotion.sim') : t('remotion.nao')}
            </label>
          ))}
        </div>
        {empresaGrande && (
          <p className="mt-1 text-(--color-warning)">
            {t('remotion.empresa')}{' '}
            <a href={LICENCA} target="_blank" rel="noreferrer" className="underline decoration-dotted hover:text-zinc-200">
              {t('remotion.verPrecos')}
            </a>
            {t('remotion.soAvisa')}
          </p>
        )}
      </fieldset>
      <button type="button" disabled={empresaGrande === null || criando || ocupado !== null} onClick={() => void criar()} className={`${BOTAO} mt-2`}>
        {t('remotion.escolherPasta')}
      </button>
      <p className="mt-1 text-xs text-zinc-500">{t('remotion.baixa')}</p>
    </>
  )

  return (
    <div className="mt-2">
      {estado.pasta ? (
        <>
          <p className="break-words text-xs text-zinc-300">{t('remotion.projetoEm')}{estado.pasta}</p>
          <p className="text-xs text-zinc-400">
            {t('remotion.abraPreset')}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <button type="button" disabled={ocupado !== null || criando} onClick={() => void abrirPrevia()} className={BOTAO}>
              {ocupado === 'previa' ? t('remotion.abrindoPrevia') : t('remotion.abrirPrevia')}
            </button>
            <button
              type="button"
              disabled={ocupado !== null}
              onClick={() => void pedir('outro', () => window.felixo?.remotion?.abrirPasta(), t('remotion.falhaPasta'))}
              className={BOTAO}
            >
              {t('remotion.abrirPasta')}
            </button>
            {estado.studio && (
              <button type="button" disabled={ocupado !== null} onClick={() => void fecharPrevia()} className={BOTAO}>
                {t('remotion.fecharPrevia')}
              </button>
            )}
          </div>
          <details className="mt-2 text-xs text-zinc-400">
            <summary className="cursor-pointer">{t('remotion.outroLugar')}</summary>
            {formulario}
          </details>
        </>
      ) : (
        formulario
      )}
      {criando && (
        <div className="mt-2">
          <progress aria-label={t('remotion.criando')} className="w-full" />
          <p aria-live="polite" className="break-words text-xs text-zinc-400">
            {andamento || t('remotion.preparando')}
          </p>
          <button type="button" onClick={() => void window.felixo?.remotion?.cancelar()} className={`${BOTAO} mt-1`}>
            {t('remotion.cancelar')}
          </button>
        </div>
      )}
      {aviso && (
        <p role="status" data-tone={aviso.ok ? 'ok' : 'warn'} className="felixo-settings-notice mt-2 break-words">
          {aviso.message}
        </p>
      )}
    </div>
  )
}

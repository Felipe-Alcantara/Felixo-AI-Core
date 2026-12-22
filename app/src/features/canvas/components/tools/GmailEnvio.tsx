import { useEffect, useState } from 'react'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'

const falha = () => translate('gmail.falhaSalvar')

/**
 * Cartão "Gmail" do catálogo: o link para ligar o conector no claude.ai e a escolha entre só
 * leitura e rascunho (padrão) ou envio confirmado (ver `electron/services/claude-google-connectors.cjs`).
 */
export function GmailEnvio() {
  const { t } = useI18n()
  const [comEnvio, setComEnvio] = useState<boolean | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    let vivo = true
    void window.felixo?.gmail?.getComEnvio().then(
      (resultado) => {
        if (vivo && resultado?.ok) setComEnvio(resultado.comEnvio === true)
      },
      () => {},
    )
    return () => {
      vivo = false
    }
  }, [])

  async function mudar(ligar: boolean) {
    setOcupado(true)
    setErro(null)
    try {
      const resultado = await window.felixo?.gmail?.setComEnvio(ligar)
      if (resultado?.ok) setComEnvio(resultado.comEnvio === true)
      else setErro(resultado?.message ?? falha())
    } catch (erroIpc) {
      setErro(mensagemDeFalha(erroIpc, falha()))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="mt-2" role="group" aria-label={t('gmail.titulo')}>
      <a
        href="https://claude.ai/settings/connectors"
        target="_blank"
        rel="noreferrer"
        className="text-xs text-zinc-300 underline decoration-dotted"
      >
        {t('gmail.conectar')}
      </a>
      {comEnvio !== null && (
        <>
          <div className="mt-2 flex items-center justify-between gap-3 text-xs font-medium text-zinc-100">
            <span>{t('gmail.permitir')}</span>
            <FelixoToggle checked={comEnvio} disabled={ocupado} onChange={(ligar) => void mudar(ligar)} label={t('gmail.permitir')} />
          </div>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            {comEnvio
              ? t('gmail.ligado')
              : t('gmail.desligado')}{' '}
            {t('gmail.ajuda')}
          </p>
        </>
      )}
      {erro && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-2 break-words">
          {erro}
        </p>
      )}
    </div>
  )
}

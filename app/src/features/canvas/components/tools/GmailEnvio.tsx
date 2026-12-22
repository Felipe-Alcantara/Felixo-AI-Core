import { useEffect, useState } from 'react'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'

const ROTULO = 'Permitir que os agentes enviem e-mail, sempre perguntando antes'
const FALHA = 'Não foi possível salvar a opção do Gmail.'

/**
 * Cartão "Gmail" do catálogo: o link para ligar o conector no claude.ai e a escolha entre só
 * leitura e rascunho (padrão) ou envio confirmado (ver `electron/services/claude-google-connectors.cjs`).
 */
export function GmailEnvio() {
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
      else setErro(resultado?.message ?? FALHA)
    } catch (falha) {
      setErro(mensagemDeFalha(falha, FALHA))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="mt-2" role="group" aria-label="Gmail nos agentes">
      <a
        href="https://claude.ai/settings/connectors"
        target="_blank"
        rel="noreferrer"
        className="text-xs text-zinc-300 underline decoration-dotted"
      >
        Conectar o Gmail no site do Claude
      </a>
      {comEnvio !== null && (
        <>
          <div className="mt-2 flex items-center justify-between gap-3 text-xs font-medium text-zinc-100">
            <span>{ROTULO}</span>
            <FelixoToggle checked={comEnvio} disabled={ocupado} onChange={(ligar) => void mudar(ligar)} label={ROTULO} />
          </div>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            {comEnvio
              ? 'Ligado: antes de enviar, responder ou encaminhar, o terminal do Claude pergunta.'
              : 'Desligado: os agentes Claude abertos pelo app não enviam, respondem nem encaminham.'}{' '}
            Rascunhar, rotular e apagar sempre perguntam. Vale para os próximos terminais; sem tela (no chat), o Gmail fica só
            para ler.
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

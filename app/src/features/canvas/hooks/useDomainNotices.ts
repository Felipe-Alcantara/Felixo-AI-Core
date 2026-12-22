import { useCallback, useEffect, useState } from 'react'
import { EVENTO_DOMINIOS, type AvisoDeDominio, type DominiosResposta } from '../services/dominios'

/** De hora em hora; quem limita a uma consulta por domínio por dia é o processo principal. */
const INTERVALO_MS = 60 * 60 * 1000

/** Os avisos de vencimento de "Meus domínios" para o sino; `null` quando não há nenhum. */
export function useDomainNotices() {
  const [avisos, setAvisos] = useState<AvisoDeDominio[]>([])
  const receber = useCallback((resposta: DominiosResposta) => {
    if (resposta.ok) setAvisos(resposta.avisos ?? [])
  }, [])

  useEffect(() => {
    const conferir = () => void window.felixo?.dominios?.conferir().then(receber).catch(() => {})
    conferir()
    const relogio = window.setInterval(conferir, INTERVALO_MS)
    window.addEventListener(EVENTO_DOMINIOS, conferir)
    return () => {
      window.clearInterval(relogio)
      window.removeEventListener(EVENTO_DOMINIOS, conferir)
    }
  }, [receber])

  const onMarcarVisto = useCallback(
    (aviso: AvisoDeDominio) => void window.felixo?.dominios?.marcarVisto(aviso.dominio, aviso.chave).then(receber).catch(() => {}),
    [receber],
  )

  return avisos.length ? { avisos, onMarcarVisto } : null
}

/**
 * A imagem ao vivo da janela de outro programa num painel vazio, onde o encaixe
 * não é possível: oferecer, mostrando ou parada. Começa só por clique e para
 * sozinha quando o painel sai de vista ou o Felixo é escondido. Nada é gravado.
 */
import { useEffect, useRef, useState } from 'react'

/** `id` ausente: a janela foi escolhida no seletor do sistema (Wayland). */
export type ImagemAoVivo = { stream: MediaStream; id?: string; titulo: string }

const NAO_COMECOU = 'A imagem não começou: nenhuma janela foi escolhida ou ela já fechou.'
const PAROU = { aviso: 'A imagem ao vivo parou.' }

/** `ativo`: o painel está vazio, aberto e com a mesa em tela cheia. */
export function useImagemAoVivo(ativo: boolean) {
  const [estado, setEstado] = useState<{ imagem?: ImagemAoVivo; aviso?: string }>({})
  const { imagem, aviso } = estado
  const ativoRef = useRef(false)

  if (!ativo && imagem) setEstado(PAROU)

  useEffect(() => {
    ativoRef.current = ativo
    return () => {
      ativoRef.current = false
    }
  }, [ativo])

  // Solta a captura ao trocar de imagem e ao desmontar: é o que apaga o aviso de compartilhamento do sistema.
  useEffect(() => {
    if (!imagem) return undefined
    const [trilha] = imagem.stream.getVideoTracks()
    const acabou = () => setEstado({})
    const visibilidade = () => document.visibilityState === 'hidden' && setEstado(PAROU)
    // Janela fechada, ou "parar de compartilhar" do sistema: o painel volta vazio.
    trilha?.addEventListener('ended', acabou)
    document.addEventListener('visibilitychange', visibilidade)
    // Minimizado ou na bandeja, dito pelo processo principal: o Linux não muda a visibilidade da página.
    const deixarDeOuvir = window.felixo?.windowDock?.onEvent((event) => event.type === 'host-hidden' && setEstado(PAROU))
    return () => {
      deixarDeOuvir?.()
      trilha?.removeEventListener('ended', acabou)
      document.removeEventListener('visibilitychange', visibilidade)
      imagem.stream.getTracks().forEach((faixa) => faixa.stop())
    }
  }, [imagem])

  const mostrar = async (janela?: { id: string; title: string }) => {
    setEstado({})
    try {
      await window.felixo?.windowDock?.liveChoose(janela?.id)
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 15 } }, audio: false })
      // O painel pode ter saído de vista enquanto o sistema respondia.
      if (ativoRef.current && document.visibilityState !== 'hidden') {
        setEstado({ imagem: { stream, id: janela?.id, titulo: janela?.title ?? 'Outra janela' } })
      } else stream.getTracks().forEach((faixa) => faixa.stop())
    } catch {
      setEstado({ aviso: NAO_COMECOU })
    }
  }

  return { imagem, aviso, mostrar, parar: () => setEstado({}) }
}

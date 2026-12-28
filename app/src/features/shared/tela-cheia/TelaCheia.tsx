import { useEffect, useState } from 'react'
import { Maximize, Minimize } from 'lucide-react'
import { useI18n } from '../../i18n/useI18n'
import { alternarTelaCheia, teclasDaTelaCheia, useTelaCheia } from './useTelaCheia'

/** Quanto o aviso de saída fica à vista ao entrar. */
const DICA_MS = 4_000
/** Abaixo disto (px) o ponteiro saiu do topo: cabem a barra superior e o botão de sair. */
const ALTURA_DO_TOPO = 120

/** Botão da barra superior do canvas. */
export function TelaCheiaButton() {
  const { t } = useI18n()
  const cheia = useTelaCheia()
  const nome = cheia ? t('app.telaCheia.sair') : t('app.telaCheia.entrar')
  const Icone = cheia ? Minimize : Maximize
  return (
    <div className="flex items-center">
      <button
        type="button"
        onClick={alternarTelaCheia}
        aria-label={nome}
        title={t('app.telaCheia.dica', { nome, teclas: teclasDaTelaCheia() })}
        className="felixo-btn-icon flex items-center rounded-sm px-2 py-1 text-(--f-core-white-soft) hover:bg-white/10"
      >
        <Icone size={14} aria-hidden />
      </button>
    </div>
  )
}

/** A saída da tela cheia, em qualquer tela do app. */
export function TelaCheia() {
  return useTelaCheia() ? <SaidaDaTelaCheia /> : null
}

/**
 * Encostar o ponteiro no alto da janela mostra a barra superior e "Sair da tela cheia". O Esc não
 * sai: ele é do terminal e dos diálogos.
 */
function SaidaDaTelaCheia() {
  const { t } = useI18n()
  const [dica, setDica] = useState(true)
  const [noTopo, setNoTopo] = useState(false)
  const aVista = dica || noTopo

  useEffect(() => {
    const prazo = setTimeout(() => setDica(false), DICA_MS)
    return () => clearTimeout(prazo)
  }, [])

  useEffect(() => {
    if (!noTopo) return
    const aoMover = (event: PointerEvent) => {
      // Dentro de uma Página Web os movimentos não chegam mais aqui: entrar nela já é sair do topo.
      const naPagina = event.target instanceof Element && event.target.matches('webview, iframe')
      if (naPagina || event.clientY > ALTURA_DO_TOPO) setNoTopo(false)
    }
    window.addEventListener('pointermove', aoMover)
    return () => window.removeEventListener('pointermove', aoMover)
  }, [noTopo])

  // O CSS da barra superior lê do <html> (index.css, "Tela cheia do app"): assim o canvas não redesenha.
  useEffect(() => {
    document.documentElement.dataset.telaCheia = aVista ? 'a-vista' : 'oculto'
    return () => {
      delete document.documentElement.dataset.telaCheia
    }
  }, [aVista])

  return (
    <>
      <div
        className="fixed inset-x-0 top-0 z-[80] h-[3px]"
        aria-hidden="true"
        data-tela-cheia-borda
        onPointerEnter={() => setNoTopo(true)}
      />
      {aVista && (
        <div className="pointer-events-none fixed inset-x-0 top-[4.5rem] z-[80] flex justify-center">
          <button
            type="button"
            onClick={alternarTelaCheia}
            className="felixo-anim-backdrop-in pointer-events-auto flex items-center gap-2 rounded-full border border-(--color-border) bg-(--f-surface-header) px-4 py-2 text-xs text-(--f-core-white) shadow-lg hover:bg-(--f-surface-card)"
          >
            <Minimize size={14} aria-hidden />
            {t('app.telaCheia.sair')}
            <kbd className="felixo-statusbar-kbd">{teclasDaTelaCheia()}</kbd>
          </button>
        </div>
      )}
    </>
  )
}

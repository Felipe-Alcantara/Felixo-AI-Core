import { useI18n } from '../../i18n/useI18n'
import type { ReactNode } from 'react'
import { SuperficieDestacavel } from '../../shared/janelas/SuperficieDestacavel'
import { useSuperficie } from '../../shared/janelas/superficie-contexto'
import { auxIdDaSuperficie, devolverSuperficie } from '../../shared/janelas/superficies'

type Props = {
  /** Id do bloco no canvas. */
  id: string
  titulo: string
  /** Perguntado antes de mover, quando mudar de janela perde algo. */
  aviso?: string
  /** Cores que o cartão dá ao conteúdo e que a janela própria precisa repetir. */
  classeNaJanela?: string
  children: ReactNode
}

/** O miolo de um bloco que pode ir para uma janela própria; as alças ficam no cartão. */
export function BlocoDestacavel({ id, titulo, aviso, classeNaJanela = 'bg-(--f-core-graphite) text-zinc-200', children }: Props) {
  const superficie = `node:${id}`
  return (
    <SuperficieDestacavel id={superficie} titulo={`${titulo} — Felixo AI Core`} aviso={aviso} marcador={<MarcadorDeJanela superficie={superficie} aviso={aviso} />}>
      <Miolo classeNaJanela={classeNaJanela}>{children}</Miolo>
    </SuperficieDestacavel>
  )
}

function Miolo({ classeNaJanela, children }: { classeNaJanela: string; children: ReactNode }) {
  const destacado = useSuperficie()?.destacada
  return <div className={destacado ? `flex min-h-0 flex-1 flex-col ${classeNaJanela}` : 'contents'}>{children}</div>
}

/** O que sobra no cartão enquanto o conteúdo está na outra janela. */
function MarcadorDeJanela({ superficie, aviso }: { superficie: string; aviso?: string }) {
  const { t } = useI18n()
  const botao = 'felixo-btn rounded-sm bg-black/25 px-2 py-1 text-[11px] text-zinc-100 hover:bg-black/40'
  return (
    <div data-felixo-em-outra-janela className="canvas-node-drag flex min-h-0 flex-1 cursor-grab flex-col items-center justify-center gap-2 p-3 text-center text-xs">
      <p>{t('blocos.destacado.outraJanela')}</p>
      <div className="nodrag flex flex-wrap justify-center gap-1.5">
        <button type="button" className={botao} onClick={() => void window.felixo?.auxWindows?.focus(auxIdDaSuperficie(superficie))}>
          {t('blocos.destacado.verJanela')}
        </button>
        <button
          type="button"
          className={botao}
          onClick={() => {
            if (!aviso || window.confirm(aviso)) devolverSuperficie(superficie)
          }}
        >
          {t('blocos.destacado.trazer')}
        </button>
      </div>
    </div>
  )
}

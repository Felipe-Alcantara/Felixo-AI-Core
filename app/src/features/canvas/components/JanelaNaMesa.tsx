/**
 * A janela de outro programa dentro de um painel vazio: o "Encaixar janela" com
 * a lista do que está aberto e, depois de encaixada, o lugar que a janela cobre.
 * O que mexe na janela é o processo principal (`services/window-dock/`).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AppWindow } from 'lucide-react'
import { useAgentShortcuts } from '../hooks/useAgentShortcuts'
import { formatShortcutKeys } from '../services/canvas-shortcuts'
import { CAMADAS_SEM_AVISOS, temCamadaPorCima } from './camadas-por-cima'
import {
  agendarEnvio,
  definirAtalhoDeVoltar,
  encaixar,
  medirJanela,
  posicionarAvisos,
  useAtalhoOcupado,
  type Encaixe,
  type JanelaDoSistema,
} from './janelas-encaixadas'
import { HeaderMenu, HeaderMenuGroup, HeaderMenuItem } from './TerminalHeaderMenu'

const CONFERIR_LUGAR_MS = 100

function ListaDeJanelas({ paneId }: { paneId: string }) {
  const [lista, setLista] = useState<{ janelas?: JanelaDoSistema[]; erro?: string } | null>(null)
  const caixaRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let vivo = true
    void window.felixo?.windowDock?.list().then((resposta) => {
      if (vivo) setLista(resposta.ok ? { janelas: resposta.windows ?? [] } : { erro: resposta.message })
    })
    return () => {
      vivo = false
    }
  }, [])
  // A lista chega depois do menu abrir: o teclado vai para o primeiro item quando ela aparece.
  useEffect(() => {
    caixaRef.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus()
  }, [lista])

  const janelas = lista?.janelas ?? []
  const programas = [...new Set(janelas.map((janela) => janela.app))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  return (
    <div ref={caixaRef}>
      {!lista && (
        <p role="status" className="px-3 py-2 text-zinc-400">
          Procurando janelas…
        </p>
      )}
      {lista && janelas.length === 0 && (
        <p role="status" className="px-3 py-2 text-zinc-400">
          {lista.erro ?? 'Nenhuma janela redimensionável aberta.'}
        </p>
      )}
      {programas.map((programa) => (
        <HeaderMenuGroup key={programa} label={programa || 'Outros programas'}>
          {janelas
            .filter((janela) => janela.app === programa)
            .map((janela) => (
              <HeaderMenuItem
                key={janela.id}
                label={janela.title}
                unavailable={janela.unavailable}
                title={janela.unavailable ?? `Encaixar neste painel: ${janela.title}`}
                onSelect={() => encaixar(paneId, janela)}
              />
            ))}
        </HeaderMenuGroup>
      ))}
    </div>
  )
}

/** No painel vazio. Só aparece onde há o que encaixar; fora da tela cheia, explica. */
export function EncaixarJanela({ paneId, telaCheia, erro }: { paneId: string; telaCheia: boolean; erro?: string }) {
  const [disponivel, setDisponivel] = useState(false)
  const podeHaver = Boolean(window.felixo?.windowDock) && window.felixo?.platform === 'win32'
  useEffect(() => {
    if (!podeHaver || !telaCheia) return
    let vivo = true
    // Também acorda o ajudante do Windows, para a lista não demorar no clique.
    void window.felixo?.windowDock?.availability().then(({ available }) => vivo && setDisponivel(available))
    return () => {
      vivo = false
    }
  }, [podeHaver, telaCheia])

  if (!podeHaver) return null
  if (!telaCheia) return <p>Em tela cheia dá para encaixar aqui a janela de outro programa.</p>
  if (!disponivel) return null
  return (
    <>
      <div className="flex items-center gap-1">
        <span aria-hidden>Encaixar janela</span>
        <HeaderMenu
          id="encaixar"
          label="Encaixar janela"
          menuLabel="Janelas abertas de outros programas"
          title="Encaixar neste painel a janela de outro programa"
          icon={<AppWindow size={16} />}
        >
          <ListaDeJanelas paneId={paneId} />
        </HeaderMenu>
      </div>
      {erro && (
        <p role="alert" className="text-amber-300">
          {erro}
        </p>
      )}
    </>
  )
}

/** O corpo do painel encaixado: a janela do outro programa fica por cima deste retângulo. */
export function JanelaEncaixada({ paneId, telaCheia, encaixe }: { paneId: string; telaCheia: boolean; encaixe: Encaixe }) {
  const lugarRef = useRef<HTMLDivElement>(null)
  const { shortcuts } = useAgentShortcuts()
  const voltar = shortcuts['mesa-voltar']
  const ocupado = useAtalhoOcupado()
  const teclas = formatShortcutKeys(voltar, window.felixo?.platform ?? 'win32')

  useEffect(() => definirAtalhoDeVoltar(voltar), [voltar])

  useLayoutEffect(() => {
    const lugar = lugarRef.current
    if (!lugar) return undefined
    const documento = lugar.ownerDocument
    const medir = () => {
      const caixa = lugar.getBoundingClientRect()
      const aVista =
        telaCheia &&
        caixa.width >= 1 &&
        caixa.height >= 1 &&
        // Arrastando um painel, a janela taparia o destino do arrasto.
        !documento.querySelector('[data-felixo-mesa-arrastando="painel"]') &&
        !temCamadaPorCima(lugar, lugar, CAMADAS_SEM_AVISOS)
      medirJanela(paneId, aVista ? { x: caixa.x, y: caixa.y, width: caixa.width, height: caixa.height } : null)
      posicionarAvisos(documento)
    }
    medir()
    const observador = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(medir)
    observador?.observe(lugar)
    // Trocar de lugar sem mudar de tamanho e o que abre por cima: conferidos por tempo.
    const relogio = window.setInterval(medir, CONFERIR_LUGAR_MS)
    return () => {
      observador?.disconnect()
      window.clearInterval(relogio)
      medirJanela(paneId, null)
      posicionarAvisos(documento)
    }
  }, [paneId, telaCheia])

  return (
    <div
      ref={lugarRef}
      data-felixo-janela-encaixada
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-auto p-3 text-center text-xs text-zinc-400"
    >
      <p>
        {telaCheia
          ? `A janela de ${encaixe.janela?.app || 'outro programa'} fica encaixada aqui.`
          : 'A janela está minimizada: ela volta com a mesa em tela cheia.'}
      </p>
      {telaCheia && (
        <button type="button" className="felixo-btn shrink-0 rounded-sm border border-white/10 px-1.5 py-0.5 hover:bg-white/10" onClick={agendarEnvio}>
          Mostrar a janela
        </button>
      )}
      <p>{ocupado ? `O atalho ${teclas} está em uso por outro programa: troque em Configurações.` : `Para voltar à mesa: ${teclas}.`}</p>
    </div>
  )
}

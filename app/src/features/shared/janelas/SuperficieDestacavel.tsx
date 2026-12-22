import { translate } from '../../i18n/i18n-store'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { WebviewTag } from 'electron'
import { reportActionFailure } from '../../canvas/services/canvas-persistence-status'
import { BarraDestacada } from './BarraDestacada'
import { eAtalhoDeDestacar, eAtalhoDeVoltar } from './atalhos-de-janela'
import { abrirJanelaAuxiliar, acompanharJanela, clonarEstilos } from './multijanela'
import { SuperficieContexto, useSuperficieDestacada, type ContextoDeSuperficie } from './superficie-contexto'
import { auxIdDaSuperficie, destacarSuperficie, devolverSuperficie, marcarPorCima } from './superficies'

type Props = {
  /** `tool:<ferramenta>`, `node:<id>` ou `minimap`. */
  id: string
  /** Título da janela: é o que aparece na barra de tarefas e no Alt+Tab. */
  titulo: string
  /** Perguntado antes de mover, quando a mudança perde algo (Página Web). */
  aviso?: string
  /** O que fica no lugar de origem enquanto o conteúdo está fora. */
  marcador?: ReactNode
  /** Chamado antes de o conteúdo voltar (botão, atalho ou X). */
  aoVoltar?: () => void
  children: ReactNode
  abrir?: (id: string) => Window | null
}

/** Fora do componente: a caixa é um elemento do DOM, não estado do React. */
const estilizar = (elemento: HTMLElement, css: string) => {
  elemento.style.cssText = css
}

const intitular = (documento: Document, titulo: string) => {
  documento.title = titulo
}

/** Onde o foco cai ao destacar: o texto antes dos botões, e nunca a barra da janela. */
function primeiroDoConteudo(caixa: HTMLElement): HTMLElement | undefined {
  for (const seletor of ['[data-felixo-foco-inicial]', 'textarea', 'input, button, [tabindex]']) {
    const achado = [...caixa.querySelectorAll<HTMLElement>(seletor)].find((item) => !item.closest('[role=toolbar]'))
    if (achado) return achado
  }
  return undefined
}

/**
 * Um <webview> movido de documento, ou destruído junto com a janela, derruba o
 * app (medido ao recarregar com a Página Web destacada). Ele sai antes, e o
 * bloco cria outro no documento certo.
 */
const soltarPaginas = (raiz: HTMLElement) => raiz.querySelectorAll('webview').forEach((pagina) => pagina.remove())

/** Mudança de janela: o histórico (com rolagem e formulário) passa para o <webview> que vai nascer. */
function guardarPaginas(raiz: HTMLElement) {
  raiz.querySelectorAll('webview').forEach((pagina) => {
    try {
      window.felixo?.webviewHistory?.keep((pagina as WebviewTag).getWebContentsId())
    } catch {
      // Guest ainda sem dom-ready: não há histórico a levar.
    }
  })
}

const CAIXA_NA_JANELA = 'display:flex;flex-direction:column;box-sizing:border-box;height:100vh;width:100vw;overflow:hidden'

/**
 * Conteúdo que pode ir para uma janela própria. Ele é desenhado num elemento
 * que só muda de lugar (nunca remonta), então rolagem, rascunho e estado do
 * React continuam os mesmos na ida e na volta.
 */
export function SuperficieDestacavel({ id, titulo, aviso, marcador, aoVoltar, children, abrir = abrirJanelaAuxiliar }: Props) {
  const registro = useSuperficieDestacada(id)
  const destacada = Boolean(registro)
  const [caixa] = useState(() => {
    const elemento = document.createElement('div')
    elemento.style.cssText = 'display:contents'
    return elemento
  })
  const casaRef = useRef<HTMLDivElement | null>(null)
  const [documento, setDocumento] = useState<Document>()
  const auxId = auxIdDaSuperficie(id)

  const paraCasa = useCallback(() => {
    estilizar(caixa, 'display:contents')
    casaRef.current?.appendChild(caixa)
  }, [caixa])

  // Na fase de commit, antes dos efeitos do conteúdo: quando eles medem, a caixa já está na tela.
  const guardarCasa = useCallback(
    (elemento: HTMLDivElement | null) => {
      casaRef.current = elemento
      if (elemento && !caixa.isConnected) elemento.appendChild(caixa)
    },
    [caixa],
  )

  const aoVoltarRef = useRef(aoVoltar)
  const voltar = useCallback(() => {
    if (aviso && !window.confirm(aviso)) return
    // Antes de devolver: quem chama garante o lugar de volta sem desmontar o conteúdo.
    aoVoltarRef.current?.()
    devolverSuperficie(id)
    void window.felixo?.auxWindows?.showMain()
  }, [aviso, id])
  const destacar = useCallback(() => {
    if (aviso && !window.confirm(aviso)) return
    destacarSuperficie(id)
  }, [aviso, id])

  const voltarRef = useRef(voltar)
  const tituloRef = useRef(titulo)
  useEffect(() => {
    voltarRef.current = voltar
    tituloRef.current = titulo
    aoVoltarRef.current = aoVoltar
  })

  useEffect(() => {
    if (!destacada) return undefined
    let desfazer: (() => void) | undefined
    // Adiado: o StrictMode monta e desmonta antes, sem abrir uma janela que fecharia em seguida.
    const espera = window.setTimeout(() => {
      const janela = abrir(auxId)
      if (!janela) {
        devolverSuperficie(id)
        reportActionFailure('janela-destacada', translate('janela.falhaAbrir'))
        return
      }
      const doc = janela.document
      intitular(doc, tituloRef.current)
      doc.body.style.cssText = 'margin:0;overflow:hidden;background:var(--f-canvas-bg, #09090b)'
      const pararEstilos = clonarEstilos(document, doc)
      guardarPaginas(caixa)
      soltarPaginas(caixa)
      estilizar(caixa, CAIXA_NA_JANELA)
      doc.body.appendChild(caixa)
      const soltarJanela = acompanharJanela(janela)

      const aoTeclar = (event: KeyboardEvent) => {
        if (!eAtalhoDeVoltar(event)) return
        event.preventDefault()
        event.stopPropagation()
        voltarRef.current()
      }
      doc.addEventListener('keydown', aoTeclar, true)
      // No `pagehide` do X o processo principal já destruiu o guest: o histórico é lido antes.
      const aoFechar = () => guardarPaginas(caixa)
      janela.addEventListener('beforeunload', aoFechar)
      // X da janela: o conteúdo volta sem perguntar (a janela já está fechando).
      const aoSair = () => {
        soltarPaginas(caixa)
        paraCasa()
        aoVoltarRef.current?.()
        devolverSuperficie(id, { peloX: true })
      }
      janela.addEventListener('pagehide', aoSair)
      // Recarregar ou fechar o app: a principal avisa antes de as janelas sumirem.
      const aoDescarregar = () => soltarPaginas(caixa)
      window.addEventListener('beforeunload', aoDescarregar)
      setDocumento(doc)
      // O foco acompanha o elemento para a janela nova.
      janela.focus()
      primeiroDoConteudo(caixa)?.focus()

      desfazer = () => {
        janela.removeEventListener('beforeunload', aoFechar)
        janela.removeEventListener('pagehide', aoSair)
        window.removeEventListener('beforeunload', aoDescarregar)
        doc.removeEventListener('keydown', aoTeclar, true)
        pararEstilos()
        soltarJanela()
        guardarPaginas(caixa)
        soltarPaginas(caixa)
        paraCasa()
        setDocumento(undefined)
        janela.close()
        // E volta para o lugar de origem.
        casaRef.current?.querySelector<HTMLElement>('[data-felixo-abrir-em-janela], textarea, button, [tabindex]')?.focus()
      }
    }, 0)
    return () => {
      window.clearTimeout(espera)
      desfazer?.()
    }
  }, [abrir, auxId, caixa, destacada, id, paraCasa])

  useEffect(() => {
    if (documento) intitular(documento, titulo)
  }, [documento, titulo])

  const contexto = useMemo<ContextoDeSuperficie>(() => ({ destacada, documento, destacar, voltar }), [destacada, documento, destacar, voltar])

  return (
    <>
      <div ref={guardarCasa} style={{ display: 'contents' }} />
      {destacada && marcador}
      {createPortal(
        <SuperficieContexto.Provider value={contexto}>
          <div
            style={{ display: 'contents' }}
            onKeyDown={(event) => {
              if (destacada || !eAtalhoDeDestacar(event)) return
              event.preventDefault()
              event.stopPropagation()
              destacar()
            }}
          >
            {/* Só com a janela aberta: a barra pede o "Manter por cima" ao montar, e antes disso não há janela a quem aplicar. */}
            {destacada && documento && <BarraDestacada auxId={auxId} porCima={registro?.porCima ?? false} onPorCima={(valor) => marcarPorCima(id, valor)} onVoltar={voltar} />}
            {children}
          </div>
        </SuperficieContexto.Provider>,
        caixa,
      )}
    </>
  )
}

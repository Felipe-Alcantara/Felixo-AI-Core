// Módulo pesado de verdade (~47MB descompactado da @excalidraw/excalidraw):
// só é importado por quem chama `loadExcalidrawCanvas()`, dentro do
// `React.lazy()` de `ExcalidrawDrawingNode.tsx` — nunca no chunk principal do
// canvas, nem no de um node 'drawing' leve.
import { useCallback, useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { CaptureUpdateAction, Excalidraw, reconcileElements } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import type { RemoteExcalidrawElement } from '@excalidraw/excalidraw/data/reconcile'
import type { AppState, ExcalidrawImperativeAPI, ExcalidrawProps } from '@excalidraw/excalidraw/types'
import type { OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types'
import { useI18n } from '../../i18n/useI18n'
import { janelaDe } from '../../shared/janelas/multijanela'
import { isExcalidrawEmbedLink, isolatedEmbedSrc, opensOnlyInBrowser } from '../services/excalidraw-embeds'
import { EmbedBrowserCard, IsolatedEmbedFrame } from './IsolatedEmbedFrame'
import { corrigirEscalaDoExcalidraw } from './excalidraw-escala'

export type ExcalidrawScene = {
  elements: readonly OrderedExcalidrawElement[]
  /** Só os campos que valem a pena reabrir com a cena; o resto é sessão. */
  appState: Pick<AppState, 'viewBackgroundColor'>
}

type ExcalidrawCanvasProps = {
  /** A cena gravada do bloco: abre o editor e, quando outra vista grava, entra nele. */
  scene: ExcalidrawScene | null
  onSceneChange: (scene: ExcalidrawScene) => void
}

// X, Reddit e Gist trariam script de terceiro num `srcdoc` com a origem do app:
// vão para o frame isolado ou o cartão (excalidraw-embeds.ts). Fora do componente
// para não ganhar identidade nova a cada render (ver `handleChange`).
const renderEmbeddable: NonNullable<ExcalidrawProps['renderEmbeddable']> = (element, appState) => {
  if (element.link && opensOnlyInBrowser(element.link)) return <EmbedBrowserCard link={element.link} />
  const src = isolatedEmbedSrc(element.link, appState.theme)
  return src ? <IsolatedEmbedFrame src={src} /> : null
}

/**
 * Wrapper fino em volta do `<Excalidraw>` real: só traduz `onChange` pro
 * formato serializável que persistimos, e injeta a cena inicial salva.
 */
export default function ExcalidrawCanvas({ scene, onSceneChange }: ExcalidrawCanvasProps) {
  const { locale } = useI18n()
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null)
  const guardarApi = useCallback((api: ExcalidrawImperativeAPI) => {
    apiRef.current = api
  }, [])

  // O editor só lê `initialData` na montagem. Sem isto, o desenho feito noutra vista do bloco (uma tela
  // extra do canvas) não aparecia aqui, e o próximo traço daqui regravava a cena sem ele.
  const montada = useRef(scene)
  useEffect(() => {
    const api = apiRef.current
    if (!api || !scene || scene === montada.current) return
    const local = api.getSceneElementsIncludingDeleted()
    const appState = api.getAppState()
    // A fusão da colaboração do próprio Excalidraw: por elemento, vale a versão mais nova.
    const elements = reconcileElements(local, scene.elements as readonly RemoteExcalidrawElement[], appState)
    const { viewBackgroundColor } = scene.appState
    // O eco da própria gravação não mexe em nada.
    if (viewBackgroundColor === appState.viewBackgroundColor && JSON.stringify(elements) === JSON.stringify(local)) return
    // Fora do desfazer daqui: Ctrl+Z não apaga o que foi feito na outra vista.
    api.updateScene({ elements, appState: { viewBackgroundColor }, captureUpdate: CaptureUpdateAction.NEVER })
  }, [scene])

  // O Excalidraw acompanha o arrasto e o soltar no `window` global, que é o da principal. Numa tela extra
  // o traço nascia com 0×0 e só esticava quando o mouse voltava para a principal. O alvo do repasse é o
  // `body` da principal: o editor ignora o movimento cujo alvo não é um `HTMLElement` dela.
  const raiz = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const janela = janelaDe(raiz.current)
    if (janela === window) return
    const repassar = (event: PointerEvent) => document.body.dispatchEvent(new PointerEvent(event.type, event))
    const tipos = ['pointermove', 'pointerup', 'pointercancel'] as const
    for (const tipo of tipos) janela.addEventListener(tipo, repassar)
    return () => {
      for (const tipo of tipos) janela.removeEventListener(tipo, repassar)
    }
  }, [])

  // O `<Excalidraw>` é um `React.memo` que compara as props por identidade (menos
  // `initialData`, lido só na montagem): uma função nova a cada render do bloco
  // atualizava o editor inteiro e disparava um `onChange` sem edição.
  const handleChange = useCallback(
    (elements: readonly OrderedExcalidrawElement[], appState: AppState) => {
      onSceneChange({
        elements,
        appState: { viewBackgroundColor: appState.viewBackgroundColor },
      })
    },
    [onSceneChange],
  )

  // O canvas afastado encolhe o bloco por `transform`, e o editor precisa ser avisado.
  const areaRef = useCallback(
    (area: HTMLDivElement | null) => {
      raiz.current = area
      return area ? corrigirEscalaDoExcalidraw(area, () => flushSync(() => apiRef.current?.refresh())) : undefined
    },
    [],
  )

  return (
    <div ref={areaRef} className="nodrag nowheel nopan h-full w-full">
      <Excalidraw
        excalidrawAPI={guardarApi}
        // Ele grava o idioma dele no `lang` do documento, de onde o tutorial e o botão Ajuda leem o do app: sem isto,
        // abrir um desenho com o app em português deixava os dois em inglês.
        langCode={locale}
        // Os 14 domínios do Excalidraw voltam (17/11/2026); o `frame-src` da CSP
        // do build (scripts/renderer-csp.cjs) tem os mesmos hosts. Função que
        // responde sempre boolean: `undefined` cairia na lista embutida.
        validateEmbeddable={isExcalidrawEmbedLink}
        renderEmbeddable={renderEmbeddable}
        initialData={{
          elements: scene?.elements ?? [],
          appState: {
            viewBackgroundColor: scene?.appState.viewBackgroundColor ?? '#ffffff',
          },
        }}
        onChange={handleChange}
      />
    </div>
  )
}

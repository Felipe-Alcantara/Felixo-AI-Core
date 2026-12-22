import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import '@xterm/xterm/css/xterm.css'
import './features/shared/brand/felixo-brand-tokens.css'
import './index.css'
import './features/shared/theme/estilos/estilos.css'
import App from './App.tsx'
import { BootMarker } from './BootMarker'
import { RendererRecoveryBoundary } from './RendererRecoveryBoundary'
import { LazyCanvasConnectionPerformanceHarness } from './features/canvas/benchmarks/CanvasConnectionPerformanceHarnessLoader'
import { LazyTerminalOutputPerformanceHarness } from './features/chat/benchmarks/TerminalOutputPerformanceHarnessLoader'
import { installRendererErrorReporting } from './renderer-error-reporting'
import { captureOnboardingBootSignals } from './features/onboarding/onboarding-boot-signals'
import { excalidrawAssetPath } from './excalidraw-asset-path'
import { getLocale, initLocale, subscribeLocale, translate } from './features/i18n/i18n-store'

// As fontes do desenho saem do build, não do CDN do Excalidraw (a CSP não
// libera rede). Antes do render: o chunk do Excalidraw só carrega depois.
window.EXCALIDRAW_ASSET_PATH = excalidrawAssetPath(document.baseURI)

// Espelho renderer dos handlers globais do main (`global-error-handlers.cjs`):
// sem isto, um erro fora de um componente React (listener de DOM, timer,
// promise solta) não chegava nem ao console, nem ao QA Logger.
installRendererErrorReporting()

// Sinais de uso anterior do tutorial do canvas: a foto das chaves `felixo*` tem
// de sair antes do primeiro render, porque o tema e o Modo Performance gravam as
// deles já no mount (ver onboarding-boot-signals.ts).
try {
  captureOnboardingBootSignals(window.localStorage)
} catch {
  // Sem localStorage vale o padrão conservador: o tutorial não abre sozinho.
}

// Idioma escolhido em Configurações (padrão pt-BR); antes do render, para o `lang` já valer.
initLocale()
// O processo principal tem os diálogos nativos e as frases dele: acompanha o idioma do app.
const avisarIdioma = () => window.felixo?.settings?.setLocale?.(getLocale())
avisarIdioma()
subscribeLocale(avisarIdioma)

const benchmark = new URLSearchParams(window.location.search).get('benchmark')

createRoot(document.getElementById('root')!).render(
  <RendererRecoveryBoundary>
    <BootMarker>
      {benchmark === 'canvas-connections' || benchmark === 'terminal-output' ? (
        <Suspense
          fallback={
            <div className="flex h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">
              {translate('app.carregandoBancada')}
            </div>
          }
        >
          {/* A bancada não usa StrictMode: os dois ciclos extras de montagem tornariam
              a amostra do Profiler diferente da interação que está sendo medida. */}
          {benchmark === 'canvas-connections' ? (
            <LazyCanvasConnectionPerformanceHarness />
          ) : (
            <LazyTerminalOutputPerformanceHarness />
          )}
        </Suspense>
      ) : (
        <StrictMode>
          <App />
        </StrictMode>
      )}
    </BootMarker>
  </RendererRecoveryBoundary>,
)

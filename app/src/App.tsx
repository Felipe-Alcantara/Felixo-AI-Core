import { setLocale, translate } from './features/i18n/i18n-store'
import { mayAskLanguage, shouldAskLanguage } from './features/i18n/first-run-language'
import { LanguageQuestion } from './features/i18n/LanguageQuestion'
import { getOnboardingBootSignals } from './features/onboarding/onboarding-boot-signals'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useFocusRestore } from './features/shared/focus/useFocusRestore'
import { ThemeProvider } from './features/shared/theme/ThemeProvider'
import { PerformanceModeProvider } from './features/shared/performance/PerformanceModeProvider'
import { HardwareNotices } from './features/shared/hardware/HardwareNotices'
import { SystemDesignLoginNotice } from './features/shared/system-design/SystemDesignLoginNotice'
import { AgentBrowserRequestCard } from './features/canvas/components/AgentBrowserRequestCard'
import { AgentQuestionDialog } from './features/canvas/components/AgentQuestionDialog'
import { AgentWebpageActCard } from './features/canvas/components/AgentWebpageActCard'
import { AgentWebpageInspectCard } from './features/canvas/components/AgentWebpageInspectCard'
import { AlvoDeEncaixe } from './features/shared/janelas/AlvoDeEncaixe'
import { LinkChooserHost } from './features/shared/links/LinkChooserHost'
import { TelaCheia } from './features/shared/tela-cheia/TelaCheia'
import { SettingsDialogHost } from './features/settings/SettingsDialogHost'
import { useAtalhoDoModo } from './features/modo-texto/atalhos'
import { trocarModoInterface, useModoInterface } from './features/modo-texto/modo-interface'

type Screen = 'canvas' | 'chat'

const CanvasView = lazy(() =>
  import('./features/canvas/components/CanvasView').then(({ CanvasView: component }) => ({
    default: component,
  })),
)

const ChatWorkspace = lazy(() =>
  import('./features/chat/components/ChatWorkspace').then(({ ChatWorkspace: component }) => ({
    default: component,
  })),
)

const ModoTexto = lazy(() => import('./features/modo-texto/ModoTexto').then(({ ModoTexto: component }) => ({ default: component })))

function ScreenLoading() {
  return (
    <div
      className="flex h-full items-center justify-center bg-(--color-main-bg) text-sm text-zinc-400"
      role="status"
      aria-live="polite"
    >
      {translate('app.carregandoWorkspace')}
    </div>
  )
}

function App() {
  // The canvas is the primary screen; chat remains reachable via the toolbar's
  // "Chat" button — a toolbar control, not a floating overlay, since terminal
  // windows live in canvas space and can be panned under any fixed corner.
  const [screen, setScreen] = useState<Screen>('canvas')
  // O modo texto toma o lugar das duas telas; o canvas nem é carregado.
  const modoTexto = useModoInterface() === 'texto'
  useAtalhoDoModo()
  const [askLanguage, setAskLanguage] = useState(() => mayAskLanguage() && shouldAskLanguage(getOnboardingBootSignals()))

  // Voltar de uma janela minimizada (ou de outro app) deixava o foco no
  // `<body>`: o terminal parecia pronto, mas nada do que era digitado chegava
  // ao PTY. Fica aqui, e não no drawer, porque o mesmo vale para os campos dos
  // menus — as duas telas do app são cobertas de uma vez.
  useFocusRestore()

  // Arquivo aberto pelo sistema com o chat na tela: quem importa é o canvas.
  useEffect(() => window.felixo?.fileOpen?.onOpened(() => setScreen('canvas')), [])
  // Idem o `--pergunta`: a caixa "Perguntar" mora na barra do canvas.
  useEffect(() => window.felixo?.quickQuestion?.onOpen(() => setScreen('canvas')), [])

  return (
    // O tema e o Modo Performance envolvem as duas telas: quem escolhe é o
    // painel de configurações do canvas (ou do chat), e a escolha não pode
    // depender de qual tela está montada.
    <ThemeProvider>
      <PerformanceModeProvider>
        {/* `overflow-clip`, e não `overflow-hidden`: o hidden ainda é um contêiner
            rolável, e um `focus()` sem `preventScroll` dentro da gaveta do terminal
            (a Leitura, a faixa de retomada) enquanto ela tem largura quase zero e o
            conteúdo transborda rolava o shell uns 434 px de lado: a moldura inteira
            pulava e voltava. O clip corta do mesmo jeito e não rola nunca. */}
        <div
          className="relative h-screen overflow-clip bg-(--color-main-bg) text-zinc-50"
          data-felixo-app-shell
        >
          {/* Primeira abertura: o idioma antes das telas, para o tutorial já nascer nele. */}
          {askLanguage ? (
            <LanguageQuestion
              onChoose={(locale) => {
                setLocale(locale)
                setAskLanguage(false)
              }}
            />
          ) : (
            <Suspense fallback={<ScreenLoading />}>
              {modoTexto ? (
                // Sem o clareio: o modo texto é o ultraleve.
                <ModoTexto />
              ) : (
                /* A tela que entra clareia, em vez de cortar seco. */
                <div key={screen} className="felixo-anim-backdrop-in h-full w-full">
                  {screen === 'canvas' ? (
                    <CanvasView onOpenChat={() => setScreen('chat')} />
                  ) : (
                    <ChatWorkspace onBack={() => setScreen('canvas')} />
                  )}
                </div>
              )}
            </Suspense>
          )}
          {/* Volta automática da placa de vídeo e sugestão do Modo Performance:
              valem nas duas telas. */}
          <HardwareNotices />
          {/* Guia do System Design que a sincronização automática não
              atualizou por pedir login: o aviso oferece o clique que pode
              abrir a janela de login. */}
          <SystemDesignLoginNotice />
          {/* O menu "para onde abrir este link" também: terminal e Markdown
              existem no canvas e no chat. */}
          <LinkChooserHost />
          {/* Pedido de agente para abrir uma página (`felixo browser open`):
              espera a pessoa nas duas telas. No chat e no modo texto, o bloco Página Web não
              existe, então o botão leva ao canvas. */}
          <AgentBrowserRequestCard onOpenCanvas={modoTexto || screen === 'chat' ? () => { trocarModoInterface('grafico'); setScreen('canvas') } : undefined} />
          {/* Pedido para olhar um bloco Página Web (`felixo browser capture`/`read`):
              a pessoa permite uma vez. No chat não há bloco aberto: só recusa. */}
          <AgentWebpageInspectCard />
          {/* Clicar e digitar (`felixo browser click`/`type`): a pessoa abre uma sessão curta por bloco. */}
          <AgentWebpageActCard />
          {/* Pergunta de agente (`felixo perguntar`): quem perguntou está bloqueado,
              então ela aparece nas duas telas. */}
          <AgentQuestionDialog />
          {/* Onde soltar uma janela destacada para encaixá-la de volta. */}
          <AlvoDeEncaixe />
          {/* Configurações: diálogo por cima das duas telas, aberto por `openSettings`. */}
          <SettingsDialogHost />
          {/* Tela cheia do app: a saída aparece com o ponteiro no alto da janela, em qualquer tela. */}
          <TelaCheia />
        </div>
      </PerformanceModeProvider>
    </ThemeProvider>
  )
}

export default App

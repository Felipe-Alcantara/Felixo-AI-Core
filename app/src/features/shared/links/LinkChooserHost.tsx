import { translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { copiarTexto } from '../ipc/copy-text'
import { NoticeStackItem } from '../notices/NoticeStack'
import { Copy, ExternalLink, Globe, Mail, ShieldAlert, X } from 'lucide-react'

import { revealHiddenUrlCharacters } from '../external-url-policy'
import { ExitPresence } from '../components/ExitPresence'

import {
  describeLinkDestination,
  linkChoiceEntries,
  runLinkChoice,
  type LinkChoice,
  type LinkDestination,
} from './link-destination'
import {
  focusLeavesLinkChooser,
  afterCamera,
  focusWhenReady,
  linkChooserKeyAction,
  placeLinkChooser,
  restoresFocusOnDismiss,
  type LinkChooserDismissCause,
} from './link-chooser-menu'
import {
  closeLinkChooser,
  getLinkChooserState,
  getWebpageOpener,
  subscribeLinkChooser,
  type FocusReturn,
  type LinkChooserRequest,
  type OpenedWebpage,
} from './link-chooser-store'
import {
  describeLinkOpenFailure,
  parseLinkOpenFailure,
  type LinkOpenFailureNotice,
} from './link-open-failure'

/** O texto de um endereço gigante (até 8.192 caracteres) não precisa ir inteiro para a tela. */
const MAX_SHOWN_CHARS = 600
const COPIED_NOTICE_MS = 1400
/** Quanto a região `status` fica vazia antes do anúncio. */
const COPIED_ANNOUNCE_DELAY_MS = 200

type Point = { left: number; top: number }

/** A janela do pedido, se ainda estiver aberta; senão a principal. */
const documentoVivo = (documento?: Document): Document => (documento?.defaultView ? documento : document)

/**
 * O menu "para onde abrir este link", o mesmo para o terminal, o Markdown e o
 * bloco Página Web. Montado uma vez no `App`, desenha o pedido que estiver no
 * `link-chooser-store`. Ao lado, uma região `status` anuncia "Link copiado",
 * porque o menu fecha no mesmo clique e nada mais mostraria que deu certo.
 *
 * Quando o processo principal avisa que um link não abriu (o sistema não tinha
 * navegador, ou a política recusou na hora de abrir), o host mostra o aviso
 * com "Copiar link": o menu já fechou, e sem isso a falha era silenciosa.
 */
export function LinkChooserHost() {
  useI18n() // redesenha ao trocar o idioma
  const { request, version } = useSyncExternalStore(subscribeLinkChooser, getLinkChooserState)
  // Os avisos que sobrevivem ao menu saem na mesma janela em que ele estava.
  const [copiedAt, setCopiedAt] = useState<(Point & { onde?: Document }) | null>(null)
  // A região `status` esvazia a cada cópia e só recebe o texto um instante
  // depois: trocar o nó por outro de mesmo texto, de uma vez, o NVDA não
  // anuncia na segunda cópia.
  const [announceCopy, setAnnounceCopy] = useState(false)
  // A área de transferência recusou: "Link copiado" não pode aparecer; este aviso diz o motivo.
  const [copyFailure, setCopyFailure] = useState<{ message: string; onde?: Document } | null>(null)
  const onCopyFailed = useCallback((message: string, onde?: Document) => setCopyFailure({ message, onde }), [])
  useEffect(() => {
    if (!copyFailure) return
    const timer = window.setTimeout(() => setCopyFailure(null), 4000)
    return () => window.clearTimeout(timer)
  }, [copyFailure])
  const onCopied = useCallback((at: Point, onde?: Document) => {
    setCopiedAt({ ...at, onde })
    setAnnounceCopy(false)
  }, [])

  useEffect(() => {
    if (!copiedAt) return
    const announce = window.setTimeout(() => setAnnounceCopy(true), COPIED_ANNOUNCE_DELAY_MS)
    const hide = window.setTimeout(() => {
      setCopiedAt(null)
      setAnnounceCopy(false)
    }, COPIED_NOTICE_MS)
    return () => {
      window.clearTimeout(announce)
      window.clearTimeout(hide)
    }
  }, [copiedAt])

  // Cada aviso novo é um nó novo (a `key`), e o leitor de tela o anuncia mesmo
  // quando o texto é igual ao anterior.
  const [failure, setFailure] = useState<{ notice: LinkOpenFailureNotice; key: number } | null>(null)
  useEffect(
    () =>
      window.felixo?.externalLinks?.onOpenFailed?.((raw) => {
        const parsed = parseLinkOpenFailure(raw)
        if (!parsed) return
        setFailure((current) => ({ notice: describeLinkOpenFailure(parsed), key: (current?.key ?? 0) + 1 }))
      }),
    [],
  )
  const closeFailure = useCallback(() => setFailure(null), [])

  return (
    <>
      {request &&
        createPortal(
          <LinkChooserMenu key={version} request={request} onCopied={onCopied} onCopyFailed={onCopyFailed} />,
          documentoVivo(request.documento).body,
        )}
      {copiedAt &&
        createPortal(
          <div
            aria-hidden
            className="pointer-events-none fixed z-70 rounded-md border border-white/10 bg-(--f-surface-panel) px-2 py-1 text-xs text-(--f-core-white-soft) shadow-xl"
            style={{ left: copiedAt.left, top: copiedAt.top }}
          >
            {translate('link.copiado')}
          </div>,
          documentoVivo(copiedAt.onde).body,
        )}
      <ExitPresence>
        {failure && (
          <NoticeStackItem>
            <LinkOpenFailureAlert
              key={failure.key}
              notice={failure.notice}
              onClose={closeFailure}
              onCopied={onCopied}
              onCopyFailed={onCopyFailed}
            />
          </NoticeStackItem>
        )}
      </ExitPresence>
      <ExitPresence>
        {copyFailure && (
          <NoticeStackItem documento={documentoVivo(copyFailure.onde)}>
            <div
              role="alert"
              data-felixo-link-copy-failure
              data-felixo-floating-layer
              className="rounded-md border border-white/10 bg-(--f-surface-panel) px-2 py-1 text-xs text-theme-error shadow-xl"
            >
              {copyFailure.message}
            </div>
          </NoticeStackItem>
        )}
      </ExitPresence>
      <div role="status" aria-live="polite" className="sr-only">
        {announceCopy && <span>{translate('link.copiado')}</span>}
      </div>
    </>
  )
}

type FailureAlertProps = {
  notice: LinkOpenFailureNotice
  onClose: () => void
  onCopied: (at: Point) => void
  onCopyFailed: (message: string) => void
}

/**
 * O aviso de um link que não abriu. Não rouba o foco (quem estava digitando
 * num terminal continua nele) e se anuncia como `alert`. Fica até a pessoa
 * copiar, fechar ou um aviso novo tomar o lugar: some sozinho seria perder o
 * endereço que ela talvez queira colar noutro lugar.
 *
 * Quem usa o aviso (clica em copiar ou no ×, aperta Esc) leva o foco para
 * ele. Ao fechar, o foco volta a quem o tinha quando o aviso apareceu: sem
 * isso, ele caía no `body`, o terminal parava de receber teclas e um
 * Backspace apagava o bloco selecionado no canvas.
 */
function LinkOpenFailureAlert({ notice, onClose, onCopied, onCopyFailed }: FailureAlertProps) {
  useI18n()
  const boxRef = useRef<HTMLDivElement>(null)
  const [returnFocus] = useState(() => {
    const active = document.activeElement
    return active instanceof HTMLElement && active !== document.body ? active : null
  })

  const close = () => {
    const active = document.activeElement
    const focusWasHere = active === document.body || Boolean(active && boxRef.current?.contains(active))
    onClose()
    if (focusWasHere) restoreFocus(returnFocus)
  }

  const copy = () => {
    const rect = boxRef.current?.getBoundingClientRect()
    void copiarTexto(notice.copyText).then((copy) => {
      if (!copy.ok) {
        // O aviso fica aberto com o motivo: fechar diria "copiado" sem ter copiado.
        onCopyFailed(copy.message)
        return
      }
      onCopied(rect ? { left: rect.left, top: Math.max(8, rect.top - 32) } : { left: 16, top: 16 })
      close()
    })
  }

  return (
    <div
      ref={boxRef}
      role="alert"
      data-felixo-link-open-failure
      data-felixo-tour-avoid
      // Clicar no aviso não é "clicar fora" da gaveta do terminal, e o foco
      // nele não substitui quem tinha o foco antes (ver `floating-layer.ts`).
      data-felixo-floating-layer
      data-felixo-focus-transient
      // Focável só por clique, como o menu: clicar no texto não solta o
      // teclado para o `body` (onde o Esc não fecharia nada).
      tabIndex={-1}
      className="felixo-flyout rounded-lg border border-white/10 bg-(--f-surface-panel) p-3 text-xs text-(--f-core-white-soft) shadow-2xl outline-hidden"
      onKeyDown={(event) => {
        // Nenhuma tecla daqui chega aos atalhos do canvas.
        event.stopPropagation()
        if (event.key === 'Escape') close()
      }}
    >
      <div className="flex items-start gap-2">
        <ShieldAlert size={14} className="mt-0.5 shrink-0 text-(--color-warning)" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-(--f-core-white)">{notice.title}</p>
          <p className="mt-0.5">{notice.detail}</p>
          <p className="mt-1 line-clamp-2 break-all font-mono text-[11px] text-(--f-core-secondary)">
            {shorten(revealHiddenUrlCharacters(notice.copyText))}
          </p>
        </div>
        <button
          type="button"
          aria-label={translate('link.fecharAviso')}
          title={translate('link.fecharAviso')}
          onClick={close}
          className="felixo-btn-icon shrink-0 rounded-sm p-0.5 text-(--f-core-secondary) hover:bg-white/10 hover:text-(--f-core-white)"
        >
          <X size={12} aria-hidden />
        </button>
      </div>
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          onClick={copy}
          className="felixo-btn flex items-center gap-1.5 rounded-sm border border-white/15 bg-white/8 px-2.5 py-1.5 text-xs text-(--f-core-white) hover:bg-white/14"
        >
          <Copy size={12} aria-hidden /> {notice.copyLabel}
        </button>
      </div>
    </div>
  )
}

type MenuProps = {
  request: LinkChooserRequest
  onCopied: (at: Point, onde?: Document) => void
  onCopyFailed: (message: string, onde?: Document) => void
}

function LinkChooserMenu({ request, onCopied, onCopyFailed }: MenuProps) {
  useI18n()
  const destination = useMemo(
    () => describeLinkDestination(request.url, request.origin),
    [request.url, request.origin],
  )
  // Lido ao abrir: sem canvas montado (tela do chat), não há onde criar o bloco.
  const [webpageOpener] = useState(getWebpageOpener)
  const entries = useMemo(
    () =>
      linkChoiceEntries(destination, {
        canOpenWebpage: webpageOpener !== null,
        webpageProfileName: request.webpageProfileName,
      }),
    [destination, webpageOpener, request.webpageProfileName],
  )
  const containerRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [active, setActive] = useState(0)
  const [position, setPosition] = useState<Point | null>(null)
  const descriptionId = useId()

  // Menu, medidas e escutas são os da janela onde o link está.
  const doc = documentoVivo(request.documento)
  const janela = doc.defaultView ?? window

  // Mede o menu já desenhado (fora da tela) e só então o põe no lugar: a
  // altura depende do destino, que pode ocupar de uma a várias linhas.
  useLayoutEffect(() => {
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    setPosition(
      placeLinkChooser(
        request.anchor,
        { width: rect.width, height: rect.height },
        { width: janela.innerWidth, height: janela.innerHeight },
      ),
    )
  }, [request.anchor, janela])

  useEffect(() => {
    // Ao abrir, um quadro depois: o gesto que abriu o menu (o `mouseup` do
    // xterm, o clique no link) ainda pode devolver o foco a quem foi clicado.
    const frame = janela.requestAnimationFrame(() => itemRefs.current[0]?.focus())
    return () => janela.cancelAnimationFrame(frame)
  }, [janela])

  /** Setas, Home e End: o foco anda na hora da tecla, sem esperar um quadro. */
  const moveTo = (index: number) => {
    setActive(index)
    itemRefs.current[index]?.focus()
  }

  const returnFocus = request.returnFocus
  /** Fecha sem escolha; `restoresFocusOnDismiss` diz quando o foco volta a quem abriu. */
  const dismiss = useCallback(
    (cause: LinkChooserDismissCause) => {
      const focusWasInMenu = Boolean(containerRef.current?.contains(doc.activeElement))
      closeLinkChooser()
      if (restoresFocusOnDismiss(cause, focusWasInMenu)) restoreFocus(returnFocus)
    },
    [returnFocus, doc],
  )

  useEffect(() => {
    // Nó de outra janela não passa em `instanceof Node`: vale o `nodeType`.
    const isOutside = (target: EventTarget | null) =>
      !((target as Node | null)?.nodeType && containerRef.current?.contains(target as Node))
    const onPointerDown = (event: PointerEvent) => {
      if (isOutside(event.target)) dismiss('pointer-outside')
    }
    // O canvas se move com a roda: o menu ficaria preso a um ponto que já não
    // é o link.
    const onWheel = (event: WheelEvent) => {
      if (isOutside(event.target)) dismiss('wheel')
    }
    const onResize = () => dismiss('resize')
    // Clicar dentro de uma Página Web não chega a este documento: o foco sai
    // da janela para a página, e é isso que fecha o menu.
    const onBlur = () => dismiss('window-blur')
    doc.addEventListener('pointerdown', onPointerDown, true)
    doc.addEventListener('wheel', onWheel, { capture: true, passive: true })
    janela.addEventListener('resize', onResize)
    janela.addEventListener('blur', onBlur)
    return () => {
      doc.removeEventListener('pointerdown', onPointerDown, true)
      doc.removeEventListener('wheel', onWheel, { capture: true })
      janela.removeEventListener('resize', onResize)
      janela.removeEventListener('blur', onBlur)
    }
  }, [dismiss, doc, janela])

  const choose = (choice: LinkChoice) => {
    let opened: OpenedWebpage | undefined
    runLinkChoice(choice, request.url, request.origin, {
      openExternal: (url) => {
        // O processo principal recebe o pedido de janela, aplica a política de
        // novo e entrega ao sistema; nenhuma janela nova nasce no app.
        window.open(url, '_blank')
      },
      openWebpage: webpageOpener
        ? (url) => {
            opened = webpageOpener(url, request.sourceNodeId)
          }
        : undefined,
      copy: (text) => {
        const at = position ?? { left: request.anchor.x, top: request.anchor.y }
        void copiarTexto(text).then((copy) => {
          if (copy.ok) onCopied(at, doc)
          else onCopyFailed(copy.message, doc)
        })
      },
    })
    closeLinkChooser()
    // O foco volta já para quem abriu: com o menu desmontado, ele cairia no
    // `body` durante o voo da câmera até o bloco novo.
    restoreFocus(request.returnFocus)
    if (opened) focusCanvasNodeAfterCamera(opened, request.returnFocus)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // Nenhuma tecla dentro do menu chega aos atalhos do canvas (Backspace
    // apagaria o bloco selecionado atrás do menu).
    event.stopPropagation()
    const action = linkChooserKeyAction(event.key, active, entries.length, event.repeat)
    if (!action) return
    // No `ignore`, é o `preventDefault` que segura o clique do item.
    event.preventDefault()
    if (action.type === 'ignore') return
    if (action.type === 'move') {
      moveTo(action.index)
      return
    }
    closeLinkChooser()
    restoreFocus(request.returnFocus)
  }

  return (
    <div
      ref={containerRef}
      // Focável só por clique: clicar no resumo ou na margem levaria o foco
      // para o `body`, e daí Esc e setas paravam de funcionar, o Esc chegava
      // aos ouvintes do documento (um modal por trás fechava) e, no canvas,
      // Backspace/Delete apagavam o bloco selecionado. Sem anel: quem está no
      // teclado continua nos itens.
      tabIndex={-1}
      // Nunca mais alto que a janela: com o resumo comprido (um e-mail com
      // muitos destinatários), o menu rola, e o foco num item o traz à vista.
      className="fixed z-70 max-h-[calc(100vh-16px)] w-72 max-w-[calc(100vw-16px)] felixo-flyout overflow-y-auto rounded-lg border border-white/10 bg-(--f-surface-panel) p-1.5 text-[13px] classico:text-xs text-(--f-core-white-soft) shadow-2xl outline-hidden"
      style={
        position
          ? { left: position.left, top: position.top }
          : { left: 0, top: 0, visibility: 'hidden' }
      }
      data-felixo-link-chooser
      // Camada flutuante (`shared/focus/floating-layer.ts`): clicar no menu
      // não é "clicar fora" da gaveta do terminal de onde o link veio, e o
      // foco nele não substitui quem tinha o foco antes.
      data-felixo-floating-layer
      // Foco passageiro: o menu some no blur da janela, e quem tinha o foco
      // antes dele é quem o recebe de volta.
      data-felixo-focus-transient
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (focusLeavesLinkChooser(containerRef.current, event.relatedTarget)) dismiss('focus-left')
      }}
    >
      <DestinationSummary id={descriptionId} destination={destination} />
      <div
        role="menu"
        aria-label={translate('link.abrir')}
        aria-describedby={descriptionId}
        className="mt-1 flex flex-col border-t border-white/10 pt-1"
      >
        {entries.map((entry, index) => (
          <button
            key={entry.choice}
            ref={(element) => {
              itemRefs.current[index] = element
            }}
            type="button"
            role="menuitem"
            // O NVDA não lê a descrição do `menu` ao cair numa escolha: sem
            // isto, a pessoa ouvia "Abrir no navegador" sem saber para onde.
            aria-describedby={descriptionId}
            tabIndex={index === active ? 0 : -1}
            onClick={() => choose(entry.choice)}
            data-link-choice={entry.choice}
            // `any-pointer`, não `pointer`: num notebook com tela sensível o
            // ponteiro principal é o touchpad, e o dedo ficaria com o alvo fino.
            // 44 px no toque (WCAG 2.5.5): com o padding de 10 px, o texto de 16 px dava 36.
            className="felixo-btn-flat flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-white/10 focus-visible:bg-white/10 any-pointer-coarse:min-h-11 [&>svg]:shrink-0"
          >
            <ChoiceIcon choice={entry.choice} destination={destination} />
            {/* Nome de perfil sem espaço quebra no meio em vez de passar da largura do menu. */}
            <span className="min-w-0 break-words">{entry.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function DestinationSummary({ id, destination }: { id: string; destination: LinkDestination }) {
  useI18n()
  if (!destination.ok) {
    return (
      <div id={id} className="px-2 pb-1 pt-0.5">
        <p className="flex items-center gap-1 font-medium text-(--color-warning)">
          <ShieldAlert size={12} aria-hidden /> {translate('link.recusadoTitulo')}
        </p>
        <p className="mt-0.5">{capitalize(destination.reason)}.</p>
        {destination.shownText && (
          <p className="mt-1 line-clamp-3 break-all font-mono text-[11px] text-(--f-core-secondary)">
            {shorten(destination.shownText)}
          </p>
        )}
      </div>
    )
  }

  return (
    <div id={id} className="px-2 pb-1 pt-0.5">
      <p className="text-[10px] uppercase tracking-wide text-(--f-core-secondary)">
        {destination.kind === 'email' ? translate('link.emailPara') : translate('link.levaA')}
      </p>
      <p className="break-all font-medium text-(--f-core-white)">{destination.headline}</p>
      {/* Fora do corte da URL: um `bcc` para um terceiro não passa sem ser lido. */}
      {destination.kind === 'email' &&
        destination.extraRecipients.map((recipients) => (
          <p key={recipients.label} className="break-all">
            <span className="text-(--f-core-secondary)">{recipients.label}:</span>{' '}
            <span className="font-medium text-(--f-core-white)">{recipients.addresses}</span>
          </p>
        ))}
      <p
        className="mt-0.5 line-clamp-3 break-all font-mono text-[11px] text-(--f-core-secondary)"
        title={destination.url.length > MAX_SHOWN_CHARS ? undefined : destination.url}
      >
        {shorten(destination.url)}
      </p>
    </div>
  )
}

function ChoiceIcon({ choice, destination }: { choice: LinkChoice; destination: LinkDestination }) {
  if (choice === 'copiar-link') return <Copy size={13} aria-hidden />
  if (choice === 'abrir-como-pagina-web') return <Globe size={13} aria-hidden />
  return destination.ok && destination.kind === 'email' ? (
    <Mail size={13} aria-hidden />
  ) : (
    <ExternalLink size={13} aria-hidden />
  )
}

function capitalize(text: string): string {
  return text ? `${text[0].toUpperCase()}${text.slice(1)}` : text
}

function shorten(text: string): string {
  return text.length > MAX_SHOWN_CHARS ? `${text.slice(0, MAX_SHOWN_CHARS - 1)}…` : text
}

/**
 * `preventScroll`: quem abriu o menu pode estar só em parte na tela (o webview
 * de uma Página Web grande, um link na borda). Sem isto, o navegador rolava o
 * container do React Flow para mostrar o elemento, e o canvas inteiro saía do
 * lugar — com o painel de baixo e a barra lateral por cima dos controles.
 */
function restoreFocus(target: FocusReturn | null | undefined): void {
  if (target?.isConnected) target.focus({ preventScroll: true })
}

/**
 * O bloco novo recebe o foco quando a câmera chega nele, para quem está no
 * teclado continuar dali. Antes disso não adianta: o bloco nascido fora da
 * tela entra no DOM na hora, sai quando o React Flow o mede fora do container
 * e só volta com a câmera (ver `OpenedWebpage`). Enquanto isso o foco fica em
 * quem abriu o menu; se a pessoa levar o foco a outro lugar no meio, ele fica
 * lá. `preventScroll`: focar um nó não pode rolar o container do React Flow.
 */
function focusCanvasNodeAfterCamera(opened: OpenedWebpage, origin: FocusReturn | null | undefined): void {
  void afterCamera(opened.cameraSettled).then(() =>
    focusWhenReady({
      find: () => {
        const node = document.querySelector<HTMLElement>(
          `.react-flow__node[data-id="${CSS.escape(opened.id)}"]`,
        )
        return node ? { focus: () => node.focus({ preventScroll: true }) } : null
      },
      isFocusFree: () => {
        const active = document.activeElement
        return !active || active === document.body || active === (origin as unknown as Element | null)
      },
      // O foco já está em quem abriu o menu.
      giveUp: () => undefined,
      requestFrame: (callback) => window.requestAnimationFrame(callback),
    }),
  )
}

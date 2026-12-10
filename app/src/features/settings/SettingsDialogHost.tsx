import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { onCloseSettingsRequest, onOpenSettingsRequest, type OpenSettingsRequest } from './settings-events'

const SettingsDialog = lazy(() => import('./SettingsDialog').then(({ SettingsDialog: component }) => ({ default: component })))

/**
 * Fica montado no `App`, acima do canvas e do chat, e abre o diálogo de
 * Configurações quando alguém chama `openSettings`. O diálogo é um modal do
 * renderer principal: nada abaixo dele é desmontado nem recarregado. Ao fechar,
 * o foco volta a quem estava com ele ao abrir.
 */
export function SettingsDialogHost() {
  const [request, setRequest] = useState<(OpenSettingsRequest & { id: number }) | null>(null)
  const openerRef = useRef<HTMLElement | null>(null)
  const counterRef = useRef(0)

  useEffect(
    () =>
      onOpenSettingsRequest((next) => {
        // Um segundo pedido com o diálogo aberto remonta só o diálogo (nunca o canvas); o foco a devolver continua o original.
        const active = document.activeElement
        if (!openerRef.current && active instanceof HTMLElement && active !== document.body) openerRef.current = active
        counterRef.current += 1
        setRequest({ ...next, id: counterRef.current })
      }),
    [],
  )

  const close = useCallback(() => {
    setRequest(null)
    const opener = openerRef.current
    openerRef.current = null
    // Depois de o diálogo sair da tela, para o foco não cair no que ficou escondido.
    if (opener?.isConnected) window.requestAnimationFrame(() => opener.focus({ preventScroll: true }))
  }, [])

  useEffect(() => onCloseSettingsRequest(close), [close])

  if (!request) return null
  return (
    <Suspense fallback={null}>
      <SettingsDialog key={request.id} topico={request.topico} configuracao={request.configuracao} onClose={close} />
    </Suspense>
  )
}

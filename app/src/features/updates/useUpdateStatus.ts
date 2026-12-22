import { useI18n } from '../i18n/useI18n'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { reportActionFailure } from '../canvas/services/canvas-persistence-status'
import { instalarAtualizacao, verificarAtualizacao } from './update-actions'
import {
  presentUpdateStatus,
  updateNoticeKey,
  type UpdatePresentation,
  type UpdateStatus,
} from './update-presentation'

/**
 * O status do auto-updater, pronto para a interface.
 *
 * O processo principal já verifica sozinho (logo após abrir e a cada dez
 * minutos) e emite o resultado por IPC; aqui só assinamos esse fluxo. A
 * primeira leitura vem de `getStatus()` porque a verificação inicial pode ter
 * acontecido antes de este componente montar — sem ela, uma atualização já
 * baixada ficaria invisível até o próximo ciclo.
 *
 * Sem `window.felixo` (navegador, testes) tudo fica desligado.
 */
export function useUpdateStatus(): {
  /** O status cru do updater (Configurações → Geral mostra versão, última checagem e o botão de baixar). */
  status: UpdateStatus | null
  presentation: UpdatePresentation
  dismissed: boolean
  dismiss: () => void
  install: () => void
  check: () => void
} {
  // O texto é montado fora do React: trocar o idioma refaz a apresentação.
  const { locale } = useI18n()
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)

  useEffect(() => {
    const bridge = window.felixo?.updates
    if (!bridge) return

    let cancelled = false
    // Se um evento `onStatus` chegar antes de `getStatus()` resolver, o
    // snapshot inicial já está desatualizado quando a promise finalmente
    // resolve — sem esta guarda, ele sobrescrevia o status mais novo já
    // aplicado pelo evento e a interface "regredia" visualmente.
    let receivedPush = false

    // Sem a leitura inicial o próximo evento `onStatus` traz o estado; a rejeição não vira unhandledrejection.
    void bridge
      .getStatus()
      .then((result) => {
        if (!cancelled && !receivedPush && result?.status) {
          setStatus(result.status)
        }
      })
      .catch(() => {})

    const unsubscribe = bridge.onStatus((next) => {
      if (cancelled) return
      receivedPush = true
      setStatus(next)
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  const presentation = useMemo(() => (void locale, presentUpdateStatus(status)), [status, locale])

  const noticeKey = updateNoticeKey(status)

  const dismiss = useCallback(() => {
    setDismissedKey(noticeKey)
  }, [noticeKey])

  const install = useCallback(() => {
    void instalarAtualizacao(window.felixo?.updates).then((result) => {
      if (!result.ok) reportActionFailure('atualizacao:instalar', result.message)
    })
  }, [])

  /**
   * Verifica agora, sem esperar o ciclo de dez minutos.
   *
   * O processo principal já emite o novo status por IPC, incluindo o
   * 'checking' — então não há nada a fazer com o retorno aqui: a interface
   * reage ao fluxo, como no resto do ciclo.
   */
  const check = useCallback(() => {
    void verificarAtualizacao(window.felixo?.updates).then((result) => {
      if (!result.ok) reportActionFailure('atualizacao:verificar', result.message)
    })
  }, [])

  const dismissed = dismissedKey !== null && dismissedKey === noticeKey

  return { status, presentation, dismissed, dismiss, install, check }
}

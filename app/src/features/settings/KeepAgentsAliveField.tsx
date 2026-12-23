import { useEffect, useState } from 'react'
import { ServerCog } from 'lucide-react'
import { useI18n } from '../i18n/useI18n'
import { FelixoToggle } from '../shared/components/FelixoToggle'
import { resultadoDeIpc } from '../shared/ipc/ipc-result'
import { SettingsHeader } from './SettingsSection'

type Status = Awaited<ReturnType<NonNullable<NonNullable<Window['felixo']>['ptyHost']>['status']>>

const POLL_MS = 400

/**
 * Liga o serviço de terminais (`electron/services/pty-host-keeper.cjs`). O
 * processo principal faz a cópia e responde quando termina; aqui só se mostra o
 * tamanho antes, o andamento durante e o motivo quando falha.
 */
export function KeepAgentsAliveField() {
  const { t } = useI18n()
  const [status, setStatus] = useState<Status | null>(null)
  const [changing, setChanging] = useState(false)
  const [message, setMessage] = useState('')
  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.ptyHost
  // A abertura do app também pode estar copiando (versão nova com a opção ligada).
  const copying = changing || Boolean(status?.progress)

  useEffect(() => {
    let cancelled = false
    const read = () =>
      void resultadoDeIpc(() => bridge?.status(), t('config.agentesVivos.erroLer')).then((result) => {
        if (cancelled) return
        if (result.ok) setStatus(result.value)
        else setMessage(result.message)
      })
    read()
    const timer = copying ? window.setInterval(read, POLL_MS) : undefined
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [bridge, copying, t])

  async function change(enabled: boolean) {
    setMessage('')
    setChanging(true)
    const result = await resultadoDeIpc(() => bridge?.setEnabled(enabled), t('config.agentesVivos.erroMudar'))
    setChanging(false)
    if (result.ok) setStatus(result.value)
    else setMessage(result.message)
  }

  const size = status?.sizeBytes ? t('config.agentesVivos.tamanho', { mb: Math.round(status.sizeBytes / 1024 / 1024) }) : t('config.agentesVivos.tamanhoIncerto')
  const percent = status?.progress?.total ? Math.floor((status.progress.done / status.progress.total) * 100) : 0
  const title = t('config.reg.agentes-sempre-vivos.rotulo')
  const failure = message || status?.problem

  return (
    <section>
      <SettingsHeader
        icon={ServerCog}
        title={title}
        action={
          <FelixoToggle checked={status?.enabled === true} onChange={(value) => void change(value)} label={title} disabled={!status || copying} />
        }
      >
        {t('config.agentesVivos.ajuda', { tamanho: size })}
      </SettingsHeader>
      {copying && (
        <p role="status" className="mt-3 text-xs text-zinc-400">
          {status?.progress ? t('config.agentesVivos.copiando', { porcento: percent }) : t('config.agentesVivos.preparando')}
        </p>
      )}
      {!copying && status?.enabled === false && Boolean(status.sessions) && (
        <p role="status" className="mt-3 text-xs text-zinc-400">
          {t('config.agentesVivos.jaAbertos')}
        </p>
      )}
      {failure && !copying && (
        <p role="alert" data-tone="warn" className="felixo-settings-notice mt-3">
          {failure}
        </p>
      )}
    </section>
  )
}

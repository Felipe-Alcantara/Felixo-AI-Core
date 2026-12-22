import { useEffect, useState } from 'react'
import { ServerCog } from 'lucide-react'
import { FelixoToggle } from '../shared/components/FelixoToggle'
import { resultadoDeIpc } from '../shared/ipc/ipc-result'
import { SettingsHeader } from './SettingsSection'

type Status = Awaited<ReturnType<NonNullable<NonNullable<Window['felixo']>['ptyHost']>['status']>>

const TITLE = 'Manter os agentes vivos quando o app atualiza ou trava'
const POLL_MS = 400

/**
 * Liga o serviço de terminais (`electron/services/pty-host-keeper.cjs`). O
 * processo principal faz a cópia e responde quando termina; aqui só se mostra o
 * tamanho antes, o andamento durante e o motivo quando falha.
 */
export function KeepAgentsAliveField() {
  const [status, setStatus] = useState<Status | null>(null)
  const [changing, setChanging] = useState(false)
  const [message, setMessage] = useState('')
  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.ptyHost
  // A abertura do app também pode estar copiando (versão nova com a opção ligada).
  const copying = changing || Boolean(status?.progress)

  useEffect(() => {
    let cancelled = false
    const read = () =>
      void resultadoDeIpc(() => bridge?.status(), 'Não foi possível ler esta opção.').then((result) => {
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
  }, [bridge, copying])

  async function change(enabled: boolean) {
    setMessage('')
    setChanging(true)
    const result = await resultadoDeIpc(() => bridge?.setEnabled(enabled), 'Não foi possível mudar esta opção.')
    setChanging(false)
    if (result.ok) setStatus(result.value)
    else setMessage(result.message)
  }

  const size = status?.sizeBytes ? `cerca de ${Math.round(status.sizeBytes / 1024 / 1024)} MB` : 'algumas centenas de MB'
  const percent = status?.progress?.total ? Math.floor((status.progress.done / status.progress.total) * 100) : 0
  const failure = message || status?.problem

  return (
    <section>
      <SettingsHeader
        icon={ServerCog}
        title={TITLE}
        action={
          <FelixoToggle checked={status?.enabled === true} onChange={(value) => void change(value)} label={TITLE} disabled={!status || copying} />
        }
      >
        Ligado, atualizar ou travar o app não encerra os agentes: ao reabrir, cada terminal volta como estava. Sair
        continua encerrando, e sem o app de volta em 30 minutos eles também são encerrados. Ao ligar, o app copia{' '}
        {size} para a pasta de dados; ao desligar, apaga.
      </SettingsHeader>
      {copying && (
        <p role="status" className="mt-3 text-xs text-zinc-400">
          {status?.progress ? `Copiando os arquivos… ${percent}%` : 'Preparando…'}
        </p>
      )}
      {!copying && status?.enabled === false && Boolean(status.sessions) && (
        <p role="status" className="mt-3 text-xs text-zinc-400">
          Os terminais já abertos continuam no programa separado até você sair do app.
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

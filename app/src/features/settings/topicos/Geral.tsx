import { useEffect, useId, useState } from 'react'
import { BookOpen, DoorOpen, Download, RefreshCw } from 'lucide-react'
import { LanguageField } from '../../i18n/LanguageField'
import { onboardingStore } from '../../onboarding/onboarding-store-proxy'
import { AutoStartSection } from '../../shared/autostart/AutoStartSection'
import { FelixoSelect } from '../../shared/components/FelixoSelect'
import { FelixoToggle } from '../../shared/components/FelixoToggle'
import { RelaunchButton } from '../../shared/graphics/RelaunchButton'
import { resultadoDeIpc } from '../../shared/ipc/ipc-result'
import { baixarAtualizacao, definirBaixarAutomaticamente } from '../../updates/update-actions'
import { useAppVersion } from '../../updates/useAppVersion'
import { useUpdateStatus } from '../../updates/useUpdateStatus'
import { AdvancedOptions, SettingRow } from '../SettingsParts'
import { closeSettings } from '../settings-events'

const BUTTON_CLASS =
  'felixo-btn inline-flex h-8 items-center justify-center gap-2 rounded-sm border border-white/10 px-3 text-xs font-medium text-zinc-200 hover:bg-white/8 disabled:cursor-not-allowed disabled:opacity-50'
const HELP_CLASS = 'mt-1 text-[11px] leading-relaxed text-zinc-500'
const ERROR_CLASS = 'mt-2 text-[11px] leading-relaxed text-(--color-warning)'

type CloseBehavior = 'tray' | 'quit'

const CLOSE_OPTIONS = [
  { value: 'tray', label: 'Esconder na bandeja (os agentes continuam rodando)' },
  { value: 'quit', label: 'Encerrar o app' },
]

/**
 * "Ao fechar a janela" (o X): esconder na bandeja ou encerrar. Grava ao mudar, no processo
 * principal, e vale já no próximo X. Só existe onde há bandeja (Windows e Linux instalados).
 */
export function CloseBehaviorField() {
  const [config, setConfig] = useState<{ behavior: CloseBehavior; supported: boolean } | null>(null)
  const [message, setMessage] = useState('')
  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.closeBehavior

  useEffect(() => {
    let cancelled = false
    void resultadoDeIpc(() => bridge?.get(), 'Não foi possível ler o que fazer ao fechar a janela.').then((result) => {
      if (cancelled) return
      if (!result.ok) return setMessage(result.message)
      setConfig({ behavior: result.value.behavior === 'quit' ? 'quit' : 'tray', supported: result.value.supported === true })
    })
    return () => {
      cancelled = true
    }
  }, [bridge])

  async function change(value: string) {
    if ((value !== 'tray' && value !== 'quit') || !config) return
    setMessage('')
    const result = await resultadoDeIpc(() => bridge?.set(value), 'Não foi possível salvar o que fazer ao fechar a janela.')
    // Falhou: a escolha mostrada continua a que está valendo de verdade.
    if (!result.ok) return setMessage(result.message)
    setConfig({ behavior: value, supported: result.value.supported === true })
  }

  return (
    <div className="block text-xs text-zinc-400">
      <span className="mb-1 flex items-center gap-1.5 text-zinc-300">
        <DoorOpen size={13} aria-hidden="true" />
        Ao fechar a janela
      </span>
      {config?.supported ? (
        <FelixoSelect value={config.behavior} options={CLOSE_OPTIONS} onChange={(value) => void change(value)} aria-label="Ao fechar a janela" />
      ) : (
        <p className="leading-relaxed text-zinc-500">
          {config
            ? 'Nesta instalação o X sempre encerra o app: a bandeja existe só no Windows e no Linux instalados (no macOS o app fica no Dock).'
            : 'Carregando…'}
        </p>
      )}
      {config?.supported && (
        <p className={HELP_CLASS}>
          Na bandeja, os agentes seguem rodando e o app volta pelo ícone. Encerrar pergunta antes se houver terminal ativo.
        </p>
      )}
      {message && (
        <p role="alert" className={ERROR_CLASS}>
          {message}
        </p>
      )}
    </div>
  )
}

/**
 * "Abrir o tutorial sozinho": o processo principal só lê a escolha ao abrir o app, então
 * ela vale na próxima abertura (por isso o "Reiniciar agora" depois de mudar).
 */
export function TutorialAutoOpenField() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [changed, setChanged] = useState(false)
  const [message, setMessage] = useState('')
  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.onboarding

  useEffect(() => {
    let cancelled = false
    void resultadoDeIpc(() => bridge?.getAutoOpen?.(), 'Não foi possível ler a preferência do tutorial.').then((result) => {
      if (cancelled) return
      if (!result.ok) return setMessage(result.message)
      setEnabled(result.value.autoOpen !== false)
    })
    return () => {
      cancelled = true
    }
  }, [bridge])

  async function change(next: boolean) {
    setMessage('')
    const result = await resultadoDeIpc(() => bridge?.setAutoOpen?.(next), 'Não foi possível salvar a preferência do tutorial.')
    if (!result.ok) return setMessage(result.message)
    setEnabled(next)
    setChanged(true)
  }

  return (
    <div className="block text-xs text-zinc-400">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5 text-zinc-300">
          <BookOpen size={13} aria-hidden="true" />
          Abrir o tutorial no primeiro uso
        </span>
        {enabled !== null && <FelixoToggle checked={enabled} onChange={(next) => void change(next)} label="Abrir o tutorial no primeiro uso" />}
      </div>
      <p className={HELP_CLASS}>
        Desligado, o tutorial e os avisos de novidade só abrem quando você pedir, pela Ajuda. A escolha vale na próxima vez que o app abrir.
      </p>
      {changed && <RelaunchButton />}
      {message && (
        <p role="alert" className={ERROR_CLASS}>
          {message}
        </p>
      )}
    </div>
  )
}

/**
 * "Redefinir tutoriais": esquece o que já foi mostrado e abre o tutorial inicial de novo. A
 * confirmação é na própria tela (nunca `window.confirm`, que trava o renderer). O diálogo
 * fecha antes, para o tutorial aparecer por cima do canvas e não por baixo do modal.
 */
export function TutorialResetField() {
  const [confirming, setConfirming] = useState(false)
  const questionId = useId()

  function confirm() {
    closeSettings()
    window.requestAnimationFrame(() => onboardingStore.reset())
  }

  return (
    <div className="block text-xs text-zinc-400">
      <span className="mb-1 flex items-center gap-1.5 text-zinc-300">
        <RefreshCw size={13} aria-hidden="true" />
        Redefinir tutoriais
      </span>
      <p className={HELP_CLASS}>Mostra o tutorial inicial e as novidades de novo, como se fosse a primeira vez.</p>
      {confirming ? (
        <div role="group" aria-labelledby={questionId} className="mt-2">
          <p id={questionId} className="text-[11px] leading-relaxed text-zinc-300">
            Redefinir os tutoriais e abrir o inicial agora?
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" className={BUTTON_CLASS} onClick={confirm}>
              Redefinir e abrir
            </button>
            <button type="button" className={BUTTON_CLASS} onClick={() => setConfirming(false)}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className={`${BUTTON_CLASS} mt-2`} onClick={() => setConfirming(true)}>
          Redefinir tutoriais
        </button>
      )}
    </div>
  )
}

function formatCheckedAt(iso: string | undefined): string {
  const date = iso ? new Date(iso) : null
  if (!date || Number.isNaN(date.getTime())) return 'ainda não nesta abertura do app'
  return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

/** Atualizações: versão instalada, última verificação, "Verificar agora" e, com download manual, "Baixar agora". */
export function UpdatesField() {
  const version = useAppVersion()
  const { status, check } = useUpdateStatus()
  const [message, setMessage] = useState('')
  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.updates
  const state = status?.state
  const busy = state === 'checking' || state === 'downloading'
  const canCheck = Boolean(bridge) && state !== 'disabled' && !busy && status !== null
  const canDownload = state === 'available' && status?.autoDownload === false

  async function download() {
    setMessage('')
    const result = await baixarAtualizacao(bridge)
    if (!result.ok) setMessage(result.message)
  }

  return (
    <div className="block text-xs text-zinc-400">
      <span className="mb-1 flex items-center gap-1.5 text-zinc-300">
        <Download size={13} aria-hidden="true" />
        Atualizações
      </span>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[11px] leading-relaxed">
        <dt className="text-zinc-500">Versão instalada</dt>
        <dd className="text-zinc-300">{version ?? 'indisponível'}</dd>
        <dt className="text-zinc-500">Última verificação</dt>
        <dd className="text-zinc-300">{formatCheckedAt(status?.lastCheckedAt)}</dd>
      </dl>
      {status && (
        <p role="status" className={HELP_CLASS}>
          {state === 'disabled' ? 'As atualizações automáticas só funcionam no app instalado.' : status.message}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={BUTTON_CLASS} disabled={!canCheck} onClick={check}>
          <RefreshCw size={13} aria-hidden="true" />
          Verificar agora
        </button>
        {canDownload && (
          <button type="button" className={BUTTON_CLASS} onClick={() => void download()}>
            <Download size={13} aria-hidden="true" />
            Baixar agora
          </button>
        )}
      </div>
      {message && (
        <p role="alert" className={ERROR_CLASS}>
          {message}
        </p>
      )}
    </div>
  )
}

/** Avançado: baixar a atualização assim que ela aparece (padrão) ou esperar o "Baixar agora". */
export function AutoDownloadField() {
  const { status } = useUpdateStatus()
  const [message, setMessage] = useState('')
  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.updates
  // Até o primeiro status chegar a escolha é a de sempre: ligado.
  const enabled = status?.autoDownload !== false

  async function change(next: boolean) {
    setMessage('')
    const result = await definirBaixarAutomaticamente(bridge, next)
    if (!result.ok) setMessage(result.message)
  }

  return (
    <div className="block text-xs text-zinc-400">
      <div className="flex items-center justify-between gap-3">
        <span className="text-zinc-300">Baixar atualizações automaticamente</span>
        <FelixoToggle checked={enabled} disabled={!bridge || !status} onChange={(next) => void change(next)} label="Baixar atualizações automaticamente" />
      </div>
      <p className={HELP_CLASS}>
        Desligado, o Felixo avisa que há uma versão nova e só baixa quando você clicar em "Baixar agora".
      </p>
      {message && (
        <p role="alert" className={ERROR_CLASS}>
          {message}
        </p>
      )}
    </div>
  )
}

export function Geral() {
  return (
    <div className="flex flex-col gap-3">
      <SettingRow id="iniciar-com-o-sistema">
        <AutoStartSection />
      </SettingRow>
      <SettingRow id="ao-fechar-a-janela">
        <CloseBehaviorField />
      </SettingRow>
      <SettingRow id="idioma">
        <LanguageField />
      </SettingRow>
      <SettingRow id="tutorial-primeiro-uso">
        <TutorialAutoOpenField />
      </SettingRow>
      <SettingRow id="tutorial-redefinir">
        <TutorialResetField />
      </SettingRow>
      <SettingRow id="atualizacoes">
        <UpdatesField />
      </SettingRow>
      <AdvancedOptions>
        <SettingRow id="atualizacoes-baixar-sozinho">
          <AutoDownloadField />
        </SettingRow>
      </AdvancedOptions>
    </div>
  )
}

import { useEffect, useId, useRef, useState } from 'react'
import { BookOpen, CloudDownload, DoorOpen, Download, RefreshCw, SquareTerminal } from 'lucide-react'
import { LanguageField } from '../../i18n/LanguageField'
import { onboardingStore } from '../../onboarding/onboarding-store-proxy'
import { AutoStartSection } from '../../shared/autostart/AutoStartSection'
import { FelixoSelect } from '../../shared/components/FelixoSelect'
import { FelixoToggle } from '../../shared/components/FelixoToggle'
import { RelaunchButton } from '../../shared/graphics/RelaunchButton'
import { restoreFocusIfLost } from '../../canvas/services/restore-focus'
import { RoutinesSection } from '../../shared/routines/RoutinesSection'
import { SystemChangesSection } from '../../shared/system-changes/SystemChangesSection'
import { resultadoDeIpc } from '../../shared/ipc/ipc-result'
import { baixarAtualizacao, definirBaixarAutomaticamente } from '../../updates/update-actions'
import { useAppVersion } from '../../updates/useAppVersion'
import { useUpdateStatus } from '../../updates/useUpdateStatus'
import { AdvancedOptions, TopicSection } from './comum'
import { SettingsHeader } from '../SettingsSection'
import { closeSettings } from '../settings-events'

const BUTTON_CLASS =
  'felixo-btn felixo-settings-btn'
const ERROR_CLASS = 'felixo-settings-notice mt-3'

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
    <div>
      <SettingsHeader icon={DoorOpen} title="Ao fechar a janela">
        {!config
          ? 'Carregando…'
          : config.supported
            ? 'Na bandeja, os agentes seguem rodando e o app volta pelo ícone. Encerrar pergunta antes se houver terminal ativo.'
            : 'Nesta instalação fechar a janela sempre encerra o app e os agentes, e pergunta antes se houver terminal ativo. A bandeja existe só no Windows e no Linux instalados; no GNOME, precisa da extensão de ícones na bandeja.'}
      </SettingsHeader>
      {config?.supported && (
        <div className="mt-3">
          <FelixoSelect value={config.behavior} options={CLOSE_OPTIONS} onChange={(value) => void change(value)} aria-label="Ao fechar a janela" />
        </div>
      )}
      {message && (
        <p role="alert" data-tone="warn" className={ERROR_CLASS}>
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
    <div>
      <SettingsHeader
        icon={BookOpen}
        title="Abrir o tutorial no primeiro uso"
        action={enabled !== null && <FelixoToggle checked={enabled} onChange={(next) => void change(next)} label="Abrir o tutorial no primeiro uso" />}
      >
        Desligado, o tutorial e os avisos de novidade só abrem quando você pedir, pela Ajuda.
      </SettingsHeader>
      {changed && <RelaunchButton />}
      {message && (
        <p role="alert" data-tone="warn" className={ERROR_CLASS}>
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
  const triggerRef = useRef<HTMLButtonElement>(null)

  function cancel() {
    setConfirming(false)
    restoreFocusIfLost(triggerRef)
  }

  function confirm() {
    closeSettings()
    window.requestAnimationFrame(() => onboardingStore.reset())
  }

  return (
    <div>
      <SettingsHeader
        icon={RefreshCw}
        title="Redefinir tutoriais"
        action={
          !confirming && (
            <button ref={triggerRef} type="button" className={BUTTON_CLASS} onClick={() => setConfirming(true)}>
              Redefinir tutoriais
            </button>
          )
        }
      >
        Mostra o tutorial inicial e as novidades de novo, como se fosse a primeira vez.
      </SettingsHeader>
      {confirming && (
        <div role="group" aria-labelledby={questionId} className="felixo-settings-notice felixo-anim-settings-in mt-3 flex flex-wrap items-center justify-between gap-2">
          <p id={questionId}>Redefinir os tutoriais e abrir o inicial agora?</p>
          <div className="flex gap-2">
            <button type="button" autoFocus className={BUTTON_CLASS} onClick={cancel}>
              Cancelar
            </button>
            <button type="button" className={`${BUTTON_CLASS} felixo-settings-btn-primary`} onClick={confirm}>
              Redefinir e abrir
            </button>
          </div>
        </div>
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
    <div>
      <SettingsHeader
        icon={Download}
        title="Atualizações"
        action={
          <button type="button" className={BUTTON_CLASS} disabled={!canCheck} onClick={check}>
            <RefreshCw size={13} aria-hidden="true" className={state === 'checking' ? 'animate-spin' : undefined} />
            Verificar agora
          </button>
        }
      >
        {status && (
          <p role="status">
            {state === 'disabled' ? 'As atualizações automáticas só funcionam no app instalado.' : status.message}
          </p>
        )}
      </SettingsHeader>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="felixo-settings-item">
          <dt className="text-zinc-500">Versão instalada</dt>
          <dd className="mt-0.5 font-medium text-zinc-200">{version ?? 'indisponível'}</dd>
        </div>
        <div className="felixo-settings-item">
          <dt className="text-zinc-500">Última verificação</dt>
          <dd className="mt-0.5 font-medium text-zinc-200">{formatCheckedAt(status?.lastCheckedAt)}</dd>
        </div>
      </dl>
      {canDownload && (
        <button type="button" className={`${BUTTON_CLASS} felixo-settings-btn-primary mt-3`} onClick={() => void download()}>
          <Download size={13} aria-hidden="true" />
          Baixar agora
        </button>
      )}
      {message && (
        <p role="alert" data-tone="warn" className={ERROR_CLASS}>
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
    <div>
      <SettingsHeader
        icon={CloudDownload}
        title="Baixar atualizações automaticamente"
        action={<FelixoToggle checked={enabled} disabled={!bridge || !status} onChange={(next) => void change(next)} label="Baixar atualizações automaticamente" />}
      >
        Desligado, o Felixo avisa que há uma versão nova e só baixa quando você clicar em "Baixar agora".
      </SettingsHeader>
      {message && (
        <p role="alert" data-tone="warn" className={ERROR_CLASS}>
          {message}
        </p>
      )}
    </div>
  )
}

/**
 * Instalação automática das CLIs oficiais: grava no processo principal ao mudar. Ligar roda na
 * hora; desligar não interrompe a rodada que já começou.
 */
export function CliAutoInstallField() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [message, setMessage] = useState('')
  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.cliSetup

  useEffect(() => {
    let cancelled = false
    void resultadoDeIpc(() => bridge?.getAutoInstall?.(), 'Não foi possível ler a opção das CLIs.').then((result) => {
      if (cancelled) return
      if (!result.ok) return setMessage(result.message)
      setEnabled(result.value.enabled !== false)
    })
    return () => {
      cancelled = true
    }
  }, [bridge])

  async function change(next: boolean) {
    setMessage('')
    const result = await resultadoDeIpc(() => bridge?.setAutoInstall?.(next), 'Não foi possível salvar a opção das CLIs.')
    if (!result.ok) return setMessage(result.message)
    setEnabled(next)
  }

  return (
    <div>
      <SettingsHeader
        icon={SquareTerminal}
        title="Instalar e atualizar as CLIs sozinho"
        action={enabled !== null && <FelixoToggle checked={enabled} onChange={(next) => void change(next)} label="Instalar e atualizar as CLIs sozinho" />}
      >
        Ao abrir, o app instala o Claude, o Codex e o Gemini que faltarem e atualiza os que já existem.
      </SettingsHeader>
      {enabled === false && (
        <p role="status" data-tone="warn" className={ERROR_CLASS}>
          Desligado, o app não instala as CLIs que faltam, não atualiza nenhuma e não repara instalação quebrada. Instale pelo Chat, em
          Configurar modelos, ou pelo seu terminal.
        </p>
      )}
      {message && (
        <p role="alert" data-tone="warn" className={ERROR_CLASS}>
          {message}
        </p>
      )}
    </div>
  )
}

export function Geral() {
  return (
    <div className="flex flex-col gap-3">
      <TopicSection id="iniciar-com-o-sistema">
        <AutoStartSection />
      </TopicSection>
      <TopicSection id="rotinas">
        <RoutinesSection />
      </TopicSection>
      <TopicSection id="ajustes-do-sistema">
        <SystemChangesSection />
      </TopicSection>
      <TopicSection id="ao-fechar-a-janela">
        <CloseBehaviorField />
      </TopicSection>
      <TopicSection id="idioma">
        <LanguageField />
      </TopicSection>
      <TopicSection id="tutorial-primeiro-uso">
        <TutorialAutoOpenField />
      </TopicSection>
      <TopicSection id="tutorial-redefinir">
        <TutorialResetField />
      </TopicSection>
      <TopicSection id="atualizacoes">
        <UpdatesField />
      </TopicSection>
      <TopicSection id="clis-instalacao-automatica">
        <CliAutoInstallField />
      </TopicSection>
      <AdvancedOptions>
        <TopicSection id="atualizacoes-baixar-sozinho">
          <AutoDownloadField />
        </TopicSection>
      </AdvancedOptions>
    </div>
  )
}

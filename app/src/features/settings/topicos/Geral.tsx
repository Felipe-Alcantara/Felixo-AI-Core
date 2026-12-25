import { useEffect, useId, useRef, useState } from 'react'
import { BookOpen, CloudDownload, DoorOpen, Download, RefreshCw, RotateCcw, SquareTerminal } from 'lucide-react'
import { getLocale, translate } from '../../i18n/i18n-store'
import { LanguageField } from '../../i18n/LanguageField'
import { useI18n } from '../../i18n/useI18n'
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
import { ExitPresence } from '../../shared/components/ExitPresence'

const BUTTON_CLASS =
  'felixo-btn felixo-settings-btn'
const ERROR_CLASS = 'felixo-settings-notice mt-3'

type CloseBehavior = 'tray' | 'quit'


/**
 * "Ao fechar a janela" (o X): esconder na bandeja ou encerrar. Grava ao mudar, no processo
 * principal, e vale já no próximo X. Só existe onde há bandeja (Windows e Linux instalados).
 */
export function CloseBehaviorField() {
  const [config, setConfig] = useState<{ behavior: CloseBehavior; supported: boolean } | null>(null)
  const [message, setMessage] = useState('')
  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.closeBehavior
  const { t } = useI18n()
  const opcoes = [
    { value: 'tray', label: t('config.fechar.bandeja') },
    { value: 'quit', label: t('config.fechar.encerrar') },
  ]

  useEffect(() => {
    let cancelled = false
    void resultadoDeIpc(() => bridge?.get(), translate('config.fechar.erroLer')).then((result) => {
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
    const result = await resultadoDeIpc(() => bridge?.set(value), t('config.fechar.erroSalvar'))
    // Falhou: a escolha mostrada continua a que está valendo de verdade.
    if (!result.ok) return setMessage(result.message)
    setConfig({ behavior: value, supported: result.value.supported === true })
  }

  return (
    <div>
      <SettingsHeader icon={DoorOpen} title={t('config.fechar.titulo')}>
        {!config
          ? t('config.lendoCarregando')
          : config.supported
            ? t('config.fechar.comBandeja')
            : t('config.fechar.semBandeja')}
      </SettingsHeader>
      {config?.supported && (
        <div className="mt-3">
          <FelixoSelect value={config.behavior} options={opcoes} onChange={(value) => void change(value)} aria-label={t('config.fechar.titulo')} />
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
  const { t } = useI18n()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [changed, setChanged] = useState(false)
  const [message, setMessage] = useState('')
  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.onboarding

  useEffect(() => {
    let cancelled = false
    void resultadoDeIpc(() => bridge?.getAutoOpen?.(), translate('config.tutorial.erroLer')).then((result) => {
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
    const result = await resultadoDeIpc(() => bridge?.setAutoOpen?.(next), t('config.tutorial.erroSalvar'))
    if (!result.ok) return setMessage(result.message)
    setEnabled(next)
    setChanged(true)
  }

  return (
    <div>
      <SettingsHeader
        icon={BookOpen}
        title={t('config.tutorial.titulo')}
        action={enabled !== null && <FelixoToggle checked={enabled} onChange={(next) => void change(next)} label={t('config.tutorial.titulo')} />}
      >
        {t('config.tutorial.ajuda')}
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
  const { t } = useI18n()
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
        title={t('config.tutoriais.redefinir')}
        action={
          !confirming && (
            <button ref={triggerRef} type="button" className={BUTTON_CLASS} onClick={() => setConfirming(true)}>
              {t('config.tutoriais.redefinir')}
            </button>
          )
        }
      >
        {t('config.tutoriais.ajuda')}
      </SettingsHeader>
      <ExitPresence>
        {confirming && (
          <div role="group" aria-labelledby={questionId} className="felixo-settings-notice felixo-anim-settings-in mt-3 flex flex-wrap items-center justify-between gap-2">
            <p id={questionId}>{t('config.tutoriais.pergunta')}</p>
            <div className="flex gap-2">
              <button type="button" autoFocus className={BUTTON_CLASS} onClick={cancel}>
                {t('config.cancelar')}
              </button>
              <button type="button" className={`${BUTTON_CLASS} felixo-settings-btn-primary`} onClick={confirm}>
                {t('config.tutoriais.confirmar')}
              </button>
            </div>
          </div>
        )}
      </ExitPresence>
    </div>
  )
}

function formatCheckedAt(iso: string | undefined): string {
  const date = iso ? new Date(iso) : null
  if (!date || Number.isNaN(date.getTime())) return translate('config.atualizacoes.nunca')
  return date.toLocaleString(getLocale(), { dateStyle: 'short', timeStyle: 'short' })
}

/** Atualizações: versão instalada, última verificação, "Verificar agora" e, com download manual, "Baixar agora". */
export function UpdatesField() {
  const { t } = useI18n()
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
        title={t('config.atualizacoes.titulo')}
        action={
          <button type="button" className={BUTTON_CLASS} disabled={!canCheck} onClick={check}>
            <RefreshCw size={13} aria-hidden="true" className={state === 'checking' ? 'animate-spin' : undefined} />
            {t('config.atualizacoes.verificar')}
          </button>
        }
      >
        {status && (
          <p role="status">
            {state === 'disabled' ? t('config.atualizacoes.soInstalado') : status.message}
          </p>
        )}
      </SettingsHeader>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="felixo-settings-item">
          <dt className="text-zinc-500">{t('config.atualizacoes.versao')}</dt>
          <dd className="mt-0.5 font-medium text-zinc-200">{version ?? t('config.atualizacoes.indisponivel')}</dd>
        </div>
        <div className="felixo-settings-item">
          <dt className="text-zinc-500">{t('config.atualizacoes.ultima')}</dt>
          <dd className="mt-0.5 font-medium text-zinc-200">{formatCheckedAt(status?.lastCheckedAt)}</dd>
        </div>
      </dl>
      {canDownload && (
        <button type="button" className={`${BUTTON_CLASS} felixo-settings-btn-primary mt-3`} onClick={() => void download()}>
          <Download size={13} aria-hidden="true" />
          {t('config.atualizacoes.baixar')}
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

/** Na primeira abertura de uma versão nova: retomar e continuar os agentes sozinho (padrão) ou perguntar antes. */
export function ContinueAfterUpdateField() {
  const { t } = useI18n()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [message, setMessage] = useState('')
  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.agentsAfterUpdate

  useEffect(() => {
    let cancelled = false
    void resultadoDeIpc(() => bridge?.get(), translate('config.atualizacoes.continuarErroLer')).then((result) => {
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
    const result = await resultadoDeIpc(() => bridge?.set(next), t('config.atualizacoes.continuarErroSalvar'))
    if (!result.ok) return setMessage(result.message)
    setEnabled(next)
  }

  return (
    <div>
      <SettingsHeader
        icon={RotateCcw}
        title={t('config.atualizacoes.continuar')}
        action={<FelixoToggle checked={enabled !== false} disabled={enabled === null} onChange={(next) => void change(next)} label={t('config.atualizacoes.continuar')} />}
      >
        {t('config.atualizacoes.continuarAjuda')}
      </SettingsHeader>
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
  const { t } = useI18n()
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
        title={t('config.atualizacoes.automatico')}
        action={<FelixoToggle checked={enabled} disabled={!bridge || !status} onChange={(next) => void change(next)} label={t('config.atualizacoes.automatico')} />}
      >
        {t('config.atualizacoes.automaticoAjuda')}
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
  const { t } = useI18n()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [message, setMessage] = useState('')
  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.cliSetup

  useEffect(() => {
    let cancelled = false
    void resultadoDeIpc(() => bridge?.getAutoInstall?.(), translate('config.clis.erroLer')).then((result) => {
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
    const result = await resultadoDeIpc(() => bridge?.setAutoInstall?.(next), t('config.clis.erroSalvar'))
    if (!result.ok) return setMessage(result.message)
    setEnabled(next)
  }

  return (
    <div>
      <SettingsHeader
        icon={SquareTerminal}
        title={t('config.clis.titulo')}
        action={enabled !== null && <FelixoToggle checked={enabled} onChange={(next) => void change(next)} label={t('config.clis.titulo')} />}
      >
        {t('config.clis.ajuda')}
      </SettingsHeader>
      {enabled === false && (
        <p role="status" data-tone="warn" className={ERROR_CLASS}>
          {t('config.clis.desligado')}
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
      <TopicSection id="atualizacoes-continuar-agentes">
        <ContinueAfterUpdateField />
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

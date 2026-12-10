import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { resultadoDeIpc } from '../../../shared/ipc/ipc-result'
import { CircleAlert, Palette, RotateCcw, Save, Settings } from 'lucide-react'
import { CanvasPanel } from './CanvasPanel'
import { useReducedMotionPreference } from '../../../shared/accessibility/reduced-motion-preference'
import {
  DEFAULT_FILE_LINK_PROMPT,
  DEFAULT_FILE_BOOTSTRAP_PROMPT,
  resolvePromptToSave,
} from '../../services/file-link-prompt'
import {
  buildDefaultQualityStandardPrompt,
  isCustomizedQualityStandardPrompt,
  qualityStandardSourceFrom,
  type QualityStandardSource,
} from '../../services/quality-standard-prompt'
import { subscribeSystemDesignConfig } from '../../../shared/system-design/system-design-events'
import { LanguageField } from '../../../i18n/LanguageField'
import { AutoStartSection } from '../../../shared/autostart/AutoStartSection'
import { GraphicsRecoverySection } from '../../../shared/graphics/GraphicsRecoverySection'
import { PerformanceModeSection } from '../../../shared/performance/PerformanceModeSection'
import { DictationSettingsSection } from './DictationSettingsSection'
import { QuickQuestionSettingsSection } from './QuickQuestionSettingsSection'
import { AgentsFullAccessSection } from './AgentsFullAccessSection'
import { ClaudeTerminalScrollSection } from './ClaudeTerminalScrollSection'
import { ClaudeConfigDefaultsSection } from './ClaudeConfigDefaultsSection'
import { WebviewSitePermissionsSection } from './WebviewSitePermissionsSection'
import { McpServersSection } from './McpServersSection'
import { McpCatalogSection } from './McpCatalogSection'
import { GithubSessionsSection } from './GithubSessionsSection'
import { SystemDesignSettingsSection } from '../../../shared/system-design/SystemDesignSettingsSection'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import { useAppTheme } from '../../../shared/theme/theme-context'
import type { AppTheme } from '../../../shared/theme/theme-storage'
import { THEME_OPTIONS } from '../../../shared/theme/theme-options'

type SettingsPanelProps = {
  onClose: () => void
  /** Pastas dos terminais do canvas: a seção do System Design mostra os guias de cada projeto. */
  projectDirectories?: readonly string[]
  /** Lets the canvas pick up the new shared-scratchpad prompt without a reload. */
  onPromptSaved?: (prompt: string) => void
  /** Lets the canvas pick up the new bootstrap prompt without a reload. */
  onBootstrapSaved?: (prompt: string) => void
  /** Lets the canvas pick up the quality-standard text/toggle without a reload. */
  onQualityStandardSaved?: (value: { prompt: string; enabled: boolean; workflowEnabled?: boolean }) => void
  /** Widens the toolbar column; the panel slides over to clear it. */
  toolsMenuOpen?: boolean
}

/**
 * Canvas settings — the editable instructions injected when a file block links
 * to a terminal: the normal shared-scratchpad prompt, and the bootstrap prompt
 * used when a repo terminal links an empty .md (the agent then diagnoses the
 * repo into the scratchpad). Both support {{path}} and {{agent}}.
 */
export function SettingsPanel({
  onClose,
  projectDirectories,
  onPromptSaved,
  onBootstrapSaved,
  onQualityStandardSaved,
  toolsMenuOpen,
}: SettingsPanelProps) {
  const prefersReducedMotion = useReducedMotionPreference()

  return (
    <CanvasPanel
      title="Configurações"
      panelId="settings"
      icon={<Settings size={15} />}
      onClose={onClose}
      toolsMenuOpen={toolsMenuOpen}
    >
      {prefersReducedMotion && <ReducedMotionNotice />}

      <ThemeField />

      <div className="my-3 border-t border-white/10" />

      <LanguageField />

      <div className="my-3 border-t border-white/10" />

      <PerformanceModeSection />

      <div className="my-3 border-t border-white/10" />

      <GraphicsRecoverySection />

      <div className="my-3 border-t border-white/10" />

      <AutoStartSection />

      <div className="my-3 border-t border-white/10" />

      <DictationSettingsSection />

      <div className="my-3 border-t border-white/10" />

      <QuickQuestionSettingsSection />

      <div className="my-3 border-t border-white/10" />

      <AgentsFullAccessSection />
      <ClaudeTerminalScrollSection />
      <ClaudeConfigDefaultsSection />

      <div className="my-3 border-t border-white/10" />

      <WebviewSitePermissionsSection />

      <div className="my-3 border-t border-white/10" />

      <McpCatalogSection />
      <McpServersSection />

      <div className="my-3 border-t border-white/10" />

      <GithubSessionsSection />

      <div className="my-3 border-t border-white/10" />

      {/* Sincroniza os guias do Felixo System Design — antes só existia dentro
          das configurações do chat. */}
      <SystemDesignSettingsSection projectDirectories={projectDirectories} />

      <div className="my-3 border-t border-white/10" />

      <QualityStandardField onSaved={onQualityStandardSaved} />

      <WorkflowField onSaved={onQualityStandardSaved} />

      <div className="my-3 border-t border-white/10" />

      <PromptField
        label="Instrução ao ligar arquivo a um terminal"
        help={
          <>
            Enviada ao conectar um bloco de arquivo (com conteúdo) a um terminal.
          </>
        }
        defaultValue={DEFAULT_FILE_LINK_PROMPT}
        load={() => window.felixo?.canvas?.getFileLinkPrompt()}
        persist={(value) => window.felixo?.canvas?.setFileLinkPrompt(value)}
        onSaved={onPromptSaved}
      />

      <div className="my-3 border-t border-white/10" />

      <PromptField
        label="Instrução de bootstrap (repo + arquivo vazio)"
        help={
          <>
            Exceção: quando o terminal está em um projeto e o .md está vazio, o
            agente analisa o repositório e escreve um diagnóstico (problemas,
            incompleto, auxiliares, melhorias) no scratchpad.
          </>
        }
        defaultValue={DEFAULT_FILE_BOOTSTRAP_PROMPT}
        load={() => window.felixo?.canvas?.getFileBootstrapPrompt?.()}
        persist={(value) => window.felixo?.canvas?.setFileBootstrapPrompt?.(value)}
        onSaved={onBootstrapSaved}
      />
    </CanvasPanel>
  )
}

/**
 * Escolha do tema. Estava só na tela de chat, então quem trabalha no canvas
 * não tinha como sair do escuro nem ligar o alto contraste.
 */
function ThemeField() {
  const { theme, setTheme } = useAppTheme()

  return (
    <div className="block text-xs text-zinc-400">
      <span className="mb-1 flex items-center gap-1.5 text-zinc-300">
        <Palette size={13} aria-hidden="true" />
        Tema
      </span>
      <FelixoSelect
        value={theme}
        options={THEME_OPTIONS}
        onChange={(value) => setTheme(value as AppTheme)}
        aria-label="Tema"
      />
    </div>
  )
}

function ReducedMotionNotice() {
  return (
    <div
      role="status"
      className="mb-3 rounded-sm border border-white/10 bg-[color-mix(in_srgb,var(--f-core-white)_8%,transparent)] p-2.5 text-xs leading-relaxed text-(--f-core-white)/90"
    >
      <div className="flex gap-2">
        <CircleAlert className="mt-0.5 shrink-0 text-(--f-core-white-soft)" size={15} />
        <div>
          <p className="font-medium text-(--f-core-white)">As animações estão desligadas pelo sistema.</p>
          <p className="mt-1 text-(--f-core-white)/75">
            Isso não é um defeito: o Felixo respeita a preferência de movimento
            reduzido do seu sistema.
          </p>
          <p className="mt-1 text-(--f-core-white)/75">
            No Windows, ajuste em Configurações → Acessibilidade → Efeitos visuais
            → Efeitos de animação.
          </p>
        </div>
      </div>
    </div>
  )
}

/**
 * O "salvo!" que pisca por 1.5s depois de um save — usado por `PromptField` e
 * `QualityStandardField`. Guarda o timer numa ref e limpa no unmount: sem
 * isso, salvar e fechar o painel (ou remover o bloco) antes do timer disparar
 * chamava `setState` num componente já desmontado.
 */
function useSavedFlash(durationMs = 1500) {
  const [saved, setSaved] = useState(false)
  const timeoutRef = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current)
    },
    [],
  )

  const flash = useCallback(() => {
    if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current)
    setSaved(true)
    timeoutRef.current = window.setTimeout(() => {
      timeoutRef.current = null
      setSaved(false)
    }, durationMs)
  }, [durationMs])

  return [saved, flash] as const
}

type PromptFieldProps = {
  label: string
  help: ReactNode
  defaultValue: string
  load: () => Promise<{ ok: boolean; prompt?: string | null }> | undefined
  persist: (value: string | null) => Promise<unknown> | undefined
  onSaved?: (value: string) => void
}

function PromptField({
  label,
  help,
  defaultValue,
  load,
  persist,
  onSaved,
}: PromptFieldProps) {
  const [value, setValue] = useState(defaultValue)
  const [saved, flashSaved] = useSavedFlash()
  // O { ok } do IPC decide o "Salvo": falha do settings do SQLite deixa a instrução antiga valendo, e a tela diz isso.
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void load()?.then((result) => {
      if (
        !cancelled &&
        result?.ok &&
        typeof result.prompt === 'string' &&
        result.prompt.trim()
      ) {
        setValue(result.prompt)
      }
    })
    return () => {
      cancelled = true
    }
    // load/persist are stable inline closures over the bridge; intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // `next` existe para o botão "Padrão" gravar o padrão sem esperar o setState.
  const save = async (next = value) => {
    const resolved = resolvePromptToSave(next, defaultValue)
    if (!resolved.ok) {
      setSaveError(resolved.message)
      return
    }
    // `null` = sem personalização: a instrução acompanha o padrão de cada versão.
    const result = await resultadoDeIpc(() => persist(resolved.stored), 'Não foi possível salvar. A instrução anterior continua valendo.')
    if (!result.ok) {
      setSaveError(result.message)
      return
    }
    setSaveError(null)
    onSaved?.(resolved.effective)
    flashSaved()
  }

  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-zinc-400">{label}</label>
      <p className="mb-2 text-xs text-zinc-500">
        {help} Use <code className="text-zinc-300">{'{{path}}'}</code> e{' '}
        <code className="text-zinc-300">{'{{agent}}'}</code>.
      </p>
      <textarea
        value={value}
        onChange={(event) => setValue(event.target.value)}
        rows={10}
        className="mb-2 w-full resize-y rounded-sm bg-zinc-800/60 p-2 font-mono text-xs text-zinc-200 outline-hidden"
      />
      {saveError && (
        <p role="alert" className="mb-2 text-xs text-theme-error">
          {saveError}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void save()}
          className="felixo-btn flex flex-1 items-center justify-center gap-2 rounded-sm felixo-primary-action px-3 py-1.5 text-sm font-medium text-white hover:bg-white/16"
        >
          <Save size={14} />
          {saved ? 'Salvo' : 'Salvar'}
        </button>
        <button
          type="button"
          onClick={() => {
            setValue(defaultValue)
            void save(defaultValue)
          }}
          className="felixo-btn flex items-center justify-center gap-2 rounded-sm bg-zinc-700 px-3 py-1.5 text-sm text-zinc-100 hover:bg-zinc-600"
          title="Restaurar o texto padrão e voltar a seguir o padrão do app"
        >
          <RotateCcw size={14} />
          Padrão
        </button>
      </div>
    </div>
  )
}

/** Liga e desliga o Workflow no contexto inicial. Grava ao alternar; nasce desligado. */
function WorkflowField({
  onSaved,
}: {
  onSaved?: (value: { prompt: string; enabled: boolean; workflowEnabled?: boolean }) => void
}) {
  const [enabled, setEnabled] = useState(false)

  useEffect(() => {
    let cancelled = false
    void window.felixo?.canvas?.getQualityStandard?.().then((quality) => {
      if (!cancelled && quality?.ok) setEnabled(quality.workflowEnabled === true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const toggle = async (next: boolean) => {
    setEnabled(next)
    await window.felixo?.canvas?.setQualityStandard?.({ workflowEnabled: next })
    const current = await window.felixo?.canvas?.getQualityStandard?.()
    if (current?.ok) {
      onSaved?.({
        prompt: current.prompt ?? '',
        enabled: current.enabled !== false,
        workflowEnabled: next,
      })
    }
  }

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3 text-xs font-medium text-zinc-400">
        Incluir o Workflow no contexto inicial
        <FelixoToggle
          checked={enabled}
          onChange={(next) => void toggle(next)}
          label="Incluir o Workflow no contexto inicial"
        />
      </div>
      <p className="text-xs text-zinc-500">
        Entrega aos agentes novos, como arquivo de leitura, o contrato de execução de onze etapas
        (WORKFLOW 3.0). Fica desligado até você ligar; só vale para o contexto inicial do padrão de
        qualidade, quando ele está ligado.
      </p>
    </div>
  )
}

function QualityStandardField({
  onSaved,
}: {
  onSaved?: (value: { prompt: string; enabled: boolean }) => void
}) {
  // `customText === null` significa "sem personalização": o texto mostrado é o
  // padrão da fonte de System Design que vale agora, e o que se grava é vazio.
  // Antes o painel gravava o padrão intocado como se fosse texto da pessoa, e
  // ele ficava congelado com a fonte do dia em que foi salvo.
  const [customText, setCustomText] = useState<string | null>(null)
  const [source, setSource] = useState<QualityStandardSource | null>(null)
  const [enabled, setEnabled] = useState(true)
  const [saved, flashSaved] = useSavedFlash()
  // O { ok } do IPC decide o "Salvo": falha do settings do SQLite deixa a instrução antiga valendo, e a tela diz isso.
  const [saveError, setSaveError] = useState<string | null>(null)
  const defaultPrompt = buildDefaultQualityStandardPrompt(source)
  const prompt = customText ?? defaultPrompt

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      window.felixo?.canvas?.getQualityStandard?.(),
      window.felixo?.systemDesign?.getConfig?.(),
    ]).then(([quality, systemDesign]) => {
      if (cancelled) return
      const currentSource = systemDesign?.ok
        ? qualityStandardSourceFrom(systemDesign.config)
        : null
      setSource(currentSource)
      if (quality?.ok) {
        setCustomText(
          isCustomizedQualityStandardPrompt(quality.prompt, currentSource)
            ? (quality.prompt as string)
            : null,
        )
        setEnabled(quality.enabled !== false)
      }
    })
    const unsubscribe = subscribeSystemDesignConfig((config) => {
      setSource(qualityStandardSourceFrom(config))
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  const save = async () => {
    const toStore = customText ?? ''
    const result = await resultadoDeIpc(
      () => window.felixo?.canvas?.setQualityStandard?.({ prompt: toStore, enabled }),
      'Não foi possível salvar. O padrão anterior continua valendo.',
    )
    if (!result.ok) {
      setSaveError(result.message)
      return
    }
    setSaveError(null)
    onSaved?.({ prompt: toStore, enabled })
    flashSaved()
  }

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3 text-xs font-medium text-zinc-400">
        Sempre lembrar o agente do padrão de qualidade
        <FelixoToggle
          checked={enabled}
          onChange={setEnabled}
          label="Sempre lembrar o agente do padrão de qualidade"
        />
      </div>
      <p className="mb-2 text-xs text-zinc-500">
        Enviada ao abrir um terminal com um agente (Claude/Gemini/Codex),
        independente do prompt. Não é enviada para um shell puro.
      </p>
      <textarea
        value={prompt}
        onChange={(event) =>
          setCustomText(
            event.target.value.trim() === defaultPrompt.trim() ? null : event.target.value,
          )
        }
        rows={6}
        disabled={!enabled}
        className="mb-2 w-full resize-y rounded-sm bg-zinc-800/60 p-2 font-mono text-xs text-zinc-200 outline-hidden disabled:opacity-50"
      />
      {saveError && (
        <p role="alert" className="mb-2 text-xs text-theme-error">
          {saveError}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void save()}
          className="felixo-btn flex flex-1 items-center justify-center gap-2 rounded-sm felixo-primary-action px-3 py-1.5 text-sm font-medium text-white hover:bg-white/16"
        >
          <Save size={14} />
          {saved ? 'Salvo' : 'Salvar'}
        </button>
        <button
          type="button"
          onClick={() => setCustomText(null)}
          className="felixo-btn flex items-center justify-center gap-2 rounded-sm bg-zinc-700 px-3 py-1.5 text-sm text-zinc-100 hover:bg-zinc-600"
          title="Restaurar o texto padrão"
        >
          <RotateCcw size={14} />
          Padrão
        </button>
      </div>
    </div>
  )
}

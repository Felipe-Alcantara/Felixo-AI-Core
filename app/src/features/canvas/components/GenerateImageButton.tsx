// "Gerar imagem", na seção Criar da sidebar: a pessoa descreve a imagem, escolhe
// um modelo do catálogo público de imagem do OpenRouter e o Openia gera. Este
// componente só dispara o pedido e mostra o estado — a imagem entra no canvas
// sozinha pelo evento `canvas:image-generated`, que o CanvasView já escuta.
import { useI18n } from '../../i18n/useI18n'
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown, CircleAlert, LoaderCircle, RotateCw, WandSparkles } from 'lucide-react'
import { FelixoSelect, type FelixoSelectOption } from '../../shared/components/FelixoSelect'
import { useOpeniaImageGeneration } from '../hooks/useOpeniaImageGeneration'
import { restoreFocusIfLost } from '../services/restore-focus'
import { IMAGE_PROMPT_MAX_CHARS, describeImagePricing, type ImageGenerationState } from '../services/openia-image-store'
import {
  OPENIA_UPDATE_MESSAGES,
  needsOpeniaUpdate,
  updateOpenia,
  type OpeniaUpdateState,
} from '../services/openia-update'

import type { AnchorId } from '../../onboarding/onboarding-catalog'
import { ExitPresence } from '../../shared/components/ExitPresence'

type Props = {
  /** Mesma forma dos outros botões da sidebar (vem do CanvasToolbar). */
  triggerClassName: string
  /** Âncora do tutorial do canvas, aplicada ao gatilho. */
  tourAnchor?: AnchorId
}

type FieldError = { field: 'prompt' | 'model' | 'generation'; message: string }

const ERROR_TEXT = 'text-xs leading-snug text-theme-error'

/**
 * Popover no padrão de "Página Web" (Esc e clique fora fecham e devolvem o foco
 * ao gatilho). Fechar não interrompe a geração: o gatilho continua mostrando
 * "Gerando imagem…" e, se a geração falhar com o popover fechado, um alerta no
 * ícone avisa que há um motivo para ler.
 */
export function GenerateImageButton({ triggerClassName, tourAnchor }: Props) {
  const { t } = useI18n()
  const image = useOpeniaImageGeneration()
  const { acknowledge, loadModels, loadPricing } = image
  const [open, setOpen] = useState(false)
  const [fieldError, setFieldError] = useState<FieldError | null>(null)
  // Confirmação do custo: aparece no lugar de Gerar/Cancelar até a pessoa decidir.
  const [confirmingCost, setConfirmingCost] = useState(false)
  const [rememberCost, setRememberCost] = useState(false)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const [openiaUpdate, setOpeniaUpdate] = useState<OpeniaUpdateState>({ status: 'idle' })
  const popoverId = useId()
  const promptId = `${popoverId}-prompt`
  const modelId = `${popoverId}-model`
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const promptRef = useRef<HTMLTextAreaElement>(null)

  const generation = image.generation
  const pending = generation.status === 'pending'
  const failed = generation.status === 'error'

  const reset = useCallback(() => {
    setOpen(false)
    setFieldError(null)
    setConfirmingCost(false)
    // Quem fechou já viu o desfecho; um pedido em andamento continua.
    acknowledge()
  }, [acknowledge])

  const close = useCallback(() => {
    reset()
    window.requestAnimationFrame(() => triggerRef.current?.focus())
  }, [reset])

  // Clique fora: o foco só volta ao botão se se perdeu (ver restoreFocusIfLost).
  const closeOutside = useCallback(() => {
    reset()
    restoreFocusIfLost(triggerRef)
  }, [reset])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      // `defaultPrevented`: o Esc que fechou a lista de modelos não fecha o popover junto.
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        !event.target ||
        !containerRef.current?.contains(event.target as Node)
      ) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    const onOutsideClick = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) closeOutside()
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onOutsideClick)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onOutsideClick)
    }
  }, [open, close, closeOutside])

  const toggle = () => {
    if (open) {
      close()
      return
    }
    setOpen(true)
    // O catálogo é uma consulta de rede: só quando a pessoa abre, e uma vez só (o serviço guarda 10 min).
    void loadModels()
    // O preço que falhou antes é consultado de novo; o que já veio fica.
    void loadPricing()
  }

  const submit = (confirmation?: { confirmed: true; remember: boolean }) => {
    const outcome = image.generate(confirmation)
    setConfirmingCost(false)
    if (outcome.ok) {
      setFieldError(null)
      setOpeniaUpdate({ status: 'idle' })
      return
    }
    if (outcome.field === 'cost') {
      setFieldError(null)
      setRememberCost(false)
      setConfirmingCost(true)
      window.requestAnimationFrame(() => confirmRef.current?.focus())
      return
    }
    setFieldError({ field: outcome.field, message: outcome.message })
    window.requestAnimationFrame(() => {
      if (outcome.field === 'prompt') promptRef.current?.focus()
      else if (outcome.field === 'model') document.getElementById(modelId)?.focus()
    })
  }

  const onPromptKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter quebra linha (descrições longas são comuns); Ctrl/Cmd+Enter gera.
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !pending && !confirmingCost) {
      event.preventDefault()
      submit()
    }
  }

  const models = image.models
  const modelOptions: FelixoSelectOption[] =
    models.status === 'ready'
      ? models.models.map((model) => ({
          value: model.id,
          label: model.name,
          meta: model.vendor,
          searchText: `${model.name} ${model.id} ${model.vendor}`,
        }))
      : []
  const modelPlaceholder =
    models.status === 'error'
      ? t('blocos.imagem.catalogoIndisponivel')
      : models.status === 'ready' && modelOptions.length === 0
        ? t('blocos.imagem.semModelo')
        : t('blocos.imagem.escolhaModelo')

  const promptError = fieldError?.field === 'prompt' ? fieldError : null
  const modelError = fieldError?.field === 'model' ? fieldError : null
  const generationError = fieldError?.field === 'generation' ? fieldError : null

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        className={`${triggerClassName} w-full`}
        data-felixo-tour-anchor={tourAnchor}
        title={
          failed && !open
            ? t('blocos.imagem.falhouDica')
            : t('blocos.imagem.gerarDica')
        }
        aria-expanded={open}
        aria-controls={popoverId}
        aria-description={failed && !open ? t('blocos.imagem.falhouDescricao') : undefined}
      >
        {pending ? (
          <LoaderCircle size={16} className="motion-safe:animate-spin" aria-hidden="true" />
        ) : failed && !open ? (
          <CircleAlert size={16} className="text-theme-error" aria-hidden="true" />
        ) : (
          <WandSparkles size={16} aria-hidden="true" />
        )}
        {pending ? t('blocos.imagem.gerando') : t('blocos.imagem.gerar')}
        <ChevronDown
          size={14}
          className={`ml-auto transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      <ExitPresence>
        {open && (
          <div
            id={popoverId}
            role="group"
            aria-label={t('blocos.imagem.gerarOpenia')}
            className="felixo-anim-sequential-panel felixo-sidebar-inline-panel mt-2 w-full rounded-lg bg-zinc-800 p-2 shadow-xl ring-1 ring-white/10"
          >
            <label htmlFor={promptId} className="felixo-field-label">
              {t('blocos.imagem.descricao')}
            </label>
            <textarea
              ref={promptRef}
              id={promptId}
              autoFocus
              rows={4}
              value={image.prompt}
              maxLength={IMAGE_PROMPT_MAX_CHARS}
              onChange={(event) => {
                image.setPrompt(event.target.value)
                if (promptError) setFieldError(null)
              }}
              onKeyDown={onPromptKeyDown}
              placeholder={t('blocos.imagem.exemplo')}
              aria-invalid={promptError ? true : undefined}
              aria-describedby={`${promptId}-hint${promptError ? ` ${promptId}-error` : ''}`}
              className="felixo-field w-full resize-y px-2 py-1.5 text-sm outline-hidden"
            />
            <div
              id={`${promptId}-hint`}
              className="mb-2 mt-0.5 flex items-center justify-between gap-2 text-[11px] text-zinc-500"
            >
              <span>{t('blocos.imagem.atalho')}</span>
              <span>
                {image.prompt.length}/{IMAGE_PROMPT_MAX_CHARS}
              </span>
            </div>
            {promptError && (
              <p id={`${promptId}-error`} role="alert" className={`-mt-1 mb-2 ${ERROR_TEXT}`}>
                {promptError.message}
              </p>
            )}

            <label htmlFor={modelId} className="felixo-field-label">
              {t('blocos.imagem.modelo')}
            </label>
            <FelixoSelect
              id={modelId}
              value={image.model}
              onChange={(value) => {
                image.setModel(value)
                if (modelError) setFieldError(null)
              }}
              options={modelOptions}
              placeholder={modelPlaceholder}
              loading={models.status === 'loading'}
              disabled={modelOptions.length === 0}
              invalid={Boolean(modelError)}
              searchable={modelOptions.length > 8}
              searchPlaceholder={t('blocos.imagem.buscarModelo')}
              menuLabel={t('blocos.imagem.modelos')}
              aria-label={t('blocos.imagem.modelo')}
              className="mb-2"
            />
            {modelError && (
              <p role="alert" className={`-mt-1 mb-2 ${ERROR_TEXT}`}>
                {modelError.message}
              </p>
            )}
            {models.status === 'error' && (
              <div className="mb-2 flex items-start gap-2" role="alert">
                <p className={`min-w-0 flex-1 ${ERROR_TEXT}`}>{models.message}</p>
                <button
                  type="button"
                  onClick={() => void loadModels({ force: true })}
                  className="felixo-btn-icon inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-[11px] text-zinc-300 hover:bg-white/5 hover:text-zinc-100"
                  title={t('blocos.imagem.recarregarCatalogo')}
                >
                  <RotateCw size={11} aria-hidden="true" />
                  {t('blocos.tentarDeNovo')}
                </button>
              </div>
            )}

            {/* Na confirmação o preço já está no quadro dela; aqui sairia repetido. */}
            <p
              className="mb-2 text-[11px] leading-relaxed text-zinc-500"
              data-image-pricing={image.pricing.status}
              hidden={confirmingCost}
            >
              {describeImagePricing(image.pricing)} {t('blocos.imagem.cobrado')}
              {image.costRemembered && (
                <>
                  {' '}{t('blocos.imagem.semConfirmacao')}{' '}
                  <button
                    type="button"
                    onClick={image.forgetCostChoice}
                    className="underline decoration-dotted underline-offset-2 hover:text-zinc-300"
                  >
                    {t('blocos.imagem.voltarPerguntar')}
                  </button>
                </>
              )}
            </p>

            <GenerationStatus generation={generation} extraError={generationError?.message} />
            {(needsOpeniaUpdate(generation) || openiaUpdate.status !== 'idle') && (
              <OpeniaUpdateAction
                state={openiaUpdate}
                onChange={setOpeniaUpdate}
                // Atualizado, o erro de "Openia antigo" já não vale: fica só o aviso de pronto.
                onUpdated={acknowledge}
              />
            )}

            {/*
              Dois botões fixos, e não um que troca de papel: com um só, o segundo
              clique de um duplo clique em "Gerar" cancelava o pedido, e um clique
              em "Cancelar" que chegasse junto com o fim da geração disparava outra
              (paga). Cada um fica sempre no mesmo lugar e, quando não vale,
              `aria-disabled` (não `disabled`): o foco não cai para o `<body>` no
              meio da geração, e o Esc continua fechando o popover.
            */}
            {/*
              A confirmação toma o lugar dos botões, com o texto do preço em cima:
              o segundo clique de um duplo clique em "Gerar" cai no texto, não em
              "Confirmar e gerar".
            */}
            {confirmingCost ? (
              <div
                role="group"
                aria-label={t('blocos.imagem.confirmarCusto')}
                className="rounded-md bg-black/20 p-2 ring-1 ring-amber-300/30"
              >
                <p className="mb-1.5 text-xs leading-snug text-zinc-200">
                  {t('blocos.imagem.cobra')} {describeImagePricing(image.pricing)}
                </p>
                <label className="mb-2 flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <input
                    type="checkbox"
                    checked={rememberCost}
                    onChange={(event) => setRememberCost(event.target.checked)}
                  />
                  {t('blocos.imagem.naoPerguntar')}
                </label>
                <div className="flex gap-1.5">
                  <button
                    ref={confirmRef}
                    type="button"
                    onClick={() => submit({ confirmed: true, remember: rememberCost })}
                    className="felixo-btn felixo-primary-action flex-1 px-3 py-1.5 text-sm"
                  >
                    {t('blocos.imagem.confirmarGerar')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingCost(false)}
                    className="felixo-btn rounded-sm px-3 py-1.5 text-sm text-(--f-core-white-soft) ring-1 ring-white/15 hover:bg-white/6"
                  >
                    {t('blocos.voltar')}
                  </button>
                </div>
              </div>
            ) : (
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={pending ? undefined : () => submit()}
                aria-disabled={pending || undefined}
                className="felixo-btn felixo-primary-action flex-1 px-3 py-1.5 text-sm aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
              >
                {t('blocos.imagem.gerarCurto')}
              </button>
              <button
                type="button"
                onClick={pending && !generation.cancelling ? () => void image.cancel() : undefined}
                aria-disabled={!pending || generation.cancelling || undefined}
                title={pending ? t('blocos.imagem.interromper') : t('blocos.imagem.nada')}
                className="felixo-btn rounded-sm px-3 py-1.5 text-sm text-(--f-core-white-soft) ring-1 ring-white/15 hover:bg-white/6 aria-disabled:cursor-not-allowed aria-disabled:opacity-40 aria-disabled:hover:bg-transparent"
              >
                {pending && generation.cancelling ? t('blocos.cancelando') : t('blocos.cancelar')}
              </button>
            </div>
            )}
          </div>
        )}
      </ExitPresence>
    </div>
  )
}

/**
 * Oferta de atualizar o Openia quando a geração falhou por ele ser antigo: dois
 * cliques (o segundo confirma, porque a instalação executa código vindo do
 * GitHub do Openia), sem diálogo do sistema, que travaria a janela.
 */
function OpeniaUpdateAction({
  state,
  onChange,
  onUpdated,
}: {
  state: OpeniaUpdateState
  onChange: (next: OpeniaUpdateState) => void
  onUpdated: () => void
}) {
  const { t } = useI18n()
  const run = async () => {
    onChange({ status: 'running' })
    const next = await updateOpenia()
    if (next.status === 'done') onUpdated()
    onChange(next)
  }
  switch (state.status) {
    case 'running':
      return (
        <p role="status" className="mb-2 flex items-center gap-1.5 text-xs text-zinc-300">
          <LoaderCircle size={12} className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />
          {OPENIA_UPDATE_MESSAGES.running}
        </p>
      )
    case 'done':
      return (
        <p role="status" className="mb-2 text-xs text-zinc-300">
          {state.message}
        </p>
      )
    case 'confirming':
      return (
        <div className="mb-2">
          <p className="mb-1.5 text-[11px] leading-relaxed text-zinc-400">{OPENIA_UPDATE_MESSAGES.confirm}</p>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => void run()}
              className="felixo-btn rounded-sm px-2 py-1 text-xs text-zinc-100 ring-1 ring-white/15 hover:bg-white/6"
            >
              {t('blocos.imagem.confirmarAtualizacao')}
            </button>
            <button
              type="button"
              onClick={() => onChange({ status: 'idle' })}
              className="felixo-btn rounded-sm px-2 py-1 text-xs text-zinc-400 hover:bg-white/6"
            >
              {t('blocos.agoraNao')}
            </button>
          </div>
        </div>
      )
    default:
      return (
        <div className="mb-2 flex items-start gap-2">
          <p className={`min-w-0 flex-1 text-[11px] leading-relaxed ${state.status === 'failed' ? 'text-theme-error' : 'text-zinc-400'}`} role={state.status === 'failed' ? 'alert' : undefined}>
            {state.status === 'failed' ? state.message : OPENIA_UPDATE_MESSAGES.offer}
          </p>
          <button
            type="button"
            onClick={() => onChange({ status: 'confirming' })}
            className="felixo-btn shrink-0 rounded-sm px-2 py-1 text-xs text-zinc-100 ring-1 ring-white/15 hover:bg-white/6"
          >
            {t('blocos.imagem.atualizarOpenia')}
          </button>
        </div>
      )
  }
}

/** Linha de estado do pedido: anunciada ao leitor de tela sem repetir o cronômetro a cada segundo. */
function GenerationStatus({
  generation,
  extraError,
}: {
  generation: ImageGenerationState
  extraError?: string
}) {
  const { t } = useI18n()
  if (extraError) {
    return (
      <p role="alert" className={`mb-2 ${ERROR_TEXT}`}>
        {extraError}
      </p>
    )
  }
  switch (generation.status) {
    case 'pending':
      return (
        <p role="status" className="mb-2 flex items-center gap-1.5 text-xs text-zinc-300">
          <LoaderCircle size={12} className="shrink-0 motion-safe:animate-spin" aria-hidden="true" />
          {generation.cancelling ? t('blocos.imagem.cancelandoGeracao') : t('blocos.imagem.gerando')}
          <ElapsedSeconds startedAt={generation.startedAt} />
        </p>
      )
    case 'success':
      return (
        <p role="status" className="mb-2 text-xs text-zinc-300">
          {generation.count > 1
            ? t('blocos.imagem.adicionadas', { n: generation.count })
            : t('blocos.imagem.adicionada')}
        </p>
      )
    case 'cancelled':
      return (
        <p role="status" className="mb-2 text-xs text-zinc-400">
          {generation.message}
        </p>
      )
    case 'error':
      return (
        <p role="alert" className={`mb-2 ${ERROR_TEXT}`}>
          {generation.message}
        </p>
      )
    default:
      return null
  }
}

function secondsSince(startedAt: number) {
  return Math.max(0, Math.floor((Date.now() - startedAt) / 1000))
}

/** Tempo desde o início; fora da região viva, para o leitor de tela não ler cada segundo. */
function ElapsedSeconds({ startedAt }: { startedAt: number }) {
  const [elapsed, setElapsed] = useState(() => secondsSince(startedAt))
  useEffect(() => {
    const timer = window.setInterval(() => setElapsed(secondsSince(startedAt)), 1000)
    return () => window.clearInterval(timer)
  }, [startedAt])
  return (
    <span className="ml-auto tabular-nums text-zinc-500" aria-hidden="true">
      {elapsed} s
    </span>
  )
}

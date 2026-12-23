import { useMemo } from 'react'
import { BookOpen, ExternalLink, RefreshCw, RotateCcw, Trash2 } from 'lucide-react'

import { useI18n } from '../../i18n/useI18n'
import { GuideInputForm } from './GuideInputForm'
import { ProjectGuidesSection } from './ProjectGuidesSection'
import {
  describeGuideOrigin,
  describeGuideSource,
  describeGuideStatus,
  type SystemDesignStatusTone,
} from './system-design-presentation'
import {
  SYSTEM_DESIGN_SUGGESTIONS,
  isSuggestionInList,
  withSuggestion,
} from './system-design-suggestions'
import { SystemDesignDocumentIndex } from './SystemDesignDocumentIndex'
import { useSystemDesignSettings } from './useSystemDesignSettings'
import type { SystemDesignGuideInput } from './types'
import { FelixoToggle } from '../components/FelixoToggle'
import { SettingsHeader } from '../../settings/SettingsSection'

const TONE_CLASS: Record<SystemDesignStatusTone, string> = {
  ok: 'text-theme-success',
  warn: 'text-(--color-warning)',
  muted: 'text-zinc-400',
}

/**
 * Guias de boas práticas que os agentes seguem. A pessoa monta a própria
 * lista (dá para seguir dois padrões juntos); `projectDirectories` são as
 * pastas em uso (terminais do canvas, projetos ativos do chat), cada uma com
 * a camada de projeto dela.
 */
export function SystemDesignSettingsSection({ projectDirectories = [] }: { projectDirectories?: readonly string[] }) {
  const { t } = useI18n()
  const { state, sync, updateConfig, replaceGuides, resetCache, readDocument } = useSystemDesignSettings()
  const { config, documentsByGuide, loaded, syncing, error } = state
  const guides = config.guides
  const isCustom = config.sourceMode === 'custom'
  const currentInputs: SystemDesignGuideInput[] = guides
    .filter((guide) => guide.kind === 'git')
    .map((guide) => ({ repoUrl: guide.repoUrl, branch: guide.branch }))

  // Um leitor por guia, com identidade estável: a prévia aberta não é relida à toa.
  const guideKeys = guides.map((guide) => guide.key).join('\n')
  const readers = useMemo(
    () =>
      Object.fromEntries(
        guideKeys
          .split('\n')
          .filter(Boolean)
          .map((key) => [key, (documentPath: string) => readDocument(documentPath, key)]),
      ),
    [guideKeys, readDocument],
  )

  // Voltar ao padrão troca a lista; sem sincronizar em seguida, o padrão do
  // app poderia não ter índice ainda.
  const restoreDefaultSource = async () => {
    await updateConfig({ sourceMode: 'default' })
    await sync()
  }

  return (
    <section>
      <SettingsHeader icon={BookOpen} title="System Design" tag={t('guias.recomendado')}>
        {t('guias.ajuda')}
      </SettingsHeader>

      <div className="felixo-settings-item mt-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-zinc-100">{t('guias.entregar')}</p>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            {t('guias.entregar.ajuda')}
          </p>
        </div>
        <FelixoToggle
          disabled={!loaded}
          checked={config.enabled}
          onChange={(checked) => void updateConfig({ enabled: checked })}
          label={t('guias.entregar')}
        />
      </div>

      <h4 className="mt-4 text-xs font-semibold text-zinc-200">{t('guias.seus')}</h4>
      <ul className="mt-1 space-y-1.5" data-felixo-system-design-status>
        {guides.map((guide, index) => {
          const status = describeGuideStatus(guide)
          const documents = documentsByGuide[guide.key] ?? []
          return (
            <li key={guide.key} className="felixo-settings-item text-xs">
              <div className="flex items-center justify-between gap-2 text-zinc-300">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="min-w-0 truncate">{describeGuideSource(guide)}</span>
                  <span className="felixo-settings-pill">
                    {describeGuideOrigin(guide.origin)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  {guide.repoUrl ? (
                    <a
                      href={guide.repoUrl.replace(/\.git$/, '')}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md px-1 text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                      title={t('guias.abrirRepositorio')}
                    >
                      <ExternalLink size={11} aria-hidden="true" />
                    </a>
                  ) : null}
                  {isCustom ? (
                    <button
                      type="button"
                      onClick={() => void replaceGuides(currentInputs.filter((_, position) => position !== index))}
                      disabled={syncing}
                      aria-label={t('guias.tirarDaLista', { guia: guide.label })}
                      className="felixo-btn rounded-md p-0.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100 disabled:opacity-50"
                    >
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                  ) : null}
                </span>
              </div>
              <div className={`mt-0.5 font-medium ${TONE_CLASS[status.tone]}`}>{status.headline}</div>
              {status.detail ? <div className="text-zinc-400">{status.detail}</div> : null}
              {guide.lastError ? <div className="mt-0.5 text-theme-error">{guide.lastError}</div> : null}
              <div className="mt-0.5 text-zinc-500">{t('guias.indexados')} {documents.length}</div>
              {documents.length > 0 && readers[guide.key] ? (
                <SystemDesignDocumentIndex documents={documents} readDocument={readers[guide.key]} />
              ) : null}
            </li>
          )
        })}
      </ul>

      {/* Recolhido por decisão de produto: trocar a fonte é a exceção, o padrão do app é o caminho comum. */}
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-zinc-400 hover:text-zinc-200">{t('guias.outroRepositorio')}</summary>
        <p className="mt-1 text-zinc-500">
          {t('guias.outroRepositorio.ajuda')}
        </p>
        <GuideInputForm
          disabled={!loaded || syncing}
          submitLabel={t('guias.adicionar')}
          onSubmit={(guide) => replaceGuides([...currentInputs, guide])}
        />
      </details>

      <h4 className="mt-4 text-xs font-semibold text-zinc-200">{t('guias.sugestoes')}</h4>
      <p className="mt-0.5 text-xs text-zinc-500">
        {t('guias.sugestoes.ajuda')}
      </p>
      <ul className="mt-1 space-y-1.5" data-felixo-system-design-suggestions>
        {SYSTEM_DESIGN_SUGGESTIONS.map((suggestion) => {
          const added = isSuggestionInList(suggestion, currentInputs)
          return (
            <li key={suggestion.id} className="flex items-center felixo-settings-item justify-between gap-2 text-xs">
              <span className="min-w-0 truncate text-zinc-300">
                {suggestion.label} · {suggestion.area} · {suggestion.branch} @ {suggestion.reviewedCommit}
              </span>
              <button
                type="button"
                onClick={() => void replaceGuides(withSuggestion(currentInputs, suggestion))}
                disabled={added || syncing}
                className="felixo-btn felixo-settings-btn"
              >
                {added ? t('guias.adicionado') : t('guias.adicionarNome', { nome: suggestion.id === 'doktor' ? 'Doktor' : 'Felixo' })}
              </button>
            </li>
          )
        })}
      </ul>

      {error ? (
        <p data-tone="error" className="felixo-settings-notice mt-3">
          {error}
        </p>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void sync()}
          disabled={syncing}
          className="felixo-btn felixo-settings-btn"
        >
          <RefreshCw
            size={12}
            aria-hidden="true"
            className={syncing ? 'animate-spin' : undefined}
          />
          {syncing ? t('guias.sincronizando') : t('guias.sincronizar')}
        </button>
        <button
          type="button"
          onClick={() => void resetCache()}
          disabled={syncing}
          className="felixo-btn felixo-settings-btn felixo-settings-btn-quiet"
        >
          <Trash2 size={12} aria-hidden="true" />
          {t('guias.limparCache')}
        </button>
        {isCustom ? (
          <button
            type="button"
            onClick={() => void restoreDefaultSource()}
            disabled={syncing}
            className="felixo-btn felixo-settings-btn felixo-settings-btn-quiet"
            title={t('guias.voltarPadrao.ajuda')}
          >
            <RotateCcw size={12} aria-hidden="true" />
            {t('guias.voltarPadrao')}
          </button>
        ) : null}
      </div>

      <ProjectGuidesSection directories={projectDirectories} />
    </section>
  )
}

import { Cpu } from 'lucide-react'
import { useState } from 'react'
import { translate } from '../../i18n/i18n-store'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import { useI18n } from '../../i18n/useI18n'
import { FelixoSelect, type FelixoSelectOption } from '../components/FelixoSelect'
import { SettingsHeader } from '../../settings/SettingsSection'
import { GpuPreferenceField } from './GpuPreferenceField'
import { GraphicsRecommendationBanner } from './GraphicsRecommendationBanner'
import { RelaunchButton } from './RelaunchButton'
import { announceGraphicsConfigChanged, useGraphicsConfig } from './use-graphics-config'

type GraphicsMode = 'auto' | 'hardware' | 'software'

const MODE_LABELS: Record<GraphicsMode, MessageKey> = {
  auto: 'gpu.modo.auto',
  hardware: 'gpu.modo.hardware',
  software: 'gpu.modo.software',
}

function graphicsModeOptions(): FelixoSelectOption[] {
  return (Object.keys(MODE_LABELS) as GraphicsMode[]).map((value) => ({ value, label: modeLabel(value) }))
}

function modeLabel(mode: GraphicsMode): string {
  return translate(MODE_LABELS[mode])
}

function isGraphicsMode(value: string): value is GraphicsMode {
  return Object.keys(MODE_LABELS).includes(value)
}

/**
 * Renderização: modo gráfico e placa de vídeo no mesmo bloco. O seletor mostra o
 * modo SALVO (`persistedMode`) e grava ao mudar; o modo desta abertura (`mode`,
 * que pode vir de linha de comando ou variável de ambiente) aparece à parte
 * quando difere, com o "Reiniciar agora". `showRecommendation={false}` quando
 * o tópico já mostra o banner no topo.
 */
export function GraphicsRecoverySection({ showRecommendation = true }: { showRecommendation?: boolean }) {
  const { t } = useI18n()
  const { config, error } = useGraphicsConfig()
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  const saved: GraphicsMode = config?.persistedMode ?? 'auto'
  const mismatch = config !== null && config.mode !== saved

  async function saveMode(next: GraphicsMode) {
    const bridge = window.felixo?.graphics
    if (!bridge) {
      setMessage(t('gpu.soElectron'))
      return
    }
    setSaving(true)
    try {
      const result = await bridge.setMode(next)
      setMessage(
        result.ok
          ? (result.message ?? t('gpu.modoSalvo'))
          : (result.message ?? t('gpu.falhaModo')),
      )
      // Salvar também resolve a recomendação pendente no processo principal: relê para tirá-la da tela.
      if (result.ok) announceGraphicsConfigChanged()
    } catch {
      setMessage(t('gpu.falhaModo'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section>
      <SettingsHeader icon={Cpu} title={t('gpu.renderizacao')}>
        {t('gpu.renderizacao.ajuda')}
      </SettingsHeader>
      {showRecommendation && (
        <div className="mt-3">
          <GraphicsRecommendationBanner />
        </div>
      )}
      <div className="mt-3 block text-xs font-medium text-zinc-300">
        {t('gpu.modoSalvoRotulo')}
        <FelixoSelect
          value={saved}
          options={graphicsModeOptions()}
          onChange={(value) => {
            if (isGraphicsMode(value)) void saveMode(value)
          }}
          disabled={saving || config === null}
          aria-label={t('gpu.modoRotulo')}
          className="mt-1"
        />
      </div>
      <div className="mt-2 text-xs text-zinc-500">
        {config?.softwareRenderingActive
          ? t('gpu.usandoSoftware')
          : t('gpu.usandoAceleracao')}
      </div>
      {mismatch && (
        <p role="status" className="mt-1 text-xs leading-relaxed text-(--color-warning)">
          {t('gpu.divergente', { atual: modeLabel(config.mode), salvo: modeLabel(saved) })}
        </p>
      )}
      {(message || error) && (
        <p role="status" className="mt-2 text-xs leading-relaxed text-(--color-warning)">
          {message || error}
        </p>
      )}
      {mismatch && <RelaunchButton />}
      <GpuPreferenceField />
      <p className="mt-2 text-xs leading-relaxed text-zinc-500">
        {t('gpu.travar')}
      </p>
    </section>
  )
}

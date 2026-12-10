import { Cpu } from 'lucide-react'
import { useState } from 'react'
import { FelixoSelect, type FelixoSelectOption } from '../components/FelixoSelect'
import { GpuPreferenceField } from './GpuPreferenceField'
import { GraphicsRecommendationBanner } from './GraphicsRecommendationBanner'
import { RelaunchButton } from './RelaunchButton'
import { announceGraphicsConfigChanged, useGraphicsConfig } from './use-graphics-config'

type GraphicsMode = 'auto' | 'hardware' | 'software'

const MODE_LABELS: Record<GraphicsMode, string> = {
  auto: 'Automático',
  hardware: 'GPU normal',
  software: 'Modo compatível (sem GPU)',
}

const GRAPHICS_MODE_OPTIONS: FelixoSelectOption[] = (Object.keys(MODE_LABELS) as GraphicsMode[]).map((value) => ({
  value,
  label: MODE_LABELS[value],
}))

function modeLabel(mode: GraphicsMode): string {
  return MODE_LABELS[mode]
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
  const { config, error } = useGraphicsConfig()
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  const saved: GraphicsMode = config?.persistedMode ?? 'auto'
  const mismatch = config !== null && config.mode !== saved

  async function saveMode(next: GraphicsMode) {
    const bridge = window.felixo?.graphics
    if (!bridge) {
      setMessage('Esta opção só está disponível no app Electron.')
      return
    }
    setSaving(true)
    try {
      const result = await bridge.setMode(next)
      setMessage(
        result.ok
          ? (result.message ?? 'Modo gráfico salvo.')
          : (result.message ?? 'Não foi possível salvar o modo gráfico.'),
      )
      // Salvar também resolve a recomendação pendente no processo principal: relê para tirá-la da tela.
      if (result.ok) announceGraphicsConfigChanged()
    } catch {
      setMessage('Não foi possível salvar o modo gráfico.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="rounded-2xl border border-white/8 bg-black/10 p-3">
      <div className="mb-2 flex items-center gap-2 text-xs font-medium text-zinc-300">
        <Cpu size={14} aria-hidden="true" />
        Renderização e recuperação
      </div>
      <p className="text-xs leading-relaxed text-zinc-500">
        O modo automático preserva a GPU e ativa o fallback de software apenas
        em Windows com pouca memória. Use o modo compatível se o driver antigo
        continuar deixando a janela preta.
      </p>
      {showRecommendation && (
        <div className="mt-3">
          <GraphicsRecommendationBanner />
        </div>
      )}
      <div className="mt-3 block text-xs text-zinc-400">
        Modo gráfico salvo
        <FelixoSelect
          value={saved}
          options={GRAPHICS_MODE_OPTIONS}
          onChange={(value) => {
            if (isGraphicsMode(value)) void saveMode(value)
          }}
          disabled={saving || config === null}
          aria-label="Modo gráfico"
          className="mt-1"
        />
      </div>
      <div className="mt-2 text-[11px] text-zinc-500">
        {config?.softwareRenderingActive
          ? 'Esta abertura está usando rasterização por software.'
          : 'Esta abertura está usando a aceleração gráfica normal.'}
      </div>
      {mismatch && (
        <p role="status" className="mt-1 text-[11px] leading-relaxed text-(--color-warning)">
          Modo desta abertura: {modeLabel(config.mode)}. O modo salvo ({modeLabel(saved)}) vale a partir da próxima
          abertura do app.
        </p>
      )}
      {(message || error) && (
        <p role="status" className="mt-2 text-[11px] leading-relaxed text-(--color-warning)">
          {message || error}
        </p>
      )}
      {mismatch && <RelaunchButton />}
      <GpuPreferenceField />
      <p className="mt-2 text-[11px] leading-relaxed text-zinc-600">
        Se a interface travar, o botão “Recarregar interface” recupera somente
        o renderer e mantém os terminais vivos. O modo salvo é aplicado na
        próxima abertura do app.
      </p>
    </section>
  )
}

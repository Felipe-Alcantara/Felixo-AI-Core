import { useId, type CSSProperties } from 'react'
import { LayoutTemplate } from 'lucide-react'
import { useI18n } from '../../i18n/useI18n'
import { ESTILOS_VISUAIS, escolherEstiloVisual, medidasDoEstilo, useEstiloVisual, type EstiloVisual } from '../../shared/theme/estilo-visual'
import { useAppTheme } from '../../shared/theme/theme-context'
import { SettingsHeader } from '../SettingsSection'

/** O estilo do app (cores, cantos e painéis). Grava ao mudar e vale na hora; o claro/escuro é o campo Tema. */
export function EstiloField() {
  const estilo = useEstiloVisual()
  const { resolvedTheme } = useAppTheme()
  const { t } = useI18n()
  const id = useId()

  return (
    <div>
      <SettingsHeader icon={LayoutTemplate} title={t('aparencia.estilo')}>
        {t('aparencia.estiloAjuda')}
      </SettingsHeader>
      <div role="radiogroup" aria-label={t('aparencia.estilo')} className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        {ESTILOS_VISUAIS.map((opcao) => (
          <label key={opcao} className="felixo-settings-item felixo-settings-choice">
            <Miniatura estilo={opcao} claro={resolvedTheme === 'light'} />
            <span className="mt-2.5 flex items-center gap-2 text-xs font-medium text-zinc-100">
              <input
                type="radio"
                name={id}
                value={opcao}
                checked={estilo === opcao}
                aria-labelledby={`${id}-${opcao}`}
                aria-describedby={`${id}-${opcao}-resumo`}
                onChange={() => escolherEstiloVisual(opcao)}
              />
              <span id={`${id}-${opcao}`}>{t(`aparencia.estilo.${opcao}`)}</span>
            </span>
            <span id={`${id}-${opcao}-resumo`} className="mt-1 block text-xs leading-snug text-zinc-400">
              {t(`aparencia.estilo.${opcao}.resumo`)}
            </span>
          </label>
        ))}
      </div>
    </div>
  )
}

/** Fundo, painel, linha, tinta, destaque e as cores dos dois blocos: fixas, porque a miniatura mostra um estilo que não é o ligado. */
type Cores = readonly [string, string, string, string, string, string, string]
const CORES: Record<EstiloVisual, { escuro: Cores; claro: Cores }> = {
  colorido: {
    escuro: ['radial-gradient(circle at 10% 0, #3b1466, transparent 60%), #09090b', '#17171b', '#2e2e35', '#e4e4e7', '#c084fc', '#c084fc', '#4ade80'],
    claro: ['radial-gradient(circle at 10% 0, #e3d5f7, transparent 60%), #f6f5f9', '#ffffff', '#dfdce8', '#1b1922', '#7e22ce', '#7e22ce', '#15703a'],
  },
  'preto-e-branco': {
    escuro: ['radial-gradient(circle at 10% 0, #2a2a2e, transparent 60%), #09090b', '#17171b', '#2e2e35', '#e4e4e7', '#ffffff', '#a1a1aa', '#a1a1aa'],
    claro: ['radial-gradient(circle at 10% 0, #dededb, transparent 60%), #f4f4f2', '#ffffff', '#d8d8d4', '#17171a', '#17171a', '#6b6b70', '#6b6b70'],
  },
  discreto: {
    escuro: ['#050505', '#111113', '#2a2a2e', '#d4d4d8', '#3f3f46', '#3f3f46', '#3f3f46'],
    claro: ['#f3f3f1', '#ffffff', '#d8d8d4', '#1b1b1d', '#c9c9c4', '#c9c9c4', '#c9c9c4'],
  },
  classico: {
    escuro: ['#050505', '#0a0a0c', '#262629', '#a1a1aa', '#262626', '#262629', '#262629'],
    claro: ['#f3f3f1', '#fbfbfa', '#cfcfca', '#3f3f46', '#dcdcd7', '#cfcfca', '#cfcfca'],
  },
}

/** O app em miniatura: topo, lateral com o botão principal e dois blocos. */
function Miniatura({ estilo, claro }: { estilo: EstiloVisual; claro: boolean }) {
  const [fundo, painel, linha, tinta, destaque, ...blocos] = CORES[estilo][claro ? 'claro' : 'escuro']
  const solto = medidasDoEstilo(estilo) === medidasDoEstilo('colorido')
  const canto = estilo === 'classico' ? 2 : 5
  const caixa = (style: CSSProperties): CSSProperties => ({ position: 'absolute', background: painel, border: `1px solid ${linha}`, ...style })
  return (
    <span className="relative block h-20 overflow-hidden rounded-lg" style={{ background: fundo, boxShadow: `inset 0 0 0 1px ${linha}` }} aria-hidden="true">
      <span style={caixa(solto ? { left: '34%', right: '22%', top: 5, height: 9, borderRadius: 5 } : { left: 0, right: 0, top: 0, height: 10 })} />
      <span style={caixa(solto ? { left: 5, top: 5, bottom: 5, width: '26%', borderRadius: 6 } : { left: 0, top: 9, bottom: 0, width: '26%' })}>
        <span className="absolute inset-x-1 top-1.5 h-2.5" style={{ background: destaque, borderRadius: canto - 1 }} />
        <span className="absolute top-6 left-1 h-1 w-3/5 rounded-full opacity-60" style={{ background: tinta }} />
        <span className="absolute top-8.5 left-1 h-1 w-1/2 rounded-full opacity-40" style={{ background: tinta }} />
      </span>
      {blocos.map((cor, indice) => (
        <span
          key={indice}
          style={caixa({
            left: indice ? '68%' : '35%', width: '27%', top: indice ? 34 : 23, height: 36, borderRadius: canto, borderColor: cor,
            background: solto ? `linear-gradient(color-mix(in srgb, ${cor} 30%, ${painel}), ${painel} 60%)` : painel,
          })}
        >
          <span className="absolute top-1.5 left-1 h-1 w-1/2 rounded-full" style={{ background: tinta }} />
        </span>
      ))}
    </span>
  )
}

import { useEffect, useState } from 'react'
import { useI18n } from '../../i18n/useI18n'

export type DicaDeEncaixe = { left: number; top: number; width: number; height: number; sobre: boolean }

/**
 * Onde soltar uma janela destacada para ela voltar ao app. Só aparece durante o arrasto: quem mede o cursor e
 * decide é o processo principal (`electron/windows/aux-windows.cjs`).
 */
export function AlvoDeEncaixe() {
  const [dica, setDica] = useState<DicaDeEncaixe | null>(null)
  const { t } = useI18n()

  useEffect(() => window.felixo?.auxWindows?.onDockHint?.(setDica), [])

  if (!dica) return null
  const { sobre, ...retangulo } = dica
  return (
    <div
      role="status"
      style={retangulo}
      className={`pointer-events-none fixed z-50 flex items-center justify-center rounded-xl border-2 border-dashed p-3 text-center text-sm shadow-2xl ${sobre ? 'border-sky-400 bg-sky-900 text-white' : 'border-white/30 bg-(--f-surface-panel) text-(--f-core-white-soft)'}`}
    >
      {sobre ? t('janela.solte') : t('janela.arraste')}
    </div>
  )
}

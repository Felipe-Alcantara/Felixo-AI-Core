import { useEffect, useState } from 'react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import { useI18n } from '../../../i18n/useI18n'
import { getLocale, translate } from '../../../i18n/i18n-store'

export type Context7UsoDados = {
  instalado: boolean
  temChave: boolean
  usadas: number
  inclusas: number
  renovaEm: string
  gratis: boolean
}

/** Acima disto a cota do mês está no fim e a linha vira aviso. */
const PERTO_DO_FIM = 0.8
const PAINEL = 'https://context7.com/dashboard'
const falhaUso = () => translate('context7.falha')

/** Quanto da cota do mês o Context7 já gastou, na linha do MCP e no fim da instalação. */
export function Context7Uso() {
  const { t } = useI18n()
  const [uso, setUso] = useState<({ ok: boolean; message?: string } & Partial<Context7UsoDados>) | null>(null)

  useEffect(() => {
    let vivo = true
    window.felixo?.mcp?.context7Uso?.().then(
      (resultado) => {
        if (vivo) setUso(resultado)
      },
      (falha) => {
        if (vivo) setUso({ ok: false, message: mensagemDeFalha(falha, falhaUso()) })
      },
    )
    return () => {
      vivo = false
    }
  }, [])

  if (!uso) return null
  if (!uso.ok) return <span role="status" className="block text-xs text-(--color-warning)">{uso.message ?? falhaUso()}</span>
  if (!uso.instalado) return null
  if (!uso.temChave) return <span className="block text-xs text-zinc-500">{t('context7.semChave')}</span>

  const { usadas = 0, inclusas = 0, renovaEm = '', gratis } = uso
  const data = new Date(renovaEm)
  const volta = Number.isNaN(data.getTime()) ? '' : data.toLocaleDateString(getLocale(), { timeZone: 'UTC' })
  const acabou = inclusas > 0 && usadas >= inclusas
  const perto = inclusas > 0 && usadas >= inclusas * PERTO_DO_FIM
  const numero = (valor: number) => valor.toLocaleString(getLocale())
  const texto = !inclusas
    ? t('context7.consultas', { usadas: numero(usadas) })
    : acabou && gratis
      ? t('context7.esgotada', { volta: volta ? t('context7.volta', { volta }) : '' })
      : t('context7.deTotal', { usadas: numero(usadas), inclusas: numero(inclusas), zera: volta ? t('context7.zera', { volta }) : '' }) +
        (perto ? t(gratis ? 'context7.acabando' : 'context7.cobrado') : '')

  return (
    <span role="status" className={`block text-xs ${perto ? 'text-(--color-warning)' : 'text-zinc-500'}`}>
      {texto}{' '}
      <a href={PAINEL} target="_blank" rel="noreferrer" className="underline decoration-dotted hover:text-zinc-200">
        {t('context7.verPainel')}
      </a>
    </span>
  )
}

import { useEffect, useState } from 'react'
import { Vault } from 'lucide-react'
import { translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'
import { SettingsHeader } from '../SettingsSection'

type Resumo = Awaited<ReturnType<NonNullable<NonNullable<typeof window.felixo>['vault']>['status']>>

const AREAS = ['cli-accounts', 'notion', 'mcp', 'speech'] as const

function contagem(valor: number | null | undefined): string {
  if (typeof valor !== 'number') return translate('config.cofre.naoContou')
  if (valor === 0) return translate('config.cofre.nenhuma')
  return valor === 1 ? translate('config.cofre.chaves.um') : translate('config.cofre.chaves.varios', { total: valor })
}


/**
 * Onde as chaves (contas das CLIs, Notion, MCP e ditado) estão guardadas. O arquivo cifrado manda e o
 * cofre do sistema recebe uma cópia (R3), que só o ditado usa para enviar (R5). Só modo e contagens chegam
 * aqui, nunca um segredo.
 */
export function CofreDoSistemaSection() {
  const [resumo, setResumo] = useState<Resumo | null>(null)
  const { t } = useI18n()

  useEffect(() => {
    let cancelled = false
    const status = window.felixo?.vault?.status
    // Sem a ponte (navegador, teste do renderer), o app não tem como copiar: vale o mesmo texto da cópia desligada.
    ;(status ? status() : Promise.resolve<Resumo>({ copia: false }))
      .then((valor) => {
        if (!cancelled) setResumo(valor)
      })
      .catch(() => {
        if (!cancelled) setResumo({ copia: true, modo: null, disponivel: false, areas: null })
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <section aria-label={t('config.cofre.titulo')}>
      <SettingsHeader icon={Vault} title={t('config.cofre.titulo')}>
        {resumo === null
          ? t('config.lendo')
          : !resumo.copia
            ? t('config.cofre.semCopia')
            : !resumo.disponivel
              ? t('config.cofre.semResposta')
              : resumo.modo !== 'nativo'
                ? t('config.cofre.naoCarregou')
                : t('config.cofre.copiado')}
      </SettingsHeader>
      {resumo?.copia && resumo.disponivel && resumo.modo === 'nativo' && (
        <ul className="mt-3 grid grid-cols-2 gap-2 text-xs text-zinc-300">
          {AREAS.map((area) => (
            <li key={area} className="felixo-settings-item">{`${t(`config.cofre.area.${area}`)}: ${contagem(resumo.areas?.[area])}`}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

import { Languages } from 'lucide-react'
import { FelixoSelect } from '../shared/components/FelixoSelect'
import { isAppLocale, setLocale } from './i18n-store'
import { useI18n } from './useI18n'
import { SettingsHeader } from '../settings/SettingsSection'

/** Seletor de idioma de Configurações. Rotulado "parcial": só alguns textos têm tradução. */
export function LanguageField() {
  const { locale, t } = useI18n()
  const label = t('idioma.rotulo')

  return (
    <div>
      <SettingsHeader icon={Languages} title={label} tag={t('idioma.parcial')}>
        {t('idioma.aviso')}
      </SettingsHeader>
      <FelixoSelect
        className="mt-3"
        value={locale}
        options={[
          { value: 'pt-BR', label: t('idioma.opcao.pt-BR') },
          { value: 'en', label: t('idioma.opcao.en') },
        ]}
        onChange={(value) => {
          if (isAppLocale(value)) setLocale(value)
        }}
        aria-label={label}
      />
    </div>
  )
}

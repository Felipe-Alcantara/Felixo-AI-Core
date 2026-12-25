import { SquareTerminal } from 'lucide-react'
import { formatShortcutKeys } from '../canvas/services/canvas-shortcuts'
import { useI18n } from '../i18n/useI18n'
import { closeSettings } from '../settings/settings-events'
import { SettingsHeader } from '../settings/SettingsSection'
import { FelixoToggle } from '../shared/components/FelixoToggle'
import { ATALHO_MODO_TEXTO, trocarModoInterface, useModoInterface } from './modo-interface'

/** Configurações → Desempenho → Modo texto. Troca na hora; os agentes continuam rodando. */
export function ModoTextoField() {
  const { t } = useI18n()
  const texto = useModoInterface() === 'texto'
  const mudar = (ligado: boolean) => {
    closeSettings()
    trocarModoInterface(ligado ? 'texto' : 'grafico')
  }
  return (
    <SettingsHeader icon={SquareTerminal} title={t('config.reg.modo-texto.rotulo')} action={<FelixoToggle checked={texto} onChange={mudar} label={t('config.reg.modo-texto.rotulo')} />}>
      {t('texto.config.ajuda', { teclas: formatShortcutKeys(ATALHO_MODO_TEXTO, window.felixo?.platform ?? 'linux') })}
    </SettingsHeader>
  )
}

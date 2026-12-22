import { useI18n } from '../../i18n/useI18n'
import { Pin } from 'lucide-react'
import { useState } from 'react'
import { NoticeToast } from '../../shared/hardware/HardwareNotices'

const KEY = 'felixo-ai-core.drawer-pin-hint'

function jaEntendeu(): boolean {
  try { return localStorage.getItem(KEY) === 'understood' } catch { return false }
}

/** Dica no momento certo: Prompts/Skills abriram e a gaveta não fixada fechou. */
export function DrawerPinHint({ onDismiss }: { onDismiss: () => void }) {
  const { t } = useI18n()
  const [hidden] = useState(jaEntendeu)
  if (hidden) return null

  const naoMostrarMais = () => {
    try { localStorage.setItem(KEY, 'understood') } catch { /* Vale só nesta sessão. */ }
    onDismiss()
  }
  return <NoticeToast
    icon={<Pin size={18} aria-hidden="true" />}
    title={t('blocos.gaveta.fechou')}
    description={t('blocos.gaveta.dica')}
    secondaryLabel={t('blocos.gaveta.naoMostrar')}
    onSecondary={naoMostrarMais}
    dismissLabel={t('blocos.gaveta.dispensar')}
  />
}

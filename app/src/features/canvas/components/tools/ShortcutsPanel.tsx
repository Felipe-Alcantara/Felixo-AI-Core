// Painel "Atalhos", aberto pelo ícone de teclado do trilho fixo da esquerda. O editor é o mesmo do
// tópico Atalhos das Configurações.
import { Keyboard } from 'lucide-react'
import { useI18n } from '../../../i18n/useI18n'
import { CanvasPanel } from './CanvasPanel'
import { ShortcutsEditor } from './ShortcutsEditor'

type Props = { onClose: () => void; toolsMenuOpen?: boolean }

export function ShortcutsPanel({ onClose, toolsMenuOpen }: Props) {
  const { t } = useI18n()
  return (
    <CanvasPanel title={t('ferramentas.atalhos')} panelId="shortcuts" icon={<Keyboard size={15} />} onClose={onClose} toolsMenuOpen={toolsMenuOpen} size="sm">
      <ShortcutsEditor />
    </CanvasPanel>
  )
}

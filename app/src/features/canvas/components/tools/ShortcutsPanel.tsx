// Painel "Atalhos", aberto pelo ícone de teclado do trilho fixo da esquerda. O editor é o mesmo do
// tópico Atalhos das Configurações.
import { Keyboard } from 'lucide-react'
import { CanvasPanel } from './CanvasPanel'
import { ShortcutsEditor } from './ShortcutsEditor'

type Props = { onClose: () => void; toolsMenuOpen?: boolean }

export function ShortcutsPanel({ onClose, toolsMenuOpen }: Props) {
  return (
    <CanvasPanel title="Atalhos" panelId="shortcuts" icon={<Keyboard size={15} />} onClose={onClose} toolsMenuOpen={toolsMenuOpen} size="sm">
      <ShortcutsEditor />
    </CanvasPanel>
  )
}

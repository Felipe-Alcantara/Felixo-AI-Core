// Painel "Atalhos", aberto pelo ícone de teclado do trilho fixo da esquerda: a
// pessoa define um atalho para cada ação de Organizar e para abrir Prompts, e vê na hora se ele briga
// com o sistema ou com outro atalho do app.
import { useEffect, useState } from 'react'
import { Keyboard } from 'lucide-react'
import { useDictationShortcut } from '../../hooks/useDictationShortcut'
import { useQuickQuestionSettings } from '../../hooks/useQuickQuestionSettings'
import { useSidebarShortcuts } from '../../hooks/useSidebarShortcuts'
import { formatShortcut, shortcutFromEvent } from '../../services/dictation'
import { SIDEBAR_SHORTCUT_ACTIONS, shortcutConflicts, type SidebarShortcutAction } from '../../services/sidebar-shortcuts'
import { CanvasPanel } from './CanvasPanel'

const CAPTURE = 'felixo-btn felixo-secondary-action min-w-0 flex-1 truncate rounded-sm px-2 py-1 text-xs'

type Props = { onClose: () => void; toolsMenuOpen?: boolean }

export function ShortcutsPanel({ onClose, toolsMenuOpen }: Props) {
  const platform = window.felixo?.platform ?? 'linux'
  const { shortcuts, setShortcut } = useSidebarShortcuts()
  const { shortcut: dictation } = useDictationShortcut()
  const { settings: quickQuestion } = useQuickQuestionSettings()
  const [capturing, setCapturing] = useState<SidebarShortcutAction | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const extraApp = { [dictation]: 'Ditado por voz', [quickQuestion.shortcut]: 'Perguntar' }

  useEffect(() => {
    if (!capturing) return undefined
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') return setCapturing(null)
      const next = shortcutFromEvent(event, platform)
      if (!next) return setMessage('Use Ctrl/Cmd ou Alt junto de uma tecla (ex.: Ctrl+Alt+1).')
      setShortcut(capturing, next)
      setCapturing(null)
      setMessage(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [capturing, platform, setShortcut])

  return (
    <CanvasPanel title="Atalhos" panelId="shortcuts" icon={<Keyboard size={15} />} onClose={onClose} toolsMenuOpen={toolsMenuOpen} size="sm">
      <div className="flex flex-col gap-3" data-shortcuts-panel>
        <p className="text-xs leading-relaxed text-zinc-400">
          Ações de Organizar e o painel Prompts: clique e pressione a combinação (com Ctrl/⌘ ou Alt). Os atalhos valem fora do terminal e dos campos de texto, e ficam guardados neste computador.
        </p>
        {SIDEBAR_SHORTCUT_ACTIONS.map(({ id, label }) => {
          const current = shortcuts[id]
          const conflicts = current ? shortcutConflicts(current, platform, { action: id, shortcuts, extraApp }) : []
          return (
            <div key={id}>
              <p className="mb-1 text-xs text-(--f-core-white-soft)">{label}</p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCapturing((value) => (value === id ? null : id))}
                  onBlur={() => setCapturing((value) => (value === id ? null : value))}
                  className={CAPTURE}
                  aria-pressed={capturing === id}
                  aria-label={`Atalho de ${label}`}
                >
                  {capturing === id ? 'Pressione as teclas… (Esc cancela)' : current ? formatShortcut(current, platform) : 'Definir atalho'}
                </button>
                {current && (
                  <button
                    type="button"
                    onClick={() => setShortcut(id, null)}
                    className="shrink-0 px-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                    aria-label={`Remover o atalho de ${label}`}
                  >
                    Remover
                  </button>
                )}
              </div>
              {conflicts.map((conflict) => (
                <p key={conflict.message} role="status" className="mt-1 text-[11px] leading-snug text-amber-300/90">
                  {conflict.kind === 'sistema' ? 'Conflito com o sistema: ' : 'Conflito no app: '}
                  {conflict.message}
                </p>
              ))}
            </div>
          )
        })}
        {message && <p role="alert" className="text-[11px] text-theme-error">{message}</p>}
      </div>
    </CanvasPanel>
  )
}

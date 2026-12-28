import { useEffect, useState } from 'react'
import { formatShortcutKeys } from '../../canvas/services/canvas-shortcuts'

/** A janela principal está em tela cheia (`electron/windows/full-screen.cjs`)? */
export function useTelaCheia(): boolean {
  const [cheia, setCheia] = useState(false)
  useEffect(() => {
    const api = window.felixo?.windowFullScreen
    if (!api) return
    let vivo = true
    const parar = api.onChanged(setCheia)
    // A janela pode ter nascido em tela cheia, antes de alguém ouvir.
    void api.get().then((valor) => {
      if (vivo) setCheia(valor)
    })
    return () => {
      vivo = false
      parar()
    }
  }, [])
  return cheia
}

export const alternarTelaCheia = () => window.felixo?.windowFullScreen?.toggle()

/** Como a tecla aparece neste sistema: F11, ou ⌃⌘F no macOS. */
export function teclasDaTelaCheia(): string {
  const plataforma = window.felixo?.platform ?? 'linux'
  return formatShortcutKeys(plataforma === 'darwin' ? '⌃+Mod+F' : 'F11', plataforma)
}

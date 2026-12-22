import { useEffect, useRef } from 'react'

/** Endereço da prévia que o app abriu; `null` quando não há Studio para encerrar. */
let origemDaPrevia: string | null = null

function origemDe(url: unknown): string | null {
  try {
    return new URL(String(url)).origin
  } catch {
    return null
  }
}

export function acompanharPrevia(url: string | null): void {
  origemDaPrevia = origemDe(url)
}

/** A prévia do Remotion vive enquanto houver um bloco Página Web dela: removido o último, o Studio para. */
export function usePreviaDoRemotion(nodes: readonly { type?: string; data: Record<string, unknown> }[]): void {
  const teveBloco = useRef<string | null>(null)

  useEffect(() => {
    if (!origemDaPrevia) return
    if (nodes.some((node) => node.type === 'webpage' && origemDe(node.data.url) === origemDaPrevia)) {
      teveBloco.current = origemDaPrevia
    } else if (teveBloco.current === origemDaPrevia) {
      acompanharPrevia(null)
      void window.felixo?.remotion?.pararStudio()
    }
  }, [nodes])
}

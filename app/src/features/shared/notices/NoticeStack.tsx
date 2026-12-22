import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** A coluna dos avisos de baixo de cada janela, criada no primeiro aviso. */
function pilhaDe(documento: Document): Element {
  const existente = documento.body.querySelector(':scope > .felixo-notice-stack')
  if (existente) return existente
  const pilha = documento.body.appendChild(documento.createElement('div'))
  pilha.className = 'felixo-notice-stack'
  return pilha
}

/**
 * Põe um aviso de baixo na pilha única (`.felixo-notice-stack`, em `index.css`):
 * cada um era `fixed` por conta própria e eles se cobriam.
 */
export function NoticeStackItem({ documento, children }: { documento?: Document; children: ReactNode }) {
  // Sem DOM (a suíte desenha marcação em Node) o aviso sai no lugar.
  const alvo = documento ?? (typeof document === 'undefined' ? undefined : document)
  return alvo ? createPortal(children, pilhaDe(alvo)) : children
}

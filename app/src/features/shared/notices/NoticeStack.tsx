import { cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useClosing } from '../components/closing-context'

/** A coluna dos avisos de baixo de cada janela, criada no primeiro aviso. */
function pilhaDe(documento: Document): Element {
  // Só os filhos do body: um querySelector varre o canvas inteiro, e isto roda a cada render, inclusive a cada quadro de arrasto.
  for (const filho of documento.body.children) {
    if (filho.classList.contains('felixo-notice-stack')) return filho
  }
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
  const closing = useClosing()
  const aviso = closing && isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, { 'data-felixo-closing': '', inert: true })
    : children
  return alvo ? createPortal(aviso, pilhaDe(alvo)) : aviso
}

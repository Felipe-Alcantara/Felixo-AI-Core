/**
 * Quem do canvas está na mesa (o mosaico da gaveta) e onde cada bloco é
 * desenhado. O bloco continua montado no canvas: só o conteúdo muda de lugar
 * (`BlocoNaMesa.tsx`), então não perde estado e a Página Web não recarrega.
 */
import { useSyncExternalStore } from 'react'

export type LugarNaMesa = {
  elemento: HTMLElement
  /** Liga ao conteúdo o foco e o teclado do painel; devolve o desligar. */
  conectar: (conteudo: HTMLElement) => () => void
}

let naMesa: ReadonlySet<string> = new Set()
const lugares = new Map<string, LugarNaMesa>()
const saidas = new Map<string, () => void>()
const ouvintes = new Set<() => void>()
const assinar = (ouvinte: () => void) => {
  ouvintes.add(ouvinte)
  return () => void ouvintes.delete(ouvinte)
}
const avisar = () => ouvintes.forEach((ouvinte) => ouvinte())

/** O `CanvasView` publica os painéis da gaveta, inclusive os escondidos pelo zoom. */
export function marcarNaMesa(ids: readonly string[]): void {
  if (ids.length === naMesa.size && ids.every((id) => naMesa.has(id))) return
  naMesa = new Set(ids)
  avisar()
}

/** O painel visível diz onde o bloco é desenhado; a volta desfaz. */
export function registrarLugarNaMesa(id: string, lugar: LugarNaMesa): () => void {
  lugares.set(id, lugar)
  avisar()
  return () => {
    if (lugares.get(id) !== lugar) return
    // Ainda no DOM: o conteúdo volta ao cartão com foco e rolagem.
    saidas.get(id)?.()
    lugares.delete(id)
    avisar()
  }
}

/** Chamado quando o painel de `id` some, antes de ele sair do DOM. */
export function aoSairDaMesa(id: string, saida: () => void): () => void {
  saidas.set(id, saida)
  return () => {
    if (saidas.get(id) === saida) saidas.delete(id)
  }
}

export const useEstaNaMesa = (id: string) => useSyncExternalStore(assinar, () => naMesa.has(id))
export const useLugarNaMesa = (id: string) => useSyncExternalStore(assinar, () => lugares.get(id))

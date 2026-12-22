import type { Leitura } from '../modelo'
import { lerAscii } from './ascii'
import { lerDsl } from './dsl'
import { lerJson } from './json'

export const FORMATOS = ['dsl', 'ascii', 'json'] as const
export type Formato = (typeof FORMATOS)[number]

const LEITORES: Record<Formato, (fonte: string) => Leitura> = { dsl: lerDsl, ascii: lerAscii, json: lerJson }

export const ler = (formato: Formato, fonte: string): Leitura => LEITORES[formato](fonte)

/** Descobre o formato: pela extensão do arquivo, quando ela diz; senão, pelo conteúdo. */
export function detectar(fonte: string, arquivo = ''): Formato {
  const extensao = FORMATOS.find((f) => arquivo.toLowerCase().endsWith(`.${f}`))
  if (extensao) return extensao
  if (/^\s*[{[]/.test(fonte)) return 'json'
  return /^.*[+┌╭╔][-─═]/m.test(fonte) ? 'ascii' : 'dsl'
}

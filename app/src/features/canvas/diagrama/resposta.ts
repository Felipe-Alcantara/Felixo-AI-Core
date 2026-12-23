import type { Posicoes } from './layout'
import type { Mensagem } from './mensagem'
import type { Diagrama, Erro } from './modelo'

export interface Desenho {
  diagrama: Diagrama
  posicoes: Posicoes
}
export type Resposta =
  | { desenho: Desenho; erros: [] }
  | {
      desenho: null
      erros: Erro[]
      /** A culpa não é do texto: o mesmo texto pode dar certo na próxima. */
      passageira?: true
    }

/** Linha 0: o problema é do texto inteiro, não de uma linha. */
export const falha = (mensagem: Mensagem): Resposta => ({ desenho: null, erros: [{ linha: 0, mensagem }] })

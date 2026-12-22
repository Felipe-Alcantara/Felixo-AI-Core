import { posicionar } from './layout'
import { detectar, ler } from './leitores'
import { falha, type Resposta } from './resposta'

/** Com 300 caixas o ELK leva uns 4 s; com 500, mais de 30. */
export const LIMITE_DE_CAIXAS = 300
export const LIMITE_DE_LIGACOES = 600
const LIMITE_DE_ERROS = 50

/** Texto → modelo → posições. Roda no worker: nada daqui trava a tela. */
export async function processar(texto: string, arquivo?: string): Promise<Resposta> {
  const fonte = texto.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n')
  const { diagrama, erros } = ler(detectar(fonte, arquivo), fonte)
  if (!diagrama) return { desenho: null, erros: erros.slice(0, LIMITE_DE_ERROS) }

  const caixas = diagrama.nos.length + diagrama.grupos.length
  if (caixas > LIMITE_DE_CAIXAS || diagrama.ligacoes.length > LIMITE_DE_LIGACOES)
    return falha(
      `Este diagrama tem ${caixas} caixas e ${diagrama.ligacoes.length} ligações. O limite é ${LIMITE_DE_CAIXAS} caixas e ${LIMITE_DE_LIGACOES} ligações: junte peças ou divida em dois.`,
    )
  try {
    return { desenho: { diagrama, posicoes: await posicionar(diagrama) }, erros: [] }
  } catch (erro) {
    console.error('[diagrama] o ELK não posicionou o desenho:', erro)
    return falha('O texto está certo, mas não consegui posicionar este desenho. Tente tirar uma ligação ou um grupo.')
  }
}

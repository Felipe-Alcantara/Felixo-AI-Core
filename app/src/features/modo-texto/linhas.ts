/** Uma linha da tela do modo texto. O tom é só cor: o texto sozinho já diz tudo. */
export type Linha = { texto: string; tom?: 'titulo' | 'fraco' | 'aviso' }

/** Corta com reticências; colunas de texto não podem empurrar as vizinhas. */
export function cortar(texto: string, largura: number): string {
  const limpo = texto.replace(/\s+/g, ' ').trim()
  return limpo.length <= largura ? limpo : `${limpo.slice(0, largura - 1)}…`
}

/** Tabela em colunas alinhadas por espaços; cada coluna tem a largura do maior valor, até o teto. */
export function tabela(cabecalho: readonly string[], valores: readonly (readonly string[])[], teto = 34): Linha[] {
  const todas = [cabecalho, ...valores].map((linha) => linha.map((valor) => cortar(valor, teto)))
  const larguras = cabecalho.map((_, coluna) => Math.max(...todas.map((linha) => linha[coluna].length)))
  const montar = (linha: string[]) => `  ${linha.map((valor, coluna) => valor.padEnd(larguras[coluna])).join('  ')}`.trimEnd()
  return todas.map((linha, indice) => (indice === 0 ? { texto: montar(linha), tom: 'fraco' } : { texto: montar(linha) }))
}

/** Lista numerada de opções ou campos: `1  modelo   opus`. */
export function numerada(itens: readonly { rotulo: string; detalhe?: string }[]): Linha[] {
  const numeros = String(itens.length).length
  const largura = Math.min(44, Math.max(0, ...itens.map((item) => item.rotulo.length)))
  return itens.map((item, indice) => ({
    texto: `  ${String(indice + 1).padStart(numeros)}  ${item.detalhe ? `${item.rotulo.padEnd(largura)}  ${cortar(item.detalhe, 90)}` : item.rotulo}`,
  }))
}

const MAX_CONVERSA = 40_000

/** O fim da conversa, a partir de uma linha inteira: a antiga pode ter megabytes e a tela é uma só. */
export function caudaDaConversa(texto: string, maximo = MAX_CONVERSA): string {
  if (texto.length <= maximo) return texto
  const cauda = texto.slice(-maximo)
  return `…\n${cauda.slice(cauda.indexOf('\n') + 1)}`
}

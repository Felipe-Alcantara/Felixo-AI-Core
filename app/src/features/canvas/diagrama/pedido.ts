import guia from './GUIA-FORMATO.md?raw'

/** O que se pede ao agente: ler o projeto, gravar no arquivo do bloco e seguir o guia do formato. */
export function montarPedido(caminho: string): string {
  const extensao = /\.(ascii|json)$/i.exec(caminho)?.[1].toUpperCase()
  return `Leia o projeto em que você está e desenhe a arquitetura dele em um arquivo de diagrama.

Grave em: ${caminho}
Escreva nesse arquivo só o texto do diagrama${extensao ? `, no formato ${extensao}` : ''}: sem explicação e sem cercas de código. O bloco Diagrama do canvas se redesenha a cada gravação. Se não conseguir gravar ali, me entregue o texto do diagrama.
Desenhe o que existe no código, não o que você supõe. Não inclua chaves, senhas, nomes de pessoas nem caminhos do computador.

${guia}`
}

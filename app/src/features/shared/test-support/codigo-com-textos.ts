import { PT_BR, type MessageKey } from '../../i18n/messages.pt-BR'

/**
 * Só para testes que leem o código-fonte: põe o texto em português no lugar de `t('chave')`. O teste continua
 * provando que a tela mostra aquela frase, em vez de conferir o nome de uma chave. Devolve o código como está,
 * seguido da versão com os textos: há teste que procura um, há teste que procura o outro.
 */
export function codigoComTextos(codigo: string): string {
  return `${codigo}\n${comOsTextos(codigo)}`
}

function comOsTextos(codigo: string): string {
  return codigo
    .replace(/=\{(?:t|translate)\('([^']+)'\)\}/g, (inteiro, chave: string) => (chave in PT_BR ? `="${texto(chave)}"` : inteiro))
    .replace(/\{(?:t|translate)\('([^']+)'\)\}/g, (inteiro, chave: string) => (chave in PT_BR ? texto(chave) : inteiro))
    .replace(/\b(?:t|translate)\(\s*'([^']+)'((?:,\s*\{[^{}]*\})?),?\s*\)/g, (inteiro, chave: string, parametros: string) => {
      if (!(chave in PT_BR)) return inteiro
      return parametros ? `\`${comParametros(texto(chave), parametros)}\`` : `'${texto(chave)}'`
    })
}

const texto = (chave: string): string => PT_BR[chave as MessageKey]

/** `{nome}` volta a ser `${expressão}`, com a expressão passada em `{ nome: expressão }` ou `{ nome }`. */
function comParametros(frase: string, parametros: string): string {
  return frase.replace(/\{(\w+)\}/g, (inteiro, nome: string) => {
    const achado = new RegExp(`[{,]\\s*${nome}\\s*(?::\\s*((?:\\([^()]*\\)|[^,()}])+))?\\s*[,}]`).exec(parametros)
    return achado ? `\${${(achado[1] ?? nome).trim()}}` : inteiro
  })
}

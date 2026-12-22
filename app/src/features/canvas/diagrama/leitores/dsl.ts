import { TIPOS, montar, novoLido, semAcento, type Leitura, type Tipo } from '../modelo'

const ID = String.raw`[\p{L}\p{N}_-]+?`
const LIGACAO = new RegExp(String.raw`^(${ID})\s*(->|\.\.>)\s*(${ID})\s*(?::\s*(.*))?$`, 'u')
const TEXTO = String.raw`(?:\s+"([^"]*)")?`
const GRUPO = new RegExp(String.raw`^grupo\s+(\S+?)${TEXTO}\s*\{$`, 'iu')
const CAIXA = new RegExp(String.raw`^(\S+)\s+(\S+?)${TEXTO}${TEXTO}$`, 'u')

export function lerDsl(fonte: string): Leitura {
  const lido = novoLido()
  const abertos: { id: string; linha: number }[] = []

  fonte.split(/\r?\n/).forEach((bruta, i) => {
    const linha = i + 1
    const texto = bruta.trim()
    if (!texto || texto.startsWith('#')) return
    const erro = (mensagem: string) => lido.erros.push({ linha, mensagem })
    const grupo = abertos.at(-1)?.id

    const ligacao = texto.match(LIGACAO)
    if (ligacao) {
      const [, de, seta, para, rotulo] = ligacao
      lido.ligacoes.push({ de, para, rotulo: rotulo?.trim(), tracejada: seta === '..>' || undefined, linha })
      return
    }
    if (texto === '}') {
      if (!abertos.pop()) erro('Este "}" não fecha nenhum grupo. Apague esta linha.')
      return
    }

    const [palavra] = texto.split(/\s/, 1)
    const comando = semAcento(palavra)
    const resto = texto.slice(palavra.length).trim()
    if (comando === 'titulo') lido.titulo = resto.replace(/^"(.*)"$/, '$1')
    else if (comando === 'direcao') lido.direcao = { valor: resto, linha }
    else if (comando === 'grupo') {
      const achado = texto.match(GRUPO)
      if (!achado) return erro('Grupo incompleto. Escreva assim: grupo id "Nome" {   e feche com } em outra linha.')
      const [, id, nome] = achado
      lido.grupos.push({ id, nome: nome || id, grupo, linha })
      abertos.push({ id, linha })
    } else if (TIPOS.includes(comando as Tipo)) {
      const achado = texto.match(CAIXA)
      if (!achado) return erro(`Caixa incompleta. Escreva assim: ${comando} id "Nome" "Descrição", com aspas nos textos.`)
      const [, tipo, id, nome, descricao] = achado
      lido.nos.push({ id, nome: nome || id, tipo, descricao, grupo, linha })
    } else if (/[-=.]+>|<[-=.]+/.test(texto))
      erro('Ligação mal escrita. Use: origem -> destino : rótulo   (ou ..> para tracejada), uma por linha.')
    else erro(`Não entendi "${palavra}". A linha começa com titulo, direcao, grupo, ${TIPOS.join(', ')} ou é uma ligação a -> b.`)
  })

  for (const { id, linha } of abertos)
    lido.erros.push({ linha, mensagem: `O grupo "${id}" abriu aqui e não fechou. Coloque } depois da última caixa dele.` })
  return montar(lido)
}

import { parseTree, type Node, type ParseError } from 'jsonc-parser'
import { montar, novoLido, type Leitura } from '../modelo'

// Códigos de ParseErrorCode do jsonc-parser (const enum, que não atravessa módulos isolados).
const SINTAXE: Record<number, string> = {
  1: 'Há um símbolo que não é JSON aqui. Textos precisam de aspas duplas.',
  2: 'Número mal escrito.',
  3: 'Faltou o nome do campo, entre aspas duplas. Confira se não sobrou uma vírgula antes.',
  4: 'Faltou um valor aqui. Confira se não sobrou uma vírgula antes.',
  5: 'Faltou ":" entre o campo e o valor.',
  6: 'Faltou uma vírgula entre os itens.',
  7: 'Faltou fechar um "}".',
  8: 'Faltou fechar um "]".',
  9: 'Há texto sobrando depois do fim do JSON.',
  10: 'JSON não aceita comentários. Apague esta parte.',
  12: 'Faltou fechar as aspas deste texto.',
}

const CAMPOS = {
  raiz: ['titulo', 'direcao', 'nos', 'grupos', 'ligacoes'],
  nos: ['id', 'nome', 'tipo', 'descricao', 'grupo'],
  grupos: ['id', 'nome', 'grupo'],
  ligacoes: ['de', 'para', 'rotulo', 'tracejada'],
}
const OBRIGATORIOS = { nos: ['id'], grupos: ['id'], ligacoes: ['de', 'para'] }

export function lerJson(fonte: string): Leitura {
  const lido = novoLido()
  const linhaDe = (posicao: number) => fonte.slice(0, posicao).split('\n').length
  const erro = (posicao: number, mensagem: string) => lido.erros.push({ linha: linhaDe(posicao), mensagem })

  const falhas: ParseError[] = []
  const raiz = parseTree(fonte, falhas, { disallowComments: true, allowTrailingComma: false })
  if (falhas.length) {
    // Uma vírgula fora do lugar gera vários avisos seguidos: o primeiro é o que ajuda.
    erro(falhas[0].offset, SINTAXE[falhas[0].error] ?? 'JSON mal escrito aqui.')
    return montar(lido)
  }
  if (raiz?.type !== 'object') {
    erro(0, 'O arquivo precisa ser um objeto: { "titulo": "...", "nos": [...], "ligacoes": [...] }.')
    return montar(lido)
  }

  const campos = (objeto: Node, aceitos: string[]) => {
    const achados: Record<string, Node> = {}
    for (const { children: [chave, valor] = [] } of objeto.children ?? []) {
      if (aceitos.includes(chave.value)) achados[chave.value] = valor
      else erro(chave.offset, `O campo "${chave.value}" não existe aqui. Use: ${aceitos.join(', ')}.`)
    }
    return achados
  }
  const texto = (no: Node | undefined, campo: string): string | undefined => {
    if (!no) return undefined
    if (no.type !== 'string') erro(no.offset, `"${campo}" precisa ser um texto entre aspas.`)
    return String(no.value)
  }
  const lista = (nome: keyof typeof OBRIGATORIOS) => {
    const no = topo[nome]
    if (no && no.type !== 'array') erro(no.offset, `"${nome}" precisa ser uma lista: [ ... ].`)
    return (no?.type === 'array' ? (no.children ?? []) : []).flatMap((item) => {
      if (item.type !== 'object') {
        erro(item.offset, `Cada item de "${nome}" precisa ser um objeto { ... }.`)
        return []
      }
      const c = campos(item, CAMPOS[nome])
      const faltam = OBRIGATORIOS[nome].filter((campo) => !c[campo])
      if (faltam.length) {
        erro(item.offset, `Faltou ${faltam.map((f) => `"${f}"`).join(' e ')} neste item de "${nome}".`)
        return []
      }
      return [{ c, linha: linhaDe(item.offset) }]
    })
  }

  const topo = campos(raiz, CAMPOS.raiz)
  lido.titulo = texto(topo.titulo, 'titulo')
  if (topo.direcao) lido.direcao = { valor: texto(topo.direcao, 'direcao')!, linha: linhaDe(topo.direcao.offset) }
  for (const { c, linha } of lista('grupos')) {
    const id = texto(c.id, 'id')!
    lido.grupos.push({ id, nome: texto(c.nome, 'nome') || id, grupo: texto(c.grupo, 'grupo'), linha })
  }
  for (const { c, linha } of lista('nos')) {
    const id = texto(c.id, 'id')!
    lido.nos.push({
      id,
      nome: texto(c.nome, 'nome') || id,
      tipo: texto(c.tipo, 'tipo') ?? 'servico',
      descricao: texto(c.descricao, 'descricao'),
      grupo: texto(c.grupo, 'grupo'),
      linha,
    })
  }
  for (const { c, linha } of lista('ligacoes')) {
    if (c.tracejada && c.tracejada.type !== 'boolean') erro(c.tracejada.offset, '"tracejada" é true ou false, sem aspas.')
    lido.ligacoes.push({
      de: texto(c.de, 'de')!,
      para: texto(c.para, 'para')!,
      rotulo: texto(c.rotulo, 'rotulo'),
      tracejada: c.tracejada?.value === true || undefined,
      linha,
    })
  }
  return montar(lido)
}

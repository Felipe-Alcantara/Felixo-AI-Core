import { translate } from '../../../i18n/i18n-store'
import { parseTree, type Node, type ParseError } from 'jsonc-parser'
import { montar, novoLido, type Leitura } from '../modelo'

// Códigos de ParseErrorCode do jsonc-parser (const enum, que não atravessa módulos isolados).
const SINTAXE: Record<number, Parameters<typeof translate>[0]> = {
  1: 'blocos.diagrama.json.1',
  2: 'blocos.diagrama.json.2',
  3: 'blocos.diagrama.json.3',
  4: 'blocos.diagrama.json.4',
  5: 'blocos.diagrama.json.5',
  6: 'blocos.diagrama.json.6',
  7: 'blocos.diagrama.json.7',
  8: 'blocos.diagrama.json.8',
  9: 'blocos.diagrama.json.9',
  10: 'blocos.diagrama.json.10',
  12: 'blocos.diagrama.json.12',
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
    erro(falhas[0].offset, translate(SINTAXE[falhas[0].error] ?? 'blocos.diagrama.json.outro'))
    return montar(lido)
  }
  if (raiz?.type !== 'object') {
    erro(0, translate('blocos.diagrama.json.objeto'))
    return montar(lido)
  }

  const campos = (objeto: Node, aceitos: string[]) => {
    const achados: Record<string, Node> = {}
    for (const { children: [chave, valor] = [] } of objeto.children ?? []) {
      if (aceitos.includes(chave.value)) achados[chave.value] = valor
      else erro(chave.offset, translate('blocos.diagrama.json.campo', { campo: chave.value, aceitos: aceitos.join(', ') }))
    }
    return achados
  }
  const texto = (no: Node | undefined, campo: string): string | undefined => {
    if (!no) return undefined
    if (no.type !== 'string') erro(no.offset, translate('blocos.diagrama.json.texto', { campo }))
    return String(no.value)
  }
  const lista = (nome: keyof typeof OBRIGATORIOS) => {
    const no = topo[nome]
    if (no && no.type !== 'array') erro(no.offset, translate('blocos.diagrama.json.lista', { nome }))
    return (no?.type === 'array' ? (no.children ?? []) : []).flatMap((item) => {
      if (item.type !== 'object') {
        erro(item.offset, translate('blocos.diagrama.json.item', { nome }).concat(' { ... }.'))
        return []
      }
      const c = campos(item, CAMPOS[nome])
      const faltam = OBRIGATORIOS[nome].filter((campo) => !c[campo])
      if (faltam.length) {
        erro(item.offset, translate('blocos.diagrama.json.faltou', { campos: faltam.map((f) => `"${f}"`).join(translate('blocos.diagrama.json.e')), nome }))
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
    if (c.tracejada && c.tracejada.type !== 'boolean') erro(c.tracejada.offset, translate('blocos.diagrama.json.tracejada'))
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

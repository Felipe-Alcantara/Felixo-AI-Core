export const TIPOS = ['pessoa', 'tela', 'servico', 'dados', 'externo'] as const
export type Tipo = (typeof TIPOS)[number]

export interface No {
  id: string
  nome: string
  tipo: Tipo
  descricao?: string
  grupo?: string
}
export interface Grupo {
  id: string
  nome: string
  grupo?: string
}
export interface Ligacao {
  de: string
  para: string
  rotulo?: string
  tracejada?: true
}
/** O modelo único: os três leitores terminam aqui, e é só isto que o canvas conhece. */
export interface Diagrama {
  titulo: string
  direcao: 'direita' | 'baixo'
  nos: No[]
  grupos: Grupo[]
  ligacoes: Ligacao[]
}

export interface Erro {
  linha: number
  mensagem: string
}
export type Leitura = { diagrama: Diagrama; erros: [] } | { diagrama: null; erros: Erro[] }

type ComLinha<T> = T & { linha: number }

/** O que cada leitor entrega: os elementos ainda sem conferir, com a linha de cada um. */
export interface Lido {
  titulo?: string
  direcao?: { valor: string; linha: number }
  nos: ComLinha<Omit<No, 'tipo'> & { tipo: string }>[]
  grupos: ComLinha<Grupo>[]
  ligacoes: ComLinha<Ligacao>[]
  erros: Erro[]
}

export const novoLido = (): Lido => ({ nos: [], grupos: [], ligacoes: [], erros: [] })

export const semAcento = (texto: string) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export const idDoNome = (nome: string) =>
  semAcento(nome)
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')

const falha = (erros: Erro[]): Leitura => ({
  diagrama: null,
  erros: [...erros].sort((a, b) => a.linha - b.linha),
})

/** Confere o que é igual para os três formatos e monta o modelo. */
export function montar(lido: Lido): Leitura {
  // Com erro de escrita, conferir as referências só criaria erros em cascata.
  if (lido.erros.length) return falha(lido.erros)

  const erros: Erro[] = []
  const erro = (linha: number, mensagem: string) => erros.push({ linha, mensagem })

  if (!lido.nos.length) return falha([{ linha: 1, mensagem: 'O diagrama está vazio. Escreva pelo menos uma caixa.' }])

  const direcao = semAcento(lido.direcao?.valor ?? 'direita')
  if (direcao !== 'direita' && direcao !== 'baixo')
    erro(lido.direcao!.linha, `Direção "${lido.direcao!.valor}" não existe. Use "direita" ou "baixo".`)

  const linhaDoId = new Map<string, number>()
  for (const item of [...lido.grupos, ...lido.nos].sort((a, b) => a.linha - b.linha)) {
    if (!/^[\p{L}\p{N}_-]+$/u.test(item.id))
      erro(item.linha, `O id "${item.id}" não serve. Use só letras, números, "-" e "_", sem espaço.`)
    const antes = linhaDoId.get(item.id)
    if (antes) erro(item.linha, `O id "${item.id}" já foi usado na linha ${antes}. Dê outro id a um dos dois.`)
    else linhaDoId.set(item.id, item.linha)
  }

  for (const no of lido.nos)
    if (!TIPOS.includes(semAcento(no.tipo) as Tipo))
      erro(no.linha, `Tipo "${no.tipo}" não existe. Use um destes: ${TIPOS.join(', ')}.`)

  const grupos = new Map(lido.grupos.map((g) => [g.id, g]))
  const pais = new Map([...lido.nos, ...lido.grupos].map((item) => [item.id, item.grupo]))
  const estaDentro = (id: string, grupo: string) => {
    const vistos = new Set<string>()
    for (let pai = pais.get(id); pai && !vistos.has(pai); pai = pais.get(pai)) {
      if (pai === grupo) return true
      vistos.add(pai)
    }
    return false
  }
  for (const item of [...lido.nos, ...lido.grupos])
    if (item.grupo !== undefined && !grupos.has(item.grupo))
      erro(item.linha, `"${item.id}" está no grupo "${item.grupo}", que não existe. Crie esse grupo ou corrija o id.`)
  for (const g of lido.grupos)
    if (estaDentro(g.id, g.id)) erro(g.linha, `O grupo "${g.id}" está dentro dele mesmo. Corrija o grupo de fora.`)

  for (const l of lido.ligacoes) {
    const faltando = [l.de, l.para].filter((id) => !linhaDoId.has(id))
    for (const id of new Set(faltando))
      erro(l.linha, `A ligação usa "${id}", que não existe. Ids escritos: ${[...linhaDoId.keys()].slice(0, 12).join(', ')}.`)
    if (!faltando.length && (estaDentro(l.de, l.para) || estaDentro(l.para, l.de)))
      erro(l.linha, `"${l.de}" e "${l.para}" estão um dentro do outro. Ligue duas caixas separadas.`)
  }
  if (erros.length) return falha(erros)

  return {
    erros: [],
    diagrama: {
      titulo: lido.titulo ?? '',
      direcao: direcao as Diagrama['direcao'],
      nos: lido.nos.map((no) => limpar({ ...no, tipo: semAcento(no.tipo) as Tipo })),
      grupos: lido.grupos.map(limpar),
      ligacoes: lido.ligacoes.map(limpar),
    },
  }
}

/** Tira a linha, que só serve aos erros, e os campos vazios. */
const limpar = <T extends { linha: number }>(item: T): Omit<T, 'linha'> =>
  Object.fromEntries(Object.entries(item as object).filter(([k, v]) => k !== 'linha' && v !== undefined && v !== '' && v !== false)) as Omit<T, 'linha'>

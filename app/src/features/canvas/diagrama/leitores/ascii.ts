import { translate } from '../../../i18n/i18n-store'
import { TIPOS, idDoNome, montar, novoLido, semAcento, type Leitura, type Tipo } from '../modelo'

/** Desenhos com caracteres de moldura valem o mesmo que os de teclado. */
const EQUIVALE: Record<string, string> = {}
for (const [ascii, outros] of Object.entries({
  '+': '┌┐└┘├┤┬┴┼╭╮╰╯╔╗╚╝╠╣╦╩╬',
  '-': '─━═',
  '|': '│┃║',
  '.': '┄┈╌',
  ':': '┆┊╎',
  '>': '►▶→',
  '<': '◄◀←',
  v: '▼↓',
  '^': '▲↑',
}))
  for (const c of outros) EQUIVALE[c] = ascii

interface Caixa {
  topo: number
  esq: number
  base: number
  dir: number
  titulo: string
  pai?: Caixa
  grupo: boolean
  id: string
  nome: string
}
interface Rumo {
  dl: number
  dc: number
  traco: string
  ponta: string
}
interface Chegada {
  caixa: Caixa
  ponta: boolean
  caminho: string[]
}

const DIREITA: Rumo = { dl: 0, dc: 1, traco: '-.', ponta: '>' }
const ESQUERDA: Rumo = { dl: 0, dc: -1, traco: '-.', ponta: '<' }
const BAIXO: Rumo = { dl: 1, dc: 0, traco: '|:', ponta: 'v' }
const CIMA: Rumo = { dl: -1, dc: 0, traco: '|:', ponta: '^' }
const RUMOS = [DIREITA, ESQUERDA, BAIXO, CIMA]
const oposto = (r: Rumo) => RUMOS.find((o) => o.dl === -r.dl && o.dc === -r.dc)!

const SO_TRACO = /^[-.+<>^v:|]+$/
const LATERAL = '|+-:.'

export function lerAscii(fonte: string): Leitura {
  const lido = novoLido()
  const erro = (l: number, mensagem: string) => lido.erros.push({ linha: l + 1, mensagem })

  const desenho = fonte
    .normalize('NFC')
    .split(/\r?\n/)
    .map((texto, l) => {
      if (texto.includes('\t')) erro(l, translate('blocos.diagrama.ascii.tab'))
      if (!texto.startsWith('#')) return [...texto].map((c) => EQUIVALE[c] ?? c)
      const conteudo = texto.replace(/^#+\s*/, '')
      const direcao = conteudo.match(/^dire[cç][aã]o\s*:?\s*(.+)$/i)
      if (direcao) lido.direcao = { valor: direcao[1].trim(), linha: l + 1 }
      else lido.titulo ??= conteudo
      return []
    })
  if (lido.erros.length) return montar(lido)

  const em = (l: number, c: number) => desenho[l]?.[c] ?? ' '
  const chave = (l: number, c: number) => `${l},${c}`
  const trecho = (l: number, de: number, ate: number) =>
    Array.from({ length: Math.max(0, ate - de) }, (_, i) => em(l, de + i)).join('')
  const apagar = (l: number, de: number, ate: number) => {
    for (let c = de; c < ate; c++) if (desenho[l]?.[c]) desenho[l][c] = ' '
  }

  // 1. Caixas: um "+" cujas quatro bordas fecham.
  const caixas: Caixa[] = []
  desenho.forEach((colunas, topo) =>
    colunas.forEach((_, esq) => {
      const caixa = acharCaixa(topo, esq)
      if (caixa) caixas.push(caixa)
    }),
  )
  function acharCaixa(topo: number, esq: number): Caixa | undefined {
    if (em(topo, esq) !== '+' || em(topo, esq + 1) !== '-') return
    for (let dir = esq + 2; dir < desenho[topo].length; dir++) {
      if (em(topo, dir) !== '+' || em(topo, dir - 1) !== '-') continue
      const borda = trecho(topo, esq + 1, dir)
      if (/\s{3}|\s[|:]|[|:]\s/.test(borda)) return
      for (let base = topo + 1; LATERAL.includes(em(base, esq)) && LATERAL.includes(em(base, dir)); base++) {
        const fecha = em(base, esq) === '+' && em(base, dir) === '+' && /^[-+|:v^]+$/.test(trecho(base, esq + 1, dir))
        if (fecha && base > topo + 1) {
          const titulo = SO_TRACO.test(borda) ? '' : borda.replace(/^[-+|:\s]+|[-+|:\s]+$/g, '')
          return { topo, esq, base, dir, titulo, grupo: false, id: '', nome: '' }
        }
      }
    }
  }

  const area = (k: Caixa) => (k.base - k.topo) * (k.dir - k.esq)
  const contem = (f: Caixa, d: Caixa) => f.topo < d.topo && f.base > d.base && f.esq < d.esq && f.dir > d.dir
  for (const k of caixas) {
    k.pai = caixas.filter((f) => contem(f, k)).sort((a, b) => area(a) - area(b))[0]
    if (k.pai) k.pai.grupo = true
  }

  const borda = new Map<string, Caixa>()
  for (const k of caixas) {
    for (let c = k.esq; c <= k.dir; c++) borda.set(chave(k.topo, c), k).set(chave(k.base, c), k)
    for (let l = k.topo; l <= k.base; l++) borda.set(chave(l, k.esq), k).set(chave(l, k.dir), k)
  }

  // 2. Texto das caixas: nome, "(tipo id)" e descrição. O miolo é apagado para não virar traço.
  for (const k of caixas) {
    if (k.grupo) lerGrupo(k)
    else lerCaixa(k)
  }
  function lerCaixa(k: Caixa) {
    const linhas = k.titulo ? [k.titulo] : []
    for (let l = k.topo + 1; l < k.base; l++) {
      const texto = trecho(l, k.esq + 1, k.dir).trim()
      if (texto) linhas.push(texto)
      apagar(l, k.esq + 1, k.dir)
    }
    const [nome, ...resto] = linhas
    if (!nome) return erro(k.topo, translate('blocos.diagrama.ascii.caixaVazia'))
    let tipo = 'servico'
    let id = idDoNome(nome)
    const marca = resto[0]?.match(/^\((\S+)(?:\s+(\S+))?\)$/)
    if (marca) {
      resto.shift()
      const [, primeiro, segundo] = marca
      if (segundo || TIPOS.includes(semAcento(primeiro) as Tipo)) tipo = primeiro
      else id = primeiro
      id = segundo ?? id
    }
    Object.assign(k, { id, nome })
    lido.nos.push({ id, nome, tipo, descricao: resto.join(' '), grupo: undefined, linha: k.topo + 1 })
  }
  function lerGrupo(k: Caixa) {
    if (!k.titulo) {
      // Nome escrito por dentro, na primeira linha livre acima das caixas.
      const primeira = Math.min(...caixas.filter((f) => f.pai === k).map((f) => f.topo))
      for (let l = k.topo + 1; l < primeira && !k.titulo; l++) {
        const texto = trecho(l, k.esq + 1, k.dir).trim()
        if (!texto || SO_TRACO.test(texto)) continue
        k.titulo = texto
        apagar(l, k.esq + 1, k.dir)
      }
    }
    if (!k.titulo) return erro(k.topo, translate('blocos.diagrama.ascii.grupoSemNome'))
    const marca = k.titulo.match(/^(.+?)\s*\((\S+)\)$/)
    k.nome = marca?.[1] ?? k.titulo
    k.id = marca?.[2] ?? idDoNome(k.nome)
    lido.grupos.push({ id: k.id, nome: k.nome, linha: k.topo + 1 })
  }
  const lidas = caixas.filter((k) => k.id)
  for (const k of lidas) {
    const item = [...lido.nos, ...lido.grupos].find((i) => i.id === k.id && i.linha === k.topo + 1)
    if (item) item.grupo = k.pai?.id
  }

  // 3. Rótulos: "--texto-->" no meio do traço, ou texto ao lado de um traço vertical.
  const rotulos = new Map<string, { texto: string; ordem: number }>()
  desenho.forEach((colunas, l) => {
    for (const { inicio, texto } of pedacosLivres(l)) {
      const noTraco = /([-.])( *)([^\s\-.+|<>:^][^|+]*?)( *)(?=-{2}|-[>+]|-$|\.{2}|\.[>+]|\.$|>)/g
      for (const m of texto.matchAll(noTraco)) {
        const de = inicio + m.index + 1
        const ate = inicio + m.index + m[0].length
        const rotulo = { texto: m[3], ordem: l * 1e4 + de }
        for (let c = de; c < ate; c++) {
          colunas[c] = m[1]
          rotulos.set(chave(l, c), rotulo)
        }
      }
    }
    for (const { inicio, texto } of pedacosLivres(l)) {
      const semTracos = texto.replace(/[^\s|]+/g, (p) => (SO_TRACO.test(p) ? ' '.repeat(p.length) : p)).replaceAll('|', ' ')
      for (const m of semTracos.matchAll(/\S+(?: \S+)*/g)) {
        const de = inicio + m.index
        const ate = de + m[0].length
        const vertical = [1, 2, 3].flatMap((d) => [de - d, ate - 1 + d])
        const perto = vertical.find((c) => '|:v^'.includes(em(l, c)) && !borda.has(chave(l, c)))
        apagar(l, de, ate)
        if (perto === undefined) erro(l, translate('blocos.diagrama.ascii.solto', { texto: m[0] }))
        else rotulos.set(chave(l, perto), { texto: m[0], ordem: l * 1e4 + de })
      }
    }
  })
  function pedacosLivres(l: number) {
    const pedacos: { inicio: number; texto: string }[] = []
    let atual: { inicio: number; texto: string } | undefined
    desenho[l].forEach((c, i) => {
      if (borda.has(chave(l, i))) atual = undefined
      else {
        if (!atual) pedacos.push((atual = { inicio: i, texto: '' }))
        atual.texto += c
      }
    })
    return pedacos
  }

  // 4. Ligações: sai de cada borda e segue o traço até as pontas de seta.
  const usados = new Set<string>()
  const continua = (l: number, c: number, r: Rumo) =>
    !borda.has(chave(l, c)) && (r.traco + r.ponta + '+').includes(em(l, c))

  function seguir(l0: number, c0: number, r0: Rumo) {
    const chegadas: Chegada[] = []
    const becos: [number, number][] = []
    const vistos = new Set<string>()
    const fila: { l: number; c: number; r: Rumo; caminho: string[] }[] = [{ l: l0, c: c0, r: r0, caminho: [] }]
    for (let passo = fila.shift(); passo; passo = fila.shift()) {
      const { l, c, r, caminho } = passo
      const aqui = chave(l, c)
      const estado = `${aqui},${RUMOS.indexOf(r)}`
      if (vistos.has(estado)) continue
      vistos.add(estado)

      const caixa = borda.get(aqui)
      if (caixa) {
        // Traço que atravessa a borda de um grupo continua do outro lado.
        if (caixa.grupo && continua(l + r.dl, c + r.dc, r)) fila.push({ l: l + r.dl, c: c + r.dc, r, caminho })
        else chegadas.push({ caixa, ponta: false, caminho })
        continue
      }
      const simbolo = em(l, c)
      const segue = [...caminho, aqui]
      if (simbolo === r.ponta) {
        usados.add(aqui)
        const alvo = borda.get(chave(l + r.dl, c + r.dc)) ?? (em(l + r.dl, c + r.dc) === ' ' ? borda.get(chave(l + 2 * r.dl, c + 2 * r.dc)) : undefined)
        if (alvo) chegadas.push({ caixa: alvo, ponta: true, caminho: segue })
        else becos.push([l, c])
      } else if (r.traco.includes(simbolo)) {
        usados.add(aqui)
        fila.push({ l: l + r.dl, c: c + r.dc, r, caminho: segue })
      } else if (simbolo === '+') {
        usados.add(aqui)
        const saidas = RUMOS.filter((n) => n !== oposto(r) && continua(l + n.dl, c + n.dc, n))
        if (!saidas.length) becos.push([l, c])
        for (const n of saidas) fila.push({ l: l + n.dl, c: c + n.dc, r: n, caminho: segue })
      } else if ('-.|:'.includes(simbolo) && continua(l + r.dl, c + r.dc, r)) {
        fila.push({ l: l + r.dl, c: c + r.dc, r, caminho })
      } else becos.push([l - r.dl, c - r.dc])
    }
    return { chegadas, becos }
  }

  const pontasDeSaida: { l: number; c: number; r: Rumo; caixa: Caixa }[] = []
  for (const k of lidas)
    for (const { l, c, r } of contornos(k)) {
      const [fl, fc] = [l + r.dl, c + r.dc]
      if (borda.has(chave(fl, fc))) continue
      // Traço que só atravessa a borda do grupo não começa nele.
      if (k.grupo && (r.traco + r.ponta + oposto(r).ponta + '+').includes(em(l - r.dl, c - r.dc))) continue
      if (em(fl, fc) === oposto(r).ponta) {
        pontasDeSaida.push({ l: fl, c: fc, r, caixa: k })
        continue
      }
      const folga = em(fl, fc) === ' ' ? 1 : 0
      const [il, ic] = [fl + folga * r.dl, fc + folga * r.dc]
      if (borda.has(chave(il, ic)) || !r.traco.includes(em(il, ic))) continue

      const { chegadas, becos } = seguir(il, ic, r)
      const pontas = chegadas.filter((x) => x.ponta)
      if (becos.length)
        erro(becos[0][0], translate('blocos.diagrama.ascii.meio', { nome: k.nome, coluna: becos[0][1] + 1 }))
      else if (!pontas.length) erro(il, translate('blocos.diagrama.ascii.semPonta', { nome: k.nome }))
      else if (pontas.length > 1 && pontas.length < chegadas.length)
        erro(il, translate('blocos.diagrama.ascii.junta', { nome: k.nome }))
      else
        for (const { caixa, caminho } of pontas) {
          const textos = [...new Set(caminho.map((x) => rotulos.get(x)))].filter((x) => x !== undefined)
          lido.ligacoes.push({
            de: k.id,
            para: caixa.id,
            rotulo: textos.sort((a, b) => a.ordem - b.ordem).map((x) => x.texto).join(' '),
            tracejada: caminho.some((x) => '.:'.includes(em(...(x.split(',').map(Number) as [number, number])))) || undefined,
            linha: il + 1,
          })
        }
    }
  function contornos(k: Caixa) {
    const lados: { l: number; c: number; r: Rumo }[] = []
    for (let l = k.topo + 1; l < k.base; l++) lados.push({ l, c: k.dir, r: DIREITA }, { l, c: k.esq, r: ESQUERDA })
    for (let c = k.esq + 1; c < k.dir; c++) lados.push({ l: k.base, c, r: BAIXO }, { l: k.topo, c, r: CIMA })
    return lados
  }

  // 5. O que sobrou no desenho sem explicação vira erro, nunca silêncio.
  const quebradas = desenho.flatMap((colunas, l) =>
    colunas.flatMap((_, c) => (caixaQuebrada(l, c) ? [{ l, c }] : [])),
  )
  function caixaQuebrada(l: number, c: number) {
    const livre = !borda.has(chave(l, c)) && !usados.has(chave(l, c))
    return livre && em(l, c) === '+' && em(l, c + 1) === '-' && !'-.'.includes(em(l, c - 1)) && !'|:'.includes(em(l - 1, c))
  }
  if (quebradas.length) {
    // A caixa aberta derruba texto e setas em volta: só ela interessa agora.
    lido.erros = []
    for (const { l, c } of quebradas) erro(...explicarQuebra(l, c))
    return montar(lido)
  }
  function explicarQuebra(topo: number, esq: number): [number, string] {
    let dir = esq + 1
    while (dir < desenho[topo].length && !(em(topo, dir) === '+' && em(topo, dir - 1) === '-')) dir++
    if (em(topo, dir) !== '+') return [topo, translate('blocos.diagrama.ascii.bordaCima')]
    const linha = topo + 1
    for (let l = topo + 1; l < desenho.length; l++) {
      const falta = [esq, dir].find((c) => !LATERAL.includes(em(l, c)))
      if (falta !== undefined)
        return [l, translate(falta === esq ? 'blocos.diagrama.ascii.lateralEsquerda' : 'blocos.diagrama.ascii.lateralDireita', { linha, coluna: falta + 1 })]
      if (em(l, esq) === '+' || em(l, dir) === '+')
        return [l, translate('blocos.diagrama.ascii.bordaBaixo', { linha, de: esq + 1, ate: dir + 1 })]
    }
    return [topo, translate('blocos.diagrama.ascii.naoFecha')]
  }

  if (!lido.erros.length) {
    for (const { l, c, r, caixa } of pontasDeSaida)
      if (!usados.has(chave(l, c))) {
        erro(l, translate('blocos.diagrama.ascii.duasPontas', { nome: caixa.nome }))
        usados.add(chave(l, c))
        seguir(l + r.dl, c + r.dc, r)
      }
    desenho.forEach((colunas, l) => {
      const solto = colunas.findIndex((x, c) => x !== ' ' && !borda.has(chave(l, c)) && !usados.has(chave(l, c)))
      if (solto >= 0 && !lido.erros.some((e) => Math.abs(e.linha - l - 1) <= 1))
        erro(l, translate('blocos.diagrama.ascii.tracoSolto', { coluna: solto + 1 }))
    })
  }
  return montar(lido)
}

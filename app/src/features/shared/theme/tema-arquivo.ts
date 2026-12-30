/**
 * O arquivo de tema que qualquer pessoa escreve e compartilha (`docs/guias/GUIA-TEMAS.md`): nome, base e cores, sem CSS
 * nem código. Só sai daqui `#rrggbb` em chave conhecida; o resto é ignorado e vira aviso na tela. As chaves são o
 * contrato público: o nome das variáveis do app pode mudar sem quebrar o tema de ninguém.
 */
export const TEMA_FORMATO = 'felixo-theme'
export const TEMA_VERSAO = 1
export const TEMA_BYTES_MAXIMO = 16 * 1024
export const TEMA_NOME_MAXIMO = 40
export const TEMA_AUTOR_MAXIMO = 60

export const CORES_DO_TEMA = [
  'background',
  'surface',
  'elevated',
  'border',
  'text',
  'mutedText',
  'accent',
  'onAccent',
  'info',
  'success',
  'warning',
  'error',
] as const

export const CORES_ANSI = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
] as const

export const CORES_DO_TERMINAL = ['background', 'text', 'cursor', 'selection', ...CORES_ANSI] as const

export type CorDoTema = (typeof CORES_DO_TEMA)[number]
export type CorAnsi = (typeof CORES_ANSI)[number]
export type CorDoTerminal = (typeof CORES_DO_TERMINAL)[number]

export type Tema = {
  format: typeof TEMA_FORMATO
  version: typeof TEMA_VERSAO
  name: string
  author: string
  base: 'dark' | 'light'
  colors: Partial<Record<CorDoTema, string>>
  terminal: Partial<Record<CorDoTerminal, string>>
}

/** Por que o arquivo foi recusado inteiro. */
export type ErroDoTema = 'grande' | 'json' | 'formato' | 'versao' | 'nome' | 'base' | 'semCores'

/** O que foi deixado de fora: chave que o app não conhece, cor que não é `#rrggbb`, texto cortado. */
export type AvisoDoTema = { tipo: 'desconhecida' | 'invalida' | 'cortado'; onde: string }

export type LeituraDoTema = { ok: true; tema: Tema; avisos: AvisoDoTema[] } | { ok: false; erro: ErroDoTema }

const COR = /^#[0-9a-f]{6}$/i
const CHAVES_DA_RAIZ = ['format', 'version', 'name', 'author', 'base', 'colors', 'terminal']

const objeto = (valor: unknown): Record<string, unknown> =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor) ? (valor as Record<string, unknown>) : {}

/** Uma linha só, sem caractere de controle nem de direção de texto (que trocariam a ordem do que está em volta). */
const texto = (valor: unknown) =>
  typeof valor === 'string' ? valor.replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim() : ''

function lerCores<Chave extends string>(valor: unknown, conhecidas: readonly Chave[], prefixo: string, avisos: AvisoDoTema[]) {
  const cores: Partial<Record<Chave, string>> = {}
  for (const [chave, cor] of Object.entries(objeto(valor))) {
    const onde = `${prefixo}.${texto(chave).slice(0, TEMA_NOME_MAXIMO)}`
    if (!(conhecidas as readonly string[]).includes(chave)) avisos.push({ tipo: 'desconhecida', onde })
    else if (typeof cor !== 'string' || !COR.test(cor)) avisos.push({ tipo: 'invalida', onde })
    else cores[chave as Chave] = cor.toLowerCase()
  }
  return cores
}

/** Confere um tema já lido do JSON: do arquivo que a pessoa escolheu e também do que está gravado no computador. */
export function conferirTema(bruto: unknown): LeituraDoTema {
  const dados = objeto(bruto)
  if (dados.format !== TEMA_FORMATO) return { ok: false, erro: 'formato' }
  if (dados.version !== TEMA_VERSAO) return { ok: false, erro: 'versao' }
  if (dados.base !== 'dark' && dados.base !== 'light') return { ok: false, erro: 'base' }
  const nome = texto(dados.name)
  if (!nome) return { ok: false, erro: 'nome' }

  const avisos: AvisoDoTema[] = []
  const cortar = (valor: string, maximo: number, onde: string) => {
    if (valor.length <= maximo) return valor
    avisos.push({ tipo: 'cortado', onde })
    return valor.slice(0, maximo).trim()
  }
  const tema: Tema = {
    format: TEMA_FORMATO,
    version: TEMA_VERSAO,
    name: cortar(nome, TEMA_NOME_MAXIMO, 'name'),
    author: cortar(texto(dados.author), TEMA_AUTOR_MAXIMO, 'author'),
    base: dados.base,
    colors: lerCores(dados.colors, CORES_DO_TEMA, 'colors', avisos),
    terminal: lerCores(dados.terminal, CORES_DO_TERMINAL, 'terminal', avisos),
  }
  for (const chave of Object.keys(dados)) {
    if (!CHAVES_DA_RAIZ.includes(chave)) avisos.push({ tipo: 'desconhecida', onde: texto(chave).slice(0, TEMA_NOME_MAXIMO) })
  }
  if (Object.keys(tema.colors).length + Object.keys(tema.terminal).length === 0) return { ok: false, erro: 'semCores' }
  return { ok: true, tema, avisos }
}

/** Lê o texto do arquivo escolhido. */
export function lerArquivoDeTema(conteudo: string): LeituraDoTema {
  if (new Blob([conteudo]).size > TEMA_BYTES_MAXIMO) return { ok: false, erro: 'grande' }
  try {
    return conferirTema(JSON.parse(conteudo.replace(/^\uFEFF/, '')))
  } catch {
    return { ok: false, erro: 'json' }
  }
}

export const escreverArquivoDeTema = (tema: Tema) => `${JSON.stringify(tema, null, 2)}\n`

/** Nome de arquivo seguro nos três sistemas, a partir do nome do tema. */
export const nomeDoArquivoDeTema = (nome: string) =>
  `${nome.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'tema'}.felixo-theme.json`

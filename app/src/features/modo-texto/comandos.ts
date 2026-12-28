// O que a pessoa digita no modo texto → o que fazer. Puro, em português e em inglês, sem ligar
// para acento nem maiúscula. O texto livre (nome, mensagem) chega como foi digitado.

export type Tela = 'inicio' | 'agentes' | 'blocos' | 'projetos' | 'contas' | 'config' | 'uso' | 'ajuda'

export type AcaoAgente =
  | 'ver'
  | 'abrir'
  | 'conversar'
  | 'configurar'
  | 'renomear'
  | 'dizer'
  | 'reiniciar'
  | 'parar'
  | 'remover'
  | 'esquecer'

export type AcaoBloco = 'ver' | 'renomear' | 'escrever' | 'remover'

export type Comando =
  | { tipo: 'vazio' }
  | { tipo: 'tela'; tela: Tela }
  | { tipo: 'agente-novo' }
  | { tipo: 'agente'; numero: number; acao: AcaoAgente; texto: string }
  | { tipo: 'bloco'; numero: number; acao: AcaoBloco; texto: string }
  | { tipo: 'nota-nova'; texto: string }
  | { tipo: 'projeto-novo' }
  | { tipo: 'projeto-remover'; numero: number }
  | { tipo: 'conta-nova'; provedor: string; nome: string }
  | { tipo: 'conta'; numero: number; acao: 'renomear' | 'remover'; texto: string }
  | { tipo: 'config'; alvo: string; valor: string }
  | { tipo: 'config-completas' }
  | { tipo: 'grafico' }
  /** Quem estava no meio do trabalho quando o app fechou: mandar seguir, ou esquecer o aviso. */
  | { tipo: 'continuar' }
  | { tipo: 'dispensar' }
  | { tipo: 'limpar' }
  /** Comando conhecido sem o número do item. */
  | { tipo: 'falta-numero'; objeto: string }
  | { tipo: 'desconhecido'; texto: string }

export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
}

const TELAS: Record<string, Tela> = {
  inicio: 'inicio', home: 'inicio', status: 'inicio', tudo: 'inicio', all: 'inicio',
  agentes: 'agentes', agents: 'agentes', ls: 'agentes',
  blocos: 'blocos', blocks: 'blocos',
  projetos: 'projetos', projects: 'projetos',
  contas: 'contas', accounts: 'contas',
  config: 'config', configuracoes: 'config', settings: 'config',
  uso: 'uso', limites: 'uso', consumo: 'uso', usage: 'uso', limits: 'uso',
  ajuda: 'ajuda', help: 'ajuda', '?': 'ajuda',
}

const ACOES_AGENTE: Record<string, AcaoAgente> = {
  ver: 'ver', detalhes: 'ver', show: 'ver', details: 'ver',
  abrir: 'abrir', open: 'abrir', terminal: 'abrir',
  conversar: 'conversar', conversa: 'conversar', chat: 'conversar', talk: 'conversar',
  configurar: 'configurar', config: 'configurar', configure: 'configurar',
  renomear: 'renomear', nome: 'renomear', rename: 'renomear',
  dizer: 'dizer', say: 'dizer', enviar: 'dizer', send: 'dizer',
  reiniciar: 'reiniciar', restart: 'reiniciar',
  parar: 'parar', fechar: 'parar', stop: 'parar', close: 'parar',
  remover: 'remover', excluir: 'remover', apagar: 'remover', remove: 'remover', delete: 'remover',
  esquecer: 'esquecer', forget: 'esquecer',
}

const ACOES_BLOCO: Record<string, AcaoBloco> = {
  ver: 'ver', abrir: 'ver', show: 'ver', open: 'ver',
  renomear: 'renomear', nome: 'renomear', rename: 'renomear',
  escrever: 'escrever', write: 'escrever',
  remover: 'remover', excluir: 'remover', apagar: 'remover', remove: 'remover', delete: 'remover',
}

const NOVO = new Set(['novo', 'nova', 'new', 'criar', 'create', 'adicionar', 'add'])
const REMOVER = new Set(['remover', 'excluir', 'apagar', 'remove', 'delete'])
const AGENTE = new Set(['agente', 'agent', 'a'])
const BLOCO = new Set(['bloco', 'block', 'b'])
const PROJETO = new Set(['projeto', 'project'])
const CONTA = new Set(['conta', 'account'])
const NOTA = new Set(['nota', 'note'])

/** `#2` e `2` são o mesmo número. */
export function lerNumero(palavra: string | undefined): number | null {
  const achado = /^#?(\d{1,4})$/.exec(palavra ?? '')
  return achado ? Number(achado[1]) : null
}

/** Tira as `n` primeiras palavras e devolve o resto como foi digitado. */
function depoisDe(linha: string, n: number): string {
  let resto = linha.trim()
  for (let i = 0; i < n; i += 1) resto = resto.replace(/^\S+\s*/, '')
  return resto.trim()
}

export function lerComando(linha: string): Comando {
  const texto = linha.trim()
  if (!texto) return { tipo: 'vazio' }
  const [primeira, segunda, terceira] = normalizar(texto).split(/\s+/)
  const desconhecido: Comando = { tipo: 'desconhecido', texto }
  const numero = lerNumero(segunda)

  if (['grafico', 'graphic', 'canvas', 'gui'].includes(primeira)) return { tipo: 'grafico' }
  if (primeira === 'modo' || primeira === 'mode') return segunda && /^(grafico|graphic|canvas)$/.test(segunda) ? { tipo: 'grafico' } : desconhecido
  if (primeira === 'limpar' || primeira === 'clear') return { tipo: 'limpar' }

  if (/^(continuar|retomar|continue|resume)$/.test(primeira) && !segunda) return { tipo: 'continuar' }
  if (/^(dispensar|dismiss)$/.test(primeira) && !segunda) return { tipo: 'dispensar' }

  // Só o número: conversar com aquele agente.
  const sozinho = lerNumero(primeira)
  if (sozinho !== null && !segunda) return { tipo: 'agente', numero: sozinho, acao: 'conversar', texto: '' }

  // `agente novo` e `novo agente` valem igual.
  if ((AGENTE.has(primeira) && NOVO.has(segunda)) || (NOVO.has(primeira) && (!segunda || AGENTE.has(segunda)))) return { tipo: 'agente-novo' }
  if (AGENTE.has(primeira)) {
    if (numero === null) return { tipo: 'falta-numero', objeto: 'agente' }
    if (!terceira) return { tipo: 'agente', numero, acao: 'ver', texto: '' }
    const acao = ACOES_AGENTE[terceira]
    return acao ? { tipo: 'agente', numero, acao, texto: depoisDe(texto, 3) } : desconhecido
  }

  if (NOTA.has(primeira) && NOVO.has(segunda)) return { tipo: 'nota-nova', texto: depoisDe(texto, 2) }
  if (BLOCO.has(primeira)) {
    if (numero === null) return { tipo: 'falta-numero', objeto: 'bloco' }
    if (!terceira) return { tipo: 'bloco', numero, acao: 'ver', texto: '' }
    const acao = ACOES_BLOCO[terceira]
    return acao ? { tipo: 'bloco', numero, acao, texto: depoisDe(texto, 3) } : desconhecido
  }

  if (PROJETO.has(primeira)) {
    if (NOVO.has(segunda)) return { tipo: 'projeto-novo' }
    if (numero === null) return { tipo: 'falta-numero', objeto: 'projeto' }
    return REMOVER.has(terceira) ? { tipo: 'projeto-remover', numero } : desconhecido
  }

  if (CONTA.has(primeira)) {
    if (NOVO.has(segunda)) return { tipo: 'conta-nova', provedor: terceira ?? '', nome: depoisDe(texto, 3) }
    if (numero === null) return { tipo: 'falta-numero', objeto: 'conta' }
    if (REMOVER.has(terceira)) return { tipo: 'conta', numero, acao: 'remover', texto: '' }
    return ACOES_AGENTE[terceira] === 'renomear' ? { tipo: 'conta', numero, acao: 'renomear', texto: depoisDe(texto, 3) } : desconhecido
  }

  if (TELAS[primeira] === 'config' && segunda) {
    if (/^(completas?|full|all)$/.test(segunda)) return { tipo: 'config-completas' }
    return { tipo: 'config', alvo: segunda, valor: depoisDe(texto, 2) }
  }
  if (TELAS[primeira] && !segunda) return { tipo: 'tela', tela: TELAS[primeira] }

  // Verbo primeiro, sobre um agente: `abrir 2`, `remover #3`.
  const acao = ACOES_AGENTE[primeira]
  if (acao) return numero === null ? { tipo: 'falta-numero', objeto: 'agente' } : { tipo: 'agente', numero, acao, texto: depoisDe(texto, 2) }
  return desconhecido
}

const SIM = new Set(['s', 'sim', 'y', 'yes'])

/** Confirmação: só um "sim" escrito vale; Enter sozinho não confirma. */
export function confirmou(resposta: string): boolean {
  return SIM.has(normalizar(resposta))
}

/** Opção pelo número da lista ou pelo texto (igual, ou o único que começa assim). `null` = nenhuma. */
export function escolherOpcao(resposta: string, rotulos: readonly string[], valores: readonly string[] = []): number | null {
  const pedido = normalizar(resposta)
  if (!pedido) return null
  const numero = lerNumero(pedido)
  if (numero !== null) return numero >= 1 && numero <= rotulos.length ? numero - 1 : null
  const nomes = rotulos.map(normalizar)
  const ids = valores.map(normalizar)
  const igual = nomes.findIndex((nome, i) => nome === pedido || (ids[i] !== '' && ids[i] === pedido))
  if (igual >= 0) return igual
  const parecidos = nomes.flatMap((nome, i) => (nome.startsWith(pedido) || ids[i]?.startsWith(pedido) ? [i] : []))
  return parecidos.length === 1 ? parecidos[0] : null
}

import { translate } from '../../i18n/i18n-store'
/**
 * Formulário do cadastro de MCPs, puro para ter teste: o que a pessoa digita
 * vira a definição que o registro do processo principal valida e guarda. O
 * valor de um segredo viaja à parte e nunca volta para a tela.
 */

export type McpTransport = 'stdio' | 'http'

/** O que o registro devolve: a definição e só os NOMES dos segredos guardados. */
export type McpServer = {
  id: string
  nome: string
  origem: string
  transporte: McpTransport
  comando?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  cabecalhos?: Record<string, string>
  /** Conferência além do `initialize`, do catálogo ou do formulário. */
  saude?: { tipo: 'ferramenta' | 'dependencia'; ferramenta?: string; url?: string; ajuda?: string }
  segredos: string[]
  segredosConfigurados: string[]
  execucao: string
  ferramentasQueAgemFora: string[]
  /** Agentes que não recebem este servidor porque não conseguem entrar nele. */
  agentesSemSuporte?: string[]
  versao: string
  emTodoAgente: boolean
  /** Regras aceitas ao instalar; quem tem aceite não vai a todo agente. */
  aceite?: { versao: number; em: string }
  /** Também gravado na configuração de cada CLI do login do sistema (segredos em texto lá). */
  gravarNasClis: boolean
}

/** Estado de um MCP em cada CLI do login do sistema, devolvido pelo processo principal. */
export type McpCliStatus = Record<string, Record<string, string>>

/** MCP achado nas configurações das CLIs; os segredos vêm só pelo nome. */
export type McpExisting = {
  chave: string
  id: string
  nome: string
  transporte: McpTransport
  destino: string
  locais: string[]
  variantes: number
  segredos: string[]
  semValor: string[]
  jaCadastrado: boolean
  impedimento: string | null
}

const CLI_NAMES: Record<string, string> = { claude: 'Claude', codex: 'Codex', gemini: 'Gemini' }
const CLI_PROBLEMS: Record<string, string> = {
  get 'ja-existe'() { return translate('mcp.cli.jaExiste') },
  get 'da-pessoa'() { return translate('mcp.cli.daPessoa') },
  get 'removido-na-cli'() { return translate('mcp.cli.removido') },
  get ilegivel() { return translate('mcp.cli.ilegivel') },
  get 'tem-comentarios'() { return translate('mcp.cli.comentarios') },
  get 'falta-segredo'() { return translate('mcp.cli.faltaSegredo') },
  get erro() { return translate('mcp.cli.erro') },
}

/** "Nas CLIs: Claude e Codex · Gemini: há um seu com o mesmo nome"; null se não há o que dizer. */
export function describeCliStatus(status: Record<string, string> | undefined): string | null {
  const entries = Object.entries(status ?? {})
  const written = entries.filter(([, state]) => state === 'gravado').map(([cli]) => CLI_NAMES[cli] ?? cli)
  const parts = [
    written.length > 0 ? translate('mcp.cli.gravado', { lista: written.join(translate('mcp.e')) }) : '',
    ...entries.filter(([, state]) => CLI_PROBLEMS[state]).map(([cli, state]) => `${CLI_NAMES[cli] ?? cli}: ${CLI_PROBLEMS[state]}`),
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : null
}

export type McpServerInput = Partial<Omit<McpServer, 'segredosConfigurados'>> & {
  id: string
  transporte: McpTransport
}

export type McpSecretRow = { nome: string; valor: string; guardado: boolean }

export type McpForm = {
  id: string
  nome: string
  transporte: McpTransport
  comando: string
  /** Um argumento por linha. */
  args: string
  /** `NOME=valor` por linha. */
  env: string
  url: string
  /** `Nome: valor` por linha. */
  cabecalhos: string
  /** Endereço que também precisa responder para o MCP estar pronto. */
  dependencia: string
  segredos: McpSecretRow[]
  emTodoAgente: boolean
  gravarNasClis: boolean
  /** Preservados ao editar um MCP que veio do catálogo. */
  original?: McpServer
}

export function emptyMcpForm(): McpForm {
  return {
    id: '',
    nome: '',
    transporte: 'stdio',
    comando: '',
    args: '',
    env: '',
    url: '',
    cabecalhos: '',
    dependencia: '',
    segredos: [],
    emTodoAgente: false,
    gravarNasClis: false,
  }
}

export function formFromServer(server: McpServer): McpForm {
  const linhas = (mapa: Record<string, string> | undefined, separador: string) =>
    Object.entries(mapa ?? {})
      .map(([chave, valor]) => `${chave}${separador}${valor}`)
      .join('\n')
  return {
    id: server.id,
    nome: server.nome,
    transporte: server.transporte,
    comando: server.comando ?? '',
    args: (server.args ?? []).join('\n'),
    env: linhas(server.env, '='),
    url: server.url ?? '',
    cabecalhos: linhas(server.cabecalhos, ': '),
    dependencia: server.saude?.url ?? '',
    segredos: server.segredos.map((nome) => ({ nome, valor: '', guardado: server.segredosConfigurados.includes(nome) })),
    emTodoAgente: server.emTodoAgente,
    gravarNasClis: server.gravarNasClis,
    original: server,
  }
}

/** Id aceito pelo registro, a partir do nome: minúsculo, sem acento, com hífen. */
export function mcpIdFromName(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
}

export type McpFormResult =
  | { ok: true; server: McpServerInput; secrets: Record<string, string> }
  | { ok: false; message: string }

export function readMcpForm(form: McpForm): McpFormResult {
  const id = form.id.trim() || mcpIdFromName(form.nome)
  if (!id) return { ok: false, message: translate('mcp.erro.semNome') }

  const segredos = form.segredos.filter((linha) => linha.nome.trim())
  const nomes = segredos.map((linha) => linha.nome.trim())
  if (new Set(nomes).size !== nomes.length) return { ok: false, message: translate('mcp.erro.segredoRepetido') }
  // Campo vazio mantém o valor guardado: só vai o que foi digitado.
  const secrets = Object.fromEntries(
    segredos.filter((linha) => linha.valor !== '').map((linha) => [linha.nome.trim(), linha.valor]),
  )

  const base = {
    ...(form.original
      ? {
          origem: form.original.origem,
          versao: form.original.versao,
          execucao: form.original.transporte === form.transporte ? form.original.execucao : undefined,
          ferramentasQueAgemFora: form.original.ferramentasQueAgemFora,
          saude: form.original.saude,
        }
      : {}),
    id,
    nome: form.nome.trim() || id,
    transporte: form.transporte,
    segredos: nomes,
    emTodoAgente: form.emTodoAgente,
    gravarNasClis: form.gravarNasClis,
  }

  if (form.transporte === 'stdio') {
    if (!form.comando.trim()) return { ok: false, message: translate('mcp.erro.comando') }
    const env = readPairs(form.env, '=')
    if (!env) return { ok: false, message: translate('mcp.erro.variavel') }
    return { ok: true, secrets, server: { ...base, comando: form.comando.trim(), args: lines(form.args), env } }
  }

  if (!/^https?:\/\/\S+$/i.test(form.url.trim())) {
    return { ok: false, message: translate('mcp.erro.endereco') }
  }
  const cabecalhos = readPairs(form.cabecalhos, ':')
  if (!cabecalhos) return { ok: false, message: translate('mcp.erro.cabecalho') }
  const dependencia = form.dependencia.trim()
  if (dependencia && !/^https?:\/\/\S+$/i.test(dependencia)) {
    return { ok: false, message: translate('mcp.erro.enderecoExtra') }
  }
  const server: McpServerInput = { ...base, url: form.url.trim(), cabecalhos }
  // A dependência vem do campo; a ajuda escrita no catálogo só vale para o mesmo endereço.
  const anterior = server.saude
  if (dependencia) server.saude = { ...(anterior?.url === dependencia ? anterior : {}), tipo: 'dependencia', url: dependencia }
  else if (anterior?.tipo === 'dependencia') delete server.saude
  const comando = form.comando.trim()
  if (!comando) {
    if (server.execucao === 'compartilhado' && form.original?.comando) server.execucao = 'remoto'
    return { ok: true, secrets, server }
  }
  if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i.test(form.url.trim())) {
    return { ok: false, message: translate('mcp.erro.soLocal') }
  }
  const env = readPairs(form.env, '=')
  if (!env) return { ok: false, message: translate('mcp.erro.variavel') }
  return { ok: true, secrets, server: { ...server, execucao: 'compartilhado', comando, args: lines(form.args), env } }
}

function lines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

function readPairs(text: string, separator: string): Record<string, string> | null {
  const pairs: [string, string][] = []
  for (const line of lines(text)) {
    const cut = line.indexOf(separator)
    if (cut <= 0) return null
    pairs.push([line.slice(0, cut).trim(), line.slice(cut + 1).trim()])
  }
  return Object.fromEntries(pairs)
}

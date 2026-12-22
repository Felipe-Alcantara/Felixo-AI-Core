import {
  PRESET_CONTEXT_MAX,
  PRESET_NAME_MAX,
  PRESET_SKILLS_MAX,
  normalizePreset,
  type AgentPreset,
  type PortablePreset,
} from './agent-preset'
import { PRESET_PROMPTS_MAX } from './agent-preset-v2'
import { AGENT_FOLDERS_MAX, type AgentFolderMode } from './agent-folders'

/**
 * Módulo de agente, formato `felixo-module` v1 (`docs/projeto/MODULOS.md`, seção 3): um arquivo
 * `.fxmodule` com presets, time, prompts, MCPs, requisitos, custo e permissões. Como em
 * `agent-preset`, aqui é só o formato. O arquivo é dado de outra pessoa e orienta agentes com acesso
 * a arquivos: o que foge da regra é recusado com o motivo, nunca consertado em silêncio.
 */

export const AGENT_MODULE_FORMAT = 'felixo-module'
export const AGENT_MODULE_VERSION = 1
export const MODULE_PRESETS_MAX = 20
export const MODULE_AREAS = ['programacao', 'produtividade', 'criativo', 'social', 'sistemas', 'escritorio', 'video', 'audio-live'] as const
export const MODULE_ROLES = ['agente', 'coordenador', 'produtor', 'checador'] as const
const SYSTEMS = ['windows', 'linux', 'macos']
const LIST_MAX = 30
const ITEM_MAX = 200

// shortcut: só os identificadores SPDX mais comuns (e `LicenseRef-`); acrescente quando um módulo pedir outro.
const SPDX_IDS = new Set(
  ('MIT MIT-0 Apache-2.0 BSD-2-Clause BSD-3-Clause 0BSD ISC MPL-2.0 EPL-2.0 EUPL-1.2 BSL-1.0 Unlicense Zlib ' +
    'LGPL-2.1-only LGPL-2.1-or-later LGPL-3.0-only LGPL-3.0-or-later GPL-2.0-only GPL-2.0-or-later ' +
    'GPL-3.0-only GPL-3.0-or-later AGPL-3.0-only AGPL-3.0-or-later BUSL-1.1 Elastic-2.0 ' +
    'CC0-1.0 CC-BY-4.0 CC-BY-SA-4.0 CC-BY-NC-4.0 CC-BY-NC-SA-4.0').split(' '),
)

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/ // o mesmo id do registro de MCP
const SECRET_NAME = /^[A-Za-z0-9_-]{1,80}$/ // o mesmo nome de segredo do registro de MCP
const SEMVER = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/
/** Unidade do Windows, caminho de rede, pasta de usuário, `file://` ou o texto inteiro sendo um caminho absoluto. */
const MACHINE_PATH =
  /(?<![A-Za-z0-9])[A-Za-z]:(?:\\|\/(?!\/))|\\\\[\w.$-]+\\[\w.$-]|(?<![\w.:~/-])\/(?:home|Users|root)\/|\bfile:\/\/|^\s*[/\\]\S*\s*$/
/** Formatos de token que se reconhecem sozinhos (os de `electron/services/secret-redaction.cjs`, sem os rótulos). */
const SECRET_VALUE =
  /\b(?:sk-[A-Za-z0-9_-]{16,}|(?:gh[pousr]_|github_pat_|glpat-)[A-Za-z0-9_-]{12,}|npm_[A-Za-z0-9]{30,}|xox[abprs]-[A-Za-z0-9-]{10,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|ya29\.[A-Za-z0-9_-]{20,}|(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._~+/-]{16,})|-----BEGIN [A-Z ]{0,40}PRIVATE KEY|:\/\/[^/?#\s:@]+:[^/?#\s@]+@/
const SECRET_KEY = /^(?:api[-_]?key|(?:access|auth|refresh)?[-_]?token|secret|password|senha)$/i
const MACHINE_FIELDS = new Set(['cwd', 'pastas', 'githubSessionChoice'])

export type ModuleRole = (typeof MODULE_ROLES)[number]
export type ModulePreset = PortablePreset & { role: ModuleRole }

export type AgentModule = {
  format: typeof AGENT_MODULE_FORMAT
  version: typeof AGENT_MODULE_VERSION
  id: string
  name: string
  description: string
  areas: string[]
  moduleVersion: string
  minAppVersion: string
  author: string
  license: string
  /** Obrigatórios só no catálogo, que ainda não existe: aqui são guardados sem conferência. */
  publisher?: string
  signature?: string
  presets: ModulePreset[]
  team?: { links: [number, number][] }
  prompts: string[]
  mcpServers: { id: string; required: boolean }[]
  requirements: {
    clis: string[]
    tools: string[]
    accounts: string[]
    keys: { name: string; purpose: string }[]
    systems: string[]
  }
  cost: { text: string; paidServices: string[] }
  permissions: { writesTo: string[]; folders: AgentFolderMode[]; yolo: false }
  template?: Record<string, unknown>
}

/** O que existe neste app: um módulo só cita skill e prompt daqui. */
export type ModuleCatalog = { skillIds: ReadonlySet<string>; promptIds: ReadonlySet<string> }

export type ParseModuleResult = { ok: true; module: AgentModule } | { ok: false; message: string }

type Raw = Record<string, unknown>

class Refusal extends Error {}
function refuse(message: string): never {
  throw new Refusal(message)
}

const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)

function object(value: unknown, what: string): Raw {
  return isObject(value) ? value : refuse(`${what}: falta ou não é um objeto.`)
}

function text(value: unknown, what: string, max = ITEM_MAX): string {
  if (typeof value !== 'string' || !value.trim()) refuse(`${what}: falta o texto.`)
  if (value.trim().length > max) refuse(`${what}: passa de ${max} caracteres.`)
  return value.trim()
}

function array(value: unknown, what: string, max = LIST_MAX): unknown[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > max) refuse(`${what}: precisa ser uma lista com até ${max} itens.`)
  return value
}

function textList(value: unknown, what: string, max = LIST_MAX): string[] {
  return array(value, what, max).map((item) => text(item, what))
}

function folderModes(value: unknown, what: string): AgentFolderMode[] {
  return array(value, what, AGENT_FOLDERS_MAX).map((mode) =>
    mode === 'leitura' || mode === 'escrita' ? mode : refuse(`${what}: a pasta quem escolhe é você; o arquivo só diz "leitura" ou "escrita".`),
  )
}

/** Nenhum campo do arquivo, conhecido ou não, leva pasta desta ou de outra máquina, nem valor de segredo. */
function refuseMachineData(value: unknown, field: string): void {
  if (typeof value === 'string') {
    if (MACHINE_PATH.test(value)) refuse(`"${field}" tem um caminho de máquina. Módulo não leva pasta: quem escolhe é você.`)
    if (SECRET_VALUE.test(value)) refuse(`"${field}" parece conter uma chave ou senha. Módulo só diz o nome da credencial.`)
    return
  }
  if (typeof value !== 'object' || value === null) return
  for (const [key, item] of Object.entries(value)) {
    const name = field ? `${field}.${key}` : key
    if (MACHINE_FIELDS.has(key)) refuse(`O campo "${name}" não é aceito: módulo não leva pasta nem sessão desta máquina.`)
    if (SECRET_KEY.test(key) && typeof item === 'string' && item) refuse(`O campo "${name}" não é aceito: módulo não leva chave nem senha.`)
    // A assinatura é base64 e não é texto para ninguém: pode começar com "/" sem ser pasta.
    if (name !== 'signature') refuseMachineData(item, name)
  }
}

function isOlder(current: string, minimum: string): boolean {
  const have = SEMVER.exec(current)
  const need = SEMVER.exec(minimum)
  if (!have || !need) return false
  for (let part = 1; part <= 3; part += 1) {
    const difference = Number(have[part]) - Number(need[part])
    if (difference) return difference < 0
  }
  return false
}

function parsePreset(value: unknown, index: number, catalog: ModuleCatalog, missing: Set<string>): ModulePreset {
  const what = `Preset ${index + 1}`
  const raw = object(value, what)
  if ('id' in raw || 'native' in raw) refuse(`${what}: preset de módulo não leva "id" nem "native".`)
  const role = MODULE_ROLES.find((item) => item === raw.role) ?? refuse(`${what}: "role" precisa ser ${MODULE_ROLES.join(', ')}.`)
  if (raw.yolo !== undefined && raw.yolo !== false) refuse(`${what} pede Yolo (acesso total). Módulo não liga o Yolo.`)
  if (typeof raw.contextPrompt === 'string' && raw.contextPrompt.length > PRESET_CONTEXT_MAX) {
    refuse(`${what}: o contexto passa de ${PRESET_CONTEXT_MAX} caracteres.`)
  }
  for (const id of textList(raw.skillIds, `${what}, skills`, PRESET_SKILLS_MAX)) {
    if (!catalog.skillIds.has(id)) missing.add(`skill "${id}"`)
  }
  for (const id of textList(raw.promptIds, `${what}, prompts`, PRESET_PROMPTS_MAX)) {
    if (!catalog.promptIds.has(id)) missing.add(`prompt "${id}"`)
  }
  const preset =
    normalizePreset({ ...raw, id: 'module', cwd: '', yolo: false, githubSessionChoice: undefined, pastas: undefined }) ??
    refuse(`${what}: falta o nome ou a CLI ("agentId") não é uma que vira preset.`)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, native, cwd, githubSessionChoice, pastas, ...portable } = preset
  const pedePastas = folderModes(raw.pedePastas, `${what}, pastas`)
  return { ...portable, ...(pedePastas.length ? { pedePastas } : {}), role }
}

function readModule(content: string, catalog: ModuleCatalog, appVersion: string | null | undefined): AgentModule {
  let data: unknown
  try {
    data = JSON.parse(content)
  } catch {
    refuse('O arquivo não é um JSON válido.')
  }
  if (!isObject(data) || data.format !== AGENT_MODULE_FORMAT) refuse('O arquivo não é um módulo de agente do Felixo.')
  const { version } = data
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) refuse('O módulo não informa uma versão de formato válida.')
  if (version > AGENT_MODULE_VERSION) {
    refuse(`Este módulo usa o formato v${version}; esta versão do Felixo entende até v${AGENT_MODULE_VERSION}. Atualize o app.`)
  }
  refuseMachineData(data, '')

  const id = text(data.id, 'id', 40)
  if (!SLUG.test(id)) refuse('O "id" usa só letras minúsculas, números e hífen (até 40).')
  const name = text(data.name, 'name', PRESET_NAME_MAX)
  const description = text(data.description, 'description', 160)
  const areas = textList(data.areas, 'areas')
  if (!areas.length || areas.some((area) => !(MODULE_AREAS as readonly string[]).includes(area))) {
    refuse(`"areas" precisa ter ao menos uma destas: ${MODULE_AREAS.join(', ')}.`)
  }
  const moduleVersion = text(data.moduleVersion, 'moduleVersion', 40)
  const minAppVersion = text(data.minAppVersion, 'minAppVersion', 40)
  if (!SEMVER.test(moduleVersion) || !SEMVER.test(minAppVersion)) refuse('"moduleVersion" e "minAppVersion" são versões como 1.0.0.')
  if (appVersion && isOlder(appVersion, minAppVersion)) {
    refuse(`Este módulo pede o Felixo AI Core ${minAppVersion} ou mais novo; este é o ${appVersion}. Atualize o app.`)
  }
  const author = text(data.author, 'author', 80)
  const license = text(data.license, 'license', 64)
  if (!SPDX_IDS.has(license) && !/^LicenseRef-[A-Za-z0-9.-]+$/.test(license)) {
    refuse(`"${license}" não é um identificador de licença SPDX aceito (ex.: MIT, Apache-2.0).`)
  }
  const publisher = data.publisher === undefined ? undefined : text(data.publisher, 'publisher', 80)
  const signature = data.signature === undefined ? undefined : text(data.signature, 'signature', 4096)

  const rawPresets = array(data.presets, 'presets', MODULE_PRESETS_MAX)
  if (!rawPresets.length) refuse('O módulo precisa de pelo menos um preset.')
  const missing = new Set<string>()
  const presets = rawPresets.map((preset, index) => parsePreset(preset, index, catalog, missing))

  const prompts = textList(data.prompts, 'prompts')
  for (const prompt of prompts) if (!catalog.promptIds.has(prompt)) missing.add(`prompt "${prompt}"`)
  if (missing.size) {
    refuse(`O módulo cita o que este app não tem: ${[...missing].join(', ')}. Nada foi instalado.`)
  }

  const isIndex = (item: unknown) => typeof item === 'number' && Number.isInteger(item) && item >= 0 && item < presets.length
  const team =
    data.team === undefined
      ? undefined
      : {
          links: array(object(data.team, 'team').links, 'team.links', LIST_MAX * 2).map((link): [number, number] =>
            Array.isArray(link) && link.length === 2 && link.every(isIndex) && link[0] !== link[1]
              ? [link[0], link[1]]
              : refuse(`"team.links" liga dois presets diferentes pelo número deles (0 a ${presets.length - 1}).`),
          ),
        }

  const mcpServers = array(data.mcpServers, 'mcpServers').map((item) => {
    const server = object(item, 'mcpServers')
    const serverId = text(server.id, 'mcpServers.id', 40)
    if (!SLUG.test(serverId) || typeof server.required !== 'boolean') refuse('Cada item de "mcpServers" é { "id", "required": true ou false }.')
    return { id: serverId, required: server.required }
  })

  const wanted = object(data.requirements, 'requirements')
  const keys = array(wanted.keys, 'requirements.keys').map((item) => {
    const key = object(item, 'requirements.keys')
    if (Object.keys(key).some((field) => field !== 'name' && field !== 'purpose')) refuse('Cada chave tem só "name" e "purpose", nunca o valor.')
    const keyName = text(key.name, 'requirements.keys.name', 80)
    if (!SECRET_NAME.test(keyName)) refuse('O nome da chave usa só letras, números, "_" e "-".')
    return { name: keyName, purpose: text(key.purpose, 'requirements.keys.purpose') }
  })
  const systems = textList(wanted.systems, 'requirements.systems')
  if (systems.some((system) => !SYSTEMS.includes(system))) refuse(`"requirements.systems" aceita ${SYSTEMS.join(', ')}.`)

  const cost = object(data.cost, 'cost')
  const permissions = object(data.permissions, 'permissions')
  if (permissions.yolo !== undefined && permissions.yolo !== false) refuse('O módulo pede Yolo (acesso total). Módulo não liga o Yolo.')

  const template = data.template === undefined ? undefined : object(data.template, 'template')
  if (template && (template.format !== 'felixo-canvas' || template.version !== 1)) refuse('"template" precisa ser um canvas "felixo-canvas" v1.')

  return {
    format: AGENT_MODULE_FORMAT,
    version: AGENT_MODULE_VERSION,
    id,
    name,
    description,
    areas,
    moduleVersion,
    minAppVersion,
    author,
    license,
    ...(publisher ? { publisher } : {}),
    ...(signature ? { signature } : {}),
    presets,
    ...(team ? { team } : {}),
    prompts,
    mcpServers,
    requirements: {
      clis: textList(wanted.clis, 'requirements.clis'),
      tools: textList(wanted.tools, 'requirements.tools'),
      accounts: textList(wanted.accounts, 'requirements.accounts'),
      keys,
      systems,
    },
    cost: { text: text(cost.text, 'cost.text', 400), paidServices: textList(cost.paidServices, 'cost.paidServices') },
    permissions: {
      writesTo: textList(permissions.writesTo, 'permissions.writesTo'),
      folders: folderModes(permissions.folders, 'permissions.folders'),
      yolo: false,
    },
    ...(template ? { template } : {}),
  }
}

/** Lê um `.fxmodule`. `appVersion` é a do app rodando; sem ela, `minAppVersion` não é cobrado. */
export function parseModuleFile(content: string, catalog: ModuleCatalog, appVersion?: string | null): ParseModuleResult {
  try {
    return { ok: true, module: readModule(content, catalog, appVersion) }
  } catch (error) {
    return { ok: false, message: error instanceof Refusal ? error.message : 'O arquivo não pôde ser lido como módulo.' }
  }
}

export function isModuleFile(content: string): boolean {
  try {
    return (JSON.parse(content) as { format?: unknown } | null)?.format === AGENT_MODULE_FORMAT
  } catch {
    return false
  }
}

export function serializeModule(module: AgentModule): string {
  return `${JSON.stringify(module, null, 2)}\n`
}

/** O preset que a instalação grava: Yolo desligado e nenhuma pasta (a pessoa escolhe depois). */
export function moduleAgentPreset(preset: ModulePreset, id: string): AgentPreset {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { role, pedePastas, ...portable } = preset
  return { ...portable, id, cwd: '', yolo: false }
}

/** MCPs que o módulo declara e os que os presets citam sem declarar: a confirmação mostra todos. */
export function moduleMcpServers(module: AgentModule): AgentModule['mcpServers'] {
  const declared = new Set(module.mcpServers.map((server) => server.id))
  const extra = new Set(module.presets.flatMap((preset) => preset.mcpIds).filter((id) => !declared.has(id)))
  return [...module.mcpServers, ...[...extra].map((id) => ({ id, required: false }))]
}

/** Endereços citados em qualquer texto do módulo: um agente pode abri-los. */
export function moduleUrls(module: AgentModule): string[] {
  const found = JSON.stringify({ ...module, signature: undefined }).match(/https?:\/\/[^\s"'`<>()[\]\\]+/g) ?? []
  return [...new Set(found.map((url) => url.replace(/(?<![.,;:])[.,;:]+$/, '')))]
}

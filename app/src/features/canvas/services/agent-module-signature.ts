import { parseModuleFile, type ModuleCatalog } from './agent-module'

/**
 * Assinatura dos módulos do catálogo (`docs/projeto/MODULOS.md`, seção 6): Ed25519 com a chave de
 * quem mantém o catálogo, então assinar quer dizer "passou pela revisão". Vale o arquivo inteiro
 * menos `signature`, com as chaves em ordem: mudar qualquer valor invalida, reindentar não.
 */
export type CatalogKey = {
  /** Vai dentro da assinatura, para trocar de chave sem perder a antiga. */
  id: string
  /** Chave pública Ed25519, o `x` do JWK. */
  publicKey: string
}

/** Chaves em que o app confia. Vazia até o catálogo abrir: nenhum arquivo assinado é aceito. */
export const CATALOG_KEYS: CatalogKey[] = []

const SIGNATURE = /^ed25519:([a-z0-9-]{1,40}):([A-Za-z0-9+/]{86}==)$/

export type SignatureCheck = { ok: true } | { ok: false; message: string }

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  const record = value as Record<string, unknown>
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`
}

function signedBytes(data: object) {
  const rest: Record<string, unknown> = { ...data }
  delete rest.signature
  return new TextEncoder().encode(canonical(rest))
}

/** Confere a `signature` de um `.fxmodule` que `parseModuleFile` já aceitou. */
export async function checkModuleSignature(content: string, keys: readonly CatalogKey[] = CATALOG_KEYS): Promise<SignatureCheck> {
  const refuse = (message: string): SignatureCheck => ({ ok: false, message: `${message} Nada foi instalado.` })
  try {
    const data = JSON.parse(content) as { publisher?: unknown; signature?: unknown }
    if (!data.publisher) return refuse('O módulo está assinado, mas não diz o publicador.')
    const [, keyId, value] = SIGNATURE.exec(String(data.signature)) ?? []
    if (!value) return refuse('A assinatura do módulo está num formato que este app não entende.')
    const key = keys.find((item) => item.id === keyId)
    if (!key) return refuse(`O módulo está assinado por uma chave que este app não conhece (${keyId}).`)
    const jwk = { kty: 'OKP', crv: 'Ed25519', x: key.publicKey }
    const publicKey = await crypto.subtle.importKey('jwk', jwk, 'Ed25519', false, ['verify'])
    const signature = Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
    const valid = await crypto.subtle.verify('Ed25519', publicKey, signature, signedBytes(data))
    return valid ? { ok: true } : refuse('A assinatura não confere: o arquivo mudou depois de publicado.')
  } catch {
    return refuse('Não foi possível conferir a assinatura do módulo.')
  }
}

/**
 * Assina um módulo revisado (`scripts/modulo-assinar.cjs`). Recusa o que o app recusaria na
 * instalação e o que não diz o publicador.
 */
export async function signModuleFile(content: string, catalog: ModuleCatalog, keyId: string, privateKey: CryptoKey): Promise<string> {
  const parsed = parseModuleFile(content, catalog)
  if (!parsed.ok) throw new Error(parsed.message)
  if (!parsed.module.publisher) throw new Error('Módulo sem "publisher" não entra no catálogo.')
  const data = JSON.parse(content) as object
  const signed = await crypto.subtle.sign('Ed25519', privateKey, signedBytes(data))
  const signature = `ed25519:${keyId}:${btoa(String.fromCharCode(...new Uint8Array(signed)))}`
  return `${JSON.stringify({ ...data, signature }, null, 2)}\n`
}

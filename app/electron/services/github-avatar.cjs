'use strict'

/**
 * Foto da conta do GitHub como `data:`. A CSP do renderer (`scripts/renderer-csp.cjs`)
 * não libera imagem remota, então quem busca é o processo principal.
 */

const HOST = 'avatars.githubusercontent.com'
const TIPOS = /^image\/(?:png|jpeg|gif|webp)$/
const TETO_BYTES = 512 * 1024
const PRAZO_MS = 3000

function createGithubAvatarLoader({ fetchImpl = fetch } = {}) {
  // Uma busca por URL nesta execução; a que falha sai do cache e tenta de novo na próxima lista.
  const cache = new Map()

  async function baixar(url) {
    const resposta = await fetchImpl(url, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(PRAZO_MS) })
    const tipo = resposta.headers.get('content-type')?.split(';')[0]
    if (!resposta.ok || !TIPOS.test(tipo)) return null
    const bytes = Buffer.from(await resposta.arrayBuffer())
    return bytes.length <= TETO_BYTES ? `data:${tipo};base64,${bytes.toString('base64')}` : null
  }

  return async function carregar(avatarUrl) {
    const url = URL.parse(avatarUrl)
    // A URL vem de um arquivo em disco: o processo principal não busca outro endereço.
    if (url?.protocol !== 'https:' || url.host !== HOST) return null
    // O dobro do maior tamanho na tela (40 px).
    url.searchParams.set('s', '80')
    const chave = url.href
    if (!cache.has(chave)) cache.set(chave, baixar(chave).catch(() => null))
    const foto = await cache.get(chave)
    if (!foto) cache.delete(chave)
    return foto
  }
}

module.exports = { createGithubAvatarLoader }

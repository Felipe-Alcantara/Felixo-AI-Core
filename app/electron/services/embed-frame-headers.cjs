'use strict'

/**
 * Cabeçalhos dos embeds do Excalidraw no app instalado. A janela é
 * `app://felixo`, e os sites não a tratam como uma página web (medido em
 * 22/12/2026 com o dist no Electron):
 *
 * - o Chromium não manda `Referer` partindo de `app:`, e o player do YouTube
 *   recusa o vídeo com "Erro 153";
 * - `frame-ancestors *` (Gist e Reddit) só casa com http, https, ws e wss: o
 *   frame é bloqueado mesmo o site liberando qualquer página.
 *
 * Só mexe em subframe, só nesses hosts, e não afrouxa o que o site restringe:
 * `app:` entra apenas onde o `frame-ancestors` já diz `*`.
 */

/** Identificação que o YouTube pede a app sem página web: `https://<appId>` (o do package.json). */
const YOUTUBE_REFERER = 'https://com.felixoverse.felixo-ai-core'
const YOUTUBE_URLS = ['https://www.youtube.com/embed/*']
const ANY_ANCESTOR_URLS = ['https://gist.github.com/*', 'https://embed.reddit.com/*']

function withYoutubeReferer(headers) {
  if (Object.keys(headers).some((name) => name.toLowerCase() === 'referer')) return headers
  return { ...headers, Referer: YOUTUBE_REFERER }
}

function withAppAncestor(headers = {}) {
  return Object.fromEntries(
    Object.entries(headers).map(([name, values]) =>
      name.toLowerCase() === 'content-security-policy'
        ? [name, values.map((value) => value.replace(/(frame-ancestors(?:\s+[^\s;,]+)*?\s+)\*(?=[\s;,]|$)/gi, '$1* app:'))]
        : [name, values],
    ),
  )
}

/** @param {Electron.WebRequest} webRequest o da sessão das janelas do app */
function registerEmbedFrameHeaders(webRequest) {
  webRequest.onBeforeSendHeaders({ urls: YOUTUBE_URLS }, (details, callback) => {
    const { requestHeaders, resourceType } = details
    callback({ requestHeaders: resourceType === 'subFrame' ? withYoutubeReferer(requestHeaders) : requestHeaders })
  })
  webRequest.onHeadersReceived({ urls: ANY_ANCESTOR_URLS }, (details, callback) => {
    callback(details.resourceType === 'subFrame' ? { responseHeaders: withAppAncestor(details.responseHeaders) } : {})
  })
}

module.exports = { YOUTUBE_REFERER, registerEmbedFrameHeaders, withAppAncestor, withYoutubeReferer }

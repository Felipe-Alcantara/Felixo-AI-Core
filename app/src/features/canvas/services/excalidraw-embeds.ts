/**
 * Regra dos embeds do Excalidraw (decisão de 17/11/2026: a lista inteira dele
 * volta, com os 14 domínios). Duas barreiras andam juntas:
 *
 * - `frame-src` da CSP do build (`scripts/renderer-csp.cjs`): só os hosts dos
 *   frames. O `script-src` do documento principal continua sem host remoto.
 * - `isExcalidrawEmbedLink`: o que o Excalidraw aceita montar. Responde sempre
 *   boolean; um `undefined` faria o Excalidraw cair na lista embutida dele.
 *
 * Script de terceiro nunca roda com a origem do app. O Excalidraw monta X,
 * Reddit e Gist como `srcdoc` com `<script src>` do site e, em X e Reddit,
 * com `allow-same-origin`: o script herdaria a origem do app. Por isso esses
 * três não passam pelo frame padrão: Reddit e Gist vão para a página de embed
 * do próprio site (`isolatedEmbedSrc`, outra origem, num
 * `ISOLATED_EMBED_SANDBOX` sem `allow-same-origin` nem `allow-top-navigation`)
 * e X vira cartão "abrir no navegador" (`opensOnlyInBrowser`, que também leva
 * o `link.excalidraw.com/l/` e o endereço antigo do val.town).
 */

/** Os 14 domínios da lista do Excalidraw 0.18 (iguais a `EXCALIDRAW_EMBED_LINK_HOSTS` da CSP). */
export const EXCALIDRAW_EMBED_LINK_HOSTS = [
  'youtube.com',
  'youtu.be',
  'vimeo.com',
  'player.vimeo.com',
  'figma.com',
  'link.excalidraw.com',
  'gist.github.com',
  'twitter.com',
  'x.com',
  '*.simplepdf.eu',
  'stackblitz.com',
  'val.town',
  'giphy.com',
  'reddit.com',
] as const

/** Sem `allow-same-origin` (origem opaca) e sem `allow-top-navigation`. */
export const ISOLATED_EMBED_SANDBOX =
  'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation allow-downloads'

const LINK_HOSTS = new Set<string>(EXCALIDRAW_EMBED_LINK_HOSTS)

// Mesmas expressões do Excalidraw 0.18.1 (não ancoradas, de propósito): se o
// Excalidraw escolheria o `srcdoc` para um link, este módulo também isola.
const TWEET = /(?:https?:\/\/)?(?:(?:w){3}\.)?(?:twitter|x)\.com\/[^/]+\/status\/(\d+)/
const REDDIT =
  /^(?:http(?:s)?:\/\/)?(?:www\.)?reddit\.com\/r\/([a-zA-Z0-9_]+)\/comments\/([a-zA-Z0-9_]+)\/([a-zA-Z0-9_]+)\/?(?:\?[^#\s]*)?(?:#[^\s]*)?$/
const GIST = /^https:\/\/gist\.github\.com\/([\w_-]+)\/([\w_-]+)/
const EXCALIDRAW_EDITOR = /^https:\/\/link\.excalidraw\.com\/l\//
// Endereço antigo (`autor.nome`). O Excalidraw 0.18.1 ainda troca o primeiro "/v": sem www. vira "embedal.town".
const VALTOWN_ANTIGO = /^https:\/\/(?:www\.)?val\.town\/(?:v|embed)\/[\w$]+\.[\w$]+/

/** Link `https` cujo host (sem `www.`) é um dos 14 domínios da lista. */
export function isExcalidrawEmbedLink(link: string | null | undefined): boolean {
  if (!link) return false
  let url: URL
  try {
    url = new URL(link)
  } catch {
    return false
  }
  if (url.protocol !== 'https:') return false
  const host = url.hostname.replace(/^www\./, '')
  return LINK_HOSTS.has(host) || LINK_HOSTS.has(host.replace(/^[^.]+/, '*'))
}

/**
 * Links que ficariam em branco (medido em 22/12/2026 no app): o X busca o post
 * com `Origin: null` e o CORS dele só aceita a origem dele;
 * `link.excalidraw.com/l/` redireciona para o editor, que quebra sem storage; e
 * o val.town manda o endereço antigo para um 404 que recusa o frame. Viram
 * cartão; quem chama precisa perguntar aqui antes, senão o Excalidraw monta o
 * `srcdoc` com o script do X.
 */
export function opensOnlyInBrowser(link: string | null | undefined): boolean {
  return Boolean(link && [TWEET, EXCALIDRAW_EDITOR, VALTOWN_ANTIGO].some((expressao) => expressao.test(link)))
}

/**
 * Página de embed do próprio site para os links que o Excalidraw montaria
 * como `srcdoc` com script (Reddit e Gist); `null` para os demais, que seguem
 * no frame padrão do Excalidraw (iframe simples de outra origem).
 */
export function isolatedEmbedSrc(
  link: string | null | undefined,
  theme: 'light' | 'dark',
): string | null {
  if (!link) return null
  const reddit = REDDIT.exec(link)
  if (reddit) {
    return `https://embed.reddit.com/r/${reddit[1]}/comments/${reddit[2]}/${reddit[3]}/?embed=true&theme=${theme}`
  }
  const gist = GIST.exec(link)
  // O gist vai pela versão HTML (.pibb), sem o script de widget.
  if (gist) return `https://gist.github.com/${gist[1]}/${gist[2]}.pibb`
  return null
}

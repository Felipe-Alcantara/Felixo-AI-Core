'use strict'

/**
 * Aviso de embed recusado em português. O Excalidraw 0.18.1 não tem prop nem
 * API para trocar um texto, e a chave em pt-BR vem vazia (cai no inglês, que
 * manda abrir issue no GitHub dele). O plugin `felixo-excalidraw-texts` do
 * `vite.config.ts` troca a frase no build.
 */

const EMBED_REFUSED_ORIGINAL =
  'Embedding this url is currently not allowed. Raise an issue on GitHub to request the url whitelisted'
const EMBED_REFUSED_TEXT =
  'Este link não pode ser incorporado. Só entram endereços https de alguns sites, como YouTube, Vimeo e Figma.'

/**
 * Código do Excalidraw com o aviso trocado. `replaced` é quantas vezes a frase
 * apareceu: o build exige exatamente uma, para uma versão nova do Excalidraw
 * não trazer o texto em inglês de volta em silêncio.
 *
 * @returns {{ code: string, replaced: number }}
 */
function translateExcalidrawEmbedWarning(code) {
  const parts = String(code).split(EMBED_REFUSED_ORIGINAL)
  return { code: parts.join(EMBED_REFUSED_TEXT), replaced: parts.length - 1 }
}

module.exports = { EMBED_REFUSED_TEXT, translateExcalidrawEmbedWarning }

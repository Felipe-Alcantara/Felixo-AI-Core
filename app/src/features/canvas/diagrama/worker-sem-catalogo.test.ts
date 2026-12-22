import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

/** Tudo o que um arquivo carrega de verdade, seguindo os imports relativos; `import type` some na compilação. */
function carregados(arquivo: string, vistos = new Set<string>()): Set<string> {
  if (vistos.has(arquivo)) return vistos
  vistos.add(arquivo)
  for (const [, tipo, alvo] of readFileSync(arquivo, 'utf8').matchAll(/^(?:import|export)\s+(type\s)?[^'"]*?from\s+'(\.[^']+)'/gm)) {
    if (tipo) continue
    const base = resolve(dirname(arquivo), alvo)
    const achado = [`${base}.ts`, `${base}/index.ts`, `${base}.tsx`].find((caminho) => existsSync(caminho))
    if (achado) carregados(achado, vistos)
  }
  return vistos
}

it('o worker do Diagrama não leva o catálogo de textos: com ele, passa de 32 para 767 KiB', () => {
  const arquivos = [...carregados(fileURLToPath(new URL('./diagrama.worker.ts', import.meta.url)))].map((caminho) => caminho.replaceAll('\\', '/'))
  // A lista tem os leitores: o teste não passa por ter seguido caminho nenhum.
  expect(arquivos.some((caminho) => caminho.endsWith('/leitores/dsl.ts'))).toBe(true)
  expect(arquivos.filter((caminho) => caminho.includes('/i18n/'))).toEqual([])
})

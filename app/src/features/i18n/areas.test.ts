import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { PT_BR } from './messages.pt-BR'

// Duas áreas com a mesma chave não dão erro: a última vence e troca o texto da outra tela.
it('nenhuma chave aparece em mais de um arquivo de área', () => {
  const pasta = join(__dirname, 'areas')
  const chaves = readdirSync(pasta).flatMap((arquivo) => {
    const portugues = readFileSync(join(pasta, arquivo), 'utf8').split('} as const')[0]
    return [...portugues.matchAll(/^ {2}'([^']+)':/gm)].map((achado) => achado[1])
  })
  const comuns = Object.keys(PT_BR).length - new Set(chaves).size
  expect(chaves.filter((chave, indice) => chaves.indexOf(chave) !== indice)).toEqual([])
  expect(comuns).toBeGreaterThan(0)
})

import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { expect, it, vi } from 'vitest'
import { posicionar, type Ponto } from './layout'
import { detectar, ler } from './leitores'

// Fora de um worker, o arquivo do ELK entrega um worker de mentira que calcula no próprio processo.
vi.stubGlobal('Worker', createRequire(import.meta.url)('elkjs/lib/elk-worker.min.js').Worker)

const pasta = fileURLToPath(new URL('./__fixtures__/', import.meta.url))

it.each(readdirSync(pasta))('%s: caixas dentro do grupo e setas encostadas nas caixas', async (nome) => {
  const fonte = readFileSync(pasta + nome, 'utf8')
  const { diagrama: d, erros } = ler(detectar(fonte, nome), fonte)
  expect(erros).toEqual([])
  const { caixas, rotas, largura, altura } = await posicionar(d!)
  const pai = new Map([...d!.nos, ...d!.grupos].map((x) => [x.id, x.grupo]))

  const absoluta = (id: string): Ponto => {
    const { x, y } = caixas[id]
    const grupo = pai.get(id)
    if (!grupo) return { x, y }
    expect(x + caixas[id].largura, id).toBeLessThanOrEqual(caixas[grupo].largura)
    expect(y + caixas[id].altura, id).toBeLessThanOrEqual(caixas[grupo].altura)
    const p = absoluta(grupo)
    return { x: x + p.x, y: y + p.y }
  }
  const encosta = (p: Ponto, id: string) => {
    const { x, y } = absoluta(id)
    const { largura, altura } = caixas[id]
    return p.x >= x - 1 && p.x <= x + largura + 1 && p.y >= y - 1 && p.y <= y + altura + 1
  }
  for (const { id } of d!.nos) {
    const { x, y } = absoluta(id)
    expect(x + caixas[id].largura, id).toBeLessThanOrEqual(largura)
    expect(y + caixas[id].altura, id).toBeLessThanOrEqual(altura)
  }
  expect(rotas).toHaveLength(d!.ligacoes.length)
  d!.ligacoes.forEach((l, i) => {
    expect(encosta(rotas[i].pontos[0], l.de), `${l.de} -> ${l.para}: saída`).toBe(true)
    expect(encosta(rotas[i].pontos.at(-1)!, l.para), `${l.de} -> ${l.para}: chegada`).toBe(true)
  })
})

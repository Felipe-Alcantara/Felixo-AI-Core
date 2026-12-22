// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context7Uso } from './Context7Uso'

async function mostrar(resposta: Record<string, unknown>) {
  window.felixo = { mcp: { context7Uso: vi.fn(async () => resposta) } } as unknown as typeof window.felixo
  render(<Context7Uso />)
  await act(async () => {})
  return screen.queryByRole('status')?.textContent ?? document.body.textContent
}

const gratis = { ok: true, instalado: true, temChave: true, gratis: true, inclusas: 1000, renovaEm: '2027-01-01T00:00:00.000Z' }

describe('uso da cota do Context7', () => {
  afterEach(() => {
    cleanup()
    delete window.felixo
  })

  it('mostra o uso do mês e só fala em fim da cota a partir de 80%', async () => {
    expect(await mostrar({ ...gratis, usadas: 799 })).toBe('799 de 1.000 consultas neste mês; a contagem zera em 01/01/2027. Ver o painel')
    cleanup()
    expect(await mostrar({ ...gratis, usadas: 800 })).toContain('A cota está acabando.')
  })

  it('no fim da cota grátis diz quando volta; no plano pago avisa a cobrança', async () => {
    expect(await mostrar({ ...gratis, usadas: 1000 })).toBe('Cota do Context7 esgotada; volta em 01/01/2027. Ver o painel')
    cleanup()
    expect(await mostrar({ ...gratis, gratis: false, inclusas: 2000, usadas: 2100 })).toContain('O que passar disso é cobrado.')
  })

  it('sem chave explica por que não há número; recusa vira mensagem; sem instalação não aparece', async () => {
    expect(await mostrar({ ok: true, instalado: true, temChave: false })).toContain('Sem a chave')
    cleanup()
    expect(await mostrar({ ok: false, message: 'O Context7 recusou a chave guardada.' })).toBe('O Context7 recusou a chave guardada.')
    cleanup()
    expect(await mostrar({ ok: true, instalado: false })).toBe('')
  })
})

// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'
import { restoreDrawerPanes, saveDrawerPanes } from './drawer-panes-memory'
import { reduceDrawerPanes, type DrawerPanes } from './terminal-drawer-panes'

const abrir = (...ids: string[]) => ids.reduce<DrawerPanes | null>((estado, id) => reduceDrawerPanes(estado, { type: 'open', id, sideBySide: true }), null)!

describe('mosaico lembrado entre execuções', () => {
  beforeEach(() => void instalarLocalStorageEmMemoria())

  it('volta com a mesma divisão, o foco e o arranjo', () => {
    let estado = abrir('a', 'b', 'c')
    estado = reduceDrawerPanes(estado, { type: 'resize', path: '', ratio: 0.3 })!
    saveDrawerPanes(estado)
    expect(restoreDrawerPanes(new Set(['a', 'b', 'c']))).toEqual(estado)
  })

  it('agente que não existe mais sai e o irmão herda o espaço; sem nenhum, não há gaveta', () => {
    saveDrawerPanes(abrir('a', 'b', 'c'))
    const restaurado = restoreDrawerPanes(new Set(['a', 'c']))!
    expect(restaurado.panes).toEqual(['a', 'c'])
    expect(restaurado.panes).toContain(restaurado.focused)
    expect(restaurado.recent.every((id) => restaurado.panes.includes(id))).toBe(true)
    expect(restoreDrawerPanes(new Set(['z']))).toBeNull()
  })

  it('painel vazio volta vazio; só vazios não reabre a gaveta', () => {
    saveDrawerPanes(abrir('a', 'vazio:1'))
    expect(restoreDrawerPanes(new Set(['a']))?.panes).toEqual(['a', 'vazio:1'])
    expect(restoreDrawerPanes(new Set())).toBeNull()
  })

  it('gaveta fechada esquece; conteúdo estragado é ignorado', () => {
    saveDrawerPanes(abrir('a'))
    saveDrawerPanes(null)
    expect(restoreDrawerPanes(new Set(['a']))).toBeNull()
    for (const lixo of ['x', '{}', '{"tree":{"kind":"split"}}', '{"tree":{"kind":"pane","id":5}}']) {
      localStorage.setItem('felixo.canvas.mosaico', lixo)
      expect(restoreDrawerPanes(new Set(['a']))).toBeNull()
    }
    const repetido = { tree: { kind: 'split', direction: 'row', ratio: 0.5, first: { kind: 'pane', id: 'a' }, second: { kind: 'pane', id: 'a' } } }
    localStorage.setItem('felixo.canvas.mosaico', JSON.stringify(repetido))
    expect(restoreDrawerPanes(new Set(['a']))).toBeNull()
  })
})

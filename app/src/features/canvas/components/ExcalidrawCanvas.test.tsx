// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '../../i18n/i18n-store'
import ExcalidrawCanvas from './ExcalidrawCanvas'

/** Props de cada render do `<Excalidraw>`; o editor real não monta aqui. */
const renders: Array<Record<string, unknown>> = []

vi.mock('@excalidraw/excalidraw', () => ({
  Excalidraw: (props: Record<string, unknown>) => {
    renders.push(props)
    return null
  },
}))

describe('ExcalidrawCanvas', () => {
  afterEach(() => {
    cleanup()
    setLocale('pt-BR')
    renders.length = 0
  })

  // O `<Excalidraw>` é um `React.memo` que ignora `initialData` e compara as
  // outras props por identidade: uma função nova atualiza o editor inteiro e
  // dispara um `onChange` sem edição.
  it('um novo render do bloco não muda nenhuma prop que o editor compara', () => {
    const onSceneChange = vi.fn()
    const tela = render(<ExcalidrawCanvas initialScene={null} onSceneChange={onSceneChange} />)
    // A cena muda de identidade depois de cada gravação.
    tela.rerender(<ExcalidrawCanvas initialScene={{ elements: [], appState: { viewBackgroundColor: '#000000' } }} onSceneChange={onSceneChange} />)

    expect(renders).toHaveLength(2)
    const [antes, depois] = renders
    expect(Object.keys(depois)).toEqual(Object.keys(antes))
    for (const prop of Object.keys(antes).filter((nome) => nome !== 'initialData')) {
      expect(depois[prop], prop).toBe(antes[prop])
    }
  })

  // O editor grava o idioma dele no `lang` do documento, e o tutorial lê de lá.
  it('o editor abre no idioma do app e acompanha a troca', () => {
    render(<ExcalidrawCanvas initialScene={null} onSceneChange={vi.fn()} />)
    expect(renders.at(-1)?.langCode).toBe('pt-BR')

    act(() => setLocale('en'))
    expect(renders.at(-1)?.langCode).toBe('en')
  })

  it('o onChange do editor entrega ao bloco os elementos e só a cor de fundo', () => {
    const onSceneChange = vi.fn()
    render(<ExcalidrawCanvas initialScene={null} onSceneChange={onSceneChange} />)
    const elements = [{ id: 'a' }]

    ;(renders[0].onChange as (...args: unknown[]) => void)(elements, { viewBackgroundColor: '#ffeb99', zoom: 2 })

    expect(onSceneChange).toHaveBeenCalledWith({ elements, appState: { viewBackgroundColor: '#ffeb99' } })
  })
})

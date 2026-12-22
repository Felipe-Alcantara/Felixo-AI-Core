// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

  // `null` devolve o link ao Excalidraw, que para X, Reddit e Gist montaria um `srcdoc` com script.
  it('X vira cartão com o link, Reddit e Gist ganham frame próprio, o resto fica com o Excalidraw', () => {
    render(<ExcalidrawCanvas initialScene={null} onSceneChange={vi.fn()} />)
    const renderEmbeddable = renders[0].renderEmbeddable as (element: { link: string }, appState: { theme: string }) => ReactElement | null
    const html = (link: string) => renderToStaticMarkup(renderEmbeddable({ link }, { theme: 'light' }))

    expect(html('https://x.com/u/status/1')).toContain('href="https://x.com/u/status/1"')
    expect(html('https://x.com/u/status/1')).toContain('Abrir no navegador')
    expect(html('https://x.com/u/status/1')).not.toContain('<iframe')
    expect(html('https://gist.github.com/u/abc')).toContain('src="https://gist.github.com/u/abc.pibb"')
    expect(html('https://www.reddit.com/r/a/comments/b/c')).toContain('src="https://embed.reddit.com/')
    expect(renderEmbeddable({ link: 'https://www.youtube.com/watch?v=a' }, { theme: 'light' })).toBeNull()
  })

  it('o onChange do editor entrega ao bloco os elementos e só a cor de fundo', () => {
    const onSceneChange = vi.fn()
    render(<ExcalidrawCanvas initialScene={null} onSceneChange={onSceneChange} />)
    const elements = [{ id: 'a' }]

    ;(renders[0].onChange as (...args: unknown[]) => void)(elements, { viewBackgroundColor: '#ffeb99', zoom: 2 })

    expect(onSceneChange).toHaveBeenCalledWith({ elements, appState: { viewBackgroundColor: '#ffeb99' } })
  })
})

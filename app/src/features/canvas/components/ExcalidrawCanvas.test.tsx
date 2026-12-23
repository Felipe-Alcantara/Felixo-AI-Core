// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { useState, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '../../i18n/i18n-store'
import ExcalidrawCanvas from './ExcalidrawCanvas'

/** Props de cada render do `<Excalidraw>`; o editor real não monta aqui. */
const renders: Array<Record<string, unknown>> = []
/** O que o editor de mentira usa das props do real. */
type Editor = {
  initialData: { elements: readonly unknown[]; appState: { viewBackgroundColor: string } }
  onChange: (elements: unknown[], appState: unknown) => void
  excalidrawAPI?: (api: unknown) => void
}
/** O que a pessoa faz em cada editor montado: desenhar um elemento. */
const editores: Array<(id: string) => void> = []

// Como o real, o editor lê `initialData` na montagem e depois guarda os elementos por conta própria.
// A biblioteca não carrega no Node: a fusão daqui repete a regra dela (por elemento, a versão mais nova).
vi.mock('@excalidraw/excalidraw', () => ({
  CaptureUpdateAction: { NEVER: 'never' },
  reconcileElements: (local: Array<{ id: string; version: number }>, remoto: Array<{ id: string; version: number }>) => {
    const porId = new Map(local.map((item) => [item.id, item]))
    for (const item of remoto) if (!porId.has(item.id) || porId.get(item.id)!.version < item.version) porId.set(item.id, item)
    return [...porId.values()]
  },
  Excalidraw: (props: Record<string, unknown> & Editor) => {
    renders.push(props)
    useState(() => {
      let elements: unknown[] = [...props.initialData.elements]
      const appState = { viewBackgroundColor: props.initialData.appState.viewBackgroundColor }
      const avisar = () => props.onChange(elements, appState)
      props.excalidrawAPI?.({
        getSceneElementsIncludingDeleted: () => elements,
        getAppState: () => appState,
        updateScene: (cena: { elements: unknown[] }) => {
          elements = cena.elements
          avisar()
        },
      })
      editores.push((id) => {
        elements = [...elements, { id, version: 1, versionNonce: 1, index: `a${elements.length}`, isDeleted: false }]
        avisar()
      })
    })
    return null
  },
}))

describe('ExcalidrawCanvas', () => {
  afterEach(() => {
    cleanup()
    setLocale('pt-BR')
    renders.length = 0
    editores.length = 0
  })

  // O bloco aparece na principal e numa tela extra: são dois editores sobre a mesma cena.
  it('o que foi desenhado numa vista entra na outra, e o traço seguinte não o apaga', () => {
    let gravada = JSON.stringify({ elements: [], appState: { viewBackgroundColor: '#ffffff' } })
    const gravar = (cena: unknown) => void (gravada = JSON.stringify(cena))
    const vistas = () => (
      <>
        <ExcalidrawCanvas scene={JSON.parse(gravada)} onSceneChange={gravar} />
        <ExcalidrawCanvas scene={JSON.parse(gravada)} onSceneChange={gravar} />
      </>
    )
    const tela = render(vistas())
    const [naPrincipal, naTelaExtra] = editores

    naTelaExtra('feito-na-tela-extra')
    tela.rerender(vistas())
    naPrincipal('feito-na-principal')

    expect(JSON.parse(gravada).elements.map((item: { id: string }) => item.id)).toEqual(['feito-na-tela-extra', 'feito-na-principal'])
  })

  // Numa tela extra o bloco está noutra janela, e o editor ouve o arrasto no `window` da principal.
  it('o arrasto e o soltar de outra janela chegam ao editor, e param de chegar quando o bloco sai', () => {
    const moldura = document.body.appendChild(document.createElement('iframe'))
    const outra = moldura.contentWindow!
    const recebidos: string[] = []
    // O Excalidraw ignora o movimento cujo alvo não é um elemento da janela principal.
    const ouvir = (event: Event) => recebidos.push(`${event.type} ${(event as PointerEvent).clientX} ${event.target instanceof HTMLElement}`)
    window.addEventListener('pointermove', ouvir)
    window.addEventListener('pointerup', ouvir)

    const tela = render(<ExcalidrawCanvas scene={null} onSceneChange={vi.fn()} />, {
      container: moldura.contentDocument!.body.appendChild(moldura.contentDocument!.createElement('div')),
    })
    outra.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, bubbles: true }))
    outra.dispatchEvent(new PointerEvent('pointerup', { clientX: 20, bubbles: true }))
    tela.unmount()
    outra.dispatchEvent(new PointerEvent('pointerup', { clientX: 30, bubbles: true }))

    expect(recebidos).toEqual(['pointermove 10 true', 'pointerup 20 true'])
    window.removeEventListener('pointermove', ouvir)
    window.removeEventListener('pointerup', ouvir)
    moldura.remove()
  })

  // O `<Excalidraw>` é um `React.memo` que ignora `initialData` e compara as
  // outras props por identidade: uma função nova atualiza o editor inteiro e
  // dispara um `onChange` sem edição.
  it('um novo render do bloco não muda nenhuma prop que o editor compara', () => {
    const onSceneChange = vi.fn()
    const tela = render(<ExcalidrawCanvas scene={null} onSceneChange={onSceneChange} />)
    // A cena muda de identidade depois de cada gravação.
    tela.rerender(<ExcalidrawCanvas scene={{ elements: [], appState: { viewBackgroundColor: '#000000' } }} onSceneChange={onSceneChange} />)

    expect(renders).toHaveLength(2)
    const [antes, depois] = renders
    expect(Object.keys(depois)).toEqual(Object.keys(antes))
    for (const prop of Object.keys(antes).filter((nome) => nome !== 'initialData')) {
      expect(depois[prop], prop).toBe(antes[prop])
    }
  })

  // O editor grava o idioma dele no `lang` do documento, e o tutorial lê de lá.
  it('o editor abre no idioma do app e acompanha a troca', () => {
    render(<ExcalidrawCanvas scene={null} onSceneChange={vi.fn()} />)
    expect(renders.at(-1)?.langCode).toBe('pt-BR')

    act(() => setLocale('en'))
    expect(renders.at(-1)?.langCode).toBe('en')
  })

  // `null` devolve o link ao Excalidraw, que para X, Reddit e Gist montaria um `srcdoc` com script.
  it('X vira cartão com o link, Reddit e Gist ganham frame próprio, o resto fica com o Excalidraw', () => {
    render(<ExcalidrawCanvas scene={null} onSceneChange={vi.fn()} />)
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
    render(<ExcalidrawCanvas scene={null} onSceneChange={onSceneChange} />)
    const elements = [{ id: 'a' }]

    ;(renders[0].onChange as (...args: unknown[]) => void)(elements, { viewBackgroundColor: '#ffeb99', zoom: 2 })

    expect(onSceneChange).toHaveBeenCalledWith({ elements, appState: { viewBackgroundColor: '#ffeb99' } })
  })
})

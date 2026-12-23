// @vitest-environment jsdom
import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '../../i18n/i18n-store'
import { ler, detectar } from '../diagrama/leitores'
import type { Resposta } from '../diagrama/resposta'
import type { DiagramNodeData } from '../types'
import { DiagramNode } from './DiagramNode'

// O ELK mora num worker, que o jsdom não tem: aqui a leitura é a de verdade e as posições são de mentira.
vi.mock('../diagrama/desenhar', () => ({
  LIMITE_DE_LETRAS: 200_000,
  desenhar: async (texto: string, arquivo?: string): Promise<Resposta> => {
    const { diagrama, erros } = ler(detectar(texto, arquivo), texto)
    if (!diagrama) return { desenho: null, erros }
    const caixa = { x: 0, y: 0, largura: 200, altura: 80 }
    const caixas = Object.fromEntries([...diagrama.nos, ...diagrama.grupos].map(({ id }) => [id, caixa]))
    const rotas = diagrama.ligacoes.map(() => ({ pontos: [{ x: 0, y: 0 }, { x: 9, y: 9 }], rotulo: caixa }))
    return { desenho: { diagrama, posicoes: { largura: 200, altura: 80, caixas, rotas } }, erros: [] }
  },
}))

let proximo = 0
let gravados: Partial<DiagramNodeData>[] = []

/** Faz o papel do CanvasView: guarda o `data` e devolve ao bloco. */
function Canvas({ inicial, extras }: { inicial: DiagramNodeData; extras?: object }) {
  const [id] = useState(() => `diagram-${(proximo += 1)}`)
  const [data, setData] = useState(inicial)
  const onDataChange = (_id: string, patch: Partial<DiagramNodeData>) => {
    gravados.push(patch)
    setData((atual) => ({ ...atual, ...patch }))
  }
  return (
    <ReactFlowProvider>
      <DiagramNode {...({ id, data: { ...data, onDataChange, ...extras } } as unknown as NodeProps)} />
    </ReactFlowProvider>
  )
}

/** O arquivo do disco e quem o observa. */
function disco(conteudo: string) {
  let avisar: (evento: { path?: string; name?: string }) => void = () => {}
  const arquivo = { conteudo }
  const ouvir = vi.fn((ouvinte: typeof avisar) => {
    avisar = ouvinte
    return () => {}
  })
  const comum = {
    read: vi.fn(async () => ({ ok: true, content: arquivo.conteudo })),
    write: vi.fn(async ({ content }: { content: string }) => {
      arquivo.conteudo = content
      return { ok: true }
    }),
    watch: vi.fn(async () => ({ ok: true })),
    unwatch: vi.fn(async () => ({ ok: true })),
    onChanged: ouvir,
  }
  window.felixo = {
    textFiles: { ...comum, pick: vi.fn(async () => ({ ok: true, path: '/projeto/app.dsl', name: 'app.dsl' })) },
    canvasFiles: { ...comum, resolve: vi.fn(async ({ name }: { name: string }) => ({ ok: true, path: `/pasta-do-app/${name}` })) },
  } as unknown as Window['felixo']
  return {
    arquivo,
    gravarPorFora: (novo: string, evento: { path?: string; name?: string }) => {
      arquivo.conteudo = novo
      act(() => avisar(evento))
    },
  }
}

const abrirTexto = () => fireEvent.click(screen.getByLabelText('Texto do diagrama', { selector: 'button' }))
const area = () => screen.getByLabelText<HTMLTextAreaElement>('Texto do diagrama', { selector: 'textarea' })
// Leitura, desenho e gravação passam por temporizadores encadeados; 1 s (padrão) falta num PC ocupado.
configure({ asyncUtilTimeout: 5_000 })
const titulo = (nome: string) => screen.findByRole('heading', { name: nome })

beforeEach(() => {
  gravados = []
  // O React Flow mede o bloco; o jsdom não tem o observador.
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete (window as { felixo?: unknown }).felixo
})

describe('bloco Diagrama', () => {
  it('desenha o texto guardado e trata o conteúdo como texto, nunca como HTML', async () => {
    const { container } = render(<Canvas inicial={{ text: 'titulo Loja\nservico a "<img src=x>"\ndados b "B"\na -> b : grava' }} />)
    await titulo('Loja')
    expect(screen.getByText('1 ligação', { exact: false })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Serviço: <img src=x>' })).toBeTruthy()
    expect(screen.getByText('grava')).toBeTruthy()
    expect(container.querySelector('img')).toBeNull()
  })

  it('erro no texto aponta a linha, mantém o último desenho certo e guarda o que foi digitado', async () => {
    render(<Canvas inicial={{ text: 'titulo Certo\nservico a' }} />)
    await titulo('Certo')
    abrirTexto()
    fireEvent.change(area(), { target: { value: 'titulo Certo\nservico a\na -> z' } })
    expect(await screen.findByText(/A ligação usa "z", que não existe/)).toBeTruthy()
    expect(screen.getByText('Linha 3.')).toBeTruthy()
    expect(screen.getByText(/Erro na linha 3\. Este é o último desenho certo/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Certo' })).toBeTruthy()
    expect(gravados.at(-1)).toEqual({ text: 'titulo Certo\nservico a\na -> z' })
  })

  it('texto que já abre com erro mostra a linha, sem desenho', async () => {
    render(<Canvas inicial={{ text: 'servico a\nbanana' }} />)
    expect(await screen.findByText(/Não entendi "banana"/)).toBeTruthy()
    expect(screen.queryByRole('heading')).toBeNull()
  })

  it('trocar o idioma com o bloco aberto troca a frase do erro, sem ler o texto de novo', async () => {
    render(<Canvas inicial={{ text: 'servico a "A"\na -> z' }} />)
    expect(await screen.findByText(/A ligação usa "z", que não existe/)).toBeTruthy()

    act(() => setLocale('en'))
    expect(screen.queryByText(/A ligação usa/)).toBeNull()
    expect(screen.getByText(/"z"/)).toBeTruthy()
    act(() => setLocale('pt-BR'))
    expect(screen.getByText(/A ligação usa "z", que não existe/)).toBeTruthy()
  })

  it('ligado a um arquivo, se redesenha quando ele muda e guarda a última cópia no canvas', async () => {
    const { gravarPorFora } = disco('titulo Primeiro\nservico a')
    render(<Canvas inicial={{ text: '', filePath: '/projeto/app.dsl', fileLabel: 'app.dsl' }} />)
    await titulo('Primeiro')
    expect(screen.getByText('Acompanha app.dsl')).toBeTruthy()

    gravarPorFora('titulo Segundo\nservico a', { path: '/projeto/app.dsl' })
    await titulo('Segundo')
    expect(gravados.at(-1)).toEqual({ text: 'titulo Segundo\nservico a' })

    // Arquivo truncado no meio de uma gravação não apaga o desenho nem a cópia.
    gravarPorFora('', { path: '/projeto/app.dsl' })
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Segundo' })).toBeTruthy())
    expect(gravados.at(-1)?.text).not.toBe('')
  })

  it('arquivo que não pôde ser lido mostra o motivo, a última cópia e não deixa escrever por cima', async () => {
    disco('')
    window.felixo!.textFiles!.read = vi.fn(async () => ({ ok: false, message: 'Arquivo não encontrado.' })) as never
    render(<Canvas inicial={{ text: 'titulo Cópia\nservico a', filePath: '/projeto/app.dsl' }} />)
    await titulo('Cópia')
    expect((await screen.findByRole('alert')).textContent).toContain('Arquivo não encontrado.')
    abrirTexto()
    expect(area().readOnly).toBe(true)
  })

  it('soltar do arquivo deixa o texto no bloco', async () => {
    disco('titulo Do arquivo\nservico a')
    render(<Canvas inicial={{ text: '', filePath: '/projeto/app.dsl' }} />)
    await titulo('Do arquivo')
    fireEvent.click(screen.getByLabelText('Soltar do arquivo'))
    expect(gravados.at(-1)).toEqual({ text: 'titulo Do arquivo\nservico a', filePath: undefined, fileLabel: undefined, fileName: undefined })
    expect(screen.getByRole('heading', { name: 'Do arquivo' })).toBeTruthy()
  })

  it('pedir a um agente cria o arquivo, manda o guia com o caminho e desenha o que o agente gravar', async () => {
    const { gravarPorFora } = disco('')
    const onSendToAgent = vi.fn<(agente: string, texto: string) => Promise<boolean>>(async () => true)
    render(<Canvas inicial={{ text: '' }} extras={{ agents: [{ id: 't1', label: 'Revisor' }], onSendToAgent }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pedir a um agente', expanded: false }))
    fireEvent.click(screen.getByRole('button', { name: 'Revisor' }))

    expect(await screen.findByText(/Pedido enviado para Revisor/)).toBeTruthy()
    const [agente, pedido] = onSendToAgent.mock.calls[0]
    const fileName = gravados.find((patch) => patch.fileName)!.fileName!
    expect(agente).toBe('t1')
    expect(pedido).toContain(`Grave em: /pasta-do-app/${fileName}`)
    expect(pedido).toContain('# Como escrever um diagrama')

    gravarPorFora('titulo Do agente\nservico a', { name: fileName })
    await titulo('Do agente')
  })

  it('soltar, editar e pedir de novo: o texto novo vai para o arquivo e o bloco volta a acompanhar', async () => {
    const { arquivo, gravarPorFora } = disco('')
    render(<Canvas inicial={{ text: '' }} extras={{ agents: [{ id: 't1', label: 'Revisor' }], onSendToAgent: async () => true }} />)
    const pedir = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Pedir a um agente', expanded: false }))
      fireEvent.click(screen.getByRole('button', { name: 'Revisor' }))
    }
    pedir()
    await screen.findByText(/Pedido enviado para Revisor/)
    const fileName = gravados.find((patch) => patch.fileName)!.fileName!
    gravarPorFora('titulo Do agente\nservico a', { name: fileName })
    await titulo('Do agente')

    fireEvent.click(screen.getByLabelText('Soltar do arquivo'))
    abrirTexto()
    fireEvent.change(area(), { target: { value: 'titulo Meu\nservico a' } })
    await titulo('Meu')
    gravados = []
    pedir()
    await screen.findByLabelText('Soltar do arquivo')
    expect(arquivo.conteudo).toBe('titulo Meu\nservico a')
    // O que o arquivo tinha antes não passa por cima do que foi escrito depois.
    await waitFor(() => expect(area().value).toBe('titulo Meu\nservico a'))
    expect(gravados.filter((patch) => patch.text?.includes('Do agente'))).toEqual([])

    gravarPorFora('titulo Outro\nservico a', { name: fileName })
    await titulo('Outro')
  })

  it('pedido que não chega ao terminal não finge que chegou', async () => {
    disco('')
    render(<Canvas inicial={{ text: '' }} extras={{ agents: [{ id: 't1', label: 'Revisor' }], onSendToAgent: async () => false }} />)
    fireEvent.click(screen.getByRole('button', { name: 'Pedir a um agente', expanded: false }))
    fireEvent.click(screen.getByRole('button', { name: 'Revisor' }))
    expect(await screen.findByText('O pedido não chegou ao terminal do agente.')).toBeTruthy()
  })
})

import { memo, useEffect, useRef, useState } from 'react'
import { Handle, NodeResizer, Position, useReactFlow, type NodeProps } from '@xyflow/react'
import { Bot, Code2, Copy, FolderOpen, Link2, Loader2, Network, TriangleAlert, Unlink } from 'lucide-react'
import { copiarTexto } from '../../shared/ipc/copy-text'
import { resultadoDeIpc } from '../../shared/ipc/ipc-result'
import { janelaDe } from '../../shared/janelas/multijanela'
import { LIMITE_DE_LETRAS } from '../diagrama/desenhar'
import { useDiagrama } from '../hooks/useDiagrama'
import { useFileNodeDocument } from '../hooks/useFileNodeDocument'
import { NODE_MIN_SIZE } from '../services/node-geometry'
import type { DiagramNodeData } from '../types'
import { BlocoDestacavel } from './BlocoDestacavel'
import { useEstaNaMesa } from './bloco-na-mesa'
import { DiagramaDesenho } from './diagrama/DiagramaDesenho'
import { DiagramaEditor } from './diagrama/DiagramaEditor'
import type { LinkableAgent } from './FileNode'
import { NodeHeader } from './NodeHeader'

type DiagramNodeDataWithHandlers = DiagramNodeData & {
  onDataChange?: (nodeId: string, patch: Partial<DiagramNodeData>) => void
  /** Terminais abertos no canvas, a quem dá para pedir o desenho. */
  agents?: LinkableAgent[]
  /** Envia o texto ao terminal; `false` quando ele não chegou. */
  onSendToAgent?: (agentId: string, text: string) => Promise<boolean>
}

const EXEMPLO = `titulo Meu diagrama

pessoa voce "Você"
servico sistema "Sistema" "O que ele faz"

voce -> sistema : usa
`

const AVISO_MS = 12_000

/**
 * Bloco Diagrama: um texto curto (DSL, ASCII ou JSON) vira o desenho da arquitetura, com posição automática.
 *
 * O texto mora em `data.text`, como na nota. Ligado a um arquivo (um do projeto, em `filePath`, ou um da pasta
 * do app, em `fileName`, criado para um agente gravar), o arquivo é a fonte e `text` guarda a última cópia: é ela
 * que aparece se o arquivo sumir, e é ela que viaja na exportação do canvas.
 */
function DiagramNodeComponent({ id, data, selected }: NodeProps) {
  const nodeData = (data ?? {}) as DiagramNodeDataWithHandlers
  // Na mesa não há canvas embaixo: a roda e o arrasto são sempre do desenho.
  const naMesa = useEstaNaMesa(id)
  const { text = '', filePath, fileName, fileLabel, label, agents = [], onDataChange, onSendToAgent } = nodeData
  const { deleteElements } = useReactFlow()
  const [editando, setEditando] = useState(false)
  const [menuAberto, setMenuAberto] = useState(false)
  const [aviso, setAviso] = useState<{ texto: string; falhou: boolean } | null>(null)
  const menu = useRef<HTMLDivElement>(null)

  const ligado = Boolean(filePath || fileName)
  const documento = useFileNodeDocument({ filePath, fileName })
  // Arquivo ainda não lido, vazio, sumido ou no meio de uma gravação: vale a última cópia.
  const doArquivo = documento.loaded ? documento.content : ''
  const texto = doArquivo || text
  const { desenho, erros, texto: textoDesenhado } = useDiagrama(id, texto, filePath)

  // A cópia só acompanha o que cabe num diagrama: um arquivo enorme escolhido por engano não vai para o canvas salvo.
  const copiar = doArquivo !== '' && doArquivo !== text && doArquivo.length <= LIMITE_DE_LETRAS
  useEffect(() => {
    if (copiar) onDataChange?.(id, { text: doArquivo })
  }, [copiar, doArquivo, id, onDataChange])

  useEffect(() => {
    if (!aviso) return undefined
    const fim = setTimeout(() => setAviso(null), AVISO_MS)
    return () => clearTimeout(fim)
  }, [aviso])

  useEffect(() => {
    if (!menuAberto) return undefined
    const fechar = (event: PointerEvent | KeyboardEvent) => {
      if ('key' in event ? event.key === 'Escape' : !menu.current?.contains(event.target as Node)) setMenuAberto(false)
    }
    const janela = janelaDe(menu.current)
    janela.addEventListener('pointerdown', fechar)
    janela.addEventListener('keydown', fechar)
    return () => {
      janela.removeEventListener('pointerdown', fechar)
      janela.removeEventListener('keydown', fechar)
    }
  }, [menuAberto])

  const escrever = (novo: string) => {
    if (ligado) documento.save(novo)
    onDataChange?.(id, { text: novo })
  }

  const ligarArquivo = async () => {
    const escolhido = await resultadoDeIpc(() => window.felixo?.textFiles?.pick(), 'Não foi possível abrir o arquivo.')
    if (!escolhido.ok) return setAviso({ texto: escolhido.message, falhou: true })
    const { canceled, path, name } = escolhido.value
    if (canceled || !path) return
    onDataChange?.(id, { filePath: path, fileLabel: name, fileName: undefined })
  }

  const soltarArquivo = () => onDataChange?.(id, { text: texto, filePath: undefined, fileLabel: undefined, fileName: undefined })

  /** O arquivo em que o agente grava: o já ligado, ou um novo na pasta do app, como o do bloco de Arquivo. */
  const arquivoDoAgente = async () => {
    if (ligado && documento.absolutePath) return documento.absolutePath
    // Um arquivo por bloco: soltar e pedir de novo reaproveita o mesmo.
    const name = `diagrama-${id.replace(/[^\w-]/g, '')}.md`
    const criado = await resultadoDeIpc(() => window.felixo?.canvasFiles?.write({ name, content: texto }), 'Não foi possível criar o arquivo do diagrama.')
    if (!criado.ok) throw new Error(criado.message)
    const achado = await resultadoDeIpc(() => window.felixo?.canvasFiles?.resolve({ name }), 'Não foi possível achar o arquivo do diagrama.')
    if (!achado.ok || !achado.value.path) throw new Error(achado.ok ? 'Não foi possível achar o arquivo do diagrama.' : achado.message)
    onDataChange?.(id, { fileName: name })
    return achado.value.path
  }

  /** Sem agente, copia o pedido para colar onde a pessoa quiser. */
  const pedir = async (agente?: LinkableAgent) => {
    setMenuAberto(false)
    try {
      const { montarPedido } = await import('../diagrama/pedido')
      const pedido = montarPedido(await arquivoDoAgente())
      if (!agente) {
        const copia = await copiarTexto(pedido)
        setAviso(
          copia.ok
            ? { texto: 'Pedido copiado. Cole no agente aberto na pasta do projeto que você quer desenhar.', falhou: false }
            : { texto: copia.message, falhou: true },
        )
        return
      }
      const chegou = await onSendToAgent?.(agente.id, pedido)
      setAviso(
        chegou
          ? { texto: `Pedido enviado para ${agente.label}. O desenho aparece aqui quando ele gravar.`, falhou: false }
          : { texto: 'O pedido não chegou ao terminal do agente.', falhou: true },
      )
    } catch (error) {
      setAviso({ texto: error instanceof Error ? error.message : 'Não foi possível montar o pedido.', falhou: true })
    }
  }

  const vazio = !texto.trim()
  const errosDoTexto = vazio ? [] : erros
  const botaoDoCabecalho = 'felixo-btn-icon nodrag rounded-sm p-0.5 opacity-70 hover:bg-black/20 hover:opacity-100 aria-pressed:bg-white/16 aria-pressed:opacity-100'
  const botao = 'felixo-btn inline-flex items-center gap-1.5 rounded-sm bg-white/10 px-2.5 py-1.5 text-xs text-(--f-core-white) hover:bg-white/16'

  return (
    <div className="felixo-canvas-card felixo-canvas-card-drawing flex h-full w-full flex-col overflow-hidden rounded-lg border border-white/10 bg-(--f-core-graphite) text-zinc-200 shadow-xl">
      <NodeResizer isVisible={selected} minWidth={NODE_MIN_SIZE.diagram.width} minHeight={NODE_MIN_SIZE.diagram.height} />
      <Handle type="target" position={Position.Left} />
      <BlocoDestacavel id={id} titulo={label || 'Diagrama'}>
        <NodeHeader
          icon={<Network size={13} />}
          editableValue={label ?? ''}
          placeholder="Diagrama"
          onTitleChange={(novo) => onDataChange?.(id, { label: novo })}
          className="bg-white/4 text-(--f-core-white)"
          onRemove={() => void deleteElements({ nodes: [{ id }] })}
        >
          <button
            type="button"
            className={botaoDoCabecalho}
            onClick={() => setEditando((aberto) => !aberto)}
            aria-pressed={editando}
            aria-label="Texto do diagrama"
            title={editando ? 'Fechar o texto' : 'Abrir o texto'}
          >
            <Code2 size={13} />
          </button>
          <button
            type="button"
            className={botaoDoCabecalho}
            onClick={() => void ligarArquivo()}
            aria-label="Ligar a um arquivo"
            title="Ligar a um arquivo .dsl, .ascii ou .json do projeto"
          >
            <FolderOpen size={13} />
          </button>
          <button
            type="button"
            className={botaoDoCabecalho}
            // O pointerdown fecharia o menu antes de o clique alternar.
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => setMenuAberto((aberto) => !aberto)}
            aria-expanded={menuAberto}
            aria-label="Pedir a um agente"
            title="Pedir o desenho a um agente"
          >
            <Bot size={13} />
          </button>
        </NodeHeader>

        {ligado && (
          <div className="nodrag flex items-center gap-1.5 border-b border-white/10 bg-white/4 px-2 py-1 text-[11px] text-(--f-core-secondary)">
            <Link2 size={11} className="shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 truncate" title={documento.absolutePath}>
              {filePath ? `Acompanha ${fileLabel || filePath}` : 'Acompanha o arquivo em que o agente grava'}
            </span>
            <button type="button" className="felixo-btn-icon rounded-sm p-0.5 hover:bg-white/10 hover:text-(--f-core-white)" onClick={soltarArquivo} aria-label="Soltar do arquivo" title="Soltar do arquivo (o texto fica no bloco)">
              <Unlink size={11} />
            </button>
          </div>
        )}
        {(documento.error || documento.saveError) && (
          <p role="alert" className="nodrag border-b border-[color-mix(in_srgb,var(--color-error)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-error)_14%,transparent)] px-2 py-1 text-[11px] text-theme-error">
            {documento.saveError || `${documento.error} Este é o último texto lido; escolha o arquivo de novo ou solte.`}
          </p>
        )}
        {aviso && (
          <p role="status" className={`nodrag border-b border-white/10 bg-white/4 px-2 py-1 text-[11px] ${aviso.falhou ? 'text-theme-error' : 'text-(--f-core-white-soft)'}`}>
            {aviso.texto}
          </p>
        )}

        <div className="felixo-bloco-tela @container relative flex min-h-0 flex-1 flex-col">
          {menuAberto && (
            <div
              ref={menu}
              role="group"
              aria-label="Pedir o desenho"
              className="nodrag nowheel nopan absolute top-1.5 right-1.5 z-10 max-h-[calc(100%-12px)] w-60 overflow-auto rounded-md border border-white/10 bg-(--f-surface-floating) py-1 text-xs shadow-xl"
            >
              <p className="px-2.5 py-1 text-[11px] text-(--f-core-secondary)">
                {agents.length > 0 ? 'Quem lê o projeto e escreve o desenho?' : 'Nenhum agente aberto no canvas.'}
              </p>
              {agents.map((agente) => (
                <button key={agente.id} type="button" className="felixo-btn-flat flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-(--f-core-white) hover:bg-white/10" onClick={() => void pedir(agente)}>
                  <Bot size={12} className="shrink-0 opacity-60" aria-hidden />
                  <span className="min-w-0 truncate">{agente.label}</span>
                </button>
              ))}
              <button type="button" className="felixo-btn-flat flex w-full items-center gap-2 border-t border-white/10 px-2.5 py-1.5 text-left text-(--f-core-white) hover:bg-white/10" onClick={() => void pedir()}>
                <Copy size={12} className="shrink-0 opacity-60" aria-hidden />
                Copiar o pedido
              </button>
            </div>
          )}

          <div className="flex min-h-0 flex-1 flex-col @xl:flex-row">
            <div className="flex min-h-0 min-w-0 flex-[3] flex-col">
              {!vazio && desenho && errosDoTexto.length > 0 && (
                <button
                  type="button"
                  onClick={() => setEditando(true)}
                  className="felixo-btn-flat nodrag flex items-center gap-1.5 bg-[color-mix(in_srgb,var(--color-error)_14%,transparent)] px-2.5 py-1 text-left text-[11px] text-theme-error"
                >
                  <TriangleAlert size={12} className="shrink-0" aria-hidden />
                  <span className="min-w-0 truncate">
                    {errosDoTexto[0].linha > 0 ? `Erro na linha ${errosDoTexto[0].linha}. ` : ''}Este é o último desenho certo.
                  </span>
                </button>
              )}
              {vazio ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 overflow-auto bg-(--f-surface-panel) p-4 text-center">
                  <Network size={26} className="shrink-0 text-(--f-core-secondary)" aria-hidden />
                  <p className="max-w-80 text-xs text-(--f-core-secondary)">
                    Um agente lê o projeto e escreve um texto curto. Aqui o texto vira o desenho da arquitetura.
                  </p>
                  <div className="nodrag flex flex-wrap justify-center gap-1.5">
                    <button type="button" className={botao} onPointerDown={(event) => event.stopPropagation()} onClick={() => setMenuAberto(true)}>
                      <Bot size={13} aria-hidden /> Pedir a um agente
                    </button>
                    <button type="button" className={botao} onClick={() => void ligarArquivo()}>
                      <FolderOpen size={13} aria-hidden /> Abrir arquivo
                    </button>
                    <button
                      type="button"
                      className={botao}
                      onClick={() => {
                        escrever(EXEMPLO)
                        setEditando(true)
                      }}
                    >
                      <Code2 size={13} aria-hidden /> Escrever
                    </button>
                  </div>
                </div>
              ) : desenho ? (
                <DiagramaDesenho desenho={desenho} selecionado={selected || naMesa} />
              ) : textoDesenhado === null ? (
                <p role="status" className="flex flex-1 items-center justify-center gap-2 bg-(--f-surface-panel) text-xs text-(--f-core-secondary)">
                  <Loader2 size={14} className="animate-spin" aria-hidden /> Desenhando…
                </p>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 overflow-auto bg-(--f-surface-panel) p-4 text-center text-xs">
                  <p className="max-w-96 text-theme-error">
                    {errosDoTexto[0]?.linha > 0 && <strong>Linha {errosDoTexto[0].linha}. </strong>}
                    {errosDoTexto[0]?.mensagem}
                  </p>
                  {!editando && (
                    <button type="button" className={`nodrag ${botao}`} onClick={() => setEditando(true)}>
                      <Code2 size={13} aria-hidden /> Abrir o texto
                    </button>
                  )}
                </div>
              )}
            </div>
            {editando && (
              <div className="flex min-h-0 min-w-0 flex-[2] flex-col border-t border-white/10 @xl:border-t-0 @xl:border-l">
                <DiagramaEditor texto={texto} erros={errosDoTexto} somenteLeitura={Boolean(documento.error)} aoEscrever={escrever} />
              </div>
            )}
          </div>
        </div>
      </BlocoDestacavel>
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

export const DiagramNode = memo(DiagramNodeComponent)

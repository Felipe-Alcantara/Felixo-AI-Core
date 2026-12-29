'use strict'

/**
 * @module canvas-agent-read
 * Fatia 1 (leitura) da task "Canvas — agentes leem e editam qualquer
 * elemento do canvas": um agente lista os elementos da instância atual e lê
 * o conteúdo de um deles — terminal, nota, arquivo. Escrita fica para uma
 * fatia futura (o próprio roteiro da task pede leitura primeiro).
 *
 * Puro e testável: recebe os nós já carregados (`canvasRepository.list()`),
 * as sessões de terminal já carregadas (`terminalLogStore.getSessions()`) e
 * uma função de redação — nunca abre o repositório nem o store sozinho, quem
 * monta essas dependências é o handler IPC (`agent-canvas-read-ipc-handlers.cjs`).
 */

const path = require('node:path')
const { redactUrlSecrets } = require('./url-secret-redaction.cjs')
const { mediaMimeTypeFromFileName } = require('./media-mime-types.cjs')

/** Tipos com leitura suportada nesta fatia. Os demais respondem `ok:false` com uma mensagem clara, não um erro. */
const TIPOS_SUPORTADOS = new Set(['terminal', 'note', 'file', 'diagram', 'notionTasks'])

const MAX_LINHAS_TERMINAL_PADRAO = 200
const MAX_TAREFAS_NOTION = 200
const MAX_TEXTO_TAREFA = 200

/**
 * Rótulo curto pra cada nó, pro `canvas-listar` — a mesma heurística que os
 * cabeçalhos dos blocos já usam (label explícito, senão um resumo do tipo).
 *
 * @param {{ id: string, type: string, data?: Record<string, unknown> }} node
 * @returns {string}
 */
function descreverElemento(node) {
  const data = node.data && typeof node.data === 'object' ? node.data : {}
  const label = typeof data.label === 'string' && data.label.trim() ? data.label.trim() : null

  if (label) return label
  if (node.type === 'note') return primeriaLinha(typeof data.text === 'string' ? data.text : '') || 'Nota sem título'
  if (node.type === 'file') return (typeof data.fileLabel === 'string' && data.fileLabel) || path.basename(String(data.filePath || data.fileName || '')) || 'Arquivo'
  if (node.type === 'diagram') return 'Diagrama'
  // O que o agente lê pode seguir para o provedor: a URL sai sem tokens.
  if (node.type === 'webpage') return typeof data.url === 'string' ? redactUrlSecrets(data.url) : 'Página web'
  return node.type
}

function primeriaLinha(texto) {
  const linha = texto.split(/\r?\n/).find((item) => item.trim())
  return linha ? linha.trim().slice(0, 80) : ''
}

/**
 * @param {Array<{ id: string, type: string, data?: Record<string, unknown> }>} nodes
 * @returns {Array<{ id: string, type: string, label: string, leituraSuportada: boolean }>}
 */
function listarElementos(nodes) {
  return nodes.map((node) => ({
    id: node.id,
    type: node.type,
    label: descreverElemento(node),
    leituraSuportada: TIPOS_SUPORTADOS.has(node.type),
  }))
}

/**
 * Concatena os chunks de uma sessão de terminal (na ordem que
 * `terminalLogStore.getSessions()` já entrega) e devolve só as últimas
 * `maxLinhas` linhas — ler um terminal alheio inteiro, com milhares de
 * linhas de scrollback, não é o que "ler o terminal" costuma significar.
 *
 * @param {{ chunks?: Array<{ chunk?: string }> }} session
 * @param {number} maxLinhas
 * @returns {string}
 */
function ultimasLinhasDaSessao(session, maxLinhas) {
  return ultimasLinhasDoTexto((session?.chunks ?? []).map((chunk) => chunk?.chunk ?? '').join(''), maxLinhas)
}

function ultimasLinhasDoTexto(textoCompleto, maxLinhas) {
  // Sem isso, um texto terminado em \n (o caso comum) split em N+1 "linhas"
  // — a última sempre vazia — e a linha de verdade mais antiga das N pedidas
  // seria descartada no lugar dela.
  const semQuebraFinal = textoCompleto.replace(/\r?\n$/, '')
  if (!semQuebraFinal) return ''
  const linhas = semQuebraFinal.split(/\r?\n/)
  return linhas.slice(-Math.max(1, maxLinhas)).join('\n')
}

/**
 * Lê o conteúdo de um elemento do canvas pelo id.
 *
 * @param {{
 *   id: string,
 *   nodes: Array<{ id: string, type: string, data?: Record<string, unknown> }>,
 *   terminalSessions: Array<{ sessionId: string, chunks?: Array<{ chunk?: string }> }>,
 *   lerTerminalDoPty?: ((id: string) => Promise<string | null>) | null,
 *   readFile: (absolutePath: string) => Promise<string>,
 *   redact: (text: string) => string,
 *   canvasFilesDir: string,
 *   maxLinhasTerminal?: number,
 * }} options
 * @returns {Promise<{ ok: boolean, id: string, type?: string, label?: string, content?: string, message?: string }>}
 */
async function lerElemento({ id, nodes, terminalSessions, lerTerminalDoPty = null, readFile, redact, canvasFilesDir, lerTarefasNotion = null, maxLinhasTerminal = MAX_LINHAS_TERMINAL_PADRAO }) {
  const node = nodes.find((item) => item.id === id)
  if (!node) {
    return { ok: false, id, message: `Nenhum elemento com id "${id}" neste canvas.` }
  }

  const label = descreverElemento(node)
  const data = node.data && typeof node.data === 'object' ? node.data : {}

  if (node.type === 'terminal') {
    // Terminal do canvas: a saída vive no PTY (`canvas:<id>`), já como texto de tela.
    const tela = lerTerminalDoPty ? await lerTerminalDoPty(id) : null
    if (tela) {
      return { ok: true, id, type: node.type, label, content: redact(ultimasLinhasDoTexto(tela, maxLinhasTerminal)) }
    }
    // Alternativa: sessões do chat legado, cujo sessionId é o id do nó.
    const session = terminalSessions.find((item) => item.sessionId === id)
    if (!session) {
      return { ok: true, id, type: node.type, label, content: '', message: 'Terminal sem saída registrada ainda.' }
    }
    return {
      ok: true,
      id,
      type: node.type,
      label,
      content: redact(ultimasLinhasDaSessao(session, maxLinhasTerminal)),
      ...(session.historyTruncated && {
        message: 'O começo desta execução foi descartado pelo teto de 256 MB: a saída deste terminal está incompleta.',
      }),
    }
  }

  // O diagrama ligado a um arquivo guarda em `text` a última cópia dele.
  if (node.type === 'note' || node.type === 'diagram') {
    return { ok: true, id, type: node.type, label, content: redact(typeof data.text === 'string' ? data.text : '') }
  }

  if (node.type === 'file') {
    if (data.fileKind === 'image' || data.image?.kind === 'generated-image' || data.image?.kind === 'local-image') {
      const imagem = resolverCaminhoDoArquivo(data, canvasFilesDir)
      return {
        ok: true,
        id,
        type: node.type,
        label,
        content: '',
        message: imagem
          ? `Este bloco é uma imagem. Abra o arquivo com a sua ferramenta de leitura de imagens: ${imagem}`
          : 'Este bloco aponta para uma imagem sem arquivo.',
      }
    }
    const caminho = resolverCaminhoDoArquivo(data, canvasFilesDir)
    if (caminho && mediaMimeTypeFromFileName(caminho)) {
      return { ok: true, id, type: node.type, label, content: '', message: `Este bloco é um áudio ou vídeo: ${caminho}` }
    }
    if (!caminho) {
      return { ok: false, id, type: node.type, label, message: 'Este bloco de arquivo ainda não aponta pra nenhum caminho.' }
    }
    try {
      const conteudo = await readFile(caminho)
      return { ok: true, id, type: node.type, label, content: redact(conteudo) }
    } catch (error) {
      return { ok: false, id, type: node.type, label, message: `Não foi possível ler o arquivo: ${error instanceof Error ? error.message : String(error)}` }
    }
  }

  if (node.type === 'notionTasks') {
    const connectionId = typeof data.notionConnectionId === 'string' ? data.notionConnectionId.trim() : ''
    const dataSourceId = typeof data.notionDataSourceId === 'string' ? data.notionDataSourceId.trim() : ''
    if (!connectionId || !dataSourceId) {
      return { ok: false, id, type: node.type, label, message: 'Este bloco de tarefas ainda não tem uma database escolhida.' }
    }
    try {
      const cache = await lerTarefasNotion({ connectionId, dataSourceId })
      if (!cache?.lastSuccessAt && !cache?.tasks?.length) {
        return { ok: false, id, type: node.type, label, message: 'Ainda não há tarefas guardadas deste bloco: peça à pessoa para sincronizá-lo no app.' }
      }
      return { ok: true, id, type: node.type, label, content: redact(formatarTarefasNotion(cache)) }
    } catch (error) {
      return { ok: false, id, type: node.type, label, message: `Não foi possível ler as tarefas guardadas: ${error instanceof Error ? error.message : String(error)}` }
    }
  }

  return { ok: false, id, type: node.type, label, message: `Tipo de bloco "${node.type}" ainda não tem leitura nesta fatia da task.` }
}

/**
 * Texto do cache local (o app não consulta o Notion para isto). Só os campos
 * que o bloco mostra: as demais propriedades podem trazer dados de pessoas.
 *
 * @param {{ tasks?: Array<Record<string, any>>, lastSuccessAt?: string | null }} cache
 * @returns {string}
 */
function formatarTarefasNotion({ tasks = [], lastSuccessAt }) {
  const visiveis = tasks
    .filter((task) => !task.archived)
    .sort((a, b) => Number(a.completed) - Number(b.completed) || String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
  const linhas = visiveis.slice(0, MAX_TAREFAS_NOTION).map((task) => {
    const detalhes = [task.status, task.priority && `prioridade ${task.priority}`, task.dueDate && `prazo ${task.dueDate}`]
      .filter(Boolean)
      .join(' · ')
    const texto = String(task.text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXTO_TAREFA)
    return [
      `- [${task.completed ? 'x' : ' '}] ${task.title}${detalhes ? ` (${detalhes})` : ''}`,
      texto && `  ${texto}`,
      task.url && `  ${redactUrlSecrets(task.url)}`,
    ].filter(Boolean).join('\n')
  })
  const omitidas = visiveis.length - linhas.length
  return [
    `Cópia local, última sincronização: ${lastSuccessAt ?? 'desconhecida'}. ${visiveis.length} tarefa(s).`,
    ...linhas,
    omitidas > 0 && `(${omitidas} tarefa(s) omitida(s))`,
  ].filter(Boolean).join('\n')
}

/**
 * `fileName` é relativo à pasta de arquivos do app (bloco que o próprio
 * canvas criou); `filePath` é absoluto (bloco apontando pra um arquivo que
 * já existia). Mutuamente exclusivos — ver `FileNodeData`.
 *
 * @param {Record<string, unknown>} data
 * @param {string} canvasFilesDir
 * @returns {string}
 */
function resolverCaminhoDoArquivo(data, canvasFilesDir) {
  if (typeof data.filePath === 'string' && data.filePath.trim()) return data.filePath.trim()
  if (typeof data.fileName === 'string' && data.fileName.trim()) return path.join(canvasFilesDir, data.fileName.trim())
  return ''
}

module.exports = {
  TIPOS_SUPORTADOS,
  MAX_LINHAS_TERMINAL_PADRAO,
  descreverElemento,
  lerElemento,
  listarElementos,
  resolverCaminhoDoArquivo,
  ultimasLinhasDaSessao,
}

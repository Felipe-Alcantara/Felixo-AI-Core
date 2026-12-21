'use strict'

/**
 * O consumo de uma conversa do Codex ou do Gemini, lido do arquivo que a própria
 * CLI grava. Só números, modelo e horário saem daqui: o conteúdo da conversa não
 * é guardado nem enviado. O Claude tem caminho próprio (status line).
 */

const fs = require('node:fs')
const path = require('node:path')

const { toUsageMetrics } = require('./agent-usage-codex-local.cjs')

const FIM_INICIAL = 512 * 1024
const FIM_MAXIMO = 4 * 1024 * 1024
// shortcut: a conversa do Gemini é relida inteira a cada mudança; acima disto fica sem número.
const GEMINI_MAXIMO = 25 * 1024 * 1024

const numero = (valor) => (typeof valor === 'number' && Number.isFinite(valor) ? valor : null)
const texto = (valor) => (typeof valor === 'string' && valor.trim() ? valor.trim().slice(0, 100) : null)

function listar(pasta, fileSystem) {
  try {
    return fileSystem.readdirSync(pasta, { withFileTypes: true })
  } catch {
    return []
  }
}

function json(linha) {
  try {
    return JSON.parse(linha)
  } catch {
    return null
  }
}

/** `sessions/<ano>/<mês>/<dia>/rollout-…-<id>.jsonl`, do dia mais recente para trás. */
function findCodexRollout(codexHome, sessionId, fileSystem = fs) {
  const sufixo = `-${sessionId}.jsonl`
  const descer = (pasta, nivel) => {
    const itens = listar(pasta, fileSystem).sort((a, b) => b.name.localeCompare(a.name))
    for (const item of itens) {
      const alvo = path.join(pasta, item.name)
      if (nivel < 3 && item.isDirectory()) {
        const achado = descer(alvo, nivel + 1)
        if (achado) return achado
      } else if (nivel === 3 && item.name.endsWith(sufixo)) {
        return alvo
      }
    }
    return null
  }
  return descer(path.join(codexHome, 'sessions'), 0)
}

function lerFim(arquivo, bytes, fileSystem) {
  const descritor = fileSystem.openSync(arquivo, 'r')
  try {
    const { size } = fileSystem.fstatSync(descritor)
    const tamanho = Math.min(size, bytes)
    const buffer = Buffer.alloc(tamanho)
    fileSystem.readSync(descritor, buffer, 0, tamanho, size - tamanho)
    return { conteudo: buffer.toString('utf8'), inteiro: tamanho === size }
  } finally {
    fileSystem.closeSync(descritor)
  }
}

/** @returns leitura da sessão ou `null` quando o arquivo ainda não tem contagem. */
function readCodexSession(arquivo, anterior = null, fileSystem = fs) {
  for (let bytes = FIM_INICIAL; ; bytes *= 2) {
    const { conteudo, inteiro } = lerFim(arquivo, bytes, fileSystem)
    const linhas = conteudo.split('\n')
    let contagem = null
    let cota = null
    let contexto = null
    for (let i = linhas.length - 1; i >= 0 && !(contagem && cota && contexto); i -= 1) {
      // Barato primeiro: linhas de conversa podem ter centenas de KB.
      if (!linhas[i].includes('"token_count"') && !linhas[i].includes('"turn_context"')) continue
      const entrada = json(linhas[i])
      if (entrada?.type === 'turn_context') contexto ??= entrada.payload
      if (entrada?.payload?.type !== 'token_count') continue
      if (entrada.payload.info?.total_token_usage) contagem ??= entrada
      if (entrada.payload.rate_limits) cota ??= entrada.payload.rate_limits
    }
    if (!contagem && !inteiro && bytes < FIM_MAXIMO) continue
    if (!contagem) return null

    const info = contagem.payload.info
    const total = info.total_token_usage
    const cache = numero(total.cached_input_tokens)
    const entradaTotal = numero(total.input_tokens)
    const janela = numero(info.model_context_window)
    const noContexto = numero(info.last_token_usage?.total_tokens)
    return {
      measuredAt: Number.isFinite(Date.parse(contagem.timestamp)) ? new Date(contagem.timestamp).toISOString() : new Date().toISOString(),
      session: {
        tokens: {
          input: entradaTotal === null ? null : entradaTotal - (cache ?? 0),
          output: numero(total.output_tokens),
          cacheRead: cache,
          cacheWrite: numero(total.cache_write_input_tokens),
          reasoning: numero(total.reasoning_output_tokens),
          total: numero(total.total_tokens),
        },
        contextTokens: noContexto,
        contextUsedPercent: janela && noContexto !== null ? Math.min(100, Math.round((noContexto / janela) * 1000) / 10) : null,
        contextWindowTokens: janela,
        costUsdEquivalent: null,
        model: texto(contexto?.model) ?? anterior?.session?.model ?? null,
        effort: texto(contexto?.effort) ?? anterior?.session?.effort ?? null,
        fastMode: false,
      },
      accountWindows: cota ? toUsageMetrics(cota) : [],
    }
  }
}

/** `~/.gemini/tmp/<projeto>/chats/session-…-<8 primeiros do id>.json(l)`. */
function findGeminiSession(homeDir, sessionId, fileSystem = fs) {
  const raiz = path.join(homeDir, '.gemini', 'tmp')
  const trecho = String(sessionId).slice(0, 8)
  for (const projeto of listar(raiz, fileSystem)) {
    const chats = path.join(raiz, projeto.name, 'chats')
    for (const item of listar(chats, fileSystem)) {
      if (!item.name.includes(trecho) || !/\.jsonl?$/.test(item.name)) continue
      const arquivo = path.join(chats, item.name)
      const descritor = fileSystem.openSync(arquivo, 'r')
      try {
        const inicio = Buffer.alloc(2048)
        const lidos = fileSystem.readSync(descritor, inicio, 0, inicio.length, 0)
        if (inicio.toString('utf8', 0, lidos).includes(sessionId)) return arquivo
      } finally {
        fileSystem.closeSync(descritor)
      }
    }
  }
  return null
}

function readGeminiSession(arquivo, _anterior = null, fileSystem = fs) {
  if (fileSystem.statSync(arquivo).size > GEMINI_MAXIMO) return null
  const conteudo = fileSystem.readFileSync(arquivo, 'utf8')
  // O formato antigo é um JSON só; o novo, uma mensagem por linha, regravada enquanto cresce.
  const inteiro = arquivo.endsWith('.json') ? json(conteudo) : null
  const registros = inteiro ? (inteiro.messages ?? []) : conteudo.split('\n').map(json)
  const porMensagem = new Map()
  registros.forEach((registro, indice) => {
    if (registro?.type === 'gemini' && registro.tokens) porMensagem.set(registro.id ?? indice, registro)
  })
  if (porMensagem.size === 0) return null

  const mensagens = [...porMensagem.values()]
  const somar = (campo) => mensagens.reduce((soma, m) => soma + (numero(m.tokens[campo]) ?? 0), 0)
  const cache = somar('cached')
  const ultima = mensagens[mensagens.length - 1]
  return {
    measuredAt: Number.isFinite(Date.parse(ultima.timestamp)) ? new Date(ultima.timestamp).toISOString() : fileSystem.statSync(arquivo).mtime.toISOString(),
    session: {
      tokens: { input: somar('input') - cache, output: somar('output'), cacheRead: cache, cacheWrite: null, reasoning: somar('thoughts'), total: somar('total') },
      contextTokens: null,
      contextUsedPercent: null,
      contextWindowTokens: null,
      costUsdEquivalent: null,
      model: texto(ultima.model),
      effort: null,
      fastMode: false,
    },
    // A Gemini CLI não publica cota fora da sessão interativa.
    accountWindows: [],
  }
}

module.exports = { findCodexRollout, findGeminiSession, readCodexSession, readGeminiSession }

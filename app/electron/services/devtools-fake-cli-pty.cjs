'use strict'

/**
 * @module devtools-fake-cli-pty
 * PTY roteirizado no processo principal, só para a instância de automação.
 *
 * O PTY falso que o smoke já usa vive no renderer
 * (`src/features/canvas/terminal/mock-terminal-session-store.ts`): a saída dele
 * nunca passa pelo `onData` do {@link module:pty-process-manager}, que é onde a
 * cadeia de contas escuta as falhas do terminal. Para o smoke provar o caminho
 * de verdade (onData do main → vigia → serviço → IPC → tela) sem abrir CLI
 * nenhuma, este módulo entra no lugar do `node-pty` como `spawnPty` do
 * `PtyProcessManager`, com a mesma superfície que ele usa: `pid`, `onData`,
 * `onExit`, `write`, `resize` e `kill`.
 *
 * Comportamento:
 * - imprime um banner e o prompt (com o marcador da CLI pedida: `❯` no Claude
 *   Code, `›` nas outras), e ecoa o que recebe, como um terminal;
 * - como nas CLIs de tela cheia, só o CR (Enter) envia; o LF (Shift+Enter,
 *   Ctrl+J, texto de várias linhas) é linha nova, sem prompt. CR LF na mesma
 *   escrita é um Enter só;
 * - uma mensagem enviada que seja **exatamente** um dos gatilhos faz a
 *   "CLI" imprimir a frase real do Codex ou do Claude, tirada do vocabulário versionado
 *   (`__fixtures__/cli-failure-vocabulary.json`), em 3 pedaços e com CSI de
 *   cursor no meio, como o TUI redesenha. A mensagem precisa ser só o gatilho:
 *   o contexto de passagem colado num bloco novo pode repetir o texto do bloco
 *   antigo, e isso não pode disparar outra falha;
 * - `__felixo_smoke_volume__` enche o terminal com mais de 256 KB (o Histórico
 *   arquivado tem o que "Carregar mais") e `__felixo_smoke_continua_sozinho__`
 *   desenha o Claude esperando o limite com a continuação automática armada: a
 *   partir daí cada escrita recebida aparece na tela, e um Esc sozinho a cancela;
 * - os gatilhos do smoke de links imprimem hyperlinks OSC 8 (um texto na tela,
 *   outro destino, e um `file:` que o app recusa) ou uma saída em streaming,
 *   linha a linha, para o menu de link ser testado com a tela rolando;
 * - outros dois ligam e desligam o mouse tracking, como a Claude Code e o
 *   Codex fazem, para o menu de link ser testado com o gesto retido pelo
 *   renderer;
 * - os gatilhos do smoke de atalhos anunciam por OSC 7501 um pedido de
 *   permissão ou derrubam o "processo" com código 1, para os avisos do app;
 * - `__felixo_smoke_gravacao_<nome>__` limpa a tela e toca uma gravação real
 *   de CLI (`scripts/record-terminal-fixture.cjs`), com os intervalos
 *   encurtados, para o smoke da Leitura ler a tela que a CLI desenharia. A
 *   pasta vem de `FELIXO_DEVTOOLS_TERMINAL_RECORDINGS`; o nome só aceita
 *   `letras-letras`, nunca um caminho;
 * - toda saída é assíncrona e em ordem, como no `node-pty` (nunca dentro do
 *   `write` de quem chamou);
 * - `kill` encerra com um único `onExit`, e nada é escrito depois dele.
 *
 * Também expõe um executor falso da checagem de login, com a saída real do
 * `codex login status`, para a elegibilidade da cadeia ser injetada na mesma
 * instância. Nenhuma CLI real roda.
 *
 * Carregado só por `core/devtools-fake-cli-pty-guard.cjs` (porta de depuração
 * válida **e** `FELIXO_DEVTOOLS_FAKE_CLI_PTY=1`). O app normal nunca carrega
 * este arquivo.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vocabulary = require('../__fixtures__/cli-failure-vocabulary.json')

const CSI = '\u001b['
const PROMPT = '› '
// O app só reconhece a entrada do Claude Code por `❯`/`>`: com `›`, o texto inicial esperava o prazo de 60 s.
const CLAUDE_PROMPT = '❯ '
const BANNER =
  '[Felixo] CLI roteirizada da instância de automação.\r\n' +
  'Nenhum processo externo foi iniciado.\r\n\r\n'
/** Intervalo entre os pedaços de uma frase roteirizada. */
const DEFAULT_CHUNK_DELAY_MS = 20
/** Longe de qualquer PID real; o manager nunca usa o PID do PTY. */
const FAKE_PID_BASE = 4_000_000
/** `signal` do `onExit` quando `kill()` vem sem sinal (padrão do node-pty). */
const DEFAULT_KILL_SIGNAL = 'SIGHUP'
/**
 * O que chega do teclado e não é texto: setas, colagem entre colchetes e as
 * respostas do próprio terminal às perguntas da CLI — a cor de fundo (OSC
 * 10/11, que o Codex pergunta ao abrir), DCS. Uma CLI de verdade as consome;
 * ecoadas, sujariam a linha e o próximo gatilho não dispararia.
 */
const INPUT_ESCAPE_PATTERN = /^\u001b(?:\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|P[^\u001b]*(?:\u001b\\)?|\[[0-?]*[ -/]*[@-~]|O.|.)?/
const PRINTABLE_RUN = /^[^\u0000-\u001f\u007f]+/
const WINDOWS_EXECUTABLE_SUFFIX = /\.(?:exe|cmd|bat|ps1)$/i

/**
 * Gatilho digitado → frase no vocabulário versionado; o começo do id é o
 * provedor, e a vigia só a detecta num bloco desse provedor. Só frases que
 * valem no terminal (`terminal: true`), senão a vigia do PTY as ignoraria.
 */
const SMOKE_TRIGGER_PHRASES = Object.freeze({
  __felixo_smoke_limite__: 'codex.limit.purchase-credits',
  __felixo_smoke_rede__: 'codex.network.stream-disconnected',
  __felixo_smoke_401__: 'codex.auth.access-token-not-refreshed',
  __felixo_smoke_extra_usage__: 'claude.limit.out-of-extra-usage-resets',
})

const OSC = '\u001b]'
const STRING_TERMINATOR = '\u001b\\'

/** Hyperlink OSC 8: `text` na tela, `url` como destino. */
function osc8(url, text) {
  return `${OSC}8;;${url}${STRING_TERMINATOR}${text}${OSC}8;;${STRING_TERMINATOR}`
}

/**
 * Gatilhos do smoke de links (sessão D). O primeiro link diz um host na tela e
 * leva a outro, o caso em que só o menu mostra o destino de verdade. O
 * segundo é um arquivo local, que o app mostra, explica e não abre.
 */
const SMOKE_LINK_OUTPUTS = Object.freeze({
  __felixo_smoke_osc8__:
    `Destino disfarçado: ${osc8('https://example.com/destino-real', 'banco.example')}\r\n` +
    `Arquivo local: ${osc8('file:///etc/hosts', 'hosts do sistema')}\r\n`,
})
/**
 * URL longa desenhada como a Claude Code real desenha uma resposta (captura
 * de 05/10/2026, Claude Code 2.1.285, Windows/ConPTY): `● ` e a URL até a
 * margem; a primeira quebra é dura (a CLI reposiciona o cursor na coluna 3,
 * aqui `\r\n` + recuo) e, daí em diante, o recuo de dois espaços entra no
 * fluxo e quebra junto — linhas marcadas `isWrapped` com o recuo dentro do
 * texto. É o caso em que o `WebLinksAddon` sozinho só via a primeira linha.
 * O desenho acompanha a largura atual do terminal.
 */
const SMOKE_WRAPPED_URL_TRIGGER = '__felixo_smoke_url_quebrada__'
const SMOKE_WRAPPED_URL_INDENT = '  '

function smokeWrappedUrl(cols) {
  const width = Math.max(20, cols - SMOKE_WRAPPED_URL_INDENT.length)
  const segments = []
  while (segments.join('/').length < width * 3 + 10) segments.push(`segmento${String(segments.length + 1).padStart(2, '0')}`)
  return `https://example.com/felixo/url-quebrada/${segments.join('/')}?origem=agente#fim`
}

/** Bytes que desenham `smokeWrappedUrl(cols)` como a Claude Code real. */
function renderWrappedUrlLikeClaude(cols) {
  const url = smokeWrappedUrl(cols)
  const width = Math.max(20, cols - SMOKE_WRAPPED_URL_INDENT.length)
  const pieces = []
  for (let index = 0; index < url.length; index += width) pieces.push(url.slice(index, index + width))
  return `● ${pieces[0]}\r\n${pieces.slice(1).map((piece) => SMOKE_WRAPPED_URL_INDENT + piece).join('')}\r\n`
}

/** Imprime linhas de saída por alguns segundos: a tela rola sob o menu aberto. */
const SMOKE_STREAM_TRIGGER = '__felixo_smoke_stream__'
/**
 * As mesmas linhas, fora da tela cheia e como uma resposta do Codex: `•` na primeira e recuo nas outras.
 * Sobre a gravação de uma CLI de tela alternativa (Codex 0.180), as de cima caem na caixa de digitação, e
 * sem o `•` a Leitura não sabe que é o agente falando.
 */
const SMOKE_PARAGRAPHS_TRIGGER = '__felixo_smoke_paragrafos__'
const SMOKE_STREAM_LINES = 60
const SMOKE_STREAM_LINE_DELAY_MS = 50

/**
 * Liga e desliga o mouse tracking, como a Claude Code e o Codex fazem ao
 * desenhar a tela cheia: `?1000` pede o relato de cada clique ao processo e
 * `?1006` pede as coordenadas em SGR (`CSI < … M`), que a leitura de escapes
 * do prompt descarta em vez de ecoar como texto. Com o modo ligado, o
 * renderer retém o `mousedown` e devolve o gesto como sintético
 * (`terminal-mouse-selection.ts`): é o caminho em que o smoke prova, no app
 * real, que um toque no link ainda abre o menu de destino. O `off` devolve o
 * terminal ao estado de shell, para os passos seguintes não herdarem o modo.
 */
const SMOKE_MOUSE_TRACKING_OUTPUTS = Object.freeze({
  __felixo_smoke_mouse_on__: `${CSI}?1000h${CSI}?1006h`,
  __felixo_smoke_mouse_off__: `${CSI}?1000l${CSI}?1006l`,
})

/** Gatilho que enche o terminal: três páginas de 256 KB do Histórico arquivado. */
const SMOKE_VOLUME_TRIGGER = '__felixo_smoke_volume__'
const SMOKE_VOLUME_LINES = 8_000
const SMOKE_VOLUME_CHUNK_LINES = 1_000

/** Claude esperando o limite: a continuação automática armada, e o que ele mostra depois do Esc. */
const SMOKE_AUTO_CONTINUE_TRIGGER = '__felixo_smoke_continua_sozinho__'
/** Liga e desliga o eco de cada escrita como ela chegou: o smoke confere o que foi junto e o que foi separado. */
const SMOKE_WRITES_TRIGGER = '__felixo_smoke_escritas__'
const autoContinueHistory = () => [
  readVocabularyPhrase('claude.limit.hit-5-hour-limit'),
  readVocabularyPhrase('claude.limit.set-to-continue-automatically'),
]
const SMOKE_AUTO_CONTINUE_ARMED = [
  ...autoContinueHistory(),
  CLAUDE_PROMPT,
  readVocabularyPhrase('claude.limit.footer-limit-resets'),
  '    Continuing automatically at 1:34pm · Esc to cancel',
  '',
].join('\r\n')
const SMOKE_AUTO_CONTINUE_CANCELLED = `${CSI}2J${CSI}H${[
  ...autoContinueHistory(),
  '● Automatic continue cancelled · /rate-limit-options to re-arm',
  CLAUDE_PROMPT,
  '',
].join('\r\n')}`

/**
 * Gatilhos do smoke de atalhos (sessão S), para o `Alt+N` ter avisos de verdade:
 * a CLI anuncia por OSC 7501 que trabalha e depois que pede permissão; ou o
 * processo cai com erro. A pausa dá tempo de a tela ver o terminal trabalhando.
 */
const SMOKE_PERMISSION_TRIGGER = '__felixo_smoke_pede_permissao__'
const SMOKE_PERMISSION_OUTPUTS = Object.freeze(
  ['state=working', 'state=blocked:kind=permission'].map((status) => `\u001b]7501;${status}:app=claude-code\u001b\\`),
)
const SMOKE_CRASH_TRIGGER = '__felixo_smoke_cai_com_erro__'
const SMOKE_STATUS_DELAY_MS = 300

/** Gatilho da gravação: o nome é o do arquivo, sem caminho nem extensão. */
const SMOKE_RECORDING_TRIGGER = /^__felixo_smoke_gravacao_([a-z]+-[a-z]+)__$/
/** Limpa histórico e tela e volta o cursor ao topo, antes da gravação. */
const CLEAR_FOR_RECORDING = `${CSI}3J${CSI}2J${CSI}H`
/** Teto do intervalo entre dois pedaços da gravação: a do Claude levaria 30 s. */
const RECORDING_MAX_DELAY_MS = 40

/**
 * Lê uma gravação da pasta das gravações. Só arquivos `<nome>.json` dessa
 * pasta, com `chunks` de `{ t, data }`.
 *
 * @param {string} name - Já validado por `SMOKE_RECORDING_TRIGGER`.
 * @param {string | undefined} dir
 * @returns {{ ok: true, chunks: { t: number, data: string }[] } | { ok: false, message: string }}
 */
function readTerminalRecording(name, dir) {
  if (!dir) return { ok: false, message: 'gravações do terminal não configuradas (FELIXO_DEVTOOLS_TERMINAL_RECORDINGS).' }
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'))
    const chunks = Array.isArray(parsed?.chunks) ? parsed.chunks : []
    if (chunks.length === 0 || !chunks.every((chunk) => typeof chunk?.data === 'string' && Number.isFinite(chunk?.t))) {
      return { ok: false, message: `gravação ${name} sem pedaços válidos.` }
    }
    return { ok: true, chunks }
  } catch (error) {
    return { ok: false, message: `gravação ${name} não foi lida (${error.code ?? error.message}).` }
  }
}

/** Saída real de `codex login status` com login pela conta do ChatGPT. */
const FAKE_CODEX_LOGIN_STATUS_OUTPUT = 'Logged in using ChatGPT\n'

/**
 * @param {string} phraseId
 * @returns {string}
 */
function readVocabularyPhrase(phraseId) {
  const provider = phraseId.split('.')[0]
  const phrase = vocabulary.providers?.[provider]?.phrases?.find((item) => item.id === phraseId)
  if (!phrase || phrase.terminal !== true || typeof phrase.example !== 'string') {
    throw new Error(`Frase ${phraseId} ausente do vocabulário ou fora do terminal.`)
  }
  return phrase.example
}

// Resolvido ao carregar: um id que sumiu do vocabulário falha no teste, não
// no meio do smoke.
const SMOKE_TRIGGER_OUTPUTS = Object.freeze(
  Object.fromEntries(
    Object.entries(SMOKE_TRIGGER_PHRASES).map(([trigger, phraseId]) => [
      trigger,
      readVocabularyPhrase(phraseId),
    ]),
  ),
)

/**
 * Parte a frase em 3 pedaços como o TUI a entrega: o primeiro corta a
 * frase-chave no meio (a vigia precisa juntar pedaços), um espaço do pedaço do
 * meio vira avanço de cursor (`CSI 1 C`, célula que não mudou) e as pontas
 * limpam a linha e escondem/mostram o cursor.
 *
 * @param {string} text - Uma linha, como a CLI a imprime.
 * @returns {string[]}
 */
function splitIntoTerminalChunks(text) {
  const words = String(text).split(' ')
  const firstCut = Math.max(1, Math.floor(words.length / 4))
  const secondCut = Math.max(firstCut + 1, Math.floor((words.length * 2) / 3))
  const groups = [
    words.slice(0, firstCut),
    words.slice(firstCut, secondCut),
    words.slice(secondCut),
  ].filter((group) => group.length > 0)

  return groups.map((group, index) => {
    const middle = index > 0 && index < groups.length - 1
    const body = middle && group.length > 1
      ? `${group[0]}${CSI}1C${group.slice(1).join(' ')}`
      : group.join(' ')
    const lead = index === 0 ? `\r${CSI}2K${CSI}?25l` : ' '
    const tail = index === groups.length - 1 ? `${CSI}K\r\n${CSI}?25h` : ''
    return `${lead}${body}${tail}`
  })
}

/**
 * Fila de saída em ordem, sempre assíncrona.
 *
 * @param {{ emit: (data: string) => void, setTimer: Function, clearTimer: Function }} deps
 */
function createOutputQueue({ emit, setTimer, clearTimer }) {
  const pending = []
  let timer = null

  function pump() {
    if (timer !== null || pending.length === 0) return
    const next = pending[0]
    timer = setTimer(() => {
      timer = null
      pending.shift()
      emit(next.data)
      pump()
    }, next.delayMs)
  }

  return {
    push(data, delayMs = 0) {
      pending.push({ data, delayMs })
      pump()
    },
    clear() {
      pending.length = 0
      if (timer !== null) {
        clearTimer(timer)
        timer = null
      }
    },
  }
}

/**
 * @param {string | undefined} signal
 * @returns {number}
 */
function signalNumber(signal) {
  const name = typeof signal === 'string' && signal ? signal : DEFAULT_KILL_SIGNAL
  return os.constants.signals[name] ?? os.constants.signals[DEFAULT_KILL_SIGNAL] ?? 1
}

/**
 * @param {unknown} value
 * @param {number} fallback
 */
function positiveDimension(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback
}

/**
 * Um PTY roteirizado: a mesma superfície do `node-pty` que o manager usa.
 *
 * @param {object} params
 * @param {object} [params.options] - Opções do `node-pty` (só `cols`/`rows` importam).
 * @param {number} params.pid
 * @param {number} params.chunkDelayMs
 * @param {Function} params.setTimer
 * @param {Function} params.clearTimer
 * @returns {import('./pty-process-manager.cjs').PtyHandle & { readonly cols: number, readonly rows: number }}
 */
function createFakeCliPty({ prompt, options = {}, pid, chunkDelayMs, setTimer, clearTimer, recordingsDir }) {
  const dataListeners = new Set()
  const exitListeners = new Set()
  let cols = positiveDimension(options.cols, 80)
  let rows = positiveDimension(options.rows, 24)
  let line = ''
  let exited = false
  let autoContinue = null
  let showWrites = false

  const output = createOutputQueue({
    emit: (data) => {
      for (const listener of [...dataListeners]) listener(data)
    },
    setTimer,
    clearTimer,
  })

  function submitLine() {
    const submitted = line
    line = ''
    output.push('\r\n')
    const trigger = submitted.trim()
    const scripted = SMOKE_TRIGGER_OUTPUTS[trigger]
    if (scripted) {
      splitIntoTerminalChunks(scripted).forEach((chunk) => output.push(chunk, chunkDelayMs))
    } else if (SMOKE_LINK_OUTPUTS[trigger]) {
      output.push(SMOKE_LINK_OUTPUTS[trigger], chunkDelayMs)
    } else if (SMOKE_MOUSE_TRACKING_OUTPUTS[trigger]) {
      output.push(SMOKE_MOUSE_TRACKING_OUTPUTS[trigger], chunkDelayMs)
    } else if (trigger === SMOKE_PERMISSION_TRIGGER) {
      SMOKE_PERMISSION_OUTPUTS.forEach((status) => output.push(status, SMOKE_STATUS_DELAY_MS))
    } else if (trigger === SMOKE_CRASH_TRIGGER) {
      setTimer(() => end({ exitCode: 1, signal: 0 }), SMOKE_STATUS_DELAY_MS)
      return
    } else if (trigger === SMOKE_WRAPPED_URL_TRIGGER) {
      output.push(renderWrappedUrlLikeClaude(cols), chunkDelayMs)
    } else if (trigger === SMOKE_STREAM_TRIGGER || trigger === SMOKE_PARAGRAPHS_TRIGGER) {
      const paragraphs = trigger === SMOKE_PARAGRAPHS_TRIGGER
      if (paragraphs) output.push(`${CSI}?1049l\r\n\r\n`, chunkDelayMs)
      for (let index = 1; index <= SMOKE_STREAM_LINES; index += 1) {
        const line = `linha ${index} de ${SMOKE_STREAM_LINES} da saída em streaming\r\n`
        output.push(paragraphs ? `${index === 1 ? '•' : ' '} ${line}\r\n` : line, SMOKE_STREAM_LINE_DELAY_MS)
      }
    } else if (trigger === SMOKE_VOLUME_TRIGGER) {
      for (let first = 1; first <= SMOKE_VOLUME_LINES; first += SMOKE_VOLUME_CHUNK_LINES) {
        const lines = Array.from({ length: SMOKE_VOLUME_CHUNK_LINES }, (_, index) =>
          `volume ${String(first + index).padStart(5, '0')} ${'-'.repeat(70)}\r\n`)
        output.push(lines.join(''), chunkDelayMs)
      }
      output.push('volume-fim\r\n', chunkDelayMs)
    } else if (trigger === SMOKE_AUTO_CONTINUE_TRIGGER) {
      autoContinue = 'armed'
      output.push(SMOKE_AUTO_CONTINUE_ARMED, chunkDelayMs)
      return
    } else if (trigger === SMOKE_WRITES_TRIGGER) {
      showWrites = !showWrites
      output.push(`[Felixo] escritas ${showWrites ? 'à vista' : 'escondidas'}\r\n`, chunkDelayMs)
    } else if (SMOKE_RECORDING_TRIGGER.test(trigger)) {
      const recording = readTerminalRecording(SMOKE_RECORDING_TRIGGER.exec(trigger)[1], recordingsDir)
      if (recording.ok) {
        output.push(CLEAR_FOR_RECORDING, chunkDelayMs)
        let previous = 0
        for (const chunk of recording.chunks) {
          output.push(chunk.data, Math.min(RECORDING_MAX_DELAY_MS, Math.max(0, chunk.t - previous)))
          previous = chunk.t
        }
        // Sem prompt: a tela fica como a CLI gravada a deixou.
        return
      }
      output.push(`[Felixo] ${recording.message}\r\n`, chunkDelayMs)
    }
    output.push(prompt)
  }

  function end(event) {
    if (exited) return
    exited = true
    // Nada do roteiro sai depois do fim, como num processo morto.
    output.clear()
    setTimer(() => {
      for (const listener of [...exitListeners]) listener(event)
    }, 0)
  }

  function handleInput(data) {
    // Cada escrita fica à vista: o smoke conta os Esc e prova que nada foi sem o clique.
    if (autoContinue === 'armed' && data === '\u001b') {
      autoContinue = 'cancelled'
      output.push(SMOKE_AUTO_CONTINUE_CANCELLED, chunkDelayMs)
    }
    if (autoContinue || showWrites) output.push(`[Felixo] recebido: ${JSON.stringify(data)}\r\n`, chunkDelayMs)
    let index = 0
    while (index < data.length) {
      const char = data[index]
      if (char === '\u001b') {
        // Setas, colagem entre colchetes e afins: nada disso é texto do prompt.
        const match = INPUT_ESCAPE_PATTERN.exec(data.slice(index))
        index += match[0].length
        continue
      }
      index += 1

      if (char === '\r') {
        submitLine()
      } else if (char === '\n') {
        // O LF do par CR LF já foi contado no Enter.
        if (data[index - 2] !== '\r') {
          line += '\n'
          output.push('\r\n')
        }
      } else if (char === '\u007f' || char === '\b') {
        // O eco não volta à linha de cima: o Backspace para na quebra.
        if (line && !line.endsWith('\n')) {
          line = Array.from(line).slice(0, -1).join('')
          output.push('\b \b')
        }
      } else if (char === '\u0003') {
        // As CLIs de tela cheia limpam a entrada; com "^C" e linha nova, a Leitura via ali uma mensagem enviada.
        line = ''
        output.push(`\r${CSI}J${prompt}`)
      } else if (char >= ' ') {
        // O trecho inteiro num eco só: um timer por letra (até 15 ms no Windows) levava minutos no contexto inicial do agente.
        const run = PRINTABLE_RUN.exec(data.slice(index - 1))[0]
        index += run.length - 1
        line += run
        output.push(run)
      }
    }
  }

  output.push(`${BANNER}${prompt}`)

  return {
    pid,
    get cols() {
      return cols
    },
    get rows() {
      return rows
    },
    onData(listener) {
      dataListeners.add(listener)
      return { dispose: () => dataListeners.delete(listener) }
    },
    onExit(listener) {
      exitListeners.add(listener)
      return { dispose: () => exitListeners.delete(listener) }
    },
    write(data) {
      if (exited) return
      handleInput(String(data ?? ''))
    },
    resize(nextCols, nextRows) {
      if (
        !Number.isFinite(nextCols) ||
        !Number.isFinite(nextRows) ||
        nextCols <= 0 ||
        nextRows <= 0
      ) {
        throw new Error('resizing must be done using positive cols and rows')
      }
      if (exited) return
      cols = nextCols
      rows = nextRows
    },
    kill(signal) {
      end({ exitCode: 0, signal: signalNumber(signal) })
    },
  }
}

/**
 * Fábrica no formato do `spawnPty` do `PtyProcessManager`. Nada é executado:
 * do comando e dos argumentos só sai o marcador do prompt (o da CLI pedida), e
 * nada do ambiente (onde moram as credenciais) é impresso.
 *
 * @param {object} [deps]
 * @param {number} [deps.chunkDelayMs] - Intervalo entre pedaços do roteiro.
 * @param {Function} [deps.setTimer] - `setTimeout` injetável (testes).
 * @param {Function} [deps.clearTimer] - `clearTimeout` injetável (testes).
 * @param {string} [deps.recordingsDir] - Pasta das gravações de CLI (padrão:
 *   `FELIXO_DEVTOOLS_TERMINAL_RECORDINGS`, que o smoke define).
 * @returns {import('./pty-process-manager.cjs').PtyFactory}
 */
function createFakeCliPtyFactory({
  chunkDelayMs = DEFAULT_CHUNK_DELAY_MS,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  recordingsDir = process.env.FELIXO_DEVTOOLS_TERMINAL_RECORDINGS,
} = {}) {
  let nextPid = FAKE_PID_BASE
  return (file, args, options) => {
    nextPid += 1
    // A CLI pedida chega embrulhada (`cmd.exe /c` no Windows, `shell -c` no macOS).
    const claude = [file, ...[args].flat()].some((part) =>
      String(part ?? '').split(/[\s'"]+/).some((word) => commandName(word) === 'claude'))
    const prompt = claude ? CLAUDE_PROMPT : PROMPT
    return createFakeCliPty({ prompt, options, pid: nextPid, chunkDelayMs, setTimer, clearTimer, recordingsDir })
  }
}

/**
 * @param {unknown} command
 * @returns {string}
 */
function commandName(command) {
  // `win32.basename` aceita `/` e `\`: o mesmo nome em qualquer sistema.
  return path.win32
    .basename(String(command ?? ''))
    .replace(WINDOWS_EXECUTABLE_SUFFIX, '')
    .toLowerCase()
}

/**
 * O Openia roteirizado: a chave vem do ambiente da conta, como no de verdade, e
 * o saldo vem do servidor falso do smoke. As linhas são as do Openia 0.2.1.
 */
async function runFakeOpenia({ args, env, openRouterUrl }) {
  const answer = (stdout) => ({ ok: true, message: 'Comando concluido.', stdout: `${stdout}\n`, stderr: '' })
  const key = env?.OPENROUTER_API_KEY
  if (args.join(' ') === 'key status --json') {
    return answer(JSON.stringify({ configured: Boolean(key), active: null, storedKeys: 0 }))
  }
  if (args.join(' ') !== 'statusline') return null
  if (!key) return answer('openia: sem chave')
  try {
    const response = await fetch(`${openRouterUrl}/api/v1/credits`, { headers: { Authorization: `Bearer ${key}` } })
    if (!response.ok) return answer('openia: uso indisponível')
    const { total_credits: total, total_usage: used } = (await response.json()).data
    return answer(`OpenRouter  usado $${used.toFixed(4)}  ·  resta $${(total - used).toFixed(2)}  (de $${total.toFixed(2)})`)
  } catch {
    return answer('openia: uso indisponível')
  }
}

/**
 * Executor falso no formato de `runBufferedCommand`: responde à checagem de
 * login do Codex com a saída real e recusa todo o resto como CLI ausente
 * (fail-closed), sem iniciar processo nenhum. O Openia só responde quando o
 * smoke sobe um OpenRouter falso em 127.0.0.1.
 *
 * @param {{ openRouterUrl?: string }} [deps] Padrão: `FELIXO_DEVTOOLS_OPENROUTER_URL`.
 * @returns {(request: { command?: string, args?: string[], env?: Record<string, string> }) => Promise<{ ok: boolean, message: string, stdout: string, stderr: string, errorCode?: string }>}
 */
function createFakeAuthCommandRunner({ openRouterUrl = process.env.FELIXO_DEVTOOLS_OPENROUTER_URL } = {}) {
  const localOpenRouter = /^http:\/\/127\.0\.0\.1:\d+$/.test(openRouterUrl ?? '')
  return async function runFakeAuthCommand({ command, args = [], env } = {}) {
    if (localOpenRouter && commandName(command) === 'openia') {
      const result = await runFakeOpenia({ args, env, openRouterUrl })
      if (result) return result
    }
    if (commandName(command) === 'codex' && args.join(' ') === 'login status') {
      return {
        ok: true,
        message: 'Comando concluido.',
        stdout: FAKE_CODEX_LOGIN_STATUS_OUTPUT,
        stderr: '',
      }
    }
    return {
      ok: false,
      message: 'Comando fora do roteiro da instância de automação; nenhuma CLI real roda aqui.',
      stdout: '',
      stderr: '',
      errorCode: 'ENOENT',
    }
  }
}

module.exports = {
  DEFAULT_CHUNK_DELAY_MS,
  FAKE_CODEX_LOGIN_STATUS_OUTPUT,
  PROMPT,
  SMOKE_AUTO_CONTINUE_TRIGGER,
  SMOKE_WRITES_TRIGGER,
  SMOKE_CRASH_TRIGGER,
  SMOKE_LINK_OUTPUTS,
  SMOKE_MOUSE_TRACKING_OUTPUTS,
  SMOKE_PERMISSION_OUTPUTS,
  SMOKE_PERMISSION_TRIGGER,
  SMOKE_RECORDING_TRIGGER,
  SMOKE_PARAGRAPHS_TRIGGER,
  SMOKE_STREAM_LINES,
  SMOKE_STREAM_TRIGGER,
  SMOKE_TRIGGER_OUTPUTS,
  SMOKE_VOLUME_TRIGGER,
  SMOKE_WRAPPED_URL_TRIGGER,
  renderWrappedUrlLikeClaude,
  smokeWrappedUrl,
  SMOKE_TRIGGER_PHRASES,
  createFakeAuthCommandRunner,
  createFakeCliPtyFactory,
  splitIntoTerminalChunks,
}

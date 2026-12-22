'use strict'

/**
 * @module agent-userscripts
 * "Tampermonkey nativo": scripts de usuário que rodam em toda página aberta
 * num bloco Página Web do canvas cujo endereço case com um padrão `@match`.
 *
 * Por que não o Tampermonkey de loja: ele depende da API `userScripts` do
 * Chrome, que o Electron não tem. Aqui o app guarda os scripts e injeta em
 * cada webview quando o DOM fica pronto (`dom-ready`) ou, com
 * `// @run-at document-start`, antes do código da página (pelo preload do
 * bloco, `webview-preload.cjs`), no mundo da página (podem mexer nas variáveis
 * dela, como no Tampermonkey) ou num mundo isolado. Só o isolado guarda
 * valores (`GM_setValue`): no da página, o site poderia ler e forjar.
 *
 * Um agente propõe o script (`felixo browser script add`); ele só é gravado e
 * só roda depois de a pessoa ler o código e aceitar. Roda com os dados da
 * página aberta (logada como ela), por isso o cartão mostra o código e o
 * alcance (`@match`) antes de qualquer coisa.
 */

const fs = require('node:fs')

const MAX_SCRIPTS = 50
const NOME_MAX = 60
const CODIGO_MAX = 100_000
const MATCH_MAX = 10
const PADRAO_MAX = 200
const MUNDOS = ['pagina', 'isolado']
/** Mundo isolado dos scripts de usuário (distinto do da leitura de DOM e das ações). */
const MUNDO_ISOLADO_SCRIPTS = 1158
const RUN_AT_INICIO = /^[ \t]*\/\/[ \t]*@run-at[ \t]+document-start[ \t]*\r?$/m
const CHAVE_MAX = 200
const VALORES_MAX = 100_000

/**
 * Padrão `@match` ao estilo do Tampermonkey: `esquema://host/caminho` com `*`
 * como curinga. Devolve a RegExp, ou lança com o motivo.
 *
 * - esquema: `http`, `https` ou `*` (os dois; nunca `file`, `data` nem `javascript`);
 * - host: `*` (qualquer), `*.exemplo.com` (o domínio e os subdomínios) ou exato, com porta opcional;
 * - caminho: obrigatório, com `*` casando qualquer trecho.
 */
function compilarPadrao(padrao) {
  if (typeof padrao !== 'string' || padrao.length === 0 || padrao.length > PADRAO_MAX) {
    throw new Error(`Padrão @match inválido (texto de 1 a ${PADRAO_MAX} caracteres).`)
  }
  const partes = /^(\*|https?):\/\/([^/]+)(\/.*)$/.exec(padrao)
  if (!partes) {
    throw new Error(`Padrão @match inválido: "${padrao}". Use esquema://host/caminho, por exemplo https://*.exemplo.com/*.`)
  }
  const [, esquema, host, caminho] = partes
  if (!/^(\*|\*\.[a-z0-9.-]+|[a-z0-9.-]+)(:\d{1,5})?$/i.test(host)) {
    throw new Error(`Host inválido no padrão @match: "${host}".`)
  }
  const escapar = (texto) => texto.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
  const esquemaRe = esquema === '*' ? 'https?' : esquema
  let hostRe
  if (host === '*') hostRe = '[^/]+'
  else if (host.startsWith('*.')) hostRe = `([^/.]+\\.)*${escapar(host.slice(2))}`
  else hostRe = escapar(host)
  const caminhoRe = caminho.split('*').map(escapar).join('.*')
  return new RegExp(`^${esquemaRe}:\\/\\/${hostRe}${caminhoRe}$`, 'i')
}

/** Alcance em linguagem humana, para o cartão: "todas as páginas" é dito com todas as letras. */
function descreverAlcance(matches) {
  return matches.some((m) => /^(\*|https?):\/\/\*\/\*$/.test(m)) ? 'TODAS as páginas web' : matches.join(', ')
}

function casaUrl(matches, url) {
  let alvo
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    alvo = `${parsed.protocol}//${parsed.host}${parsed.pathname}${parsed.search}`
  } catch {
    return false
  }
  return matches.some((padrao) => {
    try {
      return compilarPadrao(padrao).test(alvo)
    } catch {
      return false
    }
  })
}

/** Valida o que um agente propôs e devolve o registro normalizado (ainda sem id). */
function normalizarScript(dados) {
  const nome = typeof dados?.nome === 'string' ? dados.nome.trim() : ''
  if (!nome || nome.length > NOME_MAX) throw new Error(`Dê um nome ao script (até ${NOME_MAX} caracteres).`)
  const brutos = Array.isArray(dados?.match) ? dados.match : []
  if (brutos.length === 0 || brutos.length > MATCH_MAX) throw new Error(`Informe de 1 a ${MATCH_MAX} padrões @match.`)
  const match = brutos.map((m) => String(m).trim())
  match.forEach(compilarPadrao)
  const codigo = typeof dados?.codigo === 'string' ? dados.codigo : ''
  if (!codigo.trim()) throw new Error('O script está vazio.')
  if (codigo.length > CODIGO_MAX) throw new Error(`Script grande demais (máximo ${CODIGO_MAX} caracteres).`)
  const mundo = dados?.mundo === undefined ? 'pagina' : String(dados.mundo)
  if (!MUNDOS.includes(mundo)) throw new Error(`Mundo inválido: "${mundo}". Aceitos: ${MUNDOS.join(', ')}.`)
  return { nome, match, codigo, mundo, noInicio: RUN_AT_INICIO.test(codigo) }
}

/** Código que roda na página: erro do script vai ao console (aparece em `browser logs`), nunca derruba a página. */
function embrulhar(script) {
  // O nome vem de um agente: entra no código só como literal JSON, nunca colado em um template.
  const rotulo = JSON.stringify(`[felixo-script ${script.nome}]`)
  // `var` fora do try: o script pode redeclarar qualquer um destes nomes sem erro de sintaxe.
  return [
    '(function () {',
    `  var GM_log = (...a) => console.log(${rotulo}, ...a)`,
    // Em document-start o <html> pode ainda não existir: o estilo espera ele nascer.
    "  var GM_addStyle = (css) => { const s = document.createElement('style'); s.textContent = css; const por = () => (document.head || document.documentElement)?.appendChild(s); if (!por()) new MutationObserver((_, o) => { if (por()) o.disconnect() }).observe(document, { childList: true }); return s }",
    ...apiDeValores(script),
    '  try {',
    script.codigo,
    '  } catch (erro) {',
    `    console.error(${rotulo}, 'erro:', erro)`,
    '  }',
    '})()',
    `//# sourceURL=felixo-userscript-${script.id}`,
  ].join('\n')
}

/**
 * `GM_getValue`/`GM_setValue`: leitura do retrato gravado até a injeção e
 * escrita pela ponte `felixoGM`, que o preload expõe só no mundo isolado.
 * shortcut: outra aba já aberta só vê o valor novo ao recarregar; avisar as abertas se algum script precisar.
 */
function apiDeValores(script) {
  if (script.mundo !== 'isolado') {
    const recusa = JSON.stringify('GM_getValue e GM_setValue só existem em scripts instalados com --mundo=isolado.')
    return [`  var GM_getValue = () => { throw new Error(${recusa}) }`, '  var GM_setValue = GM_getValue']
  }
  const id = JSON.stringify(script.id)
  // Duas codificações: uma chave "__proto__" num literal de objeto trocaria o protótipo.
  const retrato = JSON.stringify(JSON.stringify(script.valores ?? {}))
  return [
    `  var __valores = new Map(Object.entries(JSON.parse(${retrato})))`,
    '  var GM_getValue = (chave, padrao) => (__valores.has(String(chave)) ? __valores.get(String(chave)) : padrao)',
    `  var GM_setValue = (chave, valor) => { __valores.set(String(chave), valor); globalThis.felixoGM?.set(${id}, String(chave), valor) }`,
  ]
}

/**
 * @param {{ arquivo: string, sistemaDeArquivos?: typeof fs }} opcoes
 */
function criarGerenciadorDeScripts({ arquivo, sistemaDeArquivos = fs }) {
  function ler() {
    try {
      const dados = JSON.parse(sistemaDeArquivos.readFileSync(arquivo, 'utf8'))
      return Array.isArray(dados?.scripts) ? dados.scripts : []
    } catch {
      return []
    }
  }

  function gravar(scripts) {
    sistemaDeArquivos.mkdirSync(require('node:path').dirname(arquivo), { recursive: true })
    // Grava num arquivo ao lado e troca: `GM_setValue` escreve com frequência, e um corte no meio apagaria a lista.
    sistemaDeArquivos.writeFileSync(`${arquivo}.tmp`, `${JSON.stringify({ scripts }, null, 2)}\n`, 'utf8')
    sistemaDeArquivos.renameSync(`${arquivo}.tmp`, arquivo)
  }

  return {
    listar: ler,
    adicionar(dados, { agora = new Date(), novoId = () => Math.random().toString(36).slice(2, 10) } = {}) {
      const script = normalizarScript(dados)
      const scripts = ler()
      if (scripts.length >= MAX_SCRIPTS) throw new Error(`Limite de ${MAX_SCRIPTS} scripts instalados: remova algum antes.`)
      const registro = { id: `us-${novoId()}`, ...script, ativo: true, instaladoEm: agora.toISOString() }
      gravar([...scripts, registro])
      return registro
    },
    remover(id) {
      const scripts = ler()
      if (!scripts.some((s) => s.id === id)) return false
      gravar(scripts.filter((s) => s.id !== id))
      return true
    },
    definirAtivo(id, ativo) {
      const scripts = ler()
      if (!scripts.some((s) => s.id === id)) return false
      gravar(scripts.map((s) => (s.id === id ? { ...s, ativo } : s)))
      return true
    },
    /** Valor que um script guarda. Só vale para script isolado, ligado e cujo alcance casa com a página que pediu. */
    definirValor(id, chave, valor, url) {
      const scripts = ler()
      const script = scripts.find((s) => s.id === id)
      if (!script?.ativo || script.mundo !== 'isolado' || !casaUrl(script.match, url)) return false
      if (typeof chave !== 'string' || chave.length > CHAVE_MAX) return false
      const valores = { ...script.valores, [chave]: valor }
      if (JSON.stringify(valores).length > VALORES_MAX) return false
      gravar(scripts.map((s) => (s.id === id ? { ...s, valores } : s)))
      return true
    },
    paraUrl: (url) => ler().filter((s) => s.ativo && casaUrl(s.match, url)),
  }
}

/** @type {ReturnType<typeof criarGerenciadorDeScripts> | null} */
let gerenciadorAtual = null
function definirGerenciador(gerenciador) {
  gerenciadorAtual = gerenciador
}

/** O que rodou no documento atual de cada bloco: é o que a faixa do bloco mostra. */
const rodadosPorPagina = new WeakMap()
let avisarPagina = () => {}
function definirAvisoDePagina(aviso) {
  avisarPagina = aviso
}

function rodadosDe(wc) {
  return [...(rodadosPorPagina.get(wc)?.values() ?? [])]
}

function anotarRodado(wc, script, erro) {
  const rodados = rodadosPorPagina.get(wc) ?? new Map()
  rodadosPorPagina.set(wc, rodados.set(script.id, { id: script.id, nome: script.nome, falhou: Boolean(erro) }))
  avisarPagina(wc, rodadosDe(wc))
}

/** Roda num webContents os scripts que casam com o endereço dele. Devolve quantos rodaram. */
async function executarScriptsEm(wc, gerenciador = gerenciadorAtual, aoRodar = () => {}, filtro = () => true) {
  if (!gerenciador || !wc || wc.isDestroyed?.()) return 0
  const url = wc.getURL?.() ?? ''
  let rodados = 0
  for (const script of gerenciador.paraUrl(url).filter(filtro)) {
    try {
      const codigo = embrulhar(script)
      if (script.mundo === 'isolado') await wc.executeJavaScriptInIsolatedWorld(MUNDO_ISOLADO_SCRIPTS, [{ code: codigo }])
      else await wc.executeJavaScript(codigo)
      rodados += 1
      aoRodar(wc, script)
    } catch (erro) {
      aoRodar(wc, script, erro)
    }
  }
  return rodados
}

/**
 * Liga a injeção a um webview: `document-start` quando o preload pede (uma vez
 * por documento novo, antes da página) e o resto quando o DOM fica pronto.
 * Os canais são do próprio webContents (`wc.ipc`): o guarda de remetente do
 * `ipcMain` recusa tudo que não vem da janela principal.
 */
function observarScripts(wc, aoRodar = () => {}) {
  if (!wc || typeof wc.on !== 'function') return
  const rodou = (alvo, script, erro) => {
    anotarRodado(alvo, script, erro)
    aoRodar(alvo, script, erro)
  }
  wc.ipc?.on('userscripts:document-start', (event) => {
    // Documento novo: zera a lista da página anterior.
    rodadosPorPagina.delete(wc)
    avisarPagina(wc, [])
    let lista = []
    try {
      const scripts = gerenciadorAtual?.paraUrl(event.senderFrame?.url ?? '').filter((s) => s.noInicio) ?? []
      lista = scripts.map((script) => ({ mundo: script.mundo, codigo: embrulhar(script) }))
      for (const script of scripts) rodou(wc, script)
    } catch (erro) {
      console.error('[felixo] scripts de document-start:', erro)
    }
    // Sempre responde: o preload espera parado por este valor.
    event.returnValue = lista
  })
  wc.ipc?.on('userscripts:set-value', (event, pedido) => {
    try {
      gerenciadorAtual?.definirValor(pedido?.id, pedido?.chave, pedido?.valor, event.senderFrame?.url ?? '')
    } catch (erro) {
      console.error('[felixo] GM_setValue:', erro)
    }
  })
  wc.on('dom-ready', () => void executarScriptsEm(wc, gerenciadorAtual, rodou, (s) => !s.noInicio))
}

module.exports = {
  CODIGO_MAX,
  MAX_SCRIPTS,
  MUNDOS,
  MUNDO_ISOLADO_SCRIPTS,
  anotarRodado,
  casaUrl,
  compilarPadrao,
  criarGerenciadorDeScripts,
  definirAvisoDePagina,
  definirGerenciador,
  descreverAlcance,
  embrulhar,
  executarScriptsEm,
  normalizarScript,
  observarScripts,
  rodadosDe,
}

'use strict'

/**
 * MCP que o Storybook do próprio projeto serve (`@storybook/addon-mcp`, em
 * `http://localhost:<porta>/mcp`, só enquanto o Storybook está aberto). Não se
 * instala nem se cadastra: o app o reconhece pela pasta do agente e o entrega só
 * aos agentes daquele projeto (`mcp-injection.cjs`).
 */

const fs = require('node:fs')
const path = require('node:path')

const ADDON = '@storybook/addon-mcp'
const MAINS = ['js', 'cjs', 'mjs', 'ts', 'cts', 'mts', 'jsx', 'tsx'].map((extensao) => `main.${extensao}`)
const PORTA_PADRAO = 6006
const PRAZO_MS = 5_000
const ANSI = /\x1b(?:\][^\x07\x1b]*(?:\x07|\x1b\\)|\[[0-9;?]*[a-zA-Z])/g

// A porta vem de um projeto que pode não ser confiável: sem a faixa, o package.json dele
// apontaria o agente para outro serviço local desta máquina.
function porta6000(valor) {
  const porta = Number(valor)
  return porta >= 6000 && porta <= 6999 ? porta : null
}

function lerTexto(arquivo) {
  try {
    return fs.readFileSync(arquivo, 'utf8')
  } catch {
    return null
  }
}

/** O `package.json` mais perto da pasta do agente: é ele que diz qual é o projeto. */
function projetoDe(cwd) {
  for (let pasta = cwd; ; pasta = path.dirname(pasta)) {
    const texto = lerTexto(path.join(pasta, 'package.json'))
    if (texto !== null) {
      try {
        return { pasta, pacote: JSON.parse(texto) }
      } catch {
        return null
      }
    }
    if (path.dirname(pasta) === pasta) return null
  }
}

// O Storybook muda de porta quando a dele está ocupada: o aviso de pronto, no terminal, diz a real.
// O 10 anuncia `localhost`; o 11, `127.0.0.1`.
function portaNaSaida(saida) {
  const achados = [...saida.replace(ANSI, '').matchAll(/storybook[\s\S]{0,600}?Local:\s*http:\/\/(?:localhost|127\.0\.0\.1):(\d+)/gi)]
  return porta6000(achados.at(-1)?.[1])
}

/**
 * O projeto com Storybook da pasta `cwd`, ou null. `addon` diz se ele serve o MCP.
 * `saidas(pasta)` devolve a saída dos terminais do app abertos nela.
 */
function detectarStorybook(cwd, { saidas = () => [] } = {}) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return null
  const projeto = projetoDe(cwd)
  if (!projeto) return null
  const { pasta, pacote } = projeto
  const dependencias = { ...pacote?.dependencies, ...pacote?.devDependencies }
  const script = String(pacote?.scripts?.storybook ?? '')
  if (!dependencias.storybook && !dependencias[ADDON] && !/\bstorybook\b/.test(script)) return null

  const config = script.match(/(?:^|\s)(?:-c|--config-dir)[\s=]+["']?([^\s"']+)/)?.[1] ?? '.storybook'
  const addon = Boolean(dependencias[ADDON]) && MAINS.some((nome) => lerTexto(path.resolve(pasta, config, nome))?.includes(ADDON))
  const doTerminal = saidas(pasta).map(portaNaSaida).filter(Boolean).at(-1)
  const declarada = porta6000(script.match(/(?:^|\s)(?:-p|--port)[\s=]*(\d+)/)?.[1])
  return { pasta, addon, porta: doTerminal ?? declarada ?? PORTA_PADRAO }
}

/** O Storybook no formato de um servidor do registro, que as três CLIs já sabem receber. */
function servidorDoStorybook({ porta }) {
  return { id: 'storybook', nome: 'Storybook do projeto', transporte: 'http', url: `http://localhost:${porta}/mcp`, cabecalhos: {}, secretValues: {} }
}

/** `pronto`, `fechado` ou `porta-ocupada` (quem responde ali não é o Storybook desta pasta). */
async function estadoDoStorybook({ pasta, porta }, { fetchImpl = fetch, prazoMs = PRAZO_MS } = {}) {
  let resposta
  try {
    // O índice das stories, e não o /mcp: diz se está no ar e de qual projeto é.
    resposta = await fetchImpl(`http://localhost:${porta}/index.json`, { signal: AbortSignal.timeout(prazoMs) })
  } catch {
    return 'fechado'
  }
  try {
    if (!resposta.ok) return 'porta-ocupada'
    const stories = Object.values((await resposta.json()).entries)
    const daqui = stories.length === 0 || stories.slice(0, 20).some((story) => fs.existsSync(path.resolve(pasta, story.importPath)))
    return daqui ? 'pronto' : 'porta-ocupada'
  } catch {
    return 'porta-ocupada'
  }
}

/** O que o bloco do agente mostra; null fora de um projeto com Storybook. */
async function situacaoDoStorybook(cwd, opcoes = {}) {
  const projeto = detectarStorybook(cwd, opcoes)
  if (!projeto) return null
  return { pasta: projeto.pasta, porta: projeto.porta, estado: projeto.addon ? await estadoDoStorybook(projeto, opcoes) : 'sem-addon' }
}

module.exports = { detectarStorybook, estadoDoStorybook, servidorDoStorybook, situacaoDoStorybook }

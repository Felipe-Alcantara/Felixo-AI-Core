#!/usr/bin/env node
'use strict'

/**
 * Apaga as pastas `felixo-*` antigas que testes e roteiros deixaram no temporário do sistema.
 *
 *   node scripts/limpar-temporarios.cjs            só lista e conta por prefixo
 *   node scripts/limpar-temporarios.cjs --apagar   apaga (guarde a saída como log)
 *
 * Só entra pasta com nome de `mkdtemp` (seis caracteres no fim, ou o `-remoto.git` que o
 * smoke dos painéis põe ao lado) e sem mudança há mais de 24 horas. As de nome fixo do app
 * (`felixo-ai-core`, `felixo-ai-core-devtools`, `felixo-downloads`), os arquivos soltos e os
 * nomes feitos à mão ficam.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { removeTreeSync } = require('./build-output.cjs')

const NOME_DE_MKDTEMP = /^felixo-(?:.*-)?[A-Za-z0-9]{6}(?:-remoto\.git)?$/
const IDADE_MINIMA_MS = 24 * 60 * 60_000

/** Pastas `felixo-*` de `dir` (link e arquivo não contam). */
function listarPastas(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entrada) => entrada.isDirectory() && entrada.name.startsWith('felixo-'))
    .map((entrada) => entrada.name)
}

function antiga(pasta, agora) {
  try {
    const { mtimeMs, birthtimeMs } = fs.lstatSync(pasta)
    return agora - Math.max(mtimeMs, birthtimeMs) > IDADE_MINIMA_MS
  } catch {
    return false // sumiu entre a listagem e a consulta
  }
}

function limpar({ dir = os.tmpdir(), apagar = false, agora = Date.now(), escrever = console.log } = {}) {
  const pastas = listarPastas(dir)
  const antigas = pastas.filter(
    (nome) => NOME_DE_MKDTEMP.test(nome) && antiga(path.join(dir, nome), agora),
  )
  const porPrefixo = new Map()
  let apagadas = 0

  for (const nome of antigas) {
    const prefixo = nome.replace(/-(?:\d+-)?[A-Za-z0-9]{6}(?:-remoto\.git)?$/, '')
    porPrefixo.set(prefixo, (porPrefixo.get(prefixo) ?? 0) + 1)
    if (!apagar) {
      escrever(nome)
      continue
    }
    const alvo = path.join(dir, nome)
    try {
      // No Windows, pasta em uso (arquivo aberto ou pasta atual de um processo) não renomeia:
      // a ida e volta falha antes de apagar qualquer coisa, e ela fica inteira.
      fs.renameSync(alvo, `${alvo}.sonda`)
      fs.renameSync(`${alvo}.sonda`, alvo)
      removeTreeSync(alvo)
      apagadas += 1
      escrever(nome)
    } catch (error) {
      escrever(`ficou ${nome} (${error.code ?? error.message})`)
    }
  }

  const depois = apagar ? listarPastas(dir).length : pastas.length
  escrever(`\nAntigas por prefixo (${porPrefixo.size}):`)
  for (const [prefixo, total] of [...porPrefixo].sort((a, b) => b[1] - a[1])) {
    escrever(`  ${total} ${prefixo}`)
  }
  escrever(`Pastas felixo-* em ${dir}: ${pastas.length} antes, ${depois} depois.`)
  escrever(
    apagar
      ? `Apagadas ${apagadas} de ${antigas.length}.`
      : `Nada foi apagado. ${antigas.length} sairiam com --apagar.`,
  )
  return { antes: pastas.length, antigas: antigas.length, apagadas, depois }
}

/** Apagar só a pedido explícito; `--dry-run` vence, e opção desconhecida não passa em silêncio. */
function querApagar(args) {
  const estranha = args.find((arg) => arg !== '--apagar' && arg !== '--dry-run')
  if (estranha) throw new Error(`opção desconhecida: ${estranha} (use --apagar ou --dry-run)`)
  return args.includes('--apagar') && !args.includes('--dry-run')
}

module.exports = { limpar, querApagar }

if (require.main === module) {
  try {
    limpar({ apagar: querApagar(process.argv.slice(2)) })
  } catch (error) {
    console.error(`[limpar-temporarios] ${error.message}`)
    process.exitCode = 1
  }
}

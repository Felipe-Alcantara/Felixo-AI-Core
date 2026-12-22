#!/usr/bin/env node
'use strict'

/**
 * Coleta semanal das métricas da divulgação. A API de tráfego do GitHub só guarda
 * 14 dias, então cada coleta vira um arquivo com data em docs/divulgacao/metricas/.
 * Uso: node scripts/coletar-metricas-divulgacao.cjs [--repo dono/nome] [--saida pasta]
 * Precisa do `gh` autenticado; o tráfego pede escrita no repositório (ou, em token
 * fine-grained, "Administration: read"). Sem isso o resto é salvo e a saída é 1.
 * Roda toda semana pelo workflow metricas-divulgacao.yml.
 */

const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const argumento = (nome, padrao) => {
  const i = process.argv.indexOf(nome)
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : padrao
}
const repo = argumento('--repo', 'Felipe-Alcantara/Felixo-AI-Core')
const pastaSaida = path.resolve(argumento('--saida', path.join(__dirname, '..', 'docs', 'divulgacao', 'metricas')))

const gh = (rota, extra = []) =>
  JSON.parse(execFileSync('gh', ['api', ...extra, rota], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }))

/** Junta as páginas de uma lista (`--paginate` devolve um JSON por página). */
function ghLista(rota) {
  const bruto = execFileSync('gh', ['api', '--paginate', rota], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  return bruto.replace(/\]\s*\[/g, ',').trim() ? JSON.parse(bruto.replace(/\]\s*\[/g, ',')) : []
}

/** Classifica o arquivo da release: o instalador novo e a atualização não se misturam na leitura. */
function tipoDoArquivo(nome) {
  if (/^latest.*\.yml$/.test(nome)) return 'atualizacao-latest-yml'
  if (/\.blockmap$/.test(nome)) return 'ignorado'
  if (/\.dmg$/.test(nome)) return 'instalador-dmg'
  if (/\.(exe|msi|AppImage|deb|rpm|zip)$/.test(nome)) return 'instalador-outros'
  return 'outros'
}

function baixados(releases) {
  const porTipo = {}
  const porArquivo = {}
  for (const release of releases) {
    for (const asset of release.assets ?? []) {
      const tipo = tipoDoArquivo(asset.name)
      porTipo[tipo] = (porTipo[tipo] ?? 0) + asset.download_count
      porArquivo[asset.name] = (porArquivo[asset.name] ?? 0) + asset.download_count
    }
  }
  const maiores = Object.entries(porArquivo)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
  return { porTipo, maioresArquivos: Object.fromEntries(maiores), releases: releases.length }
}

// O tráfego pede mais permissão que o resto: a recusa não pode custar a foto semanal dos downloads.
function coletarTrafego(gh) {
  try {
    return {
      visitas: gh(`repos/${repo}/traffic/views`),
      clones: gh(`repos/${repo}/traffic/clones`),
      origens: gh(`repos/${repo}/traffic/popular/referrers`),
      caminhos: gh(`repos/${repo}/traffic/popular/paths`),
    }
  } catch {
    return null
  }
}

function montarColeta(gh, ghLista) {
  const dados = gh(`repos/${repo}`)
  const issues = ghLista(`repos/${repo}/issues?state=all&per_page=100`)
  const deFora = issues.filter((item) => item.user?.type !== 'Bot' && !['OWNER', 'MEMBER', 'COLLABORATOR'].includes(item.author_association))
  return {
    coletadoEm: new Date().toISOString(),
    repositorio: repo,
    interesse: { estrelas: dados.stargazers_count, forks: dados.forks_count, observadores: dados.subscribers_count },
    valor: {
      issuesAbertasTotal: dados.open_issues_count,
      issuesEPrsDeFora: deFora.length,
      prsDeFora: deFora.filter((item) => item.pull_request).length,
    },
    trafego14Dias: coletarTrafego(gh),
    downloads: baixados(ghLista(`repos/${repo}/releases?per_page=100`)),
  }
}

/** Grava a coleta do dia; uma sem tráfego não passa por cima de um arquivo que já existe. */
function gravar(coleta, pasta) {
  fs.mkdirSync(pasta, { recursive: true })
  const arquivo = path.join(pasta, `${coleta.coletadoEm.slice(0, 10)}.json`)
  if (!coleta.trafego14Dias && fs.existsSync(arquivo)) return null
  fs.writeFileSync(arquivo, `${JSON.stringify(coleta, null, 2)}\n`)
  return arquivo
}

function main() {
  const coleta = montarColeta(gh, ghLista)
  const arquivo = gravar(coleta, pastaSaida)
  if (arquivo) console.log(`Coleta salva em ${arquivo}`)
  if (!coleta.trafego14Dias) {
    console.error('Tráfego não coletado (ver o erro do gh acima): a série perde os dias que passarem de 14.')
    process.exitCode = 1
  }
}

if (require.main === module) main()

module.exports = { tipoDoArquivo, baixados, montarColeta, gravar }

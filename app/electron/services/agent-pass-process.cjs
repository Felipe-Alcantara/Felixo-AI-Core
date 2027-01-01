'use strict'

/**
 * @module agent-pass-process
 * O crachá do terminal para um comando do Codex, que recebe só uma marca no lugar dele.
 *
 * No macOS e no Linux o Codex grava o que o terminal exporta, em texto, em `shell_snapshots`. Desligar essa
 * função tira do agente o que a pessoa põe no `.zshrc` e no `.bashrc` (medido: o node do nvm e o python do
 * pyenv viram os do sistema). O que a configuração dele define fica fora do arquivo, a partir da 0.158.0:
 * por isso o app define ali a marca, e o `felixo` lê o crachá no ambiente do próprio Codex, um processo acima.
 */

const { execFileSync } = require('node:child_process')
const fs = require('node:fs')

const { CRACHA_ENV, CRACHA_NO_PROCESSO } = require('./agent-request-credential.cjs')

/** Shell, script e sub-agente entre o comando e o Codex; passa disso só uma cadeia que não é a dele. */
const MAXIMO_DE_PROCESSOS = 20
const CRACHA_NO_AMBIENTE = new RegExp(`(?:^|[\\0 ])${CRACHA_ENV}=([a-z]+\\.[0-9a-f]{64})`)

/** O pai e o ambiente de um processo da mesma pessoa. No macOS só o `ps` mostra os dois. */
function lerProcesso(pid) {
  if (process.platform === 'linux') {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
    // O nome do processo vai entre parênteses e pode ter espaço e parêntese.
    const pai = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1])
    return { pai, ambiente: fs.readFileSync(`/proc/${pid}/environ`, 'latin1') }
  }
  const linha = execFileSync('/bin/ps', ['eww', '-o', 'ppid=,command=', '-p', String(pid)], {
    encoding: 'latin1',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  return { pai: Number.parseInt(linha, 10), ambiente: linha }
}

/** O ambiente do comando, com o crachá no lugar da marca. Sem achar, o pedido sai sem autor e a pessoa responde. */
function comCrachaDoProcesso(env, { pid = process.ppid, ler = lerProcesso } = {}) {
  if (env[CRACHA_ENV] !== CRACHA_NO_PROCESSO) return env
  try {
    for (let atual = pid, i = 0; atual > 1 && i < MAXIMO_DE_PROCESSOS; i += 1) {
      const { pai, ambiente } = ler(atual)
      const cracha = CRACHA_NO_AMBIENTE.exec(ambiente)?.[1]
      if (cracha) return { ...env, [CRACHA_ENV]: cracha }
      atual = pai
    }
  } catch {
    // O processo saiu, ou a caixa de areia do Codex nega a leitura.
  }
  return env
}

module.exports = { comCrachaDoProcesso }

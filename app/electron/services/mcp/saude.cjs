'use strict'

/**
 * @module mcp/saude
 * Um só lugar para o estado dos MCPs do cadastro e para o processo dos que o app
 * mantém no ar. Processo vivo não é servidor saudável (medido em 15/10/2026:
 * vivo e sem escutar): vale o endereço responder ao `initialize`.
 *
 * Estados: iniciando, pronto, falhou, precisa-login e desconhecido (ainda não
 * testado). Só os MCPs de endereço local são olhados sozinhos; os remotos e os
 * stdio, que custam um processo ou uma ida à internet, só quando a pessoa testa.
 */

const { appText } = require('../../core/app-locale.cjs')
const fs = require('node:fs')
const path = require('node:path')

const { killProcessTree } = require('../../core/process-tree.cjs')
const { REDACTED, redactSecrets } = require('../secret-redaction.cjs')
const { checkMcpHealth } = require('./mcp-health.cjs')
const { ID_PATTERN, ehEnderecoLocal } = require('./mcp-registry.cjs')

const INTERVALO_MS = 10_000
// Servidor local que o app não abriu (o WhatsApp, por exemplo) é de outro programa: o app só olha de vez em quando.
const INTERVALO_ALHEIO_MS = 60_000
const PRAZO_SONDA_MS = 5_000
// Quanto um servidor recém-aberto pode demorar até responder pela primeira vez.
const SUBIDA_MS = 60_000
// Intervalo mínimo entre uma subida e a seguinte, crescendo enquanto ele não firma.
const ESPERAS_MS = [10_000, 30_000, 60_000, 300_000]
const LOG_MAXIMO = 5 * 1024 * 1024
const LINHAS_NA_TELA = 200
const PEDE_LOGIN = () => appText('Precisa de login. No Codex, use "Entrar pelo Codex"; nos outros, o próprio agente pede no navegador.', 'Sign-in needed. In Codex, use "Sign in with Codex"; in the others, the agent itself asks in the browser.')
// O app não guarda o login do agente: entrando ou não, o endereço responde 401 para ele.
const PEDE_LOGIN_SEM_CODEX = () => appText('O endereço está no ar e pede login. Ele é feito dentro do agente: no Claude, digite /mcp.', 'The address is up and asks for sign-in. It is done inside the agent: in Claude, type /mcp.')

const supervisionavel = (server) =>
  server.execucao === 'compartilhado' && Boolean(server.comando) && server.transporte === 'http' && ehEnderecoLocal(server.url)
const vigiado = (server) => server.transporte === 'http' && ehEnderecoLocal(server.url)
const assinatura = (server) => JSON.stringify([server.comando, server.args, server.env, server.url, server.secretValues])

function createMcpSaude({
  registry,
  logsDir,
  spawn,
  fetchImpl = fetch,
  getEnv = () => process.env,
  check = checkMcpHealth,
  killTree = killProcessTree,
  platformName = process.platform,
  onChange = () => {},
  intervaloMs = INTERVALO_MS,
  now = Date.now,
}) {
  const estados = new Map() // id -> { estado, motivo, em }
  const processos = new Map() // id -> processo que o app abriu
  const falhas = new Map() // id -> sondas seguidas sem resposta
  const jaRespondeu = new Set()
  const sondadoEm = new Map() // id -> quando a vigia perguntou pela última vez
  const emCurso = new Map()
  let timer = null

  const definicao = (id) => registry.resolve([id]).find((server) => server.id === id)

  /** O que a tela recebe: cada MCP do cadastro com o estado, sem definição nem segredo. */
  function lista() {
    return registry.list().map((server) => ({
      id: server.id,
      nome: server.nome,
      emTodoAgente: server.emTodoAgente,
      supervisionado: supervisionavel(server),
      estado: 'desconhecido',
      motivo: '',
      ...estados.get(server.id),
    }))
  }

  function definir(id, estado, motivo = '') {
    const antes = estados.get(id)
    if (antes?.estado === estado && antes.motivo === motivo) return
    estados.set(id, { estado, motivo, em: now() })
    onChange(lista())
  }

  async function sondar(server, completa) {
    // A vigia manda só o `initialize`; a leitura do catálogo roda quando a pessoa testa.
    const saude = completa && ['ferramenta', 'notion'].includes(server.saude?.tipo) ? server.saude : { tipo: 'ferramenta' }
    const prazo = completa ? {} : { timeoutMs: PRAZO_SONDA_MS }
    const resposta = await check({ server, saude, spawn, fetchImpl, env: getEnv(), platformName, killTree, ...prazo })
    if (!resposta.ok) {
      if (resposta.precisaLogin) return { estado: 'precisa-login', motivo: server.agentesSemSuporte?.includes('codex') ? PEDE_LOGIN_SEM_CODEX() : PEDE_LOGIN() }
      const mudo = resposta.semResposta && server.url
      return {
        estado: 'falhou',
        motivo: mudo ? appText(`O servidor não responde em ${new URL(server.url).host}.`, `The server does not answer at ${new URL(server.url).host}.`) : resposta.message,
        semResposta: resposta.semResposta,
      }
    }
    if (server.saude?.tipo !== 'dependencia') return { estado: 'pronto' }
    const dependencia = await check({ server, saude: server.saude, fetchImpl, timeoutMs: PRAZO_SONDA_MS })
    if (dependencia.ok) return { estado: 'pronto' }
    // O app não manda senha à dependência: pedir uma não prova que ela está fora (nem que está bem).
    if (dependencia.precisaLogin) return { estado: 'pronto', motivo: appText('O que ele precisa pede senha: o app não conferiu a sessão.', 'What it needs asks for a password: the app did not check the session.') }
    const detalhe = server.saude.ajuda ?? dependencia.message
    return { estado: 'falhou', motivo: appText(`O servidor responde, mas o que ele precisa não está pronto. ${detalhe}`, `The server answers, but what it needs is not ready. ${detalhe}`) }
  }

  async function aplicar(server, { estado, motivo, semResposta }) {
    const { id } = server
    const processo = processos.get(id)
    if (!semResposta) {
      falhas.delete(id)
      jaRespondeu.add(id)
      if (processo) Object.assign(processo, { respondeu: true, reinicios: 0 })
      return definir(id, estado, motivo)
    }
    const vivo = processo && !processo.encerrado
    if (vivo && !processo.respondeu && now() - processo.desde < SUBIDA_MS) return definir(id, 'iniciando', appText('Abrindo o servidor…', 'Opening the server…'))
    // Se o processo que o app abriu morreu, a causa dele vale mais que o silêncio do endereço.
    definir(id, estado, processo?.falha ? `${motivo} ${processo.falha}` : motivo)
    falhas.set(id, (falhas.get(id) ?? 0) + 1)
    if (!timer || !supervisionavel(server)) return
    // Uma resposta lenta não derruba ninguém; processo morto ou nunca aberto sobe na hora.
    const paciencia = (processo ? vivo : jaRespondeu.has(id)) ? 2 : 1
    if (falhas.get(id) < paciencia || (processo && now() < processo.esperarAte)) return
    await subir(server)
  }

  /** Sonda um MCP. `completa` (o botão Testar) também roda a ferramenta de leitura do catálogo. */
  function verificar(id, { completa = true } = {}) {
    if (emCurso.has(id)) return emCurso.get(id)
    const tarefa = (async () => {
      const server = definicao(id)
      if (!server) return
      // Abrir outra cópia de um servidor de instância única pode derrubar a sessão dele.
      if (server.transporte === 'stdio' && server.execucao === 'compartilhado') {
        return definir(id, 'desconhecido', appText('Só aceita uma instância: o app não abre outra para testar.', 'It only accepts one instance: the app does not open another one to test.'))
      }
      await aplicar(server, await sondar(server, completa))
    })()
      .catch((error) => definir(id, 'falhou', redactSecrets(appText(`Não foi possível testar: ${error.message}`, `Could not test: ${error.message}`))))
      .finally(() => emCurso.delete(id))
    emCurso.set(id, tarefa)
    return tarefa
  }

  function escritorDeLog(server) {
    const arquivo = path.join(logsDir, `${server.id}.log`)
    const segredos = Object.values(server.secretValues ?? {}).filter(Boolean)
    const gravar = (texto) => {
      try {
        fs.mkdirSync(logsDir, { recursive: true })
        if (fs.statSync(arquivo, { throwIfNoEntry: false })?.size > LOG_MAXIMO) fs.renameSync(arquivo, `${arquivo}.1`)
        const semValores = segredos.reduce((saida, valor) => saida.split(valor).join(REDACTED), texto)
        fs.appendFileSync(arquivo, redactSecrets(semValores), { mode: 0o600 })
      } catch {
        // O log nunca derruba a vigia.
      }
    }
    // Só linhas inteiras: um segredo partido entre dois pedaços passaria pelo filtro.
    const ouvir = (saida) => {
      let resto = ''
      saida?.setEncoding?.('utf8')
      saida?.on('data', (pedaco) => {
        resto += pedaco
        const corte = resto.length > 64 * 1024 ? resto.length : resto.lastIndexOf('\n') + 1
        if (corte === 0) return
        gravar(resto.slice(0, corte))
        resto = resto.slice(corte)
      })
      saida?.on('end', () => resto && gravar(`${resto}\n`))
    }
    return { gravar, ouvir }
  }

  async function subir(server) {
    const anterior = processos.get(server.id)
    const reinicios = anterior ? anterior.reinicios + 1 : 0
    const processo = {
      assinatura: assinatura(server),
      desde: now(),
      reinicios,
      esperarAte: now() + ESPERAS_MS[Math.min(reinicios, ESPERAS_MS.length - 1)],
      respondeu: false,
      encerrado: false,
      filho: null,
    }
    processos.set(server.id, processo)
    falhas.delete(server.id)
    definir(server.id, 'iniciando', anterior ? appText('Reiniciando o servidor…', 'Restarting the server…') : appText('Abrindo o servidor…', 'Opening the server…'))
    await derrubar(anterior)
    // Fechado o app, ou trocado o cadastro, enquanto o anterior morria.
    if (processos.get(server.id) !== processo) return

    const log = escritorDeLog(server)
    log.gravar(`--- ${anterior ? 'reinício' : 'início'} ${new Date(now()).toISOString()} ---\n`)
    const falhou = (motivo) => {
      Object.assign(processo, { encerrado: true, falha: motivo })
      log.gravar(`--- ${motivo} ---\n`)
      if (processos.get(server.id) === processo) definir(server.id, 'falhou', motivo)
    }
    try {
      processo.filho = spawn(server.comando, server.args ?? [], {
        env: { ...getEnv(), ...server.env, ...server.secretValues },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: platformName !== 'win32',
      })
    } catch (error) {
      return falhou(appText(`Não foi possível iniciar o servidor: ${error.message}`, `Could not start the server: ${error.message}`))
    }
    log.ouvir(processo.filho.stdout)
    log.ouvir(processo.filho.stderr)
    processo.filho.on('error', (error) => falhou(appText(`Não foi possível iniciar o servidor: ${error.message}`, `Could not start the server: ${error.message}`)))
    processo.filho.on('close', (code) => {
      if (!processo.encerrado) falhou(appText(`O servidor encerrou (código ${code}).`, `The server exited (code ${code}).`))
    })
  }

  async function derrubar(processo) {
    if (!processo || processo.encerrado) return
    processo.encerrado = true
    if (processo.filho?.pid) await killTree({ pid: processo.filho.pid, platformName })
  }

  /** Uma volta da vigia: larga o que saiu do cadastro ou mudou e sonda os endereços locais. */
  function tick() {
    const servers = registry.list()
    const trocados = new Set()
    for (const [id, processo] of processos) {
      const server = definicao(id)
      const mantido = Boolean(server) && supervisionavel(server)
      if (mantido && assinatura(server) === processo.assinatura) continue
      falhas.delete(id)
      jaRespondeu.delete(id)
      if (mantido) {
        // Sonda só na volta seguinte: o anterior ainda pode responder enquanto morre.
        trocados.add(id)
        processo.reinicios = -1
        void subir(server)
      } else {
        processos.delete(id)
        void derrubar(processo)
      }
    }
    for (const id of estados.keys()) if (!servers.some((server) => server.id === id)) estados.delete(id)
    const naHora = (server) => supervisionavel(server) || now() - (sondadoEm.get(server.id) ?? -Infinity) >= INTERVALO_ALHEIO_MS
    const aSondar = servers.filter((server) => vigiado(server) && !trocados.has(server.id) && naHora(server))
    for (const { id } of aSondar) sondadoEm.set(id, now())
    return Promise.all(aSondar.map((server) => verificar(server.id, { completa: false })))
  }

  function iniciar() {
    if (timer) return
    timer = setInterval(() => void tick(), intervaloMs)
    timer.unref?.()
    void tick()
  }

  /** O cadastro mudou: o resultado antigo de um teste sob demanda deixa de valer. */
  function sincronizar() {
    for (const server of registry.list()) if (!vigiado(server)) estados.delete(server.id)
    sondadoEm.clear()
    onChange(lista())
    if (timer) void tick()
  }

  async function reiniciar(id) {
    const server = definicao(id)
    if (!server || !supervisionavel(server)) throw new Error(appText('Este MCP não é mantido no ar pelo app.', 'The app does not keep this MCP running.'))
    // Pedido da pessoa: a espera crescente recomeça.
    const atual = processos.get(id)
    if (atual) atual.reinicios = -1
    await subir(server)
  }

  /** Fim do log do servidor, já sem segredos. */
  function log(id) {
    if (!ID_PATTERN.test(String(id))) throw new Error('MCP não encontrado.')
    try {
      return fs.readFileSync(path.join(logsDir, `${id}.log`), 'utf8').split('\n').slice(-LINHAS_NA_TELA).join('\n')
    } catch {
      return ''
    }
  }

  /** Ao fechar o app, nenhum servidor que ele abriu fica para trás. */
  function encerrar() {
    clearInterval(timer)
    timer = null
    for (const processo of processos.values()) void derrubar(processo)
    processos.clear()
  }

  return { iniciar, sincronizar, tick, verificar, reiniciar, lista, log, encerrar }
}

module.exports = { createMcpSaude }

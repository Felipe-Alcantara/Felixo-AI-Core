'use strict'
/**
 * Valida o ditado por voz e o diálogo de permissão num Mac, com o app EMPACOTADO
 * (o .app do zip da release), aberto pelo LaunchServices para o macOS atribuir o
 * pedido ao app e não ao terminal. Irmão do validar-ditado-{linux,windows}.cjs.
 *
 * Zera a permissão de microfone do app (`tccutil reset`), mexe nos Ajustes do
 * Sistema e apaga o canvas do perfil temporário: rode só em máquina descartável
 * (o runner macos-latest do GitHub). O banco de permissões (TCC) nunca é editado.
 *
 * O microfone é virtual (BlackHole), onde o `say` fala. Quem usa o microfone é
 * medido no Core Audio por processo (scripts/macos/capturas-de-audio.swift).
 * A transcrição vai para o servidor local; nenhuma chave de verdade é usada.
 *
 * Preparo:
 *   brew install blackhole-2ch switchaudio-osx && sudo killall coreaudiod
 *   SwitchAudioSource -t input -s 'BlackHole 2ch'; SwitchAudioSource -t output -s 'BlackHole 2ch'
 *   python3 scripts/servidor-transcricao-local.py --padrao tiny --registro <saida>/transcricoes.jsonl
 * Quem roda precisa de Acessibilidade (clicar nos diálogos) e Gravação de Tela
 * (screencapture); no runner do GitHub as duas já vêm concedidas.
 *
 * Uso: node scripts/validar-ditado-macos.cjs <saida> "<pasta>/Felixo AI Core.app"
 */
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { connect, waitForCdp } = require('../electron/cli/felixo-devtools.cjs')
const { controlesDoDitado, servidorQueRecusa, wait } = require('./ditado-na-tela.cjs')

const [OUT, APP_DADO] = process.argv.slice(2)
if (process.platform !== 'darwin' || !OUT || !APP_DADO) {
  console.error('Uso (só no macOS): node scripts/validar-ditado-macos.cjs <saida> "<pasta>/Felixo AI Core.app"')
  process.exit(2)
}
fs.mkdirSync(OUT, { recursive: true })
const APP = fs.realpathSync(APP_DADO)
const PORTA = 9333
const LOCAL = { baseUrl: 'http://127.0.0.1:8765/v1', model: 'gpt-transcribe', language: 'pt' }
const CHAVE_FALSA = 'sk-teste-invalida-felixo-0000'
const FRASES = [
  'Liste os arquivos desta pasta e mostre quais foram alterados hoje.',
  'Crie um commit com uma mensagem curta explicando o que mudou.',
  'Rode os testes do projeto e me avise se alguma coisa falhar.',
]
const LSREGISTER = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister'

/** Roda e devolve a saída (stdout e stderr juntos: o codesign escreve no stderr). */
function rodar(comando, args, opcoes) {
  const r = spawnSync(comando, args, { encoding: 'utf8', timeout: 120_000, env: { ...process.env, LANG: 'en_US.UTF-8' }, ...opcoes })
  return { codigo: r.status, saida: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }
}
function exigir(comando, args, opcoes) {
  const r = rodar(comando, args, opcoes)
  if (r.codigo !== 0) throw new Error(`${comando} ${args.join(' ')} saiu com ${r.codigo}: ${r.saida.slice(0, 400)}`)
  return r.saida
}
const osa = (...linhas) => exigir('osascript', linhas.flatMap((linha) => ['-e', linha]))
const tela = (nome) => rodar('screencapture', ['-x', path.join(OUT, `${nome}.png`)])
const falar = (frase) => exigir('say', ['-v', 'Luciana', frase])

const lerPlist = (chave) => exigir('plutil', ['-extract', chave, 'raw', '-o', '-', path.join(APP, 'Contents', 'Info.plist')])
const BUNDLE_ID = lerPlist('CFBundleIdentifier')
const DESCRICAO = lerPlist('NSMicrophoneUsageDescription')

const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-ditado-'))
const userData = path.join(temporaria, 'perfil')
const CAPTURAS = path.join(temporaria, 'capturas-de-audio')
/** Processos DESTE app com o microfone aberto agora (o que acende o ponto laranja). */
const capturas = () => exigir(CAPTURAS, []).split('\n').filter(Boolean)
  .filter((pid) => rodar('ps', ['-o', 'comm=', '-p', pid]).saida.startsWith(path.join(APP, 'Contents'))).length

const evidencia = { inicio: new Date().toISOString(), itens: {}, veredito: {} }
const salvar = () => fs.writeFileSync(path.join(OUT, 'evidencia-macos.json'), JSON.stringify(evidencia, null, 2))
const registrar = (item, dados) => {
  evidencia.itens[item] = { ...(evidencia.itens[item] ?? {}), ...dados }
  console.log(`[${item}]`, JSON.stringify(dados).slice(0, 900))
  salvar()
}
const julgar = (item, ok) => {
  evidencia.veredito[item] = (evidencia.veredito[item] ?? true) && Boolean(ok)
  salvar()
}

// ── o app, como uma pessoa o abre e fecha ──────────────────────────────────
let app = null
const vivo = (pid) => rodar('kill', ['-0', String(pid)]).codigo === 0
const ate = async (condicao, ms = 30_000) => {
  const fim = Date.now() + ms
  while (Date.now() < fim) {
    if (await condicao()) return true
    await wait(300)
  }
  return false
}

async function abrirApp() {
  exigir('open', ['-a', APP, '--args', `--remote-debugging-port=${PORTA}`, `--user-data-dir=${userData}`])
  await waitForCdp(PORTA, { timeoutMs: 120_000 })
  const pid = Number(exigir('pgrep', ['-f', `remote-debugging-port=${PORTA}`]).split('\n')[0])
  const { browser, page } = await connect({ port: PORTA, pid })
  await page.waitForFunction(() => document.documentElement.dataset.felixoAppReady === 'true', null, { timeout: 120_000 })
  // Perfil novo pergunta o idioma e faz ofertas por cima da tela.
  await page.locator('[data-felixo-language-question] button[lang="pt-BR"]').click({ timeout: 8_000 }).catch(() => {})
  await wait(3000)
  for (const nome of ['Agora não', 'Pular tutorial']) {
    for (const botao of await page.getByRole('button', { name: nome, exact: true }).all()) await botao.click().catch(() => {})
  }
  await page.waitForSelector('[data-dictation-state]', { timeout: 120_000 })
  app = { pid, browser, page, ...controlesDoDitado(page, 'Meta+Shift+M') }
}

/** ⌘Q, como a pessoa; com terminal vivo o app pergunta antes. */
async function fecharApp() {
  const { pid, browser } = app
  app = null
  await browser.close().catch(() => {})
  const processo = `tell application "System Events" to tell (first process whose unix id is ${pid})`
  osa(`${processo} to set frontmost to true`, 'delay 1', 'tell application "System Events" to keystroke "q" using command down')
  await wait(3000)
  if (vivo(pid)) {
    tela('pergunta-ao-fechar')
    rodar('osascript', ['-e', `${processo} to click button "Fechar mesmo assim" of sheet 1 of window 1`])
  }
  const fechou = await ate(() => !vivo(pid), 60_000)
  if (!fechou) {
    tela('nao-fechou')
    rodar('kill', ['-9', String(pid)])
  }
  return fechou
}

// ── o diálogo de permissão do macOS ────────────────────────────────────────
const DIALOGO = 'tell application "System Events" to tell process "UserNotificationCenter"'
async function esperarDialogo(ms = 20_000) {
  let texto = null
  await ate(() => {
    const r = rodar('osascript', ['-e', `${DIALOGO} to get value of every static text of window 1`])
    if (r.codigo === 0 && /microphone|microfone/i.test(r.saida)) texto = r.saida
    return texto !== null
  }, ms)
  return texto
}
const clicarNoDialogo = (botao) => osa(`${DIALOGO} to click button "${botao}" of window 1`)

/** Liga o app em Ajustes do Sistema › Privacidade e Segurança › Microfone. */
function ligarNosAjustes(nome) {
  return osa(
    'tell application "System Events" to tell process "System Settings"',
    'set elementos to entire contents of window 1',
    'set linha to missing value',
    'repeat with e in elementos',
    'try',
    `if class of e is static text and value of e is "${nome}" then set linha to item 2 of (get position of e)`,
    'end try',
    'end repeat',
    'if linha is missing value then return "sem a linha do app"',
    'repeat with e in elementos',
    'try',
    'if class of e is checkbox then',
    'set y to item 2 of (get position of e)',
    'if y > linha - 24 and y < linha + 24 then',
    'set antes to value of e',
    'click e',
    'delay 2',
    'return "antes=" & antes & " depois=" & (value of e)',
    'end if',
    'end if',
    'end try',
    'end repeat',
    'return "sem interruptor"',
    'end tell',
  )
}

const registroDoServidor = () => {
  const arquivo = path.join(OUT, 'transcricoes.jsonl')
  return fs.existsSync(arquivo) ? fs.readFileSync(arquivo, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
}
const semEspacos = (texto) => (texto ?? '').replace(/\s+/g, '')

/** Grava, o `say` fala, para; devolve o que o servidor entendeu (ou null). */
async function ditar(frase, aoTranscrever) {
  const antes = registroDoServidor().length
  await wait(700)
  falar(frase)
  await wait(700)
  await app.atalho()
  const transcrevendo = await app.esperarEstado(['transcribing'], 5_000)
  if (transcrevendo) await aoTranscrever?.()
  await app.esperarEstado(['idle', 'error'], 180_000)
  await wait(1500)
  const pedidos = registroDoServidor()
  return { transcrevendo, ouvido: pedidos.length > antes ? pedidos.at(-1) : null }
}

const gavetaAberta = async () => (await app.page.locator('[data-canvas-terminal-drawer]').count()) > 0

async function etapa(nome, acao) {
  console.log(`\n── ${nome}`)
  try {
    await acao()
  } catch (error) {
    registrar(nome, { erro: String(error?.stack ?? error).slice(0, 900) })
    julgar(nome, false)
    tela(`erro-${nome}`)
  }
}

async function main() {
  exigir('swiftc', ['-o', CAPTURAS, path.join(__dirname, 'macos', 'capturas-de-audio.swift')], { timeout: 300_000 })
  // Sem registrar no LaunchServices o tccutil não conhece o app.
  exigir(LSREGISTER, ['-f', APP])
  let recusa = null
  let lento = null

  await etapa('1-pacote', async () => {
    const assinatura = exigir('codesign', ['-dvvv', APP])
    const direitos = exigir('codesign', ['-d', '--entitlements', '-', APP])
    const flags = /flags=(\S+)/.exec(assinatura)?.[1] ?? ''
    const runtimeReforcado = flags.includes('runtime')
    const temAudioInput = direitos.includes('com.apple.security.device.audio-input')
    fs.writeFileSync(path.join(OUT, '1-codesign.txt'), `${assinatura}\n\n${direitos}\n\n${rodar('codesign', ['-d', '-r-', APP]).saida}\n`)
    registrar('1-pacote', { versao: lerPlist('CFBundleShortVersionString'), bundleId: BUNDLE_ID, NSMicrophoneUsageDescription: DESCRICAO, flags, runtimeReforcado, temAudioInput })
    julgar('1-pacote', DESCRICAO.length > 20 && (!runtimeReforcado || temAudioInput))
  })

  await etapa('2-pergunta', async () => {
    exigir('tccutil', ['reset', 'Microphone', BUNDLE_ID])
    await abrirApp()
    await app.configurar(LOCAL)
    await app.abrirTerminal('bash', ['--norc', '--noprofile'])
    const status = (await app.page.evaluate(() => window.felixo.speech.getMicrophoneStatus())).status
    await app.atalho()
    const texto = await esperarDialogo()
    tela('2-dialogo-do-macos')
    registrar('2-pergunta', { statusAntes: status, dialogo: texto, estadoEnquantoPergunta: await app.estado() })
    julgar('2-pergunta', status === 'not-determined' && texto?.includes('Felixo AI Core') && texto.includes(DESCRICAO))
  })

  await etapa('3-permitir-grava', async () => {
    clicarNoDialogo('Allow')
    await app.esperarEstado(['recording', 'error'], 20_000)
    const gravando = (await app.estado()) === 'recording'
    await wait(1200)
    tela('5-gravando')
    const cronometro = await app.cronometro()
    const durante = capturas()
    const { transcrevendo, ouvido } = await ditar(FRASES[0])
    tela('3-texto-no-terminal')
    const linhas = (await app.textoTerminal()).split('\n').filter((l) => l.trim())
    const terminal = linhas.join('\n')
    // Sem Enter: o texto fica na linha e o bash não tenta executá-lo.
    const naLinha = Boolean(ouvido?.texto) && semEspacos(terminal).includes(semEspacos(ouvido.texto)) && !/command not found/i.test(terminal)
    registrar('3-permitir-grava', { gravando, estadoFinal: await app.estado(), falado: FRASES[0], ouvido: ouvido?.texto ?? null, naLinha, terminal: linhas.slice(-3), aviso: await app.mensagem() })
    julgar('3-permitir-grava', gravando && naLinha && (await app.estado()) === 'idle')
    registrar('5-indicadores', { cronometro, transcrevendo })
    julgar('5-indicadores', /\d:\d\d/.test(cronometro ?? ''))
    registrar('7-formato', { tipo: ouvido?.tipo, nome: ouvido?.nome, bytes: ouvido?.bytes, segundos: ouvido?.audio_s })
    julgar('7-formato', Boolean(ouvido?.texto))
    const depois = capturas()
    registrar('9-microfone', { gravando: durante, depoisDeParar: depois })
    julgar('9-microfone', durante > 0 && depois === 0)
  })

  // Com o mouse, como na barra de cima: a gaveta continua aberta, o texto cai nela e o Enter seguinte é do terminal.
  await etapa('3b-pelo-botao', async () => {
    const botao = app.page.locator('[data-dictation-state]')
    await app.page.locator('[data-canvas-terminal-drawer] .xterm-screen').click()
    await app.page.keyboard.press('Control+U')
    await botao.click()
    await app.esperarEstado(['recording', 'error'], 15_000)
    await wait(1000)
    const abertaGravando = await gavetaAberta()
    falar(FRASES[2])
    await wait(700)
    const antes = registroDoServidor().length
    await botao.click()
    await app.esperarEstado(['idle', 'error'], 180_000)
    await wait(1500)
    const ouvido = registroDoServidor().slice(antes).at(-1)?.texto ?? null
    tela('3b-pelo-botao')
    const aberta = await gavetaAberta()
    const naLinha = aberta && Boolean(ouvido) && semEspacos(await app.textoTerminal()).includes(semEspacos(ouvido))
    const focoNoTerminal = await app.page.evaluate(() => Boolean(document.activeElement?.closest('.xterm')))
    registrar('3b-pelo-botao', { abertaGravando, aberta, ouvido, naLinha, focoNoTerminal, aviso: await app.mensagem() })
    julgar('3b-pelo-botao', abertaGravando && naLinha && focoNoTerminal)
    await app.fecharAviso()
    if (!aberta) await app.abrirTerminal('bash', ['--norc', '--noprofile'])
  })

  await etapa('9-cancelar', async () => {
    await app.gravar()
    await wait(1000)
    const durante = capturas()
    tela('9-antes-de-cancelar')
    await app.page.getByRole('button', { name: 'Descartar gravação' }).click()
    await wait(2000)
    const depois = capturas()
    tela('9-cancelado')
    const aberta = await gavetaAberta()
    registrar('9-cancelar', { gravando: durante, depoisDeCancelar: depois, estado: await app.estado(), gavetaContinuaAberta: aberta })
    julgar('9-cancelar', durante > 0 && depois === 0 && aberta)
  })

  await etapa('6-sem-terminal', async () => {
    // Um repasse que demora, para a captura pegar o "transcrevendo".
    lento = http.createServer((req, res) => setTimeout(() => {
      req.pipe(http.request({ host: '127.0.0.1', port: 8765, path: req.url, method: req.method, headers: req.headers }, (r) => {
        res.writeHead(r.statusCode, r.headers)
        r.pipe(res)
      }))
    }, 6000)).listen(8767, '127.0.0.1')
    await app.configurar({ ...LOCAL, baseUrl: 'http://127.0.0.1:8767/v1' })
    if (await gavetaAberta()) await app.page.getByRole('button', { name: 'Fechar terminal' }).click()
    await wait(1000)
    exigir('pbcopy', [], { input: 'antes do ditado' })
    await app.gravar()
    const { transcrevendo, ouvido } = await ditar(FRASES[1], async () => {
      await wait(500)
      tela('5-transcrevendo')
    })
    tela('6-copiado')
    const copiado = exigir('pbpaste', [])
    const aviso = await app.mensagem()
    registrar('6-sem-terminal', { aviso, areaDeTransferencia: copiado, ouvido: ouvido?.texto ?? null })
    julgar('6-sem-terminal', Boolean(aviso && ouvido?.texto) && semEspacos(copiado) === semEspacos(ouvido.texto))
    julgar('5-indicadores', transcrevendo)
    await app.fecharAviso()
  })

  await etapa('7-erros', async () => {
    recusa = await servidorQueRecusa()
    const casos = [
      { nome: 'servidor-desligado', config: { ...LOCAL, baseUrl: 'http://127.0.0.1:9/v1' } },
      { nome: 'endereco-invalid', config: { ...LOCAL, baseUrl: 'https://transcricao-que-nao-existe.invalid/v1' }, chave: CHAVE_FALSA },
      { nome: 'chave-recusada-401', config: { ...LOCAL, baseUrl: 'http://127.0.0.1:8766/v1' }, chave: CHAVE_FALSA },
    ]
    for (const caso of casos) {
      await app.configurar(caso.config)
      if (caso.chave) await app.page.evaluate((k) => window.felixo.speech.setKey(k), caso.chave)
      await app.gravar()
      await wait(500)
      falar(FRASES[2])
      await app.atalho()
      await app.esperarEstado(['error'], 90_000)
      await wait(500)
      tela(`7-${caso.nome}`)
      const mensagem = await app.mensagem()
      const vazaChave = (await app.page.evaluate(() => document.body.innerText)).includes(CHAVE_FALSA)
      registrar(`7-${caso.nome}`, { estado: await app.estado(), mensagem, vazaChave })
      julgar('7-erros', (await app.estado()) === 'error' && mensagem && !vazaChave)
      await app.fecharAviso()
    }
    registrar('7-chave-recusada-401', { chaveChegouNoCabecalho: recusa.autorizacao() === `Bearer ${CHAVE_FALSA}` })
    julgar('7-erros', recusa.autorizacao() === `Bearer ${CHAVE_FALSA}`)
  })

  await etapa('8-chave', async () => {
    await app.configurar({ ...LOCAL, baseUrl: 'http://127.0.0.1:8766/v1' })
    const guardada = await app.page.evaluate((k) => window.felixo.speech.setKey(k), CHAVE_FALSA)
    const fechou = await fecharApp()
    const arquivo = path.join(userData, 'config', 'speech-key.bin')
    const bytes = fs.existsSync(arquivo) ? fs.readFileSync(arquivo) : null
    const emTextoPuro = fs.readdirSync(userData, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .filter((e) => {
        try { return fs.readFileSync(path.join(e.parentPath, e.name)).includes(CHAVE_FALSA) } catch { return false }
      })
      .map((e) => e.name)
    await abrirApp()
    const { config } = await app.page.evaluate(() => window.felixo.speech.getConfig())
    tela('8-reaberto')
    // Decifrou mesmo: um servidor novo recebe a chave depois de o app reabrir.
    recusa?.close()
    recusa = await servidorQueRecusa()
    await app.gravar()
    await wait(500)
    falar(FRASES[2])
    await app.atalho()
    await app.esperarEstado(['error'], 60_000)
    const chaveVoltou = recusa.autorizacao() === `Bearer ${CHAVE_FALSA}`
    await app.fecharAviso()
    registrar('8-chave', {
      guardada, fechou, arquivoGravado: Boolean(bytes), bytes: bytes?.length ?? 0, prefixo: bytes?.subarray(0, 3).toString('latin1') ?? null,
      arquivosComChaveEmTextoPuro: emTextoPuro, continuaConfigurada: config?.keyConfigured, decifradaDepoisDeReabrir: chaveVoltou,
      itensNoChaveiro: rodar('security', ['dump-keychain']).saida.split('\n').filter((l) => /"svce".*Safe Storage/.test(l)).map((l) => l.trim()),
    })
    julgar('8-chave', bytes && !emTextoPuro.length && config?.keyConfigured && chaveVoltou)
    await app.page.evaluate(() => window.felixo.speech.clearKey())
  })

  await etapa('9-fechar-gravando', async () => {
    await app.configurar(LOCAL)
    await app.gravar()
    await wait(1000)
    const durante = capturas()
    tela('9-antes-de-fechar')
    const fechou = await fecharApp()
    await wait(2000)
    const depois = capturas()
    tela('9-app-fechado')
    registrar('9-fechar-gravando', { gravando: durante, fechou, depoisDeFechar: depois })
    julgar('9-fechar-gravando', durante > 0 && fechou && depois === 0)
  })

  const citaOsAjustes = (texto) => ['Ajustes do Sistema', 'Privacidade e Segurança', 'Microfone'].every((parte) => texto?.includes(parte))

  await etapa('4-negar', async () => {
    if (app) await fecharApp()
    exigir('tccutil', ['reset', 'Microphone', BUNDLE_ID])
    await abrirApp()
    await app.configurar(LOCAL)
    await app.abrirTerminal('bash', ['--norc', '--noprofile'])
    await app.atalho()
    const texto = await esperarDialogo()
    clicarNoDialogo('Don’t Allow')
    await app.esperarEstado(['error'], 20_000)
    tela('4-negado')
    const mensagem = await app.mensagem()
    const status = (await app.page.evaluate(() => window.felixo.speech.getMicrophoneStatus())).status
    registrar('4-negar', { perguntou: Boolean(texto), status, mensagem, capturas: capturas() })
    julgar('4-negar', texto && status === 'denied' && citaOsAjustes(mensagem) && capturas() === 0)
    await app.fecharAviso()
  })

  await etapa('4-liberar', async () => {
    exigir('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'])
    const AJUSTES = 'tell application "System Events" to tell process "System Settings"'
    // O painel abre vazio e só depois monta a lista.
    const elementos = () => rodar('osascript', ['-e', `${AJUSTES} to get entire contents of window 1`]).saida
    await ate(() => elementos().includes('static text Felixo AI Core'), 120_000)
    rodar('osascript', ['-e', `${AJUSTES} to set frontmost to true`])
    tela('4-ajustes-antes')
    fs.writeFileSync(path.join(OUT, '4-ajustes-elementos.txt'), elementos())
    const interruptor = ligarNosAjustes('Felixo AI Core')
    await wait(2000)
    tela('4-ajustes-ligado')
    // O macOS pode oferecer reabrir o app; "Later" deixa o app como está.
    const oferta = rodar('osascript', ['-e', `${AJUSTES} to get value of every static text of sheet 1 of window 1`])
    if (oferta.codigo === 0) rodar('osascript', ['-e', `${AJUSTES} to click button "Later" of sheet 1 of window 1`])
    registrar('4-liberar', { interruptor, ofertaDoMacos: oferta.codigo === 0 ? oferta.saida : null })
    rodar('killall', ['System Settings'])
    exigir('open', ['-a', APP])
    await wait(3000)
    let gravou = (await app.gravar()).gravando
    registrar('4-liberar', { gravaSemReabrir: gravou, statusSemReabrir: (await app.page.evaluate(() => window.felixo.speech.getMicrophoneStatus())).status, mensagemSemReabrir: await app.mensagem() })
    if (!gravou) {
      tela('4-liberado-sem-reabrir')
      await app.fecharAviso()
      await fecharApp()
      await abrirApp()
      await app.configurar(LOCAL)
      await app.abrirTerminal('bash', ['--norc', '--noprofile'])
      gravou = (await app.gravar()).gravando
    }
    const { ouvido } = gravou ? await ditar(FRASES[2]) : {}
    tela('4-liberado-grava')
    const naLinha = Boolean(ouvido?.texto) && semEspacos(await app.textoTerminal()).includes(semEspacos(ouvido.texto))
    registrar('4-liberar', { gravou, ouvido: ouvido?.texto ?? null, naLinha })
    julgar('4-liberar', naLinha)
  })

  recusa?.close()
  lento?.close()
  if (app) await fecharApp()
  evidencia.fim = new Date().toISOString()
  salvar()
  console.log('\nResultado:')
  for (const [item, ok] of Object.entries(evidencia.veredito)) console.log(`  ${ok ? 'APROVADO ' : 'REPROVADO'} ${item}`)
  process.exit(Object.values(evidencia.veredito).includes(false) ? 1 : 0)
}

main().catch((error) => {
  console.error('falhou:', error.stack?.slice(0, 1500) ?? error)
  salvar()
  if (app) rodar('kill', ['-9', String(app.pid)])
  process.exit(1)
})

'use strict'

/**
 * Prova da caixa "Perguntar" no app EMPACOTADO, com o Claude Code de verdade e um
 * servidor falso no lugar da API (sem conta e sem gastar uso): os caminhos de abrir
 * (botão, atalho, `--pergunta` com o app fechado, aberto e no chat), streaming e
 * Parar, Copiar, nota, "Continuar como agente", recentes, pasta da CLI e conta fixa.
 *
 *   node scripts/validar-pergunta-rapida.cjs <saida> <executavel>   (`claude` no PATH)
 *
 * Grava `resultado.json` e capturas em <saida>; sai 1 se algum passo falhar. Os
 * tempos medem app + CLI: o "modelo" aqui responde em pedaços de 250 ms.
 */

const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const { findFreePort, waitForCdp } = require('../electron/cli/felixo-devtools.cjs')
const { sseEvents } = require('./fake-anthropic-backend.cjs')
const { apagarAoSair } = require('./test-support/apagar-ao-sair.cjs')

const [saida, executavel] = process.argv.slice(2)
if (!saida || !executavel) {
  console.error('Uso: node scripts/validar-pergunta-rapida.cjs <saida> <executavel>')
  process.exit(2)
}
fs.mkdirSync(saida, { recursive: true })

const dormir = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const passos = []
const pedidos = []

async function esperar(descricao, leitura, prazoMs = 60_000) {
  const limite = Date.now() + prazoMs
  let ultimo
  while (Date.now() < limite) {
    try {
      ultimo = await leitura()
      if (ultimo) return ultimo
    } catch (erro) {
      ultimo = erro.message
    }
    await dormir(100)
  }
  throw new Error(`não aconteceu em ${prazoMs / 1000}s: ${descricao} (último: ${JSON.stringify(ultimo)})`)
}

const conferir = (ok, mensagem) => {
  if (!ok) throw new Error(mensagem)
}

/** Todo o texto do pedido, sem o escape do JSON (caminho do Windows legível). */
const textos = (valor) =>
  typeof valor === 'string' ? valor : valor && typeof valor === 'object' ? Object.values(valor).map(textos).join('\n') : ''

/** A API de mentira: responde em pedaços (devagar se a pergunta pedir) e guarda o que recebeu. */
function subirApiFalsa() {
  const servidor = http.createServer((req, res) => {
    const partes = []
    req.on('data', (dado) => partes.push(dado))
    req.on('end', () => {
      const rota = req.url.split('?')[0]
      const json = (status, valor) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(valor))
      }
      if (req.method !== 'POST' || !rota.startsWith('/v1/messages')) return json(404, {})
      if (rota === '/v1/messages/count_tokens') return json(200, { input_tokens: 12 })
      const corpo = JSON.parse(Buffer.concat(partes).toString('utf8'))
      const pessoa = [...(corpo.messages ?? [])].reverse().find((m) => m.role === 'user')
      const conteudo = pessoa?.content
      const ultimo = typeof conteudo === 'string' ? conteudo : (conteudo ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('\n')
      const numero = pedidos.length + 1
      const pedido = { numero, ultimo, tudo: textos(corpo), chave: req.headers['x-api-key'] ?? '', modelo: corpo.model, cortado: false }
      pedidos.push(pedido)
      const eventos = sseEvents({ text: '' }, corpo.model, numero)
      if (!corpo.stream) {
        return json(200, { id: `msg_${numero}`, type: 'message', role: 'assistant', model: corpo.model, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 12, output_tokens: 2 } })
      }
      // Só a pergunta nova: numa conversa reaberta o histórico repete as antigas.
      const devagar = /DEVAGAR/.test(ultimo.split('## Pergunta').at(-1))
      const pedacos = [`Resposta ${numero}: `, ...Array.from({ length: devagar ? 40 : 6 }, (_, i) => `bloco${i + 1} `)]
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write(eventos[0] + eventos[1])
      let i = 0
      const relogio = setInterval(() => {
        if (i < pedacos.length) {
          const delta = { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: pedacos[i++] } }
          res.write(`event: content_block_delta\ndata: ${JSON.stringify(delta)}\n\n`)
          return
        }
        clearInterval(relogio)
        res.end(eventos.slice(3).join(''))
      }, devagar ? 500 : 250)
      res.on('close', () => {
        clearInterval(relogio)
        pedido.cortado = !res.writableFinished
      })
    })
  })
  return new Promise((resolve) => servidor.listen(0, '127.0.0.1', () => resolve(servidor)))
}

/** O pedido que levou esta pergunta (a CLI também pede título e afins com o mesmo servidor). */
const pedidoDe = (marca) => pedidos.filter((p) => p.ultimo.includes(marca)).at(-1)

async function principal() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-pergunta-'))
  apagarAoSair(raiz)
  const userData = path.join(raiz, 'perfil')
  const api = await subirApiFalsa()
  const porta = await findFreePort()
  const ambiente = {
    ...process.env,
    FELIXO_USER_DATA_DIR: userData,
    FELIXO_DEVTOOLS_PORT: String(porta),
    FELIXO_DEVTOOLS_HEADLESS: '1',
    FELIXO_AUTO_INSTALL_CLIS: '0',
    FELIXO_DISABLE_AUTO_UPDATE: '1',
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${api.address().port}`,
    ANTHROPIC_API_KEY: 'chave-do-sistema-falsa',
    CLAUDE_CONFIG_DIR: path.join(raiz, 'claude'),
    DISABLE_AUTOUPDATER: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  }
  delete ambiente.ELECTRON_RUN_AS_NODE
  const argsBase = process.platform === 'linux' ? ['--no-sandbox'] : []
  const log = fs.openSync(path.join(saida, 'app.log'), 'w')
  const abrir = (args) => spawn(executavel, [...argsBase, ...args], { env: ambiente, stdio: ['ignore', log, log] })
  const segundaAbertura = (arg) =>
    new Promise((resolve, reject) => {
      const filho = abrir([arg])
      const prazo = setTimeout(() => reject(new Error('a segunda abertura não saiu em 60s')), 60_000)
      filho.on('exit', (codigo) => { clearTimeout(prazo); resolve(codigo) })
      filho.on('error', reject)
    })

  // O app nasce FECHADO e já com o pedido na linha de comando.
  const app = abrir(['--pergunta'])
  let saidaDoApp = null
  app.on('exit', (codigo, sinal) => { saidaDoApp = { codigo, sinal, ms: Date.now() - nasceu } })
  const nasceu = Date.now()
  const { chromium } = require('playwright-core')
  let navegador
  try {
    await waitForCdp(porta, { timeoutMs: 120_000 })
    navegador = await chromium.connectOverCDP(`http://127.0.0.1:${porta}`)
    // No perfil novo o app abre antes duas janelas escondidas (migração do armazenamento) que somem em
    // seguida. A certa sai pelo endereço: perguntar algo às outras pode nunca responder.
    const page = await esperar('a janela do app', () =>
      navegador.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith('app://') && !p.url().includes('__migracao')), 90_000)
    await page.locator('[data-felixo-app-shell]').waitFor({ timeout: 60_000 })
    page.setDefaultTimeout(30_000)

    const caixa = page.getByRole('dialog', { name: 'Pergunta rápida' })
    const gatilho = page.locator('[data-quick-question-trigger]')
    const campo = caixa.getByRole('textbox', { name: 'Pergunta' })
    const parar = caixa.getByRole('button', { name: 'Parar' })
    const resposta = caixa.locator('p.whitespace-pre-wrap').last()
    const aberta = () => caixa.isVisible()
    const abrirCaixa = async () => {
      if (!(await aberta())) await gatilho.click()
      await caixa.waitFor()
    }
    const fecharCaixa = async () => {
      if (!(await aberta())) return
      await campo.focus()
      await page.keyboard.press('Escape')
      await caixa.waitFor({ state: 'hidden' })
    }

    const passo = async (id, nome, acao) => {
      if (saidaDoApp) return void passos.push({ id, nome, ok: false, detalhe: `o app encerrou: ${JSON.stringify(saidaDoApp)}` })
      const inicio = Date.now()
      try {
        const detalhe = await acao()
        passos.push({ id, nome, ok: true, ms: Date.now() - inicio, detalhe })
      } catch (erro) {
        passos.push({ id, nome, ok: false, ms: Date.now() - inicio, detalhe: erro.message.split('\n').slice(0, 4).join(' ') })
      }
      const feito = passos.at(-1)
      console.log(`${feito.ok ? 'ok    ' : 'FALHOU'} ${id} ${nome} ${JSON.stringify(feito.detalhe ?? '')}`)
      await page.screenshot({ path: path.join(saida, `${id}.png`) }).catch(() => {})
    }

    /** Pergunta e espera terminar; devolve o tempo e quantos tamanhos parciais apareceram na tela. */
    const perguntar = async (texto) => {
      await abrirCaixa()
      await campo.fill(texto)
      const inicio = Date.now()
      await campo.press('Enter')
      await parar.waitFor()
      const tamanhos = new Set()
      await esperar('a resposta terminar', async () => {
        const rodando = await parar.count()
        if (rodando) tamanhos.add((await resposta.innerText()).length)
        return !rodando
      }, 120_000)
      const ms = Date.now() - inicio
      const erro = await caixa.getByRole('alert').allInnerTexts()
      conferir(erro.length === 0, `erro na caixa: ${erro.join(' ')}`)
      return { ms, parciais: tamanhos.size, resposta: await resposta.innerText() }
    }

    const geometria = async () => {
      // A animação de abertura é lenta na janela invisível: medir no meio dela dá um painel de 16 px.
      let altura0 = 0
      const painel = await esperar('o painel parar de crescer', async () => {
        await dormir(600)
        const atual = await caixa.boundingBox()
        const parado = atual.height > 100 && atual.height === altura0
        altura0 = atual.height
        return parado ? atual : null
      }, 20_000)
      const barra = await page.locator('[data-felixo-region="topbar"]').boundingBox()
      const [largura, altura] = await page.evaluate(() => [window.innerWidth, window.innerHeight])
      const botao = await gatilho.boundingBox()
      const medida = { painel: Object.fromEntries(Object.entries(painel).map(([k, v]) => [k, Math.round(v)])), botaoFim: Math.round(botao.y + botao.height), barraFim: Math.round(barra.y + barra.height), janela: [largura, altura] }
      // Abaixo do botão (o vão dele até o fim da barra é de poucos px) e inteiro na janela.
      conferir(painel.x >= 0 && painel.x + painel.width <= largura && painel.y + painel.height <= altura && painel.y >= botao.y + botao.height && painel.height > 100, `painel fora da janela ou sobre o botão: ${JSON.stringify(medida)}`)
      return medida
    }

    await passo('01', '--pergunta com o app fechado abre a caixa, inteira abaixo da barra', async () => {
      await caixa.waitFor({ timeout: 60_000 })
      return { versao: /felixo-ai-core\/([\d.]+)/i.exec(await page.evaluate(() => navigator.userAgent))?.[1], ...(await geometria()) }
    })

    await passo('02', 'Configurações: Claude e modelo Haiku na pergunta rápida', async () => {
      await fecharCaixa()
      await page.getByRole('button', { name: 'Configurações', exact: true }).click()
      const config = page.getByRole('dialog', { name: /Configurações/ })
      await config.getByRole('button', { name: 'Agentes', exact: true }).click()
      await config.getByRole('button', { name: /opções avançadas/i }).click()
      await config.getByRole('combobox', { name: 'Modelo da pergunta rápida' }).click()
      await page.getByRole('option', { name: /haiku/i }).first().click()
      const guardado = await page.evaluate(() => localStorage.getItem('felixo:quick-question'))
      conferir(/haiku/.test(guardado ?? ''), `não guardou: ${guardado}`)
      await page.keyboard.press('Escape')
      await config.waitFor({ state: 'hidden' })
      return { guardado }
    })

    await passo('03', 'botão e Ctrl+Shift+Espaço abrem e fecham', async () => {
      await gatilho.click()
      await caixa.waitFor()
      await fecharCaixa()
      await page.keyboard.press('Control+Shift+Space')
      await caixa.waitFor()
      await page.keyboard.press('Control+Shift+Space')
      await caixa.waitFor({ state: 'hidden' })
      await abrirCaixa()
      const cabecalho = await caixa.innerText()
      conferir(/claude · haiku/.test(cabecalho), `cabeçalho sem a CLI e o modelo: ${cabecalho.slice(0, 120)}`)
    })

    for (const [id, arg] of [['04', '--pergunta'], ['05', 'pergunta']]) {
      await passo(id, `segunda abertura com "${arg}" e o app aberto`, async () => {
        await fecharCaixa()
        const codigo = await segundaAbertura(arg)
        await caixa.waitFor({ timeout: 20_000 })
        return { codigo }
      })
    }

    await passo('06', 'duas perguntas seguidas, com streaming', async () => {
      const primeira = await perguntar('PRIMEIRA: minha cor é azul-petróleo')
      const segunda = await perguntar('SEGUNDA: e o dobro de 21?')
      conferir(primeira.parciais > 2 && segunda.parciais > 2, `sem streaming: ${primeira.parciais}/${segunda.parciais} tamanhos`)
      const pedido = pedidoDe('SEGUNDA')
      conferir(pedido.tudo.includes('PRIMEIRA'), 'a segunda pergunta foi sem a primeira')
      conferir(/haiku/i.test(pedido.modelo), `modelo do pedido: ${pedido.modelo}`)
      return { primeiraMs: primeira.ms, segundaMs: segunda.ms, parciais: [primeira.parciais, segunda.parciais], modelo: pedido.modelo }
    })

    await passo('07', 'Parar corta a resposta e a conversa continua', async () => {
      await campo.fill('LONGA DEVAGAR: conte até quarenta')
      await campo.press('Enter')
      await esperar('o começo da resposta', async () => (await resposta.innerText()).includes('bloco3'))
      const inicio = Date.now()
      await parar.click()
      await parar.waitFor({ state: 'hidden' })
      const msParar = Date.now() - inicio
      const parcial = await resposta.innerText()
      await esperar('a CLI largar o pedido', () => pedidoDe('LONGA').cortado, 15_000)
      await dormir(1_500)
      conferir((await resposta.innerText()) === parcial, 'o texto continuou crescendo depois de Parar')
      const depois = await perguntar('DEPOIS: qual é a minha cor?')
      conferir(pedidoDe('DEPOIS').tudo.includes('PRIMEIRA'), 'depois de Parar a CLI perdeu a conversa')
      return { msParar, parcial: parcial.slice(0, 60), depoisMs: depois.ms }
    })

    await passo('08', 'Parar na primeira pergunta de uma conversa não trava a seguinte', async () => {
      await caixa.getByRole('button', { name: 'Nova' }).click()
      await campo.fill('CEDO DEVAGAR: conte')
      await campo.press('Enter')
      await parar.click()
      await parar.waitFor({ state: 'hidden' })
      const depois = await perguntar('RETOMA: ainda aí?')
      return { depoisMs: depois.ms }
    })

    await passo('09', 'reabrir uma recente lembra a conversa', async () => {
      await caixa.getByRole('button', { name: 'Nova' }).click()
      await caixa.getByRole('button', { name: /PRIMEIRA/ }).first().click()
      await esperar('as perguntas voltarem à tela', async () => (await caixa.innerText()).includes('SEGUNDA'))
      await perguntar('LEMBRA: repita a minha cor')
      const pedido = pedidoDe('LEMBRA')
      conferir(pedido.ultimo.includes('PRIMEIRA') && pedido.ultimo.includes('Conversa até aqui'), 'a conversa reaberta não foi junto')
    })

    await passo('10', 'a conversa reaberta não se duplica nas recentes', async () => {
      await caixa.getByRole('button', { name: 'Nova' }).click()
      const itens = await caixa.getByRole('button', { name: /PRIMEIRA/ }).count()
      // Volta à conversa antes de conferir: os passos seguintes precisam dela na tela.
      await caixa.getByRole('button', { name: /PRIMEIRA/ }).first().click()
      conferir(itens === 1, `${itens} entradas da mesma conversa`)
    })

    await passo('11', 'Copiar', async () => {
      await caixa.getByRole('button', { name: 'Copiar' }).click()
      await caixa.getByText('Conversa copiada.').waitFor()
      if (process.platform !== 'win32') return { areaDeTransferencia: 'não lida neste sistema' }
      const texto = execFileSync('powershell', ['-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Raw'], { encoding: 'utf8' })
      conferir(texto.includes('**Pergunta:** PRIMEIRA'), `área de transferência: ${texto.slice(0, 120)}`)
      return { caracteres: texto.length }
    })

    await passo('12', 'Salvar como nota cria a nota no canvas', async () => {
      const antes = await page.locator('.react-flow__node-note').count()
      await caixa.getByRole('button', { name: 'Salvar como nota' }).click()
      await esperar('a nota', async () => (await page.locator('.react-flow__node-note').count()) === antes + 1)
      await fecharCaixa()
      const nota = page.locator('.react-flow__node-note').last()
      const texto = `${await nota.innerText()} ${(await nota.locator('textarea').allTextContents()).join(' ')}`
      conferir(texto.includes('PRIMEIRA'), `nota sem a conversa: ${texto.slice(0, 120)}`)
    })

    await passo('13', 'Continuar como agente abre o formulário com CLI, modelo e conversa', async () => {
      await abrirCaixa()
      await caixa.getByRole('button', { name: 'Continuar como agente' }).click()
      const painel = page.getByRole('group', { name: 'Configurar novo agente' })
      await painel.waitFor({ timeout: 10_000 })
      await dormir(1_000)
      conferir(await painel.isVisible(), 'o formulário abriu e se fechou sozinho')
      const contexto = painel.getByRole('textbox', { name: 'Contexto inicial', includeHidden: true })
      await contexto.waitFor({ state: 'attached' })
      const valor = await contexto.inputValue()
      conferir(valor.includes('**Pergunta:** PRIMEIRA'), `contexto sem a conversa: ${valor.slice(0, 120)}`)
      const formulario = (await painel.innerText()).replace(/\s+/g, ' ').slice(0, 600)
      conferir(/claude/i.test(formulario) && /haiku/i.test(formulario), `formulário sem CLI/modelo: ${formulario}`)
      return { formulario }
    })

    await passo('14', 'a CLI rodou em userData/pergunta-rapida', async () => {
      const marcas = ['PRIMEIRA', 'LEMBRA']
      // Só o fim do caminho vai para o relatório: o começo leva o nome do usuário.
      const pastas = marcas.map((marca) => (/working directory: (.*)/i.exec(pedidoDe(marca).tudo)?.[1] ?? '').trim().split(/[\\/]+/).slice(-2).join('/'))
      conferir(pastas.every((pasta) => pasta.endsWith('/pergunta-rapida')), `pasta: ${pastas.join(' | ')}`)
      conferir(fs.existsSync(path.join(userData, 'pergunta-rapida')), 'a pasta não existe no perfil')
      return { pastas }
    })

    await passo('15', 'conta fixa: aparece na caixa, responde nela, leva a conversa e não mexe no chat', async () => {
      await page.keyboard.press('Escape')
      const criada = await page.evaluate(async () => {
        const conta = await window.felixo.cliAccounts.create({ providerId: 'claude', label: 'Conta de prova', authKind: 'api-key' })
        if (!conta.ok) return conta
        return window.felixo.cliAccounts.setSecret({ accountId: conta.account.id, secret: 'chave-da-conta-de-prova' })
      })
      if (!criada.ok && /cofre|chaveiro|criptograf|keyring|senha/i.test(criada.message)) return { pulado: criada.message }
      conferir(criada.ok, criada.message)
      const contaDoChat = () => page.evaluate(() => localStorage.getItem('felixo:chat-account'))
      const antes = await contaDoChat()
      await perguntar('ANTES: anote')
      await caixa.getByRole('combobox', { name: 'Conta da pergunta rápida' }).click()
      await page.getByRole('option', { name: /Conta de prova/ }).click({ timeout: 8_000 })
      await perguntar('NACONTA: qual é a minha cor?')
      const pedido = pedidoDe('NACONTA')
      conferir(pedido.chave === 'chave-da-conta-de-prova', 'o pedido não usou a chave da conta')
      conferir(pedido.tudo.includes('PRIMEIRA'), 'a troca de conta perdeu a conversa que está na tela')
      conferir((await contaDoChat()) === antes, 'a escolha de conta do chat mudou')
      return { contaNaCaixa: true }
    })

    await passo('16', '--pergunta com o chat na tela', async () => {
      await fecharCaixa()
      await page.getByRole('button', { name: 'Chat', exact: true }).click()
      await gatilho.waitFor({ state: 'detached' })
      await segundaAbertura('--pergunta')
      await caixa.waitFor({ timeout: 20_000 })
    })

    await passo('17', 'janela no tamanho mínimo: o painel continua inteiro', async () => {
      if (!(await gatilho.count())) await page.reload()
      await gatilho.waitFor()
      await fecharCaixa()
      await page.setViewportSize({ width: 720, height: 500 })
      await abrirCaixa()
      const medida = await geometria()
      // Janela estreita: a barra lateral nasce recolhida, e o formulário não pode abrir escondido nela.
      await caixa.getByRole('button', { name: /PRIMEIRA/ }).or(caixa.locator('p.whitespace-pre-wrap')).first().waitFor()
      if (await caixa.getByRole('button', { name: /PRIMEIRA/ }).count()) await caixa.getByRole('button', { name: /PRIMEIRA/ }).first().click()
      await caixa.getByRole('button', { name: 'Continuar como agente' }).click()
      const painel = page.getByRole('group', { name: 'Configurar novo agente' })
      await painel.waitFor({ timeout: 10_000 })
      await dormir(1_000)
      conferir(await page.locator('.felixo-workbench-sidebar').evaluate((el) => !el.classList.contains('is-collapsed')), 'o formulário abriu com a barra lateral recolhida')
      return medida
    })
  } finally {
    if (saidaDoApp) console.log(`o app encerrou sozinho: ${JSON.stringify(saidaDoApp)}`)
    // O log do app é o que explica um passo que falhou.
    const logs = path.join(userData, 'logs')
    if (fs.existsSync(logs)) fs.cpSync(logs, path.join(saida, 'logs'), { recursive: true })
    await navegador?.close().catch(() => {})
    app.kill()
    api.closeAllConnections()
    api.close()
    fs.writeFileSync(path.join(saida, 'resultado.json'), JSON.stringify({ sistema: process.platform, passos }, null, 2))
  }
  const falhas = passos.filter((p) => !p.ok)
  console.log(`${passos.length - falhas.length}/${passos.length} passos ok; falharam: ${falhas.map((p) => p.id).join(', ') || 'nenhum'}`)
  process.exit(falhas.length || !passos.length ? 1 : 0)
}

// Uma chamada sem prazo que nunca responde não pode segurar o roteiro até o limite da CI.
setTimeout(() => {
  console.error(`o roteiro passou de 10 minutos; último passo: ${passos.at(-1)?.id ?? 'nenhum'}`)
  process.exit(1)
}, 10 * 60_000).unref()

principal().catch((erro) => {
  console.error(erro)
  process.exit(1)
})

'use strict'

require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { removeTreeSync } = require('../../../scripts/build-output.cjs')
const { createRecipes, validarParametros } = require('./recipes.cjs')
const { createSystemRecipeService } = require('./service.cjs')

const BASE = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion'
const TEMA = `${BASE}\\Themes\\Personalize`
const APROVADOS = `${BASE}\\Explorer\\StartupApproved\\Run`
const PROGRAMA = 'Programa de ação'

/** reg.exe e PowerShell de mentira: um mapa `chave|nome` faz de registro. */
function windowsFalso({ valores = {}, programas = [PROGRAMA], falhar = () => false } = {}) {
  const registro = new Map(Object.entries(valores))
  const chamadas = []
  const run = async (arquivo, args) => {
    chamadas.push([arquivo, args])
    if (falhar(args)) throw Object.assign(new Error('Command failed: reg.exe add ...'), { code: 5, cmd: 'reg.exe add' })
    if (arquivo.endsWith('powershell.exe')) {
      if (!args.at(-1).includes('ConvertTo-Json')) return ''
      return JSON.stringify(programas.map((nome) => ({ nome, aprovado: registro.get(`${APROVADOS}|${nome}`) ?? null })))
    }
    const [acao, chave] = args
    const id = `${chave}|${args[args.indexOf('/v') + 1]}`
    if (acao === 'add') {
      registro.set(id, args[args.indexOf('/d') + 1])
      return ''
    }
    if (!registro.has(id)) throw Object.assign(new Error('valor não encontrado'), { code: 1 })
    if (acao === 'delete') registro.delete(id)
    return `    valor    REG_DWORD    0x${Number(registro.get(id) ?? 0).toString(16)}\r\n`
  }
  return { run, registro, chamadas }
}

function montar(t, opcoes, platform = 'win32', env = { SystemRoot: 'C:\\Windows' }) {
  // Com espaço e acento, como a pasta de usuário de muita gente.
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo ajustes ção-'))
  t.after(() => removeTreeSync(userData))
  const windows = windowsFalso(opcoes)
  const novoServico = () => createSystemRecipeService({ userData, recipes: createRecipes({ platform, env, run: windows.run }) })
  return { ...windows, userData, novoServico, servico: novoServico() }
}

test('receitas: lista fechada, com o contrato completo e sem nada que peça administrador', () => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    const receitas = createRecipes({ platform, env: {} })
    assert.deepEqual(receitas.map((receita) => receita.id), ['tema', 'inicializacao', 'rede'])
    for (const receita of receitas) {
      assert.ok(receita.rotulo && receita.sistemas.includes(platform), receita.id)
      assert.ok(['leitura', 'ajuste'].includes(receita.nivel), receita.id)
      assert.equal(receita.precisaAdmin, undefined)
      const exigidas = receita.nivel === 'ajuste' ? ['mostrar', 'ler', 'destino', 'texto', 'titulo', 'escrever'] : ['mostrar']
      for (const funcao of exigidas) assert.equal(typeof receita[funcao], 'function', `${receita.id}.${funcao}`)
    }
  }
})

test('tema: aplica com argumentos fixos e o desfazer volta ao que era depois de reiniciar o app', async (t) => {
  const { servico, novoServico, registro, chamadas } = montar(t, { valores: { [`${TEMA}|AppsUseLightTheme`]: '1' } })

  const feito = await servico.aplicar('tema', { modo: 'escuro' }, { origem: '/proj' })

  assert.equal(feito.texto, 'Tema: escuro')
  assert.equal(registro.get(`${TEMA}|AppsUseLightTheme`), '0')
  assert.equal(registro.get(`${TEMA}|SystemUsesLightTheme`), '0')
  assert.deepEqual(chamadas.find(([, args]) => args[0] === 'add'), [
    'C:\\Windows\\System32\\reg.exe',
    ['add', TEMA, '/v', 'AppsUseLightTheme', '/t', 'REG_DWORD', '/d', '0', '/f'],
  ])

  const depois = novoServico()
  const [mudanca] = depois.historico()
  assert.deepEqual([mudanca.de, mudanca.para, mudanca.origem, mudanca.ok], ['claro', 'escuro', '/proj', true])
  await depois.desfazer(feito.mudancaId)
  assert.equal(registro.get(`${TEMA}|AppsUseLightTheme`), '1')
  // O valor que não existia volta a não existir.
  assert.equal(registro.has(`${TEMA}|SystemUsesLightTheme`), false)
  assert.ok(depois.historico()[0].desfeito)
  await assert.rejects(depois.desfazer(feito.mudancaId), /já foi desfeita/)
})

test('tema já no modo pedido: nada é escrito nem registrado', async (t) => {
  const { servico, chamadas } = montar(t)

  assert.deepEqual(await servico.aplicar('tema', { modo: 'claro' }), { mudancaId: null, texto: 'Tema: claro' })
  assert.ok(chamadas.every(([, args]) => args[0] === 'query'))
  assert.deepEqual(servico.historico(), [])
})

test('programas que abrem com o Windows: desliga sem apagar nada e o desfazer tira o que foi criado', async (t) => {
  const { servico, registro, chamadas } = montar(t)

  const feito = await servico.aplicar('inicializacao', { programa: PROGRAMA.toUpperCase(), estado: 'desligado' })

  assert.equal(feito.texto, `Abrir com o Windows, ${PROGRAMA}: desligado`)
  assert.match(registro.get(`${APROVADOS}|${PROGRAMA}`), /^03/)
  assert.ok(chamadas.some(([, args]) => args.includes(PROGRAMA) && args.includes('REG_BINARY')))
  await servico.desfazer(feito.mudancaId)
  assert.equal(registro.has(`${APROVADOS}|${PROGRAMA}`), false)
})

test('o script da lista não devolve o resultado de um if vazio, que o PowerShell 5.1 escreve como {}', async (t) => {
  const { servico, chamadas } = montar(t)

  await servico.receita('inicializacao').mostrar()

  const script = chamadas[0][1].at(-1)
  assert.doesNotMatch(script, /\$hex = if/)
  assert.match(script, /\$hex = \$null/)
})

test('receita fora da lista ou parâmetro inválido é recusado com mensagem clara, sem tocar no sistema', async (t) => {
  const { servico, chamadas } = montar(t)

  await assert.rejects(servico.planejar('firewall', {}), /Não existe a receita "firewall"/)
  await assert.rejects(servico.planejar('tema', { modo: 'roxo' }), /--modo=claro ou --modo=escuro/)
  await assert.rejects(servico.planejar('tema', { modo: 'claro', extra: 'x' }), /não tem o parâmetro "extra"/)
  await assert.rejects(servico.planejar('rede', {}), /só consulta/)
  await assert.rejects(servico.planejar('inicializacao', { programa: 'x', estado: 'apagado' }), /--estado=/)
  assert.deepEqual(chamadas, [])
  await assert.rejects(servico.planejar('inicializacao', { programa: 'não existe', estado: 'ligado' }), /Não há "não existe"/)
  assert.deepEqual(validarParametros(servico.receita('tema'), { modo: 'claro' }), { modo: 'claro' })
})

test('falha no meio devolve o valor anterior e fica registrada', async (t) => {
  const { servico, registro } = montar(t, {
    valores: { [`${TEMA}|AppsUseLightTheme`]: '1', [`${TEMA}|SystemUsesLightTheme`]: '1' },
    falhar: (args) => args[0] === 'add' && args.includes('SystemUsesLightTheme') && args.includes('0'),
  })

  t.mock.method(console, 'error', () => {})
  await assert.rejects(servico.aplicar('tema', { modo: 'escuro' }), /^Error: O computador não aceitou a mudança\.$/)
  assert.equal(registro.get(`${TEMA}|AppsUseLightTheme`), '1')
  assert.equal(servico.historico()[0].ok, false)
})

test('registro editado à mão não vira escrita no sistema', async (t) => {
  const { servico, userData, chamadas } = montar(t)
  fs.mkdirSync(path.join(userData, 'sistema'), { recursive: true })
  fs.writeFileSync(
    path.join(userData, 'sistema', 'registro.jsonl'),
    `{"linha cortada\n${JSON.stringify({ id: 's-0000000a', receita: 'tema', titulo: 'Tema', params: { modo: 'claro' }, antes: { aplicativos: 'calc', barra: 1 }, de: 'claro' })}\n`,
  )

  await assert.rejects(servico.desfazer('s-0000000a'), /registro desta mudança está inválido/)
  assert.deepEqual(chamadas, [])
})

test('Linux: o tema muda pelo gsettings, só no GNOME', async (t) => {
  let esquema = "'default'\n"
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-gnome-'))
  t.after(() => removeTreeSync(userData))
  const run = async (arquivo, args) => {
    if (args[0] === 'set') esquema = `'${args.at(-1)}'\n`
    return esquema
  }
  const com = (XDG_CURRENT_DESKTOP) =>
    createSystemRecipeService({ userData, recipes: createRecipes({ platform: 'linux', env: { XDG_CURRENT_DESKTOP }, run }) })

  await assert.rejects(com('KDE').planejar('tema', { modo: 'escuro' }), /só muda no GNOME/)
  const feito = await com('ubuntu:GNOME').aplicar('tema', { modo: 'escuro' })
  assert.equal(esquema, "'prefer-dark'\n")
  await com('ubuntu:GNOME').desfazer(feito.mudancaId)
  assert.equal(esquema, "'default'\n")
})

test('Linux: desliga o que abre ao entrar gravando Hidden=true, e o desfazer devolve o arquivo como era', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo início ção-'))
  t.after(() => removeTreeSync(home))
  const pasta = path.join(home, '.config', 'autostart')
  fs.mkdirSync(pasta, { recursive: true })
  const atalho = '[Desktop Entry]\nType=Application\nName=Programa de ação\nExec=/opt/x\n\n[Desktop Action novo]\nName=Novo\n'
  const antigo = '[Desktop Entry]\nName=Parado\nX-GNOME-Autostart-enabled=false\n'
  fs.writeFileSync(path.join(pasta, 'x.desktop'), atalho)
  fs.writeFileSync(path.join(pasta, 'parado.desktop'), antigo)
  fs.writeFileSync(path.join(pasta, 'leia-me.txt'), 'não é atalho')
  const recipes = createRecipes({ platform: 'linux', env: { HOME: home } })
  const servico = createSystemRecipeService({ userData: path.join(home, 'dados'), recipes })
  const ler = (nome) => fs.readFileSync(path.join(pasta, nome), 'utf8')

  assert.equal(await servico.receita('inicializacao').mostrar(), 'Parado: desligado\nPrograma de ação: ligado')
  const desligado = await servico.aplicar('inicializacao', { programa: 'programa de ação', estado: 'desligado' })
  assert.equal(desligado.texto, 'Abrir ao entrar na conta, Programa de ação: desligado')
  assert.equal(ler('x.desktop'), atalho.replace('[Desktop Entry]\n', '[Desktop Entry]\nHidden=true\n'))
  await servico.desfazer(desligado.mudancaId)
  assert.equal(ler('x.desktop'), atalho)

  const ligado = await servico.aplicar('inicializacao', { programa: 'Parado', estado: 'ligado' })
  assert.match(ler('parado.desktop'), /^X-GNOME-Autostart-enabled=true$/m)
  await servico.desfazer(ligado.mudancaId)
  assert.equal(ler('parado.desktop'), antigo)

  await assert.rejects(servico.planejar('inicializacao', { programa: '../x', estado: 'desligado' }), /Não há "..\/x"/)
  // Registro editado à mão não escreve fora da pasta.
  await assert.rejects(recipes[1].escrever({ arquivo: '../../.bashrc.desktop', hidden: 'true', gnome: null }), /inválido/)
})

/** `osascript` e `defaults` de mentira, com a aparência e os Itens de Início de um Mac. */
function macFalso({ automatico = false, negado = false } = {}) {
  const mac = { escuro: false, automatico, itens: [{ nome: 'Programa de ação', caminho: '/Applications/Programa de ação.app', oculto: true }] }
  const chamadas = []
  const run = async (arquivo, args) => {
    chamadas.push([arquivo, ...args])
    if (arquivo === '/usr/bin/defaults') {
      if (args[0] === 'read') {
        if (!mac.automatico) throw Object.assign(new Error('does not exist'), { code: 1 })
        return '1\n'
      }
      mac.automatico = args[0] === 'write'
      return ''
    }
    if (negado) throw Object.assign(new Error('Command failed'), { cmd: 'osascript', stderr: 'Not authorized to send Apple events to System Events. (-1743)' })
    if (args[0] === '-l') return JSON.stringify(mac.itens)
    const [, script, ...valores] = args
    if (script.includes('get dark mode')) return `${mac.escuro}\n`
    if (script.includes('set dark mode')) mac.escuro = script.endsWith('true')
    if (script.includes('delete login item')) mac.itens = mac.itens.filter((item) => item.nome !== valores[0])
    if (script.includes('make login item')) mac.itens.push({ nome: path.posix.basename(valores[0], '.app'), caminho: valores[0], oculto: valores[1] === 'true' })
    return ''
  }
  return { mac, chamadas, run }
}

function servicoMac(t, falso) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mac-'))
  t.after(() => removeTreeSync(userData))
  return createSystemRecipeService({ userData, recipes: createRecipes({ platform: 'darwin', run: falso.run, existe: () => true }) })
}

test('macOS: tema pelo System Events, e o desfazer devolve a aparência automática', async (t) => {
  const falso = macFalso({ automatico: true })
  const servico = servicoMac(t, falso)

  const feito = await servico.aplicar('tema', { modo: 'escuro' })
  assert.equal(feito.texto, 'Tema: escuro')
  assert.deepEqual([falso.mac.escuro, falso.mac.automatico], [true, false])
  await servico.desfazer(feito.mudancaId)
  assert.deepEqual([falso.mac.escuro, falso.mac.automatico], [false, true])
})

test('macOS: tira o Item de Início e o desfazer o recria; nome e caminho vão como argumento', async (t) => {
  const falso = macFalso()
  const servico = servicoMac(t, falso)
  const antes = structuredClone(falso.mac.itens)

  const feito = await servico.aplicar('inicializacao', { programa: 'programa de ação', estado: 'desligado' })
  assert.deepEqual(falso.mac.itens, [])
  assert.ok(falso.chamadas.every(([, , script]) => !String(script).includes('Programa de')))
  await servico.desfazer(feito.mudancaId)
  assert.deepEqual(falso.mac.itens, antes)
  await assert.rejects(servico.planejar('inicializacao', { programa: 'não existe', estado: 'desligado' }), /Não há "não existe"/)
  await assert.rejects(servico.planejar('inicializacao', { programa: 'não existe', estado: 'ligado' }), /desfazer/)
})

test('macOS sem permissão de Automação: diz onde liberar e não grava nada', async (t) => {
  const servico = servicoMac(t, macFalso({ negado: true }))

  await assert.rejects(servico.aplicar('tema', { modo: 'escuro' }), /Privacidade e Segurança > Automação/)
  assert.deepEqual(servico.historico(), [])
})

test('rede: diagnóstico só consulta e diz o que falhou', async () => {
  const rede = createRecipes({
    platform: 'darwin',
    rede: {
      interfaces: () => ({ en0: [{ family: 'IPv4', address: '192.0.2.10', internal: false }], lo0: [{ family: 'IPv4', address: '127.0.0.1', internal: true }] }),
      resolver: async () => {},
      conectar: async () => Promise.reject(new Error('sem rota')),
    },
  }).at(-1)

  const texto = await rede.mostrar()

  assert.match(texto, /Conexões ativas: en0 \(192\.0\.2\.10\)\./)
  assert.match(texto, /DNS\): \d+ ms/)
  assert.match(texto, /1\.1\.1\.1\): falhou/)
})

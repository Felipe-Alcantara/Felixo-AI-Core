'use strict'

require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { buildLaunchdPlist, buildSystemdUnits, buildTaskXml, describeRoutine, normalizeRoutine } = require('../core/routines.cjs')
const { createRoutineService, executavelDaRotina } = require('./routines-service.cjs')
const { createSystemRecipeService } = require('./system-recipes/service.cjs')

const AGORA = new Date(2026, 11, 22, 12, 0).getTime()
const SEMANAL = { nome: 'Sexta', acao: 'abrir-programa', quando: 'semanal', dia: 'Sexta-feira', hora: '18:00' }

test('rotina: só entram as ações e os gatilhos das listas fechadas', () => {
  assert.deepEqual(normalizeRoutine(SEMANAL, AGORA), { nome: 'Sexta', acao: 'abrir-programa', quando: 'semanal', hora: '18:00', dia: 5 })
  assert.deepEqual(describeRoutine({ ...SEMANAL, dia: 6 }).quando, 'Todo sábado às 18:00')
  for (const [mudanca, erro] of [
    [{ acao: 'limpar-temporarios' }, /não reconhecida/],
    [{ acao: 'atalho' }, /--atalho/],
    [{ acao: 'atalho', atalho: '-x' }, /hífen/],
    [{ quando: 'sempre' }, /--quando/],
    [{ hora: '25:00' }, /--hora/],
    [{ dia: 'feriado' }, /--dia/],
    [{ nome: 'a\nb' }, /nome/],
    [{ quando: 'uma-vez', data: '2026-02-30' }, /--data/],
    [{ quando: 'uma-vez', data: '2026-12-01' }, /já passaram/],
  ]) {
    assert.throws(() => normalizeRoutine({ ...SEMANAL, ...mudanca }, AGORA), erro)
  }
})

test('rotina: o que o sistema guarda leva só o executável e o id, escapados', () => {
  const exe = 'C:\\Programas\\Ação & "Teste" $HOME 100%\\Felixo AI Core.exe'
  const rotina = { ...normalizeRoutine({ ...SEMANAL, nome: '<calc.exe>' }, AGORA), id: 'r-0123abcd' }

  const xml = buildTaskXml(rotina, { exe, userId: 'PC\\João', agora: AGORA })
  assert.ok(xml.includes('<Command>C:\\Programas\\Ação &amp; &quot;Teste&quot; $HOME 100%\\Felixo AI Core.exe</Command>'))
  assert.ok(xml.includes('<Arguments>--rotina=r-0123abcd</Arguments>'))
  assert.ok(xml.includes('<StartBoundary>2026-12-25T18:00:00</StartBoundary>'))
  assert.ok(xml.includes('<Friday />'))
  const entrar = buildTaskXml({ ...rotina, quando: 'ao-entrar' }, { exe, userId: 'PC\\João', agora: AGORA })
  assert.ok(entrar.includes('<LogonTrigger><Enabled>true</Enabled><UserId>PC\\João</UserId></LogonTrigger>'))

  const plist = buildLaunchdPlist(rotina, { exe })
  assert.ok(plist.includes('<key>Weekday</key><integer>5</integer><key>Hour</key><integer>18</integer>'))

  const unidades = buildSystemdUnits(rotina, { exe })
  assert.ok(unidades.service.includes('ExecStart="C:\\\\Programas\\\\Ação & \\"Teste\\" $$HOME 100%%\\\\Felixo AI Core.exe" --rotina=r-0123abcd'))
  assert.ok(unidades.timer.includes('OnCalendar=Fri *-*-* 18:00:00'))

  for (const artefato of [xml, plist, unidades.service, unidades.timer]) assert.ok(!artefato.includes('calc.exe'))
})

test('rotina: no AppImage a tarefa chama o arquivo, não a montagem temporária', () => {
  const env = { APPIMAGE: '/home/x/Felixo.AppImage' }
  assert.equal(executavelDaRotina({ platform: 'linux', env, execPath: '/tmp/.mount_a/felixo' }), env.APPIMAGE)
  assert.equal(executavelDaRotina({ platform: 'win32', env, execPath: 'C:\\a.exe' }), 'C:\\a.exe')
})

/** Serviço num HOME de mentira, com um agendador falso que lembra o que recebeu. */
function montar(platform, extra = {}) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-rotinas-'))
  const programa = path.join(raiz, 'programa com acentuação.exe')
  fs.writeFileSync(programa, '')
  const comandos = []
  const tarefas = new Set()
  const abertos = []
  let proximo = 0
  const servico = createRoutineService({
    configDir: path.join(raiz, 'config'),
    platform,
    env: {},
    exe: path.join(raiz, 'app'),
    homeDir: path.join(raiz, 'home'),
    tmpDir: raiz,
    uid: 501,
    isPackaged: true,
    isTemporary: () => false,
    now: () => AGORA,
    newId: () => `r-0000000${++proximo}`,
    openPath: async (alvo) => (abertos.push(alvo), ''),
    run: async (arquivo, args) => {
      comandos.push([path.basename(arquivo), ...args])
      if (arquivo.endsWith('schtasks.exe')) {
        const nome = args[2]
        if (args[0] === '/Create') tarefas.add(nome)
        else if (!tarefas.has(nome)) throw new Error('não existe')
        else if (args[0] === '/Delete') tarefas.delete(nome)
      }
      return { stdout: 'Backup\n' }
    },
    ...extra,
  })
  const arquivos = () => fs.readdirSync(raiz, { recursive: true }).filter((nome) => /\.(plist|timer|service|xml)$/.test(nome))
  return { servico, programa, comandos, tarefas, abertos, arquivos, limpar: () => fs.rmSync(raiz, { recursive: true, force: true }) }
}

for (const platform of ['win32', 'darwin', 'linux']) {
  test(`rotina (${platform}): criar, pausar, ligar e remover sem deixar resto`, async (t) => {
    const { servico, programa, comandos, tarefas, arquivos, limpar } = montar(platform)
    t.after(limpar)

    const rotina = await servico.create(SEMANAL, { programa })
    const [listada] = await servico.list()
    assert.equal(listada.noSistema, true)
    assert.equal(listada.oque, `Abrir ${programa}`)
    assert.equal(listada.proxima, new Date(2026, 11, 25, 18, 0).getTime())

    await servico.setPaused(rotina.id, true)
    assert.equal((await servico.list())[0].noSistema, false)
    await servico.setPaused(rotina.id, false)
    assert.equal((await servico.list())[0].noSistema, true)

    await servico.remove(rotina.id)
    assert.deepEqual(await servico.list(), [])
    assert.equal(tarefas.size, 0)
    assert.deepEqual(arquivos(), [])
    // Nunca passa por shell: cada argumento vai separado.
    assert.ok(comandos.every(([nome]) => ['schtasks.exe', 'launchctl', 'systemctl'].includes(nome)))
  })
}

test('rotina de ajuste: só o que está nas receitas, sem mexer em nada antes da hora, e com desfazer', async (t) => {
  let modo = 'claro'
  const tema = {
    id: 'tema',
    nivel: 'ajuste',
    parametros: { modo: ['claro', 'escuro'] },
    titulo: () => 'Tema',
    ler: async () => ({ modo }),
    destino: (params) => ({ modo: params.modo }),
    texto: (estado) => estado.modo,
    escrever: async (estado) => void (modo = estado.modo),
  }
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-rotinas-ajuste-'))
  const ajustes = createSystemRecipeService({ userData, recipes: [tema, { id: 'rede', nivel: 'leitura', parametros: {} }] })
  const { servico, comandos, limpar } = montar('win32', { ajustes })
  t.after(() => (limpar(), fs.rmSync(userData, { recursive: true, force: true })))
  const noite = { nome: 'Noite', acao: 'ajuste', receita: 'tema', params: { modo: 'escuro' }, quando: 'diaria', hora: '19:00' }

  for (const [mudanca, erro] of [
    [{ receita: 'rede' }, /--receita=tema/],
    [{ receita: 'formatar' }, /--receita=tema/],
    [{ params: { modo: 'roxo' } }, /--modo=claro/],
    [{ params: { modo: 'escuro', comando: 'del' } }, /não tem o parâmetro/],
  ]) {
    await assert.rejects(servico.create({ ...noite, ...mudanca }), erro)
  }
  assert.equal(comandos.length, 0)

  const { id } = await servico.create(noite)
  assert.equal(modo, 'claro')
  assert.equal((await servico.list())[0].oque, 'Mudar o tema para escuro')
  assert.equal((await servico.run(id)).ok, true)
  assert.equal(modo, 'escuro')
  assert.equal(ajustes.historico()[0].origem, 'rotina Noite')
})

test('rotina no Linux: executável e .desktop são lançados, não abertos como documento', { skip: process.platform === 'win32' && 'sem bit de execução no Windows' }, async (t) => {
  const lancados = []
  const { servico, programa, abertos, limpar } = montar('linux', { lancar: async (arquivo, args) => void lancados.push([arquivo, ...args]) })
  t.after(limpar)
  const executavel = path.join(path.dirname(programa), 'obs')
  const atalho = `${executavel}.desktop`
  fs.writeFileSync(executavel, '#!/bin/sh\n', { mode: 0o755 })
  fs.writeFileSync(atalho, '')

  for (const alvo of [executavel, atalho, programa]) {
    const { id } = await servico.create(SEMANAL, { programa: alvo })
    assert.equal((await servico.run(id)).ok, true)
  }
  assert.deepEqual(lancados, [[executavel], ['gio', 'launch', atalho]])
  assert.deepEqual(abertos, [programa])
})

test('rotina: executa só o que está na lista e conclui a de uma vez só', async (t) => {
  const { servico, programa, abertos, tarefas, limpar } = montar('win32')
  t.after(limpar)
  const { id } = await servico.create({ nome: 'Uma', acao: 'abrir-programa', quando: 'uma-vez', data: '2026-12-23', hora: '09:00' }, { programa })

  assert.equal(await servico.run('r-ffffffff'), null)
  assert.equal((await servico.run(id)).ok, true)
  assert.deepEqual(abertos, [programa])
  assert.equal(tarefas.size, 0)
  const [listada] = await servico.list()
  assert.equal(listada.concluida, true)
  assert.equal(listada.ultima.ok, true)

  fs.unlinkSync(programa)
  assert.match((await servico.run(id)).mensagem, /não está mais/)
})

test('rotina: recusa app de desenvolvimento ou em pasta temporária, e não perde a lista', async (t) => {
  for (const [extra, erro] of [
    [{ isPackaged: false }, /app instalado/],
    [{ isTemporary: () => true }, /pasta temporária/],
  ]) {
    const { servico, programa, comandos, limpar } = montar('win32', extra)
    t.after(limpar)
    await assert.rejects(servico.create(SEMANAL, { programa }), erro)
    assert.equal(comandos.length, 0)
  }

  const recusado = montar('linux', { run: async () => Promise.reject(new Error('sem systemd')) })
  t.after(recusado.limpar)
  await assert.rejects(recusado.servico.create(SEMANAL, { programa: recusado.programa }), /não aceitou/)
  assert.deepEqual(await recusado.servico.list(), [])
  assert.deepEqual(recusado.arquivos(), [])

  const ilegivel = montar('win32')
  t.after(ilegivel.limpar)
  const config = path.join(path.dirname(ilegivel.programa), 'config')
  fs.mkdirSync(config)
  fs.writeFileSync(path.join(config, 'rotinas.json'), '{quebrado')
  await assert.rejects(ilegivel.servico.create(SEMANAL, { programa: ilegivel.programa }), /ilegível/)
  assert.equal(fs.readFileSync(path.join(config, 'rotinas.json'), 'utf8'), '{quebrado')
})

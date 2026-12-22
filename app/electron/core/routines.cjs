'use strict'

/**
 * @module core/routines
 * Rotinas do sistema: o que vale como rotina (listas fechadas) e como cada
 * sistema a escreve. Puro, sem disco e sem processo.
 *
 * Nenhum texto de agente entra no que o sistema guarda: a tarefa agendada leva
 * só o executável do app e o id gerado pelo próprio app (`--rotina=<id>`).
 */

const { appText } = require('./app-locale.cjs')
const { nextRunAt } = require('../services/agent-schedule.cjs')
const { createRecipes, validarParametros } = require('../services/system-recipes/recipes.cjs')

const PASTA_WINDOWS = 'Felixo AI Core'
const PREFIXO_MAC = 'com.felixo.rotina.'
const PREFIXO_LINUX = 'felixo-rotina-'
const ID_ROTINA = /^r-[a-z0-9]{8}$/
const NOME_MAX = 80

const ACOES = ['abrir-programa', 'atalho', 'ajuste']
/** Frase de cada ajuste de `felixo sistema` que uma rotina pode repetir. */
const FRASES_DE_AJUSTE = {
  tema: ({ modo }) => appText(`Mudar o tema para ${modo}`, `Switch the theme to ${modo === 'escuro' ? 'dark' : 'light'}`),
  inicializacao: ({ programa, estado }) =>
    appText(
      `${estado === 'ligado' ? 'Ligar' : 'Desligar'} "${programa}" no que abre com o Windows`,
      `Turn "${programa}" ${estado === 'ligado' ? 'on' : 'off'} in what opens with Windows`,
    ),
}
const QUANDO = ['diaria', 'semanal', 'uma-vez', 'ao-entrar']
/** Mesma ordem de `Date#getDay` e do `Weekday` do launchd. */
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const DIAS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab']
const DIAS_WINDOWS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const DIAS_SYSTEMD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const texto = (valor) => (typeof valor === 'string' ? valor.trim() : '')

function textoCurto(valor, erro) {
  const limpo = texto(valor)
  if (!limpo || limpo.length > NOME_MAX || /\p{Cc}/u.test(limpo)) throw new Error(erro)
  return limpo
}

function normalizarDia(valor) {
  if (Number.isInteger(valor) && valor >= 0 && valor <= 6) return valor
  const curto = texto(valor).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().slice(0, 3)
  const dia = DIAS_CURTOS.indexOf(curto)
  if (dia < 0) throw new Error('Informe o dia com --dia=segunda, terca, quarta, quinta, sexta, sabado ou domingo.')
  return dia
}

/** `AAAA-MM-DD` + `HH:MM` no horário local; `null` quando a data não existe. */
function instanteLocal(data, hora) {
  const [ano, mes, dia] = data.split('-').map(Number)
  const [h, m] = hora.split(':').map(Number)
  const instante = new Date(ano, mes - 1, dia, h, m)
  return instante.getMonth() === mes - 1 && instante.getDate() === dia ? instante.getTime() : null
}

/**
 * Valida o que veio de fora (linha de comando, pedido em disco, arquivo).
 *
 * @returns {{ nome: string, acao: string, atalho?: string, receita?: string, params?: object, quando: string, hora?: string, dia?: number, data?: string }}
 */
function normalizeRoutine(entrada, agora = Date.now(), receitas = createRecipes()) {
  const nome = textoCurto(entrada?.nome, `Informe o nome da rotina com --nome="..." (até ${NOME_MAX} caracteres).`)
  const acao = texto(entrada?.acao)
  if (!ACOES.includes(acao)) {
    throw new Error(
      `Ação de rotina não reconhecida: "${acao}". Aceitas: abrir-programa (a pessoa escolhe o programa ao confirmar), atalho (atalho do macOS) e ajuste (um ajuste de "felixo sistema").`,
    )
  }
  const rotina = { nome, acao }
  if (acao === 'atalho') {
    rotina.atalho = textoCurto(entrada.atalho, 'Informe o atalho do macOS com --atalho="nome".')
    if (rotina.atalho.startsWith('-')) throw new Error('O nome do atalho não pode começar com hífen.')
  }
  if (acao === 'ajuste') {
    const receita = receitas.find((item) => item.id === texto(entrada.receita) && item.nivel === 'ajuste')
    if (!receita) {
      const aceitas = receitas.filter((item) => item.nivel === 'ajuste').map((item) => item.id)
      throw new Error(
        aceitas.length ? `Informe --receita=${aceitas.join(' ou --receita=')}.` : 'Este computador ainda não tem ajuste que uma rotina possa repetir.',
      )
    }
    rotina.receita = receita.id
    rotina.params = validarParametros(receita, entrada.params)
  }

  const quando = texto(entrada?.quando)
  if (!QUANDO.includes(quando)) throw new Error(`Informe --quando=${QUANDO.join(', ')}.`)
  rotina.quando = quando
  if (quando === 'ao-entrar') return rotina

  rotina.hora = texto(entrada.hora)
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(rotina.hora)) throw new Error('Informe --hora=HH:MM (00:00 a 23:59).')
  if (quando === 'semanal') rotina.dia = normalizarDia(entrada.dia)
  if (quando === 'uma-vez') {
    rotina.data = texto(entrada.data)
    const instante = /^\d{4}-\d{2}-\d{2}$/.test(rotina.data) ? instanteLocal(rotina.data, rotina.hora) : null
    if (instante === null) throw new Error('Informe --data=AAAA-MM-DD (uma data que exista).')
    if (instante <= agora) throw new Error('A data e a hora da rotina já passaram.')
  }
  return rotina
}

/** Frases que a pessoa lê antes de aceitar e na lista. */
function describeRoutine(rotina) {
  const oque =
    rotina.acao === 'atalho'
      ? appText(`Rodar o atalho "${rotina.atalho}"`, `Run the shortcut "${rotina.atalho}"`)
      : rotina.acao === 'ajuste'
        ? (FRASES_DE_AJUSTE[rotina.receita]?.(rotina.params ?? {}) ?? appText(`Ajuste "${rotina.receita}"`, `Setting "${rotina.receita}"`))
        : rotina.programa
          ? appText(`Abrir ${rotina.programa}`, `Open ${rotina.programa}`)
          : appText('Abrir um programa que você escolhe ao confirmar', 'Open a program you choose when confirming')
  const quando = {
    diaria: appText(`Todo dia às ${rotina.hora}`, `Every day at ${rotina.hora}`),
    semanal: appText(`${rotina.dia % 6 === 0 ? 'Todo' : 'Toda'} ${DIAS[rotina.dia]} às ${rotina.hora}`, `Every ${DIAS_EN[rotina.dia]} at ${rotina.hora}`),
    'uma-vez': appText(`Uma vez, em ${rotina.data?.split('-').reverse().join('/')} às ${rotina.hora}`, `Once, on ${rotina.data} at ${rotina.hora}`),
    'ao-entrar': appText('Toda vez que você entrar no computador', 'Every time you sign in to the computer'),
  }[rotina.quando]
  const ate = rotina.quando === 'uma-vez' ? appText('Acaba depois de rodar.', 'Ends after it runs.') : appText('Continua até você pausar ou remover.', 'Continues until you pause or remove it.')
  return { oque, quando, ate }
}

/** Próxima execução em ms; `null` quando não há horário (ao entrar, ou data que passou). */
function nextRoutineRun(rotina, agora = Date.now()) {
  if (rotina.quando === 'ao-entrar') return null
  if (rotina.quando === 'uma-vez') {
    const instante = instanteLocal(rotina.data, rotina.hora)
    return instante > agora ? instante : null
  }
  return nextRunAt({ times: [rotina.hora], weekdays: rotina.quando === 'semanal' ? [rotina.dia] : undefined }, agora)
}

const escaparXml = (valor) =>
  String(valor).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c])

const doisDigitos = (n) => String(n).padStart(2, '0')

function dataHoraLocal(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}T${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}:00`
}

/** XML do Agendador de Tarefas: do próprio usuário, só com ele conectado, sem administrador. */
function buildTaskXml(rotina, { exe, userId, agora = Date.now() }) {
  const usuario = `<UserId>${escaparXml(userId)}</UserId>`
  let gatilho
  if (rotina.quando === 'ao-entrar') {
    // Sem `UserId` o gatilho vale para qualquer usuário e o Windows pede administrador.
    gatilho = `<LogonTrigger><Enabled>true</Enabled>${usuario}</LogonTrigger>`
  } else {
    // Começo sempre no futuro: um começo que já passou contaria como execução perdida.
    const inicio = `<StartBoundary>${dataHoraLocal(nextRoutineRun(rotina, agora))}</StartBoundary><Enabled>true</Enabled>`
    gatilho = {
      'uma-vez': `<TimeTrigger>${inicio}</TimeTrigger>`,
      diaria: `<CalendarTrigger>${inicio}<ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay></CalendarTrigger>`,
      semanal: `<CalendarTrigger>${inicio}<ScheduleByWeek><DaysOfWeek><${DIAS_WINDOWS[rotina.dia]} /></DaysOfWeek><WeeksInterval>1</WeeksInterval></ScheduleByWeek></CalendarTrigger>`,
    }[rotina.quando]
  }
  // `ExecutionTimeLimit` PT0S: com limite, o Agendador encerraria junto o programa que a rotina abriu.
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Rotina criada pelo Felixo AI Core. Veja e desligue no app, em Configurações, Geral, Rotinas.</Description></RegistrationInfo>
  <Triggers>${gatilho}</Triggers>
  <Principals><Principal id="Author">${usuario}<LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>Parallel</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
  </Settings>
  <Actions Context="Author"><Exec><Command>${escaparXml(exe)}</Command><Arguments>--rotina=${rotina.id}</Arguments></Exec></Actions>
</Task>
`
}

/** LaunchAgent do usuário. */
function buildLaunchdPlist(rotina, { exe }) {
  const inteiros = (campos) =>
    Object.entries(campos)
      .map(([chave, valor]) => `<key>${chave}</key><integer>${valor}</integer>`)
      .join('')
  let gatilho = '<key>RunAtLoad</key><true/>'
  if (rotina.quando !== 'ao-entrar') {
    const [Hour, Minute] = rotina.hora.split(':').map(Number)
    const [, Month, Day] = (rotina.data ?? '').split('-').map(Number)
    const campos = {
      diaria: { Hour, Minute },
      semanal: { Weekday: rotina.dia, Hour, Minute },
      'uma-vez': { Month, Day, Hour, Minute },
    }[rotina.quando]
    gatilho = `<key>StartCalendarInterval</key><dict>${inteiros(campos)}</dict>`
  }
  // `AbandonProcessGroup`: sem ele o launchd encerra o que a rotina abriu quando ela termina.
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${PREFIXO_MAC}${rotina.id}</string>
  <key>ProgramArguments</key><array><string>${escaparXml(exe)}</string><string>--rotina=${rotina.id}</string></array>
  ${gatilho}
  <key>AbandonProcessGroup</key><true/>
</dict>
</plist>
`
}

/** Par `.service` + `.timer` do systemd do usuário. */
function buildSystemdUnits(rotina, { exe }) {
  // No `ExecStart`, `%` e `$` são substituídos pelo systemd mesmo entre aspas.
  const caminho = exe.replace(/["\\]/g, (c) => `\\${c}`).replace(/%/g, '%%').replace(/\$/g, () => '$$')
  const calendario = {
    diaria: `*-*-* ${rotina.hora}:00`,
    semanal: `${DIAS_SYSTEMD[rotina.dia]} *-*-* ${rotina.hora}:00`,
    'uma-vez': `${rotina.data} ${rotina.hora}:00`,
  }[rotina.quando]
  return {
    // `KillMode=process`: sem ele o systemd encerra o que a rotina abriu quando ela termina.
    service: `[Unit]
Description=Rotina do Felixo AI Core

[Service]
Type=oneshot
KillMode=process
ExecStart="${caminho}" --rotina=${rotina.id}
`,
    timer: `[Unit]
Description=Rotina do Felixo AI Core

[Timer]
${calendario ? `OnCalendar=${calendario}\nPersistent=true` : 'OnStartupSec=30'}

[Install]
WantedBy=timers.target
`,
  }
}

module.exports = {
  ID_ROTINA,
  PASTA_WINDOWS,
  PREFIXO_LINUX,
  PREFIXO_MAC,
  buildLaunchdPlist,
  buildSystemdUnits,
  buildTaskXml,
  describeRoutine,
  nextRoutineRun,
  normalizeRoutine,
}

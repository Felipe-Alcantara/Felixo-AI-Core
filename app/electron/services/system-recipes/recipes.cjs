'use strict'

/**
 * @module services/system-recipes/recipes
 * Os ajustes do sistema que o app sabe fazer. Lista fechada: cada receita é
 * código do app; o agente só escolhe a receita e os valores dos parâmetros.
 *
 * Receita de ajuste: `ler` devolve o estado que ela toca, `destino` o estado
 * pedido, `texto` diz um estado em português e `escrever` grava um estado.
 * Aplicar é `escrever(destino)` e desfazer é `escrever(antes)`: o mesmo caminho.
 * Nenhuma pede administrador nem mexe em firewall, antivírus, contas ou
 * instalação de programa.
 */

const dns = require('node:dns')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { appText } = require('../../core/app-locale.cjs')

const CHAVE_WINDOWS = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion'
const CHAVE_TEMA = `${CHAVE_WINDOWS}\\Themes\\Personalize`
const CHAVE_APROVADOS = `${CHAVE_WINDOWS}\\Explorer\\StartupApproved\\Run`
/** O mesmo formato que o Gerenciador de Tarefas grava: byte par liga, ímpar desliga. */
const INICIO_LIGADO = '020000000000000000000000'
const INICIO_DESLIGADO = '030000000000000000000000'
const COMANDO_TIMEOUT_MS = 30_000
const REDE_TIMEOUT_MS = 5_000

// Scripts fixos, sem nada vindo de fora. A lista sai por aqui porque o reg.exe
// escreve na página de código do console e estraga nome com acento.
const LISTAR_INICIALIZACAO = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  "$base = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion'",
  "$run = Get-Item -LiteralPath ($base + '\\Run') -ErrorAction SilentlyContinue",
  "$aprovados = Get-Item -LiteralPath ($base + '\\Explorer\\StartupApproved\\Run') -ErrorAction SilentlyContinue",
  '$lista = @(foreach ($nome in @($run.Property)) {',
  "  if (-not $nome -or $nome -eq '(default)') { continue }",
  '  $bytes = if ($aprovados) { $aprovados.GetValue($nome) }',
  // Fora do `if`: o PowerShell 5.1 escreve `{}` no JSON para o resultado de um `if` que não rodou.
  '  $hex = $null',
  "  if ($bytes) { $hex = -join ($bytes | ForEach-Object { $_.ToString('x2') }) }",
  '  @{ nome = $nome; aprovado = $hex }',
  '})',
  'ConvertTo-Json -Compress -InputObject $lista',
].join('\n')

/** Sem este aviso, a barra de tarefas e parte dos programas só mudam ao reiniciar. */
const AVISAR_TEMA = [
  "Add-Type -Namespace FelixoTema -Name Aviso -MemberDefinition '[DllImport(\"user32.dll\", CharSet = CharSet.Unicode)] public static extern System.IntPtr SendMessageTimeout(System.IntPtr h, uint m, System.UIntPtr w, string l, uint f, uint t, out System.UIntPtr r);'",
  '$resposta = [System.UIntPtr]::Zero',
  "$null = [FelixoTema.Aviso]::SendMessageTimeout([System.IntPtr]0xffff, 0x1A, [System.UIntPtr]::Zero, 'ImmersiveColorSet', 2, 1000, [ref]$resposta)",
].join('\n')

function executarArquivo(arquivo, args) {
  return new Promise((resolve, reject) => {
    execFile(arquivo, args, { timeout: COMANDO_TIMEOUT_MS, windowsHide: true }, (error, stdout, stderr) => {
      if (error) reject(Object.assign(error, { stderr }))
      else resolve(stdout)
    })
  })
}

/** Falha do registro em disco editado à mão: nada é escrito a partir dele. */
function exigir(condicao) {
  if (!condicao) throw new Error(appText('O registro desta mudança está inválido. Nada foi alterado.', 'This change\'s record is invalid. Nothing was changed.'))
}

function criarTemaWindows({ run, reg, powershell }) {
  const VALORES = { aplicativos: 'AppsUseLightTheme', barra: 'SystemUsesLightTheme' }

  async function lerValor(nome) {
    try {
      const achado = (await run(reg, ['query', CHAVE_TEMA, '/v', nome])).match(/REG_DWORD\s+0x([0-9a-f]+)/i)
      return achado ? Number.parseInt(achado[1], 16) : null
    } catch (error) {
      // Código 1: o valor não existe (o Windows trata como claro).
      if (error.code === 1) return null
      throw error
    }
  }

  const nomeDoModo = (valor) => (valor === 0 ? 'escuro' : 'claro')

  return {
    ler: async () => ({ aplicativos: await lerValor(VALORES.aplicativos), barra: await lerValor(VALORES.barra) }),
    destino: ({ modo }) => {
      const valor = modo === 'claro' ? 1 : 0
      return { aplicativos: valor, barra: valor }
    },
    texto: ({ aplicativos, barra }) =>
      nomeDoModo(aplicativos) === nomeDoModo(barra)
        ? nomeDoModo(aplicativos)
        : `aplicativos no ${nomeDoModo(aplicativos)} e barra de tarefas no ${nomeDoModo(barra)}`,
    escrever: async (estado) => {
      // Os dois conferidos antes de escrever o primeiro.
      exigir(Object.keys(VALORES).every((campo) => [null, 0, 1].includes(estado?.[campo])))
      for (const [campo, nome] of Object.entries(VALORES)) {
        const valor = estado[campo]
        if (valor !== null) await run(reg, ['add', CHAVE_TEMA, '/v', nome, '/t', 'REG_DWORD', '/d', String(valor), '/f'])
        else if ((await lerValor(nome)) !== null) await run(reg, ['delete', CHAVE_TEMA, '/v', nome, '/f'])
      }
      // O valor já está gravado: sem o aviso, a mudança só demora a aparecer.
      await run(powershell, ['-NoProfile', '-NonInteractive', '-Command', AVISAR_TEMA]).catch(() => {})
    },
  }
}

function criarTemaGnome({ run, env }) {
  const ESQUEMA = ['org.gnome.desktop.interface', 'color-scheme']
  const VALORES = ['default', 'prefer-dark', 'prefer-light']

  return {
    ler: async () => {
      if (!/gnome/i.test(env.XDG_CURRENT_DESKTOP ?? '')) throw new Error(appText('No Linux, o tema por enquanto só muda no GNOME.', 'On Linux, the theme only changes on GNOME for now.'))
      return { esquema: (await run('gsettings', ['get', ...ESQUEMA])).trim().replace(/^'|'$/g, '') }
    },
    destino: ({ modo }) => ({ esquema: modo === 'escuro' ? 'prefer-dark' : 'default' }),
    texto: ({ esquema }) => (esquema === 'prefer-dark' ? 'escuro' : 'claro'),
    escrever: async (estado) => {
      exigir(VALORES.includes(estado?.esquema))
      await run('gsettings', ['set', ...ESQUEMA, estado.esquema])
    },
  }
}

const APARENCIA_MAC = 'tell application "System Events" to tell appearance preferences to'
const AUTOMATICO_MAC = 'AppleInterfaceStyleSwitchesAutomatically'
const LISTAR_ITENS_MAC =
  "JSON.stringify(Application('System Events').loginItems().map((item) => ({ nome: item.name(), caminho: item.path(), oculto: item.hidden() })))"
// Nome e caminho entram como argumentos do script, nunca dentro do texto dele.
const TIRAR_ITEM_MAC = 'on run argv\ntell application "System Events" to delete login item (item 1 of argv)\nend run'
const POR_ITEM_MAC =
  'on run argv\ntell application "System Events" to make login item at end with properties {path:(item 1 of argv), hidden:((item 2 of argv) is "true")}\nend run'

function criarOsascript(run) {
  return async (args) => {
    try {
      return await run('/usr/bin/osascript', args)
    } catch (error) {
      if (!/-1743|not authori[sz]ed/i.test(error.stderr || error.message)) throw error
      throw new Error(
        appText(
          'O macOS não deixou o app mexer nisso. Libere em Ajustes do Sistema > Privacidade e Segurança > Automação (marque "System Events" para o Felixo AI Core).',
          "macOS didn't let the app change this. Allow it in System Settings > Privacy & Security > Automation (check \"System Events\" for Felixo AI Core).",
        ),
        { cause: error },
      )
    }
  }
}

function criarTemaMac({ run }) {
  const osascript = criarOsascript(run)
  const automatico = () =>
    run('/usr/bin/defaults', ['read', '-g', AUTOMATICO_MAC]).then(
      (saida) => saida.trim() === '1',
      // A chave só existe quando a aparência automática já foi ligada.
      () => false,
    )

  return {
    ler: async () => ({
      escuro: (await osascript(['-e', `${APARENCIA_MAC} get dark mode`])).trim() === 'true',
      automatico: await automatico(),
    }),
    destino: ({ modo }) => ({ escuro: modo === 'escuro', automatico: false }),
    texto: (estado) => (estado.automatico ? 'automático' : estado.escuro ? 'escuro' : 'claro'),
    escrever: async (estado) => {
      exigir(typeof estado?.escuro === 'boolean' && typeof estado.automatico === 'boolean')
      await osascript(['-e', `${APARENCIA_MAC} set dark mode to ${estado.escuro}`])
      if (estado.automatico) await run('/usr/bin/defaults', ['write', '-g', AUTOMATICO_MAC, '-bool', 'true'])
      else if (await automatico()) await run('/usr/bin/defaults', ['delete', '-g', AUTOMATICO_MAC])
    },
  }
}

// Os "Itens de Início" que a pessoa vê nos Ajustes. Desligar tira o item da lista;
// o desfazer o põe de volta pelo caminho guardado no registro.
function criarInicializacaoMac({ run, existe }) {
  const osascript = criarOsascript(run)
  const listar = async () => JSON.parse(await osascript(['-l', 'JavaScript', '-e', LISTAR_ITENS_MAC]))
  const achar = async (programa) => (await listar()).find((item) => item.nome.toLowerCase() === programa.toLowerCase())
  const semItem = (programa) => `Não há "${programa}" no que abre ao entrar na conta (veja "felixo sistema ler inicializacao").`

  return {
    mostrar: async () => {
      const lista = await listar()
      if (lista.length === 0) return 'Nenhum programa abre sozinho ao entrar na sua conta.'
      return lista.map((item) => `${item.nome}: ligado`).join('\n')
    },
    ler: async ({ programa }) => {
      const achado = await achar(programa)
      if (!achado) return { programa, ligado: false }
      return { programa: achado.nome, caminho: achado.caminho, oculto: achado.oculto, ligado: true }
    },
    destino: ({ estado }, antes) => {
      if (estado === 'ligado') {
        if (antes.ligado) return antes
        throw new Error(`${semItem(antes.programa)} Para pôr de volta o que foi tirado por aqui, use "felixo sistema desfazer".`)
      }
      if (!antes.ligado) throw new Error(semItem(antes.programa))
      return { ...antes, ligado: false }
    },
    texto: ({ ligado }) => (ligado ? 'ligado' : 'desligado'),
    titulo: ({ programa }) => `Abrir ao entrar na conta, ${programa}`,
    escrever: async ({ programa, caminho, oculto, ligado }) => {
      exigir(typeof programa === 'string' && programa && typeof ligado === 'boolean')
      if (!ligado) return void (await osascript(['-e', TIRAR_ITEM_MAC, programa]))
      // Item que já voltou pela mão da pessoa não é criado em dobro.
      if (await achar(programa)) return
      exigir(typeof caminho === 'string' && path.posix.isAbsolute(caminho) && existe(caminho) && typeof oculto === 'boolean')
      await osascript(['-e', POR_ITEM_MAC, caminho, String(oculto)])
    },
  }
}

/** O grupo principal de um `.desktop`: índices da primeira e da depois-da-última linha. */
function grupoDoAtalho(linhas) {
  const inicio = linhas.findIndex((linha) => linha.trim() === '[Desktop Entry]')
  const proximo = linhas.findIndex((linha, i) => i > inicio && linha.startsWith('['))
  return { inicio, fim: proximo < 0 ? linhas.length : proximo }
}

function acharChave(linhas, chave) {
  const { inicio, fim } = grupoDoAtalho(linhas)
  return inicio < 0 ? -1 : linhas.findIndex((linha, i) => i > inicio && i < fim && linha.split('=')[0].trim() === chave)
}

function lerChave(linhas, chave) {
  const i = acharChave(linhas, chave)
  return i < 0 ? null : linhas[i].slice(linhas[i].indexOf('=') + 1).trim()
}

/** Grava ou tira (`null`) uma chave sem mexer no resto do arquivo. */
function gravarChave(linhas, chave, valor) {
  const i = acharChave(linhas, chave)
  if (i >= 0) linhas.splice(i, 1, ...(valor === null ? [] : [`${chave}=${valor}`]))
  else if (valor !== null) linhas.splice(grupoDoAtalho(linhas).inicio + 1, 0, `${chave}=${valor}`)
}

// shortcut: só a pasta do usuário (`~/.config/autostart`); o que vem de `/etc/xdg/autostart`
// é quase todo serviço do ambiente gráfico (chaveiro, acessibilidade) e fica de fora.
function criarInicializacaoLinux({ env }) {
  const pasta = () => path.join(env.XDG_CONFIG_HOME || path.join(env.HOME || os.homedir(), '.config'), 'autostart')
  const linhasDe = (arquivo) => fs.readFileSync(path.join(pasta(), arquivo), 'utf8').split('\n')

  function listar() {
    let arquivos
    try {
      arquivos = fs.readdirSync(pasta()).filter((nome) => nome.endsWith('.desktop'))
    } catch (error) {
      if (error.code === 'ENOENT') return []
      throw error
    }
    return arquivos.sort().flatMap((arquivo) => {
      let linhas
      try {
        linhas = linhasDe(arquivo)
      } catch {
        // Atalho quebrado ou sem leitura não abre com o computador.
        return []
      }
      if (grupoDoAtalho(linhas).inicio < 0) return []
      return {
        nome: lerChave(linhas, 'Name') || arquivo.replace(/\.desktop$/, ''),
        arquivo,
        hidden: lerChave(linhas, 'Hidden'),
        gnome: lerChave(linhas, 'X-GNOME-Autostart-enabled'),
      }
    })
  }

  const texto = ({ hidden, gnome }) => (hidden === 'true' || gnome === 'false' ? 'desligado' : 'ligado')

  return {
    mostrar: async () => {
      const lista = listar()
      if (lista.length === 0) return 'Nenhum programa do seu usuário abre sozinho ao entrar na conta.'
      return lista.map((item) => `${item.nome}: ${texto(item)}`).join('\n')
    },
    ler: async ({ programa }) => {
      const nome = programa.toLowerCase()
      const achado = listar().find((item) => [item.nome, item.arquivo].some((valor) => valor.toLowerCase() === nome))
      if (!achado) throw new Error(`Não há "${programa}" no que abre ao entrar na conta (veja "felixo sistema ler inicializacao").`)
      return { programa: achado.nome, arquivo: achado.arquivo, hidden: achado.hidden, gnome: achado.gnome }
    },
    destino: ({ estado }, antes) => {
      if (estado === 'desligado') return { ...antes, hidden: 'true' }
      return { ...antes, hidden: null, gnome: antes.gnome === 'false' ? 'true' : antes.gnome }
    },
    texto,
    titulo: ({ programa }) => `Abrir ao entrar na conta, ${programa}`,
    escrever: async ({ arquivo, hidden, gnome }) => {
      const valores = [null, 'true', 'false']
      exigir(typeof arquivo === 'string' && arquivo.endsWith('.desktop') && path.basename(arquivo) === arquivo)
      exigir(valores.includes(hidden) && valores.includes(gnome))
      const linhas = linhasDe(arquivo)
      exigir(grupoDoAtalho(linhas).inicio >= 0)
      gravarChave(linhas, 'Hidden', hidden)
      gravarChave(linhas, 'X-GNOME-Autostart-enabled', gnome)
      fs.writeFileSync(path.join(pasta(), arquivo), linhas.join('\n'))
    },
  }
}

// shortcut: só a chave Run do usuário; a pasta Inicializar e o que vale para todos
// os usuários (pede administrador) ficam de fora até alguém pedir.
function criarInicializacaoWindows({ run, reg, powershell }) {
  const listar = async () => JSON.parse(await run(powershell, ['-NoProfile', '-NonInteractive', '-Command', LISTAR_INICIALIZACAO]))
  const ligado = (aprovado) => !aprovado || Number.parseInt(aprovado.slice(0, 2), 16) % 2 === 0
  const texto = ({ aprovado }) => (ligado(aprovado) ? 'ligado' : 'desligado')

  return {
    mostrar: async () => {
      const lista = await listar()
      if (lista.length === 0) return 'Nenhum programa do seu usuário abre com o Windows.'
      return lista.map((item) => `${item.nome}: ${texto(item)}`).join('\n')
    },
    ler: async ({ programa }) => {
      const achado = (await listar()).find((item) => item.nome.toLowerCase() === programa.toLowerCase())
      if (!achado) throw new Error(`Não há "${programa}" no que abre com o Windows (veja "felixo sistema ler inicializacao").`)
      return { programa: achado.nome, aprovado: achado.aprovado ?? null }
    },
    destino: ({ estado }, antes) => ({ programa: antes.programa, aprovado: estado === 'ligado' ? INICIO_LIGADO : INICIO_DESLIGADO }),
    texto,
    titulo: ({ programa }) => `Abrir com o Windows, ${programa}`,
    escrever: async ({ programa, aprovado }) => {
      exigir(typeof programa === 'string' && programa && (aprovado === null || /^[0-9a-f]{2,64}$/i.test(aprovado)))
      if (aprovado !== null) {
        await run(reg, ['add', CHAVE_APROVADOS, '/v', programa, '/t', 'REG_BINARY', '/d', aprovado, '/f'])
        return
      }
      // Código 1: já não havia valor.
      await run(reg, ['delete', CHAVE_APROVADOS, '/v', programa, '/f']).catch((error) => {
        if (error.code !== 1) throw error
      })
    },
  }
}

function conectar(host, porta) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port: porta, timeout: REDE_TIMEOUT_MS })
    const falhar = (error) => {
      socket.destroy()
      reject(error)
    }
    socket.once('connect', () => {
      socket.destroy()
      resolve()
    })
    socket.once('timeout', () => falhar(new Error('sem resposta')))
    socket.once('error', falhar)
  })
}

const REDE_PADRAO = {
  interfaces: () => os.networkInterfaces(),
  resolver: (nome) => dns.promises.lookup(nome),
  conectar,
}

async function medir(tarefa) {
  const inicio = Date.now()
  let relogio
  try {
    await Promise.race([
      tarefa(),
      new Promise((_, reject) => (relogio = setTimeout(() => reject(new Error('sem resposta')), REDE_TIMEOUT_MS))),
    ])
    return `${Date.now() - inicio} ms`
  } catch {
    return 'falhou'
  } finally {
    clearTimeout(relogio)
  }
}

function criarRede(rede) {
  return {
    mostrar: async () => {
      const enderecos = Object.entries(rede.interfaces()).flatMap(([nome, lista]) =>
        (lista ?? []).filter((item) => !item.internal && item.family === 'IPv4').map((item) => `${nome} (${item.address})`),
      )
      const nomes = await medir(() => rede.resolver('www.google.com'))
      const internet = await medir(() => rede.conectar('1.1.1.1', 443))
      return [
        `Conexões ativas: ${enderecos.join(', ') || 'nenhuma'}.`,
        `Achar um site pelo nome (DNS): ${nomes}.`,
        `Chegar à internet (1.1.1.1): ${internet}.`,
      ].join('\n')
    },
  }
}

/** As receitas que existem neste sistema. */
function createRecipes({
  platform = process.platform,
  env = process.env,
  run = executarArquivo,
  rede = REDE_PADRAO,
  existe = fs.existsSync,
} = {}) {
  const system32 = path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32')
  // Caminho completo: um reg.exe plantado numa pasta não é chamado no lugar do do Windows.
  const windows = {
    run,
    reg: path.win32.join(system32, 'reg.exe'),
    powershell: path.win32.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  }
  const porSistema = {
    win32: { tema: () => criarTemaWindows(windows), inicializacao: () => criarInicializacaoWindows(windows) },
    darwin: { tema: () => criarTemaMac({ run }), inicializacao: () => criarInicializacaoMac({ run, existe }) },
    linux: { tema: () => criarTemaGnome({ run, env }), inicializacao: () => criarInicializacaoLinux({ env }) },
  }
  const doSistema = porSistema[platform] ?? {}
  const todas = [
    {
      id: 'tema',
      rotulo: 'Tema claro ou escuro',
      nivel: 'ajuste',
      sistemas: ['win32', 'darwin', 'linux'],
      parametros: { modo: ['claro', 'escuro'] },
      titulo: () => 'Tema',
      ...doSistema.tema?.(),
    },
    {
      id: 'inicializacao',
      rotulo: platform === 'win32' ? 'Programas que abrem com o Windows' : 'Programas que abrem ao entrar na conta',
      nivel: 'ajuste',
      sistemas: ['win32', 'darwin', 'linux'],
      parametros: { programa: 'texto', estado: ['ligado', 'desligado'] },
      ...doSistema.inicializacao?.(),
    },
    { id: 'rede', rotulo: 'Rede e internet (só consulta)', nivel: 'leitura', sistemas: ['win32', 'darwin', 'linux'], parametros: {}, ...criarRede(rede) },
  ]
  return todas
    .filter((receita) => receita.sistemas.includes(platform))
    .map((receita) => ({
      mostrar: async () => `${receita.rotulo}: ${receita.texto(await receita.ler({}))}`,
      ...receita,
    }))
}

/** Só os parâmetros da receita, com valores aceitos. Qualquer outra coisa é recusada. */
function validarParametros(receita, params = {}) {
  const sobra = Object.keys(params ?? {}).find((nome) => !Object.hasOwn(receita.parametros, nome))
  if (sobra) throw new Error(`A receita "${receita.id}" não tem o parâmetro "${sobra}".`)

  return Object.fromEntries(
    Object.entries(receita.parametros).map(([nome, aceitos]) => {
      const valor = typeof params?.[nome] === 'string' ? params[nome] : ''
      const lista = Array.isArray(aceitos)
      if (lista ? !aceitos.includes(valor) : !valor || valor.length > 200) {
        throw new Error(lista ? `Use --${nome}=${aceitos.join(' ou --' + nome + '=')}.` : `Informe --${nome}="...".`)
      }
      return [nome, valor]
    }),
  )
}

module.exports = { createRecipes, validarParametros }

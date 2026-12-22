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
function createRecipes({ platform = process.platform, env = process.env, run = executarArquivo, rede = REDE_PADRAO } = {}) {
  const system32 = path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32')
  // Caminho completo: um reg.exe plantado numa pasta não é chamado no lugar do do Windows.
  const windows = {
    run,
    reg: path.win32.join(system32, 'reg.exe'),
    powershell: path.win32.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  }
  const todas = [
    {
      id: 'tema',
      rotulo: 'Tema claro ou escuro',
      nivel: 'ajuste',
      sistemas: ['win32', 'linux'],
      parametros: { modo: ['claro', 'escuro'] },
      titulo: () => 'Tema',
      ...(platform === 'win32' ? criarTemaWindows(windows) : criarTemaGnome({ run, env })),
    },
    {
      id: 'inicializacao',
      rotulo: 'Programas que abrem com o Windows',
      nivel: 'ajuste',
      sistemas: ['win32'],
      parametros: { programa: 'texto', estado: ['ligado', 'desligado'] },
      ...criarInicializacaoWindows(windows),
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

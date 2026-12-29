const OFFICIAL_AI_CLIS = Object.freeze([
  {
    id: 'codex',
    name: 'Codex CLI',
    provider: 'OpenAI',
    command: 'codex',
    windowsAliases: ['codex.exe', 'codex.cmd'],
    versionFlag: '--version',
    category: 'ai-provider',
    installUrl: 'https://developers.openai.com/codex/cli',
    authUrl: 'https://developers.openai.com/codex/auth',
    install: {
      label: 'npm i -g @openai/codex',
      npmPackage: '@openai/codex',
      command: 'npm',
      windowsCommand: 'npm.cmd',
      args: ['i', '-g', '@openai/codex'],
    },
    update: {
      label: 'npm i -g @openai/codex@latest',
      command: 'npm',
      windowsCommand: 'npm.cmd',
      args: ['i', '-g', '@openai/codex@latest'],
    },
    login: {
      label: 'codex login',
      command: 'codex',
      windowsCommand: 'codex.cmd',
      args: ['login'],
    },
    accountSwitch: {
      status: {
        label: 'codex login status',
        command: 'codex',
        windowsCommand: 'codex.cmd',
        args: ['login', 'status'],
      },
      logout: {
        label: 'codex logout',
        command: 'codex',
        windowsCommand: 'codex.cmd',
        args: ['logout'],
      },
    },
    models: [
      {
        id: 'codex-cli',
        name: 'Codex CLI',
        command: 'codex',
        source: 'CLI oficial instalada no sistema',
        cliType: 'codex',
        reasoningEffort: 'medium',
      },
      {
        id: 'codex-app-server-cli',
        name: 'Codex App Server',
        command: 'codex app-server',
        source: 'CLI oficial instalada no sistema',
        cliType: 'codex-app-server',
        reasoningEffort: 'medium',
      },
    ],
  },
  {
    id: 'claude',
    name: 'Claude Code CLI',
    provider: 'Anthropic',
    command: 'claude',
    windowsAliases: ['claude.exe', 'claude.cmd'],
    versionFlag: '--version',
    category: 'ai-provider',
    installUrl: 'https://code.claude.com/docs/en/setup',
    authUrl: 'https://code.claude.com/docs/en/setup',
    install: {
      label: 'npm install -g @anthropic-ai/claude-code',
      npmPackage: '@anthropic-ai/claude-code',
      command: 'npm',
      windowsCommand: 'npm.cmd',
      args: ['install', '-g', '@anthropic-ai/claude-code'],
    },
    update: {
      label: 'claude update',
      command: 'claude',
      windowsCommand: 'claude.cmd',
      args: ['update'],
    },
    login: {
      label: 'claude',
      command: 'claude',
      windowsCommand: 'claude.cmd',
      args: [],
    },
    models: [
      {
        id: 'claude-code-cli',
        name: 'Claude Code CLI',
        command: 'claude',
        source: 'CLI oficial instalada no sistema',
        cliType: 'claude',
      },
    ],
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    provider: 'Google',
    command: 'gemini',
    windowsAliases: ['gemini.exe', 'gemini.cmd'],
    versionFlag: '--version',
    category: 'ai-provider',
    installUrl: 'https://geminicli.com/docs/get-started/installation/',
    authUrl: 'https://geminicli.com/docs/get-started/authentication/',
    install: {
      label: 'npm install -g @google/gemini-cli',
      npmPackage: '@google/gemini-cli',
      command: 'npm',
      windowsCommand: 'npm.cmd',
      args: ['install', '-g', '@google/gemini-cli'],
    },
    update: {
      label: 'npm install -g @google/gemini-cli@latest',
      command: 'npm',
      windowsCommand: 'npm.cmd',
      args: ['install', '-g', '@google/gemini-cli@latest'],
    },
    login: {
      label: 'gemini',
      command: 'gemini',
      windowsCommand: 'gemini.cmd',
      args: [],
    },
    models: [
      {
        id: 'gemini-cli',
        name: 'Gemini CLI',
        command: 'gemini',
        source: 'CLI oficial instalada no sistema',
        cliType: 'gemini',
      },
      {
        id: 'gemini-acp-cli',
        name: 'Gemini ACP',
        command: 'gemini --experimental-acp',
        source: 'CLI oficial instalada no sistema',
        cliType: 'gemini-acp',
      },
    ],
  },
  {
    // Substituta da Gemini CLI para contas individuais do Google desde
    // 18/06/2026. Medido com a 1.5.8 no Windows (13/11/2026): não é pacote npm,
    // se atualiza sozinha e guarda o login no cofre do sistema (no Windows, a
    // entrada `gemini:antigravity` do Gerenciador de Credenciais), não na HOME.
    // Por isso não tem conta com pasta de login própria nem entra na cadeia.
    id: 'antigravity',
    name: 'Antigravity CLI',
    provider: 'Google',
    command: 'agy',
    windowsAliases: ['agy.exe'],
    versionFlag: '--version',
    category: 'ai-provider',
    // O instalador oficial é um script remoto: fica fora da instalação
    // automática e só roda pelo botão, com confirmação explícita.
    autoInstall: false,
    installUrl: 'https://antigravity.google',
    authUrl: 'https://antigravity.google',
    install: {
      label: 'instalador oficial da Antigravity (antigravity.google/cli)',
      // Rota "script": o mesmo `runBufferedCommand` da linha "script" de
      // `install-routes-process-tree.test.cjs` (prazo e cancelamento matam a
      // árvore inteira). O próprio instalador confere o SHA-512 do binário.
      scriptInstaller: true,
      command: 'bash',
      args: ['-c', 'curl -fsSL https://antigravity.google/cli/install.sh | bash'],
      windowsCommand: 'powershell.exe',
      windowsArgs: [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        'irm https://antigravity.google/cli/install.ps1 | iex',
      ],
      requiresConfirmation: true,
    },
    update: {
      label: 'agy update',
      command: 'agy',
      windowsCommand: 'agy.exe',
      args: ['update'],
    },
    login: {
      label: 'agy',
      command: 'agy',
      windowsCommand: 'agy.exe',
      args: [],
    },
    models: [],
  },
  {
    id: 'openia',
    name: 'Openia (launcher OpenRouter)',
    provider: 'OpenRouter',
    command: 'openia',
    windowsAliases: ['openia.exe', 'openia.cmd', 'openia.ps1'],
    versionFlag: '--version',
    // Versão mínima que o pino abaixo entrega, para o aviso "atualizar": a 0.4.0
    // guarda as chaves na pasta do usuário, para não se perderem ao trocar de Python.
    // Se o pino subir para uma versão com correção que importa, suba esta junto.
    minimumVersion: '0.4.0',
    category: 'ai-provider',
    kind: 'launcher',
    isLauncher: true,
    autoInstall: false,
    sourceOfTruth: 'openia',
    modelSelection: 'felixo-spawn-interface',
    installUrl: 'https://github.com/Felipe-Alcantara/Openia',
    authUrl: 'https://openrouter.ai/keys',
    // Pino num commit do Openia. O `--upgrade` do pip só reinstala quando a
    // versão do pacote sobe: com a mesma versão ele mantém o código antigo sem
    // avisar (medido em 08/10/2026, 0.1.0 → 0.1.0). Trocar o pino exige um
    // commit do Openia com versão nova — o cd6c790 é a 0.4.0: a 0.2.0 trouxe o
    // `openia image` e o teste da chave antes do `run` (código 3 quando o
    // OpenRouter a recusa); a 0.2.1 separa o saldo abaixo do mínimo para imagem
    // (`minimum_balance`) do "sem saldo"; a 0.3.0, o limite de gasto da chave
    // (`key_limit`) da chave recusada, e traz as datas no `models --json`; a 0.4.0
    // leva o `keys.json` para a pasta do usuário (o antigo é movido sozinho).
    //
    // `runtime`: o instalador procura um Python que sirva ANTES de rodar o pip
    // (ver `core/python-runtime`), e o `command`/`windowsCommand` abaixo viram só
    // o palpite inicial. `minVersion` é o `requires-python` do pyproject do
    // Openia no commit pinado (>=3.10, lido em 29/12/2026); trocar o pino exige
    // reler esse campo.
    install: {
      label: 'python3 -m pip install --user --upgrade Openia (GitHub)',
      runtime: { kind: 'python', minVersion: '3.10' },
      command: 'python3',
      windowsCommand: 'py',
      args: [
        '-m',
        'pip',
        'install',
        '--user',
        '--upgrade',
        'https://github.com/Felipe-Alcantara/Openia/archive/cd6c790.zip',
      ],
      requiresConfirmation: true,
    },
    update: {
      label: 'python3 -m pip install --user --upgrade Openia (GitHub)',
      command: 'python3',
      windowsCommand: 'py',
      args: [
        '-m',
        'pip',
        'install',
        '--user',
        '--upgrade',
        'https://github.com/Felipe-Alcantara/Openia/archive/cd6c790.zip',
      ],
    },
    login: {
      label: 'openia (menu manual)',
      command: 'openia',
      windowsCommand: 'openia.exe',
      args: [],
    },
    models: [],
  },
])

function listOfficialAiClis() {
  return OFFICIAL_AI_CLIS.map(cloneOfficialCli)
}

function getOfficialAiCli(id) {
  const cli = OFFICIAL_AI_CLIS.find((candidate) => candidate.id === id)
  return cli ? cloneOfficialCli(cli) : null
}

function getOfficialAiCliForCommand(command) {
  const cli = OFFICIAL_AI_CLIS.find((candidate) => candidate.command === command)
  return cli ? cloneOfficialCli(cli) : null
}

function listOfficialAiCliModels(id) {
  const cli = getOfficialAiCli(id)
  return cli ? cli.models.map((model) => ({ ...model })) : []
}

function cloneOfficialCli(cli) {
  return {
    ...cli,
    windowsAliases: [...(cli.windowsAliases ?? [])],
    install: {
      ...cli.install,
      args: [...cli.install.args],
      ...(cli.install.windowsArgs ? { windowsArgs: [...cli.install.windowsArgs] } : {}),
      ...(cli.install.runtime ? { runtime: { ...cli.install.runtime } } : {}),
    },
    update: { ...cli.update, args: [...cli.update.args] },
    login: { ...cli.login, args: [...cli.login.args] },
    accountSwitch: cli.accountSwitch
      ? {
          status: {
            ...cli.accountSwitch.status,
            args: [...cli.accountSwitch.status.args],
          },
          logout: {
            ...cli.accountSwitch.logout,
            args: [...cli.accountSwitch.logout.args],
          },
        }
      : undefined,
    models: cli.models.map((model) => ({ ...model })),
  }
}

module.exports = {
  OFFICIAL_AI_CLIS,
  getOfficialAiCli,
  getOfficialAiCliForCommand,
  listOfficialAiCliModels,
  listOfficialAiClis,
}

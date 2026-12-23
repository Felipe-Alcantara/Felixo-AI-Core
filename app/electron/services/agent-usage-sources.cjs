'use strict'

/**
 * Fontes oficiais que podem alimentar o painel de uso.
 *
 * A lista é deliberadamente declarativa: adicionar uma fonte nova não deve
 * espalhar comandos e rótulos pelo serviço, pelo IPC e pela interface. Os
 * comandos de autenticação são consultas somente leitura; nenhuma fonte aceita
 * chave, token ou cookie como entrada.
 */
const AGENT_USAGE_SOURCES = Object.freeze([
  {
    id: 'codex',
    name: 'Codex CLI',
    provider: 'OpenAI',
    command: 'codex',
    // A CLI informa a conta (e-mail): dois logins com ela são a mesma conta. O
    // Openia informa só o nome da chave, que se repete entre contas.
    accountIdentity: true,
    auth: {
      kind: 'cli-command',
      label: 'codex login status',
      command: 'codex',
      args: ['login', 'status'],
    },
    // `codex login status` só confirma a sessão. A fonte primária de quota é
    // o app-server autenticado (`account/rateLimits/read`); o rollout local
    // continua como fallback de identidade/último valor conhecido.
    localProbe: 'codex-rollout',
    // O scheduler e a rodada de todas as contas consultam só o app-server; a tela
    // do /status fica para o "Atualizar" de uma conta, porque custa ~11 s.
    scheduledRefresh: 'app-server',
    // Resets bancados ("banked resets"): crédito único que zera a janela
    // antes do tempo, concedido pela OpenAI. Não existe em nenhum arquivo
    // local — só o app-server da própria CLI, já autenticado, sabe. Ver
    // codex-account-rate-limits.cjs para o porquê. A leitura é somente
    // leitura; o consumo é um fluxo separado e protegido por confirmação.
    liveQuery: 'codex-rate-limits',
    resetCreditsQuery: 'codex-app-server',
    usage: {
      kind: 'live-query',
      label: 'Codex app-server',
      docsUrl: 'https://developers.openai.com/codex/cli',
      limitation:
        'A quota vem do app-server autenticado do Codex. Se ele não responder, vale o último valor conhecido, com a idade dele.',
    },
  },
  {
    id: 'claude',
    name: 'Claude Code CLI',
    provider: 'Anthropic',
    command: 'claude',
    accountIdentity: true,
    auth: {
      kind: 'cli-command',
      label: 'claude auth status --json',
      command: 'claude',
      args: ['auth', 'status', '--json'],
    },
    // O serviço pergunta os limites à CLI (`get_usage`; na antiga, `claude -p /usage`) com o
    // ambiente de cada perfil; o probe continua como fallback para quem já optou pela status line.
    liveQuery: 'claude-status',
    // Antes de responder, o /usage resume o histórico local de conversas: medido de 14 a
    // 59 s numa conta logada com 3,8 GB de histórico (22/12/2026), e 1 s sem histórico.
    liveTimeoutMs: 75_000,
    localProbe: 'claude-statusline',
    // Terminal fechado não manda status line, então o Claude também entra na
    // rodada agendada. Cada consulta abre uma CLI e bate na API de uso: o
    // scheduler espera pelo menos 5 minutos entre duas da mesma conta.
    scheduledRefresh: 'slow-command',
    usage: {
      kind: 'live-query',
      label: 'Claude Code /usage (ao vivo)',
      docsUrl: 'https://code.claude.com/docs/en/costs',
      // O modal do chat mostra este texto sempre: ele não pode afirmar falha.
      limitation:
        'O limite vem do /usage de cada conta. Quando o Claude não informa uma janela, o painel não inventa o número.',
    },
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    provider: 'Google',
    command: 'gemini',
    auth: null,
    // Só a cadeia de contas usa. A Gemini CLI (0.69) não tem comando de login
    // não interativo: `gemini models` responde sem login e o `authenticate` do
    // ACP abre o fluxo OAuth. A prova é uma chamada mínima ao modelo, que gasta
    // cota; por isso fica fora do `auth`, que o painel roda a cada atualização.
    // `NO_BROWSER` faz a conta sem credencial sair com o código 41 em vez de
    // abrir o login no navegador. O prazo cobre os 40–65 s que a CLI levou só
    // para subir numa máquina de 2c/4t.
    chainLoginCheck: {
      kind: 'model-call',
      label: 'gemini -p (chamada mínima ao modelo)',
      command: 'gemini',
      args: ['-p', 'Responda só: ok', '-m', 'gemini-3.1-flash-lite', '-o', 'json', '--skip-trust'],
      env: { NO_BROWSER: 'true' },
      timeoutMs: 150_000,
    },
    usage: {
      kind: 'assisted-event',
      label: 'Gemini CLI /stats model',
      docsUrl: 'https://geminicli.com/docs/reference/commands',
      limitation:
        'A quota só sai do /stats model, dentro da sessão interativa (em modo -p a CLI não responde e nada é gravado em ~/.gemini). Desde 18/06/2026 a Gemini CLI não atende contas individuais: a Antigravity CLI a substituiu.',
    },
    scheduledRefresh: 'interactive',
  },
  {
    id: 'antigravity',
    name: 'Antigravity CLI',
    provider: 'Google',
    command: 'agy',
    // `agy models` exige login e não gasta cota: com sessão lista os modelos
    // e sai com 0 (3–16 s na 1.5.8); sem sessão sai com 1 e "Please sign in".
    // No app, junto com as outras CLIs da rodada, passou dos 30 s padrão: o
    // prazo próprio fica abaixo do teto de 90 s da rodada do painel.
    auth: {
      kind: 'cli-command',
      label: 'agy models',
      command: 'agy',
      args: ['models'],
      timeoutMs: 60_000,
    },
    liveQuery: 'usage-command',
    // Duas subidas do `agy` por consulta (login e quota): no máximo a cada 5 min.
    scheduledRefresh: 'slow-command',
    usage: {
      kind: 'live-query',
      label: 'agy usage --json',
      command: 'agy',
      args: ['usage', '--json'],
      // Numa CLI anterior, "usage" pode virar mensagem ao modelo e gastar cota.
      minVersion: '1.5.22',
      timeoutMs: 60_000,
      docsUrl: 'https://antigravity.google/docs/cli/commands/usage/',
      limitation:
        'A quota vem do `agy usage`, que pede a Antigravity CLI 1.5.22 ou mais nova (atualize com `agy update`) e não cobre chave de API. O login fica no cofre do sistema e vale para o usuário inteiro da máquina.',
    },
  },
  {
    id: 'openia',
    name: 'Openia (launcher OpenRouter)',
    provider: 'OpenRouter',
    command: 'openia',
    auth: {
      kind: 'cli-command',
      label: 'openia key status --json',
      command: 'openia',
      args: ['key', 'status', '--json'],
    },
    // `openia statusline` consulta /api/v1/credits com a chave que o próprio
    // launcher guarda. A chave nunca passa pelo app: só a linha de saída.
    liveQuery: 'usage-command',
    scheduledRefresh: 'command',
    usage: {
      kind: 'live-query',
      label: 'openia statusline (/api/v1/credits)',
      command: 'openia',
      args: ['statusline'],
      docsUrl: 'https://github.com/Felipe-Alcantara/Openia',
      limitation:
        'O saldo vem da conta do OpenRouter pela chave ativa do launcher. Sem chave cadastrada não há o que consultar.',
    },
  },
])

function listAgentUsageSources() {
  return AGENT_USAGE_SOURCES.map(cloneSource)
}

function getAgentUsageSource(providerId) {
  const source = AGENT_USAGE_SOURCES.find((candidate) => candidate.id === providerId)
  return source ? cloneSource(source) : null
}

/**
 * Fonte com o comando que a cadeia de contas usa para conferir o login: o
 * `auth` do painel ou, sem ele, o `chainLoginCheck`. `auth` nulo aqui quer dizer
 * que o provedor não tem checagem nenhuma e fica fora da cadeia.
 */
function getChainLoginSource(providerId) {
  const source = getAgentUsageSource(providerId)
  return source ? { ...source, auth: source.auth ?? source.chainLoginCheck ?? null } : null
}

function cloneSource(source) {
  return {
    ...source,
    localProbe: source.localProbe ?? null,
    auth: source.auth
      ? { ...source.auth, args: [...source.auth.args] }
      : null,
    chainLoginCheck: source.chainLoginCheck
      ? {
          ...source.chainLoginCheck,
          args: [...source.chainLoginCheck.args],
          env: { ...source.chainLoginCheck.env },
        }
      : null,
    usage: {
      ...source.usage,
      ...(source.usage.args ? { args: [...source.usage.args] } : {}),
    },
  }
}

module.exports = {
  AGENT_USAGE_SOURCES,
  getAgentUsageSource,
  getChainLoginSource,
  listAgentUsageSources,
}

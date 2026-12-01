# Sessões do GitHub por agente — plano de implementação

> **Para agentes executores:** cada tarefa é feita por um escritor (Sonnet, esforço médio); o
> coordenador (Login no AI Core) revisa, roda o gate e commita. **Escritores não commitam e não
> rodam o gate inteiro** — rodam só os testes dos arquivos que tocaram.

**Objetivo:** várias contas do GitHub logadas ao mesmo tempo no app, sessão global padrão, escolha
por agente, painel de Git/Fetch All na global e pedido aprovado de ação com outra conta.

**Arquitetura:** cada sessão é uma conta `providerId: 'github'` no `cli-account-store.cjs`, com
pasta própria (`GH_CONFIG_DIR`). Um montador de env injeta `GH_CONFIG_DIR`, autor do git e
`credential.helper` via `GIT_CONFIG_*` só no processo. Login por `gh auth login --web` em segundo
plano, com o código mostrado na interface.

**Stack:** Electron (main em CommonJS, testes `node --test`), React/TS (vitest), `gh` ≥ 2.88.

**Spec:** `docs/superpowers/specs/2026-12-01-sessoes-github-por-agente-design.md` (leia antes).

## Restrições globais

- Token nunca é lido pelo app; nunca vai a renderer, argv, log ou contexto.
- Nenhuma escrita em `~/.gitconfig` nem no keyring: login usa `--insecure-storage` e
  `GIT_CONFIG_GLOBAL=<pasta da sessão>/gitconfig-descartavel`.
- Nunca cair em outra conta em silêncio: escolha inválida/deslogada → erro com motivo.
- Português em código, comentários, mensagens e commits. Seguir o estilo do arquivo vizinho.
- Medido no `gh` 2.88 (01/12/2026): sem TTY ele imprime em stderr
  `! One-time code (XXXX-XXXX) copied to clipboard` e
  `Open this URL to continue in your web browser: https://github.com/login/device` e fica
  aguardando; não abre o navegador sozinho.

## Contratos compartilhados (fixos — todas as tarefas usam estes nomes)

**Escolha de sessão** (renderer e main): `githubSessionChoice?: string` —
`'default'` (segue a global; também o valor quando ausente), `'system'` (nada injetado) ou o `id`
da conta github.

**Main — `app/electron/services/github-session-env.cjs` (Tarefa 1):**
- `GITHUB_TOKEN_VARIABLES = ['GH_TOKEN','GITHUB_TOKEN','GH_ENTERPRISE_TOKEN','GITHUB_ENTERPRISE_TOKEN']`
- `buildGithubSessionEnv({ profileDir, ghPath, commitName, commitEmail, inheritedEnv }) → Record<string,string>`
  devolve `GH_CONFIG_DIR`, `GIT_AUTHOR_NAME/EMAIL`, `GIT_COMMITTER_NAME/EMAIL`, `GIT_CONFIG_COUNT`
  e os pares `GIT_CONFIG_KEY_n/VALUE_n` **a partir de** `Number(inheritedEnv.GIT_CONFIG_COUNT)||0`:
  `credential.https://github.com.helper` = `''`; o mesmo com `!"<ghPath com />" auth git-credential`;
  `url.https://github.com/.insteadOf` = `git@github.com:`; idem = `ssh://git@github.com/`.
- `applyGithubSessionEnv(env, patch, platform = process.platform) → env` — apaga as
  `GITHUB_TOKEN_VARIABLES` (sem diferenciar maiúsculas no win32) e aplica o `patch`.

**Main — `app/electron/services/github-sessions.cjs` (Tarefa 1):**
```
GITHUB_PROVIDER_ID = 'github'; GLOBAL_SESSION_SETTING_KEY = 'github.globalSessionId'
createGithubSessions({ cliAccounts, settings, resolveGhPath, userData, fileSystem = fs }) → {
  list(): GithubSession[]
  getGlobalSessionId(): string | null
  setGlobalSessionId(id: string | null): void          // id inexistente → lança
  resolveChoice(choice?): { ok: true, sessionId: string | null } | { ok: false, message }
  buildEnvForChoice(choice?, inheritedEnv): { ok: true, patch: Record<string,string> | null } | { ok: false, message }
  buildGlobalGitEnv(baseEnv = process.env): { ok: true, env } | { ok: false, message }  // env completo
}
GithubSession = { id, login: string|null, name: string|null, avatarUrl: string|null,
                  commitName: string|null, commitEmail: string|null, loggedIn: boolean, isGlobal: boolean }
```
`loggedIn` = tem `githubLogin` no registro **e** existe `<profileDir>/hosts.yml`
(`shortcut: não abre o arquivo para não ler o token; logout externo pela CLI só é visto no próximo login/status`).
`ghPath` ausente (gh não instalado) com escolha ≠ system → `{ ok:false, message:'GitHub CLI (gh) não está instalado…' }`.
Patch `null` = Login do sistema.

**Store (Tarefa 1):** `cliAccounts.update(accountId, patch)` — só para `providerId === 'github'`,
aceita só `label, githubLogin, githubId, githubName, avatarUrl, commitName, commitEmail`; grava
atômico como o resto do store; devolve a conta pública.

**IPC/preload (Tarefa 2) — `window.felixo.githubSessions`:**
```
list(): Promise<{ ok: true, sessions: GithubSession[], globalSessionId: string|null, gh: { installed: boolean } }>
login(): Promise<{ ok: true, session: GithubSession } | { ok: false, message: string, cancelled?: boolean }>
onLoginCode(cb: (p: { code: string, url: string }) => void): () => void
cancelLogin(): Promise<{ ok: true }>
setGlobal(id: string | null): Promise<{ ok: boolean, message?: string }>
updateCommitIdentity(id, { commitName, commitEmail }): Promise<{ ok: boolean, session?: GithubSession, message?: string }>
logout(id, { confirmed?: boolean, acknowledgedSessionIds?: string[] }): Promise<{ ok: boolean, requiresConfirmation?: boolean, sessions?: {sessionId:string,cwd:string|null}[], message?: string }>
installGh(): Promise<{ ok: boolean, message: string }>
```
Tipo renderer: `app/src/features/shared/types/github-sessions.ts` exporta `GithubSession` (Tarefa 2).

---

### Tarefa 1 — Núcleo no main: env, sessões, store, injeção no PTY

**Arquivos:** criar `app/electron/services/github-session-env.cjs` (+ `.test.cjs`),
`app/electron/services/github-sessions.cjs` (+ `.test.cjs`); modificar `cli-account-profiles.cjs`
(`ISOLATION.github = { kind:'env-dir', variable:'GH_CONFIG_DIR' }` — **não** pôr tokens em
`CREDENCIAIS_HERDADAS`), `cli-account-store.cjs` (`update`), `pty-process-manager.cjs`
(nova dep `buildGithubEnv = null`; `injectGithubEnv(options, env)` logo depois de
`injectNotionToken` em `spawn`; resultado `ok:false` recusa o spawn com a mensagem, do mesmo jeito
que conta inválida é recusada hoje), `main.cjs` (instanciar `githubSessions` com
`settingsRepository`, `resolveGhPath = () => detectCli(AGENT_TOOLS.gh, createCliEnv())`-path
(cachear e invalidar após `installGh`), passar `buildGithubEnv: (choice, env) => githubSessions.buildEnvForChoice(choice, env)`;
filtrar `providerId === 'github'` em `listProfiles` do painel de uso (`main.cjs:~733`) e no
`listAccounts` da cadeia).

**Testes (escrever antes):**
- env: Login do sistema → `null`; sessão → chaves exatas acima; `GIT_CONFIG_COUNT: '2'` herdado →
  novas entradas começam em `_2` e `COUNT` vira `'6'`; `ghPath` com espaço sai entre aspas e com `/`;
  `applyGithubSessionEnv` remove `gh_token` minúsculo no win32.
- sessões: `'default'` com global definida → id da global; global `null` → patch `null`;
  `'system'` → `null`; id removido → `ok:false` com mensagem citando a escolha; sessão sem
  `hosts.yml` → `ok:false` ("saiu"); `setGlobalSessionId('inexistente')` lança.
- store: `update` recusa provider ≠ github e campo fora da lista.
- pty: spawn com `githubSessionChoice` injeta `GH_CONFIG_DIR` e nunca coloca nada nos args; `ok:false` → spawn recusado.
- Rodar: `cd app && node --test electron/services/github-session-env.test.cjs electron/services/github-sessions.test.cjs electron/services/cli-account-store.test.cjs electron/services/pty-process-manager.test.cjs`.

### Tarefa 2 — Login em segundo plano, IPC e preload

**Arquivos:** criar `app/electron/services/github-login.cjs` (+ teste) e
`app/electron/services/github-sessions-ipc-handlers.cjs`; modificar `main.cjs` (registrar),
`preload.cjs`, `src/vite-env.d.ts`; criar `src/features/shared/types/github-sessions.ts`.

- `createGithubLogin({ cliAccounts, githubSessions, resolveGhPath, openExternalUrl, runCommand = runBufferedCommand, spawn })`
  → `{ entrar({ onCode }), cancelar(), sair(id, opts), instalarGh() }`. Modelo: `mcp/mcp-codex-login.cjs`
  (stdin aberto em pipe, `AbortController`, prazo 5 min).
- `entrar`: `cliAccounts.create({ providerId:'github', label:'GitHub (entrando…)' })`; roda
  `gh auth login --hostname github.com --git-protocol https --web --clipboard --insecure-storage --scopes workflow`
  com `GH_CONFIG_DIR=<pasta>`, `GIT_CONFIG_GLOBAL=<pasta>/gitconfig-descartavel`, `GH_PROMPT_DISABLED=1`,
  tokens do ambiente removidos; regex do código `/One-time code \(([A-Z0-9]{4}-[A-Z0-9]{4})\)/`;
  no primeiro código: `onCode({code,url})` + `openExternalUrl(url)`. Saída 0 → `gh api user`
  (mesmo env) → `update(label=login, githubLogin, githubId, githubName, avatarUrl, commitName=name||login, commitEmail=`${id}+${login}@users.noreply.github.com`)`.
  `githubId` já existente em outra sessão → remove a nova e falha com "Esta conta já está conectada".
  Falha/cancelamento → remove a conta criada (confirmed). Primeira sessão logada vira global se não houver global.
- `sair`: usa a confirmação de `cliAccounts.remove`; ao confirmar roda `gh auth logout --hostname github.com --user <login>`
  na pasta (falha do logout não impede apagar) e limpa a global se era ela.
- `instalarGh`: `winget install --id GitHub.cli -e --silent --accept-source-agreements --accept-package-agreements`
  só no win32 (outros: `{ok:false, message:'Instale o GitHub CLI: https://cli.github.com'}`), depois invalida o cache do `ghPath`.
- IPC `github-sessions:{list,login,cancel-login,set-global,update-commit-identity,logout,install-gh}` e
  evento `github-sessions:login-code`, no molde de `cli-account-ipc-handlers.cjs` / `mcp-ipc-handlers.cjs:29-37`.
- **Testes:** com `spawn` falso: código extraído e `openExternalUrl` chamado uma vez; env do processo
  tem `GIT_CONFIG_GLOBAL` na pasta e não tem `GH_TOKEN`; args contêm `--insecure-storage`;
  duplicata por `githubId` remove a conta nova; cancelamento remove a conta.

### Tarefa 3 — Configurações → GitHub (interface)

**Arquivos:** criar `app/src/features/canvas/components/tools/GithubSessionsSection.tsx` (+ teste
vitest); modificar `tools/SettingsPanel.tsx` (seção depois de `McpServersSection`).
- Layout da spec (lista com avatar, login, nome, selo "Global"/botão "Usar como global", menu "⋯"
  com "Nome e e-mail dos commits" e "Sair desta conta"; botão "Entrar no GitHub.com" que vira
  "Adicionar outra conta"; opção "Login do sistema" no seletor de global).
- Durante o login: diálogo com o código grande, botão "Copiar código", "Abrir o GitHub de novo",
  "Cancelar" e "Aguardando autorização no navegador…". Sem `gh`: botão "Instalar GitHub CLI".
- Sair com terminais vivos: confirmação nomeando as sessões (molde de `removeAccountWithConfirmation`).
- **Testes:** lista renderiza global marcada; clique em "Entrar" chama `login`; evento de código
  mostra o código; sem `gh` mostra "Instalar GitHub CLI".

### Tarefa 4 — Escolha por agente (formulário → PTY)

**Arquivos:** `AgentConfigFields.tsx` (novo `CampoContaGithub` abaixo de `CampoConta`),
`hooks/useAgentConfig.ts` (estado `githubSessionChoice`, lista via `githubSessions.list`,
`buildOptions` inclui o campo, lembrar em `agent-launch-preferences.ts`), `services/new-terminal-options.ts`,
`services/terminal-node-data.ts`, `types.ts` (`TerminalNodeData.githubSessionChoice?`),
`TerminalNode.tsx` (ensure), `terminal/terminal-session-api.ts`, `terminal/terminal-session-store.ts`
(spawn), `CanvasView.tsx` (`relaunchTerminal` passa `githubSessionChoice` — e também
`notionConnectionId`/`mcpIds`, lacuna achada no mapa), `TerminalDetailsPanel.tsx` (campo editável
no molde do Responsável, "vale no próximo reinício"), `services/agent-preset.ts` (+ salvar/aplicar),
`services/orchestrated-agents.ts` (sub-agentes herdam a escolha do coordenador quando houver),
`services/quality-standard-prompt.ts` (`AgentIdentity.githubSession?: string` → linha da spec),
`src/vite-env.d.ts` (pty.spawn), `electron/services/pty-ipc-handlers.cjs` (parse do campo, string ou undefined).
- Opções do campo: `Padrão (sessão global: <login>|Login do sistema)` = `'default'`, cada sessão
  logada (deslogadas desabilitadas com "saiu"), `Login do sistema` = `'system'`. Escolha inválida
  bloqueia "Abrir agente" com motivo (molde `accountSelectionIssue`). Preset com sessão removida →
  campo vai para `'default'` com aviso.
- **Testes:** `buildOptions` leva `githubSessionChoice`; `buildTerminalNodeData` copia; time
  herda; relaunch preserva; identidade contém a linha; pty-ipc repassa o campo.
- Atualizar o inventário se o snapshot mudar: `npm run docs:inventario-canvas`.

### Tarefa 5 — Painel de Git, Fetch All e System Design na global

**Arquivos:** `git-service.cjs` (`runGitWithStderr` passa a respeitar `options.env`; exports
aceitam `options.env` opcional), `git-ipc-handlers.cjs` (`registerGitIpcHandlers({ getGitEnv })`),
`fetch-all/repo-analyzer.cjs` (`nonInteractiveEnv` lê um provedor `setGitEnvProvider(fn)`),
`system-design-service.cjs` / `system-design-ipc-handlers.cjs` (`baseEnv`), `main.cjs` (ligar
`getGitEnv = () => githubSessions.buildGlobalGitEnv()`); `ok:false` → a operação falha com a
mensagem, sem rodar git.
- **Testes:** push/pull recebem o env passado; `nonInteractiveEnv` usa o provedor;
  global deslogada → erro com a mensagem, sem chamar git.

### Tarefa 6 — Ação com outra conta: `felixo github pedir` (Fase 2)

**CLI** (`electron/cli/felixo.cjs` + `agent-command-output.cjs` + `felixo.test.cjs`): despacho
**cedo** e parser próprio (o parser geral quebra `--conta x` e engole `--`), como `contexto`/`revisao`:
`felixo github pedir --conta <login|id> --motivo <texto> [--json] -- <git|gh> <args...>`.
Registra `acao: 'github-comando'` com `{ conta, motivo, executavel, args, cwd: process.cwd(),
terminalId: process.env.FELIXO_TERMINAL_ID || null }`; espera como `perguntar` (5 min, 500 ms).
Saída: stdout/stderr do comando e **código de saída do próprio comando**; recusado → 3 com
"não repita sem a pessoa pedir"; ninguém respondeu → 1; uso errado → 2. Caso novo em `descreverPedido` e na `AJUDA`.

**Fila** (`fetch-all/agent-requests.cjs` + teste): `'github-comando'` em `ACOES_ACEITAS` e em
`normalizarPedido`: `executavel ∈ ['git','gh']`; `args` array de strings, ≤ 64 itens, cada ≤ 4000
chars, sem `\0`; `motivo` ≤ 500; `conta` 1–100 chars; `cwd` string absoluta; `terminalId` string|null.

**PTY** (`pty-process-manager.cjs`): todo spawn ganha `env.FELIXO_TERMINAL_ID = sessionId`
(`shortcut: forjável por outro processo do mesmo usuário; o "liberar" só vale para quem sabe o id do terminal — aceitar até haver canal autenticado`).

**Main** — criar `electron/services/github-request-ipc-handlers.cjs` (+ teste), molde
`agent-webpage-act-ipc-handlers.cjs` (sessões em memória, `atenderDaSessao`, trava `emAndamento`):
`registerGithubRequestIpcHandlers({ getMainWindow, appPaths, githubSessions, resolveGhPath, dependencies })`
→ `{ pedidos, pararDeObservarPedidos, onSessionExit(sessionId) }`.
- Push `github:agent-requests` `{ requests }`; invoke `github:list-requests` e
  `github:decide-request` `{ id, decisao: 'aprovar' | 'liberar' | 'recusar' }`.
- `liberar` guarda a concessão `terminalId + sessionId` e executa; pedidos pendentes seguintes
  com o mesmo par são executados sem clique. `onSessionExit` apaga as concessões do terminal
  (compor com o callback existente em `main.cjs:~1092`). Pedido sem `terminalId` nunca é auto-aprovado.
- Execução: resolve `conta` por login ou id em `githubSessions.list()`; sessão inexistente/deslogada
  → resolve recusado `{ ok:false, message, recusadoPor:'app' }`. Env = `gitEnvironment({ baseEnv: createCliEnv() })`
  + `applyGithubSessionEnv(env, buildGithubSessionEnv(...))`; `execFile(executavel === 'gh' ? ghPath : 'git', args, { cwd, env, timeout: 5 min, maxBuffer: 8 MB, windowsHide: true })`, sem shell.
  `resultado = { ok: exitCode === 0, exitCode, stdout, stderr }` com stdout/stderr passados por
  `redactSensitiveText` e cortados em 200 KB cada **antes** de `resolver`.

**Renderer:** `CanvasGithubRequest` em `types.ts` (molde `CanvasAgentScriptRequest`); preload
`canvas.listGithubRequests / decideGithubRequest / onGithubRequests`; `vite-env.d.ts`;
`approval-queue.ts` (`source: 'github'`, `fromGithub` com ações `accept` "Aprovar esta ação",
`grant` "Liberar o agente para usar a conta", `refuse` "Recusar"; corpo mostra conta, comando
`<executavel> <args>`, pasta e motivo; ramo em `runApprovalAction`); `useApprovalQueue.ts`.

**Skill:** `resources/skills/usar-outra-conta-github/SKILL.md` + entrada em `skills-catalog.cjs`
(descrição > 60 chars): quando usar, que é exceção, comando exato, códigos de saída.

**Testes:** parser aceita `-- git push --force` intacto; fila recusa `executavel: 'bash'`;
`liberar` auto-executa o próximo pedido do mesmo par e não o de outro terminal; `onSessionExit`
derruba a concessão; stdout com `ghp_…` sai redigido; `fromGithub` gera as três ações.

### Tarefa 7 — Documentação e fechamento (coordenador)

README (seção de contas), `IA.md` (entrada datada append-only), skill nova do `felixo github pedir`
no catálogo, gate completo (`npm run typecheck`, `npm run lint`, `npm run build`, `npm test`,
`npm run test:frontend`), push na `main` e acompanhar o CI.

## Foco de revisão

1. `GIT_CONFIG_COUNT` herdado do ambiente do app (ex.: VS Code) — entradas acrescentadas, não sobrescritas (teste na Tarefa 1).
2. Caminho do `gh` com espaço (`C:\Program Files\GitHub CLI\gh.exe`) no helper (teste na Tarefa 1).
3. Pessoa fecha o navegador sem autorizar → prazo de 5 min ou Cancelar removem a conta pela metade (teste na Tarefa 2).
4. Escolha salva aponta para sessão removida → bloqueio com motivo, nunca a global em silêncio (testes nas Tarefas 1 e 4).
5. `GH_TOKEN` no ambiente da pessoa vencendo o `GH_CONFIG_DIR` (teste na Tarefa 1).

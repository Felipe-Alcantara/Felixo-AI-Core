# Sessões do celular: plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: `superpowers:executing-plans`, tarefa por tarefa. Os passos usam caixas (`- [ ]`).

**Objetivo:** a conversa criada no **+** do app do Claude no celular aparece sozinha como bloco no canvas e se atualiza ao vivo.

**Arquitetura:** o processo principal sobe um `claude remote-control` por pasta escolhida, com um `--settings` próprio cujos ganchos gravam um arquivo por evento numa pasta do app. O serviço junta os eventos com a leitura incremental do arquivo da conversa e avisa a janela; o canvas cria o bloco e só lê.

**Tecnologias:** Electron (CommonJS no main), React + TypeScript, `cross-spawn`, `node:test` e vitest.

**Desenho:** `docs/superpowers/specs/2026-12-30-sessoes-do-celular-no-canvas-design.md`

## Restrições gerais

- Desligado por padrão. Desligado, não abre processo, não cria pasta e não segura a suspensão.
- Claude Code **2.1.321** ou mais novo para `--settings` no servidor. O gancho `Interrupt` só entra a partir de **2.1.335** (evento desconhecido faz o servidor recusar o arquivo).
- Nunca `--no-create-session-in-dir`, nunca opção antes do verbo `remote-control`.
- Acesso total ligado: `--permission-mode bypassPermissions`; desligado: `default`. As regras de `googlePermissions` entram sempre.
- Credenciais herdadas do Claude saem do ambiente (`applyProfileEnv`): só login claude.ai serve.
- Bloco só leitura; texto de tela em pt-BR e inglês; sem dependência nova.
- `CanvasView.tsx` não passa de 3487 linhas.
- Teste nunca chama o `claude` de verdade.

## Foco da revisão

1. Pasta escolhida que some, ou que repete outra com caixa ou barra final diferente: erro legível, sem laço de tentativas e sem servidor em dobro (Tarefas 2 e 3).
2. Arquivo de evento cortado, estranho ou de outra versão: descartado sem derrubar o app (Tarefa 2).
3. Conversa lida no meio de uma linha ou de um caractere de 2+ bytes, e arquivo que encolhe: nada se perde nem aparece dobrado (Tarefa 1).
4. App fechando com o servidor subindo ou com nova tentativa marcada: nada nasce depois, nada sobra (Tarefa 3).
5. Bloco fechado pela pessoa: não volta com mensagem nova nem na abertura seguinte (Tarefas 4 e 6).

---

### Tarefa 1: ler a conversa como mensagens, e só o que é novo

**Arquivos:** modificar `app/electron/services/claude-conversation-transcript.cjs` e `agent-session-discovery.cjs`; testes ao lado.

**Produz:** `createConversationReader(file, { limit = 500 })` → `{ read(): Promise<{ items, omitted, asking, results }> }`; item `{ id: number, role: 'user'|'assistant'|'tool', text: string, name?: string }`. `asking`: há `AskUserQuestion` sem resposta. `results`: quantos resultados de ferramenta ou mensagens da pessoa já passaram. Arquivo ausente: rejeita.

- [ ] Teste: mensagens dos dois lados e uma linha por ferramenta (`{ role: 'tool', name: 'Read', text: 'auth/login.ts' }`); segunda leitura traz só o acréscimo, com os mesmos `id`; linha cortada no meio de um "ã" completa na leitura seguinte; arquivo que encolheu recomeça; `limit` guarda os últimos e conta `omitted`; `asking` liga e desliga.
- [ ] Teste: `discoverAgentSession` e `listAgentSessions` ignoram `projects/<pasta>/<id>/remote-control/<id>.jsonl`.
- [ ] Ver falhar: `node --test electron/services/claude-conversation-transcript.test.cjs electron/services/agent-session-discovery.test.cjs`.
- [ ] Implementar: `readEntry` devolve também a ferramenta estruturada; o texto de `readConversationFile` não muda. `collectFilesAsync` não entra em pastas `remote-control`.
- [ ] Ver passar e commitar.

### Tarefa 2: pastas, ganchos e o `--settings` do servidor

**Arquivos:** criar em `app/electron/services/phone-sessions/`: `phone-folders.cjs`, `phone-hook.cjs`, `phone-events.cjs`, `phone-server-settings.cjs` e testes. Modificar `claude-statusline-service.cjs` (expor `nodeDir`).

**Produz:**
- `suggestPhoneFolders(projects: string[], { homeDir, platformName })` → `[{ path, projects }]`
- `countProjects(folder, projects, platformName)` → `number`; `sameFolder(a, b, platformName)` → `boolean`
- `folderProblem(folder, { homeDir, platformName, fileSystem })` → `string | null`
- `installPhoneHook(baseDir)` → `{ eventsDir, commandFor(serverKey) }`; `takePhoneEvents(eventsDir)` → `[{ event, server, sessionId, cwd, file, title?, mode?, kind?, at }]` em ordem, apagando o que leu
- `serverSettings({ command, fullAccess, gmailComEnvio, version })` → objeto do `--settings`

- [ ] Testes das pastas: dois projetos na mesma pasta-mãe viram a mãe com `projects: 2`; pasta pessoal, raiz do disco e quem contém a pasta pessoal nunca são sugeridas (cai no projeto); projeto coberto por mãe sugerida não repete; a pasta pessoal é recusada ao adicionar.
- [ ] Testes do gancho (o script de verdade, com `node`): grava o evento, não imprime nada (a saída do `UserPromptSubmit` entraria na conversa), sai com 0 também com entrada inválida; `takePhoneEvents` ignora arquivo cortado e o apaga.
- [ ] Testes do `--settings`: ganchos `SessionStart`, `UserPromptSubmit`, `PermissionRequest`, `Notification`, `Stop`, `StopFailure`, `SessionEnd`; `Interrupt` só com 2.1.335+; `defaultMode` conforme o acesso total; `ask`/`deny` do Google nos dois modos.
- [ ] Ver falhar, implementar, ver passar, commitar.

### Tarefa 3: o servidor de uma pasta

**Arquivos:** criar `phone-server.cjs`, `phone-orphans.cjs` e testes; criar `app/electron/__fixtures__/claude-de-mentira.cjs`.

**Produz:** `createPhoneServer({ folder, args, launch, onChange, killTree, timers })` → `{ start(), stop(): Promise, retry(), status(): { state, reason, message, pid } }`. Estados: `starting`, `running` (vivo há 4 s), `blocked` (`trust`, `consent`, `login`, `folder`, `settings`), `retrying`, `off`. `classifyFailure(output)` → `reason | null`. `endOrphans(records, { run, kill })`.

- [ ] Testes: cada mensagem da documentação vira o motivo certo (`Workspace not trusted`, `"Enable Remote Control?" got no answer`, `You must be logged in`, `requires claude.ai subscription`, `working folder not found`, `--settings file`); queda repetida espera 5 s, 15 s, 60 s, 5 min; `trust` e `consent` tentam a cada 15 s por 10 minutos e param; `stop()` durante a espera não deixa nascer outro; vivo por 1 min zera a espera; pasta inexistente não chama o `spawn`.
- [ ] Teste de integração com o `claude` de mentira: sobe, `stop()` mata a árvore inteira (servidor e sessão filha).
- [ ] Teste: `endOrphans` só mata o PID cuja linha de comando traz o nosso arquivo de `--settings`.
- [ ] Ver falhar, implementar, ver passar, commitar.

### Tarefa 4: o serviço

**Arquivos:** criar `phone-sessions-service.cjs` e teste.

**Consome:** tudo das Tarefas 1 a 3. **Produz:** `createPhoneSessions({ settings, baseDir, homeDir, listProjects, accounts, buildEnv, getVersion, gmailComEnvio, nodeDir, ask, powerSaveBlocker, emit, ... })` → `{ start(), status(), configure(patch), retry(folder), list(), placed(id), conversation(id), holdQuit(event, app) }`. `patch`: `{ enabled?, accountId?, addFolder?, removeFolder?, fullAccess? }`. Chaves do banco: `app.phoneSessions`, `app.phoneSessionsKnown`.

- [ ] Testes de estado: `UserPromptSubmit` cria a sessão com o título e `working`; `SessionStart` sozinho não cria; `PermissionRequest` e `Notification` de `permission_prompt` viram `waiting`, `idle_prompt` não; o arquivo andar depois da espera volta a `working`; `asking` vira `waiting` mesmo sem gancho; `Stop`, `StopFailure` e `Interrupt` viram `idle`; `SessionEnd` e a queda do servidor viram `ended`.
- [ ] Testes de mudança: desligar, tirar pasta, trocar conta e desligar o acesso total com conversa aberta perguntam, e o "não" deixa tudo como estava; sem conversa não perguntam; ligar acesso total e adicionar pasta não reiniciam servidor com conversa, e o modo novo entra quando ela acaba.
- [ ] Testes: versão antiga não sobe servidor e explica; `prevent-app-suspension` só com a função ligada e alguma pasta; sessão marcada com `placed` não volta em `list()`; `holdQuit` segura a saída até os servidores morrerem.
- [ ] Ver falhar, implementar, ver passar, commitar.

### Tarefa 5: ligação no app e terminal da primeira vez

**Arquivos:** criar `phone-sessions-ipc.cjs` e teste; modificar `main.cjs`, `preload.cjs`, `src/vite-env.d.ts`, `pty-process-manager.cjs`; criar `src/features/shared/types/phone-sessions.ts`.

**Produz:** `window.felixo.phoneSessions` = `{ status, configure, pickFolder, retry, list, placed, conversation, onChanged, onSession }`.

- [ ] Teste: terminal `claude remote-control ...` nasce sem opção nenhuma antes do verbo (o Claude recusa) e sem MCP do app.
- [ ] Teste do IPC: entrada de tipo errado é recusada com mensagem.
- [ ] Ver falhar, implementar, ver passar, commitar.

### Tarefa 6: o bloco no canvas

**Arquivos:** criar `PhoneSessionNode.tsx`, `usePhoneSessionNodes.ts`, `useStickToBottom.ts` (sai do `ClaudeApiNode`) e testes; migração `033_canvas_phone_session_nodes.sql`; modificar os registros de tipo de bloco (`types.ts`, `node-geometry.ts`, `canvas-repository.cjs`, `canvas-transfer.cjs`, `MiniMapaDestacavel.tsx`, `TerminalsPanel.tsx`, `useMesaDeTrabalho.ts`, `telas.ts`, `vite-env.d.ts`, `CanvasView.tsx`, inventário e i18n).

**Produz:** tipo `phone-session`, dados `{ label, phoneSessionId }`.

- [ ] Testes: o bloco nasce uma vez por sessão nova, com "Celular · <título>", e avisa `placed`; sessão já com bloco só é marcada; conversa aparece com os dois lados e a linha da ferramenta; evento da sessão relê; falha de leitura diz que a conversa segue no celular; não há campo de texto; exportar o canvas tira o id da sessão.
- [ ] Ver falhar, implementar, ver passar, commitar.

### Tarefa 7: a seção em Configurações

**Arquivos:** criar `src/features/settings/PhoneSessionsSection.tsx` e teste; modificar `settings-registry.ts`, `topicos/Agentes.tsx`, `AgentsFullAccessSection.tsx`, `useConfigTexto.ts`, `agents-full-access-preference.ts`, i18n.

- [ ] Testes: desligada por padrão; ligar manda o acesso total atual; sugestões com quantos projetos cobrem; estado e motivo por pasta, com "Responder no terminal" em `trust`/`consent`; avisos de bateria, conta e acesso total; "não" na pergunta do acesso total deixa a chave ligada.
- [ ] Ver falhar, implementar, ver passar, commitar.

### Tarefa 8: documentação e prova empacotada

**Arquivos:** `CHANGELOG.md`, `docs/guias/GUIA-USUARIO.md`, `docs/projeto/ARQUITETURA.md`, `docs/projeto/INVENTARIO-CANVAS.md` (gerado), `app/scripts/sessoes-do-celular-smoke.cjs`.

- [ ] Roteiro no app empacotado com o `claude` de mentira, nos três sistemas: ligar, bloco na primeira mensagem, atualização ao vivo, desligar encerra o servidor, fechar o app não deixa processo.
- [ ] `npm run typecheck`, `npm run lint`, `npm run build` e as suítes no GitHub; PR com CI verde.

# Guia para Desenvolvedores

Status: concluido.
Última revisão: 2026-09-02.

## Objetivo

Documentar como contribuir com o Felixo AI Core, entender a estrutura do
projeto e seguir os padrões estabelecidos. O canvas é a superfície de produto
vigente; o modo de chat permanece no código apenas como compatibilidade legada
e não deve receber novos fluxos de produto.

---

## Setup de desenvolvimento

### Requisitos

- Node.js 24: o `.nvmrc` fixa o 24.22.3, na mesma linha do CI e do release; o `engines` de `app/package.json` aceita 22.12.0 ou mais. Ver **Versão de Node** em *Smoke do artefato de release*.
- npm ≥ 10.x
- Git ≥ 2.30
- Python 3.9+ (opcional, para `start_app.py`)

### Instalação

```bash
git clone https://github.com/Felipe-Alcantara/Felixo-AI-Core.git
cd Felixo-AI-Core/app
npm install
```

O launcher Python mantém suas dependências fora de `app/`: edite somente os
pacotes diretos em `requirements.in` e regenere `requirements.txt` com `uv`.
O lock contém versões transitivas exatas e hashes para instalação repetível em
Python 3.9+:

```bash
uv pip compile --universal --python-version 3.9 --generate-hashes \
  --upgrade --output-file requirements.txt requirements.in
```

O scanner usado pelo CI pode ser reproduzido localmente com:

```bash
python3 -m pip install pip-audit==2.10.1
python3 -m pip_audit --requirement requirements.txt --strict --progress-spinner off
```

### Política de dependências e SBOM

O job `dependency-policy` do CI mantém quatro evidências separadas para o app
Electron: `npm audit` do grafo completo, `npm audit --omit=dev` da árvore de
produção, SBOM npm em CycloneDX e inventário do app empacotado. O grafo completo
inclui ferramentas e o `npm-runtime` distribuído; advisories não críticos nessa
árvore ficam registrados para atualização, enquanto um advisory crítico bloqueia
o job. Qualquer vulnerabilidade na árvore de produção também bloqueia.

Para reproduzir a parte npm localmente:

```bash
cd app
npm audit --json
npm audit --omit=dev --json
npm sbom --package-lock-only --sbom-format=cyclonedx --sbom-type=application
npm run pack
npm run inventory:package -- --release-dir release --out build/dependency-policy/package-inventory.json
```

O `npm audit` completo pode retornar código diferente de zero quando encontrar
advisories de desenvolvimento; o CI preserva esse código junto do JSON e aplica
o gate de criticidade no validador. O comparativo `--omit=dev` é o gate de
execução. O job `python-dependency-audit` mantém o `pip-audit` estrito do lock e
também publica um SBOM CycloneDX do launcher. O `.github/dependabot.yml` separa
atualizações de segurança, patch/minor agrupadas e majors individuais; cada
trilha deve passar pelos mesmos gates antes de entrar em `main`.

### Rodando em modo dev

```bash
npm run dev       # Vite + Electron com hot reload
npm run dev:web   # Apenas frontend (navegador), com ciclo de porta coordenado
```

O modo de desenvolvimento passa pelo `scripts/dev-runner.cjs`: ele só encerra
uma instância antiga depois que ela responde com o marcador do Felixo, recusa
uma porta de outro projeto sem tocá-la e cria uma árvore nova e coordenada.
Fechar a última janela encerra o Electron em todos os sistemas, também no app
instalado do macOS (no Windows e no Linux instalados o X apenas esconde a janela
na bandeja).

---

## Estrutura de pastas

```
Felixo-AI-Core/
├── app/                          # Aplicação principal
│   ├── electron/                 # Backend (main process)
│   │   ├── core/                 # Módulos centrais (paths, shell, CLI detector)
│   │   ├── main.cjs              # Ponto de entrada do Electron
│   │   ├── preload.cjs           # Bridge main↔renderer
│   │   ├── services/             # Serviços do backend
│   │   │   ├── adapters/         # Adapters de CLIs e sessões estruturadas
│   │   │   ├── mcp/              # registro central de MCPs (mcp-registry, mcp-injection), validador do catálogo + catálogo planejado de tools do app
│   │   │   ├── orchestration/    # Orquestração multi-agente
│   │   │   ├── orchestrator/     # Planner de execução
│   │   │   ├── protocols/        # AgentEvent e protocolos
│   │   │   ├── providers/        # Registry de Terminal Adapters
│   │   │   └── storage/          # Persistência SQLite e repositórios
│   │   └── windows/              # Configuração de janelas
│   ├── src/                      # Frontend (renderer)
│   │   ├── features/canvas/       # Produto principal: canvas e terminais PTY
│   │   ├── features/chat/        # Modo legado, mantido para compatibilidade
│   │   ├── features/shared/       # Tipos e serviços compartilhados
│   │   ├── App.tsx               # Componente raiz
│   │   ├── main.tsx              # Entry point React
│   │   └── index.css             # Estilos globais, tokens e config do Tailwind 4 (@theme)
│   ├── public/                   # Assets estáticos
│   ├── package.json              # Deps e scripts
│   └── vite.config.ts            # Configuração Vite (inclui o plugin @tailwindcss/vite)
├── felixo_launcher/              # Launcher Python e atualização do checkout
├── tests/                        # Testes do launcher
├── docs/                         # Documentação vigente
│   ├── guias/                    # Guias de usuário e desenvolvimento
│   ├── projeto/                  # Contexto, arquitetura e operação
│   └── _legado/                  # Documentação histórica, não normativa
├── .github/workflows/            # CI e Release
├── start_app.py                  # Script de inicialização
└── README.md                     # Visão geral
```

### Estilos (Tailwind CSS 4)

O Tailwind 4 entra pelo plugin `@tailwindcss/vite` (`app/vite.config.ts`); não
há `tailwind.config.js` nem `postcss.config.js`. Tudo o que era configuração
fica no topo de `app/src/index.css`: `@import 'tailwindcss' source('.')`,
`@theme` (fontes `sans`/`mono`, sombras `shell`/`soft`) e os `@utility` dos
tokens de tema.

No v4 o Tailwind emite tudo em camadas nativas (`theme`, `base`, `components`,
`utilities`) e **CSS fora de camada vence qualquer camada**. Por isso:

- regra de elemento ou variável global vai em `@layer base` — fora de camada,
  `button { font: inherit }` apagaria `text-xs`/`font-mono` de todo botão;
- classe própria (`.felixo-*`, override de `.react-flow__*`) fica fora de
  camada: ela vence qualquer utility do mesmo elemento, inclusive
  `hover:`/`focus-visible:`/`disabled:`. Se a variante precisa ganhar da classe
  própria, use `!` na utility (ex.: `hover:bg-(--f-core-structural)!` no
  `CanvasToolbar`) ou mova o estado para o CSS da própria classe;
- utility `!` vence até regra própria com `!important` (importante em camada
  vence importante sem camada). Não use `!` para brigar com as regras
  `!important` dos handles do React Flow no `index.css`: elas são o desenho do
  handle.

Ao subir de versão do Tailwind com `npx @tailwindcss/upgrade`, revise o diff
inteiro: a ferramenta trata qualquer string de código como possível classe (na
migração para o 4 ela trocou o evento `'blur'` por `'blur-sm'` em
`removeEventListener`, num tipo `Pick<HTMLElement, ...>` e no teste que cobria o
caso), e o teste pode passar mesmo quebrado. Depois do diff, rode
`npm run build` (o typecheck pega parte disso) e compare a interface.

---

## Comandos principais

| Comando | Diretório | Descrição |
|---------|-----------|-----------|
| `npm run dev` | app/ | Inicia Vite + Electron |
| `npm run dev:web` | app/ | Inicia apenas Vite com limpeza coordenada |
| `npm run typecheck` | app/ | Executa `tsc -b` (TypeScript 7) incremental nos projetos app/node |
| `npm run typecheck:full` | app/ | Força o typecheck completo dos dois projetos |
| `npm run build` | app/ | Typecheck incremental + Vite |
| `npm run benchmark:typecheck:check` | app/ | Compara cinco execuções frias e cinco incrementais |
| `npm run benchmark:npm-runtime:check` | app/ | Compara tamanho e smoke do npm levado ao instalador |
| `npm run benchmark:package-managers -- --check` | app/ | Compara npm-runtime, pnpm, Yarn e bootstrap Corepack em prefixos descartáveis |
| `npm run inventory:package` | app/ | Lista o `app.asar`, pacotes e `npm-runtime` presentes no artefato |
| `npm run benchmark:bundle:check` | app/ | Mede o bundle de produção no Electron e valida chunks/assets |
| `node scripts/limpar-temporarios.cjs [--apagar]` | app/ | Lista as pastas `felixo-*` antigas do temporário do sistema, contadas por prefixo; só com `--apagar` elas saem (ver [Testes](#testes)) |
| `node scripts/config-scan.cjs . [pasta]` | app/ | Conta chaves de storage, canais IPC, eventos e recargas, para medir o antes e o depois de uma refatoração; com `pasta`, grava o relatório por arquivo nela |
| `npm run test` | app/ | Roda testes unitários |
| `npm run test:frontend` | app/ | Roda a suíte Vitest do renderer |
| `npm run lint` | app/ | Roda ESLint |
| `npm run pack` | app/ | Gera build empacotado local |
| `npm run dist:linux` | app/ | Gera instaladores Linux |
| `npm run dist:win` | app/ | Gera instaladores Windows |
| `npm run dist:mac` | app/ | Gera instaladores macOS |
| `npm run release:smoke` | app/ | Valida o artefato instalado no SO atual |
| `npm run publish:github` | app/ | Publica uma release pelo electron-builder; usar apenas no fluxo de release |
| `npm run benchmark:terminal-output -- --check` | app/ | Compara retenção/renderização dos Logs da CLI no renderer Electron |
| `npm run test:canvas-smoke` | app/ | Gate visual do canvas via CDP, com PTY fake: fixture, matriz visual e tutorial (sessões A e B), cadeia de contas (C) e troca antecipada por limiar (Q), links (D), caminhos de prompt (E), Leitura do terminal (F), painel Tarefas Notion (G), janelas destacadas (L) e envio em massa só aos marcados mais gaveta dividida com 2 e 4 agentes (N), lista de conversas (O) e terminal e diálogos de agente (P). `FELIXO_SMOKE_SESSOES=E` roda só as sessões listadas; ver [Gate visual do canvas](#gate-visual-do-canvas-smoke) |
| `npm run benchmark:ui-render -- --onboarding` | app/ | Mede FPS e custo de estilo/paint com o tutorial aberto (manual, na máquina de referência) |
| `npm run benchmark:many-agents -- --check` | app/ | Muitos agentes falsos, blocos, conexões, painéis e refresh no mesmo renderer: frame, long task, RSS, heap, DOM, listeners, timers e queda, contra as metas da política (manual; precisa de `npx vite build`) |

### Atualização automática das CLIs gerenciadas

Ao abrir o app, `cli-auto-install.cjs` faz uma rodada de verificação alguns
segundos depois. O `npm-runtime` consulta os canais de cada pacote conhecido com
`npm view --prefer-online <pacote> dist-tags time --json`, e o alvo é a maior versão
principal (`major.minor.patch`) entre eles e, dentro dela, a publicada por último
(`chooseNewestPublishedVersion`), inclusive pré-lançamento. Versões que
são o binário de uma plataforma (o Codex publica `0.162.1-win32-x64` como versão do
próprio pacote) ficam de fora. O hash vem de `npm view <pacote>@<versão>
dist.integrity`. Cada uma dessas consultas tem 30 s
(`LATEST_LOOKUP_TIMEOUT_MS`) e, se estourar, roda de novo num processo novo com
90 s; erro do npm não repete. A resposta é lida só da saída padrão (um aviso do
npm no stderr, como o de chave desconhecida no `.npmrc`, não a estraga). Quando a
resposta só vem na segunda consulta ou não vem, o log `cli:auto-install` guarda a
duração e, em `npm`, as últimas linhas que o npm escreveu (`loglevel=verbose`):
nas da consulta que estourou, lista vazia quer dizer que o processo nem chegou a
rodar o npm, e parada antes de `http fetch`, que o registry não tinha respondido.
O alvo é comparado com o `package.json` da cópia no prefixo
gerenciado (`planAutoInstall`) e com a instalação do npm global do sistema, achada
por `npm root --global` do npm do PATH (`system-cli-update.cjs` e
`planSystemUpdates`). A do sistema só é atualizada com alvo confirmado no registry,
nunca é rebaixada e conta como sucesso só com a versão nova no disco.

O Codex e o Claude publicam o pacote principal primeiro e o binário de cada
plataforma depois (de segundos a mais de duas horas). Nesse intervalo o npm instala a
versão sem o programa e termina com código 0. Por isso o alvo é a versão mais nova cujo
binário **desta** plataforma já está no registry (`getPlatformBinaryRelease`): o do Codex
é uma versão do próprio pacote e já vem no `time`; o do Claude é um pacote separado
(`@anthropic-ai/claude-code-win32-x64`) e custa uma consulta a mais, com todas as versões
dele. A que falta volta em `publishingVersion`: não é erro, fica só no log, e a rodada se
repete de 5 em 5 minutos por até uma hora (`PUBLISHING_CHECKS`).

Enquanto o npm troca uma CLI que abre, `cli-update-guard.cjs` guarda a versão atual em
`clis-anterior`, com links físicos (cópia comum se for outro disco). Se no fim a CLI não
abrir, o pacote e os atalhos anteriores voltam, na cópia do app e na do npm do sistema, e
o item sai com `restored`. No pnpm e no Volta, quem reinstala a versão anterior é o
próprio gerenciador, o que depende da rede ou do cache dele. A cópia do app que já está
incompleta (sem o binário ou sem o atalho) entra na fila em toda abertura, mesmo com
falha registrada para o mesmo alvo; reinstalar também apaga as sobras `.codex*-XXXX` de
uma troca interrompida.

As CLIs fora do npm (instalador nativo do Claude, Homebrew, pnpm, Volta) entram na
mesma rodada por `external-cli-update.cjs` e `planExternalUpdates`: a origem vem só
do caminho do executável no PATH (nada é executado para descobrir), a versão vem de
`<executável> --version` e a conferência depois também. Comandos, sem shell e sem
pergunta: `claude update` (em pré-lançamento, antes `claude install <versão>`, com
queda para o `update` e `note` no aviso), `brew upgrade --cask <cask>`,
`pnpm add --global --allow-build=<pacote> <pacote>@<versão>` (sem a opção no pnpm 9) e `volta install <pacote>@<versão>`.
`DISABLE_UPDATES`, `DISABLE_AUTOUPDATER` e `minimumVersion` (ambiente e
`settings*.json`) travam o Claude: o plano devolve `skipped` com `locked` e o status
avisa. Falha fica em `externo:<origem>:<id>` no estado e não repete no mesmo alvo.
Testes: `external-cli-update.test.cjs` usa executáveis falsos em pasta temporária
(`__fixtures__/fake-external-clis.cjs`); nenhum teste chama gerenciador real.

A instalação usa `--prefer-online` sempre que o alvo veio do registry: na cópia do
app, o `--cache` dela guarda a lista de versões, e com `--prefer-offline` uma lista
de antes da publicação dava `ETARGET` para a versão que o registry acabara de
devolver. O tarball continua saindo do cache pelo hash. Só o alvo escolhido sem o
registry (manifesto de fallback, ou o reparo da versão instalada) instala com
`--prefer-offline`.

Uma CLI aberta não segura a atualização, nem no Windows: o npm renomeia a pasta
antiga do pacote (`.claude-code-XXXX`) e instala a nova ao lado, com o executável
antigo rodando; a pasta antiga some numa instalação seguinte, depois que o processo
fecha. O teste "no Windows, o npm do sistema
atualiza o pacote com o executável dele rodando" (`system-cli-update.test.cjs`)
guarda essa premissa com um npm de verdade. `EBUSY`/`EPERM` na saída do npm ainda
viram adiamento, e não falha registrada; com algo adiado, a rodada se repete a cada
5 minutos. O status
emitido em `clis:setup-status` traz `updates` (o que mudou de versão), que a
interface mostra no aviso de CLIs atualizadas.

Se o registry falhar, a rodada usa a versão/hash do
`managed-cli-manifest.cjs` como fallback. A cópia do app que já está numa versão
mais nova que a do manifesto não volta para ela: o alvo passa a ser a própria versão
instalada (só repara o que ficou incompleto), sem a conferência de hash, que precisa
do registry e é de outra versão. Antes de qualquer download, o
instalador consulta novamente o `dist.integrity` da versão exata e recusa uma
divergência; a tentativa registrada também guarda o alvo para não repetir o
mesmo erro em toda abertura (a do sistema usa a chave `sistema:<id>`). Um alvo
novo libera uma nova tentativa. A mensagem da falha é em português e diz o que fazer; o
texto original do npm ou do Codex vai só para o log.

Falha de rede (`isTransientNetworkFailure`) fica no estado com `network: true`, para o
diagnóstico, mas não conta como tentativa: a abertura seguinte instala de novo. Na
repetição de 5 minutos, o npm só volta a rodar para essa CLI quando o registry, que não
respondia na hora da falha, volta a responder; assim, horas sem rede não geram
downloads repetidos. Enquanto espera, quem ficou sem a CLI vê "Sem rede; o app tenta de
novo quando a conexão voltar", e a repetição que termina no mesmo erro mantém o
`updatedAt`, para o aviso fechado não voltar. Se a rede cai só no download (o registry
respondeu), não há repetição automática: fica para a próxima abertura.

Defina `FELIXO_AUTO_INSTALL_CLIS=0` somente para desativar a rodada em uma
automação isolada. Quem usa o app desliga em **Configurações → Geral**
(`app.cliAutoInstall`, em `core/cli-setup-preference.cjs`), que segura os timers da
rodada pelo `setTimeoutFn` do serviço e o reparo do `pty-cli-health-gate`.

#### O Codex e o Gemini no Windows sem Node instalado

Sem Node na máquina, o `codex.cmd` do npm chama o `node` do PATH, que cai no
`runtime-bin\node.cmd` do app (o Electron rodando como Node). O Electron é um
executável de subsistema GUI e não entrega console ao filho: o `codex.exe` recebe um
stdin que não é terminal e o bloco do agente fecha com `Error: stdin is not a
terminal`. Repassar os handles no atalho não muda nada (medido: `process.stdin.isTTY`
fica `undefined`), e o `codex.exe`, sendo nativo, herda o descritor 0 do pai. Por isso
`managed-codex-native-shim.cjs` tira o Node do caminho: grava
`clis\native-bin\codex.cmd`, que abre o `codex.exe` direto. `native-bin` entra no PATH
**antes** de `clis` (`getManagedCliPathCandidates`),
e o agente do canvas e um `codex` digitado no Shell passam por ele (o PowerShell
resolve por pasta, não por extensão).

O atalho só existe enquanto precisa: `cli-auto-install.cjs` o reconcilia no registro
(antes de qualquer terminal nascer) e depois de uma instalação, e o remove quando um
`node.exe` de verdade aparece no PATH. Os caminhos saem de `%~dp0` e o arquivo é só
ASCII, porque o `cmd.exe` lê o `.cmd` na página de código OEM e um perfil acentuado
(`C:\Users\João`) corromperia um caminho literal. A prova com ConPTY real é
`managed-codex-native-shim.integration.test.cjs` (`npm run test:native`). No app
instalado, quem prova é o job `instalado` do ciclo de instalação das CLIs
([CICLO-INSTALACAO-CLIS.md](../validation/CICLO-INSTALACAO-CLIS.md#o-codex-num-windows-sem-node)).

O Gemini é JavaScript puro, sem binário nativo, e o conserto dele é outro: no Windows o
`node.cmd` do app roda com `-r runtime-bin\console-stdin.cjs` (cópia de
`managed-cli-console-stdin.cjs`). Quando a saída é o console e a entrada é um
dispositivo de caractere que o Node não reconhece como terminal, o preload faz o
`process.stdin` ler `CONIN$` e relê o tamanho da janela a cada 300 ms, porque o aviso de
redimensionamento também não chega. O Gemini relança o próprio processo repassando
`process.execArgv`, então o filho também recebe o `-r`. Pipe e arquivo na entrada ficam
como estão. Limites: vale só para o JavaScript (um filho nativo continua sem console) e
`< NUL` com a saída no console passa a ler o teclado. A prova com ConPTY e o Electron
de verdade está em `managed-cli-runtime.integration.test.cjs` (`npm run test:native`).

Os contratos principais ficam cobertos por `node:test`:

```bash
cd app
node --test electron/core/managed-cli-manifest.test.cjs \
  electron/services/managed-cli-health.test.cjs \
  electron/services/managed-cli-installer.test.cjs \
  electron/services/cli-auto-install-plan.test.cjs \
  electron/services/cli-auto-install.test.cjs \
  electron/services/system-cli-update.test.cjs \n  electron/services/external-cli-update.test.cjs
```

---

## Padrão de commits

O projeto segue a política de git do Felixo System Design
([`GIT-POLITICA-DE-VERSIONAMENTO.md`](https://github.com/Felipe-Alcantara/Felixo-System-Design/blob/main/docs/GIT-POLITICA-DE-VERSIONAMENTO.md)):
commits pequenos e frequentes, um tema por commit, em Conventional Commits, com
a documentação afetada atualizada no mesmo passo.

```
tipo(escopo): descrição curta

Corpo detalhado opcional.
```

### Tipos

| Tipo | Uso |
|------|-----|
| `feat` | Nova feature |
| `fix` | Correção de bug |
| `docs` | Documentação |
| `refactor` | Refatoração sem mudança funcional |
| `test` | Adição ou correção de testes |
| `perf` | Melhoria de desempenho medida |
| `ci` | Workflows e scripts do GitHub Actions |
| `build` | Empacotamento e configuração de build |
| `chore` | Manutenção, dependências |
| `style` | Formatação, sem mudança funcional |

A descrição diz **o que** mudou e **por quê**. Se ela precisa de vários "e"
para juntar assuntos diferentes, são vários commits. `wip`, `update` e mensagem
sem tipo não entram na `main`. As atualizações do Dependabot saem como
`chore(deps): …` (npm e pip) e `ci(deps): …` (GitHub Actions).

### Escopos comuns

`canvas`, `terminal`, `orchestration`, `adapters`, `usage`, `accounts`, `git`, `ui`, `portability`, `ci`, `build` (`chat` só para manutenção legada)

O chat está depreciado; mudanças nele devem preservar compatibilidade e
exportação. O painel `Logs da CLI` mantém uma janela visual limitada, enquanto
o processo principal guarda o stream completo em JSONL temporário para a
exportação de análise. Para medir a mudança, use o benchmark de
`terminal-output`; ele exige Electron e, no Linux, `xvfb-run`.

### Exemplos

```
feat(canvas): add live account usage panel
fix(terminal): prevent duplicate events from persistent sessions
docs(portability): document cross-platform path strategy
refactor(adapters): extract common JSONL parsing to shared module
test(cli-detector): add version parsing edge cases
```

---

## Política de branch

**O padrão é commitar direto na `main`.** Correção, documentação, ajuste
localizado e refatoração que não muda comportamento entram sem branch.

| Branch | Propósito |
|--------|----------|
| `main` | Única branch de longa duração: desenvolvimento e release |
| `feat/*`, `fix/*`, `refactor/*`, `docs/*` | Vida curta, só nas exceções abaixo; apagada assim que mesclada |

A antiga `production` foi aposentada e não existe mais no remoto; o atalho
`--update` do launcher usa a `main` por padrão.

### Quando abrir uma branch (exceção)

Só quando a mudança for uma destas três:

1. **Feature grande:** funcionalidade nova e substancial, com vários commits até
   ficar utilizável.
2. **Refatoração significativa:** mexe em vários módulos ou na estrutura do
   projeto, e vale revisar ou reverter como um bloco.
3. **Alto risco:** altera comportamento e precisa ser testada antes de entrar na
   `main` (o CI do PR roda os mesmos gates, nos três sistemas).

Se não dá para dizer qual das três justifica a branch, commite na `main`.

### Fluxo com branch

1. Criar a branch a partir da `main` atualizada: `git switch -c feat/descricao-curta`.
2. Desenvolver, testar e commitar no padrão acima.
3. Abrir PR para `main`.
4. Mesclar com **squash** (PR de um tema só) ou **rebase** (vários commits
   coesos, cada um com um tema). O repositório não aceita merge commit, para a
   `main` não receber commits "Merge branch …" fora do padrão.
5. O GitHub apaga a branch remota ao mesclar. Apague a local e o worktree, se
   houver: `git branch -d <branch>` e `git fetch --prune`.
6. O CI de `main` valida o commit; a conclusão verde aciona o `Release gate`.

Uma branch viva é trabalho em andamento: branch já mesclada não fica para trás.

### Atualizar a `main` local

Use `git pull --rebase` (ou `git config pull.rebase true` uma vez): o pull com
merge cria commits "Merge branch 'main' of …" que entram no histórico fora do
padrão. Quem contribui de fora (fork) segue o mesmo padrão de commits e abre o
PR a partir do fork.

---

## Política de release

- Uma execução verde do CI para um commit em `main` aciona o `Release gate`, que só dispara o workflow `release.yml` quando o commit muda algo que entra no instalador ou que o Release executa como gate (lista de inclusão em `.github/scripts/release-relevant.sh`, com testes em `release-relevant.test.sh`). O teste confere a lista contra `.github/scripts/release-inputs.cjs`, que deriva do próprio `release.yml` e do bloco `build` do `app/package.json` tudo o que o Release executa ou empacota: um script novo usado pelo Release faz o teste falhar até entrar na lista.
- O gate não olha só o último commit do push: ele compara o commit validado com o mais novo que já está coberto por um Release, que é o commit da tag da última release **publicada** ou o de uma run do `release.yml` ainda **em andamento** (o `run-name` do `release.yml` põe o SHA no título; `.github/scripts/release-base.sh`, com testes em `release-base.test.sh`). Assim, um commit de app cujo CI falhou, ou cujo Release falhou, volta ao diff do gate seguinte, e um commit de documentação validado com o Release de app ainda rodando não despacha outro Release (o `concurrency` do `release.yml` cancelaria o primeiro). A API do GitHub às vezes devolve lista vazia com exit 0 e sem erro (medido em 22/10/2026); por isso `release_listar` repete a consulta (5 tentativas, 5 s) até a lista de releases publicadas vir não vazia, e só então, esgotada a repetição, o gate fica sem base. Sem nenhuma base confiável, o gate publica. Um Release que falhou só é republicado no gate do próximo commit ou por `workflow_dispatch`.
- O workflow também aceita execução manual, mas exige o SHA exato de um commit que passou no CI.
- O passo "Verify CI passed" (`.github/scripts/ci-verde.sh`, com testes em `ci-verde.test.sh`) lê direto pelo ID a run do CI que o gate informa em `ci_run_id`, porque a listagem de runs do Actions às vezes vem vazia e derrubava o Release com o CI verde. Na execução manual, sem ID, procura na listagem de runs do commit, e o log diz se ela veio vazia ou se não havia run verde.
- O workflow gera builds para Linux, Windows e macOS.
- O workflow cria primeiro uma pré-release, publica todos os artefatos e só então a promove para release normal.
- Versão é gerada automaticamente: `{base_version}.{run_number}`.

**Cuidado:** a publicação altera o GitHub Releases e deve ocorrer somente pelo
workflow validado. `npm run publish:github` não é um substituto para esse
fluxo.

---

### Avaliação de alternativas ao npm-runtime

Para reproduzir a decisão arquitetural sem alterar o npm global, execute:

```bash
cd app
npm run benchmark:package-managers -- \
  --iterations=2 --check --out=/tmp/felixo-package-managers.json
```

A bancada mede o runtime, bootstrap Corepack, startup, instalação e
atualização de uma CLI local em prefixos descartáveis. pnpm usa seu
`global-dir`/`PNPM_HOME`, Yarn Classic usa `global-folder`/`prefix`, e Yarn
moderno é apenas sondado porque não oferece o `global add` exigido pelo
launcher. O fixture não executa scripts de terceiros; CLIs oficiais com
dependências nativas, rede bloqueada e os três sistemas operacionais devem ser
validados antes de qualquer migração. O CI executa o check na matriz e publica
um JSON por SO. A recomendação atual, baseada no resultado Linux de
03/09/2026, é manter o npm-runtime.

Para medir só parte da matriz, passe `--managers=` com ids separados por
vírgula (`npm-runtime`, `pnpm`, `yarn-classic`, `yarn-modern`). Com
`--managers=npm-runtime` a bancada mede apenas a política npm montada a partir
de `node_modules/npm` e nem procura o Corepack; o `--check` (inclusive com
`--strict`) passa a exigir só o que foi pedido. O Corepack não é um id: ele
entra sozinho como ponte quando alguma alternativa é pedida. Os que ficam de
fora aparecem no JSON com `status: "not-selected"`. Um id desconhecido encerra
a bancada com a lista dos válidos.

### E2E da retomada no app empacotado (Claude e Codex reais)

Workflow `.github/workflows/retomada-e2e-empacotado.yml`, **só manual** (`workflow_dispatch`). Empacota com `electron-builder --dir --publish never` em Linux, macOS e Windows (sem instalador, sem release), instala o Claude Code e o Codex numa pasta isolada, semeia o canvas e dirige o binário com `felixo devtools launch --packaged` (`app/scripts/retomada-e2e-empacotado.cjs`). Confere: conversa ausente (faixa e `resumeFailure=expired` persistida), conversa no disco com uma vizinha mais nova (a CLI redesenha a conversa no terminal; mesmo ID, sem falha, sem conversa nova), projeto movido e Gemini (faixas), conta removida (recusa escrita no bloco), os três com o ID inalterado, os cartões do Codex (abaixo) e o desfecho depois do reload. Capturas e `cartoes.json` saem como artefato `retomada-e2e-<so>`.

**Cartões do Codex** (sempre rodam, sem conta): conversa ausente (faixa no bloco e `resumeFailure=expired`) e conversa no disco (a CLI redesenha a conversa no terminal; mesmo ID, sem falha, sem conversa nova). Sem conta, o Codex mostra a tela de login antes de olhar o ID, então o script troca o `CODEX_HOME` do processo por uma pasta curta própria, com um `config.toml` de provedor de modelo local que não pede login e com `daemon_auto_start` e `plugins` desligados (ligados, o Codex deixa um processo rodando depois do teste e baixa os plugins). O script não envia mensagem, e o perfil real do Codex não é tocado. Outro cartão usa uma **conta do Codex criada pelo próprio app**, com a pasta longa dela (é o caso em que o app acrescenta `--no-daemon`), e retoma a conversa gravada nessa pasta. O que isso **não** prova: o login e a retomada com uma conta real da OpenAI.

**Sem o secret** o job roda todos os desfechos, nos três SOs e sem conta nenhuma. Para a conversa do Claude no disco, o script troca as credenciais do processo por uma de mentira (`ANTHROPIC_AUTH_TOKEN`) apontada para um endereço local sem ninguém ouvindo: a CLI real lê o arquivo, redesenha a conversa no terminal e mantém o ID, porque nada é enviado ao modelo. O `cartoes.json` diz em `credencialClaude` qual credencial valeu. O que isso **não** prova: a retomada com um login de verdade do claude.ai. **Com o secret** o Claude roda na conta cujo token está nele; o script não envia prompt ao modelo, e o consumo desse run ainda não foi medido. Antes de guardar o artefato de um run com login, abra o `canvas.png` e confira que ele não mostra a identificação da conta.

**Secret `CLAUDE_CODE_OAUTH_TOKEN` (passo humano, uma vez):**
1. Num terminal com a conta de teste do Claude, rode `claude setup-token` e copie o token impresso (`sk-ant-oat...`).
2. No GitHub: Settings > Secrets and variables > Actions > New repository secret. Nome `CLAUDE_CODE_OAUTH_TOKEN`, valor o token.

**Decisão de 18/11/2026 (Felipe):** por ora **não há conta de teste nem secret**, para Claude, Codex ou Gemini. O E2E com o modelo real fica manual e fora do aceite automático; o que se prova sem credencial é a tela de login e os desfechos sem login (inclusive, com a credencial de mentira, a conversa no disco). Nenhuma conta pessoal serve, nem em teste local. O Codex só ganha credencial depois de existir cenário Codex no script. Se um dia houver secret, o dono é o Felipe, que cria o environment `retomada-e2e` (revisor: Felipe; branch restrita a `main`) e cadastra o secret **nele**, não no nível do repositório, porque quem tem push poderia rodar uma branch que lê o valor; o job passa a declarar esse environment antes do primeiro uso.

**Retomada com login de verdade (conferida à mão em 22/12/2026, v0.1.702, Windows, no PC
do Felipe, que liberou nesse dia os testes nele):** no app
publicado em perfil isolado, com o login do sistema e o modelo Haiku, fechar e reabrir retomou a
mesma conversa, sem seletor nem falha, e o modelo lembrou a palavra pedida antes. O job continua
sem conta; essa conferência não pede o secret.

Escolheu-se o token OAuth (e não `ANTHROPIC_API_KEY`) porque o Claude Code o lê da variável sem terminal e sem passar pelo onboarding de chave, e porque é a conta que a retomada de verdade usa. O app só repassa essa variável a cartões sem conta própria (`cli-account-profiles.cjs` a remove dos cartões de conta), e o E2E usa cartões sem conta.

### E2E do Linux instalado (instância única, GPU do AppImage, .desktop, launcher)

Workflow `.github/workflows/linux-instalado-e2e.yml`, **só manual** (`workflow_dispatch`, sem secret, sem publicar), em `ubuntu-24.04` com `libfuse2t64` e `xvfb`. Empacota AppImage e `.deb` x64 com `electron-builder --publish never` e roda `app/scripts/linux-instalado-e2e.cjs` com `XDG_CONFIG_HOME` isolado. Confere: o `.desktop` do `.deb` e o do AppImage com cada MimeType uma vez só; a segunda abertura do AppImage saindo com código 0 e deixando um processo principal só; e o relançamento de GPU (preferência Integrada com `DRI_PRIME` e `__NV_PRIME_RENDER_OFFLOAD` no ambiente): o processo novo nasce, fica sozinho, sobe sem essas variáveis e com `FELIXO_GPU_ENV_SANITIZED=1`, e apaga o `pendingRelaunch` do `gpu-preference.json`. O ambiente se lê no `.AppImage` reaberto (o Chromium do app relançado reescreve o título por cima do próprio bloco de ambiente, e o `/proc/<pid>/environ` dele vem sem as variáveis). Uma segunda passada abre o AppImage com `--appimage-extract-and-run` (sem FUSE) e confere `APPIMAGE_EXTRACT_AND_RUN` com a marca no processo novo, além de a pasta extraída continuar com todos os arquivos depois que o app antigo sai. Antes, um passo confere que o launcher (`get_missing_node_dependencies` e `node_modules_is_current`) não acusa nada depois do `npm ci`. Relatório e log saem no artefato `linux-instalado-e2e`.

O que o runner **não** prova: a placa de vídeo de verdade (não há GPU nem `prime-run`; o ambiente do `prime-run` é simulado por variáveis). O que pede um desktop foi conferido em 22/12/2026, fora deste workflow, numa VM Ubuntu 26.04 com XFCE e login automático dentro de um runner (KVM), com reinício de verdade: o `.fxcanvas` aberto pelo Thunar chega à janela que já existe; **Iniciar com o sistema** abre uma janela só depois do reinício, no `.deb` e no AppImage (o app não escreve `~/.cache/felixo-ai-core-autostart.log`); desligar com o app aberto não é lido como travamento; o terminal do app não herda `APPIMAGE_EXTRACT_AND_RUN`; e o campo Placa de vídeo abre, muda e salva só com Tab e Enter. Sem prova: GNOME, KDE e notebook com duas placas (Optimus).

### Smoke do artefato de release

Depois de `electron-builder --publish never`, o workflow instala ou extrai o
artefato real do sistema e executa `npm run release:smoke`. O smoke:

- abre o executável empacotado em modo de validação e cria uma sessão PTY real
  com `node-pty`;
- antes do PTY, abre o `dist/index.html` do pacote numa janela oculta e
  reprova qualquer violação da CSP (`rendererCsp` no relatório; ver "CSP do
  renderer" na ARQUITETURA). Sem os handlers de IPC, que o modo de validação
  não registra, o renderer chama o processo principal e falha: esses erros
  viram a contagem `ipcSemHandler`, em vez de lotar o diagnóstico;
- localiza o `npm-cli.js` em `resources/npm-runtime`, instala e atualiza uma CLI
  local de fixture sem rede e sem tocar no npm global da máquina;
- confere o PATH, os shims `node`/`npm`, permissões POSIX ou `.cmd` no Windows,
  prefixo privado e persistência entre processos;
- cancela e deixa expirar uma instalação e confere que nenhum processo do npm
  sobra; no controle negativo mata só o npm e exige que sobre órfão (ver o
  [checklist do instalador](../validation/CHECKLIST-INSTALADOR-ARVORE-DE-PROCESSOS.md));
- grava tamanho do artefato, tamanho/quantidade de arquivos do
  `npm-runtime`, startup do npm, tempos de primeira instalação/atualização,
  tempo até o app ficar pronto, resultado do PTY, versão do npm e diagnósticos
  nativos em
  `release/release-smoke-<plataforma>.json`.

O `startupMs` desse relatório vai do spawn do executável até o
`app.whenReady()` com o `userData` gravável. O modo de validação sai antes do
banco, das migrações, da cadeia de contas e da janela. Por isso ele mede o
Electron subindo no runner, não o início completo do app. No Ubuntu do GitHub
ele oscila muito: da v0.1.400 à v0.1.557 foi de 0,4 s a 17,2 s, com picos
antes e depois de qualquer mudança. Uma amostra alta isolada não é regressão:
compare a série, não um valor.

Nos três sistemas, o pacote leva o prebuild N-API que o próprio `node-pty`
publica (`prebuilds/<sistema>-<arquitetura>/`), sem recompilar
(`build.npmRebuild: false`), e o smoke acima continua sendo o gate do PTY
empacotado. Os smokes extras de `cmd.exe` e
de path longo rodam no job `windows-exploratory-smoke`, depois da publicação,
sobre o mesmo instalador já enviado à release, e não bloqueiam o release.

Para medir a árvore antes de empacotar, use a comparação offline entre a
política anterior e a atual:

```bash
cd app
npm run benchmark:npm-runtime:check -- \
  --iterations=3 --out=/tmp/felixo-npm-runtime.json
```

O CI repete o check em Linux, Windows e macOS. A fixture usa o binário do
Electron como Node, um prefixo descartável, lifecycle scripts, PATH e uma
fonte local; nenhuma CLI ou credencial da máquina é alterada. O relatório do
release confirma depois o tamanho da árvore que entrou no instalador real.

Para reproduzir no checkout, gere um artefato para o SO atual e rode:

```bash
cd app
npm run build
npx electron-builder --dir --publish never
npm run release:smoke -- --release-dir release --keep-temp
```

`--dir` empacota sem instalador e sem publicar: sai a pasta `release/win-unpacked`
(ou a equivalente do SO), que o smoke usa sozinho quando não há instalador em
`release/`. Não precisa de toolchain C++ para o `node-pty` (ver o parágrafo do prebuild acima).

A entrega de contexto é lida pelo caminho exato do comando instalado pelo smoke,
como na referência que o app entrega ao agente. Pelo nome nu, outro comando chamado
`felixo` no `PATH` responderia no lugar (o `PATH` da pessoa passa na frente do comando
do app) e o smoke reprovava por algo que não é do app. O relatório ainda exige que a
pasta do comando esteja no `PATH` dos terminais (`contextDelivery.commandOnPath`).

**Abrir o pacote à mão: confira `ELECTRON_RUN_AS_NODE`.** Com essa variável no
terminal, o executável do Electron vira um Node comum: o app empacotado encerra
sem janela, sem perfil e sem mensagem (o código dele nem é carregado, então não
há como avisar de dentro do app). `electron .` e `electron app.asar` param com um
aviso. Processos que rodam dentro de um executável do Electron como Node passam a
variável adiante. Antes de abrir o `.exe`, apague-a: `unset ELECTRON_RUN_AS_NODE`
(Git Bash, Linux, macOS) ou `Remove-Item Env:ELECTRON_RUN_AS_NODE` (PowerShell).
`npm start`, `npm run dev` e `felixo devtools launch` já a removem.

No Linux sem sessão gráfica, envolva o comando com `xvfb-run -a`. O workflow
executa essa validação na matriz dos três sistemas antes de permitir que a
pré-release seja promovida; o JSON do smoke sobe junto dos artefatos da
release para deixar o resultado auditável.

O build local deixa no `dist` só o que acabou de gerar. O plugin
`felixo-clean-build-output` (`scripts/build-output.cjs`) apaga, depois de
gravar, o que não é do bundle nem da `public`, e o build falha se algo
resistir. Isso existe porque, no Node 25, `fs.rmSync` volta sem erro e não
apaga nada num caminho com acento (um checkout em "Programação\…"): o
`emptyOutDir` do Vite deixava os chunks de todos os builds anteriores, e um
pacote local de 21/10/2026 levava 1282 assets, com 7 `index-*.js`. O
`bundle-npm-runtime` usa a mesma remoção (`removeTreeSync`), que confere se
apagou. Sem ela, o `cpSync` por cima de um arquivo que já existe falha no Node 25
com caminho acentuado (`The operation completed successfully`), por isso o bundle
apaga a cópia anterior antes de copiar. Nenhum script de `app/scripts` usa
`fs.rmSync`, e o lint barra o uso novo (os `*.test.cjs` ficam de fora): use
`removeTreeSync`, ou `await fs.promises.rm` quando a pasta pode ficar presa por
alguns segundos (o perfil de um app que acabou de fechar).

**Versão de Node.** O `.nvmrc` fixa o Node 24.22.3, o mesmo que vem dentro do
Electron 45.3.3, e o CI e o release usam `setup-node` 24.x. No `.nvmrc`, escreva a
versão completa, não `24` nem `24.x`: o `start_app.py` procura a pasta do
gerenciador de versões por esse nome e, sem achar, usa o Node do `PATH` ou o mais
novo instalado. Em 22/12/2026, no Windows com caminho acentuado, o empacotamento
completo (`vite build` e `electron-builder --dir -c.npmRebuild=false`, Electron
45.3.3) passou no Node 22.24.0, 24.22.3 e 25.3.0, com o `npm-runtime` e o
`node-pty` no pacote, e o release smoke passou nos três (na época, só sem outro
`felixo` no `PATH`); com a máquina carregada, o `electron-builder` sozinho levou de
8 a 27 min. O contorno que empacota com o Node embutido do Electron
(`ELECTRON_RUN_AS_NODE`, `noAsar`) não está validado: o pacote que ele gerou em
02/10/2026 saiu com código 1.

### Benchmark operacional de gerenciadores

Depois de gerar um unpacked (`npm run pack` ou `npx electron-builder
--publish never`), compare o `npm-runtime` que foi empacotado com alternativas
disponíveis no sistema:

```bash
cd app
npm run benchmark:package-managers:performance:check -- \
  --iterations=2 --agents=1,2,5,10 \
  --out=build/package-manager-alternatives.json
```

O runner `package-manager-operational-performance.cjs` mede instalação fria e
repetição quente em prefixos isolados, sem rede,
credenciais ou escrita global. O relatório JSON sanitizado separa npm-runtime,
pnpm, Yarn e Corepack por disponibilidade e modo de instalação; registra p50/p95
de tempo, RSS, CPU, I/O, processos e crescimento em disco, além da comparação
com npm e um ranking dentro dos budgets do check. A descoberta automática usa
`release/*/resources/npm-runtime` quando presente; caso contrário, identifica
que a execução veio do código-fonte. O CI guarda o relatório Linux no job de
dependências e o workflow de release repete o gate no artefato real dos três
sistemas operacionais.

`--managers=` restringe a medição aos ids pedidos (`npm-runtime`, `pnpm`,
`yarn-classic`, `corepack`); os demais nem são procurados no PATH e aparecem no
JSON como indisponíveis com `availabilityReason: "not-selected"`. Como o
`npm-runtime` é a linha de base do gate, `--check` sem ele na lista é recusado
antes de qualquer instalação.

## Textos da interface

O app fala português e inglês. Nenhum texto de tela mora no componente:

- **Telas:** `t('area.assunto')`, do `useI18n()`, ou `translate()` fora do React. As frases ficam em
  `app/src/features/i18n/areas/<área>.ts`, com o português e o inglês juntos; sem o inglês, o TypeScript reprova.
- **Processo principal:** `appText('português', 'English')`, de `electron/core/app-locale.cjs`.
- **Catálogo de MCPs:** o inglês mora no próprio JSON, em `felixo.en`.
- **Chame na hora de mostrar.** Um `translate()` numa constante do arquivo congela o idioma da abertura, e o lint
  reprova (`felixo/sem-texto-congelado`). Na tela, use o `t` do `useI18n()`: é ele que redesenha quando o idioma troca.
- **Ficam em português:** o que vai para o agente ou para o terminal, o que é gravado, o que o código compara e os logs.

O lint reprova texto fixo novo (`felixo/sem-texto-fixo`, em `app/eslint-texto-fixo.js`). Marca ou termo igual nos dois
idiomas entra na lista da regra. Teste que procura uma frase no código-fonte usa `codigoComTextos`
(`features/shared/test-support/`), que põe o português no lugar de `t('chave')`.

## Testes

Os testes são divididos entre backend Electron, renderer e launcher Python:

```bash
cd app
npm test
npm run test:native
npm run test:frontend
```

`npm test` descobre os `*.test.cjs` unitários de `electron/` e `scripts/` com um
runner Node portável; as integrações `*.integration.test.cjs` são executadas
por `npm run test:native`, que passa a lista delas ao mesmo runner, uma de cada
vez. Integração nova entra nessa lista, no `package.json`.

Antes dos testes, o `pretest` (`scripts/preparar-node-pty.cjs`) só recompila o
`node-pty` se o binário nativo não carregar. Num worktree cujo `app/node_modules` é
um link (junction ou symlink) para o de outro checkout, ele nunca recompila: o npm
trataria o pacote como link e rodaria também o `prepare` dele, que regrava o `lib`
publicado para todos que usam a pasta. Se o binário não carregar ali, o `npm test`
para e pede `npm run rebuild:node` no checkout dono do `node_modules`; não rode esse
comando nem `npm rebuild` dentro do worktree ligado.

Em nenhum dos dois comandos um teste fica preso em silêncio. Cada arquivo tem 5 minutos
(`scripts/test-support/prazo-por-arquivo.cjs`): estourado o prazo, a saída diz
`[test] prazo de 300 s estourado em <arquivo>`, os testes em andamento (ou que
algo ficou ligado depois deles) e a CPU gasta pelo processo: perto de zero é
espera, perto do prazo é laço. O processo do arquivo e os descendentes são
encerrados. A suíte inteira tem 12 minutos; estourados, a saída lista os arquivos
ainda vivos, há quanto tempo e com quanta CPU, e encerra a árvore toda.

Parado não sai como teste que falhou: o código de saída é **124** (o de falha
continua 1), e os avisos de prazo por arquivo se repetem no fim do log. Para
mudar os prazos numa execução: `FELIXO_TEST_FILE_TIMEOUT_MS` e
`FELIXO_TEST_TOTAL_TIMEOUT_MS`. Nada disso vale para um `node --test` chamado
direto. Antes de encerrar à mão uma suíte parada, anote a linha de comando dos
filhos do `node --test`: matar a árvore já deixou o binário do Electron truncado
(`spawn EFTYPE`; `node node_modules/electron/install.js` recupera).

Antes de checar algo assíncrono, espere a condição com
`scripts/test-support/esperar-ate.cjs`, não um tempo fixo: numa máquina carregada o
tempo acaba antes do trabalho. Espera fixa só para provar que algo **não**
aconteceu. Pid que um processo filho grava em arquivo se lê com `esperarPid`, do
mesmo módulo: o arquivo existe vazio antes do número, vira 0, e o pid 0 parece
sempre vivo.

O runner roda a suíte com `TEMP`/`TMP`/`TMPDIR` apontando para uma pasta própria
(`felixo-testes-<pid>-…`, em `scripts/test-support/temporario-dos-testes.cjs`) e a
apaga no fim, para a suíte não deixar `felixo-*` no temporário do sistema.
Ao terminar, ele imprime quantas entradas sobraram lá dentro e as maiores origens:
com os arquivos isolados, o esperado é não sobrar nada. Uma execução interrompida
deixa a pasta, e a próxima apaga as de pids que já não existem. Rodar um arquivo
direto (`node --test arquivo.test.cjs`) também fica isolado: cada `*.test.cjs` que mexe
em temporário começa com `require('…/test-support/pasta-do-teste.cjs')`, que troca
`TEMP`/`TMP`/`TMPDIR` do processo por uma pasta própria e a apaga ao sair. Teste novo
que cria pasta temporária deve começar com essa linha, e o `pasta-do-teste.test.cjs`
reprova quem esquecer. Não aponte o `TEMP` do runner para um caminho com espaço: os
shims `.cmd` dos testes de instalação não rodam (o nome curto do Windows, com `~1` no
lugar do nome da pasta do usuário, serve).

Teste que roda o git de verdade carrega, logo depois desse `require`,
`scripts/test-support/git-de-teste.cjs`: o git deixa de ler a configuração do sistema e a da
pessoa (CRLF, filtros, contas) e não dispara manutenção em segundo plano no repositório que o
teste ainda usa. Hoje os de `fetch-all/` (`repo-analyzer` e `sync-planner`) o usam.

Smoke ou benchmark fora da suíte não troca o `TEMP`, para não mudar o ambiente do app que
abre: cada pasta que ele cria passa por `apagarAoSair`
(`scripts/test-support/apagar-ao-sair.cjs`) ou é apagada num `finally`. A bancada de bundle
é a exceção: o Chromium grava o perfil ao encerrar, e um processo solto o apaga depois.

As pastas antigas que já acumularam (34 mil em 22/12/2026) saem com
`node scripts/limpar-temporarios.cjs`, em `app/`. Sem opção, ele só lista e conta por
prefixo; com `--apagar`, remove e a saída vira o log (`> limpeza.log`). Entram só pastas
com nome de `mkdtemp` e sem mudança há mais de 24 horas: as de nome fixo do app, os
arquivos soltos e os nomes feitos à mão ficam, e pasta em uso no Windows fica inteira.

No Git Bash, `SSH_ASKPASS` vem definido (`/ucrt64/bin/git-askpass.exe`) e `DISPLAY` vale
`needs-to-be-defined`. O Git sem clique do System Design (`gitEnvironment` em
`electron/core/git-failure.cjs`) já esvazia `GIT_ASKPASS` e não abre mais a janela de senha:
`system-design-service.test.cjs` passa em segundos também no Git Bash. Se outro teste ou
ferramenta abrir um `git-askpass`, rode com `SSH_ASKPASS= DISPLAY= npm test`.

Rodar a suíte num terminal do próprio Felixo, como faz um agente no canvas, não muda o
resultado. Esse terminal traz variáveis que outro terminal não traz:

- o terminal de conta traz o `CODEX_HOME` ou o `CLAUDE_CONFIG_DIR` do perfil (no Gemini, o `HOME`);
- a rolagem clássica traz `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`;
- o Login do sistema traz as chaves de API.

Nenhum teste lê esses valores do processo sem fixá-los antes. Isso foi medido em 13/11/2026
com cada um desses ambientes, com stdin aberto e com cópias do teste do Openia rodando em
paralelo. Um teste novo que dependa de uma dessas variáveis deve defini-la e restaurá-la, ou
passar o `env` explícito; não deve contar com o valor herdado.

O CI cobra essa regra: no Linux x64, o `Validate` repete o `npm test` com `CODEX_HOME` e
`CLAUDE_CONFIG_DIR` apontando para pastas vazias e `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`
(passo `Test (ambiente de um terminal de conta)`). O `HOME` do Gemini e as chaves de API
ficam fora dessa passada.

Essa lista inclui `pty-kill.integration.test.cjs`, que abre PTYs reais e reprova se o
`kill()` deixar `AttachConsole failed` no stderr ou demorar a sair, se o processo não sair
com a `conpty.dll` aberta, ou se várias PTYs terminando juntas derrubarem o processo (era o
que acontecia no `node-pty` 1.1.0). O que o app ainda corrige no Windows está em
`app/electron/services/node-pty-windows-kill.cjs`. Para medir o encerramento com a
`conpty.dll`, com e sem a correção: `npm run repro:pty-kill -- --dll --sozinha --runs 5`; para contar
quedas em fechamentos em lote: `npm run repro:pty-kill -- --sessoes 20 --lotes 100`.

A lista também inclui `pty-saida-final.integration.test.cjs`: um processo que termina com o
PTY pausado pelo controle de fluxo tem de entregar até a última linha (no Linux e no macOS o
`node-pty` fechava o socket 200 ms depois do fim; a correção está em
`app/electron/services/node-pty-unix-exit.cjs`). Para repetir com alguns MB, contra o
`node-pty` cru: `npm run repro:pty-saida -- --runs 50` (workflow `pty-saida-final.yml`, em
`ubuntu-latest` e `macos-latest`).

Convenção de arquivos: `*.test.cjs` no mesmo diretório do módulo.

### O que cada teste de CLI toca de verdade

"Integração" no nome do arquivo não quer dizer "CLI de verdade". Para o painel de Limites e as
contas, o que cada camada executa:

| Camada | Exemplo | Processo | CLI do fornecedor | Rede e credencial | Quando roda |
| --- | --- | --- | --- | --- | --- |
| Unitário com comando falso | `agent-usage-service.test.cjs`, `agent-usage-service-load.test.cjs`, `agent-usage-secrets.test.cjs` | nenhum (`runCommand` e consultas injetados) | não | não | `npm test`, CI |
| Nativo com fixture | `claude-usage-query.integration.test.cjs` | processo de verdade (no Windows, o `.cmd` achado pelo PATH) rodando um script chamado `claude` | **não**: o script só imita a pergunta de confiança e a resposta de `-p /usage` | não | `npm run test:native`, CI nos 4 SOs |
| Bancada com processos | `npm run benchmark:agent-usage -- --mode=spawn` | CLI falsa em Node, lançada pelo `runBufferedCommand` do app | não | não | sob demanda; `:check` reprova acima dos tetos |
| Smoke real controlado | `npm run benchmark:agent-usage -- --mode=real` | `claude auth status --json` e `codex login status` de verdade, em perfil temporário **vazio** | **sim** | nenhuma credencial: sem login, a consulta ao vivo não roda | só com `FELIXO_USAGE_REAL_CLI=1`; recusa com `CI` definido, com mais de 12 contas ou com menos de 1 GB de RAM livre |
| Renovação do token do Codex | `node scripts/validar-renovacao-codex.cjs` (com o `codex` no PATH; repetir quando a CLI mudar de versão) | `codex app-server` e `codex exec` de verdade contra um servidor local | **sim** | credencial falsa; nada sai da máquina. Com `--perfil <pasta>`, uma conta de **teste** logada, para medir o tempo real | sob demanda |

Nenhum teste automático fala com a CLI real do fornecedor logada: isso exigiria credencial
pessoal e gastaria cota. A consulta ao vivo de uma conta logada (`get_usage`, ou
`claude -p /usage` na CLI antiga) só é coberta pela fixture; em 22/12/2026, à mão, o
`get_usage` respondeu em 3 a 6 s na 2.1.356 (até 26 s com o PC lotado).

### Validar o ditado por voz

Três roteiros dirigem o app de ponta a ponta com o servidor local
(`scripts/servidor-transcricao-local.py`) e nenhuma chave de verdade. Não rodam
na CI: o cabeçalho de cada um diz o preparo. Os passos de tela comuns ficam em
`scripts/ditado-na-tela.cjs`.

| Roteiro | O que dirige | Microfone |
| --- | --- | --- |
| `validar-ditado-linux.cjs` | fonte, por `felixo devtools` | virtual (PipeWire); a fase `fisico` usa o real |
| `validar-ditado-windows.cjs` | fonte, por `felixo devtools` | arquivo WAV; a fase `sistema` usa o do Windows |
| `validar-ditado-macos.cjs` | o `.app` empacotado, aberto pelo LaunchServices | virtual (BlackHole) |

O do Mac zera a permissão de microfone do app e clica no diálogo do macOS e nos
Ajustes do Sistema: rode só em máquina descartável. No GitHub, um runner
`macos-latest` serve; o `python3` de lá pode ser novo demais para o PyAV, então
crie a venv com o 3.13.

### Typecheck e cache incremental

`tsconfig.app.json` e `tsconfig.node.json` mantêm o typecheck completo, mas
declaram `incremental: true` e gravam os diagnósticos em
`node_modules/.tmp/tsconfig.*.tsbuildinfo`. O build oficial usa `npm run
typecheck`, que chama `tsc -b` e permite ao build mode pular um projeto quando
nenhuma entrada mudou. Isso é diferente de `noCheck`: erros de tipo continuam
sendo diagnosticados em toda entrada alterada e o CI segue falhando em erro.

Para uma auditoria limpa, sem confiar no cache:

```bash
cd app
npm run typecheck:full
```

Para reproduzir a medição de tempo e memória:

```bash
cd app
npm run benchmark:typecheck:check -- --out=/tmp/felixo-typecheck.json
```

O relatório separa cinco execuções frias de cinco sem mudanças, exibe p50/p95
de tempo e RSS e valida que os dois projetos retornaram código zero. A bancada
move apenas os caches que ela mesma controla para `/tmp`; ela não remove código
nem altera o escopo dos tsconfigs.

**TypeScript 7 e a API do 6, lado a lado.** Desde 25/09/2026 o `tsc` é o
TypeScript 7 (compilador nativo), instalado pelo alias `@typescript/native`; o
pacote `typescript` do app é o
`@typescript/typescript6`, que reexporta a API do TypeScript 6 para o
typescript-eslint (que ainda exige `typescript` < 6.1) e expõe o compilador
antigo como `tsc6`. O motivo e os números estão no
[README](../../README.md#typescript-7-lado-a-lado-com-a-api-do-6).

- `npx tsc -v` deve imprimir `Version 7.x`, e
  `node -p "require('typescript').version"`, `6.0.x`. O teste
  `scripts/typescript-toolchain.test.cjs` (roda no `npm test`) confere o alvo de
  `node_modules/.bin/tsc` (link no POSIX, shim `.cmd` no Windows), executa
  `npm exec -- tsc -v` e confere a API resolvida pelo typescript-eslint.
- Se `npx tsc -v` mostrar 6.x, o conflito de bin entre o 7 e o
  `@typescript/old` foi resolvido a favor do 6. O conserto leve é
  `npm rebuild --ignore-scripts`; o `npm ci` também resolve. Isso vale para o npm
  10 e o 11. O gatilho conhecido é um `npm install` ou `npm update` incremental
  que troque só a versão do `@typescript/old` (por exemplo, um 6.0.x novo). O npm
  retira os links pelo NOME do bin (`tsc`), e não por quem é o dono do link, e
  depois religa só o pacote alterado, que é o 6. A revisão de 25/09/2026
  reproduziu isso no POSIX e no shim do Windows. O `npm test` pega a troca com a
  mensagem "o bin tsc pertence a typescript@6.x", e a CI não é afetada, porque
  usa `npm ci` limpo. Yarn Berry e Bun resolvem esse conflito de outro jeito
  (microsoft/typescript-go#4567) e não são suportados.
- Para comparar os dois compiladores no mesmo código, `npx tsc6 -b --force`
  roda o TypeScript 6.0.3 e `npx tsc -b --force`, o 7.
- `node_modules/.bin/tsserver` continua sendo o do TypeScript 6
  (`@typescript/old`); o pacote `typescript` de compatibilidade não traz
  `lib/tsserver.js`.
- O cache `node_modules/.tmp/*.tsbuildinfo` gravado pelo 6 não é reaproveitado
  pelo 7: o build mode informa "output for it was generated with version
  '6.0.3' that differs with current version '7.0.2'" e refaz os dois projetos, então um
  cache antigo restaurado pela CI não produz falso verde.
- A bancada de typecheck mede o `tsc` do 7. No Windows, e em Node sem
  `process.execve` (anterior a 22.15), o lançador do 7 roda o executável nativo
  como processo filho; nesses casos o RSS sai `null` em vez de medir o
  lançador. No Linux e no macOS o lançador vira o compilador no mesmo PID
  (`execve`), e as amostras de antes da troca, quando o PID ainda é o Node, são
  descartadas. Sem esse filtro, o RSS do incremental oscilava entre 11.712 e
  35.328 KB. Com ele, ficou entre 17.160 e 19.677 KB (medido em 25/09/2026).

O comando de integração de PTY deve ser executado no sistema que se quer
validar: Linux usa o launch direto, macOS o shell de login e Windows o
`cmd.exe` com ConPTY. As fixtures não usam credenciais nem rede e falham com
diagnóstico explícito quando o shell ou `node-pty` não é compatível; não se
deve transformar essa cobertura em `skip` por plataforma. O runner usa
concorrência 1 para manter uma única fixture nativa ativa por vez; isso evita
disputa artificial entre handles ConPTY sem reduzir a cobertura dos três SOs.

Exemplos:
- `cli-detector.cjs` → `cli-detector.test.cjs`
- `platform/index.cjs` → `platform/index.test.cjs` (regras de shell dos adaptadores de plataforma)

Para o launcher, rode na raiz do repositório:

```bash
python3 -m unittest discover -s tests -t .
```

### Conferir no app rodando

Teste verde não é a mesma coisa que funcionar na tela. Para abrir o app de
verdade e interagir com ele em segundo plano, use o CLI `felixo devtools`, que
qualquer agente consegue chamar:

```bash
cd app
felixo devtools launch
felixo devtools screenshot --out ../tmp/felixo.png
felixo devtools click-text Agente
felixo devtools quit
```

Ele usa CDP em uma instância Electron destacada, com `userData` temporário e
janela invisível por padrão. Os logs ficam nesse perfil (`<perfil>/logs`), também
no macOS, sem tocar no `~/Library/Logs` do app em uso. `--real-profile` é
excepcional e recusa iniciar se o perfil aparentar já estar em uso. O CLI expõe
`buttons`, `text`, `click`,
`type`, `press`, `eval` e `main` em chamadas curtas; `screenshot` usa a captura
nativa do Electron para funcionar também quando a janela oculta não pinta pelo
GPU no Windows. A janela da automação também não é estrangulada
(`backgroundThrottling: false`): aberta com `--visible` e depois escondida, ela
segue desenhando e o `page.screenshot` de um script por CDP responde, em vez de
esperar um quadro até estourar os 30 s. Minimizada é outra coisa: o Windows
entrega um quadro a cada vários segundos e, se o viewport mudar, a captura ainda
pode estourar. Antes de capturar, rode
`felixo devtools main "mainWindow.showInactive()"`, que a traz de volta sem pegar
o foco (o smoke faz isso sozinho). Em CI Linux
sem display, Xvfb continua sendo o fallback do ambiente. A skill `rodar-app`, que cada pessoa mantém na própria máquina (fora do repositório),
aponta para esse fluxo e preserva o driver legado somente para casos de teclado
ou clipboard físico que CDP não representa.

Para conferir o que o app faz depois de uma queda, mate o processo da sessão (o `pid`
de `felixo devtools status`) e rode `felixo devtools launch --reuse-profile`: ele
reabre o mesmo perfil isolado. Sem a opção, o `launch` apaga o perfil da sessão
encerrada e começa do zero.

O `launch` não baixa nem reinstala o Electron, porque o `node_modules` pode estar em
uso por outra worktree. Sem o binário (um `npm ci` recém-feito não o traz) ele falha
na hora e pede `npx --no install-electron` em `app/`. A saída do Electron é sempre
gravada em `<temp>/felixo-ai-core-devtools/<hash do caminho de app/>/electron.log`,
só do último launch; `FELIXO_DEVTOOLS_DEBUG_LOG` troca o arquivo e passa a acumular.

O Vite tem 180 s para responder (`FELIXO_DEVTOOLS_VITE_TIMEOUT_MS` troca), porque com a
máquina carregada ele já levou mais de 120 s. Se morrer antes disso, o `launch` falha na
hora. Qualquer `launch` que falha encerra o Vite que ele mesmo subiu, para não sobrar
servidor órfão.

Dicas que valem para qualquer verificação com `felixo devtools`:

- **CLIs falsas.** `FELIXO_CLI_PATHS=<pasta> felixo devtools launch` põe uma pasta
  na frente do `PATH` do app. Uma `claude` ou `openia` falsa ali, que siga o contrato
  real, deixa criar agentes ou gerar imagem sem abrir a CLI de verdade nem gastar
  créditos.
- **Shell em vez de agente.** "Criar → Agente" abre a última escolha salva, que por
  padrão é a CLI Claude, mesmo no perfil isolado. Para abrir um shell local, grave
  antes `localStorage['felixo:last-agent-launch-preferences'] =
  '{"agentValue":"__shell__"}'` e recarregue.
- **Estados raros.** O processo principal pode emitir eventos pelo
  `felixo devtools main`. Por exemplo, o aviso de falha da instalação das CLIs, que
  só aparece no app instalado:
  `mainWindow.webContents.send('clis:setup-status', { state: 'error', … })`.
- **Painel que fecha sozinho ou não abre.** Grave
  `localStorage['felixo:superficies'] = '1'` (nas Ferramentas de desenvolvedor do
  menu **Exibir**, ou pelo `eval`) e abra de novo o painel ou a gaveta: a chave é
  lida quando a superfície monta. O **QA Logger** passa a mostrar, no escopo
  `canvas-surface`, `open-request`, `close` (com a duração da saída), `cancel`,
  `closed` e `dispose`, só com a chave da superfície (`git`, `terminal-drawer`).
  Um `dispose` sem `closed` antes é uma superfície desmontada sem passar pelo
  próprio fechamento. No dev, o StrictMode soma um `dispose` a cada montagem.
  `localStorage.removeItem('felixo:superficies')` desliga.
- **Diálogos.** `window.confirm` trava o renderer. Troque-o por uma função no `eval`
  antes de clicar num botão que confirma. O seletor nativo de pastas no Linux pode
  ser dirigido num Xvfb próprio, sem DBus (`DBUS_SESSION_BUS_ADDRESS=disabled:`,
  `GTK_USE_PORTAL=0`), com `xdotool`.
- **Capturas.** A captura da janela invisível pode devolver o quadro anterior.
  Espere dois `requestAnimationFrame` ou descarte a primeira captura.
- **IPC longo.** `click` e `press` que disparam um IPC demorado só retornam
  quando ele resolve, mesmo com o app respondendo. Nesse caso, rode o comando em
  segundo plano.
- **Tutorial do canvas.** Todo perfil isolado é um primeiro boot, mas na instância
  de automação o tutorial não abre nem grava nada sozinho: a decisão fica em
  `data-felixo-onboarding-decisao` (`suprimido:abriria-inicial`). Para ver o primeiro
  uso de verdade, rode `FELIXO_DEVTOOLS_ONBOARDING=1 felixo devtools launch --visible`
  (o CLI repassa o ambiente). Com `FELIXO_DEVTOOLS_HARDWARE_NOTICES=1` junto, a
  sugestão do Modo Performance aparece ao lado do tour em máquina com até 4 CPUs.
  Estados se semeiam pela própria ponte:
  `felixo devtools eval "window.felixo.onboarding.read()"` e
  `window.felixo.onboarding.write({ expectedRevision, value })`.
  `sessionStorage['felixo:onboarding:falha'] = 'render'` força uma falha de render do
  tutorial (só nesta instância) para conferir que o canvas continua de pé.
- **Sonda IPC.** `felixo devtools main "ipcProbe.snapshot()"` devolve quantas vezes
  cada canal IPC foi invocado desde o boot. Duas fotos antes e depois de uma ação
  mostram se ela chamou PTY, CLI ou rede.

### Gate visual do canvas (smoke)

`npm run test:canvas-smoke` (`app/scripts/canvas-smoke.cjs`) abre o app de
verdade numa sessão `felixo devtools` isolada e confere a tela por CDP. Ele é
um check de PR quando o app muda: roda nos dois jobs `Canvas smoke (ubuntu-latest, N de 2)`,
em paralelo aos testes. No Windows e no macOS ele roda uma vez por dia, no
workflow `Nightly`. Nenhuma credencial entra, e nenhuma CLI real fora o Claude
Code da sessão K, que fala só com uma API falsa em 127.0.0.1: o renderer
usa o PTY falso (`FELIXO_DEVTOOLS_MOCK_PTY=1`) ou o processo principal usa a
CLI roteirizada (`FELIXO_DEVTOOLS_FAKE_CLI_PTY=1`, que também toca as gravações
reais de CLI com `__felixo_smoke_gravacao_<nome>__`).

| Sessão | Arquivo | O que prova |
| --- | --- | --- |
| A | `canvas-smoke.cjs` | montagem; topbar, sidebar e canvas visíveis; Tab; foco ao abrir ferramenta; fixture com todos os tipos de bloco; oclusão; auditoria de acessibilidade; interações (arrasto, conexão, gaveta, notificações, URL inválida); reload sem duplicar (reidratação); painel nos dois eixos; viewport mínimo 375×667; zoom; matriz tema × viewport × DPR × Modo Performance, com sobreposição e saída da janela da moldura; vários agentes (4 terminais, 2 temas × 2 tamanhos, movimento reduzido); painéis, menu e diálogo abertos em 320 e 1280 px; fonte 137,5 %, movimento reduzido e locale; tutorial SA0–SA10 |
| B | `canvas-smoke-onboarding.cjs` | tutorial no primeiro uso real |
| C | `canvas-smoke-contas.cjs` | cadeia de contas; "out of extra usage · resets" num bloco Claude propõe troca por limite, não por cobrança; conta Openia com saldo zero e devedor fora da cadeia (aba e diálogo de troca) e de volta depois da recarga, com o saldo de um OpenRouter falso em 127.0.0.1 (`FELIXO_DEVTOOLS_OPENROUTER_URL`) e chave inventada; pulado no Linux sem chaveiro |
| D | `canvas-smoke-links.cjs` | escolha de destino dos links |
| E | `canvas-smoke-prompts.cjs` | caminhos de prompt |
| F | `canvas-smoke-leitura.cjs` | Leitura do terminal e `felixo canvas ler` entre agentes |
| G | `canvas-smoke-notion.cjs` | painel "Tarefas Notion" com handlers IPC falsos (sem rede e sem token): botão "Uma por repositório" (confirm, mensagem, repetição), chip "Sem <propriedade>" do editor de visualização e a aba criada com ele, concluídas só depois de editar a aba para "Todos os estados", troca do filtro pelo lápis, exclusão da aba (`confirm` recusado e aceito), seletor "Repositório das tarefas", o botão ausente quando o Painel agrupa por uma ligação, e a volta à vista sem nenhum pedido novo ao Notion. Os dados ficam em `canvas-smoke-notion-fixture.cjs` |
| K | `canvas-smoke-imagem.cjs` | popover "Gerar imagem" com o Openia roteirizado (`FELIXO_DEVTOOLS_FAKE_OPENIA=1`, só na instância de automação; sem OpenRouter e sem Openia real; a marca `[lento]`, `[saldo]` ou `[antigo]` na descrição escolhe o desfecho): Tentar de novo do catálogo, confirmação de custo (Voltar, Confirmar e gerar, "Não perguntar de novo", Voltar a perguntar), exatamente um bloco por geração, Cancelar sem bloco, alerta no gatilho com o popover fechado, falta de créditos e Atualizar o Openia. Em seguida, os oito controles de imagem do bloco Arquivo, num PNG da pasta de imagens geradas: zoom −, redefinir e +, Duplicar, Remover temporário (some do canvas e do disco, a duplicata fica) e, com `FELIXO_DEVTOOLS_SAVE_FILE` no lugar dos diálogos, Salvar cópia e Reparar referência; `FELIXO_DEVTOOLS_SHELL_OPEN=falha` prova Abrir no sistema pela mensagem de falha, sem abrir programa. Depois, imagem no bloco do Claude por chave: colar, soltar, resposta, miniaturas ao reabrir e `/resume`, com chave inventada e API falsa em 127.0.0.1 (endereço no `settings.json` da pasta da conta); pulado sem o Claude Code no PATH ou no Linux sem chaveiro. Por fim, o tema claro (`canvas-smoke-tema-claro.cjs`, roda sem CLI): o bloco do Claude por chave com todo tipo de item e o visualizador de imagem do chat, reprovando texto abaixo do contraste AA e superfície quase preta; a mesma medida roda na passagem de agente (A) e na troca de conta (C) |
| L | `canvas-smoke-janelas.cjs` | janelas destacadas no app de verdade: o terminal vai para uma janela, recebe digitação e volta pelo X, pelo botão da gaveta, pelo botão da janela e com a gaveta fechada; com o `requestAnimationFrame` da principal preso (o mesmo efeito de minimizada) a janela continua desenhando; o menu de link abre na janela do terminal; a interface recarrega com o terminal e uma Página Web destacados e as duas reabrem com o conteúdo; por fim a Página Web vai para uma janela e volta com o histórico, a rolagem e o campo preenchido (o passo espera 6 s: página escondida grava o estado com 5 s de atraso). Cada digitação exige o eco com o histórico inteiro, o que reprova um `pty:kill` |
| R | `canvas-smoke-recuperacao.cjs` | safe mode depois de o app ser encerrado por fora (`taskkill /F` no Windows, `SIGKILL` no Linux e no macOS), no perfil isolado da sessão: Modo Performance ligado, aviso e bloco preservado; fechar a janela normalmente não repete o aviso; o modo desligado em Configurações continua desligado na abertura seguinte. Falta de memória (OOM) real não é ensaiada |
| M | `canvas-smoke-retomada.cjs` | retomada de um workflow depois de uma queda: seis agentes ligados em fluxo na CLI roteirizada, o app morto sem aviso no meio do trabalho e reaberto no mesmo perfil (`devtools launch --reuse-profile`); o aviso "Workflow interrompido" na ordem das ligações, **Retomar workflow** entregando o pedido 4 por vez, **Agora não** apagando os pontos sem enviar nada e a volta do chat sem aviso |
| N | `canvas-smoke-gaveta.cjs` | envio em massa: a mesma mensagem com dois de quatro agentes marcados chega só aos dois, com um `pty:write` para cada um; depois a gaveta dividida com 2 e 4 painéis: foco, zoom e fechar painel; por fim, o cartão arrastado para fora da vista é desmontado com a gaveta aberta e recebe o foco de volta ao fechar. Em seguida, `canvas-smoke-vista.cjs`: com pan e zoom feitos pelo mouse, a vista não se move sozinha ao abrir painéis, sidebar, lista e gaveta, com saída e aviso chegando e na volta do Chat |
| O | `canvas-smoke-conversas.cjs` | a lista de **Escolher outra conversa…** no cartão e na gaveta, nos dois temas, com histórico de mentira do Codex: grupos, confirmação de outra pasta, retomada pelo ID, legibilidade e foco do teclado |
| P | `canvas-smoke-dialogos.cjs` | terminal e diálogos de agente sobre a CLI roteirizada: Histórico arquivado com mais de 512 KB até "Carregar mais" desabilitar e o foco de volta no xterm vivo (`__felixo_smoke_volume__`); passagem de responsabilidade até o bloco e o PTY novos; prévia da cadeia descartada ao fechar o Handoff, trocar de agente, "Remover da fila" e "Esvaziar fila", e "Iniciar" com item da cadeia; segundo horário da espera, com uma leitura falsa do Codex gravada na pasta isolada da conta; "Cancelar a continuação automática" com um só Esc no PTY (`__felixo_smoke_continua_sozinho__`); e a faixa "Tratar como limite?", cuja detecção entra pelo `devtools:main-eval` (`accountChainDetect`), porque nenhuma frase de CLI no terminal é ambígua |
| Q | `canvas-smoke-contas.cjs` | troca de conta antecipada por limiar de uso, com a medição do rollout do Codex e da status line do Claude |
| S | `canvas-smoke-atalhos.cjs` | pular entre agentes pelo teclado com 12 agentes na CLI roteirizada: Alt+1..9 e Alt+Q (selos, Esc e os números de dois dígitos) abrem o #N com o foco no terminal, e Alt+N vai a quem falhou, depois a quem pede resposta, depois a quem terminou, até "Ninguém esperando você" |

**O que reprova (regressão objetiva).** A comparação é estrutural, não pixel
a pixel (decisão de 01/10/2026): fontes e renderização mudam de um sistema
para outro, e as capturas ficam como evidência, não como referência.

- Elemento obrigatório ausente ou com tamanho zero.
- Sobreposição proibida: bloco do fixture coberto pela interface, agentes um
  sobre o outro, menu ou diálogo fora da janela.
- Rolagem horizontal da página em qualquer tamanho da matriz.
- Geometria instável: depois de assentar, um elemento que anda mais de
  0,5 px CSS entre quadros (`DEFAULT_JITTER_THRESHOLD`, `canvas-smoke-visual.cjs`).
- Foco no lugar errado ao abrir ou fechar (Tab, Esc devolvendo o foco).
- Prazo: o canvas monta em até 45 s (Linux e Windows) ou 20 s (macOS); uma
  reação da interface em até 5 s (20 s no Windows).

**Matriz visual (`canvas-smoke-matriz.cjs`).** A `checarMatrizVisual` roda os
casos de `buildMatrixCases`. No PR (`pr`) são 16: os 2 temas × 7 viewports
(320 a 3840 px, DPR 1 e 2), mais o Modo Performance ligado em 320 e 1280 px.
A noturna (`nightly.yml`, `FELIXO_SMOKE_MATRIZ=completa`) roda 44: os 2 temas ×
11 viewports (inclui DPR 1,25 e 1,5) × Modo Performance ligado e desligado. Em
cada caso, as superfícies da moldura (`MATRIX_SURFACES`: topbar, sidebar,
statusbar, pílula de zoom, Mini Map, lista Elementos ou puck) precisam estar na
janela e não se cobrir mais que `OVERLAP_THRESHOLD_CSS_PX` (1 px) nos dois
eixos. Depois, cada caso com o Modo Performance é comparado ao mesmo caso sem
ele: só o Mini Map pode sumir, nenhum bloco do fixture e nenhuma outra superfície.
Uma sobreposição intencional, ou um defeito conhecido, entra em
`ALLOWED_OVERLAPS`/`ALLOWED_OUTSIDE` com o motivo, a condição (`when`) e a task
(o `canvas-smoke-matriz.test.cjs` exige o motivo e o UUID da task). A falha lista
todos os problemas, cada um com o caso (`dark-320x720-dpr2-performance`), o par e
os retângulos. A ordem dos casos é fixa e a medida é geométrica, então duas
execuções do mesmo commit comparam a mesma coisa.

**Ferramenta, bloco ou botão novo.** Além do inventário do canvas (abaixo),
o gate espera:

1. Painel, menu ou diálogo novo entra em `checarElementosAbertosEmViewportsCriticos`
   (320 e 1280 px): abrir, ficar dentro da janela, foco dentro, Esc devolvendo
   o foco.
2. Fluxo com estado próprio (terminal, conta, link) ganha uma sessão no padrão
   `canvas-smoke-<tema>.cjs` (`criarSessaoDe…({ page, checarMontagem, timeoutMs }).executar()`)
   e uma entrada em `SESSIONS`, com a letra, o nome da captura de falha
   (`canvas-smoke-failure-<tema>`) e as variáveis da instância.
3. Espere uma condição (`esperarAte`, `page.waitForFunction`), nunca um tempo
   fixo: os runners têm velocidades muito diferentes.
4. Nada de CLI real nem conta: PTY falso, CLI roteirizada ou gravação.

**Repetição e instabilidade.** Cada sessão tem até 3 tentativas (a primeira e
mais 2 repetições), qualquer que seja a falha (decisão de 01/10/2026). Cada
tentativa começa do zero, num perfil novo. Uma sessão que só passa na
repetição sai como **instável**: ⚠️ no resumo da run e `instavel: true` no
relatório. Se a mesma sessão aparecer instável de novo, abra uma task com o
relatório das runs. `FELIXO_SMOKE_TENTATIVAS=1` desliga a repetição, para
quem está depurando.

Instabilidades conhecidas da CI, para a triagem:

| Sintoma | Onde | Causa conhecida | O que fazer |
| --- | --- | --- | --- |
| "APP NÃO MONTOU" na primeira carga | smoke, sessões A/B, Windows | **não confirmada** (5 travamentos em 133 execuções, nenhuma montagem entre 30 e 45 s; a lentidão do runner não os explica sozinha). Não voltou em 38 `Nightly` seguidos (18/11 a 21/12/2026): 2.819 montagens no Windows, p99 de 5,3 s e máximo de 18,9 s. Por isso o teto segue em 45 s | a repetição cobre; nas 3 tentativas, é real. Na falha o smoke grava o estado do shell e da requisição da `CanvasView` e, no CI, espera até 180 s para dizer se era lentidão ou travamento (`FELIXO_SMOKE_POS_MONTAGEM_MS`, 0 desliga); os logs do Electron e do Vite (`FELIXO_DEVTOOLS_VITE_LOG`) vão no artefato de evidência |
| `package.json` com bytes zero dentro do `app.asar` | `package-inventory.test.cjs`, Windows | corrida de disco logo depois do empacotamento | reexecutar o job |

**Evidência.** Toda execução grava `app/build/canvas-smoke-evidencia/`
(`canvas-smoke-evidencia.cjs`), enviada como artefato `canvas-smoke-evidencia-<os>`:

- `relatorio-<os>.json`: versão do app, commit, sistema, Node, Electron,
  origem (fonte ou empacotado), cada sessão com as tentativas, a duração, o
  erro e o comando que reproduz;
- `canvas-smoke-failure-<sessão>-<os>-tentativa-<n>.png`: a tela de cada
  tentativa que falhou;
- `electron-devtools-<os>.log`: stdout e stderr do Electron, sem segredo e sem
  pasta pessoal;
- `vite-devtools-<os>.log`: a saída do Vite, com a mesma limpeza (só quando o
  smoke roda na fonte).

O artefato `canvas-visual-regression-<os>` traz o relatório geométrico e as
capturas da matriz. A página da run mostra a tabela das sessões, com as
falhas e o comando de reprodução.

**Reproduzir localmente.** O mesmo comando da CI, só com a sessão que falhou:

```bash
cd app
FELIXO_SMOKE_SESSOES=A FELIXO_SMOKE_TENTATIVAS=1 npm run test:canvas-smoke
# Linux sem tela (como a CI):
xvfb-run -a --server-args="-screen 0 1280x800x24" env FELIXO_SMOKE_SESSOES=A FELIXO_SMOKE_TENTATIVAS=1 npm run test:canvas-smoke
```

`FELIXO_SMOKE_ESTILO=classico` (ou `discreto`, `preto-e-branco`) roda a mesma sessão em outro estilo do app.
A CI usa o padrão, o Colorido.

O `felixo devtools` já isola cada worktree: o estado da sessão fica em
`<temp>/felixo-ai-core-devtools/<hash do caminho de app/>/session.json` e o Vite sobe numa
porta própria (a partir de 5200, derivada do mesmo hash, `FELIXO_VITE_PORT`). `status` e
`quit` só enxergam a sessão da worktree em que rodam, e um Vite que serve outra pasta
`app/` é pulado, nunca reaproveitado nem encerrado. Não precisa mais apontar `TMPDIR`.

**No app empacotado.** Desde 19/10/2026 a release não roda mais o smoke no
instalador: ele repetia o do CI e somava ~5 min a cada sistema. O gate do
artefato é o `release-smoke.cjs`, que instala o app e abre um PTY real. O smoke
no pacote continua disponível para uma investigação à mão. O
`packaged-canvas-smoke.cjs` desliga o que só o app empacotado faz ao abrir —
instalar as CLIs que faltam (`FELIXO_AUTO_INSTALL_CLIS=0`) e procurar
atualização (`FELIXO_DISABLE_AUTO_UPDATE=1`) —, para o pacote rodar nas mesmas
condições da fonte. Para reproduzir:

```bash
cd app
npm run pack
FELIXO_SMOKE_PACKAGED=release/linux-unpacked/felixo-ai-core npm run test:canvas-smoke
# ou, preparando o instalador como a release faz (AppImage, DMG ou NSIS):
node scripts/packaged-canvas-smoke.cjs --release-dir release
```

### Tutorial do canvas: anunciar uma função nova

O tutorial e as novidades vêm de um catálogo versionado
(`app/src/features/onboarding/onboarding-catalog.ts`). "Novo" é detectado pelo id
da entrada, nunca pela versão do app. Para anunciar uma função:

1. Acrescente a entrada em `ONBOARDING_FEATURES` e o tour curto dela em
   `ONBOARDING_TOURS` (passos só destacam; nenhum passo aciona o alvo).
2. Marque o alvo no código com `data-felixo-tour-anchor` e registre a âncora em
   `ONBOARDING_ANCHORS`. Toda cadeia de alvos termina numa âncora sempre visível.
3. Escreva os textos em `onboarding-messages.ts` (pt-BR completo, título até 32 e
   corpo até 240 caracteres). O corpo cita o nome acessível real do alvo.
4. Suba `ONBOARDING_CATALOG_REVISION` e acrescente a revisão nova em
   `CATALOG_HISTORY`, listando todos os ids vigentes.
5. Nunca remova nem renomeie um id; uma entrada aposentada ganha `retired: true`.
   Mudar o roteiro de um tour sobe o `version` dele, o que não reabre nada (a Ajuda
   mostra "Atualizado").
6. Gatilho de canvas (a novidade aparece quando um tipo de bloco chega ao canvas):
   ponha o tipo em `CANVAS_TRIGGER_NODE_TYPES`
   (`onboarding-canvas-triggers.ts`). O canvas lê essa lista sem carregar o catálogo,
   que fica no chunk preguiçoso da store; sem o tipo na lista, o build reprova.
7. Função sem âncora própria: aponte uma âncora que já existe e dê o resto do
   caminho no texto. Ferramenta do canvas: `secao-ferramentas`, com `rail-menu` de
   reserva e `citaFerramentas` para o teste conferir o nome dela. Algo que mora nas
   Configurações (ex.: a cadeia de contas): `rail-configuracoes`. Se a função
   mudar de lugar, o texto e a âncora mudam junto.

8. Passo novo no tour `inicial` (não é novidade): acrescente o passo em
   `ONBOARDING_TOURS.inicial.steps` e suba o `version` do tour, sem mexer na
   revisão do catálogo (nenhum id de tour ou feature nasce). O smoke tem o espelho
   do roteiro em `PASSOS_INICIAL` e `ALVO_PRIMARIO`
   (`scripts/canvas-smoke-onboarding.cjs`). Os testes e o smoke fixam o total
   ("Passo N de M") e alguns índices (`stepIndex`) do roteiro: ajuste-os junto.

Quem já usava o app recebe as novidades uma de cada vez: dispensar uma traz a
próxima. Os testes não fixam a lista: as fixtures usam `CURRENT_FEATURE_IDS` e
`NEXT_CATALOG_REVISION`. O smoke (SB5 a SB7) deixa só a Ajuda como novidade e as
outras entradas conhecidas.

O chunk do canvas só tem o procurador da store (`onboarding-store-proxy.ts`). A
store, o estado e o catálogo vêm num chunk preguiçoso baixado quando o canvas monta,
e a interface do tour num outro, baixado só com tour, aviso ou menu Ajuda na tela.
Um import estático de `onboarding-store`, `onboarding-state` ou `onboarding-catalog`
a partir do canvas os traz de volta para o startup, e o `onboarding-boundaries.test.ts`
reprova.

Uma ferramenta nova em `CanvasTool` reprova o build até ser declarada em
`CANVAS_TOOL_FEATURES` (base ou novidade). O `onboarding-catalog.test.ts` confere
ids, âncoras, textos, rótulos e o livro de versões; o smoke do canvas confere os
rótulos contra a interface real. As decisões e as alternativas descartadas estão
em [`PLANO-TUTORIAL-CANVAS.md`](../projeto/PLANO-TUTORIAL-CANVAS.md).

O smoke (`npm run test:canvas-smoke`) roda os cenários do tutorial em duas sessões
(`scripts/canvas-smoke-onboarding.cjs`): a sessão A com a abertura automática
suprimida (percurso pela Ajuda com as sondas de IPC, rede, DOM e localStorage,
teclado, Esc em camadas, leitor de tela, viewport e zoom, fonte e idioma, contraste,
alvos invisíveis, retomada, chat e falha isolada) e a sessão B com
`FELIXO_DEVTOOLS_ONBOARDING=1` num perfil novo (primeiro uso, restart, update com e
sem novidade, downgrade, estado corrompido e redefinição). Os asserts são
relacionais (`canvas-smoke-onboarding-geometry.cjs`), sem coordenada fixa.

### Inventário do canvas: bloco, ferramenta ou botão novo

O inventário operacional do canvas
([`INVENTARIO-CANVAS.md`](../projeto/INVENTARIO-CANVAS.md)) é gerado de dados
tipados em `app/src/features/canvas/inventory/data/`, um arquivo por frente (blocos,
moldura, terminal, ferramentas de workspace, ferramentas de agente, overlays). Cada
elemento declara dono, estados, controles (efeito e falha conhecida), persistência,
canais IPC, testes e lacunas com task.

- Um tipo novo em `CanvasNodeType` ou uma ferramenta nova em `CanvasTool` reprova o
  `tsc` até ganhar entrada (`NODE_INVENTORY` e `TOOL_INVENTORY` são `Record`).
- Um botão novo num componente de `src/features/canvas/components/` reprova o
  `canvas-inventory.test.ts`: o teste conta `<button`, `role="button"`/`"menuitem"`,
  `<FelixoSelect`, `<FelixoToggle` e `<ActivityRailButton` por arquivo e exige o mesmo
  número de controles declarados, com um localizador que exista no arquivo.
- Canal IPC citado tem de existir no `preload.cjs`; teste citado tem de existir; lacuna
  tem de apontar uma task do Notion.

Depois de mexer nos dados, regenere o documento em `app/` com
`npm run docs:inventario-canvas`. O mesmo teste compara o `.md` com os dados e
reprova no CI se alguém editar um sem o outro.

### Função que só tinha atalho de teclado

Quando uma função só existe como atalho, ela ganha um item no menu da janela
(`electron/windows/app-menu.cjs`). O item reusa a mesma função do handler de
teclado e deixa o acelerador só exibido (`registerAccelerator: false`); a tecla
continua tratada no `before-input-event`. Os roles prontos do Electron não são
usados, porque podem ter outro comportamento. É o caso de
`zoomIn`/`zoomOut`/`resetZoom`, que não têm limite e agem no `webContents` focado.

---

## Registro de ações dos agentes

`app/electron/services/agent-action-log.cjs` grava um JSON por linha em
`userData/agent-actions/AAAA-MM.jsonl`. O formato não depende de onde o agente roda: um
runner novo grava as mesmas chaves.

| Campo | O que guarda |
| --- | --- |
| `v` | versão do formato (hoje, 1) |
| `em` | quando foi gravado (ISO, em UTC) |
| `ref` | id da revisão ou da sessão |
| `agente` | `{ terminal, nome, papel }`; `terminal` liga as linhas do mesmo agente |
| `acao` | `revisao` (o checador decidiu) ou `sessao` (o terminal terminou) |
| `entrada` | o arquivo enviado, ou o projeto e os nomes dos prompts usados |
| `saida` | a cópia liberada, ou o assunto do último commit da sessão |
| `checador` | o terminal que decidiu, `pessoa`, ou nulo quando não houve checagem |
| `aprovacao` | `{ estado, motivo }`; `estado` é `aprovada`, `recusada`, `escalada` ou `nao_exigida` |
| `custoUsd` | custo equivalente da API, acumulado na sessão; nulo quando ninguém mediu |

- Nunca entra o texto digitado nem o caminho completo de uma pasta, e os segredos
  reconhecidos saem mascarados.
- O custo fica na linha da sessão. Para o custo de uma revisão, junte pelo `agente.terminal`.
- Uma sessão que continua depois de o app reabrir gera outra linha com o mesmo `ref`: vale a última.
- Ficam de fora, por enquanto, o orquestrador do chat e os pedidos do painel de aprovações.

---

## CI Pipeline

O arquivo `.github/workflows/ci.yml` roda em:
- Pull requests
- Push em `main`

O CI roda só o que a mudança pede. O job `scope` (`Escopo do CI`) lê a lista de
arquivos alterados (do PR, ou do push na `main`) e decide com
`.github/scripts/ci-scope.sh`, testado em `ci-scope.test.sh`:

| Mudou | Roda |
| --- | --- |
| só documentação (`*.md` fora de `app/`, `docs/`) | em PR, só `Validate` e `launcher`; no push da `main`, nada |
| `docs/projeto/INVENTARIO-CANVAS.md` | os testes do app (o arquivo é gerado e conferido por snapshot) |
| `app/` | `Validate` nos quatro runners e os dois `Canvas smoke (ubuntu-latest, N de 2)` |
| `app/package.json` ou o lockfile | o que roda para `app/` e o `dependency-policy` |
| launcher (`start_app.py`, `felixo_launcher/`, `tests/`) | `launcher` |
| `requirements.txt`/`.in` | `launcher` e `python-dependency-audit` |
| `.github/scripts/`, `release.yml`, `release-gate.yml` | `release-scripts` |
| o próprio `ci.yml`, o seletor, ou qualquer arquivo fora das regras | tudo |

Se a lista de arquivos não puder ser lida (erro de API, PR com mais de 3000
arquivos, push com mais de 300), roda tudo. Cada job só é pulado quando o escopo
diz `false` explicitamente: se o job `scope` falhar, tudo roda.

Em PR, `Validate` e `launcher` rodam sempre. Os nomes deles são checks
exigidos pela regra de proteção da `main`. Quando um job de matriz é pulado, o
GitHub o reporta com o nome sem expandir (`Validate (${{ matrix.os }})`). O
check exigido nunca aparece, e o PR fica travado. Os jobs sem matriz
(`dependency-policy`, `python-dependency-audit`, `release-scripts`,
`Canvas smoke`) podem ser pulados, porque job pulado conta como aprovado. Para
pular também `Validate` e `launcher` em PR, a regra da `main` precisaria
trocar esses nomes por um check agregador, e só admin muda a regra.

O `Validate` divide o trabalho por sistema: `npm test` (testes Node) roda no
Linux, no Windows e no macOS; a integração nativa do node-pty roda nos quatro
(inclusive arm64, cujo AppImage é publicado); o Vitest roda no Linux e no
Windows (caminhos com barra invertida); lint, typecheck, build e o benchmark do
bundle rodam uma vez, no Linux x64. No Windows, o repositório e as pastas
temporárias saem da varredura do Defender antes do `npm ci`. Os testes Node
carregam `scripts/test-support/sqlite-sem-fsync.cjs`, que abre todo banco SQLite
dos testes com `PRAGMA synchronous = OFF`: no Windows cada COMMIT esperava o
disco, e os 26 arquivos de teste com banco somavam 744 s (13 s no Linux).

O job `dependency-policy` instala o lock npm, registra o audit completo e o
comparativo `--omit=dev`, gera o SBOM CycloneDX, empacota o app e valida o
inventário de `app.asar` e `npm-runtime`. O gate bloqueia vulnerabilidades na
árvore de produção, advisories críticos no grafo completo e qualquer relatório
ausente ou inválido; advisories completos não críticos permanecem disponíveis
como evidência e aviso para as trilhas do Dependabot. O job `launcher` instala o
lock Python com `--require-hashes`, testa Linux, Windows e macOS com Python
3.9 (a mais antiga suportada) e 3.13; executa
`start_app.py --help`. O job `python-dependency-audit` roda `pip-audit==2.10.1`
contra o mesmo lock, falha se houver advisory ou erro de coleta e publica o SBOM
do launcher. O job `release-scripts` valida os scripts Bash usados na publicação
e no escopo do CI. Como `npm run build` chama o typecheck incremental oficial, o
CI reutiliza o cache quando o runner o tiver; uma auditoria forçada pode ser
executada separadamente com `npm run typecheck:full` sem alterar o caminho de
produção. O workflow de Release repete o inventário no diretório produzido em
cada SO e anexa o JSON à execução e à release.

Benchmarks não rodam em PR nem no Release. O workflow
`.github/workflows/nightly.yml` (diário e sob demanda) roda nos quatro SOs a
comparação completa de gerenciadores, os benchmarks de npm-runtime, do caminho
de saída do PTY e da política de scrollback (com os mesmos `--check`), a matriz
de 50 repetições do contexto inicial e o smoke completo do canvas no Windows e no
macOS, e repete os audits npm e `pip-audit`, que pegam um advisory novo sem
commit nosso. O job `vocabulario-das-clis` instala a última versão de cada CLI de
agente e confere as frases de limite, login e retomada; vermelho, instale a
versão nova, revise a detecção e regrave a fixture com
`node scripts/extract-cli-failure-vocabulary.cjs --write` (em `app/`).

A noturna também confere o Claude Code publicado no dia
(`app/scripts/claude-terminal-modes.cjs`, só no Windows): a tela alternativa e o
mouse que ele liga, o que o Modo clássico desliga, as teclas e a roda da barra de
rolagem e o aviso que ela lê. É aviso, não bloqueio: o job fica vermelho, com a
versão do Claude e o que mudou, e a execução segue verde. Para rodar à mão com o
Claude já instalado, `node scripts/claude-terminal-modes.cjs` em `app/`: não usa
conta nem rede.

No push em `main`, o CI reaproveita o do PR: se a árvore Git do commit for
idêntica à do head do PR que o originou e a run `pull_request` desse head
estiver verde, os demais jobs são pulados e a run fica verde. Push direto, PR
desatualizado ou qualquer erro de API caem no escopo do diff do push. A decisão
mora em `.github/scripts/ci-reuse.sh`, testada com um `gh` falso em
`ci-reuse.test.sh` (job `Release scripts`).

---

## Documentação

Toda feature deve ser documentada em `/docs/`:

1. **Antes de implementar:** criar plano se a feature alterar arquitetura.
2. **Depois de implementar:** atualizar docs com comportamento real no mesmo
   commit coeso quando a mudança de comportamento exigir documentação.
3. **Formato:** Markdown com `Status:` no topo (`concluido.`, `em desenvolvimento.`, `planejado.`).
4. **Histórico operacional:** acrescentar uma entrada datada ao `IA.md` da raiz
   (local, fora do repositório; o `docs/projeto/IA.md` não recebe entradas novas); não
   reescrever registros antigos nem deixar trabalho encerrado como "em andamento".
5. **Produto atual:** novas telas, fluxos e exemplos devem tratar o canvas como
   caminho principal; o chat só deve aparecer em documentação de compatibilidade.

### Compactar o IA.md sem perder histórico

O `IA.md` da raiz cresce a cada sessão (o `docs/projeto/IA.md` ficou parado em
03/11/2026, então só precisa de compactação se voltar a crescer). Quando a
leitura de um deles ficar lenta (como regra prática, acima de umas 1000 linhas),
os registros antigos são **movidos**, nunca apagados, para `docs/ia-archive/`,
por um arquivo por mês, e o `IA.md` guarda um ponteiro datado na seção
**Registros arquivados**. Quem faz o movimento é
`app/scripts/archive-ia-md.cjs`; não recorte à mão.

```bash
# Da raiz do repositório. Sem --apply só mostra o plano (dry-run).
node app/scripts/archive-ia-md.cjs --file IA.md --keep-from AAAA-MM-DD \
  --prefix IA-ARCHIVE
node app/scripts/archive-ia-md.cjs --file docs/projeto/IA.md --keep-from AAAA-MM-DD \
  --prefix IA-PROJETO-ARCHIVE

# Confirmado o plano, repita os comandos acima com --apply.
```

O que o script garante: só move seção **datada** anterior a `--keep-from`
(Objetivo, Stack e o ponteiro nunca saem); prova, antes e depois de escrever, que
nenhuma linha se perdeu; reaponta os links relativos das seções movidas; grava o
arquivo de origem por último; e recusa escrever se o `IA.md` mudou durante a
execução. Antes de aplicar, confira que nenhum outro agente está anexando ao
arquivo, e depois acrescente ao `IA.md` uma entrada datada contando o que foi
movido. O comando `node --test scripts/archive-ia-md.test.cjs`, dentro de `app/`,
roda os testes da ferramenta.

---

## Entrada do catálogo de MCPs

O catálogo curado fica em `app/resources/mcp-catalogo/<id>.json` e acompanha o
instalador. Hoje há as entradas `atlassian`, `blender`, `blender-oficial`, `canva`,
`chrome-devtools`, `context7`, `controle-da-tela`, `descript`, `elevenlabs`, `excel`, `felixo-notion`,
`figma`, `firecrawl`, `github`, `godaddy`, `higgsfield`, `microsoft-365`, `notion`, `notion-oauth`, `obs`, `office`,
`openia`, `playwright`, `porkbun`, `railway`, `shopify-dev`, `shopify-loja`, `slack`, `stripe`,
`supabase`, `vercel`, `whatsapp-business`, `youtube`, `zapier` e `zernio`; a `filesystem`, a `registro-br`, a `gmail`, a
`google-agenda`, a `google-drive`, a `sistema` e a `storybook`, que levam a uma
função do app
(`tipo: "nativo"`); e três que só explicam por que o app não oferece o serviço
(`tipo: "recusado"`): `fetch`, `google-flow` e `soundcloud`. A `hubspot` (`tipo: "externo"`) ensina a conectar pelo claude.ai: o
Claude Code não entra no servidor do HubSpot sem cliente registrado (sem DCR). A `registro-br` não abre
ferramenta: o cartão dela mostra "Meus domínios" (serviços em
`app/electron/services/domains/`).
A `porkbun` fica no endereço `/mcp/no-purchases`; as ferramentas dela vêm do
pacote `@porkbunllc/mcp-server` 0.65.32 (`dist/profiles.js` diz o que cada
endereço esconde). Ao subir a versão, confira ferramenta nova que mude DNS também
em `claude-ask-risky-rules.cjs`. As quatro skills dela são de terceiros, na fonte,
e só aparecem para quem recebe o MCP (`mcp` em `skills-catalog.cjs`).
A `rea` (engenharia reversa) é `avancado`, pede aceite e fixa versão e
integridade. As `ferramentasBloqueadas` dela são as que o próprio pacote marca
com `executesForeignCode`, `mutatesDevice` ou `mutatesTarget`
(`dist/contracts/toolEffects.js`); ao subir a versão, refaça a lista por essa
tabela, porque ferramenta nova entraria liberada.
O `motivo` da `google-flow` diz que o Higgsfield ainda não está no catálogo:
ajuste quando entrar.
O catálogo não oferece servidor cujo uso principal viola os termos da plataforma
de origem. Por isso o SoundScraper e qualquer outro servidor de SoundCloud ficam
de fora, inclusive só para buscar e listar: os
[termos da API](https://developers.soundcloud.com/docs/api/terms-of-use) (vigentes
desde 30/03/2024, relidos em 23/12/2026) proíbem salvar em arquivo ("Your app must
not include file-save functionality"), raspar ("You must not employ scraping or
similar techniques") e usar o conteúdo "as input to any artificial intelligence
technology", e contam como conteúdo também textos e dados das faixas. Releia os
termos antes de propor de novo.
O processo principal lê a pasta (`mcp-catalog.cjs`), instala por tipo
(`mcp-installers.cjs`) e testa a saúde (`mcp-health.cjs`); a tela fica em
Configurações (`McpCatalogSection.tsx`).

Cada entrada é um [`server.json` do schema oficial 2025-12-11](https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json)
mais um bloco `felixo` com o que falta para uma pessoa leiga. O que o schema
oficial já descreve (`version`, `description`, `repository`, `packages`,
`remotes`) não se repete no bloco.

| Campo de `felixo` | Obrigatório | Para quê |
| --- | --- | --- |
| `schemaVersao` | sim | Versão deste contrato (hoje `1`) |
| `id` | sim | Igual ao nome do arquivo; vira o nome do servidor nas CLIs e o prefixo `mcp__<id>__` (sem `_`) |
| `nome`, `categoria` | sim | Vitrine e busca (`criativo/transmissao`, `social/publicacao`) |
| `origem` | sim | `oficial`, `licenca`, `mantenedor` e, se houver, `registroOficial` |
| `instalacao` | sim | `tipo` (`npm`, `pypi`, `binario`, `oci`, `remoto`), pacote, versão fixa, comando; `porSistema` para o que muda por sistema (`win32`) ou por sistema e processador (`win32-x64`; sem a chave do processador, a instalação é recusada) |
| `transporte`, `execucao` | sim | `stdio` ou `http`; `por-agente`, `compartilhado` ou `remoto` |
| `autorizacao` | sim | `nenhuma`, `chave`, `oauth` (com `escopos`, `passos` e, se o servidor não faz registro dinâmico, `cliente` `{id, porta}`: o app público já registrado, que só o Claude recebe, como `oauth` no `--mcp-config`; tire os outros de `agentes`), `qr` (com `passos` e `quemPrecisaDoCelular`), `conta-github` (o acesso vem da conta do GitHub conectada no app; a tela não pede segredo e o processo principal o completa em `github-mcp.cjs`) ou `conta-google` (login feito pelo app depois de instalar, em `youtube-mcp.cjs`; a tela também não pede segredo) ou `codigo` (login por código no site do serviço, com `passos`; exige `variantes` com `env`; ver `ms365-login.cjs`) |
| `segredos` | se houver segredo | `nome`, `rotulo`, `comoObter`, `obrigatorio`; todo `isSecret` do `server.json` precisa estar aqui |
| `preRequisitos`, `agentes`, `variantes` | não | O que checar antes, as CLIs que conseguem usar (quem fica fora de `agentes` não recebe o MCP, e a tela e o terminal avisam) e a variante mais segura. Variante com `url` vira uma escolha na tela, antes de instalar (a primeira vem marcada), e pode trocar `autorizacao`, `segredos` e `saude`; o segredo entra como cabeçalho com o próprio nome |
| `saude` | sim | `ferramenta`, `conexao` (só o `initialize`), `http`, `dependencia`, `lista` (só handshake e `tools/list`, para serviço em que cada chamada gasta um limite), `notion` (diz o workspace e quantas páginas a chave enxerga) ou `pagina` (chama a `ferramenta` com `{ url }` de uma página local e confere se o título voltou; com `captura`, chama em seguida essa ferramenta e exige uma imagem, que a tela mostra; `args` entram só no teste; em `ferramenta`, `argumentos` é o que se manda à ferramenta e `ajuda` é o texto mostrado quando ela recusa). A `ferramenta` aceita `argumentos`; `cotaMensal` (painel de uso) troca a recusa por cota pela data de volta |
| `sistemas` | sim | `win32`, `darwin`, `linux` |
| `ferramentasQueAgemFora` | sim (pode ser vazia) | O que publica, envia, gasta ou apaga |
| `ferramentasForaDaSessao` | não | Ferramentas que revelam segredo (ex.: a que devolve a chave da live). Nada as bloqueia (decisão de 30/11/2026); a tela de confiança avisa |
| `riscos` | sim | Em português claro, para a tela de confiança |
| `desinstalacao` | sim | `pastas` que o app apaga e `foraDoApp`, o que a pessoa revoga sozinha |
| `verificadoEm`, `fontes` | sim | Curadoria tem prazo de validade |

**Versão 2** (`schemaVersao: 2`) acrescenta o que não cabe na 1; usar um destes
campos com a versão 1 é erro:

| Campo | Para quê |
| --- | --- |
| `tipo` | `servidor` (padrão), `nativo`, `recusado`, `modulo` ou `externo`. Os quatro últimos não têm `instalacao`, `packages` nem `remotes` e dispensam os campos de servidor |
| `funcao` | Obrigatório em `nativo`: `descricao` e, se a função é uma ferramenta do canvas, `abre`. Obrigatório em `externo` (conexão feita fora do app, como o `hubspot` no claude.ai): `descricao` com os passos, uma por linha |
| `motivo` | Obrigatório em `recusado`: por que o app não oferece |
| `nomeNoRegistro` | Em `recusado`: trecho do nome, em minúsculas. Na busca do registro oficial, todo servidor com ele no nome mostra o `motivo` no lugar do botão de instalar (`soundcloud`) |
| `conteudo`, `riscos`, `naoOferecidos` | `modulo`: o que entra, os riscos e o que fica de fora |
| `ferramentasBloqueadas` | Ferramentas que o agente nunca recebe (a `elevenlabs` tira apagar, publicar para pessoas e clonar voz). Viram `ferramentasForaDaSessao` no cadastro: saem da sessão nas três CLIs, mesmo no yolo, e o MCP não é gravado na configuração global delas |
| `ferramentasLiberadas` | O contrário: o agente só recebe estas, e a que o servidor criar depois fica de fora (a `railway` entrega só leitura). No Codex vira `enabled_tools`, no Gemini `includeTools`; o Claude não tem lista assim, então a sessão leva um plugin com um hook `PreToolUse` que nega o resto (`travaClaude` em `mcp-injection.cjs`; com `disableAllHooks` o MCP não é entregue a ele). O MCP não é gravado na configuração global das CLIs |
| `exigeConfirmacao` | As `ferramentasQueAgemFora` só entram em sessão que pede confirmação. No yolo (ou com `approval_policy = "never"` no Codex) elas saem da sessão, o MCP nunca é gravado nas CLIs do sistema e o chat do Gemini não o recebe. No Claude viram regras `permissions.ask` |
| `confirmarSempre` | No Claude, toda ferramenta do MCP pede confirmação, em qualquer modo (regra `permissions.ask` no `--settings` da sessão; sem conseguir gravá-la, as ferramentas ficam bloqueadas). Com o `zapier`, o mesmo arquivo leva o gancho `PostToolUse` que conta as ações do bloco. Codex e Gemini não têm essa regra |
| `confirmacao` | Ferramentas que só rodam com o sim da pessoa (`ferramentas`, `aviso` e, se houver, `padroes`; a `descript` usa em `publish_project` e a `figma`, em tudo que grava ou gasta crédito). No Claude viram regra `ask`, que pergunta até no yolo, mais um hook (`claude-confirm-hook.cjs`) que mostra o aviso e preenche o que o agente não disse; sem como gravar essas regras, saem do terminal. No Codex e no Gemini saem da sessão. O MCP não é gravado na configuração global |
| `ferramentasLivres` | Lista fechada, exige `confirmacao` (a `higgsfield` usa): só estas rodam sem pergunta, e o que não está aqui nem em `confirmacao` não roda, inclusive o que o servidor criar depois. No Claude o hook recusa (sem como gravar as regras, o servidor inteiro sai do terminal); no Codex vira `enabled_tools` e no Gemini, `includeTools` |
| `conectorClaude` | Nome do conector do claude.ai que já cobre o MCP (`claude.ai Descript`). O Claude cujo `.claude.json` diz já ter conectado, sem desligar em `/mcp`, não recebe a cópia do app; a `confirmacao` vale também para o conector (e para o plugin de mesmo nome, `mcp__plugin_<id>_<id>__`) |
| `prazoFerramentaSeg` | Segundos que uma ferramenta pode levar (a `canva` usa 90, porque gerar design demora). Só vira `tool_timeout_sec` no Codex, cujo padrão é 60; o MCP gravado nas CLIs do sistema não o leva; o app dá junto 90 s para o servidor subir (`startup_timeout_sec`) |
| `ferramentasComConfirmacao` | não | Exige `ferramentasLiberadas`, sem repetir nome. Só o Claude recebe: o mesmo hook responde `ask`, que pergunta também no acesso total e por cima de regra `allow` (medido no 2.1.355). Codex e Gemini ficam só com as liberadas: o Codex 0.180 em acesso total executa mesmo com `approval_mode="prompt"` |
| `avancado`, `aceiteDeTermos` | `avancado` deixa a entrada atrás de **Mostrar itens avançados** até ser instalada. `aceiteDeTermos` (`versao`, `regras`, `texto`, `url`) lista as regras e exige o aceite: o processo principal não baixa nada sem a versão atual, grava `aceite` (`versao`, `em`) no cadastro e não entrega o MCP a todo agente. Mudou a regra, suba a `versao` |
| `jobLongo` | Trabalho demorado: `descricao`, `estimativaAntes` e `cancelavel: true` |
| `pasta` | O MCP só liga preso a uma pasta: `pergunta`, mais `argumento` (ex.: `--allow-dir`) ou `variavel` (nome da variável de ambiente), e, se houver, `somenteLeitura`. Só com `stdio` |
| `projeto` | O MCP remoto só liga preso a um projeto (`supabase`): `pergunta`, `exemplo`, `padrao` (o primeiro grupo é o código tirado do que a pessoa colou), `parametro` (onde o código vai na url) e `somenteLeitura` (parâmetro posto como `true`). `aoAlterar` (`pergunta`, `aviso`, `url`, `ferramentas`) é a escrita, desligada por padrão: troca a url, tira `ferramentas` das liberadas e as põe nas com confirmação, que só o Claude recebe. Só com `http` e `ferramentasLiberadas` (`comProjeto` em `mcp-catalog.cjs`) |
| `navegador` | `true` em MCP de navegador (`npm`): ao instalar, o app acrescenta `--browser` (Edge no Windows, Chrome, ou o Chromium baixado por `install-browser` na pasta da instalação) e `--output-dir` nos dados do app. `chrome` exige o Google Chrome instalado e não acrescenta nada |

O que o contrato genérico não faz para o OBS está em `obs-mcp.cjs`: com a
permissão da pessoa, lê a senha e a porta no `config.json` do obs-websocket (só
leitura; o app nunca o grava) e troca o resultado do teste por uma conversa direta
com o obs-websocket v5 (`GetVersion` e `GetSceneList`): versão e número de cenas,
ou a causa em português. `obs-mcp.test.cjs` usa um obs-websocket falso.

O do Blender está em `blender-mcp.cjs`: acha o programa, instala e liga o add-on
rodando o próprio Blender com um script fixo (sem shell) e pergunta a versão ao
socket do add-on em `127.0.0.1`. A comunidade usa a porta 9876 e o oficial a 9877,
então os dois add-ons convivem. `felixo.ferramentasBloqueadas` vira
`ferramentasForaDaSessao` no registro: o agente não recebe essas ferramentas e o MCP
não vai para a configuração das CLIs. `blender-mcp.test.cjs` usa um Blender falso e
um socket falso.

O Remotion (entrada `remotion`, `tipo: "modulo"`, sem MCP) está em
`remotion-projeto.cjs`: escreve um projeto mínimo com versões fixas (`VERSAO`, a
mesma da entrada), roda o npm do app com `--ignore-scripts`, `browser ensure` e um
render de 1 segundo, e cria o atalho `npx` em `clis/runtime-bin`. Não usa o
`create-video`, que baixa o modelo sem versão, grava o Remotion mais novo e exige
Git. O Studio escuta em todas as interfaces e não tem opção para mudar: o preload
`so-neste-computador.cjs` o prende em `127.0.0.1`. Ele é encerrado quando o último
bloco Página Web da prévia sai do canvas (`usePreviaDoRemotion`) e ao fechar o app.
`remotion-projeto.test.cjs` usa npm e Studio falsos; o atalho `npx` e o preload são
testados de verdade.

O do YouTube (yutu, entrada `youtube`) está em `youtube-mcp.cjs`. A rota escolhida é o
projeto Google Cloud da própria pessoa: cota e controle ficam com ela, e não há app
OAuth do Felixo (exigiria verificação de escopo sensível e dividiria uma cota entre
todos). O app não usa o `yutu auth`: no Windows o binário procura `localhost` no DNS
e falha, além de gravar o token em arquivo. O login é feito no processo principal
(loopback em `127.0.0.1`, PKCE e `state`), e o cliente e o token vão para o cofre e
chegam ao yutu em base64 por `YUTU_CREDENTIAL` e `YUTU_CACHE_TOKEN`. Os três escopos
são fixos no yutu e dão a gestão total do canal.

A confirmação do próprio yutu (elicitation sem formulário) mostra pouco (no envio,
só o nome do arquivo) e o Codex a aceita sozinho no acesso total; por isso a entrada
usa `exigeConfirmacao`. `youtube-mcp.test.cjs` usa um Google falso. Ao mudar a versão,
liste as ferramentas de novo (`tools/list`): as sem `readOnlyHint` vão para
`ferramentasQueAgemFora`.

Cota por projeto (conferida em 15/10/2026), renovada à meia-noite do Pacífico:

| Pedido | Unidades |
| --- | --- |
| Listas (vídeos, canal, comentários, transmissões) e criar ou mudar o estado da live | 1 |
| Ler o chat ao vivo | 5 |
| Mensagem no chat | 20 |
| Alterar ou apagar vídeo, miniatura, comentário, playlist | 50 |
| Enviar legenda | 400 |
| Total por dia | 10.000 |
| Envio de vídeo e busca | 100 chamadas por dia, cada um num balde próprio |

As políticas da API exigem consentimento expresso antes de cada envio, comentário ou
curtida (III.I.2 e III.E.3.d), não permitem mudar o que a pessoa escreveu (III.C.3),
dado guardado por mais de 30 dias (III.E.4.c) nem raspagem (III.E.6).

`instalacao.tipo: "mcpb"` é o pacote `.mcpb` com o código Python (o servidor oficial
do Blender): endereço https, `sha256`, `arvoreTravada` e `python`; o zip é aberto
pelo Python do ambiente e `comando` é o módulo rodado com `python -P -m`.

Chave de MCP não vai para o ambiente do terminal, seja do catálogo, do registro ou cadastrada
pela pessoa. No ambiente ela não fica só na memória: o Codex 0.180 copia o ambiente, em texto, para
`shell_snapshots` no `CODEX_HOME` (macOS e Linux) ao abrir, e um `env` do agente a grava na conversa.
Quem troca a chave por um bilhete, que morre com o terminal, é `entregar`, em `openia-mcp.cjs`:

- **programa (`stdio`)**: o agente abre a ponte do mesmo arquivo, que busca a chave no app por um
  canal local (pipe nomeado no Windows, socket nos outros) e a entrega só ao servidor;
- **endereço (`http`)**: o agente fala com o app em `127.0.0.1`, com o bilhete no cabeçalho
  `X-Felixo-Bilhete`, e o app repassa o pedido ao servidor com a chave. Vale enquanto o app que
  abriu o agente estiver no ar.

Continuam fora disso, sem gravar a chave em arquivo (medido): o chat do Gemini, que a recebe na
mensagem `session/new` do ACP, e a consulta do estado dos MCPs em cada conta, que a leva no
ambiente de um processo curto da CLI. "Também gravar nas CLIs do sistema" grava em texto porque a pessoa pediu.

A exceção é a chave do bloco Tarefas Notion: a CLI `notion-tasks` só a lê de `NOTION_TOKEN`, então
ela vai ao ambiente do terminal da task. Ali o Codex abre com `-c features.shell_snapshot=false`
(não copia o ambiente), além do `--no-daemon` de todo Codex do app: sem ele, a primeira para numa
tela de conflito com o servidor dividido.
O que sobra: um `env` do agente grava a chave na conversa, e um `codex` que outro agente rode dentro
do terminal da task abre sem essas flags.

**Todo Codex que o app abre leva `--no-daemon`** (`codexNoDaemonArgs`, em `pty-process-manager.cjs`; a
partir da 0.156.0). O TUI do Codex sobe um servidor com o ambiente do primeiro terminal e o divide com
os seguintes. Medido no app empacotado (0.180.0, nos três sistemas): o comando do segundo bloco via o
`FELIXO_TERMINAL_ID`, o crachá, a pasta de mídia e o papel do primeiro, o pedido saía assinado por ele e
fechar o primeiro recusava o pedido do segundo. No Windows, o Codex aberto como administrador não sobe
esse servidor: a prova precisa de um usuário comum. Ao mexer nisso:

- O servidor segura a conversa por 60 s depois de o último terminal sair, e um Codex com `--no-daemon`
  que a retome antes disso para em "This conversation is open in another app". Ali um texto enviado a
  bifurca (`f`), e o pedido de continuar de depois da atualização se perdia assim. Por isso
  `scheduleIdleCheck` (`terminal-session-store.ts`) mantém o bloco como trabalhando e aperta `r` até abrir.
- Fica de fora: um `codex` digitado num terminal comum do app, ou rodado por outro agente, abre sem a
  flag e ainda divide o servidor. Os blocos de agente não entram nele.
- Memória por bloco a mais, sem MCP: 38 MB contra 20 MB no Linux, 45 contra 22 no macOS e 50 contra 34 no
  Windows. Em troca sai o servidor (30 a 240 MB, uma vez).

**O crachá (`FELIXO_AGENT_PASS`) não vai para `shell_snapshots`.** O Codex do macOS e do Linux grava ali, em
texto, o que o terminal exporta, e recarrega o arquivo em cada comando. Desligar isso
(`features.shell_snapshot=false`) tem preço, medido na 0.180.0: some do PATH o que só o `.zshrc` ou o
`.bashrc` põe (o `node` do nvm e o `python3` do pyenv viram os do sistema), e no Linux com bash cada comando
passa de 30 para 200 ms. É o que o terminal da task do Notion paga hoje. O crachá usa outro caminho:

- O app abre o Codex com `-c shell_environment_policy.set.FELIXO_AGENT_PASS="do-processo"`. O que a
  configuração define fica fora do arquivo (a partir da 0.158.0; até a 0.157 a cópia continua).
- O comando recebe a marca, e o `felixo` lê o crachá no ambiente do Codex, um processo acima
  (`agent-pass-process.cjs`: `/proc` no Linux, `ps` no macOS, 1 a 15 ms). O `env` do agente também mostra só a marca.
- Na caixa de areia do Codex (sem `--yolo`) essa leitura é negada e o pedido sairia sem autor. Ali o `felixo`
  já não grava o pedido: a pasta do usuário, onde fica a do app, também é negada.
- No Windows nada muda: o Codex não grava esse arquivo lá, e o comando recebe o crachá no ambiente.
- As cópias que já estavam em arquivo não valem mais desde a 0.1.756: a chave do Codex no macOS e no Linux é
  derivada de outro jeito (`chaveDoTerminal`, em `agent-request-credential.cjs`). Um Codex mantido vivo durante
  essa atualização pede sem autor até ser reaberto. No Windows e nos outros agentes a chave é a mesma de antes.
- Fica de fora: o crachá de outro agente, ou de um terminal comum, quando alguém roda `codex` dentro dele, que
  ainda vai para o arquivo e continua valendo; e o ambiente dos processos, que qualquer programa da mesma conta
  lê (`/proc`, `ps`).

A `openia` (`instalacao.tipo: "wheel"`) gasta dinheiro: o bilhete dela serve a um servidor por
vez. Ela usa `confirmacao` e lista só o Claude em `agentes`. A imagem e o recibo (`openia-image-<id>.json`, com o envelope do Openia, a
descrição e o `custoUsd`) vão para a pasta vigiada do bloco; `readImageReceipt`
(`openia-image-service.cjs`) os confere. O teto, a estimativa e o "não repetir" ficam no
servidor, no repositório do Openia. Ao subir a versão: publique o wheel numa Release do
Openia, troque `version`, `pacote`, `versao` e `sha256`, e refaça
`openia.requisitos.txt` com o comando do cabeçalho.

A `felixo-notion` (Felixo Notion MCP) instala o código-fonte de um commit da `main`, porque
o pacote ainda não está no PyPI. O que ela tem de próprio está em `notion-mcp.cjs`: a chave
vem da conexão do bloco Tarefas (a tela manda só o id) ou do campo; a ponte a
leva ao servidor, e o que ela abre é `felixo-notion-chave.py`, no Python da instalação com
`-I`, que a passa de `NOTION_MCP_TOKEN` para `NOTION_TOKEN`; e o link do database vira
`NOTION_DATABASE_ID`, que não é segredo. `exigeConfirmacao` tira tudo o que grava do modo yolo e impede gravar o MCP
nas CLIs, onde a chave ficaria em texto. Ela entra em `NOTION_IDS`: um Notion só por agente.
Ao subir a versão: troque o commit em `pacote`, `version` e `versao` (`<versão do
pyproject>+<commit curto>`), o `sha256` e os endereços de `fontes`; refaça
`felixo-notion.requisitos.txt` com o comando do cabeçalho; e rode
`node scripts/mcp-python-smoke.cjs`, que reprova se `ferramentasQueAgemFora` não for
exatamente o que o servidor marca como escrita (ferramenta nova que grava rodaria no yolo).

O `chrome-devtools` também tem o que o contrato genérico não cobre, reconhecido
pela `origem` do cadastro (`CHROME_DEVTOOLS` em `mcp-registry.cjs`): no Codex,
`startup_timeout_sec=20` e, no Windows, o repasse de `SystemRoot` e `PROGRAMFILES`
(`mcp-injection.cjs`); no Gemini, o servidor não é registrado e a cópia do
`settings.json` liga o `browser_agent` embutido com perfil temporário e sem
estatísticas (`gemini-home.cjs`). A lista padrão de sites do Gemini
(`github.com`, `*.google.com`, `localhost`) impediria a auditoria: a cópia leva
`allowedDomains: []`, a menos que a pessoa tenha a dela, e uma regra de
`policyPaths` nega `file:` (o que a lista barrava de tabela). O `policyPaths`
troca a pasta de regras padrão, por isso ela entra junto. A entrada nunca leva `--autoConnect`,
`--browserUrl` nem `--wsEndpoint`: o agente não entra no Chrome da pessoa nem no
próprio app. A cada troca de versão, rode o contrato com o pacote baixado
(`npm pack chrome-devtools-mcp@<versão>`) e o Chrome instalado:

```bash
FELIXO_CHROME_DEVTOOLS_MCP=<pasta>/package/out/Default/gen/src/bin/chrome-devtools-mcp.js \
  node --test electron/services/mcp/chrome-devtools-e2e.test.cjs
```

O do `browser_agent` roda o Gemini CLI de verdade contra um Google de mentira (sem
conta) e vale a cada troca de versão do Gemini:

```bash
FELIXO_GEMINI_CLI=<pasta>/node_modules/@google/gemini-cli/bundle/gemini.js \
  node --test electron/services/mcp/gemini-browser-e2e.test.cjs
```

O `github-edicao` gravado no registro exclui mesclar e enviar arquivos, no servidor e na sessão. Só ao abrir o
terminal, `comConfirmacao` (`github-mcp.cjs`) os devolve, com o programa atrás de `github-mcp-confirm.cjs`: uma ponte
stdio que segura a chamada até a pessoa clicar em **Permitir** na pergunta do app (a fila do `felixo perguntar`).
Qualquer outro caminho que use o cadastro continua sem essas ferramentas.

`instalacao.tipo: "binario"` baixa um executável, ou um `.zip`/`.tar.gz` de release (o `github` usa o do `github/github-mcp-server`), confere o `sha256` e só então abre o pacote. Se o programa vier numa pasta dentro do pacote, `comando` diz o caminho (`officeagent-mcp-win-x64/officeagent-mcp`). O ambiente fixo é o do item de `packages` com o mesmo endereço e, sem um, o do primeiro; `{pastaDoPrograma}` num valor vira a pasta onde o programa ficou.

`instalacao.tipo: "wheel"` instala um `.whl` fora do PyPI: endereço https,
`sha256`, `arvoreTravada` e `python`; o wheel entra com `--no-deps` sobre a
árvore travada. Sem wheel publicado, serve o código-fonte de um commit no GitHub
(`https://github.com/<dono>/<repositório>/archive/<commit inteiro>.tar.gz`; ramo e tag são
recusados): ele é montado com `--no-build-isolation`, então a ferramenta de montagem
(`hatchling`) também precisa estar na árvore travada. A vitrine mostra os tipos sem servidor sem botão de instalar; o
`nativo` ganha o botão que abre `funcao.abre`, um dos ids de ferramenta do canvas
listados no schema (`open-tool-request.ts`).

Regras que o validador (`app/electron/services/mcp/mcp-catalog-validator.cjs`)
impõe além do schema:

- versão fixa em todo lugar: `latest` e faixas (`^1.0`, `1.x`) são recusados;
- pacote Python exige `instalacao.arvoreTravada`, um arquivo de requisitos com
  hash de **toda** a árvore. Fixar só o pacote principal não basta: sem a trava,
  o `obs-mcp` 0.2.0 puxa o `mcp` 2.x e não inicia;
- pacote Python também diz a versão em `instalacao.python` (ex.: `3.12`), que o
  app instala pelo `uv`;
- o pacote e a versão de `felixo.instalacao` precisam aparecer em `packages`.

Em entrada com `pasta`, quem abre o seletor é o processo principal
(`mcp-catalog:pick-folder`): a tela nunca informa um caminho. `testar` e `concluir`
recusam sem a pasta e a acrescentam aos argumentos ou ao ambiente; pasta de rede
e raiz de disco não são aceitas. No `excel`, `EXCEL_FILES_PATH` vai vazia e
`EXCEL_MCP_ALLOW_VBA_WRITE` vai `0`, para variável herdada do sistema não abrir
outra pasta nem ligar a escrita de macro. Ao subir a versão dele, refaça a árvore
travada, troque o `sha256` e confira os nomes das ferramentas em
`ferramentasQueAgemFora` (a 2.0 renomeou todas). No `office` (OfficeAgent.NET), a
pasta vai em `OfficeAgent__FileSystemConnections__0__RootPath` e
`DOTNET_CONTENTROOT` aponta para a pasta do programa, porque o .NET lê o
`appsettings.json` de onde é aberto e um projeto poderia acrescentar outra pasta.
Ao subir a versão, troque os seis endereços e `sha256` (o `SHA256SUMS` da release)
e confira os nomes das ferramentas.

Login opcional: `autorizacao.tipo: "nenhuma"` com `passos` mostra **Entrar na sua
conta (opcional)**, e o segredo entra com `obrigatorio: false` (o `context7`).

Servidor que a CLI também recebe por plugin ou extensão entra em
`TAMBEM_PLUGIN` (`mcp-injection.cjs`), com o nome de cada CLI quando difere do id:
a conta que já o tem não recebe o do app.
Conector do claude.ai com o mesmo servidor entra em `CONECTORES` (a `vercel`),
reconhecido por `claudeAiMcpEverConnected` no `.claude.json` da conta. Com lista
de ferramentas, o Claude leva a trava mesmo assim, e o hook casa os três nomes
(`mcp__vercel__`, `mcp__plugin_vercel_vercel__` e `mcp__claude_ai_Vercel__`).
O uso da cota do Context7 é lido em `context7-cota.cjs` (`/api/v2/usage`, só com
a chave guardada).

Pacote npm curado leva `instalacao.integridade` (o `dist.integrity` do registro):
o app baixa o `.tgz`, confere e só então o entrega ao npm, sem scripts de
instalação. Um programa nativo que o script baixaria vai em
`instalacao.complemento` (`modulo`, endereço `.tar.gz` e `sha256`), por sistema e
processador em `porSistema`. As demais dependências seguem as faixas do pacote.
`{pastaDeDados}` num valor de ambiente vira `userData/mcp/dados/<id>/<instalação>`, que
é nova a cada instalação (o login é refeito) e sai ao desinstalar.

No `microsoft-365` (`@softeria/ms-365-mcp-server`), o login usa o próprio
servidor com `--login`, o token fica cifrado em `{pastaDeDados}` e a chave no
chaveiro pelo `keytar` (o complemento). Ao subir a versão: troque `integridade`,
confira se o `keytar` mudou e rode
`node scripts/ferramentas-microsoft-365.cjs <pacote aberto>/dist/endpoints.json`,
que refaz `ferramentasQueAgemFora`, `ferramentasBloqueadas` e as permissões.

`gmail`, `google-drive` e `google-agenda` não instalam nada (`tipo: nativo`): o app
só controla o que o Claude faz com os conectores do claude.ai, em
`electron/services/claude-google-connectors.cjs`. As regras entram no `--settings`
de cada terminal (e, sem ele ou sem tela, viram `--disallowedTools`). Se um
conector ganhar ferramenta que escreve com outro verbo, acrescente-o em `ESCREVE` e
na lista gravada do teste. O "já conectado" de Drive e Agenda vem de
`claudeAiMcpEverConnected` no `.claude.json` de cada conta, menos o que está em
`mcp-needs-auth-cache.json`; é registro da CLI, não uma consulta ao claude.ai.

**Rota do Google nos agentes (22/12/2026).** Hoje: conectores do claude.ai, só no
Claude. Os servidores MCP oficiais de Gmail, Drive e Agenda estão em
disponibilidade geral (guia do Google atualizado em 18/12/2026; só Classroom e
Universal Search seguem em prévia), então o veto de app público deixou de valer
para eles. Próximo passo para Codex e Gemini: esses servidores com o cliente OAuth
da própria pessoa (o "personal mode" do Google dispensa verificação), no lugar do
`workspace-mcp` em Python. Um cliente OAuth do Felixo depende de o dono decidir
manter um app verificado no Google (`drive.readonly` é escopo restrito). A extensão
Workspace do Gemini não é oferecida: entrega enviar e apagar a sessões `--yolo`.

O `uv` não vai no instalador: `app/electron/core/managed-uv.cjs` baixa a versão
fixada em `UV_VERSION` quando um pacote Python precisa dela, confere o SHA-256
(um por sistema, em `UV_ARTIFACTS`) antes de executar e guarda tudo, com o cache
e os Pythons, na pasta do app, sem mexer no PATH nem no registro. Para subir a
versão, troque os dois juntos, com o hash do `.sha256` publicado ao lado de cada
arquivo. Ensaio no Windows (30/11/2026): download e extração em 2 s,
`python install 3.12` em 8 s, árvore do OBS em 10 s, 195 MB no total.

Para gerar a árvore travada (o cabeçalho do arquivo registra o comando usado):

```bash
cd app/resources/mcp-catalogo
printf 'obs-mcp==0.2.0\nmcp==1.30.0\nobsws-python==1.8.0\n' > /tmp/entrada.txt
uv pip compile /tmp/entrada.txt --universal --python-version 3.10 \
  --generate-hashes --no-annotate -o obs.requisitos.txt \
  --custom-compile-command "uv pip compile [obs-mcp==0.2.0 mcp==1.30.0 obsws-python==1.8.0] --universal --python-version 3.10 --generate-hashes --no-annotate"
```

Confira com `node --test electron/services/mcp/mcp-catalog-validator.test.cjs`:
o teste valida todas as entradas da pasta e a lista de arquivos esperada, que
precisa ganhar o nome da entrada nova.

A `controle-da-tela` (Windows-MCP) não é entregue crua: depois de instalar, o
catálogo copia `tela-mcp.cjs` para a pasta do servidor e o agente abre essa
cópia, no Node do app. Ela deixa um agente por vez (pipe nomeado, solto após 2
minutos parado), filtra as ferramentas, tira o `save_path` e impõe o ambiente
(telemetria desligada). A injeção não a entrega a terminal em yolo, e o
validador recusa uma entrada de `windows-mcp` sem as ferramentas de shell e de
segredo bloqueadas. Ao subir a versão, leia o diff do pacote antes (ferramentas
novas, parâmetros que gravam, rede) e gere a árvore de novo com o comando do
cabeçalho de `controle-da-tela.requisitos.txt`.

## Como adicionar uma nova CLI/Provider

1. Criar adapter em `app/electron/services/adapters/{nome}-adapter.cjs`.
2. Registrar no `app/electron/services/providers/terminal-adapter-registry.cjs`.
3. Adicionar ao catálogo em `app/electron/core/cli-detector.cjs`.
4. Criar testes unitários.
5. Documentar o comportamento em um guia vigente de `docs/` e atualizar o
   índice de [`docs/README.md`](../README.md) se uma nova página for criada.

---

## Como rodar em cada SO

| SO | Comando |
|----|---------|
| Linux | `npm run dev` (nativo) |
| Windows | `npm run dev` (requer Git Bash ou terminal com npm) |
| macOS | `npm run dev` (requer Xcode Command Line Tools) |

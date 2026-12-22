# Sessões do GitHub por agente — design

- **Data:** 01/12/2026
- **Autor:** Login no AI Core (Claude Code, Opus 5.5), em brainstorm com Felipe
- **Estado:** aguardando aprovação do Felipe

## Intenção e porquê

O GitHub Desktop só mantém uma conta logada por vez. Quem trabalha com mais de uma conta (pessoal,
trabalho, cliente) vive fazendo logout/login, e qualquer troca derruba a conta de todo o resto. O
AI Core já resolveu esse mesmo problema para as CLIs de IA (Claude, Codex, Gemini): uma pasta de
login por conta, todas autenticadas ao mesmo tempo, e cada terminal nasce na conta escolhida.

Esta feature leva o mesmo modelo para o GitHub: **várias sessões do GitHub logadas ao mesmo tempo
no app, uma sessão global padrão, e cada agente nasce numa sessão** — que define com qual conta ele
faz commit (autor), fetch/pull/push (credencial) e usa o `gh` (PRs, issues, Actions).

## Objetivos

1. Cadastrar várias sessões do GitHub, cada uma logada de forma independente, sem logout entre elas.
2. Uma **sessão global** escolhida nas configurações, trocável a qualquer momento.
3. No formulário "Criar → Agente", um campo **Conta do GitHub** logo abaixo de "Conta", que já vem
   em **"Padrão (sessão global)"** e lista as sessões logadas para escolher outra por conveniência.
4. O agente **nasce** com a sessão escolhida e fica nela; trocar é feito pela pessoa nas
   configurações do agente (vale no próximo reinício do terminal).
5. O painel de Git do app (beta) e o Fetch All passam a usar a **sessão global**.

## Não-objetivos (fora desta entrega)

- O repositório **não** lembra a conta (decisão do Felipe: a escolha é do agente, com padrão global).
- Seletor de sessão próprio no painel de Git — o painel é beta e quase não é usado; usa a global.
- GitHub Enterprise, GitLab, Bitbucket. Só `github.com`.
- Chaves SSH por conta. Remotes `git@github.com:` são atendidos convertendo para HTTPS só no processo.
- Recursos do GitHub Desktop além de contas (análise de merge, monitoramento, histórico visual).

## Anti-objetivos (se acontecer, falhou mesmo "funcionando")

- **Mexer no estado global da pessoa**: `~/.gitconfig`, o login global do `gh`, o Credential
  Manager. Um terminal comum fora do app tem que continuar exatamente como antes.
- **O app ler ou guardar o token.** O token mora onde o `gh` o grava (o `hosts.yml` da pasta da sessão); nunca vai para o renderer,
  argv, log, arquivo de contexto ou `cli-accounts.json`.
- **Cair em outra conta em silêncio.** Se a sessão escolhida estiver deslogada ou removida, o agente
  não abre "com a global mesmo": a abertura é recusada com o motivo (mesmo princípio de
  `account-chain-service.cjs`, que nunca cai para o Login do sistema).
- Commit com autor de uma conta e push com credencial de outra no mesmo terminal.

## Restrições

- `gh` é pré-requisito (2.88.0 instalado nesta máquina, logado via keyring). Sem `gh`, a seção
  mostra o aviso de instalação (`winget install GitHub.cli`) e o campo do agente só oferece o
  comportamento atual.
- Processo vivo nunca troca de conta (regra já vigente para as contas de CLI): o ambiente de um
  terminal é fixado quando ele nasce.
- Windows é a plataforma principal; macOS/Linux devem funcionar pelo mesmo mecanismo (só env vars).

## Abordagens consideradas

| | Abordagem | Troca | Decisão |
|---|---|---|---|
| **A** | **Pasta de login do `gh` por sessão** (`GH_CONFIG_DIR`) + git configurado por variável de ambiente para pedir a credencial ao `gh` | App nunca vê o token; cobre commit, push e `gh`; depende do `gh` instalado | **Escolhida pelo Felipe** |
| B | Token (PAT ou OAuth feito pelo app) cifrado no `safeStorage`, injetado como `GH_TOKEN` | Sem dependência do `gh`, mas o app passa a guardar um segundo segredo (contraria a decisão registrada em `cli-account-store.cjs`) e cuida de validade/renovação | Descartada |
| C | Chave SSH por conta + `GIT_SSH_COMMAND` | Só push/pull; não cobre `gh` nem remote HTTPS; cadastro manual da chave | Descartada |

## O que foi decidido (pelo Felipe)

1. Escolha **por agente**, com padrão **sessão global**; o projeto não lembra conta.
2. O agente não troca de sessão sozinho; trocar é ação da pessoa.
3. Painel de Git e Fetch All usam a sessão global.
4. Abordagem A.
5. Login simples e intuitivo como a tela "Accounts" do GitHub Desktop, mas com várias contas ao
   mesmo tempo — a pessoa nunca lida com chave nem token.
6. Se uma ação exigir outra conta, o agente pede pelo AI Core; o painel oferece "Aprovar esta
   ação" e "Liberar o agente para usar a conta".

## Desenho

### Mecanismo (o coração da feature)

Um terminal de agente com uma sessão recebe, **somente no ambiente daquele processo**:

```
GH_CONFIG_DIR = <userData>/cli-profiles/github/<sessionId>
GIT_AUTHOR_NAME / GIT_COMMITTER_NAME   = nome da sessão
GIT_AUTHOR_EMAIL / GIT_COMMITTER_EMAIL = e-mail de commit da sessão
GIT_CONFIG_COUNT + GIT_CONFIG_KEY_n / GIT_CONFIG_VALUE_n:
  credential.https://github.com.helper = ""                       (zera helpers herdados p/ github.com)
  credential.https://github.com.helper = !"<caminho do gh>" auth git-credential
  url.https://github.com/.insteadOf    = git@github.com:
  url.https://github.com/.insteadOf    = ssh://git@github.com/
```

E **sem** `GH_TOKEN`, `GITHUB_TOKEN`, `GH_ENTERPRISE_TOKEN` e `GITHUB_ENTERPRISE_TOKEN` herdados —
elas venceriam o `GH_CONFIG_DIR` (mesma lógica de `CREDENCIAIS_HERDADAS` em
`cli-account-profiles.cjs`). Se o ambiente herdado já tiver `GIT_CONFIG_COUNT`, as entradas novas
são **acrescentadas** depois das existentes, nunca sobrescritas.

`GIT_CONFIG_*` tem precedência de linha de comando: vale mesmo que o repositório ou o
`~/.gitconfig` digam outra coisa, e não grava nada em disco.

**"Login do sistema"** continua existindo como opção (e é o valor da global enquanto nenhuma sessão
for cadastrada): nada é injetado, comportamento idêntico ao de hoje.

### Cadastro das sessões

- **Recomendação ao construtor:** reaproveitar `cli-account-store.cjs` com um provider `github` e
  isolamento `{ kind: 'env-dir', variable: 'GH_CONFIG_DIR' }` em `cli-account-profiles.cjs`. O
  store já resolve registro atômico, pasta por conta, nome duplicado e remoção confirmada que lista
  os terminais vivos. O env extra (git/autor) é montado à parte, num módulo pequeno no molde de
  `notion-agent-env.cjs`.
- **Adicionar sessão — sem terminal, sem token à vista (pedido do Felipe: "simples como o login do
  GitHub Desktop, sem se preocupar com chaves e tokens"):** o botão **Entrar no GitHub.com** roda,
  em segundo plano e sem janela, `gh auth login --hostname github.com --git-protocol https --web
  --clipboard --insecure-storage --scopes workflow` com o `GH_CONFIG_DIR` da sessão nova. O app lê da saída do `gh` o código de uso
  único, mostra-o grande no diálogo (já copiado), abre o navegador em `github.com/login/device`
  (respondendo o "Press Enter" do `gh` pelo stdin) e fica em "Aguardando autorização no
  navegador…". Quando o `gh` termina, o diálogo vira "Conectado como `<login>`". Cancelar mata o
  processo e apaga a pasta. O diálogo nunca mostra token, escopo nem pede chave.
  - **Proteção do estado global durante o login:** o processo do `gh auth login` roda com
    `GIT_CONFIG_GLOBAL` apontando para um arquivo descartável dentro da pasta da sessão. Se o `gh`
    tentar configurar o git ("Authenticate Git with your GitHub credentials"), escreve lá, não no
    `~/.gitconfig` da pessoa. **Medir** se o `gh` em modo sem TTY pergunta/configura isso.
  - **Medir antes de construir:** que o `gh` 2.88 aceita esse fluxo sem TTY (stdin em pipe) e o
    formato exato da linha do código na saída. Se não aceitar, o fallback é rodar o mesmo comando
    num pseudo-terminal invisível (o app já usa `node-pty`), nunca mostrar um terminal à pessoa.
- **Depois do login:** o app consulta `gh api user` (com o `GH_CONFIG_DIR` da sessão) e grava só
  dados inertes: `login`, `id`, `name`, URL do avatar e o e-mail de commit. Padrão do e-mail:
  `<id>+<login>@users.noreply.github.com` (não vaza e-mail pessoal e é aceito pela regra de privacidade
  do GitHub). Nome/e-mail de commit são editáveis num menu "⋯" da conta — escondido, porque o
  padrão já funciona e a tela principal fica limpa.
- **Mesma conta duas vezes no app é recusado** (mesmo `id`): não teria utilidade e confundiria a
  escolha no formulário.
- **Token na pasta da sessão** (`--insecure-storage`, decisão do Felipe — ver Riscos).
- **Status:** `gh auth status --hostname github.com` com o `GH_CONFIG_DIR` da sessão → logada /
  deslogada / `gh` ausente.
- **Remover:** confirmação que nomeia os terminais vivos na sessão (padrão do store), depois
  `gh auth logout --hostname github.com --user <login>` naquela pasta, depois apaga a pasta.
  (Mudou em 22/12/2026: só apaga a pasta. Ver a correção em "Riscos".)

### Onde a pessoa mexe

- **Configurações globais** (mesma área das contas das CLIs): seção **GitHub**, inspirada na tela
  "Accounts" do GitHub Desktop, mas com várias contas:

  ```
  GitHub.com
  Entre com suas contas do GitHub. Todas ficam conectadas ao mesmo tempo.

   (avatar) pessoa-a           Pessoa Exemplo     ● Global     ⋯
   (avatar) pessoa-trabalho    Pessoa (Empresa)   [Usar como global]  ⋯

   [ Entrar no GitHub.com ]        ← vira "Adicionar outra conta" quando já há uma
  ```

  Sem nenhuma conta, a tela é só o texto e o botão, como no GitHub Desktop. O menu "⋯" tem
  "Nome e e-mail dos commits" e "Sair desta conta". A global é marcada com um clique; "Login do
  sistema" (nada injetado) fica como opção no próprio menu de global, para quem quiser voltar ao
  comportamento de hoje. Sem `gh` instalado, o botão vira **Instalar GitHub CLI** usando o mesmo
  fluxo de instalação que o app já usa para as CLIs oficiais, se couber; senão, o aviso com o
  comando.
- **Formulário Criar → Agente:** campo **Conta do GitHub** abaixo de "Conta":
  `Padrão (sessão global: <login>)` · cada sessão logada · `Login do sistema`. Sessões deslogadas
  aparecem desabilitadas com o motivo.
- **Configurações do agente (bloco de terminal):** o mesmo campo; mudar vale no próximo reinício do
  terminal, e a interface diz isso.
- **Presets:** salvam a escolha do campo. Preset que aponta para sessão removida abre o formulário
  com o campo em "Padrão" e um aviso visível — não abre direto.
- **Time (4 agentes)** e **sub-agentes** abertos por um agente/coordenador herdam a sessão **já
  resolvida** de quem os abriu (não o `'default'`): filho commita com a mesma conta do pai mesmo
  que a global tenha mudado. Sessão do pai deslogada → filho recusado com motivo. *(Chamada minha.)*
- **Quem mais recebe a sessão** *(chamada minha)*: qualquer terminal aberto pelo formulário (com ou
  sem agente) recebe a escolha do campo; o bloco de conversa do Claude sem tela
  (`claude-api-sessions.cjs`) e os gits internos do app (`git-service.cjs`, Fetch All,
  `system-design-service.cjs`) seguem a **global**.

### Resolução da escolha

- O terminal guarda a **escolha** (`'default'`, `'system'` ou o id da sessão), não o resultado.
  `'default'` resolve para a global **no momento em que o processo nasce** (abertura ou reinício).
- Trocar a global não afeta processos vivos; afeta quem nascer depois.
- Na abertura, sessão escolhida (ou a global) deslogada/inexistente → abertura recusada com motivo.

### O agente sabe em qual conta está

O contexto de identidade do agente ganha uma linha: "Sua sessão do GitHub neste terminal é
`<login>`. Não troque de conta; se uma ação exigir outra conta, use `felixo github pedir`."

### Ação com outra conta, a pedido do agente (decisão do Felipe)

O agente fica na conta dele, mas pode **pedir ao AI Core** para rodar uma ação com outra sessão:

```
felixo github pedir --conta felipe-trabalho --motivo "push no repo do cliente" -- git push origin main
```

- Usa a fila de pedidos que já existe (`fetch-all/agent-requests.cjs` + `agent-request-watcher.cjs`,
  o mesmo trilho do `felixo canvas escrever`), com skill nova no catálogo de skills do app.
- Só `git` e `gh` são aceitos; qualquer outro executável é recusado antes de virar pedido.
- O painel de aprovações mostra: agente, conta pedida, comando exato, pasta e motivo, com dois
  botões: **Aprovar esta ação** (roda só este comando) e **Liberar o agente para usar a conta**
  (este e os próximos pedidos *deste agente* para *esta conta* são auto-aprovados até o terminal
  dele fechar). Recusar também é um botão.
- Quem roda é o **processo principal do app**, com o env da sessão pedida, no diretório do agente;
  stdout/stderr e código de saída voltam para o agente pela fila. O terminal do agente **nunca**
  recebe a outra sessão — só o resultado.
- Cada pedido fica registrado no arquivo da fila (pediu/resolveu/estado/resultado), que já é a
  auditoria desse trilho.
- Sessão pedida inexistente ou deslogada: o pedido falha com o motivo, sem cair em outra conta.

### Painel de Git e Fetch All

`runGit` (`git-service.cjs`) e o git do Fetch All passam a rodar com o mesmo env montado para a
**sessão global** (ou nada, se a global for Login do sistema). Sem seletor no painel. Global
deslogada/removida → a operação falha com o motivo ("a conta global X saiu; entre de novo ou
escolha outra global"), sem cair no Login do sistema. *(Chamada minha, coerente com o anti-objetivo.)*

### Escopos pedidos no login *(chamada minha)*

Os mesmos do login atual do `gh` do Felipe: `repo`, `read:org`, `gist`, `workflow`
(`gh auth login --scopes workflow` soma ao padrão). Sem `workflow` o GitHub recusa push que mexe
em `.github/workflows/`, o que um agente faz com frequência.

## Contratos afetados

- `pty-ipc-handlers.cjs` / `pty-process-manager.cjs`: novo campo opcional `githubSessionChoice` no
  spawn, ao lado de `accountId` e `notionConnectionId`. Ausente = `'default'`. Não quebra nada.
- Dados do nó de terminal e presets: campo novo opcional; nós e presets antigos seguem como
  `'default'` — e como a global nasce "Login do sistema", **nada muda para quem não cadastrar
  sessão**.
- Fetch All / painel: mesmo contrato de IPC; só o env do processo git muda.

## Riscos

- **Fetch All com uma conta só:** repositórios de outra conta podem falhar no fetch/push com a
  global. É consequência da decisão 3; o erro já é classificado por `core/git-failure.cjs`
  (`login`). Mitigação futura possível: seletor no painel (fora do escopo).
- **Keyring do `gh` — resolvido por decisão do Felipe:** o keyring do `gh` usa a chave
  `gh:github.com` (+ usuário, + entrada "ativa" vazia) **independente** do `GH_CONFIG_DIR`, então
  é compartilhado com o `gh` global da pessoa: logar pelo app trocaria a conta ativa global, e sair
  pelo app de uma conta que também está no `gh` global apagaria o login global. Por isso **todo
  login do app usa `--insecure-storage`**: o token mora no `hosts.yml` da pasta da sessão, dentro
  de `cli-profiles` — o mesmo regime das contas do Claude (`.credentials.json`) e do Codex
  (`auth.json`) que já existem lá. O app nunca lê esse arquivo; "Sair desta conta" roda
  `gh auth logout` naquela pasta (só mexe no `hosts.yml` dela) e apaga a pasta. A conta do `gh`
  global **pode** ser cadastrada no app. **Medir** na 2.88 instalada, com `GH_CONFIG_DIR`
  temporário, que `--insecure-storage` não toca o keyring nem no login nem no logout.
  A duplicata por `id` passa a ser conferida só entre sessões do app (não há mais conflito com o
  global).
- **Correção (22/12/2026):** `gh auth logout` apaga a entrada do cofre por host e login mesmo
  numa pasta que usou `--insecure-storage`, então sair no app deslogava o `gh` da pessoa na mesma
  conta. "Sair desta conta" passou a só apagar a pasta. Medido por `app/scripts/gh-cofre-sonda.cjs`.
- **Caminho do `gh` com espaço** (`C:\Program Files\GitHub CLI\gh.exe`) dentro do valor do helper:
  aspas obrigatórias; testar no Windows de verdade.
- Isolamento `env-home` do Gemini espelha `.gitconfig`; como `GIT_CONFIG_*` vence arquivo, não
  conflita — mas vale um teste do Gemini com sessão.

## Critérios de aceite

- [ ] Adicionar uma conta é: clicar "Entrar no GitHub.com" → colar o código já copiado no
      navegador → autorizar. Nenhum terminal aparece e nenhum token/chave é pedido ou mostrado.
- [ ] Depois de logar uma conta pelo app, `~/.gitconfig` e `gh auth status` global seguem iguais.
- [ ] Duas sessões logadas ao mesmo tempo; dois agentes abertos, um em cada; `git commit` em cada
      um sai com o autor da sua sessão; `git push` de cada um autentica com a sua conta.
- [ ] `gh api user --jq .login` em cada terminal devolve a conta da sessão dele.
- [ ] Terminal comum fora do app: `git config --global -l` e `gh auth status` idênticos a antes.
- [ ] Agente em "Padrão" segue a global; trocar a global não altera agente vivo e vale no reinício.
- [ ] Sessão deslogada: abrir agente nela é recusado com motivo; nada cai em outra conta.
- [ ] Remote `git@github.com:` faz push pela sessão (convertido para HTTPS no processo).
- [ ] Sem `gh` instalado: aviso de instalação, campo só com Login do sistema, nada quebra.
- [ ] Token não aparece em renderer, argv, logs, `cli-accounts.json` nem arquivo de contexto.
- [ ] Painel de Git e Fetch All usam a global.

## Testes e documentação

- Testes unitários do montador de env (Login do sistema, sessão, `GIT_CONFIG_COUNT` herdado,
  remoção de `GH_TOKEN`/`GITHUB_TOKEN`, caminho do `gh` com espaço), da resolução
  `default/system/id`, da recusa de sessão deslogada e da duplicata por `id`.
- Teste de integração com repositório git local + remote falso validando autor e helper efetivos
  (`git var GIT_AUTHOR_IDENT`, `git config --get-all credential.https://github.com.helper`).
- Validação manual com duas contas reais e o app rodando (`felixo devtools`).
- README (seção de contas), `IA.md` (entrada datada) e o inventário do canvas se ele listar campos
  do formulário.

## Deixado para o construtor

Nomes de arquivos/funções, layout exato dos campos, se a seção GitHub vira aba ou bloco dentro de
"Contas", textos de interface, e a forma de passar o env da global ao painel/Fetch All — seguindo
os padrões do código ao redor.

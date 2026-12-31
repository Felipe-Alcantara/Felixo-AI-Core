# Sessões criadas no celular aparecem no canvas

Data: 2026-12-30. Tamanho: projeto médio. Aprovado pelo Felipe em 30/12/2026.

## O que é e por quê

A pessoa toca em **+** no app do Claude no celular, escolhe uma pasta do computador dela e escreve. A conversa aparece sozinha no canvas do Felixo AI Core e se atualiza ao vivo. Serve para começar um trabalho longe do computador e encontrá-lo organizado no PC.

## Objetivos

- O botão **+** do app do celular continua sendo o jeito de começar.
- A sessão aparece no canvas como um bloco, sem nenhum clique no PC.
- É a mesma conversa nos dois lados: o bloco lê a própria conversa do celular, não uma cópia.
- Funciona em qualquer computador que rode o AI Core, não só no de quem pediu.

## Fora do escopo

- Digitar no bloco. No PC é só leitura.
- Sessões criadas em outro destino do app (Claude Desktop, nuvem, outro computador).
- Codex, Gemini e outros agentes.
- Funcionar com o AI Core fechado.
- Levar para essas sessões os MCPs instalados pelo AI Core. O servidor não aceita `--mcp-config`, e o Claude do celular usa só os MCPs da própria pessoa.

## Como a pessoa usa

### Ligar

Em Configurações há uma seção "Sessões do celular", desligada por padrão, com:

- **Chave liga/desliga.**
- **Conta do Claude.** O celular precisa estar na mesma conta.
- **Pastas que o celular pode abrir.** Ao ligar, o app sugere pastas a partir dos projetos da pessoa: a pasta-mãe que agrupa vários projetos vale mais que uma entrada por projeto. A pessoa adiciona e remove. Cada pasta mostra quantos projetos cobre e que gasta memória. A pasta pessoal nunca é sugerida (o Claude não guarda a confiança nela).

Numa pasta-mãe, a pessoa diz o projeto na primeira mensagem ("no Felixo AI Core, arrume o login").

Na primeira vez, o Claude pergunta se pode ligar o Remote Control e se confia na pasta. O app abre um terminal com `claude remote-control` para a pessoa responder, como já faz nas sessões na nuvem.

### Permissão

Segue a preferência que o app já tem para agentes novos ("acesso total"): ligada, o Claude do celular age sem perguntar; desligada, ele pergunta no celular. A seção mostra em qual dos dois está. Não há opção nova.

As regras que todo agente do app recebe continuam valendo: mesmo em acesso total, alterar algo no Gmail, no Drive ou na Agenda pergunta, e enviar e-mail fica bloqueado.

### Mudar com conversa em andamento

Desligar a função, tirar uma pasta, trocar a conta ou desligar o acesso total vale na hora: o app avisa que as conversas do celular abertas naquelas pastas serão encerradas e pede confirmação. Ligar acesso total ou adicionar pasta não interrompe ninguém.

### No canvas

```
┌ Celular · Arrume o login ─────────────┐
│ Você:   Arrume o login                │
│ Claude: Vou olhar o arquivo...        │
│         ▸ Leu auth/login.ts           │
│ ● trabalhando                         │
└───────────────────────────────────────┘
```

- O bloco nasce quando a primeira mensagem chega. Sessão sem mensagem não vira bloco.
- O título é o começo da primeira mensagem.
- Mostra as mensagens dos dois lados e uma linha por ferramenta usada.
- Estado: trabalhando, esperando a pessoa no celular, parado ou encerrado.
- Só leitura. Fechar o bloco não encerra a conversa, e o bloco não volta sozinho.
- Ao reabrir o app, o bloco continua lá, com o que está gravado no disco.

### Computador acordado

O **+** só funciona com o computador acordado. Enquanto a função está ligada, o app impede a suspensão, também na bateria (`powerSaveBlocker`), e a seção avisa que isso gasta bateria. A tela pode apagar normalmente.

## Como funciona

1. Para cada pasta escolhida, o app roda `claude remote-control --spawn same-dir`, com `--permission-mode`, um `--settings` e um nome reconhecível. O processo principal cuida de ligar, religar com espera crescente e encerrar junto com o app.
2. O `--settings` é um arquivo próprio do servidor, que não muda com ele no ar (se mudar, sessões novas não abrem). Põe ganchos que avisam o app e as regras de proteção do app.
3. O gancho entrega o id, a pasta e o caminho do arquivo da conversa. O app usa esse caminho, lê as mensagens e acompanha as mudanças.
4. Um tipo novo de bloco mostra a conversa, reaproveitando a lista de mensagens de `ChatThread`. O leitor de `claude-conversation-transcript.cjs` hoje devolve um texto único e precisa passar a entregar as mensagens.

## Exigências do código de hoje

- `discoverClaudeSessions` e `listClaudeEntries` varrem subpastas: excluir as conversas do celular, para um terminal não as adotar e criar uma segunda sessão.
- A preferência de acesso total fica na interface; o processo principal precisa recebê-la.
- `--settings` no servidor exige Claude Code 2.1.321 ou mais novo: conferir a versão e explicar.
- Precisa de login claude.ai com plano pago; chave de API não serve.

## Conversa não se perde ao fechar o app

Pela documentação, com `--no-create-session-in-dir` o Claude Code arquiva as sessões quando o servidor para. Por isso o app **não** usa essa opção, ao custo de uma sessão vazia por pasta no celular. Religar com `--continue` traz as sessões de volta por cerca de 4 horas. Depois disso, a conversa fica no bloco do PC, só para leitura.

## O que foi medido (30/12/2026, Claude Code 2.1.358, Windows)

- A sessão criada pelo celular é um processo sem tela, filho do servidor (`--print --sdk-url`, entrada `sdk-cli`).
- `SessionStart`, `UserPromptSubmit` e `Stop` do `--settings` disparam nela.
- A conversa fica em `projects/<pasta>/<id>/remote-control/<id>.jsonl`, e não no lugar de um terminal comum.
- Retomar essa sessão num terminal (`--resume <id> --remote-control`) copia o histórico para outro arquivo e cria uma segunda sessão no celular. Por isso o bloco é só leitura.

## A medir na primeira tarefa

- Se o gancho `Notification` dispara (o estado "esperando" depende dele).
- Se `bypassPermissions` vale nas sessões criadas pelo celular.
- O que acontece com a conversa ao parar e religar o servidor, sem a opção acima.
- A memória de um servidor parado (estimativa: 200 a 300 MB).
- macOS e Linux.

## Abordagens consideradas

- **Sessão em espera:** o app deixa um terminal com Remote Control pronto, e a pessoa o abre no celular. Terminal de verdade e mesma conversa, mas sem o botão **+**. Recusada: o pedido é usar o **+**.
- **Botão + com bloco espelho (escolhida):** mantém o gesto e a conversa única; no PC só se lê.
- **Botão + com terminal copiado:** terminal de verdade, mas o celular passa a ter duas entradas. Recusada.

## Riscos

- O formato do arquivo da conversa e a pasta `remote-control` são internos do Claude Code. Se mudarem, o bloco diz que não conseguiu ler e a conversa segue normal no celular.
- Com "acesso total", quem tiver o app do celular da pessoa executa comandos no computador dela. A seção diz isso.
- Cada pasta ligada é um processo a mais. Mostrar o número real medido.

## Deixado para quem constrói

- Desenho visual do bloco e da seção.
- Como os ganchos avisam o app (arquivo observado ou canal local).
- Política de religar o servidor.

## Como se prova

Testes com um servidor e uma conversa de mentira; app empacotado nos três sistemas; e, no fim, um teste com o celular de verdade.

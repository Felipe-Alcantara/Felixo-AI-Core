---
name: abrir-agentes-por-task
description: Coordenar um lote de tasks pedindo ao app um agente por task, com `felixo canvas abrir-agentes`. Use quando você é o coordenador (orquestrador) de várias tasks e a pessoa quer cada uma num terminal visível; você propõe a lista, a pessoa aceita no canvas e o app abre os terminais, dentro dos tetos do orquestrador. Você coordena, não executa nenhuma das tasks.
---

# Abrir um agente por task (coordenador)

Quando você coordena várias tasks, não execute nenhuma delas. Peça um agente por
task com o comando `felixo`: o pedido aparece no painel de aprovações do canvas,
a pessoa aceita, e o app abre um terminal por task, já com a task como contexto.

Escreva as tasks num arquivo JSON, numa pasta temporária (não no repositório), e
mande o caminho dele:

```bash
felixo canvas abrir-agentes --arquivo=<pasta temporária>/tasks.json
```

```json
[
  { "titulo": "Revisar o README", "contexto": "Objetivo: conferir os comandos do README.\nArquivo: README.md.\nAceite: cada comando roda como está escrito." },
  { "titulo": "Testar o login", "contexto": "Só ler e testar; não publicar nada." },
  { "titulo": "Medir o bundle" }
]
```

- `titulo` tem até 120 caracteres. `contexto` (até 20.000) é tudo o que aquele
  agente recebe além do título: escreva de modo que ele execute a task sem
  precisar de você (objetivo, arquivos, critério de aceite). Quebra de linha
  dentro do JSON é `\n`.
- **Até 20 tasks por pedido.** Com `--json`, o comando devolve o pedido
  registrado.
- Task só com título também pode ir como argumento
  (`felixo canvas abrir-agentes "Task A" "Task B"`). Não ponha quebra de linha
  dentro de um argumento: no Windows o comando é cortado ali, e o resto das
  tasks se perde sem erro.
- O comando **só registra e devolve na hora**, com o id do pedido e
  `Tasks: N`: confira que N é o número que você mandou. Nada abre sozinho: a
  pessoa aceita ou recusa no painel de aprovações.

## Acompanhar o desfecho

```bash
felixo canvas ver-pedido <id>
```

O estado diz o que aconteceu:

- `pendente`: a pessoa ainda não decidiu. **Não repita o pedido** enquanto ele
  estiver pendente; avise a pessoa em texto e espere. Com o "Teto de custo"
  atingido o pedido também fica assim: só a pessoa passa dele, no painel.
- `aceito`: quantos agentes abriram (`N agente(s) aberto(s)`). Cada linha
  `recusada: <task> — <motivo>` é uma task que o app deixou de fora por um teto
  do painel Orquestrador:
  - **"Agentes por rodada"**: depois que os agentes abertos avançarem, **peça de
    novo só as recusadas** (um arquivo novo só com elas e o mesmo contexto). Não
    tente passar o limite dividindo o pedido.
  - **"Agentes no total"** (conta os abertos dentro dos "Minutos de execução"):
    pedir agora não adianta. Diga à pessoa quais ficaram de fora e por quê, e
    peça quando ela aumentar o teto ou o prazo passar.
- `recusado pela pessoa`: ela não quer esses agentes. Não repita o pedido sem
  ela pedir; pergunte o que fazer.
- `recusado pelo app`: o motivo vem no texto (por exemplo, o orquestrador está
  em "Somente leitura" ou o teto de "Agentes no total" acabou). Mostre o motivo
  à pessoa em vez de tentar contornar.
- `expirou`: ninguém respondeu em 1 hora; o app não mostra mais o pedido.

## O que você NÃO faz

- Não executa nenhuma das tasks: nem a primeira, nem "só para adiantar". Cada
  task é do agente que o app abrir para ela.
- Não abre terminais por outro caminho para driblar o aceite ou os tetos.
- Não trata o aceite como autorização para nada além de abrir os agentes.
- Os agentes abertos recebem só a task deles. Para saber como andam, use
  `felixo canvas listar` e `felixo canvas ler <id>` (só leitura).

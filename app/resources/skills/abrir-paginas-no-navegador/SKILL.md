---
name: abrir-paginas-no-navegador
description: Pedir ao app Felixo AI Core para abrir uma URL http(s). A pessoa confirma no app e escolhe o navegador do sistema ou um bloco Página Web no canvas. Use quando precisar mostrar uma página.
---

# Abrir páginas no navegador pelo app

O terminal do canvas não tem acesso direto ao processo principal do Electron.
Use o comando `felixo`: ele deixa uma intenção JSON na mesma fila local que o
Fetch All já usa, e o app atende essa intenção.

**Nada abre sem a pessoa.** O app mostra o pedido num cartão, com o endereço
inteiro, e a pessoa escolhe: abrir no navegador, abrir como Página Web ou
recusar. O comando devolve na hora, sem esperar a escolha, e o pedido expira
em 1 h sem resposta. Os dois jeitos abaixo só mudam o destino **sugerido**,
que vem destacado no cartão. Diga à pessoa que o pedido está esperando por
ela no app.

## Sugerir o navegador externo

```bash
felixo browser open https://example.com
```

## Sugerir a página embutida no canvas

```bash
felixo browser open https://example.com --embedded
```

O equivalente em português é `felixo navegador abrir ... --embutido`. Se a
pessoa escolher a Página Web, o app cria o bloco no canvas, numa área livre, e
persiste a URL.

### Perfil do navegador interno

Cada bloco Webpage pertence a um **perfil** do navegador interno, e perfis
diferentes têm logins (cookies, sessões) separados — por exemplo "Trabalho" e
"Pessoal". Sem perfil, o bloco abre no **Padrão**, que é o que já existia.

```bash
felixo browser open https://example.com --embedded --profile=Trabalho
```

- Escreva `--profile=Nome` colado, sem espaço (`--profile="Conta Pessoal"`
  quando o nome tem espaço). O equivalente em português é `--perfil=Nome`.
- Só vale junto de `--embedded`; no navegador do sistema o comando recusa.
- O perfil **precisa existir** (quem cria é a pessoa, no cabeçalho do bloco).
  Um perfil inexistente falha — o comando não cai no Padrão, porque isso
  abriria a página numa sessão logada que você não escolheu.
- `felixo browser status <id>` diz se o pedido falhou por perfil inexistente.

O comando aceita somente URLs `http://` e `https://`. Não tente passar
`file:`, `javascript:`, `data:` ou um comando de shell: eles são recusados na
fronteira do pedido.

## Acompanhar

O comando imprime um id. Consulte o resultado para saber o que aconteceu:
ainda esperando, aberto (no navegador ou na Página Web) ou recusado — e por
quem.

```bash
felixo browser status <id>
felixo browser status <id> --json
```

- **Recusado pela pessoa** (`recusadoPor: "pessoa"` no `--json`): é a
  resposta dela. Não repita o pedido sem ela pedir.
- **Recusado pelo app** (`recusadoPor: "app"`): a pessoa não chegou a ver o
  pedido. O motivo vem junto (URL fora da web, perfil inexistente, pedido
  malformado); corrija-o antes de pedir de novo.
- **Expirou** (`recusadoPor: "app"` com `expirou: true`): ninguém respondeu
  em 1 h e o pedido saiu do app. Pergunte à pessoa antes de pedir de novo.

Não crie outro servidor, socket ou mecanismo de IPC para abrir páginas. A
integração deve continuar usando a fila `userData/agent-requests`, compartilhada
com o Fetch All.

## Olhar um bloco Página Web (captura e DOM)

Com um bloco Página Web já aberto no canvas (o id sai de `felixo canvas
listar`), você pode pedir para **olhar** a página. Só olhar: não existe
ler cookie, senha nem valor de campo. Clicar e digitar existem à parte, na
seção "Clicar e digitar" abaixo.

```bash
felixo browser capture <id-do-bloco>   # PNG da página; imprime o caminho, o tamanho e o devicePixelRatio
felixo browser read <id-do-bloco>      # elementos interativos (papel, nome, retângulo) e o texto visível
```

- O comando **bloqueia** até a pessoa clicar em **Permitir** no cartão do app
  (até 90 s por vez). Cada permissão vale para um pedido, a não ser que a pessoa
  tenha liberado este agente nas Configurações.
- A página pode estar logada como a pessoa: peça só o que a tarefa precisa e
  não repita o pedido depois de uma recusa dela (código de saída 3).
- Os retângulos do `read` estão em pixels CSS da página (o espaço do
  `getBoundingClientRect`), não do canvas. Na captura, divida os pixels da
  imagem pelo `devicePixelRatio` para voltar a esse espaço.
- Tokens no texto e nos endereços saem redigidos, e os endereços vêm sem
  query nem hash.
- Código 1 = ninguém respondeu ainda. Rode o mesmo comando de novo para continuar
  esperando o mesmo pedido (`felixo browser status <id> --json` só confere).

## Clicar e digitar num bloco Página Web

```bash
felixo browser click <id-do-bloco> <x> <y>    # x,y em pixels CSS da página (os retângulos do read)
felixo browser type <id-do-bloco> "<texto>"   # digita no campo em foco: clique nele antes
```

- A pessoa libera o bloco por uma **sessão curta de 5 minutos** no cartão do
  app. Sem sessão o comando bloqueia até ela permitir (código 3 se recusar: não
  repita); com sessão age na hora. O bloco mostra uma faixa com o tempo e um
  botão para encerrar. Acabou o tempo, peça de novo.
- Campo de senha, de pagamento (`autocomplete` `cc-*`, nomes como `cardnumber`,
  `cvv`) ou quadro interno: **cada digitação** pede a confirmação da pessoa,
  mesmo dentro da sessão. Peça só quando for necessário.
- O texto digitado nunca volta na saída nem fica registrado; o resultado diz só
  quantos caracteres foram. Confira o efeito com `capture` ou `read`.
- Não há rolagem, teclas especiais nem log de rede ainda.

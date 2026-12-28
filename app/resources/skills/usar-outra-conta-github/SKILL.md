---
name: usar-outra-conta-github
description: Pedir à pessoa que usa o Felixo AI Core para rodar UM comando git ou gh com outra conta do GitHub, com `felixo github pedir`. Use só quando o seu terminal está numa conta que não tem acesso ao que a tarefa exige (push no repositório de outro dono, organização, fork) e a pessoa não disse para trocar de conta.
---

# Usar outra conta do GitHub, a pedido

Seu terminal já nasceu numa conta do GitHub (a escolhida para você ou a
global do app). **Isso é o normal: use essa conta.** Este comando é a exceção,
para quando a tarefa exige acesso que ela não tem e a pessoa tem outra conta
logada no app.

```bash
felixo github pedir --conta felipe-trabalho --motivo "push no repo do cliente" -- git push origin main
felixo github pedir --conta felipe-trabalho --motivo "listar PRs da organização" -- gh pr list --repo cliente/app
```

- `--conta`: o login (ou o id) da sessão do GitHub, como aparece em
  Configurações > GitHub.
- `--motivo`: uma frase que a pessoa lê antes de aprovar. Diga o porquê, não
  só o quê.
- Depois de `--` vem o comando, intacto: só `git` ou `gh`, sem shell (não
  funciona `&&`, `|`, redirecionamento nem variável). Um comando por pedido.
- O comando roda **no app**, na pasta onde você está, com a conta pedida. Seu
  terminal nunca recebe essa conta, nem o token: só o resultado.
- O comando **bloqueia** até a pessoa decidir (até 5 minutos). Rode-o e
  espere; não abra outro em paralelo.

## Saída e códigos de saída

O stdout e o stderr são os do comando (tokens saem mascarados e a saída é
cortada em 200 KB). O código de saída é o **do próprio comando**, mais:

- `3`: a pessoa (ou o app) recusou. **Não repita sem a pessoa pedir.** Se o app
  recusou, o texto diz o motivo (conta inexistente, conta que saiu): corrija e
  só então peça de novo.
- `1`: ninguém respondeu ainda (o comando espera 90 s). Rode **o mesmo comando**
  de novo para continuar esperando o mesmo pedido; ele não roda duas vezes.
- `2`: uso errado (falta `--conta`, `--motivo`, `--` ou o executável não é
  `git`/`gh`).

Com `--json` a saída é `{ ok, exitCode, stdout, stderr }`.

## Boas práticas

Peça o menor comando que resolve. Não peça comandos destrutivos (`--force`,
`reset`, apagar branch) sem que a tarefa mande: a pessoa vê o comando exato e
pode liberar o seu terminal para a conta, e aí os próximos pedidos rodam sem
perguntar. Por isso, uma ação por pedido e sempre o que a tarefa pediu.

## O que este comando NÃO faz

Não troca a conta do seu terminal, não faz login, não lê credenciais e não
roda nada que não seja `git` ou `gh`. Aprovação da pessoa para um pedido não
autoriza nada além daquele comando.

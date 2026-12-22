# Como escrever um diagrama

Um diagrama tem **caixas**, **grupos** (caixas em volta de caixas) e **ligações** (setas). Escolha um dos três formatos. Todos geram o mesmo desenho, e a posição na tela é automática.

- **DSL** (`.dsl`): o mais curto. Na dúvida, use este.
- **ASCII** (`.ascii`): o próprio desenho, legível no terminal.
- **JSON** (`.json`): para quem gera por programa.

## Regras comuns

- **id**: letras, números, `-` e `_`, sem espaço. Não repita, nem entre caixa e grupo.
- **tipo**: `pessoa`, `tela`, `servico`, `dados` ou `externo` (sistema de outra empresa ou fora do projeto).
- **direção**: `direita` (padrão) ou `baixo`. Com mais de quatro etapas em fila, `baixo` cabe melhor na tela.
- A ligação sai de quem começa a conversa. Rótulo curto, com verbo: "grava", "pede o preço".
- Uma ligação pode apontar para um grupo, mas não para o grupo em que a própria caixa está.
- Entre 6 e 20 caixas fica legível. Passou disso, junte peças ou faça dois diagramas.
- Não coloque chaves, senhas, nomes de pessoas nem caminhos do computador.

## DSL

Uma coisa por linha. Linha que começa com `#` é comentário.

```
titulo Loja online
direcao direita

pessoa cliente "Cliente"

grupo loja "Loja" {
  tela site "Site" "Onde a pessoa escolhe e compra"
  servico api "API"
}

dados banco "Banco de dados"

cliente -> site : compra
site -> api : envia o pedido
api ..> banco : grava depois
```

- Caixa: `tipo id "Nome" "Descrição"`. Nome e descrição são opcionais, sempre entre aspas.
- Grupo: `grupo id "Nome" {` e, depois das caixas dele, `}` sozinho na linha. Pode haver grupo dentro de grupo.
- Ligação: `origem -> destino : rótulo`. Use `..>` para tracejada (acontece depois, ou às vezes).

## ASCII

```
# Loja online
# direcao: direita

+----------+         +-- Loja ----------------------------+
| Cliente  |         |  +---------------+     +--------+  |
| (pessoa) |--compra-|->| Site          |---->| API    |  |
+----------+         |  | (tela)        |     +--------+  |
                     |  | Onde a pessoa |          :      |
                     |  | compra        |          :      |
                     |  +---------------+          :      |
                     +-----------------------------:------+
                                                   : grava depois
                                                   v
                                            +----------------+
                                            | Banco de dados |
                                            | (dados banco)  |
                                            +----------------+
```

- Primeira linha com `#`: título. `# direcao: baixo` muda a direção.
- Caixa: a primeira linha é o nome. A segunda pode ser `(tipo)`, `(id)` ou `(tipo id)`. O resto é a descrição.
- Sem id, ele sai do nome: "Banco de dados" vira `banco-de-dados`. Sem tipo, vale `servico`.
- Grupo: caixa com outras dentro. O nome vai na borda de cima: `+-- Loja ---+` ou `+-- Loja (id) ---+`.
- Ligação: `-` e `|`, com `+` nas curvas e ponta `>`, `<`, `v` ou `^` encostada no destino. Só uma ponta.
- Tracejada: `.` na horizontal e `:` na vertical.
- Rótulo: no meio do traço (`--compra-->`) ou logo ao lado de um traço vertical (`| grava`).
- Alinhe com espaços, nunca TAB. Molduras Unicode (`┌─┐│└┘►▼`) também valem.

## JSON

```json
{
  "titulo": "Loja online",
  "direcao": "direita",
  "grupos": [{ "id": "loja", "nome": "Loja" }],
  "nos": [
    { "id": "cliente", "nome": "Cliente", "tipo": "pessoa" },
    { "id": "site", "nome": "Site", "tipo": "tela", "descricao": "Onde a pessoa compra", "grupo": "loja" }
  ],
  "ligacoes": [{ "de": "cliente", "para": "site", "rotulo": "compra", "tracejada": false }]
}
```

- Obrigatórios: `id` em `nos` e `grupos`; `de` e `para` em `ligacoes`. Campo desconhecido é erro.
- Grupo dentro de grupo: coloque `"grupo": "id-do-grupo-de-fora"` no grupo de dentro.

## Depois de escrever

1. Grave no arquivo que o pedido indicar. O bloco Diagrama ligado a ele se redesenha a cada gravação.
2. Se houver erro, o bloco mostra a linha e o que corrigir, e mantém o último desenho certo.

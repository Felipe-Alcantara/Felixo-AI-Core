# Contrato Felixo AI Core ↔ Openia para geração de imagem

**Este é o contrato REAL do Openia** (repositório `Felipe-Alcantara/Openia`, `openia/cli.py` comando `image`
e `openia/image.py`, commits `d1b542e` a `9bb9099`). A primeira versão deste documento (21/09/2026, PR #81)
foi escrita contra um clone desatualizado e definia um contrato que o Openia NÃO tem (prompt por stdin,
`--out-dir`, `files[].name`, `outputModalities` em `models --json`); ela foi substituída por esta.

Princípio: a chave do OpenRouter fica só no Openia. O Felixo nunca a lê, nunca a passa por argumento nem a
recebe de volta; quem gera a imagem é um filho do Openia. Implementação do lado do Felixo:
`app/electron/services/openia-image-service.cjs`.

## 1. Quais modelos geram imagem — catálogo PÚBLICO do OpenRouter

O Openia **não** lista capacidade em `models --json`: ele consulta `/api/v1/images/models` por dentro e recusa
(`model_not_found` / `model_unsupported`) um modelo sem saída de imagem antes do POST. Por decisão da pessoa,
o **Felixo consulta o mesmo catálogo público** (`GET https://openrouter.ai/api/v1/images/models`, respondeu
HTTP 200 sem credencial em 21/09/2026) para listar e validar:

- sem chave nem cabeçalho de autorização, sem redirecionamento, no máximo 10 s e 2 MiB;
- guarda só id, nome, fornecedor e modalidades de uma lista fechada, dos modelos cujo
  `architecture.output_modalities` inclui `image`; ids malformados são ignorados;
- cache de 10 min; catálogo indisponível → `catalog_unavailable` (nada é executado).

**Preço (15/11/2026).** O catálogo não traz preço. Cada modelo tem
`GET https://openrouter.ai/api/v1/images/models/<id>/endpoints`, também público, com o preço de cada
fornecedor em `endpoints[].pricing[]` (`billable`, `unit`, `cost_usd`, às vezes `variant` por resolução).
O canal `openia:image-pricing` consulta só modelo do catálogo, com os mesmos limites, e resume só o que é
cobrado pela imagem gerada (`billable: output_image`):

- por imagem (`unit: image`) quando algum fornecedor cobra assim, com a faixa entre variantes e
  fornecedores (ex.: `black-forest-labs/flux-3-image`, US$ 0,041 a 0,607 conforme a resolução);
- senão, por token de imagem (`unit: token`), mostrado por milhão; o total depende da resolução
  (ex.: `openai/gpt-image-1-mini`, US$ 8 por milhão);
- `cost_usd` ausente, nulo ou vazio não vira zero: sem preço legível → `pricing_unavailable`, e a
  falha não é guardada no cache (o preço que veio fica 10 min).

A interface mostra esse preço e **pede confirmação antes de gerar** (seção 4).

## 2. Geração — `openia image` (como o Felixo chama)

```
openia image --json --model <empresa/modelo> --prompt=<texto> --output-dir <pasta> \
             --request-id <id> --cancel-file <arquivo> --timeout 100 --retries 0
```

- **Prompt**: em `--prompt=<texto>` (colado ao `=`, então nunca é lido como opção, mesmo começando com `-`).
  O Openia **não** lê stdin. O prompt fica visível na lista de processos da máquina (não é segredo) e vai
  até 4.000 caracteres pelo Felixo (o Openia aceita 20.000). No Windows, um atalho `.cmd` passa por cmd.exe:
  quebras de linha do prompt viram espaço.
- **`--output-dir`**: pasta **privada do pedido**, criada pelo Felixo (modo 0700). O Openia grava os
  arquivos finais nela (escrita atômica com temporário `.nome.*.tmp`); em falha ou cancelamento ele remove só
  o que criou. O Felixo apaga a pasta de qualquer forma.
- **`--request-id`** (= `--idempotency-key`): segue `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`. O Felixo usa
  `^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$` (nunca começa com `-` nem `_`).
- **`--cancel-file`**: arquivo cuja existência cancela a operação (cooperativo). Fica FORA da pasta de saída
  (`userData/openia-image-runs/<id>.cancel`).
- **`--timeout` / `--retries`**: 100 s e uma tentativa só; o teto do Felixo é 240 s. Sem repetição porque o OpenRouter
  não documenta o `Idempotency-Key` para imagem: repetir depois do tempo esgotado pode cobrar duas vezes por uma
  confirmação de custo. O `openia mcp` faz o mesmo.
- Sem `--count`, `--format` etc.: padrões do Openia (1 imagem). Sem stdin e sem stderr (descartado).

### stdout: um envelope JSON versionado (`version: 1`)

- Sucesso: `{ "version": 1, "ok": true, "requestId", "model", "outputs": [ { "path": "<absoluto>", "mime", "bytes" } ], "createdAt", "completedAt" }`.
  O Openia 0.3.0 acrescenta `custoUsd`, o valor cobrado, quando o OpenRouter o informa. A geração pela tela ainda
  não o usa; quem usa é a imagem pedida por um agente (`readImageReceipt`).
- Falha: `{ "version": 1, "ok": false, "error": { "code", "message" }, "requestId"? }`.
  **Texto livre de erro é ignorado**: só o código de saída e uma lista fechada de `error.code` são usados.

| Código de saída | Classe do Openia | Código público do Felixo |
|---|---|---|
| 2 | invalid_request | `invalid_request` |
| 3 | authentication_error (`missing_key`, `invalid_key`) | `authentication_error` |
| 4 | model_error (`model_not_found`, `model_unsupported`…) | `model_unavailable` |
| 5 | limit_error (`rate_limit`, `request_too_large`…) | `limit_error` |
| 5 | limit_error com `account_limit` ou `minimum_balance` (falta de créditos) | `insufficient_credits` |
| 5 | limit_error com `key_limit` (limite de gasto da PRÓPRIA chave esgotado: HTTP 403 "Key limit exceeded") | `key_limit` |
| 6 | network_error | `network_error` |
| 7 | provider_error com `provider_unavailable` (HTTP 500, 502 ou 503 do OpenRouter) | `provider_unavailable` |
| 124 | timeout | `timeout` |
| 130 | cancelled | `cancelled` |
| 1, 7 (os demais), 8, outros | provider/output/genérico | `generation_failed` (ou `invalid_output` para `output_too_large`, `unsafe_output`, `mime_mismatch`, `format_mismatch`, `unsupported_mime`) |

O `error.code` só vence o código de saída quando DETALHA a mesma classe: falta de créditos (`account_limit`,
`minimum_balance`) é um limite de saída 5, mas pede outra ação (adicionar saldo). Medido em 09/10/2026 com uma
conta de US$ 0,77: o endpoint de imagens responde HTTP 402 "Insufficient credits" (vira `account_limit`); o
texto do saldo mínimo ("requires at least $1.00 in balance for image or video output") só veio pela API de chat.

O `key_limit` é o outro limite que não é de requisições: o OpenRouter responde HTTP 403 "Key limit exceeded
(total limit)" quando a chave é válida e a conta tem saldo, mas o limite de gasto configurado NA CHAVE acabou
(medido no smoke do Openia em 07/10/2026). Antes dele o Openia devolvia `authentication_error` (saída 3,
"chave rejeitada") e a pessoa trocava uma chave que estava certa; a ação certa é aumentar o limite da chave no
OpenRouter, não adicionar créditos nem recadastrar a chave. O 401 e os demais 403 continuam
`authentication_error`. O `key_limit` só existe no Openia **a partir da 0.3.0**, a do pino atual: um Openia mais
antigo ainda manda `authentication_error` nesse caso, e o aviso de Openia desatualizado oferece a atualização.

**Openia antigo.** Um Openia anterior à 0.2.0 não tem `openia image`: o Typer sai com código 2 e nada em stdout.
Nesse caso, e só nele, o Felixo consulta `openia --version`; abaixo de 0.2.0 o código público é
`openia_outdated`, e o painel oferece atualizar pelo `cli:install-official` (o mesmo pino do catálogo de CLIs,
hoje o commit `cd6c790`, versão 0.4.0).

Cancelamento pelo Felixo: cria o `--cancel-file`; se o Openia não sair em 2,5 s, `SIGTERM` ao grupo de
processos (Windows: `taskkill /T /F`) e, depois de 2 s, `SIGKILL`.

## 3. O que o Felixo garante do seu lado

- O renderer só envia `{ prompt, model, requestId }`; qualquer outra chave (pasta, caminho) é recusada.
- Só lê os `outputs` cujo **caminho absoluto está diretamente na pasta do pedido** (a pasta do caminho,
  resolvida, é a pasta do pedido, resolvida), se forem arquivo regular (nunca link), no limite de 25 MB e com
  bytes de imagem raster (PNG, JPEG, WebP, GIF, BMP, AVIF; **SVG e HTML recusados**). O `mime` do envelope é
  ignorado: o tipo vem dos bytes. Qualquer falha invalida o resultado inteiro.
- Grava pelo caminho seguro das imagens geradas (`saveGeneratedImage`, escrita atômica em
  `userData/generated-images`) e só **depois** avisa o canvas (`canvas:image-generated`).
- No máximo 2 gerações ao mesmo tempo; estados `pending` → `success` | `error` | `cancelled`.
- Mensagens ao renderer são fixas por código (`MESSAGES` no serviço): nunca stderr, chave, mensagem do
  filho ou traceback.
- A consulta de estado (`openia:image-status`) devolve, em erro e cancelamento, a mesma `message` fixa que a
  geração daria (desde 26/09/2026). Assim a interface que perdeu a resposta, por exemplo com a janela
  recarregada no meio, mostra o mesmo texto sem manter uma tabela própria de códigos.

## 4. Onde a interface usa este contrato

Canvas → seção **Criar** → **Gerar imagem** (`app/src/features/canvas/components/GenerateImageButton.tsx`). O
estado da geração fica fora do componente, em `app/src/features/canvas/services/openia-image-store.ts`, porque
o pedido pode durar minutos e sobreviver ao botão desmontar. O id do pedido pendente vai para o
`sessionStorage` e é reconsultado por `openia:image-status` depois de uma recarga. A imagem chega ao canvas
pelo evento `canvas:image-generated`, como antes.

Confirmação do custo (15/11/2026): `generate()` da store só chama `openia:generate-image` com
`{ confirmed: true }` (o clique em **Confirmar e gerar**) ou com o modelo lembrado em
`localStorage felixo:cost-consent` ("Não perguntar de novo para este modelo"). Sem um dos dois, devolve
`field: 'cost'` e o popover troca Gerar/Cancelar pela confirmação, com o preço do modelo. A escolha é por
modelo, porque o preço muda de um para outro, e **Voltar a perguntar** a desfaz.

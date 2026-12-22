# Política de Contas — cadeia, elegibilidade e troca confirmada

Define como o Felixo AI Core decide **se** e **para onde** um trabalho pode
continuar quando a conta de uma CLI de agente bate o limite, perde o login ou
fica sem crédito. Não é uma proposta: é a regra que o código implementa e que
os testes protegem. O desenho completo, com o mapa de arquivos, a sequência de
commits e o mapa de testes, está em
[`PLANO-CADEIA-CONTAS.md`](PLANO-CADEIA-CONTAS.md).

Escopo: terminais de agente do canvas (Claude, Codex, Gemini e Openia, com
conta própria ou no Login do sistema) e o orquestrador do chat. Linux, macOS e
Windows.

Estado: implementada na branch `feat/cadeia-contas`, a partir de `origin/main`
`116f0569`, e será publicada quando essa branch for integrada. Enquanto a
cadeia estiver desligada (o padrão), nenhum bloco troca de conta.

## Decisões do dono (fechadas)

1. **Confirmação: sempre.** Toda troca mostra a conta de origem, a conta de
   destino e o motivo. Nenhuma troca acontece sozinha.
2. **Qualquer provedor.** Codex, Claude, Gemini e Openia (OpenRouter) podem ser
   membros, e a troca pode mudar de provedor.
3. **Quatro estratégias:** Ordem manual, Rodízio, Mais quota primeiro e
   Assinatura antes de uso. "Mais quota" compara capacidade absoluta:
   `restante% × multiplicador do plano` ("50% com 20x é maior que 100% com 1x").
4. **Desligada por padrão**, ao instalar e ao atualizar. Ao ligar, começa em
   Ordem manual.
5. **Conta escolhida à mão continua fixa.** A pessoa pode fixar a conta de um
   bloco ou desligar a cadeia.
6. **Sessão ativa que bate o limite:** o app avisa, põe a conta em espera e,
   com confirmação, abre um bloco **novo** na próxima conta levando o contexto.
   O terminal antigo fica parado e intacto. Processo vivo nunca troca de conta.
7. **Orquestrador do chat** pede confirmação antes de trocar de provedor.
8. **Entrega:** tudo junto.

Derivadas do aceite:

- uma conta só é **apta** com login conferido pela própria CLI, naquela conta,
  há pouco tempo;
- a quota só pesa com **medição atual** (valor antigo nunca prova nada);
- o Gemini entra na cadeia conferido por uma **chamada mínima ao modelo**, porque
  a Gemini CLI não tem comando de login não interativo (decisão do dono,
  13/11/2026). Ela gasta cota, só a cadeia a roda (o painel não) e conta
  individual do Google sai recusada desde 18/06/2026.
- a Antigravity CLI não entra na cadeia: o login dela fica no cofre do sistema,
  não numa pasta, então não existe conta com login próprio para trocar (medido
  na 1.5.8, 13/11/2026).

## Princípios (cada um com teste)

| # | Princípio | O que garante |
|---|---|---|
| P1 | Trava no serviço | Só o processo principal cria proposta e ticket; um ticket vale uma vez e só para a conta confirmada. |
| P2 | Processo vivo não troca de conta | O ambiente é montado só no spawn; reanexar um bloco a uma sessão de outra conta é recusado. |
| P3 | Elegibilidade conservadora | Sem login recente conferido pela CLI, a conta fica fora. Ausência de dado nunca vira 0 nem 100. |
| P4 | Classe errada nunca troca | Rede, servidor, tempo esgotado e cancelamento não põem conta em espera nem geram proposta. Caso ambíguo pede escolha. |
| P5 | Nada é reenviado sem prova | O bloco novo recebe o contexto uma única vez; o último pedido não é redigitado. |
| P6 | Decisão só no SQLite, com compare-and-set | Um reinício invalida o que estava pendente e nunca o executa. |
| P7 | Segredo não sai | Evidência, motivo e contexto passam por redação; a identidade circula só como impressão digital. |
| P8 | Caminho quente barato | A leitura da saída do terminal é adiada, limitada em bytes e tem teto de custo medido. |
| P9 | Sem laço | Uma proposta aberta por sessão, a mesma evidência nunca gera duas propostas e há teto de saltos por linhagem. |

## Classes de falha

A classificação acontece no processo principal, num classificador único. O
renderer só consome o resultado.

Precedência quando mais de uma classe aparece:
`cancelado > login > cobrança > limite > servidor > rede > tempo > desconhecido`.

| Classe | Exemplos | Conta entra em espera? | Bloco na cadeia (ligada) | Bloco fixo ou cadeia desligada | Login do sistema |
|---|---|---|---|---|---|
| limite (da conta) | "You've hit your 5-hour limit · resets …", "Usage limit reached · set to continue automatically at …", "You’ve hit your usage limit." | sim, até o reset | aviso + proposta | aviso + espera + "Passar responsabilidade…" | só aviso |
| limite (de um modelo) | "You’ve hit your usage limit for ‹modelo›" | não | aviso: trocar de modelo resolve | idem | idem |
| login | "Not logged in · Please run /login" | sim, até checagem OK | aviso + proposta | aviso + espera | só aviso |
| cobrança | "Credit balance is too low", "You're out of credits" | sim, até ação + checagem | aviso + proposta, com destaque de custo | aviso + espera | só aviso |
| ambíguo (ex.: 403) | — | só se a pessoa disser que é limite | "Tratar como limite?" | idem | só aviso |
| servidor, rede, tempo | 529, `server_overloaded`, ECONNRESET, "stream disconnected" | **nunca** | aviso curto: trocar de conta não resolve | idem | idem |
| cancelado, desconhecido | — | nunca | nada | nada | nada |

Regras do terminal:

- No terminal só valem frases **inteiras e por provedor**, conferidas nos
  pacotes instalados das CLIs e versionadas como fixture
  (`app/electron/__fixtures__/cli-failure-vocabulary.json`). Um agente pode
  imprimir "401 Unauthorized" ou "rate limit" como parte do trabalho; isso não é
  falha da conta.
- Exclusões vencem inclusões na mesma linha ("Usage limit reached · wrapping
  up" é a janela de tolerância do Claude, com o agente ainda trabalhando).
- Um código de status isolado (`429`, "line 429") nunca basta.
- O Openia não tem mensagem própria de falta de crédito: fica **sem** detecção
  no terminal, e a falta de crédito só aparece pela medição de créditos. Com a
  medição atual em US$ 0 ou menos, a conta fica fora da cadeia ("sem créditos
  pela medição atual"); medição velha, sem horário ou com erro não prova nada.

Regras do chat e do orquestrador (origem "fluxo", 16/11/2026):

- **O código decide primeiro.** O código estruturado que a CLI devolve junto do
  erro vem antes do texto, e o texto fica como reserva. A tabela está em
  `app/electron/services/accounts/cli-failure-codes.cjs`, e os códigos medidos
  nas versões instaladas, em `app/electron/__fixtures__/cli-error-codes.json`:
  - Claude: o `error` da mensagem e o `api_error_status` do resultado;
  - Codex App Server: o `codexErrorInfo` e o `httpStatusCode`;
  - Gemini ACP: o `code` do erro JSON-RPC, que é o status HTTP, ou `-32000` para
    login.
- **Código conhecido que não é da conta** (janela de contexto, pedido inválido,
  política) vira "desconhecido" sem olhar o texto. Código ausente, desconhecido
  ou "não sei" (`unknown` do Claude, `other` do Codex) devolve a decisão ao
  texto.
- **O escopo continua vindo do texto:** a frase do Codex ainda diz se o limite é
  só de um modelo.
- **O terminal não muda:** não há código no terminal, e ele continua só nas
  frases.
- **Divergência conhecida:** "You're out of extra usage · resets …" chega do
  Claude com `rate_limit` e status 429. Pelo código, no chat, é limite (volta no
  horário). Pelo texto, no terminal, continua cobrança. Ficou task para decidir
  se o terminal acompanha.
- **Erro com `willRetry` do Codex** (ele mesmo vai tentar de novo) não encerra o
  pedido.

## Quem pode receber uma troca (elegibilidade)

A primeira razão que bloqueia decide, nesta ordem. Toda razão tem texto na UI.

1. Cadeia desligada ou membro desabilitado.
2. Conta removida.
3. Provedor sem checagem de login (hoje, nenhum).
4. Openia, ou Gemini por chave, sem chave.
5. Em espera, ou com espera vencida sem checagem posterior.
   A espera de uso extra ("out of extra usage · resets …") vencida só sai com a
   resposta da pessoa (**Sim, pode usar**): conferir o login não basta, porque o
   uso extra é pago.
6. Esgotada por medição atual (alguma janela em 0%), até o reset dela; no Openia,
   sem créditos na medição atual (saldo do OpenRouter em US$ ≤ 0), enquanto a
   medição seguir atual (13/11/2026).
7. Login não conferido nos últimos 15 minutos.
8. Deslogada, CLI ausente, checagem com tempo esgotado ou checagem que não
   confirmou a conta ("A checagem de login não confirmou a conta.").
9. Identidade diferente da esperada, ou a mesma identidade de outra conta.
10. É a origem, ou já foi visitada nesta linhagem.

**Checagem de login.** Roda só o comando de status da própria CLI, com o mesmo
ambiente do spawn daquela conta. É preguiçosa: no máximo 3 checagens por
proposta e 2 CLIs ao mesmo tempo, nunca em timer de fundo. É uma checagem
**local** (prova que a credencial existe, não que o servidor a aceita); por isso
uma falha de login logo depois da troca volta ao registro e põe o destino em
espera.

## Estratégias e capacidade

Todas recebem só as contas aptas, na ordem manual, com desempate por posição e
depois pelo identificador da conta.

| Estratégia | Regra |
|---|---|
| Ordem manual (padrão ao ligar) | a primeira apta na ordem |
| Rodízio | a primeira apta depois do último destino que de fato abriu por continuação ou por "Automática (cadeia)"; a passagem manual de responsabilidade não conta, e recusa e falha de spawn não gastam a vez |
| Mais quota primeiro | maior capacidade primeiro; contas sem medição atual vão depois de todas as medidas |
| Assinatura antes de uso | assinatura, depois cobrança desconhecida, depois uso |

**Medição atual:** amostra com estado `current`, horário válido e até 15
minutos. Horário ausente ou inválido **não** é atual.

**Capacidade:** `menor restante% entre as janelas × multiplicador`. A janela
mais apertada manda. O multiplicador vem, nesta ordem, do campo de plano que a
CLI publicar, da declaração da pessoa (1 a 100) ou vale 1 com o selo "não
declarado". Nenhuma CLI instalada hoje publica "20x": na prática vale a
declaração. Comparar capacidade entre provedores é heurística; o diálogo mostra
os números e a fonte, e a pessoa decide.

**Cobrança** (assinatura ou uso): vale a declarada; na falta dela, a detectada.
Se divergirem, a conta é tratada como desconhecida. Desconhecida **nunca** é
presumida como assinatura.

## Espera por conta

| Classe | Fim da espera |
|---|---|
| limite | horário de reset; depois disso a conta só volta a ser apta com nova checagem de login |
| login | checagem com login OK posterior à detecção |
| cobrança | "Já recarreguei" e checagem OK (no Openia, também uma medição atual de créditos acima de zero) |

Fonte do horário, em ordem: medição atual, texto impresso pela CLI (com o fuso
impresso, ou o fuso local quando não houver) e, por fim, o padrão estimado (5 h
no Claude, 15 min nos demais). Se medição e texto divergirem, vale o mais tarde,
e o outro horário fica gravado na espera com a fonte dele: a tela mostra os dois,
também depois de recarregar a janela ou reabrir o app (12/11/2026).
Uma leitura a mais de 8 dias é descartada. Reiniciar o app não tira a conta da
espera. "Não era limite" libera a espera e silencia aquela evidência. Depois que
o prazo de uma espera de limite vence, ela só sai com uma checagem de login
posterior; por isso a lista da cadeia troca, nesse estado, o "Não era limite"
por "Conferir login" (decisão de 11/11/2026).

## Confirmação

- A proposta **nunca** abre um modal sozinha: aparece como faixa no bloco e como
  item fixo nas notificações. Um Enter digitado em outro terminal não confirma
  nada.
- As faixas dos blocos (aviso, "Tratar como limite?", "você recusou a troca")
  continuam depois de recarregar a janela, até a pessoa agir sobre elas ou o
  bloco encerrar. Fechar o app limpa todas: os terminais morrem com ele.
- O diálogo mostra origem, destino, motivo, horário da detecção, a linha que a
  CLI imprimiu (redigida), o fim da espera com a fonte, os candidatos aptos com
  o motivo da posição, os que estão fora com o motivo, e o custo: o tamanho do
  contexto que será enviado e quem paga (assinatura da conta de destino ou
  créditos por uso).
- O foco inicial fica no candidato recomendado, nunca no botão de confirmar.
- O destino confirmado é sempre o que a pessoa escolheu: se a conta escolhida
  deixa de estar apta com o diálogo aberto, ele avisa com o motivo e fica sem
  destino até outra escolha; nunca cai na recomendada.
- Confirmar gera um ticket de uso único no processo principal; o bloco novo só
  nasce com esse ticket e só na conta confirmada. Confirmar duas vezes devolve o
  mesmo ticket. Depois de nascer, o bloco reabre sem ticket (reinício do app,
  "Reiniciar", recarregar a janela) como um spawn comum na mesma conta, e mantém
  a linhagem da troca.
- Uma proposta vence em 30 minutos; um ticket não usado vence em 2 minutos.
- Permissão do bloco novo (decisão de 12/11/2026). Em outro provedor, o
  diálogo mostra a caixa **Yolo no bloco novo** (acesso total, sem
  confirmações), que começa marcada mesmo que o bloco antigo não tivesse Yolo;
  desmarcada, o bloco novo abre com as confirmações do provedor. O Yolo do
  bloco antigo não passa sozinho. No mesmo provedor, os argumentos se repetem
  e o diálogo só diz o modo ("Abre com Yolo…, como o bloco antigo"). Com o
  Openia de destino não há caixa: ele pergunta as permissões no próprio menu.
- "Agora não" não pergunta de novo pela mesma evidência. Se a CLI imprimir o
  mesmo limite outra vez depois de um Enter da pessoa, o bloco mostra só um
  aviso ("Limite … de novo às 14:40 · você recusou a troca às 14:33") com
  **Trocar de conta**, que abre uma proposta nova e o diálogo dela. Nada abre
  sozinho, nada vai para as notificações e cada aviso vale um pedido. "Não era
  limite" continua mudo (decisão de 12/11/2026).
- "Automática (cadeia)" ao abrir um bloco mostra antes qual conta será usada; o
  clique em Abrir é a confirmação. Sem conta apta, a abertura é recusada, nunca
  cai no Login do sistema.
- A prévia que sai da tela sem virar abertura (outro provedor, outra conta,
  configurador fechado, item removido da fila) é apagada na hora, e prévias
  nunca confirmadas não aparecem no registro de trocas nem ocupam a retenção
  (12/11/2026). A checagem de login da prévia segue a validade de 15 min: abrir
  o configurador de novo nesse prazo não roda a CLI outra vez.
- Fora da cadeia, o mesmo princípio vale para o que cobra por uso (15/11/2026):
  gerar imagem e ditar pela nuvem mostram o preço e só cobram depois de um "sim".
  Quem usa muito pode marcar "não perguntar de novo", que vale por modelo de
  imagem, ou por endereço e modelo de transcrição, porque cada um tem o seu
  preço. A escolha se desfaz ao lado do preço. Os detalhes estão em
  `OPENIA-IMAGEM-CONTRATO.md` e no guia do usuário.

## A sessão ativa e o terminal antigo

- O processo vivo nunca troca de conta, e o app nunca escreve no terminal
  antigo por conta própria, nunca o pausa e nunca o encerra. A única escrita é
  o Esc de "Cancelar a continuação automática", e só com o clique da pessoa
  (abaixo).
- Se o terminal antigo ainda estiver produzindo saída (menos de 5 s desde a
  última), a confirmação pede um segundo "abrir mesmo assim", que fica
  registrado.
- O Claude pode estar programado para continuar sozinho na conta antiga
  ("set to continue automatically at …"; até o 2.1.323, "continuing
  automatically at …"). O diálogo avisa que isso poria dois agentes
  no mesmo trabalho e oferece ir ao terminal antigo ou **Cancelar a
  continuação automática** (13/11/2026). O botão manda um Esc, um só, e só se o
  rodapé "Continuing automatically … · Esc to cancel" estiver na tela: com o
  Claude já trabalhando, um Esc o interromperia. O resultado vem da tela
  ("Automatic continue cancelled"). Com texto digitado na caixa o Esc não
  cancela, e o diálogo diz para cancelar no terminal. Medido no Claude Code
  2.1.323; no 2.1.355 o rodapé traz "esc" minúsculo (gravado em 22/12/2026), e
  o resultado do Esc não foi medido nessa versão.
- O bloco novo recebe o contexto redigido, uma única vez, com o aviso de que o
  último pedido pode ter ficado pela metade.

## Isolamento de credenciais

Um terminal com conta própria não herda credencial de API do ambiente do app.
Em todo spawn com perfil (e na checagem de login dessa conta), saem:

| Provedor | Variáveis removidas |
|---|---|
| Claude | `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR`, `CLAUDE_CODE_OAUTH_REFRESH_TOKEN`, `CLAUDE_CODE_SESSION_ACCESS_TOKEN`, `CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR`, `ANTHROPIC_IDENTITY_TOKEN`, `ANTHROPIC_IDENTITY_TOKEN_FILE`, `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`, `CLAUDE_CODE_USE_FOUNDRY`, `CLAUDE_CODE_USE_ANTHROPIC_AWS`, `ANTHROPIC_FOUNDRY_API_KEY`, `ANTHROPIC_FOUNDRY_AUTH_TOKEN`, `ANTHROPIC_AWS_API_KEY` |
| Codex | `OPENAI_API_KEY`, `CODEX_API_KEY`, `CODEX_ACCESS_TOKEN` |
| Gemini | `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_GENAI_USE_VERTEXAI`, `GOOGLE_GENAI_USE_GCA`, `GOOGLE_CLOUD_ACCESS_TOKEN`, `GEMINI_CLI_USE_COMPUTE_ADC` |
| Openia | nenhuma (o perfil já define a própria chave) |

**Exceção: Gemini por chave (decisão do dono, 18/11/2026).** A conta do Gemini
por chave abre terminal, e o ambiente dele recebe a chave **daquela conta**,
depois da remoção acima:

| Tipo da conta | Variáveis que o perfil acrescenta |
|---|---|
| Chave da API do Gemini | `GEMINI_API_KEY` |
| Chave do Vertex AI (modo expresso) | `GOOGLE_API_KEY`, `GOOGLE_GENAI_USE_VERTEXAI=true` |

- A chave fica cifrada pelo `safeStorage`, como a do Openia e a do Claude por
  chave; nunca na pasta do perfil. Sem a chave guardada, a conta não abre nem
  entra na cadeia.
- O `settings.json` do perfil já nasce com o tipo de login escolhido, para a CLI
  não pedir a chave na tela dela: digitada ali, ela iria para o cofre do sistema,
  que o Login do sistema também lê.
- Nada muda nas outras contas: Claude, Codex e Gemini sem chave não recebem a
  chave. Na cadeia, a conta do Gemini por chave conta como cobrança por uso.

O Login do sistema não muda. O painel mostra só os **nomes** das variáveis de
credencial presentes no ambiente do app, nunca os valores.

Tudo o que roda numa conta com perfil usa exatamente o ambiente do terminal
dela (decisão de 12/11/2026): a checagem de login e os comandos de uso do
painel, a checagem da cadeia, a consulta ao vivo do Claude e o `/status` e o
app-server do Codex. O que é conferido é o que será lançado, inclusive o PATH,
que vem da home real mesmo quando o perfil troca o HOME (Gemini).

No macOS a CLI sobe pelo shell de login, que relê o `.zprofile`/`.zshrc` depois
dessa limpeza. Numa conta com perfil, a linha do shell tira de novo as variáveis
da tabela acima (`unset`; no fish, `env -u`), no terminal, na tela do `/status`
e na sessão na nuvem, para uma chave exportada ali não voltar a ser quem paga.
A pasta da conta (e a chave, na conta por chave) também volta ao valor do perfil:
um `CODEX_HOME` ou `CLAUDE_CONFIG_DIR` exportado ali não troca a conta do
terminal.

## Orquestrador do chat

- Pede confirmação **só quando a família de provedor muda** (Anthropic, OpenAI,
  Google): no fallback entre provedores, no último recurso para outra família e
  no novo spawn no meio da tarefa. Codex → Codex App Server é só troca de
  transporte e não pergunta.
- Sem resposta em 10 minutos, conta como recusa: o job falha com mensagem clara
  e nenhum provedor é trocado. Uma resposta que chega depois do prazo também
  conta como recusa.
- Um reinício apaga a decisão pendente sem executar nada.
- **Conta do chat e do orquestrador (decisões de 15/11/2026).** O seletor do
  compositor vale para a conversa, para os turnos do orquestrador e para os
  sub-agentes, e pode ser trocado a qualquer momento (vale na próxima mensagem):
  - Login do sistema, como antes;
  - conta fixa: vale para o provedor dela; um sub-agente de outro provedor roda no
    Login do sistema;
  - "Automática (cadeia)": cada pedido pega a conta apta do próprio provedor,
    pelas regras da cadeia (`pickAccount`: estratégia, apta, checagem de login
    preguiçosa), sem proposta nem ticket, porque o envio é a confirmação.
- **Sem conta apta no chat:** o pedido cai no Login do sistema com aviso. É o
  contrário do bloco "Automática (cadeia)", que recusa a abertura; o dono preferiu
  não travar a conversa.
- **Limite numa conta da cadeia no chat:** a conta entra em espera
  (`recordAccountFailure`, sem proposta da cadeia). No meio de uma tarefa, o card
  do chat pergunta pela próxima conta apta do mesmo provedor (`kind: 'account'`),
  com as mesmas regras da troca de provedor: só com sim, 10 min e recusa, registro
  em `account_switch_events`. Sem outra conta, segue o fallback de provedor.
- **Na conta, o limite é dela:** a disponibilidade global de modelos (que
  descreve o Login do sistema) não é marcada.
- **Codex numa conta entra na vez de abertura do perfil**
  (`codex-launch-gate`), como o terminal e o painel. No Login do sistema, o chat
  segue fora da vez, como antes.

## Registro de trocas e privacidade

- Toda proposta, troca, aviso e decisão do orquestrador fica no registro de
  trocas com motivo e horários (detecção, proposta, decisão e spawn).
- O registro nunca guarda contexto, ambiente, caminho de perfil ou segredo. O
  motivo e a evidência são redigidos antes de gravar, emitir para a interface ou
  ir para o log QA.
- Retenção: ficam as 1.000 linhas mais recentes; a poda nunca apaga uma linha em
  estado aberto.

## Glossário (fixo na interface)

apta, em espera, fora, fixa, cadeia, Automática, cobrança por uso, assinatura,
continuação. "Limite" **nunca** nomeia erro de rede ou de servidor.

## Limitações conhecidas

- As frases de falha vêm dos pacotes das CLIs. Quebra de linha, truncamento
  num bloco estreito e a repintura do ConPTY podem esconder a mensagem: o efeito
  é **não detectar**, nunca trocar por engano.
- O banner de limite do Codex, do Claude e do Gemini também é gravado pela TUI
  real nos três sistemas, com um servidor local no lugar do backend
  (`app/electron/__fixtures__/limit-banners`, workflow "Gravar banner de
  limite"). Com 100 colunas, a vigia o detecta em todos (13/11/2026; no Claude
  2.1.355, com e sem a continuação automática, só no Windows, em 22/12/2026).
  Blocos mais estreitos e o limite real de uma conta não foram gravados.
- O vocabulário muda com a versão da CLI; o script
  `app/scripts/extract-cli-failure-vocabulary.cjs` confere a fixture de novo a
  cada atualização, e a noturna (`nightly.yml`) o roda todo dia contra a última
  versão de cada CLI.
- A checagem de login é local.
- **Refresh de token no mesmo perfil** (medido em 14/11/2026, sem conta):
  - a checagem não colide com uma sessão viva;
  - dois processos do Codex do mesmo perfil abertos juntos com o token velho colidiam, e um ficava sem login ("refresh token was already used").
  - Desde então, aberturas do Codex no mesmo `CODEX_HOME` (terminais e painel) esperam a vez, com 2,5 s entre elas. Se a renovação passar disso, a colisão volta a ser possível.
  - Repetido no Codex estável 0.179.0 (22/12/2026, Linux e Windows): continua sem trava entre processos, e quem perde relê o `auth.json` se a recusa chega depois de o vencedor gravar. A vez não colidiu com renovação falsa de até 2 s; com 3 s colidiu.
  - **Não medido:** quanto a renovação real leva (falta conta de teste). `node app/scripts/validar-renovacao-codex.cjs --perfil <pasta>` mede; acima de 2 s, aumente `CODEX_LAUNCH_SPACING_MS`.
  - O Claude Code já serializa o refresh entre processos.
- **Troca antecipada** (16/11/2026): é desligada por padrão e, ao ligar, o
  limiar começa em 90% (vai de 50% a 99%).
  - **Gatilho:** só com medição atual (até 15 min) e só em bloco em "Automática
    (cadeia)". A cada amostra gravada pelo painel ou pela captura, a cadeia
    confere a janela mais usada da conta (`findWindowOverThreshold`).
  - **Proposta:** a mesma da troca por limite (`continuation`, classe
    `threshold`, com o terminal antigo ainda ativo), sem pôr a conta em espera e
    sem "Não era limite".
  - **Frequência:** uma vez por janela (conta + janela + reset) por bloco;
    **Agora não** silencia até a janela renovar.
  - **Destino:** com a opção ligada, a conta acima do limiar fica por último na
    escolha.
  - **Fonte da medição:** a troca só é tão rápida quanto as amostras chegam. O
    Claude atualiza a cada resposta pela statusline; os demais, pela coleta do
    painel.

## Ideias para quem quiser contribuir

- Captura do fluxo real de bytes do aviso de limite em Linux, macOS e Windows.
- Detecção de falta de crédito na saída do Openia, quando houver mensagem
  própria.
- Medição de uso por conta sob demanda, para "Mais quota" comparar mais contas.

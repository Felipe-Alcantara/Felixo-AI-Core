# Guia de contas, limites e diagnóstico das CLIs

Ver e trocar a conta da CLI oficial, entender por que uma CLI não aparece, acompanhar limites e uso por conta, usar uma conta por terminal e continuar o trabalho em outra conta quando o limite acaba.

## Conta da CLI oficial: ver e trocar

No gerenciador de CLIs (Modelos > CLIs oficiais), uma CLI que expõe operações de conta — hoje o Codex — ganha dois botões:

- **Status da conta** roda o comando de status da própria CLI (`codex login status`) e mostra o que ela responder. Identidade (conta, plano, organização) só aparece quando a CLI a imprime; quando ela informa apenas "conectado", a tela diz exatamente isso, em vez de sugerir qual conta está em uso. O app não lê arquivo de credencial nem deduz identidade por caminho no disco, e a saída do comando é redigida antes de virar mensagem ou linha de log.
- **Trocar conta** abre uma confirmação antes de qualquer coisa: ela mostra a conta autenticada, lista os terminais do canvas que estão rodando aquela CLI e explica o efeito. Só depois de confirmar é que o app executa o logout e abre o login oficial em um terminal do sistema. Cancelar não desconecta nada.

**Efeito sobre terminais abertos.** O app não encerra nenhum processo durante a troca: o cartão, o diretório e o histórico do terminal continuam no canvas. Isso não é o mesmo que preservar a autenticação — um processo que já estava rodando pode perder a autorização no meio do trabalho, porque a credencial que ele carregou é a da conta anterior. Quando isso acontecer, reinicie aquele terminal pelo botão de reiniciar do próprio cartão: o nó e o diretório são reaproveitados; o contexto interno da CLI, não.

**Recuperação manual.** Se o app não conseguir abrir um terminal para o login, a troca informa o comando a rodar à mão (`codex login`). Para conferir o estado a qualquer momento, `codex login status` no terminal responde o mesmo que o botão.

## Diagnóstico das CLIs

Quando uma CLI de IA não aparece, o app explica o motivo sem instalar nada. Há dois caminhos:

- em **Gerenciar modelos** (tela Chat, ícone **Configurar modelos** da barra lateral), seção **CLIs oficiais**, o ícone **Diagnosticar CLIs**, ao lado de **Atualizar detecção**;
- no aviso **Não foi possível instalar as CLIs de IA**, que só aparece quando a instalação automática falha, o botão **Ver diagnóstico**. Se a falha foi numa atualização e a versão anterior voltou, o aviso é **Uma atualização das CLIs de IA não deu certo**: a CLI continua funcionando.

Cada CLI com instalação automática (Codex, Claude Code e Gemini) ganha uma linha com a causa e a próxima ação. As causas possíveis são: pronta, não instalada, instalada mas invisível ao app (fora do `PATH`), bloqueada por permissão, sem resposta a tempo, atalho que não executa, falha ao responder, instalação incompleta ou falha de rede. Com o diagnóstico na tela, **Instalar** só continua onde reinstalar resolve, isto é, em "não instalada" e "instalação incompleta". **Copiar texto para o suporte** copia um resumo que o processo principal já limpa: sem nome de usuário, URL nem segredo.

O diagnóstico é uma fotografia. Fechar o gerenciador o descarta, e **Atualizar detecção** o refaz se ele estiver na tela. O Openia não entra no diagnóstico e mantém o **Instalar** de sempre.

## Limites e uso por conta

A tela **Limites e uso** é uma só, com os mesmos números nos dois lugares em que
abre: no canvas (menu **Ferramentas**) e no Chat. Ela responde, de cima para baixo:

1. **Melhor conta agora.** A que tem mais limite sobrando, e a melhor de cada
   outra ferramenta. Só vale número medido há menos de uma hora: sem isso, a tela
   diz que falta conferir em vez de escolher por um número velho. O saldo pago por
   uso (Openia) só é sugerido quando não sobra assinatura. Com todas as contas
   acabadas, ela diz qual volta primeiro.
2. **Gastando agora.** Os agentes do app que estão gastando, cada um com a conta
   dele. No canvas, um clique leva ao bloco. Por último vêm as sessões do Claude
   abertas fora do app (num terminal seu, num editor), marcadas como **Externa**:
   gastam a mesma janela, mas o consumo delas não é medido aqui. A lista é
   conferida a cada 30 s e a sessão sai quando encerra. Ela vem do registro local
   do Claude Code (`sessions/*.json`), que não é documentado: se uma versão nova
   mudar o formato, as externas deixam de aparecer.
3. **Precisa de você.** As contas sem login, com o botão **Entrar**, que abre no
   canvas um terminal com `claude auth login` ou `codex login` naquela conta. O
   login é feito por você; o app não o automatiza. A conta do Openia sem chave
   leva a **Gerenciar contas**.
4. **As contas de cada ferramenta**, da mais livre para a que acabou.

Em cada conta, uma barra por janela mostra **quanto sobra**, como uma bateria, e
quando ela renova: "renova às 18h20", "volta amanhã às 9h". A situação vem escrita,
não só na cor:

| Situação | O que quer dizer |
|---|---|
| **Livre** | dá para usar |
| **Perto do limite** | sobra menos de 20% na janela mais apertada |
| **Acabou** · volta às 18h20 | uma janela zerou; vale até a hora de ela renovar |
| **Medido há 20 dias** | o número tem mais de uma hora: aparece apagado e não entra na escolha da melhor conta |
| **Sem número ainda** | a conta nunca foi medida, ou a consulta falhou e não há número anterior |
| **Sem login aqui** | conta de uma versão antiga, que não está em login nenhum deste computador; dá para tirar da lista |

A janela que renovou depois da medição mostra "já renovou" no lugar da porcentagem:
os 0% de ontem não dizem nada sobre hoje. Quando uma consulta falha, o último número
bom continua na tela e uma linha cinza diz por quê, com a idade da tentativa. Se a
ferramenta não informa o limite, como o Gemini, isso é dito uma vez, no fim.

**Ver detalhes** abre o resto: em que logins a conta está, limites de um modelo só,
resets guardados do Codex, os dados completos da consulta e a fonte do número. Nomes, chaves,
remoção e a troca automática ficam em **Configurações > Contas e limites**; a tela de
limites só mostra números.

Com seis contas ou mais aparece uma **busca** por nome, e-mail, plano ou ferramenta,
sem diferenciar acento nem maiúscula. Ela não muda a sugestão de melhor conta.

### Conta e login não são a mesma coisa

Um **login** é uma pasta de perfil do app ou o login do sistema de uma CLI. A
**conta** é quem está logada ali, e quem diz isso é a própria CLI. Por isso:

- a mesma conta em duas pastas, ou numa pasta e no login do sistema, aparece **uma
  vez**, com os logins em **Ver detalhes**. Se um deles perde a sessão, o número vem
  do outro, e o que saiu ganha o próprio **Entrar de novo**;
- um login que troca de conta (`codex login` com outro e-mail) passa a mostrar a
  conta nova. Antes isso dava "A CLI informou outra conta" a cada rodada;
- só junta com certeza: a mesma identidade e o mesmo espaço de trabalho (no Codex, o
  ID da conta; sem ele, plano e organização iguais). O mesmo e-mail com a conta
  pessoal e a da empresa continua separado, porque os limites são separados. No Openia
  nada é juntado: ele informa o nome da chave, não a conta;
- renomear ou remover uma conta nas Configurações vale na hora aqui.

No banco, cada linha de `agent_usage_accounts` é um login, com o id do perfil, e a
cadeia de contas continua usando esse id. A migração 029 só tirou a regra que proibia
dois logins da mesma conta e deu a cada um a identidade da última medição dele:
nenhuma medição nem membro da cadeia muda. O que separa as contas é um fingerprint
SHA-256; nenhum token, cookie, chave ou senha é lido para a tela ou gravado por ela.

### Quando os números mudam

A tela abre com o que já está salvo, sem esperar consulta nem detecção das CLIs, e
consulta de novo se a última rodada completa tiver 5 minutos ou mais. Durante a rodada
ela mostra "Atualizando 3 de 11…", e cada conta muda assim que responde: uma lenta não
segura as outras. São no máximo quatro consultas ao mesmo tempo, com teto de 90
segundos na rodada; se o teto cortar contas, a rodada seguinte começa pelas que estão há
mais tempo sem consulta. **Recomeçar**, que só existe durante a rodada, encerra as consultas
em andamento e começa outra.

- **Atualizar** lê todos os logins, só os limites e os dados da conta.
- **Atualizar a conta** (o ícone em cada uma) lê só ela, e no Codex também a tela do
  `/status`, que é a parte demorada do clique.
- **Sozinha**, com a tela visível: a cada 30 segundos no modo Normal e a cada 5
  minutos no Modo Performance, começando pelas contas em uso e pelas medições mais
  antigas. O Codex é lido pelo app-server, o Openia pelo `statusline` e o Claude
  pelo pedido `get_usage` da própria CLI, que não gasta crédito (ele resume o histórico local antes de responder: com
  muito histórico pode levar perto de um minuto). Cada conta do Claude é
  consultada no máximo a cada 5 minutos, mesmo depois de uma falha. Em ociosidade de 5 minutos ou
  na bateria a frequência e a concorrência caem, e com a janela oculta ou o sistema
  suspenso ela para.

Uma falha aumenta o intervalo automático daquela conta até 15 minutos; em HTTP 429
vale o `Retry-After`, com mínimo de 5 minutos. A conta sem login espera 15 minutos,
mas no Codex é lida na rodada seguinte assim que você entra. **Atualizar** não espera
nada disso. A razão da falha (sem rede, CLI não encontrada, tempo esgotado) vem de
sinais do próprio comando; o que não for reconhecido vira falha genérica, nunca "sem
rede" por chute, e a saída crua da CLI não vai para a tela.

No Claude, uma busca do uso que falha (sem rede, excesso de consultas, erro do servidor
ou login recusado) não sai como erro da CLI: ela responde com sucesso e, ou omite as
janelas, ou devolve as que guardou de uma consulta anterior. O motivo aparece só no log de
depuração dela, então a consulta pede esse log (`--debug-file`, numa pasta temporária
própria, apagada em seguida) e lê a linha `Failed to load usage data` (medida na 2.1.356
sem rede, com 401 e com 429; um 500 não a escreve). Com a linha, a leitura conta como
falha e o painel fica com o último valor medido, datado; se o motivo for de rede
(`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `ECONNRESET` e, com o firewall do Windows
bloqueando a CLI, `connect EACCES`), a conta aparece como sem rede. O app tenta de novo
sozinho; se continuar, entre de novo na conta. Por cerca de um minuto depois de uma busca
boa, a CLI responde do que guardou sem perguntar ao servidor, e isso vale como medição.
No Codex o app-server já diz o motivo (`error sending request for url …`, medido no 0.179.0
e no 0.180.0-alpha.29, com a rede cortada no Linux e bloqueada no Windows).

### Por que o Claude não é lido pelo texto do `/usage`

O `/usage` monta também o "o que está pesando no uso", lendo o histórico local inteiro.
Com 4 GB em `~/.claude/projects` (medido na 2.1.356, Windows, 22/12/2026) ele leu 3,5 GB e
levou de 70 a 230 segundos, além dos 30 do app: aquela conta nunca ganhava número. Por isso
a consulta manda o pedido `get_usage` do protocolo de controle (`-p --input-format
stream-json`) com `skip_behaviors`, que devolve só os limites, sem falar com o modelo. A
CLI o marca como experimental: na que não o atende, o app volta ao `claude -p /usage`.

### Atualizar geral e Atualizar a conta, com contas reais

Medido em 22/12/2026 no Windows com as CLIs de verdade (Claude 2.1.356, Codex
0.180.0-alpha.29), 2 logins do Claude e 7 ou 8 do Codex, pelo mesmo serviço do app:

| Ação | Tempo | CLIs abertas pela consulta | Memória (pico) |
|---|---|---|---|
| Atualizar (todos os logins) | 9 a 15 s; 65 s com o PC lotado | 2 por login | 620 a 830 MB |
| Atualizar a conta, Claude | 3 a 6 s; até 26 s | 2 (`auth status` e `get_usage`) | 130 a 170 MB |
| Atualizar a conta, Codex | 5 a 18 s | 3 (`login status`, app-server e a tela do `/status`) | 170 a 360 MB |

Só o login clicado ganha leitura nova, o número é o mesmo que a pasta dele responde quando
perguntada direto, dois cliques seguidos viram uma consulta só e o **Atualizar** no meio
de um clique descarta a leitura individual. No Codex o clique pode demorar tanto quanto a
rodada de todas, por causa da tela. macOS e Linux não foram medidos.

### O que há nos dados completos da consulta

No Claude Code são as janelas com o reset e o uso semanal por modelo (numa CLI sem
`get_usage`, o texto que o `/usage` publicou, redigido antes de ser gravado). No Codex, o **app-server** (`codex app-server --stdio`, só
leituras) traz as janelas, a reserva semanal de um modelo (marcada como limite de um
modelo só: zerada, para aquele modelo, não a conta), créditos, resets guardados, plano,
configuração, modelos e histórico de tokens. A **tela do `/status`** traz o texto exato
da CLI; ela abre o Codex escondido numa pasta temporária, nunca confirma um diálogo (o
aviso de hooks novos sai com Esc, sem confiar em nenhum) e não envia mensagem. As rodadas
rápidas mantêm o que a leitura completa já trouxe.

Ficam de fora de propósito os campos que são de cada conversa, não da conta: pasta,
permissões da pasta, Agents.md, nome, modo e ID da conversa e contexto usado. E-mail,
IDs de workspace, caminhos e instruções do `config.toml` também nunca chegam à tela.

O que cada CLI publica hoje:

| CLI | Fonte | O que aparece |
|-----|-------|---------------|
| Codex | app-server ao vivo (limites, conta, configuração, modelos e histórico de tokens) e a tela do `/status`, por conta/perfil; rollout local só como fallback | janelas de 5 h e semanal, reserva semanal por modelo, resets, créditos, plano, configuração, modelos, histórico de tokens, avisos de bloqueio e o texto do `/status` |
| Claude Code | `claude -p` ao vivo por conta/perfil: pedido `get_usage` (ou `/usage` na CLI antiga) | janelas de 5 h (quando a CLI informa) e semanal, resets e uso semanal por modelo |
| Openia | `openia statusline` ao vivo (créditos da conta no OpenRouter) | usado, restante e total em US$ |
| Gemini | — | sem endpoint não interativo seguro: a quota só existe no `/stats model` interativo. A tela diz isso uma vez, e nada é consultado nem gravado. Desde 18/06/2026 a Gemini CLI deixou de atender contas individuais (gratuita, AI Pro e Ultra) e a Antigravity CLI a substituiu, segundo o anúncio da Google. O app não abre terminal escondido para extrair esse dado |
| Antigravity | `agy usage --json` ao vivo (CLI 1.5.22 ou mais nova); `agy models` confere o login | janelas de 5 h (nos planos que têm) e semanal por grupo de modelos, com o horário da renovação. A do Gemini é a da conta; as dos outros modelos aparecem nos detalhes. Nenhum dos dois comandos abre conversa. O app lê a versão antes e, numa CLI anterior, nem chama o `agy usage` (ele poderia virar mensagem ao modelo): a amostra fica indisponível com o aviso para rodar `agy update`. Chave de API do Gemini não tem quota de conta. A atualização automática vai no máximo a cada 5 min |

**Consumo por terminal (Claude).** Todo terminal do canvas que abre o Claude Code nasce com
`--settings <userData>/claude-statusline/session-settings.json` e com o ID do terminal em
`FELIXO_PTY_SESSION_ID`: a status line do app liga só naquele processo (vale também para perfil
com `CLAUDE_CONFIG_DIR`) e não mexe no `settings.json` da pessoa. A cada resposta o script grava
`sessions/<id do terminal>.json` com uma lista branca (modelo, esforço, custo equivalente, contexto,
tokens de entrada e saída, janelas da conta; nunca pasta, caminho da transcrição, título nem texto).
O processo principal faz um `stat` por segundo por terminal vivo, manda ao renderer o lote
`agent-usage:session-changed` (`window.felixo.agentUsage.onSessionsChanged`; lista inicial em
`listSessions`) e grava a janela na conta daquele terminal, sem adivinhar identidade. Se a pessoa já
tem uma status line própria, o script do app a chama (no Windows pelo Git Bash, como o Claude faz) e
mostra a saída dela. Terminal fechado some da memória e o arquivo é apagado. O script roda com o `node` do terminal; num computador sem Node (o
instalador nativo do Claude não precisa dele), o app põe no fim do PATH o Node que ele já traz
(`claude-statusline/node-bin`), e os ganchos de confirmação usam o mesmo.

**Consumo por terminal (Codex e Gemini).** O app lê o arquivo que a própria CLI grava para a
conversa daquele terminal, achado pelo ID dela: no Codex, o último `token_count` do rollout em
`CODEX_HOME/sessions` (tokens, contexto, modelo, esforço e a janela da conta); no Gemini, a soma dos
`tokens` das respostas em `.gemini/tmp/…/chats`. Só números, modelo e horário saem do processo
principal; o texto da conversa não é guardado nem enviado, e os arquivos da CLI nunca são alterados.
Antigravity e Openia não gravam consumo por sessão; do OpenCode e do Hermes o Felixo ainda não o lê.

### No cabeçalho de cada agente

Cada bloco (e a gaveta) mostra, lado a lado e **sem somar**:

- **a janela da conta** em que ele gasta, a mais apertada primeiro (`5h 42% · sem 71%`, ou o saldo
  no Openia). Vale a medição mais nova entre o painel e os agentes da mesma conta. A partir de 80%
  aparece `!`, e de 95%, `!!`;
- **o consumo daquela sessão**: contexto usado, custo equivalente (Claude; é estimativa da CLI a
  preço de tabela e zera no `/clear`) ou tokens (Codex e Gemini);
- **≈N% est.**: uma **estimativa** da fatia da janela daquele agente. Cada alta do percentual da
  conta, desde que o app abriu, é dividida pelo que cada agente do app gastou desde a alta
  anterior (custo no Claude, tokens nos outros). Uso fora do app (outro terminal, editor, site)
  entra na mesma alta: basta um agente do app ter gasto um pouco para levar também o que veio de
  fora. Trate como ordem de grandeza.

**Conferido com as CLIs publicadas (22/12/2026).** No Claude Code 2.1.356 com login real
(Windows), o selo mudou em menos de 1 s depois de a status line gravar, e a janela semanal bateu
com o `/usage` do mesmo minuto. No Codex 0.181, a janela da conta bateu com o `/status`. Sem
conta, contra servidores locais, em Windows, macOS e Linux: janelas de 5 h e semanal do Claude,
duas contas do Codex 0.180 cada uma com a própria janela e tokens do Gemini 0.74, também com o
Gemini demorando 25 s para abrir. Não foi visto o Codex respondendo numa assinatura real.

"Não sei" nunca aparece como 0%: sem medição há `—`, medição com mais de 10 minutos leva a idade, e
onde não há fonte aparece "cota indisponível" (Gemini, OpenCode, Hermes) com o motivo no *tooltip*. Em
bloco estreito somem primeiro a estimativa e o consumo, depois o contexto; a janela da conta fica.
No Modo Performance o selo muda no máximo a cada 10 s. **Ver detalhes** mostra a seção *Uso desta
sessão* (tokens por tipo, contexto, modelo, esforço e fast ao vivo, fonte e hora), e **Limites e uso**
lista em **Gastando agora** os agentes do app e a conta que cada um gasta. O selo do cabeçalho fala em
quanto foi **usado**; a tela de limites, em quanto **sobra**.

**Custo por projeto e por modelo (aba Custo).** O painel soma, das conversas locais do Claude
(`projects/**/*.jsonl`) e do Codex (`sessions/` e `archived_sessions/`, com os arquivos
`rollout-*.jsonl` e os comprimidos `.jsonl.zst`), no login do sistema e na pasta de cada perfil de
conta, os tokens de cada resposta por dia, projeto (só o nome da pasta) e modelo, sem repetir
respostas copiadas por conversa retomada ou bifurcada. Cada linha diz se é do Claude ou do Codex.
Nunca sai texto, título nem caminho. No Codex, a entrada vem sem o cache (cobrado à parte, como leitura
de cache), e um modelo `-mini`, `-nano`, `-pro` ou `-spark` fora da tabela não herda o preço do nome
curto. O preço vem da **tabela de preços** (aba Preços, abaixo); um
`claude-pricing.json` na pasta de dados do app, se existir, tem prioridade sobre ela, no formato
`{ "source": "<origem>", "asOf": "AAAA-MM-DD", "currency": "USD", "models": { "<prefixo do modelo>":
{ "input": 0, "output": 0, "cacheRead": 0, "cacheWrite5m": 0, "cacheWrite1h": 0 } } }` (dólar por milhão de
tokens; `source` e `asOf` são obrigatórios, senão o arquivo é ignorado). Para modelo fora da tabela, a aba mostra
os tokens e "sem preço", nunca zero. Um modelo pode ter `"longPrompt"` (`overTokens` e as mesmas tarifas) para o
pedido cujo prompt, com o cache, passa desse tamanho, como o Haiku 5.5 acima de 100 mil tokens. Dia em UTC.
O arquivo, quando existe, substitui a tabela
para o Claude e para o Codex. IPC: `agent-usage:claude-cost-history`.

A primeira abertura depois de abrir o app lê todas as conversas do período, o que pode levar alguns
segundos quando há muitas. Dali em diante só é relida a conversa que mudou (data de modificação ou
tamanho); o que já foi lido fica na memória, sem gravar nada em disco, até o app fechar.

A aba só soma o que ainda está no disco: o Claude Code apaga, por padrão, as conversas com mais de
30 dias (`cleanupPeriodDays`, no `settings.json` dele), então os 90 dias podem vir incompletos e um
relatório feito antes da limpeza pode mostrar um total maior que o da aba. Também ficam de fora o
adicional do modo rápido e a cobrança por busca na web.

**Preços de modelos e assinaturas (aba Preços).** Lista o preço por API de cada modelo (por milhão
de tokens de entrada, saída e cache), as assinaturas que dão acesso a ele, e o preço de cada assinatura,
sempre em dólar e em real (e em yuan quando o preço oficial é em yuan). Cobre os fornecedores dos EUA
(Claude, ChatGPT/Codex, Google AI para Gemini e Antigravity, GitHub Copilot e Cursor), os chineses
(DeepSeek, Alibaba/Qwen, Moonshot/Kimi, Zhipu/Z.ai GLM, MiniMax, ByteDance Seed/Doubao/Trae, Baidu ERNIE,
Tencent Hy, StepFun, iFlytek Spark e 01.AI, cuja API foi encerrada) e os agregadores e ferramentas
(OpenRouter, OpenCode Zen/Go e OpenClaw, que é gratuito). Planos pré-pagos sem mensalidade aparecem
"por uso", com a taxa na observação. Uma busca e os filtros de região e fornecedor valem para as duas
listas, agrupadas por fornecedor em blocos recolhíveis. Cada item leva a URL oficial e a data em que foi
conferido. A tabela é o arquivo `app/electron/services/ai-pricing.json` (versão 2 do formato; cada item
tem `currency`, `USD` ou `CNY`): o processo principal baixa a versão da branch `main` pelo GitHub (raw)
ao abrir a aba e no botão Atualizar, com prazo de 8 s e cache de 1 hora, valida o JSON (item sem fonte
https ou sem data é descartado; preço inválido vira "sem preço") e, se a rede falhar ou a cópia online
for mais velha, usa a cópia embutida no app. Os modelos do OpenRouter vêm ao vivo da API pública dele
(`openrouter.ai/api/v1/models`, sem chave, validada, até 4 MB); os do JSON são só reserva. A cotação
(real e yuan por dólar) segue esta ordem: ao vivo do Frankfurter (taxa de referência do Banco Central
Europeu, sem chave), depois a última ao vivo salva em `ai-pricing-rate.json` na pasta de dados do app,
depois a de reserva gravada no JSON (`exchangeRates`). A aba diz de qual veio e a data dela.
"Assinatura ou API?" soma o custo do uso do Claude nos últimos 30 dias (todas as contas) e compara com
cada plano individual do Claude e, num bloco recolhido, com os planos de código dos outros fornecedores
(marcados `codingPlan` no JSON); compara só preço, não os limites de uso nem a qualidade dos modelos.
Codex e Gemini não entram nesta comparação. Para atualizar preços, edite o JSON (troque também o `asOf`
do item e o do topo) e integre na `main`: todos os apps passam a ver na próxima busca. Apps antigos (que
leem só a versão 1) recusam a tabela online nova e ficam com a embutida deles. IPC: `agent-usage:ai-pricing`.

A coleta de status line do Claude Code continua **opcional e explícita** e serve
como fallback local: em **Configurações > Contas e limites**, nas opções avançadas, o app registra um script no arquivo
de configuração do Claude Code, preserva uma status line que já exista (recusa
sobrescrever), continua imprimindo uma linha útil, e desligar a coleta devolve
a configuração ao estado anterior. A consulta principal do painel não depende
dessa instalação: ela pergunta direto à CLI.

## Conta por terminal

Cada conta cadastrada ganha uma pasta de login própria dentro do perfil do app,
e o terminal nasce autenticado nela. Não há logout entre contas: duas sessões
da mesma CLI, em contas diferentes, rodam ao mesmo tempo. O campo **Conta**
aparece no configurador de qualquer agente compatível; ele começa em **Login do
sistema**, oferece **+ Nova conta…** e mostra o botão **Remover** depois que um
perfil é selecionado. O padrão continua sendo o login que você já tem no
sistema.

O nome do perfil é único dentro de cada provedor: espaços repetidos, espaços nas
extremidades e diferenças de maiúsculas e minúsculas não criam uma segunda conta.
Para cadastrar outro login, use um nome diferente.

Na atualização do app, registros antigos que já tenham o mesmo nome são
corrigidos automaticamente: a primeira conta mantém seu identificador, os
perfis e as referências antigas são reapontados para ela e a lista deixa de
mostrar a duplicata. O perfil duplicado é preservado em uma cópia de segurança
local durante a migração; nenhuma credencial é descartada.

O login em si é feito pela própria CLI, dentro do terminal, na primeira vez que
você abre um perfil novo — o app não intermedeia credencial. A exceção são as
contas por chave ([Claude](#claude-por-chave-de-api-bloco-de-conversa),
[Gemini](#gemini-por-chave-de-api-ou-vertex-ai-terminal)) e o Openia: a chave
digitada no configurador é guardada cifrada pelo chaveiro do sistema. No Openia, Sem conta selecionada ela atualiza o login global; com conta
selecionada ela fica vinculada somente àquela conta.

Para impedir que uma conta sem chave use acidentalmente a chave global, o
configurador consulta a lista atual da conta, que só expõe o booleano
`secretConfigured`. Antes de criar o PTY, o renderer consulta novamente o
estado e o processo principal repete a validação; conta Openia sem chave é
recusada antes do processo nascer. A chave nunca atravessa o renderer e o
estado falso não revela o conteúdo do segredo.

Ao trocar de agente no configurador, a conta e a lista anterior são limpas
imediatamente; respostas assíncronas antigas não podem repopular o campo. O
provedor acompanha o terminal até o processo principal, que confere comando,
provedor e conta antes de montar o ambiente do PTY. Uma combinação stale é
recusada sem iniciar processo nem expor o perfil errado.

Como cada CLI isola o login (medido, não presumido):

| CLI | Isolamento | Observação |
|-----|-----------|------------|
| Codex | `CODEX_HOME` | variável dedicada |
| Claude Code | `CLAUDE_CONFIG_DIR` | variável dedicada |
| Gemini | `HOME` próprio | não tem variável dedicada; o perfil recebe cópia de `.gitconfig` e `.npmrc`; o `.ssh` não é copiado (levaria as chaves privadas): o git usa o `~/.ssh` real por `GIT_SSH_COMMAND`, e perfis antigos têm a cópia apagada ao abrir o app. A conta pode entrar por [chave](#gemini-por-chave-de-api-ou-vertex-ai-terminal) |
| Antigravity | nenhum | o login fica no cofre do sistema (no Windows, a entrada `gemini:antigravity` do Gerenciador de Credenciais), não na `HOME`: trocar a `HOME` não troca a conta (medido na 1.5.8). Por isso não há conta com pasta de login própria nem lugar na cadeia |
| Openia | `OPENROUTER_API_KEY` por conta; chave global sem conta | a chave é guardada cifrada pelo `safeStorage` do sistema, como a das contas por chave do Claude e do Gemini; sem chaveiro disponível, o app recusa guardar em vez de salvar em texto |

Um terminal com conta própria não herda as chaves de API do ambiente do app
(`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` e afins): quem paga é a
conta escolhida, não uma chave que estava no ambiente. O Login do sistema
continua igual. A lista completa está na
[Política de Contas](../projeto/POLITICA-CONTAS.md#isolamento-de-credenciais).

Se um terminal for reiniciado pelo drawer lateral, o `accountId` e o provedor
persistidos no bloco acompanham o novo PTY. Assim, o restart mantém o perfil
selecionado; quando o bloco não tem `accountId`, ele continua usando o login do
sistema.

Remover uma conta pede confirmação e apaga a pasta de login dela — manter
credencial órfã seria pior que refazer o login. A pasta já ausente (`ENOENT`) é
tratada como removida; se o sistema devolver qualquer outra falha, a conta e a
credencial são preservadas, um diagnóstico seguro aparece na interface e a
remoção pode ser tentada novamente. Terminais já abertos podem perder esse
login. A conta removida sai também da tela **Limites e uso**.

Cada conta cadastrada aparece em **Limites e uso** com a quota lida da pasta dela:
duas contas do mesmo provedor têm números separados, e duas pastas da mesma conta, um
número só. Conta ainda sem login aparece em **Precisa de você**.

### Claude por chave de API (bloco de conversa)

No agente **Claude**, o campo **Conta** tem **Nova conta por chave de API…**. A
conta guarda a chave do Console da Anthropic, cifrada pelo `safeStorage`, como a
do Openia. Ela não abre terminal: **Abrir conversa** cria um **bloco de
conversa** no canvas.

**Por que um bloco e não o terminal.** Medido em 19/10/2026 com o Claude Code
2.1.303, com uma organização que tinha saldo comprado zerado e crédito
promocional disponível:

| Jeito de rodar | Usa crédito promocional do Agent SDK? |
|---|---|
| Claude Code interativo (terminal), com login ou com chave | não: "Credit balance too low" |
| Claude Code sem tela (`claude -p`, o motor do Agent SDK), com a chave | sim |
| API direta / Playground | sim |

**O que o bloco faz**
- Roda o mesmo Claude Code, sem a tela dele:
  `claude -p --input-format stream-json --output-format stream-json`.
- Usa a pasta do projeto escolhido e o perfil da conta
  (`CLAUDE_CONFIG_DIR` + `ANTHROPIC_API_KEY`). As credenciais do Claude herdadas
  do ambiente do app são removidas antes.
- Mostra:
  - as respostas em Markdown;
  - cada ferramenta usada, com o resultado recolhível;
  - o gasto em US$ acumulado da conversa, informado pelo Claude Code a cada resposta.
- Aceita **imagem colada** (Ctrl+V) ou **solta** no campo de mensagem:
  - aparece em miniatura, com × para tirar, e vai junto da mensagem;
  - vale mandar só a imagem, sem texto;
  - até 10 por mensagem, em PNG, JPEG, GIF ou WebP;
  - outro formato (BMP, SVG, AVIF) vira PNG;
  - imagem acima de 5 MB ou de 8000 px é reduzida até caber;
  - a imagem vai em base64 dentro da mensagem, como a API recebe;
  - cada imagem pesa no gasto do turno e volta no contexto dos turnos seguintes.
- Usa **Modelo**, **Esforço** e **Yolo** do painel de agentes.
- **Sem Yolo**, cada ação que pede permissão (editar arquivo, rodar comando)
  aparece no bloco com **Permitir** e **Negar**.
- **Com Yolo**, roda em `bypassPermissions`.
- O contexto do canvas (padrão de qualidade, identidade, preset, arquivo de
  planejamento) vai como instrução de sistema (`--append-system-prompt-file`),
  sem gastar um turno; ele aparece recolhido no topo do bloco.
- O Claude Code abre assim que o bloco aparece, sem esperar a primeira
  mensagem (abrir não chama a API, então não gasta). Depois de 15 minutos sem
  uso o processo fecha sozinho; a próxima mensagem reabre na mesma conversa.
- **Parar** interrompe o turno sem fechar a conversa.
- A conversa fica gravada no bloco. Reabrir o app continua a mesma sessão do
  Claude (`--resume`).
- Remover o bloco encerra o processo dele.

**`/model` no bloco**
- O bloco atende o comando ele mesmo, porque sem a tela o `/model` do Claude Code não existe.
- `/model` sozinho mostra o modelo atual e as opções.
- `/model sonnet`, `opus`, `haiku` ou um nome completo (`claude-sonnet-5-5`) troca o modelo. `/model default` volta ao padrão da conta.
- A troca vale a partir da próxima mensagem: o processo reabre com o modelo novo e `--resume`, e a conversa continua.

**`/resume` no bloco**
- `/resume` lista as conversas anteriores desta conta neste projeto, da mais recente para a mais antiga, com data, número de mensagens e a primeira pergunta.
- `/resume <número>` (ou o id completo) carrega o histórico daquela conversa no bloco. A próxima mensagem continua dela (`--resume`).
- A lista vem da pasta do perfil da conta (`projects/` do `CLAUDE_CONFIG_DIR`), então só aparecem conversas desta conta.
- O gasto em US$ recomeça do zero na conversa retomada, porque o arquivo do Claude Code não guarda o custo.

O processo do bloco não herda as variáveis `CLAUDE*` e `ANTHROPIC_*` do ambiente do app; ficam só `CLAUDE_CONFIG_DIR` e `ANTHROPIC_API_KEY` da conta. Com o Felixo aberto de dentro de um Claude Code, o `CLAUDE_CODE_SESSION_ID` herdado fazia todo bloco gravar na mesma conversa.

**Avisos na conversa**
- Chave recusada (401): orienta a remover a conta e criar de novo com a chave certa.
- Sem saldo: orienta a conferir saldo e créditos no Console.
- Limite de requisições, API sobrecarregada, CLI ausente e processo que caiu também viram aviso.

**Ficam de fora desta versão**
- Os outros comandos de barra do Claude Code (`/usage`, `/compact`…). O `/model` e o `/resume` funcionam: veja abaixo.
- O modo fast (exige liberação no modo sem tela).
- A cadeia de contas: conta por chave não entra na cadeia.
- A linha da conta no painel **Limites e uso**, porque conta por chave não tem quota de assinatura.
- Ligar arquivos `.md` ao bloco depois de criado.

**Onde a conta por chave não serve**
- Terminal: é recusada com uma mensagem que aponta para o bloco.
- Agente na nuvem: também é recusada, porque ele exige uma conta com login.
- Exportar o canvas leva o bloco vazio: só o nome e as escolhas de modelo, sem
  conta, pasta, contexto nem conversa.

### Gemini por chave de API ou Vertex AI (terminal)

No agente **Gemini**, o campo **Conta** tem **Nova conta por chave de API…**
(chave do Google AI Studio) e **Nova conta por chave do Vertex AI…** (chave de
API do Google Cloud, no modo expresso: não pede projeto nem região). A chave é
guardada cifrada pelo `safeStorage` e, diferente da conta do Claude por chave, a
conta **abre terminal**: o ambiente dele recebe a chave, e só o dele.

- O uso é cobrado na chave. Na cadeia de contas ela conta como cobrança por uso.
- O login já vem escolhido no perfil: não é preciso usar `/auth`. Digitar a chave
  na tela da CLI a guardaria no cofre do sistema, que o Login do sistema também lê.
- Para trocar a chave ou remover a conta, use as configurações de contas das CLIs.
- O agente que roda nesse terminal consegue ler a própria chave no ambiente, como
  em qualquer terminal com `GEMINI_API_KEY` definida.

## Cadeia de contas

Quando a conta de um terminal bate o limite de uso, perde o login ou fica sem
crédito, a **cadeia de contas** propõe continuar o trabalho em outra conta
cadastrada, inclusive de outro provedor. Ela vem **desligada** e nunca troca
sozinha: toda troca mostra de qual conta sai, para qual vai e por quê, e só
acontece depois da sua confirmação. Para ligar, abra **Configurações → Contas e
limites** e habilite as contas que podem receber uma troca.

- **Quatro estratégias:** Ordem manual, Rodízio, Mais quota primeiro e
  Assinatura antes de uso. "Mais quota" compara a capacidade absoluta
  (`restante% × multiplicador do plano`): 50% num plano 20x vem antes de 100%
  num plano 1x.
- **Só conta apta recebe uma troca:** login conferido pela própria CLI naquela
  conta nos últimos 15 minutos, fora de espera. Quota só pesa com medição
  recente.
- **O terminal antigo fica intacto.** A troca abre um bloco novo na conta de
  destino, com o histórico mascarado como contexto; o processo que está rodando
  nunca troca de conta, e o app não escreve nele.
- **Limite não se confunde com rede.** Queda de rede, servidor sobrecarregado e
  tempo esgotado não põem a conta em espera nem geram proposta.
- **Um bloco escolhido à mão continua fixo** na conta dele, e toda troca fica
  registrada com motivo e horário na aba **Trocas**.
- O orquestrador do chat também pede confirmação antes de trocar de provedor.

Como usar, passo a passo, no [Guia do Usuário](GUIA-USUARIO.md#cadeia-de-contas-seguir-em-outra-conta-com-a-sua-confirmação);
a regra completa na [Política de Contas](../projeto/POLITICA-CONTAS.md); as
camadas e o fluxo na [Arquitetura](../projeto/ARQUITETURA.md#cadeia-de-contas).

Ideias para quem quiser contribuir: captura do aviso de limite como ele aparece de
verdade no terminal em Linux, macOS e Windows, e medição de uso por conta sob
demanda para "Mais quota" comparar mais contas.

---

Voltar ao [README](../../README.md).

## Plugins por conta

**Ferramentas > Plugins** mostra os plugins do Claude Code e do Codex e as
extensões do Gemini da conta escolhida no topo do painel; o que você instala ali
vale só para aquela conta. A lista vem da própria CLI (o app não guarda cópia).

- **Instalar, ligar, desligar, atualizar e remover** abrem sempre uma confirmação
  com a conta e a origem do código. Plugin executa código de terceiros na sua
  máquina e pode ler os projetos abertos e registrar servidores MCP e hooks.
- O app age só no escopo `user` da conta e nunca aceita sozinho um plugin que se
  instala rodando um comando do marketplace: a CLI recusa e a mensagem dela
  aparece na tela (instale esse pelo terminal, lendo o comando).
- O Codex só instala e remove (a CLI dele não liga, desliga nem atualiza). O
  Gemini não tem catálogo: a extensão entra por endereço `https` do repositório,
  e confirmar **Atualizar** também aceita o que a versão nova passar a carregar
  (contexto, servidores MCP, hooks).
- Na aba **Marketplaces** (Claude e Codex) você adiciona um marketplace por
  `dono/repositório` do GitHub ou endereço `https` (pasta local não entra) e
  remove os que não quer, sempre com confirmação e só na conta escolhida. Ao
  remover, o Claude Code desinstala junto os plugins que vieram dele; o Codex não
  os apaga, então remova antes os que não quiser manter.
- Contas do Claude por chave de API não aparecem (não têm pasta de plugins).

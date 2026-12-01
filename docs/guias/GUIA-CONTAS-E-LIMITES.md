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
- no aviso **Não foi possível instalar as CLIs de IA**, que só aparece quando a instalação automática falha, o botão **Ver diagnóstico**.

Cada CLI com instalação automática (Codex, Claude Code e Gemini) ganha uma linha com a causa e a próxima ação. As causas possíveis são: pronta, não instalada, instalada mas invisível ao app (fora do `PATH`), bloqueada por permissão, sem resposta a tempo, atalho que não executa, falha ao responder, instalação incompleta ou falha de rede. Com o diagnóstico na tela, **Instalar** só continua onde reinstalar resolve, isto é, em "não instalada" e "instalação incompleta". **Copiar texto para o suporte** copia um resumo que o processo principal já limpa: sem nome de usuário, URL nem segredo.

O diagnóstico é uma fotografia. Fechar o gerenciador o descarta, e **Atualizar detecção** o refaz se ele estiver na tela. O Openia não entra no diagnóstico e mantém o **Instalar** de sempre.

## Limites e uso por conta

O painel **Limites e uso** (menu **Ferramentas** do canvas) reúne as contas
detectadas de cada CLI instalada, agrupadas por provedor. Cada provedor abre com
um **resumo**: para cada conta, o identificador numa linha própria e, logo
abaixo dele, o plano, quanto sobra em cada janela de uso da conta e o status da
leitura — dá para comparar as contas do mesmo provedor de uma vez. Logo abaixo,
o **/status completo** de cada conta fica recolhido e abre com um clique: as
barras com o horário do reset, a fonte, os resets bancados e todos os dados que
a CLI publica. O identificador da conta aparece inteiro, mesmo com o painel
estreito, para dar para dizer qual linha é qual; quem separa as contas
por dentro é um fingerprint SHA-256, não esse texto. Nenhum token, cookie,
chave ou senha é lido para o painel ou gravado por ele.

Cada número mostra de onde veio e **quando foi medido**, que nem sempre é quando
o app leu — uma fonte que só é atualizada durante a sessão continua exibindo o
último valor conhecido, marcado como antigo em vez de apresentado como atual.
Onde a CLI não oferece cota consultável sem interação, o painel diz isso por
extenso, em vez de mostrar zero. Na atualização manual, as fontes ao vivo são
consultadas por conta/perfil: o Codex lê o app-server autenticado e a tela do
`/status` (ver abaixo), o Claude roda `claude -p /usage` (respondido pela
própria CLI, sem pedido ao modelo), e o Openia chama seu `statusline`. Por isso o painel não copia o
limite do login do sistema para outra linha. Ao
abrir, o painel mostra o que já tem e só consulta de novo se a última coleta
completa tiver 5 minutos ou mais (ou se ainda não houve coleta desde que o app
abriu). Abaixo disso, a coleta recente vale para aquela abertura, e o selo
**ao vivo** mostra a hora dela: abrir e fechar o painel várias vezes não refaz
a consulta de todas as contas. O botão **Atualizar** sempre repete a consulta
completa. Enquanto o painel estiver visível, um scheduler único no processo
principal inicia rodadas a cada ~30 segundos no modo Normal e a cada 5 minutos
no Modo Performance. Ele consulta até quatro contas ao mesmo tempo, priorizando
sessões abertas e leituras mais antigas. Nessa cadência, o Codex consulta só os
limites pelo app-server e o Openia executa `statusline`; o Claude recebe atualizações da status line local
pelo watcher, sem consulta agendada, e o Gemini fica fora por depender de uma sessão
interativa. Assim, a atualização automática evita as fontes lentas ou sem quota
consultável fora da sessão. Em ociosidade prolongada (5 minutos) ou usando
bateria, a frequência cai para no máximo uma consulta por conta a cada 5 ou 2
minutos, respectivamente, e a concorrência cai para duas. A cadência de 5 minutos
do Modo Performance permanece igual em atividade, ociosidade e bateria. O
scheduler pausa ao ocultar a janela ou suspender o sistema, mas não interrompe
uma consulta apenas por ligar o Modo Performance. O botão **Atualizar** continua
disponível nesse modo. Uma falha
aumenta o intervalo daquela conta até 15 minutos; para HTTP 429, respeita
`Retry-After` com mínimo de 5 minutos, e conta sem autenticação tenta de novo
após 15 minutos. O botão **Atualizar** não espera o backoff.

Ao ocultar ou suspender o app durante uma consulta agendada, a consulta é
cancelada e sua resposta não substitui a última amostra salva. Se o **Atualizar**
manual começar enquanto há uma consulta agendada, ela é cancelada antes da
rodada completa. Como muitas contas podem demorar mais que 30 segundos para
serem todas consultadas, cada uma é atualizada na próxima rodada em que estiver
elegível; o intervalo é a cadência do scheduler, não uma promessa de que todas
as contas terminem dentro de 30 segundos.

Em uma atualização manual completa, as contas consultam no máximo quatro por
vez e as demais esperam a vez. Se a rodada passar de 90 segundos, ou se você usar
**Reconectar**, as CLIs em andamento são encerradas e as contas que ainda não
tinham sido consultadas ficam com a última leitura e a mensagem do cancelamento.

Quando a rodada não traz número, o painel diz por quê, com uma frase fixa por
razão (a saída crua da CLI não vai para a tela): **a conta não está logada** (a
CLI respondeu que não há sessão: é ausência de dado, então o selo é
**Indisponível**, não **Erro**), **sem rede ou rede bloqueada**, **CLI não
encontrada**, **a consulta passou do tempo limite** ou uma falha genérica, que
mantém a mensagem da própria rodada. Sessão ausente, CLI ausente e tempo
esgotado vêm de sinais do próprio comando; a rede é reconhecida por assinaturas
de texto (`ENOTFOUND`, `ECONNREFUSED`, `error sending request`…), então o que não
casar cai em falha genérica, nunca em "sem rede" por chute. Essa razão fica na
amostra e o serviço a soma à capability da fonte numa **disponibilidade** por conta
(`availability`), que o painel lê em vez de adivinhar por `metrics.length` ou
pela limitação.

Com a rodada atual sem número e uma leitura anterior guardada, o card e o resumo
mostram essa leitura **esmaecida**, com a etiqueta **Último valor conhecido,
lido há 5 min** (**medido**, quando a CLI informa o momento da medição) e o
motivo da falha: o número antigo não parece uma leitura nova. Na conta sem
sessão do Claude Code e do Codex o painel oferece **Abrir terminal da conta**,
que abre um terminal rodando `claude auth login` ou `codex login` (a conta com
pasta de login própria usa a pasta dela; a "Conta desta máquina" usa o login do
sistema). O login em si é feito por você, no terminal: o app não o automatiza.
Gemini e Openia não têm o botão.

### Atualizar uma conta só e filtrar as contas

Ao lado do identificador de cada conta há um botão **Atualizar a conta**, que
refaz a consulta só dela, em vez de uma por conta como o **Atualizar** do topo.
O que ele lê depende da conta, e o texto de ajuda do botão diz qual é o caso:

- **conta com login próprio** (cadastrada em *Conta por terminal*): consulta só a
  pasta de login dela. É uma CLI aberta em vez de uma por conta, e as outras
  linhas ficam exatamente como estavam;
- **"Conta desta máquina" e contas cadastradas à mão**: não têm pasta própria,
  então todas dividem **uma** consulta por provedor, a do login do sistema. O
  botão relê essa sessão, e o número aparece na conta a que a sessão pertence:
  se você clicar numa conta cadastrada que não é a que está logada na máquina, ela
  mostra "a CLI informou outra conta" e o número vai para a conta certa. É o mesmo
  resultado que o **Atualizar** do topo daria, só sem consultar as demais.

A atualização de uma conta não muda a hora da **última coleta completa** (a que o
painel usa para decidir se consulta de novo ao abrir). Dois cliques na mesma
consulta viram uma só, e os botões ficam desabilitados enquanto uma rodada
completa está em andamento, porque ela já lê todas as contas. Se uma rodada completa
(ou o **Reconectar**) começa durante a atualização de uma conta, essa atualização é
cancelada e descartada: gravar o resultado dela por cima de uma leitura mais nova
seria pior que não gravar. O mesmo teto de 90 segundos vale. O botão existe no
painel do canvas e no modal **Uso e limites dos agentes** do chat.

Com **6 contas ou mais** aparece uma barra de filtro acima da lista (abaixo disso o
painel cabe em uma ou duas telas e a barra só ocuparia espaço). O número vem de uma
medição: cada conta ocupa cerca de 109 px e o painel já rola com 3 contas numa
janela de 696 px; com 6 são ~2,3 telas de rolagem. A barra tem:

- uma **busca** por nome, e-mail (como o painel o exibe, mascarado) ou plano, sem
  diferenciar acento nem maiúscula; vários termos exigem todos;
- o atalho **Precisa de atenção (N)**, que mostra só as contas com erro, leitura
  desatualizada, sem sessão ou ainda sem número. A conta cuja fonte nunca entrega
  número (o Gemini, só no `/stats model` interativo) não conta: não há o que fazer
  por ela, e ficaria para sempre na lista;
- o contador **X de Y contas** e **Limpar filtro**, quando há filtro ligado.

O provedor que fica sem nenhuma conta no filtro some da tela, em vez de dizer
"nenhuma conta vinculada". O filtro é só de exibição: o **Atualizar** e o
**Reconectar** continuam consultando todas as contas, e o filtro volta vazio ao
reabrir o painel. A barra fica na tela enquanto houver filtro ligado, mesmo que
o número de contas caia abaixo de 6, para o filtro nunca esconder uma conta em
silêncio.

No Claude Code, cada linha também traz **Dados completos do /status**: as janelas
com o reset e o texto que o `/usage` publicou (inclusive a semana por modelo e o que
pesou no uso nas últimas 24 horas e 7 dias), redigido antes de ser armazenado. A
janela de 5 h aparece só quando a CLI a informa. E-mail, organização, modelo e versão
não vêm mais: eles saíam da tela interativa do `/status`, que o app deixou de abrir
porque ela pergunta se a pasta é confiável antes de aceitar o comando.

No Codex, o `/status` completo de cada conta vem de duas leituras feitas ao
mesmo tempo, com o login daquela conta:

- **app-server** (`codex app-server --stdio`, só leituras): as janelas de 5 h e
  semanal, a reserva semanal de um modelo (marcada **só este modelo** — zerada,
  ela para aquele modelo, não a conta, e a cadeia de contas não a usa), o
  limite de gasto individual de workspace quando existe, créditos avulsos,
  resets bancados, tipo de login e plano, a configuração de modelos (modelo,
  esforço, resumo, verbosidade, provedor, nível de serviço, aprovação,
  sandbox, janela de contexto, compactação e busca na web — "padrão da CLI"
  quando não definida), os modelos disponíveis, o histórico de tokens da conta
  e os avisos de bloqueio de uso (que também aparecem no resumo);
- **tela do `/status`**: o texto exato que a CLI imprime — a linha do modelo
  com esforço e resumos, o provedor, a conta e o rótulo de cada limite — e o
  link da página de uso. A leitura abre o Codex escondido numa pasta temporária
  marcada como confiável só naquela execução (`-c projects=...`), espera os
  servidores MCP subirem e só digita com o campo de mensagem vazio, nunca
  responde a um diálogo com Enter e não envia mensagem nenhuma: o `config.toml`,
  o histórico e as sessões do Codex ficam como estavam. A leitura reconhece o
  `/status` com moldura (até o Codex 0.158) e sem moldura (0.159 em diante). Se
  a tela não for lida, os números continuam valendo e os detalhes dizem por quê.

Ficam de fora **de propósito** os campos do `/status` que descrevem a conversa
aberta em um terminal, não a conta: pasta, permissões da pasta, Agents.md,
nome e modo da conversa, ID da sessão e janela de contexto usada. O cartão do
Codex avisa isso. E-mail, IDs de conta/workspace, caminhos e instruções do
`config.toml` também nunca chegam ao painel.

O que cada CLI publica hoje:

| CLI | Fonte | O que aparece |
|-----|-------|---------------|
| Codex | app-server ao vivo (limites, conta, configuração, modelos e histórico de tokens) e a tela do `/status`, por conta/perfil; rollout local só como fallback | janelas de 5 h e semanal, reserva semanal por modelo, resets, créditos, plano, configuração, modelos, histórico de tokens, avisos de bloqueio e o texto do `/status` |
| Claude Code | `claude -p /usage` ao vivo por conta/perfil | janelas de 5 h (quando a CLI informa) e semanal, resets e o texto do `/usage` |
| Openia | `openia statusline` ao vivo (créditos da conta no OpenRouter) | usado, restante e total em US$ |
| Gemini | — | sem endpoint não interativo seguro: a quota só existe no `/stats model` interativo e fica explicitamente indisponível, nunca 0% nem barra. Desde 18/06/2026 a Gemini CLI deixou de atender contas individuais (gratuita, AI Pro e Ultra) e a Antigravity CLI a substituiu, segundo o anúncio da Google. O app não abre terminal escondido para extrair esse dado |
| Antigravity | `agy models` (só o login) | a CLI 1.5.8 não publica quota por comando não interativo: o painel confere o login, que leva de 3 a 5 s e não gasta cota, e a amostra fica indisponível com o motivo |

**Consumo por terminal (Claude).** Todo terminal do canvas que abre o Claude Code nasce com
`--settings <userData>/claude-statusline/session-settings.json` e com o ID do terminal em
`FELIXO_PTY_SESSION_ID`: a status line do app liga só naquele processo (vale também para perfil
com `CLAUDE_CONFIG_DIR`) e não mexe no `settings.json` da pessoa. A cada resposta o script grava
`sessions/<id do terminal>.json` com uma lista branca (modelo, esforço, custo equivalente, contexto,
tokens de entrada e saída, janelas da conta; nunca pasta, caminho da transcrição, título nem texto).
O processo principal faz um `stat` por segundo por terminal vivo, manda ao renderer o lote
`agent-usage:session-changed` (`window.felixo.agentUsage.onSessionsChanged`; lista inicial em
`listSessions`) e grava a janela na conta daquele terminal, sem adivinhar identidade. Se a pessoa já
tem uma status line própria, o script do app a chama e mostra a saída dela. Terminal fechado some da
memória e o arquivo é apagado.

**Consumo por terminal (Codex e Gemini).** O app lê o arquivo que a própria CLI grava para a
conversa daquele terminal, achado pelo ID dela: no Codex, o último `token_count` do rollout em
`CODEX_HOME/sessions` (tokens, contexto, modelo, esforço e a janela da conta); no Gemini, a soma dos
`tokens` das respostas em `.gemini/tmp/…/chats`. Só números, modelo e horário saem do processo
principal; o texto da conversa não é guardado nem enviado, e os arquivos da CLI nunca são alterados.
Antigravity e Openia não gravam consumo por sessão.

### No cabeçalho de cada agente

Cada bloco (e a gaveta) mostra, lado a lado e **sem somar**:

- **a janela da conta** em que ele gasta, a mais apertada primeiro (`5h 42% · sem 71%`, ou o saldo
  no Openia). Vale a medição mais nova entre o painel e os agentes da mesma conta. A partir de 80%
  aparece `!`, e de 95%, `!!`;
- **o consumo daquela sessão**: contexto usado, custo equivalente (Claude; é estimativa da CLI a
  preço de tabela e zera no `/clear`) ou tokens (Codex e Gemini);
- **≈N% est.**: uma **estimativa** da fatia da janela daquele agente. Cada alta do percentual da
  conta, desde que o app abriu, é dividida pelos tokens que cada agente do app gastou desde a alta
  anterior. Uso fora do app (outro terminal, editor, site) entra na mesma alta e é atribuído aos
  agentes do app: trate como ordem de grandeza.

"Não sei" nunca aparece como 0%: sem medição há `—`, medição com mais de 10 minutos leva a idade, e
onde não há fonte aparece "cota indisponível" (Gemini, Antigravity) com o motivo no *tooltip*. Em
bloco estreito somem primeiro a estimativa e o consumo, depois o contexto; a janela da conta fica.
No Modo Performance o selo muda no máximo a cada 10 s. **Ver detalhes** mostra a seção *Uso desta
sessão* (tokens por tipo, contexto, modelo, esforço e fast ao vivo, fonte e hora), e **Limites e uso**
lista, sob cada conta, os agentes do app que estão gastando aquela janela.

**Custo por projeto e por modelo (aba Custo).** O painel soma, das conversas locais do Claude
(`projects/**/*.jsonl` do login do sistema e da pasta de cada perfil de conta), os tokens de cada
resposta por dia, projeto (só o nome da pasta) e modelo, sem repetir respostas copiadas por conversa
retomada. Nunca sai texto, título nem caminho. O preço vem da **tabela de preços** (aba Preços, abaixo); um
`claude-pricing.json` na pasta de dados do app, se existir, tem prioridade sobre ela, no formato
`{ "source": "<origem>", "asOf": "AAAA-MM-DD", "currency": "USD", "models": { "<prefixo do modelo>":
{ "input": 0, "output": 0, "cacheRead": 0, "cacheWrite5m": 0, "cacheWrite1h": 0 } } }` (dólar por milhão de
tokens; `source` e `asOf` são obrigatórios, senão o arquivo é ignorado). Para modelo fora da tabela, a aba mostra
os tokens e "sem preço", nunca zero. Dia em UTC. IPC: `agent-usage:claude-cost-history`.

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
Codex e Gemini ainda não entram nessa soma. Para atualizar preços, edite o JSON (troque também o `asOf`
do item e o do topo) e integre na `main`: todos os apps passam a ver na próxima busca. Apps antigos (que
leem só a versão 1) recusam a tabela online nova e ficam com a embutida deles. IPC: `agent-usage:ai-pricing`.

A coleta de status line do Claude Code continua **opcional e explícita** e serve
como fallback local: pelo botão do painel, o app registra um script no arquivo
de configuração do Claude Code, preserva uma status line que já exista (recusa
sobrescrever), continua imprimindo uma linha útil, e desligar a coleta devolve
a configuração ao estado anterior. A consulta principal do painel não depende
dessa instalação: ela usa o `/usage` ao vivo.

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
você abre um perfil novo — o app não intermedeia credencial. A exceção é o
Openia: a chave digitada no configurador é guardada cifrada pelo chaveiro do
sistema. Sem conta selecionada ela atualiza o login global; com conta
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
| Gemini | `HOME` próprio | não tem variável dedicada; o perfil recebe cópia de `.gitconfig` e `.npmrc`; o `.ssh` não é copiado (levaria as chaves privadas): o git usa o `~/.ssh` real por `GIT_SSH_COMMAND`, e perfis antigos têm a cópia apagada ao abrir o app |
| Antigravity | nenhum | o login fica no cofre do sistema (no Windows, a entrada `gemini:antigravity` do Gerenciador de Credenciais), não na `HOME`: trocar a `HOME` não troca a conta (medido na 1.5.8). Por isso não há conta com pasta de login própria nem lugar na cadeia |
| Openia | `OPENROUTER_API_KEY` por conta; chave global sem conta | é o único caso em que o app guarda um segredo, cifrado pelo `safeStorage` do sistema; sem chaveiro disponível, o app recusa guardar em vez de salvar em texto |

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
login. Conta com login próprio só se remove aqui: em **Limites e uso** ela não
tem o botão **Remover**, que existe apenas nas contas cadastradas à mão e
arquiva somente o histórico local de uso (decisão do Felipe, 17/11/2026: o
painel recria a conta a partir do perfil, então um Remover ali prometeria o que
o app desfaz).

Cada conta cadastrada também vira uma linha própria no painel **Limites e uso**,
com a quota lida da pasta dela — é assim que duas contas do mesmo provedor
aparecem com números separados. Enquanto a conta não tiver sido usada, a linha
diz isso em vez de mostrar zero.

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

## Cadeia de contas

Quando a conta de um terminal bate o limite de uso, perde o login ou fica sem
crédito, a **cadeia de contas** propõe continuar o trabalho em outra conta
cadastrada, inclusive de outro provedor. Ela vem **desligada** e nunca troca
sozinha: toda troca mostra de qual conta sai, para qual vai e por quê, e só
acontece depois da sua confirmação. Para ligar, abra **Ferramentas → Limites e
uso → Cadeia** e habilite as contas que podem receber uma troca.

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
  Gemini não tem catálogo: a extensão entra por endereço `https` do repositório.
  Marketplaces novos ainda se adicionam pelo terminal.
- Contas do Claude por chave de API não aparecem (não têm pasta de plugins).

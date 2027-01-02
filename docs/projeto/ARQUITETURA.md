# Arquitetura vigente — Felixo AI Core

Status: concluido.
Última revisão: 2026-09-29.

> **Registro novo vai para o `IA.md` da raiz** (local, fora do repositório), e não para o
> [`docs/projeto/IA.md`](IA.md), mesmo onde o texto abaixo o cita: ele é histórico até
> 03/11/2026 e não recebe entradas novas (decisão de 18/11/2026; ver
> [`docs/README.md`](../README.md)).

## Princípio do produto

O Felixo AI Core é **canvas-first**. O canvas organiza agentes, terminais,
arquivos, notas, grupos e páginas web; as conexões e os arquivos compartilhados
formam o contexto de trabalho.

O modo de chat foi depreciado. A implementação continua no repositório para
abrir sessões e exportar dados legados, mas é uma fronteira de compatibilidade:
novas capacidades, documentação de uso e decisões de arquitetura devem apontar
para o canvas.

## Mapa de camadas

```text
Electron main
├── core/                 descoberta de CLI, paths, shell e ciclo de vida
├── services/             IPC, PTY, adapters, contas, uso, Git e persistência
├── orchestration/        execuções multi-agente e continuidade
├── orchestrator/         planejamento, disponibilidade e políticas de spawn
├── mcp/                  registro central de MCPs (cofre safeStorage, injeção no spawn do Claude, do Codex e do Gemini; o cliente OAuth fixo de uma entrada, como o do Slack, vai só ao Claude), o MCP do Storybook do projeto do agente (`storybook-mcp.cjs`, sem cadastro), saúde e supervisão dos compartilhados (`saude.cjs`: estado único, sonda por `initialize` nos endereços locais, um processo por servidor, log sem segredo; por conta, `mcp-claude-status.cjs` com um `claude mcp get` por MCP de endereço, nunca `mcp list`, e `mcp-codex-status.cjs` pelo app-server), validador do catálogo curado, intermediário do controle da tela (`tela-mcp.cjs`: um agente por vez, só ferramentas de tela, fora do yolo), regras do Notion (`notion-mcp.cjs`: um por agente, chave da conexão do bloco Tarefas, só leitura no yolo, como o WhatsApp Business) e catálogo planejado do Felixo
└── windows/              janela principal e estado da janela
        │ preload tipado / contextIsolation
        ▼
React renderer
├── features/canvas/      superfície principal e sessões PTY reais
├── features/shared/      tipos, componentes e serviços compartilhados
└── features/chat/        superfície legada para compatibilidade
```

O processo principal continua responsável por processos, arquivos, Git,
contas, banco e IPC. O renderer compõe a interface e não recebe acesso direto
ao Node. O preload expõe somente os contratos necessários em `window.felixo`.

### Segredos cifrados pelo `safeStorage`

Todo arquivo de segredo (contas de CLI, Notion, ditado, MCP e n8n) passa por
`electron/core/encrypted-file.cjs`, que usa só a API assíncrona do
`safeStorage` (o Electron 46 remove a síncrona). O formato em disco não mudou:
o que a versão anterior cifrou continua sendo lido.

- **Gravar** é assíncrono, um de cada vez por arquivo, com escrita atômica.
- **Ler** é síncrono e sai da memória do processo principal, porque o terminal
  nasce de forma síncrona e precisa da chave da conta. Os arquivos são
  decifrados antes de a janela abrir (`aquecerCofres`, com prazo de 5 s para um
  chaveiro que pergunte algo na tela) e a cada gravação. O texto em memória só
  vale enquanto os bytes do arquivo forem os mesmos.
- **Chaveiro que ainda não respondeu (macOS, depois de atualizar):** `ler` lança e
  cada loja trata como "sem segredo", mas quem grava lê antes (`carregar`) e
  espera a resposta. Gravar sem ter lido passaria por cima do arquivo. O Electron
  pergunta uma vez por abertura: negado, cifrar e decifrar falham até fechar o app.
- **Linux sem chaveiro:** a API assíncrona não recusa; ela cifra com a chave
  fixa do Chromium (prefixo `v10`), que só ofusca. O app trata isso como "sem
  cifra" e não grava.
- Um arquivo novo de segredo entra em `ARQUIVOS_CIFRADOS`; o teste do módulo
  confere a lista contra o que as lojas gravam.
- **Exceção do ditado (R5):** no app instalado do Windows, com a cópia no
  cofre do sistema em dia, `speech-key.bin` não é decifrado nem ao abrir nem ao
  transcrever: o addon `felixo-vault` envia o áudio com a chave do cofre.

### Tarefas do Notion no Canvas

O painel `Tarefas Notion` usa uma integração nativa no processo principal; ele
não abre o `notion-workspace-app` nem reutiliza o conector `notion-tasks`. Cada
pessoa cadastra a própria conexão e escolhe uma `data_source` compartilhada
com ela. O token fica somente em `config/notion-connection-secrets.bin`,
cifrado pelo `safeStorage`; o JSON público ao lado guarda apenas rótulo,
perfil, timestamps e o indicador `hasToken`.

O cliente REST usa a versão oficial `2026-03-11`, descobre data sources pelo
endpoint de busca, consulta schema/páginas com paginação limitada e executa
criar, editar, concluir/reabrir e enviar para a lixeira. Timeouts, 429 e erros
transitórios têm retry limitado; mensagens de erro nunca devolvem token ou
corpo cru ao renderer. O cache SQLite (`notion_task_cache` e
`notion_sync_state`) é isolado por conexão + data source: uma falha de rede
devolve o último snapshot como `stale`, sem anunciar uma alteração como salva
antes da confirmação do Notion.

O preload expõe somente dados normalizados e a ferramenta é carregada sob
demanda, junto com as outras ferramentas do canvas. O painel mostra a origem
da sincronização, filtros por texto/estado, seleção de tabelas compartilhadas,
formulário guiado pelo schema reconhecido e confirmação antes de arquivar.

A aba **Painel** do mesmo bloco não tem IPC próprio. As funções puras de
`services/notion-repo-board.ts` montam os cartões no renderer a partir das
tarefas já carregadas. Elas agrupam por uma coluna `select`, `multi_select`,
`status` ou `relation`, contam abertas e concluídas pelo `completed`
normalizado e, quando o agrupamento não é uma ligação, casam cada grupo com a
database de detalhes. O casamento é pelo nome depois de `dono/` no título ou
pelo fim do link. No empate, vence a linha mais ligada pelas tarefas do grupo
e depois a que não é fork. A database de detalhes é o alvo da coluna de
ligação no schema (`relation.data_source_id`) e é lida por
`hooks/useNotionDetailsSource.ts` pelo mesmo `notion:tasks:list`, com o
snapshot local antes. O Painel só desenha quando a lista na tela é a database
inteira (estado `all`, sem busca enviada ao Notion), para que a lista filtrada
de outra aba nunca vire placar. Preferências ficam em
`felixo:notion-repo-board:<conexão>:<database>`.

A exportação da tabela (botão **Exportar**) não pede nada ao Notion:
`services/notion-table-export.ts` monta, no renderer, os cabeçalhos e o texto de
cada célula do recorte na tela, com as mesmas funções que a tabela usa. CSV e
Markdown saem pelo `files:save-text`. O Excel vai por `files:save-xlsx`
(`file-export-ipc-handlers.cjs`, mesmo diálogo), que confere os tetos de linhas,
colunas e tamanho e monta o arquivo em `electron/core/xlsx-writer.cjs` só com o
`node:zlib`, sem dependência de planilha.

O recorte da tabela que vale para todas as abas fica em
`services/notion-task-scope.ts`, gravado em
`felixo:notion-task-scope:<conexão>:<database>`. Ele guarda o repositório
escolhido (um valor da coluna de agrupamento do Painel, que só vale enquanto o
Painel agrupa pela mesma coluna) e a etapa; concluídas ou não é assunto das abas
**Para fazer**, **Concluídas** e **Todas**. O seletor lista os cartões das tarefas já
carregadas, montados por `buildRepoCards`. O clique num cartão do Painel grava o
repositório e limpa a etapa e a busca, para a tabela mostrar o total do cartão.

A conexão e a database que cada bloco mostra ficam no `data` do próprio nó
(`notionConnectionId` e `notionDataSourceId`), gravado no canvas pelo
`onDataChange` que o `CanvasView` injeta; dois blocos podem apontar para
databases diferentes. A sincronização automática desligada também fica ali
(`notionAutoSync: false`; bloco sem o campo abre ligado). Ao reabrir, a escolha só vale se ainda estiver na lista
(`services/notion-tasks-selection.ts`): conexão removida ou database que sumiu
volta para a primeira. A aba inicial segue `openingViewId`, a mesma regra da
troca de database. O percentual do cartão é `progressPercent`: multiplica antes
de dividir (sem o 57,4999… de `253 / 440 * 100`), e 100% só aparece com tudo
feito, 0% só com nada feito.

**Ordenação e filtros seguem a ordem visual do schema, não a alfabética.**
`notion-task-sort.ts` usa `schemaOptionOrder` pra ler a ordem real de
`select`/`status`: `select` é a ordem do array `options`; `status` tem grupo
("A fazer"/"Em andamento"/"Concluído") e a ordem certa vem de percorrer
`groups[].option_ids` nessa ordem — o array `options` do topo é só a lista
completa, sem garantia de bater com a ordem visual. `notion-task-views.ts`
reaproveita a mesma função pra montar a lista de opções de um filtro. A chave
de ordenação de cada tarefa é calculada **uma vez por tarefa** antes do
`.sort()` (nunca dentro do comparador, que roda O(n log n) vezes) — em 792
linhas isso é a diferença entre ~792 e ~15.000 chamadas de formatação.

**Carga completa.** A tabela e o Painel usam uma carga só, da database inteira:
pedem `complete: true`, que sobe o teto de `MAX_QUERY_PAGES` (2.000 linhas) para
`MAX_COMPLETE_QUERY_PAGES` (20.000); aba, repositório, etapa e busca filtram na
tela. Acima de 20.000 o painel avisa que a lista está cortada. São um pedido por
100 linhas, então `shouldDeferAutoSync` segura o auto-sync de 60 s por 10 min
quando a carga passa de 2.000 linhas e nunca enfileira outra enquanto uma está em
andamento; e `listTasks` não troca um snapshot maior pelo de uma carga cortada.

## Uma instância por pasta de dados

`electron/core/single-instance.cjs` pede `app.requestSingleInstanceLock()` logo
depois de o `main.cjs` definir o `userData` (release smoke, `npm run dev` e
`FELIXO_USER_DATA_DIR`) e antes da GPU e do marcador de sessão
(`performance-recovery/<pid>.json`). Sem a trava, a segunda abertura sai com
`app.exit(0)`, e o resto do `main.cjs` não roda: ela não deixa marcador nem
pedido de GPU na pasta da primeira. Com a trava, cada nova abertura chega em
`second-instance`. Se o `argv` traz um `.fxcanvas` (o único tipo que o
instalador associa, `core/opened-file.cjs`), o arquivo vai para o mesmo
`handleFileOpen` do macOS; senão, a janela existente é restaurada e focada. O
main guarda o caminho e só avisa (`file:opened`); o canvas, depois de carregar,
pede o arquivo (`file:get-pending`), o main lê o disco e o canvas importa com a
mesma confirmação do botão Importar. O reinício pedido pela pessoa não repete o
arquivo na linha de comando. A trava vale por pasta de dados: os perfis isolados (smoke,
`felixo devtools`, benchmarks) e o `npm run dev` seguem abrindo ao lado do app
instalado. O release smoke não pede a trava.

O relançamento de GPU do AppImage (`core/gpu-launch.cjs`) sobe o processo novo
antes de o velho sair; por isso libera a trava antes de relançar e a retoma se o
relançamento falhar.

O marcador de sessão depende dessa trava: o `performance-recovery.cjs` trata todo
marcador da mesma versão como sessão interrompida, sem consultar o PID (o sistema o
reutiliza). O de outra versão é do app que o instalador do Windows fechou à força
para atualizar, e só conta se a queda já estava anotada nele. Quem soltar a trava
com o processo ainda vivo, depois do marcador gravado, precisa fechá-lo antes: é o
que o "Reiniciar agora" faz no `main.cjs`.

## DevTools isolado

`felixo devtools` é a superfície de automação de UI para qualquer agente. O
subcomando inicia Electron destacado com `userData` temporário, janela invisível
e CDP em porta local aleatória; cada ação conecta, executa e desconecta. A ponte
de captura e avaliação do processo principal só existe nessa instância, nunca no
app normal. `--real-profile` é uma exceção explícita e recusa iniciar quando os
arquivos de singleton indicam que o perfil já está em uso.

O atualizador não roda nessa instância, nem com `--packaged`: com porta de
devtools válida ou `FELIXO_USER_DATA_DIR`, `services/auto-updater.cjs` responde
`disabled` e não verifica, não baixa e não instala, nem pelo botão. O instalador
baixado fica numa pasta que o app em uso divide, e o encerramento da instância
de teste o instalaria por cima dele.

Nessa instância o main também instala uma sonda de invocações IPC
(`core/ipc-invoke-probe.cjs`) antes de qualquer canal ser registrado. Ela conta
as invocações por canal sem mudar retorno nem erro e chega ao
`devtools:main-eval` só como `ipcProbe.snapshot()`. O smoke do tutorial compara
duas fotos para provar que o percurso não acionou PTY, CLI, rede nem crédito.

`felixo devtools heap-snapshot <arquivo>` e `felixo devtools metrics` expõem os
domínios CDP `HeapProfiler`/`Performance` pela mesma conexão Playwright — um
`.heapsnapshot` real (o mesmo formato que o DevTools do Chrome abre) e as
métricas de heap/DOM/listeners, sem precisar de display para abrir a UI do
DevTools. `scripts/heap-snapshot-analysis.cjs` resume e compara dois snapshots
por construtor (self_size agregado, contagem de nós `detachedness=2` — o mesmo
sinal do filtro "Detached" do DevTools, já pronto no arquivo). Juntos, esses
dois pontos sustentam `scripts/canvas-long-session-heap-capture.cjs`: uma
sessão real do Canvas (terminais shell, webviews e blocos numa fixture local,
sempre em perfil descartável) com checkpoints de heap/RSS em cada fase —
baseline, fixture criada, carga estabilizada, depois de remover nós e depois de
"Limpar canvas" — para separar carga esperada de retenção indevida.

## Typecheck e fronteiras de build

O renderer é validado por dois projetos TypeScript referenciados: o projeto
`app` inclui `src` com os tipos DOM/Vite, e o projeto `node` inclui somente
`vite.config.ts` com os tipos Node. Ambos usam `noEmit`, `skipLibCheck` e as
regras de uso seguro de tipos, e gravam o diagnóstico incremental em
`node_modules/.tmp/tsconfig.*.tsbuildinfo`.

O comando de build continua chamando `tsc -b` antes do Vite. A opção
`incremental` explícita permite ao build mode reconhecer o `.tsbuildinfo` como
saída observável mesmo sem emitir JavaScript; uma execução sem mudança salta
os projetos e libera o heap do compilador. `npm run typecheck:full` usa
`--force` para reproduzir uma verificação limpa quando necessário. Nenhuma
fonte é excluída e o caminho incremental não usa `noCheck`.

Desde 25/09/2026 o toolchain TypeScript tem duas versões com papéis
separados, instaladas lado a lado por alias npm:

| Consumidor | Pacote instalado | Versão |
|---|---|---|
| `tsc -b` de `npm run typecheck`/`build` e a bancada de typecheck | `@typescript/native` → `typescript@^7` (bin `tsc`) | 7.0.x |
| `require('typescript')`: typescript-eslint no `npm run lint` | `typescript` → `@typescript/typescript6` (API via `@typescript/old`) | 6.0.x |
| Vite e Vitest | nenhum: transpilam com oxc e não importam o pacote `typescript` | — |

O 7.0 não publica API programática e o typescript-eslint ainda exige
`typescript` < 6.1, por isso a API do 6 continua disponível só para o lint.
A fiação (qual pacote é dono do bin `tsc` em cada SO) fica em
`app/scripts/typescript-toolchain.cjs` e é provada pelo `npm test`. O motivo e a
forma oficial estão no [README](../../README.md#typescript-7-lado-a-lado-com-a-api-do-6).

## Tailwind 4 e a cascata do CSS próprio

Desde 25/09/2026 o renderer usa o Tailwind 4 pelo plugin `@tailwindcss/vite`;
a configuração (`@import 'tailwindcss' source('.')`, `@theme`, `@utility`) mora
em `app/src/index.css`. A decisão que importa para quem escreve CSS é a da
cascata.

**Como era no v3.** Sem camadas nativas e sem `@tailwind variants` no
`index.css`, a folha saía nesta ordem, e a disputa era só especificidade +
ordem:

1. xterm.css (importado antes do `index.css` no `main.tsx`);
2. Preflight e o `@layer components` do app (`.markdown-content`);
3. utilities **sem** variante e os tokens de `@layer utilities`;
4. todo o CSS próprio do `index.css` (`.felixo-*`, regras de elemento,
   overrides de `.react-flow__*`);
5. utilities **com** variante (`hover:`, `focus:`, `disabled:`, `sm:`,
   `[@media…]:`), que o v3 anexava no fim da folha;
6. CSS do React Flow e do Excalidraw (chunks carregados sob demanda).

**Como ficou no v4.** O Tailwind emite `theme`, `base`, `components` e
`utilities` em `@layer`, e CSS fora de camada vence qualquer camada.

| CSS | Onde ficou | Por quê |
|---|---|---|
| Regras de elemento e variáveis globais (`:root`, `*`, `body`, `button`, `select`, `textarea`, scrollbars, `::selection`) | `@layer base` | No v3 qualquer classe as vencia por especificidade; fora de camada, `button, select, textarea { font: inherit }` apagaria `text-xs`/`font-mono` de todo botão e campo. |
| `.markdown-content` (CSS do highlight.js) | `@layer components` | Já era `@layer components` no v3. |
| Tokens de tema (`text-theme-error`, `rounded-theme`...) | `@utility` | Forma do v4 para utility própria; aceita variantes. |
| Classes próprias e overrides de biblioteca | sem camada | Mantém o v3 em empate com utility sem variante (a classe própria vence) e mantém a disputa só por especificidade com o CSS do React Flow/Excalidraw/xterm, que também é sem camada. |

O guia oficial sugere `@layer components` para CSS próprio. Aqui isso foi
medido e descartado: com a análise estática da cascata (design system do
próprio v4 para as utilities, regras do `index.css` e as expressões
`className` do código), 607 pares utility × regra própria na mesma
propriedade trocariam de vencedor — por exemplo, a borda de nó selecionado
(`.react-flow__node.selected .felixo-canvas-card`) perderia para
`border-white/10` —, e todo override do CSS das bibliotecas perderia para o
CSS delas, que é sem camada.

**O que muda de propósito e como foi tratado.** Nenhuma disposição de camadas
do v4 reproduz a ordem acima (as utilities sem e com variante saem juntas na
mesma camada), então restam dois casos, conferidos na interface real:

- utility **com variante** que empatava ou vencia uma regra própria (vinha
  depois) agora perde para ela. Os casos encontrados recebem `!` na utility,
  que devolve o resultado do v3 só nesse ponto:
  `hover:bg-(--f-core-structural)!` nas linhas de ação das sidebars do canvas e
  do chat (senão o realce virava o de `.felixo-sidebar-action:hover`);
  `focus-visible:outline-sky-400!` no fechar dos painéis;
  `[@media(max-height:620px)]:hidden!` nas sugestões e dicas do composer;
  `focus:outline-hidden!` no Salvar de quatro modais do chat;
  `disabled:bg-zinc-700!` no "enviar rascunhos" do painel de terminais; e
  `disabled:hover:bg-white/16!` no inserir do detalhe de prompt;
- utility `!important` contra regra própria `!important`: no v3 a regra
  própria vencia (mesma especificidade ou maior e vinha depois); no v4
  importante em camada vence importante sem camada. As classes `!` dos
  handles e redimensionadores do React Flow (`h-2.5! w-2.5! bg-...!`,
  `lineClassName`, `handleClassName`) nunca tiveram efeito — o estilo
  computado no v3 era o das regras `!important` do `index.css` — e foram
  removidas; mantê-las faria os pontos e linhas brancos aparecerem nos nós.

Diferença residual aceita: passar o mouse sobre um `.felixo-primary-action`
**desabilitado** que também tem `hover:bg-white/16` (17 botões de painéis)
mantém o cinza de desabilitado do design system, em vez do branco a 16% que o
v3 pintava por cima.

**Como foi conferido.** Além da análise estática, os estilos computados de
todos os elementos foram capturados com o app real (`felixo devtools`, perfil
isolado, fixture do `canvas-smoke`) em 19 estados — canvas nos dois temas,
13 painéis, menu, gaveta, modal e chat — com `:hover` e `:focus-visible`
forçados via CDP em cada elemento interativo, no v3 (`main`) e no v4, e
comparados elemento a elemento. As diferenças que sobram são os padrões novos
do v4 listados no registro de 25/09/2026 do `IA.md` da raiz (fora do repositório).

O v4 exige Chromium 111+ (`color-mix()`, `@property`); o Electron 41 traz o
Chromium 146.

## Autorizacao de caminhos locais

Uma pasta de projeto so entra no banco depois de ser escolhida no seletor nativo
ou alcancada por uma concessao nativa equivalente. O processo principal resolve
o caminho por `realpath`, confirma que ele existe e e um diretorio, e recusa
raizes do sistema e caminhos inventados pelo renderer.

`projects:list-directory` e `projects:build-docs-index` aceitam apenas a raiz
exata de um projeto registrado. Cada subcaminho e novamente resolvido e
comparado com a raiz real, portanto `..` e links simbolicos que apontem para
fora nao atravessam a fronteira. Os IPCs de texto usam a mesma lista de raizes;
um arquivo externo so entra por uma escolha explicita no seletor nativo, com
concessao mantida em memoria durante a sessao.
`projects:open-folder` (o **Abrir pasta** do Painel das Tarefas Notion) segue a
mesma regra da raiz exata e entrega ao sistema so diretorios, porque abrir um
arquivo o executaria.

## Audio, video e imagem gerados por agentes (pasta vigiada)

Cada terminal do canvas recebe em `FELIXO_MEDIA_DIR` a pasta
`<userData>/generated-media/<id do bloco>/`. `generated-media-watcher.cjs` vigia
a pasta `generated-media`; um arquivo de audio ou video novo, depois de parar de
mudar, sai pelo mesmo canal da imagem gerada (`canvas:image-generated`, que o
preload guarda enquanto o canvas esta fechado) e vira um bloco de arquivo
temporario ao lado do terminal. O que ja estava na pasta quando o app abriu nao
e avisado de novo. O reprodutor le essa pasta sem projeto registrado
(`appMediaDir`); leitura e escrita como texto continuam negadas. Remover o bloco
apaga o arquivo (`files:remove-generated-image`, so dentro das pastas geradas).

Imagem so entra pelo recibo que o `openia mcp` grava depois dela
(`openia-image-<id>.json`): `readImageReceipt` faz as checagens da geracao pela tela
(arquivo direto na pasta, comum, no limite de tamanho, bytes de imagem raster) e o
bloco nasce com modelo, descricao e custo cobrado. Lido, o recibo e apagado. Uma
imagem solta na pasta, sem recibo, nao vira bloco.

## Agente le outros elementos do canvas

`agent-canvas-read-ipc-handlers.cjs` reaproveita a mesma fila de
`userData/agent-requests` do Fetch All e do navegador, mas com uma diferenca
deliberada: as acoes `canvas-listar` e `canvas-ler` (registradas em
`agent-requests.cjs`) sao **auto-resolvidas sem confirmacao humana**, porque a
task que motivou esta fatia marca a escrita — nao a leitura — como o maior
risco de seguranca (prompt injection vindo de um terminal ou pagina lido por
outro agente mandando escrever em outro lugar).

`canvas-agent-read.cjs` e a logica pura: `listarElementos` devolve id, tipo e
um rotulo por bloco (lido de `canvas-repository.cjs`, o snapshot SQLite do
canvas — pode ficar levemente atrasado em relacao ao estado vivo do
renderer). `lerElemento` suporta `terminal` (ultimas linhas do
`terminalLogStore`, cujo `sessionId` e o mesmo id do no no canvas), `note`
(o Markdown do bloco) e `file` (conteudo lido do caminho resolvido a partir
de `fileName`/`filePath`; bloco de imagem devolve so o caminho, para o agente
abrir com a ferramenta de imagens dele; audio e video tambem); outros tipos devolvem uma mensagem explicita de
"ainda nao tem leitura nesta fatia" em vez de falhar sem explicacao. Todo
conteudo passa por `redactSensitiveText` (os padroes de
`secret-redaction.cjs`) antes de sair.

A CLI expoe `felixo canvas listar` e `felixo canvas ler <id>`, com o mesmo
padrao de espera curta (poll ate ~4s) e "ver-pedido" para conferir depois que
o Fetch All e o navegador ja usam.

### Fatia 2: escrita numa nota, com confirmacao humana

`agent-canvas-write-ipc-handlers.cjs` cuida da acao `canvas-escrever` na
mesma fila. Ao contrario da leitura, ela fica pendente ate
`canvas:resolve-write-request`, chamado por um clique no painel de aprovacoes ou
no "Pedidos de escrita" (`AgentCanvasWriteRequestsPanel.tsx`), ou pelo proprio
painel quando a pessoa ja liberou aquele tipo de agente (ver "Permissoes por
agente"). Nesta fatia so o
tipo `note` aceita escrita (`canvas-agent-write.cjs`); qualquer outro tipo
devolve `ok:false` sem tentar escrever.

Persistir no SQLite nao move nada na tela sozinho — o renderer e dono do
estado vivo (`useCanvasPersistence.ts`) e so le do banco no boot. Por isso,
depois de `canvasRepository.save`, o processo principal empurra o novo
`data` pro renderer pelo evento `canvas:agent-node-updated`; o hook aplica o
patch no no vivo e cancela qualquer save pendente daquele no (uma posicao
arrastada, por exemplo), pra uma escrita antiga em memoria nao sobrescrever
a escrita do agente na proxima autosave.

Nao existe um log de auditoria separado: cada pedido ja fica persistido como
arquivo em `userData/agent-requests`, com pedidoEm/resolvidoEm/estado/
resultado — o mesmo arquivo que serve de fila e o registro do que foi
pedido, quando, e o que a pessoa decidiu.

A CLI expoe `felixo canvas escrever <id> <conteudo>`. Ao contrario de
listar/ler, este comando NAO espera a pessoa — o pedido pode ficar minutos
esperando um clique — so da ao app 3 s para atender o que ja esta liberado e
devolve, apontando pra `felixo canvas ver-pedido <id>`.

### Fatia 3: esperar outro terminal e enviar texto a ele

`canvas-esperar` e auto-resolvida como a leitura, em
`agent-canvas-read-ipc-handlers.cjs`: o pedido fica pendente e o processo
principal o reavalia a cada 500 ms (o relogio so existe enquanto ha espera)
ate a condicao valer ou o prazo vencer. As condicoes sao puras
(`canvas-agent-wait.cjs`): `ocioso` usa o `lastOutputAt` do PTY, `saiu` usa o
`exitEvent` (`PtyProcessManager.readStatus`) e `texto:` aplica a regex sobre a
mesma tela redigida do `canvas ler`, com teto de tempo (a regex vem de um
agente e roda no processo principal). A CLI sai com 0 (atingida), 2 (ainda
nao) ou 1 (erro).

`canvas-enviar` segue a regra da escrita: so anda com o clique da pessoa ou com
a permissao que ela deu. `canvas-agent-send.cjs` recusa controle e formatacao
invisivel (o processo principal confere de novo, porque o arquivo do pedido
pode ser gravado sem a CLI), destino que nao e terminal, o proprio bloco, mais
de 10 envios por hora entre o par e o laco de respostas. Aceito, o main marca
o pedido (uma vez so) e o **renderer** digita o texto que a pessoa leu:
`terminalStore.pasteText` cola entre marcas de colagem e aperta um Enter a
parte; acima de 2000 caracteres vai por `sendText` como artefato de contexto.
A insercao fica marcada no destino como "Enviado pelo agente X", e
`canvas:report-send-delivery` grava se chegou. O remetente vem do
`FELIXO_TERMINAL_ID`, que outro processo do mesmo usuario pode forjar: os
limites sao contra laco acidental, e a barreira de seguranca e o clique ou a
assinatura do pedido (abaixo).

## Permissoes por agente e o ciclo de um pedido

Vale para todas as acoes da fila `agent-requests`.

- **Quem pediu.** `pty-process-manager.cjs` poe `FELIXO_AGENT_PASS` no ambiente de
  cada terminal: o tipo do agente (`agenteDoComando`) e uma chave derivada do
  segredo do app para aquele terminal e aquele tipo. O `felixo` assina o pedido
  inteiro com ela (`agent-request-credential.cjs`, HMAC); a chave nunca vai para o
  arquivo. Assinatura que nao confere (outro agente, arquivo mexido, terminal de
  antes desta versao) = pedido sem autor, que so a pessoa responde. No Codex do
  macOS e do Linux o comando recebe uma marca no lugar da chave, e o `felixo` a le no
  ambiente do processo do Codex (`agent-pass-process.cjs`).
- **O que esta liberado.** `agent-permissions.cjs` guarda acoes por tipo de agente em
  `config/agent-permissions.bin`, cifrado pelo sistema, junto com o segredo. Editar
  ou apagar o arquivo so faz voltar a perguntar. Enquanto o chaveiro nao responde,
  `listar` diz `aguardando`, a escolha da pessoa vale na hora e entra por cima do
  arquivo quando ele abre, e os crachas saem de um segredo so daquela abertura, que
  continua aceito ate fechar o app. Muda por `agent-permissions:set`,
  que so a janela principal alcanca. "Liberar tudo" grava a lista, nao um curinga.
  Fora da lista, sempre perguntam: `pagina-script`, `rotina-*`, `sistema-*`,
  `executar-plano`, `perguntar`, campo sensivel e teto de custo.
- **Como anda sozinho.** Cada handler anota `agente` e `liberado` no que manda ao
  renderer (`permissoes.anotar`), e `useAutoAcceptGranted` aceita pelo mesmo caminho do
  clique, com `automatico: true`; o main confere a permissao de novo antes de
  atender (`aceiteSemPermissao`). O que falha (bloco fechado, destino parado, teto)
  vira aviso comum. O GitHub roda no main, sem passar pelo renderer. Numa Pagina
  Web, agir liberado nao abre a sessao de 5 min, que valeria para qualquer agente.
- **Espera e repeticao.** Os comandos que bloqueiam esperam 90 s, abaixo dos 2 min em
  que o Bash do Claude Code corta. `pedidos.pedir` devolve o pedido igual que ainda
  espera (ou, nesses comandos, o respondido ha menos de 10 min que ninguem leu) em
  vez de criar outro; `entregueEm` marca o que o agente leu.
- **Depois.** `agent-request-followup.cjs` da desfecho ao que venceu e ao que era de um
  terminal fechado, e, se ninguem leu a resposta em 5 s, manda
  `agent-requests:answered` para o canvas escrever no terminal que pediu.

Limite: tudo roda como o mesmo usuario do sistema. Isto segura um agente que edita
arquivos, usa o CLI ou se passa por outro; nao segura um programa escrito para ler a
memoria do app ou abrir o chaveiro, nem quem controla o mouse da pessoa.

## Painel de aprovacoes pendentes (ApprovalPanel)

Fila unica do que espera a pessoa, montada no CanvasView. Nao decide nada
sozinho: `useApprovalQueue` reaproveita
`useProviderSwitchRequests` (decisoes do orquestrador e das CLIs: permissao,
teto de custo, troca de provedor e de conta; `cli:provider-switch:*`) e as
perguntas de agente (`canvas:list-questions`), e `buildApprovalQueue` ordena do
mais antigo ao mais novo. Aprovar e recusar usam os mesmos IPCs do chat e do
dialogo de pergunta (`runApprovalAction`): o main continua sendo quem decide, o
renderer so manda `accept` ou o INDICE da opcao. As janelas fixas (12h e 18h, fuso
do sistema) vem de `approval-window-reminder.cjs`, que reaproveita `nextRunAt` do
agendador de agentes e so emite `approvals:window`; o painel abre sozinho se ha
pedido pendente.

Duas fontes nao passam por pedido ao main. A permissao pedida dentro do terminal
PTY vem do store de sessoes (`selectPermissionBlocked`: `state=blocked:kind=permission`
do OSC 7501); o botao so leva ao terminal, e a resposta e dada na propria CLI. O
aviso do agendador vem de `agent-schedule:pending`/`due`: "Rodar" confirma e o
renderer envia o prompt fixo ao terminal com Enter, mas antes confere que o
terminal pode receber (`scheduleBlocker`), porque o `confirm` consome o aviso e um
terminal esperando permissao leria o texto como resposta.

"Aprovar tudo desta sessão" (permissão de CLI; `forSession` em `cli:provider-switch:respond`) é uma
marca em memória na sessão persistente (`approveAll`): os pedidos seguintes recebem o mesmo sim de
uma vez só (`accept`, `allow_once`), nunca o `acceptForSession`/`allow_always` da CLI, e ela some
junto com o processo. Ficam de fora a pergunta própria de um MCP (`approveInput`) e o turno
`coordinatorOnly`. Nenhuma CLI manda opção recomendada hoje (o schema do app-server 0.180 e as opções
do ACP do Gemini não têm o campo), então o prazo de 10 minutos nega.

Motivo da recusa (so itens `decision`, campo opcional de ate 300 caracteres em
`cli:provider-switch:respond`): nem a resposta de aprovacao do Codex app-server (`decision`)
nem a do ACP (`outcome`) levam texto, entao `persistent-cli-session` guarda o motivo no turno e,
no `done`, escreve-o como o turno seguinte do mesmo pedido (a tela so recebe o `done` depois
dele). Recusa do orquestrador leva o motivo no erro do job que volta a ele. Erro num turno
reinvocado do proprio orquestrador (role `orchestrator`, sem job) vai a
`onOrchestratorTurnError`: limite ou login numa conta da cadeia vira a pergunta de conta
(`agentId` `orquestrador`) e o aceite refaz o mesmo turno, com o mesmo pedido, em thread
`orchestrator-turn-N:fbK`; qualquer outro caso, e a recusa, falham o run. O registro e
`account_switch_events` (`provider-switch-record.cjs`): recusa de permissao ou de teto de custo
entra como `provider_switch` sem destino, e o historico a chama de "pedido no chat". O teto de
300 vem do CHECK de 400 da coluna `reason`.

No Claude a recusa aceita texto (`behavior: deny` com `message`): o motivo vai nela
(`denyWithReason`), sem turno a mais.

Pedidos das CLIs sem terminal: o Claude (so com `requireConfirmationForClaude`, abaixo da opcao
geral) abre em `--permission-mode default --permission-prompt-tool stdio` e manda `control_request`
`can_use_tool` pelo stdout; `AskUserQuestion` e subtipo desconhecido sao respondidos na hora. No
`codex app-server`, todo pedido do servidor recebe resposta: as tres aprovacoes e a
`mcpServer/elicitation/request` de sim/nao viram card; elicitation com campo ou link e
`item/tool/requestUserInput` sao recusadas com aviso no painel de atividade; o resto recebe erro
`-32601`. Formatos medidos no Claude Code 2.1.355 e no codex-cli 0.180.0-alpha.24 (testes
`contrato` dos adaptadores). O pedido de alteracao de arquivo so traz o `itemId`: o adaptador guarda os
caminhos do `item/started` para o card dizer quais arquivos.

O Gemini ACP nao manda `authenticate`: o `session/new` entra com o login escolhido na CLI (chave de
API, Vertex ou Google). `node scripts/validar-chat-clis.cjs <saida>` roda o chat com o Codex App
Server, o Gemini ACP e o Claude reais contra um modelo falso (cartao, Negar e Permitir, teto de custo
e custo por resposta), sem conta.

Acesso dos modos sem terminal: acesso total e o padrao, menos no Codex App Server e no Gemini ACP,
que perguntam porque a caixa geral de confirmacao nasce marcada na tela (a do Claude nasce
desmarcada). `createSpawnPermissionContext` leva a escolha a
`claudePermissionMode`, `codexFullAccess` e `geminiFullAccess`; sem escolha as tres ficam de fora
e valem o padrao ou as variaveis `FELIXO_*`. Cada abertura registra o modo que saiu nos argumentos
(`describeSpawnAccess`) na atividade da CLI e no QA log da conversa, e o Chat e o painel do
Orquestrador mostram o modo em vigor (`AgentAccessBadge`). `codex exec` e o Gemini sem ACP nao
conseguem perguntar: a confirmacao nao os alcanca.

Seletor "Acesso" (`OrchestratorSettings.accessLevel`: `total` padrao, `project`, `read`), no
compositor do Chat e nos campos do orquestrador. Vai em `orchestratorSettings` no `cli:send`, entao
o turno do orquestrador e os sub-agentes herdam. `createSpawnPermissionContext` o traduz: Claude
`acceptEdits` (ou `default` com a caixa do Claude) e `plan` + `--tools` de leitura; Codex sandbox
`workspace-write` e `read-only`; Gemini sem `--yolo`. Em `read`, a sessao persistente nega sozinha
todo pedido de permissao. O processo persistente guarda com que permissoes nasceu (`accessKey`) e
e reaberto quando elas mudam, inclusive entre o turno da pessoa e o que so coordena.

Limites: permissao de Codex e Gemini (lida pela tela, que nao
separa permissao de outra pergunta) fica so no selo e na notificacao. O prazo de
10 min continua sendo o de cada fonte (`persistent-cli-session.cjs`).
### Agente em horário marcado (AgentScheduleNotice)

`agent-schedule-service.cjs` (main) guarda, por id do bloco, horários, fuso, dias e
o pedido fixo, e **só avisa** (`agent-schedule:due`; o que venceu com o app fechado
sai em `start()`, só o último). A marcação é feita nos Detalhes do terminal
(`AgentScheduleDetails`). O `AgentScheduleNotice` mostra o aviso; no clique em
Rodar abre o terminal e só chama `confirm` se a sessão está pronta
(`scheduleRunBlocker`: agente, `idle` ou `working`; nunca em `waiting_approval`,
onde o Enter aprovaria a ação). Confirmar e dispensar entram no registro do
agendamento (últimos 20). Apagar o bloco remove o agendamento.
O mesmo aviso aparece no painel de aprovacoes; responder num lugar anuncia
`felixo:agent-schedule-changed`, e o outro relê a lista.


### Pedido de agentes de um coordenador (felixo canvas abrir-agentes)

Terceira fonte da fila (`launch`), rodada 2 do plano de orquestracao no canvas (decisao do Felipe
em 18/11/2026: orquestrador de verdade no canvas, em rodadas). O coordenador registra o pedido
`abrir-agentes` na mesma pasta de pedidos (`felixo canvas abrir-agentes`, ate 20 tasks, titulo e
contexto limitados em `normalizarPedido`). `agent-launch-ipc-handlers.cjs` lista os pendentes
(`canvas:list-agent-launches`, aviso `canvas:agent-launches`) e decide (`canvas:decide-agent-launch`
`{ id, aceitar, acimaDoTeto }`): as tasks que viram terminal sao relidas do pedido gravado e cortadas
aqui por `planLaunch` com as configuracoes salvas (`maxAgentsPerTurn`, `maxTotalAgents` e
`maxCostEstimate` somados na janela de `maxRuntimeMinutes`, e `mode: read_only` recusa tudo); o renderer so confirma e abre o que o main devolveu
(`buildOrchestratedAgentOptions` + `addTerminalNodes`, com as preferencias do launcher Agente e a
pasta do coordenador). O orquestrador nunca executa: so propoe, e a pessoa aceita. A skill
`abrir-agentes-por-task` (catalogo builtin) ensina o coordenador a pedir, ler o desfecho com
`ver-pedido` e repedir so as recusadas; ela precisa estar ligada no terminal dele. O Coordenador
do template de time (`agent-team-template.ts`) nao a recebe por padrao: o time ja nasce com os
quatro agentes e o papel dele e dividir o trabalho entre os dois produtores, nao abrir (e gastar
com) mais agentes.

Task com contexto vai por `--arquivo=<tasks.json>` (`lerTasksDoArquivo` em `felixo.cjs`): no Windows
o `felixo` e um `.cmd`, e uma quebra de linha dentro de um argumento corta o comando ali, sem erro.

Total e custo por execucao: o main reserva o id de cada bloco (`nodeId` nas tasks devolvidas, `ids`
no plano) e grava `{ id: 'canvas:<bloco>', em, usd, lido }` na chave `orchestrator.launches` da
tabela `settings`, entao a contagem sobrevive a reiniciar. O custo chega da captura por terminal
(`agent-usage-session-capture.cjs`, `onSessionReadings` em `main.cjs` para `registrarCustos`): so o
Claude informa, pela status line; valor menor que o anterior e processo novo e soma inteiro. O mesmo
leitor traz `zapierAcoes`, o tamanho de `<terminal>.zapier`: o gancho `PostToolUse` do arquivo de
sessao acrescenta um byte por acao do Zapier que deu certo (`createZapierCounterScript`), e os MCPs
com `confirmarSempre` entram no mesmo arquivo como regras `permissions.ask` (por isso o PTY monta
os MCPs antes do `--settings`). A soma
de custo leva quem foi aberto na janela mais quem segue com leitura viva. No teto, o pedido do
coordenador continua pendente e cada pedido listado leva `custo: { gastoUsd, tetoUsd }`: o painel
mostra o gasto (ou "sem teto de custo" para CLI que nao informa) e so o botao "acima do teto" manda
`acimaDoTeto`; lote e fila recebem `esgotado`. Nada interrompe agente ja aberto. Rodada 3: o lote vira um GRUPO do canvas com os terminais como
filhos (`CanvasView.addOrchestrationGroup`: grupo antes dos filhos, posicoes relativas e
`extent: 'parent'`, layout em `layoutOrchestrationGroup`) e o progresso mora no `data.orchestration`
do grupo (`GroupOrchestration`, persistido pelo `persistNode` como qualquer dado do bloco, sem
migracao: o tipo do no continua `group`). A secao "Lote de tasks" do painel Orquestrador
(`OrchestrationBatchSection`) tambem aceita o lote escrito pela pessoa: `parseBatchText` (uma task
por linha, `titulo :: contexto`) e `canvas:plan-agent-launch { count, ocupadas }`, que aplica os
mesmos tetos e soma no mesmo contador de `abrir-agentes`. O estado de cada task sai de
`deriveTaskState` sobre a atividade do terminal; quem grava e `useOrchestrationQueue`, montado no
`CanvasView`, para valer com o painel fechado. Como uma CLI de agente nao sai ao terminar,
"concluida" e inferida (ocioso depois de trabalhar, ou saida com codigo 0), e so conta como
trabalho o que vem depois de um pedido enviado (`SessionSnapshot.submitted`: a CLI iniciando
tambem imprime e para). "Marcar concluida" e a saida manual, e o estado final fica gravado.
Fila (opcional por lote, `autoOpen`): o mesmo hook espera `QUEUE_SETTLE_MS` depois de mudar a
ocupacao e chama `openWaitingTasks`; vaga e `maxAgentsPerTurn` menos os terminais nao concluidos
(falha segura a vaga), e o processo principal responde `esgotado` quando o total, o teto de custo
ou "Somente leitura" nao deixam mais, o que desliga a fila com o motivo. So o que a fila abre sai
com o pedido enviado (`preset.firstRequest`). Limites conhecidos: CLI que nao informa custo (Codex,
Gemini) fica sem teto de custo; sem E2E no app
empacotado. O lote tambem nasce da selecao no bloco Tarefas Notion (`onOpenBatch`, mesmo
`startTaskBatch` do texto): a task leva `notionConnectionId` (so o id) e o contexto ja montado, e
`buildOrchestratedAgentOptions` a abre por `buildNotionContextAgentOptions`, o mesmo caminho do
"Enviar para agente" (CLI e modelo do preset, nao os do launcher). Nos dois caminhos a conta e a
lembrada no launcher para essa CLI (`savedFixedAccountId`; a cadeia fica de fora porque exige
ticket) e a pasta e a do projeto com o nome do valor da coluna "Repositorio" (`localFolderForTask`;
no lote ela viaja em `pasta`). `canvas-transfer` tira o contexto, a conexao e a pasta das tasks do
Notion na exportacao.

## Dominios .br (felixo dominio)

Funcao nativa, so de leitura, sobre o RDAP publico do Registro.br, em vez de um
MCP de terceiros (nao ha MCP oficial nem API de escrita para o titular).
`services/domains/registro-br-rdap.cjs` valida o nome, consulta com tempo-limite
e cache curto e devolve uma lista fechada de campos: `entities` (dado pessoal) e
`notices` (IP de quem consultou) nao saem dali. A CLI consulta no proprio
processo, sem fila de pedidos. "Meus dominios" (`meus-dominios.cjs`,
`userData/config/meus-dominios.json`) consulta cada dominio no maximo uma vez por
dia, por exigencia da politica de uso, e o sino avisa a 60, 30 e 7 dias.

## Perguntas com opcoes de um agente (felixo perguntar)

Decisao registrada (task "perguntas interativas com opcoes para o Codex").
Verificado no protocolo real do Codex 0.154.0 (`codex app-server
generate-json-schema --experimental`): o app-server tem
`item/tool/requestUserInput` (perguntas + opcoes, resposta por id), mas o
app-server so serve o chat/orquestrador — os terminais do canvas rodam o TUI
do Codex por PTY, entao esse caminho nao alcancaria o agente do canvas. A flag
nativa `default_mode_request_user_input` esta "under development" (desligada)
e a pergunta so aparece dentro do TUI, por teclado. Escolhido: comando
`felixo perguntar "<pergunta>" "<opcao>" ...` na mesma fila `agent-requests`,
que serve Codex, Claude e Gemini.

`agent-question-ipc-handlers.cjs` guarda a pergunta como pedido pendente e so
a resolve quando a pessoa clica no `AgentQuestionDialog` (global no
`App`, por cima do canvas e do chat: quem perguntou esta bloqueado, entao o
dialogo nao pode depender de um painel aberto nem da tela em que a pessoa esta).
O renderer manda apenas o INDICE da opcao; o texto
devolvido ao agente vem do pedido gravado, nunca do que chega do renderer.
De 2 a 4 opcoes, limites de tamanho em `agent-requests.cjs`. A CLI ao
contrario de `canvas escrever`, BLOQUEIA ate responderem (90 s por vez): codigo 0 =
escolha no stdout, 3 = dispensada, 1 = sem resposta ainda (repetir continua o mesmo pedido).

O `AgentQuestionDialog` e modal de verdade (`aria-modal`), e o teclado respeita
isso: ao abrir pega o foco no painel (`tabIndex=-1`, nome = a pergunta; nunca
numa opcao, para um Enter apressado nao responder), prende Tab e Shift+Tab
(`getFocusableElements` + `tabTrapTarget`, o mesmo ciclo do `AccountSwitchDialog`)
e trata Esc e 1–N no proprio conteiner (`onKeyDown` com `stopPropagation`, regra
pura em `questionKeyAction`), nao mais na janela: nada age no canvas, na gaveta
ou no tutorial por baixo, e o Esc fecha so a pergunta. Se o foco cair fora dela
(um controle que sai da pagina), um ouvinte de captura no documento trata a
tecla do mesmo jeito. A pergunta fica por cima de todo dialogo (`z-65`; os
outros sao `z-60`) e, se um dialogo abrir depois dela ("Trocar de conta?",
Configuracoes), toma o foco de volta e o devolve a ele ao fechar. O overlay e
`nokey` e camada flutuante (`data-felixo-floating-layer`: clicar nele nao fecha a
gaveta solta), clicar no fundo nao leva o foco ao canvas, e fechado ele devolve o
foco a quem o tinha (`questionFocusReturnTarget`; a regiao do canvas se esse
elemento saiu da pagina). As opcoes usam `aria-disabled` enquanto respondem, nao
`disabled`: um botao focado que desabilita perde o foco para o body. Com o
tutorial aberto, o tour cede (`inert`) e guarda o controle que tinha o foco pelo
`relatedTarget` do `focusin` do dialogo (`nextModalYield`, `anterior`); quem o
devolve ao fechar e o tour (`resolveFocusAfterModal`), porque o card ainda esta
inerte quando o dialogo tenta devolve-lo.

Com o menu de destino de um link aberto (`z-70`, por cima da pergunta), o foco que
a pergunta toma fecha o menu (`focus-left`). A sessão D do smoke (L16) prova isso
no app, com o Esc fechando só a pergunta.

## Modo fast do Codex ao criar agente

Contrato confirmado no proprio Codex 0.154.0, nao por documentacao: cada
modelo do `~/.codex/models_cache.json` (e `Model.serviceTiers` do protocolo
do app-server) declara `serviceTiers: [{ id: "priority", name: "Fast" }]`
com "1.5x/2x speed, increased usage"; `codex features list` mostra
`fast_mode` estavel e ligado. A chave e `service_tier = "priority"`; um
`codex app-server --config service_tier="priority"` mais `config/read`
devolve `priority` como valor efetivo (sem o override, `default`).

No canvas, `AgentDefinition.fastModels` (agent-launch-options.ts) lista os
modelos compativeis e `supportsFastMode` decide se o campo "Modo fast"
aparece; o modelo vazio (padrao) conta como compativel. `buildAgentArgs` so
envia `-c service_tier=priority` para Codex e modelo compativel, e
`describeLaunch` poe "⚡ fast" no rotulo — que e o cabecalho do terminal.
O estado vive em `useAgentConfig` (mesmo padrao do yolo), e a preferencia
salva so vale para agente/modelo que suporta, para um `fast` antigo nao
ligar o tier escondido. `model-options.cjs` faz o mesmo nos dois caminhos
(exec e app-server) quando `model.fastMode === true`. Sem o pedido, nada e
enviado: vale o `service_tier` do `~/.codex/config.toml` da pessoa.

No modelo de chat, `Model.fastMode` (so o booleano `true`; ausente = sem fast)
e uma coluna propria (`fast_mode`, migration 014, default 0) em
`models-repository.cjs`. `modelSupportsFastMode`/`resolveFastMode`
(`chat/services/model-fast-mode.ts`) reusam `supportsFastMode` do canvas e
so guardam `true` onde o modelo suporta — trocar para um modelo sem o tier
limpa o campo em vez de deixa-lo ligado escondido. Tres pontos do caminho
renderer -> spawn precisaram conhecer o campo: `normalizeAvailableModel`
(`cli-request-policy.cjs`, que descarta campos desconhecidos) e
`createModelSessionKey` (o processo persistente do Codex e reaproveitado por
essa chave; sem o fast nela, alternar o campo reusaria o processo aberto com
o tier antigo). UI: checkbox no `ModelConfigModal` e botao "⚡ Fast" no
`Composer`.

## Modelos por conta

Cada conta ve modelos diferentes (medido em 18/12/2026: o login do sistema do
Codex via 2 modelos, sete contas do app viam 3 e uma via 9). A lista fixa
`AGENTS` (agent-launch-options.ts) virou o ultimo recurso.

Processo principal (`electron/services/agent-models/`):

- `agent-model-accounts.cjs`: catalogo por `provedor:conta` (login do sistema =
  `sistema`) em `<cache>/agent-models-contas.json`. Codex: le o
  `models_cache.json` do `CODEX_HOME` da conta (env da conta via
  `createAccountCliEnv` + `cliAccounts.buildEnv`, o mesmo do terminal), na ordem
  do `priority` (o primeiro e o que o "Padrao" abre), com `display_name`, fast
  pelo `service_tiers` com `priority` e o sucessor de `upgrade`
  (`model`, `retirement_at`). O campo `identity` do arquivo nunca e lido.
  Claude: `agent-model-claude-init.cjs`. Falha nunca apaga a lista boa da conta;
  duas consultas da mesma conta viram uma, e as do Claude vao em fila.
  `herdarSucessores` guarda o sucessor de quem saiu da lista (o Codex tira o
  `upgrade` junto com o modelo), para a oferta de troca saber o Y.
- `agent-model-claude-init.cjs`: abre `claude.exe` com
  `--input-format stream-json --output-format stream-json --verbose`, manda so o
  `control_request` `initialize` e encerra; nenhuma mensagem vai ao modelo. A
  resposta traz por apelido `resolvedModel` (`opus` -> `claude-opus-5-5`),
  `displayName`, esforcos e `supportsFastMode`; o item `default` vira o rotulo
  do "Padrao". O campo `account` da resposta nunca e lido. E protocolo do Agent
  SDK, nao comando documentado da CLI: a descoberta global cai no `/model` em
  texto se ele falhar. Medido no 2.1.351: ~13 s (plugins e MCPs carregam antes).
- IPC: `agent-models:get-account` e `agent-models:refresh-account`
  (`{ providerId, accountId }`), alem dos globais `get`/`refresh`.

Renderer:

- `useAgentModelCatalog({ providerId, accountId })`: a rodada global (login do
  sistema) roda uma vez por sessao do app e e compartilhada entre os menus
  (`rodadaDaSessao`); a da conta vence a global so para aquele agente
  (`applyAccountEntry`). O Codex rele o cache a cada abertura (a CLI renova o
  arquivo sozinha); o Claude consulta uma vez por conta. Um status
  `clis:setup-status` com `updates` esquece a rodada e as contas
  (`marcarAtualizacaoDasClis`). `readAccountModelEntry` le o guardado sem
  consultar.
- Rotulo: `modelOption` ("opus · Opus 5.5", "Padrao · Opus 5.5", nome do Codex
  com o slug embaixo) e `modelVersionLabel` no `describeLaunch` (cabecalho do
  bloco). O chat (`chatProviderModelOptions`, `Composer`, `ModelConfigModal`),
  presets e pergunta rapida usam a mesma lista; o Gemini do chat segue com a
  lista propria.
- Guardado: `normalizeSavedModelChoice` (presets e ultimas escolhas) aceita um id
  seguro fora da lista fixa, com o esforco e o fast escritos; quem lanca confere
  contra a lista da conta (`buildAgentArgs(choices, agenteDescoberto)`).
- Antes de abrir: `prepareForLaunch` le a lista da conta e, se o modelo nao esta
  nela, `modelSwitchOffer` propoe o sucessor indicado, o da mesma familia ou o
  Padrao ("X nao esta mais nesta conta — usar Y?"); num preset nao nativo a
  troca so e gravada depois do sim. A cadeia escolhe a conta so ao abrir e fica
  de fora; na continuacao (`buildContinuationLaunch`), o `--model` que a conta
  de destino nao oferece vira o substituto e o rotulo do bloco diz.

## Ponte com o VS Code

Seleção, diffs e erros vão ao agente pela extensão oficial de cada CLI; o app
não instala MCP de terceiros. `vscode-bridge.cjs` cuida do resto:

- **Escolha por bloco:** é o `--ide` nos argumentos do Claude (`vsCodeBridge` em
  `buildAgentArgs`), por isso vale também ao reabrir o bloco. O processo
  principal põe `CLAUDE_CODE_AUTO_CONNECT_IDE` em `true` com a flag; sem ela,
  vale o padrão da aba Config e, sem padrão, `false`. Com a flag, o `--settings`
  da sessão nega `Read` de `.env` (a CLI também deixa de enviar a seleção deles).
- **Ambiente:** `createCliEnv` tira o que o terminal do VS Code deixa
  (`TERM_PROGRAM=vscode`, `CLAUDE_CODE_SSE_PORT`, `GEMINI_CLI_IDE_*`, variáveis
  `VSCODE_*` de terminal e o `GIT_ASKPASS` dele).
- **Abrir no VS Code:** canal `text-file:open-in-vscode`, com o mesmo
  `access.authorize` dos blocos de arquivo. O editor vem do caminho de
  instalação, nunca do `code` do PATH; nenhum link `vscode:` é aberto.
- **Estado no cartão:** `text-file:ide-window` lê `~/.claude/ide/*.lock`. O
  token do arquivo não sai da função nem vai para log. Diz se há editor com a
  ponte na pasta, não se o agente está conectado.

## Presets de agente (fatia 1)

"Pre-treinado" nao e treinar modelo: e uma receita salva (`AgentPreset` em
`agent-preset.ts`): CLI, modelo, esforco, fast, yolo, contexto inicial,
skills, cor e pasta. O modulo e so o formato — validar, normalizar e
(de)serializar — para o formato salvo e o de troca terem teste. Valor que a
versao atual nao conhece (modelo removido, esforco que o modelo recusa, fast em
modelo sem o tier) vira o padrao em vez de um argumento que a CLI recusaria.
O arquivo de troca (`felixo-agent-preset`, `version: 1`) omite id, pasta e a
marca de nativo, e a importacao recusa versao maior que a que conhece.

Nativos (Tasks do Notion, Escritor de tasks, Diretor de live, Assistente 3D,
Revisor de PR, Auditor do pacote, Depurador, Par de programacao no VS Code) moram no codigo: atualizam com o app e nao se editam — duplica-se. O Escritor de tasks usa a
entrada `notion` (conexao e database do app, `NotionDatabaseField`): o agente recebe
o `database_id` como texto e a conexao vira `NOTION_TOKEN` so no terminal dele
(`applyPresetLaunch` -> `notionConnectionId`). O botao "Escrever tarefas" do bloco
Tarefas Notion abre o formulario do Agente com esse preset e o database do bloco
ja escolhido, sem iniciar (`presetRequest.launch: false`), para a pessoa escolher
modelo e esforco. As tarefas sao gravadas por `notion-tasks importar-tarefas`
(valida pelo schema, nao duplica titulo, liga relacoes nos dois sentidos). Os da pessoa ficam no SQLite (migration
015, `agent-presets-repository.cjs`, soft-delete; nativo e recusado no banco).
O repositorio guarda o objeto como veio; quem repara valores antigos e o
renderer, ao ler.

Escolher um preset no formulario de novo agente so PREENCHE a configuracao
(`useAgentConfig.applyPreset`); o agente nasce pelo botao de sempre. O contexto
e as skills do preset entram no `initialText` do terminal
(`buildPresetInstruction`), que o session-store ja entrega por ARQUIVO — um
contexto grande de preset nunca e digitado inteiro no PTY. O
`splitInitialContext` corta o trecho pelo marcador "Preset deste agente:" e o
entrega como artefato proprio `agent-preset` (origem `preset` no historico),
separado do `skills-manifest`; o arquivo de planejamento, que vem depois, tem
corte proprio para nao cair dentro do preset. A cor do preset vira
a moldura (`frameColor`) do terminal.

### Gerenciar presets (fatia 2)

`AgentPresetsPanel` (ferramenta "Presets de agente") edita todos os campos de
um preset da pessoa, escolhe as skills no catalogo (`listAvailableSkills`),
duplica, exclui e troca arquivos `.fxpreset`. As regras de edicao ficam em
`agent-preset-editor.ts` (puro): trocar de CLI zera modelo/esforco/fast; trocar
de modelo so mantem esforco e fast que o novo modelo aceita. Exportar usa o
mesmo `files.saveTextFile` do `.fxcanvas`; importar le o arquivo no renderer,
valida formato e versao (`parsePresetFile`), da outro id e, se o nome ja
existe, numera como copia — nunca sobrescreve um preset. A pasta padrao e as
pastas liberadas (`pastas`) sao do preset mas nao vao no arquivo, que leva so o
modo de cada pasta (`pedePastas`); quem importa e levado a Editar para escolher
as suas. O arquivo e dado nao confiavel: na leitura, o Yolo, a sessao do GitHub
e as pastas sao descartados, e a tela avisa quando o arquivo pedia Yolo (ligar
de novo so em Editar). Skill citada que o catalogo nao tem mais e
avisada na edicao e ignorada ao abrir o agente. Como o formulario de spawn e a
tela usam instancias separadas de `useAgentPresets`, a lista muda por um
evento de janela (`felixo:agent-presets-changed`).

### Preset v2: a base de um modulo

O arquivo passou a `version: 2`; o v1 continua importando e abrindo como antes.
Os campos novos (`agent-preset-v2.ts`) sao opcionais e so gravados quando fogem
do padrao:

| Campo | O que faz ao abrir |
| --- | --- |
| `promptIds` | Prompts do catalogo, com a edicao da pessoa (`resolveVisiblePrompts` + `composeSelectedPromptInsertion`), no artefato `catalog-prompt`. Id que falta no catalogo e avisado na tela de presets (e ao importar) e ignorado. O arquivo exportado leva so o id, nunca o texto (prompt pode ter dado pessoal): a exportacao lista os prompts proprios ou editados (`findLocalPrompts`) para mandar junto como `.md`. |
| `inputs` | Ate 12 perguntas (`texto`, `linha`, `escolha`, `bloco`). A marcada como principal vira o primeiro pedido, **enviado** (o aviso dos arquivos manda executa-lo depois de ler); as demais entram no artefato `agent-preset`, em "Entradas". |
| `requirements` | Ids do catalogo de ferramentas ou `mcp:<id>`. Faltando algum, o agente nao abre e a tela diz o que falta. |
| `limits.maxSubagents` | Linha de instrucao no artefato do preset. O app nao controla os subagentes das CLIs. |
| `contextArtifacts` | `qualityStandard: false` tira o padrao de qualidade; `skillsManifest: 'preset'` lista so as skills do preset. |
| `execution` | `permissions: 'minimal'` desliga o Yolo no configurador. `confirmRisky` (só Claude) leva o terminal a abrir com as regras `permissions.ask` de `claude-ask-risky-rules.cjs` no `--settings`; sem conseguir injetá-las, o main recusa o spawn. `mode`, `folder` e `history` ficam no formato para a pergunta rapida; hoje um preset que os peca **nao abre**, para nao entregar mais acesso do que pediu. |

Preset importado e dado nao confiavel: o formato so tem ids e textos. Comando,
argumento de versao, instrucao de instalacao e ambiente das ferramentas moram em
`electron/core/agent-tools-catalog.cjs` (IPC `agent-tools:list`/`check`, com a
deteccao de `cli-detector.cjs`). Ferramenta que a versao nao conhece bloqueia a
abertura em vez de ser ignorada. Nao existe variavel de ambiente por preset:
quando uma ferramenta precisar, a lista permitida entra no catalogo.

A abertura passa por um ponto so no canvas (`usePresetLaunch`): o configurador
marca as opcoes com `presetSource`, o `CanvasView` mostra o
`PresetLaunchDialog`, chama `preparePresetLaunch` e so entao cria o bloco. Fila
e equipe perguntam uma vez por preset; a passagem de responsabilidade nao
pergunta entradas, mas recusa preset com exigencia ausente. O botao "Abrir
agente" da tela de presets usa o mesmo configurador do botao "Agente".

O pedido de abertura segue no `handoffText`, que nao e salvo no canvas:
reiniciar o app nunca o reenvia. Ao lado vai `contextWithoutRequest`, o mesmo
contexto sem o pedido. Quando a sessao digita o pedido, ela passa a relancar so
com esse contexto (`withoutSentRequest`), no relancamento automatico e no
Reiniciar; antes disso, um relancamento ainda faz a primeira entrega.
`contextFileKindForPrompt` trata essa abertura como contexto inicial (um arquivo
por parte), e nao como passagem.

No bloco de conversa da API o pedido nao sai sozinho, porque a chave cobra por
token e o aviso de custo vem antes do primeiro envio: o contexto vai como
instrucao de sistema (`apiInitialText`) e o pedido fica escrito na caixa de
mensagem (`apiFirstRequest`, nunca salvo).

### Módulos (`.fxmodule`)

Um módulo empacota presets, time, prompts, MCPs exigidos, requisitos, custo e
permissões num JSON `felixo-module` v1 (contrato em `MODULOS.md`, seção 3). O
formato e a validação moram em `agent-module.ts` (puro). Ao contrário do preset,
que conserta o valor estranho, o módulo recusa com o motivo: versão maior, Yolo,
skill ou prompt fora do catálogo do app, caminho de máquina, `cwd`, segredo,
limite estourado. O Importar da tela de presets abre a confirmação
(`AgentModules.tsx`) e só o "Instalar módulo" grava: um preset novo por preset
do módulo (nunca sobrescreve; se um falhar, os já criados são desfeitos) e o
arquivo no `localStorage` (`useInstalledModules`), de onde é exportado de novo.
MCP não é instalado, e o `template` é guardado sem ser aberto.

Arquivo com `signature` passa antes por `checkModuleSignature`
(`agent-module-signature.ts`, Ed25519 pelo WebCrypto): só segue se a chave for
uma de `CATALOG_KEYS` (hoje nenhuma) e o conteúdo for o assinado. O registro
guarda o texto original desse módulo, porque exportar o normalizado quebraria a
assinatura. Quem mantém o catálogo assina com `scripts/modulo-assinar.cjs`
(`MODULOS.md`, seção 6).

Módulo com `team.links` ganha "Abrir time" na lista de instalados:
`buildModuleTeamLaunch` (`agent-team-template.ts`) cria um terminal por preset
ligado, com a CLI, o modelo e o contexto do próprio preset, na pasta, na conta de
cada CLI e na sessão do GitHub do último agente aberto, e `openAgentTeam` liga
tudo ao bloco de plano, como no time de código do menu. O app não acrescenta
instrução de papel: o que cada um faz (inclusive `felixo revisao`) vem no
contexto do preset.

## Perfis do navegador interno

Cada bloco Pagina Web tem um perfil, e cada perfil e uma particao propria do
Electron (`persist:felixo-webview-<id>`): logins de perfis diferentes nao se
misturam. O perfil "Padrao" e a particao que JA existia (`persist:felixo-webview`)
e e virtual (nao mora no banco); bloco sem `profileId` continua nela, entao
ninguem e deslogado na atualizacao. Os perfis da pessoa ficam no SQLite
(migration 016, `webview-profiles-repository.cjs`; nome unico sem diferenciar
maiuscula) e uma store externa (`webview-profiles-store.ts`) os compartilha entre
todos os blocos e o seletor de criacao.

Decisoes com motivo: (1) a particao do webview sai DIRETO do `profileId` do
bloco, nunca da lista de perfis — a lista carrega de forma assincrona e um
bloco de "Trabalho" abriria primeiro na sessao Padrao, carregando a pagina
logado como outra pessoa; (2) bloco de perfil excluido mantem a particao (agora
vazia) e aparece como "Perfil removido", nunca e empurrado em silencio para a
sessao Padrao; (3) excluir um perfil limpa a sessao (`clearStorageData` +
`clearCache`) ANTES de tira-lo da lista, e o handler recusa o id `default` — o
Padrao e a sessao de todos os blocos antigos; (4) o id do perfil entra num nome
de particao, entao renderer e processo principal validam com a mesma regra
(teste de paridade). Trocar de perfil recria o webview na mesma pagina.

`felixo browser open --embedded --profile=Nome` leva o NOME no pedido; o
processo principal o resolve (Padrao/default sem consultar o banco) e um nome
inexistente FALHA em vez de cair no Padrao. `interpretarArgumentos` passou a
aceitar `--chave=valor`; as flags booleanas continuam como eram.

## Pergunta rápida

A caixa **Perguntar** (`QuickQuestionButton`, na barra de cima) não tem motor
próprio: usa o `cli:send` do chat, com sessão e `threadId` próprios
(`quick-question-<id>`), então reaproveita o processo persistente do Claude,
do `codex app-server` e do `gemini --acp` (`persistent-cli-session.cjs`). O
`Model` enviado é sempre uma dessas variantes (`quickQuestionModel`). O
`cli:send` não tem system prompt: o papel do módulo vai no primeiro pedido de
cada processo, junto com os turnos anteriores (`buildQuickQuestionPrompt`).
Processo novo, para a caixa: conversa reaberta (com a mesma id, sem duplicar
nas recentes), troca de modelo, esforço ou conta, e depois de um erro.

- **Fora da orquestração**: o pedido vai com `direct: true`. Sem isso a trava
  de delegação do chat (`orchestration-ipc-bridge.cjs`) matava a CLI depois de
  4 s de texto e engolia o `done` de perguntas com mais de 30 letras ou verbo de
  ação: a caixa ficava em "Parar" para sempre.
- **Pasta**: `quick-question:folder` cria e devolve `userData/pergunta-rapida`.
  Sem `cwd`, o `cli:send` cairia na HOME.
- **Permissões**: o padrão do `cli:send` (acesso total), por decisão do dono
  em 03/12/2026, no lugar das "permissões mínimas" que a task pedia.
- **Módulos**: presets com `execution.mode = 'quick-question'`. O nativo
  `native:pergunta-rapida` segue as Configurações (`felixo:quick-question`); os
  da pessoa seguem o próprio preset. O terminal recusa esses presets
  (`unsupportedProfileMessage`) e o formulário do Agente os esconde.
- **De fora do app**: `--pergunta` (ou `pergunta`, porque o Chromium do Windows
  empacotado pode comer switches desconhecidos) chega pela instância única
  (`second-instance`) ou na primeira abertura (`quick-question:get-pending`) e
  dispara `quick-question:open`. O pedido fica pendente até o canvas buscá-lo:
  com o chat na tela, o `App` volta ao canvas e a caixa abre lá. Não há
  `globalShortcut`: o atalho global é do sistema, o que também cobre o Wayland.
- **Prova no pacote**: `scripts/validar-pergunta-rapida.cjs` (Claude Code real,
  API falsa) passa pelos caminhos de abrir, streaming, Parar, ações, recentes,
  pasta e conta fixa.
- **Primeira pergunta**: paga só a partida da CLI. O adaptador do Claude manda a
  mensagem na abertura do processo; antes esperava o `system/init`, que o Claude só
  emite depois da primeira mensagem, e perdia 5 s fixos em toda conversa nova (aqui,
  no chat e no orquestrador). Medido em 22/12/2026 com seis versões, da 2.0.77 à
  2.1.355, no Linux e no Windows, com servidor falso: 274 de 288 mensagens enviadas na
  hora foram respondidas, e a primeira resposta caiu de 5,0 s para 0,13 s no Linux e de
  5,1 s para 0,41 s no Windows (2.1.355). As 14 sem resposta são da 2.0.77 e da 2.1.0 no
  Windows com o dobro de carga na CPU: o Claude não terminou de abrir em 45 s, e os 5 s
  de antes também não bastariam ali. Abrir o processo antes da
  pergunta foi testado e ficou de fora: custa um Claude inteiro, com os hooks da
  pessoa, a cada vez que a caixa abre.

Medições de 03/12/2026 (Windows, pergunta "Responda só: ok"), ainda com os 5 s:

| CLI | Frio (`-p`, processo novo) | 1ª no processo persistente | 2ª no mesmo processo |
| --- | --- | --- | --- |
| Claude | 10,2 s | 8,4 s | 1,4 s |
| Codex | não medido: conta sem limite até 23/12 | — | — |
| Gemini | não medido: CLI sem autenticação nesta máquina | — | — |

## Ditado por voz

Decisao tomada sem medicao: a task pedia escolher o motor medindo latencia,
qualidade em portugues e custo, mas nao havia microfone funcional e o ambiente
nao sobe o Electron (`/dev/shm` bloqueado) — entao nem a Web Speech API foi
testada. Escolhido (pelo Felipe, entre nuvem, so-base e adiar): transcricao na
nuvem por uma API compativel com a da OpenAI (`POST {baseUrl}/audio/transcriptions`),
igual nos 3 SOs e sem binarios, com o motor atras de uma fronteira estreita
(`speech-transcription.cjs`) para trocar por whisper local depois.

Fluxo: o renderer grava (`voice-recorder.ts`, getUserMedia + MediaRecorder) e
manda o audio ao processo principal (`speech:transcribe`), que chama a API; so o
texto volta. A chave fica em arquivo proprio,
cifrada pelo `safeStorage` (`speech-settings-store.cjs`), e o renderer so sabe
SE ela existe. Sem cifra disponivel (Linux sem keyring) a chave NAO e gravada
em texto puro. O endereco so aceita https (ou http em loopback), e vem da
config guardada no processo principal — o renderer nao escolhe para onde a
chave vai. Mensagens de erro da API passam pela redacao (elas costumam ecoar
parte da chave).

Quem envia (R5): onde a copia no cofre do sistema esta ligada (`vault-mirror.cjs`,
so no app instalado do Windows), o JS monta o multipart e o addon `felixo-vault`
(`src/envio.rs`) le a chave no cofre, poe o `Authorization` e faz a requisicao:
o processo principal nao tem a chave como string. A copia e gravada como
`<sha256 do speech-key.bin>\n<chave>`, e o Rust so a usa se a digital for a do
arquivo atual; senao (copia que falhou, outro perfil) o JS decifra o arquivo e
envia como nos outros sistemas, e a copia e refeita na proxima abertura. O
`speech-key.bin` continua sendo gravado e e o que manda.

O texto transcrito vem de uma API externa e vai para um shell/agente, entao:
`sanitizeDictatedText` troca quebras por espaco e remove todo controle
(inclusive ESC/CSI) e o que disfarca texto (marcas de direcao, largura zero),
e `TerminalSessionStore.typeText` RECUSA qualquer controle por conta propria —
duas camadas para que um chamador futuro nao consiga enviar/executar sem
querer. `typeText` digita como o teclado (sem arquivo de contexto e sem Enter);
o alvo e o terminal aberto (`expandedTerminalId`) e, sem terminal, o texto e
copiado — mesmo recurso dos prompts do catalogo.

Permissao: `speech:microphone-status` (macOS/Windows respondem; Linux devolve
`unknown`) e `speech:request-microphone` (so o macOS pede pelo processo
principal). Negado vira mensagem com o caminho das configuracoes de cada SO.
No macOS empacotado o `NSMicrophoneUsageDescription` e obrigatorio e agora
esta em `package.json` (`mac.extendInfo`, com teste-guarda). O entitlement
`com.apple.security.device.audio-input` fica em `app/installer/entitlements.mac.plist`
(`mac.entitlements`/`entitlementsInherit`, tambem com teste-guarda). Hoje ele
nao age, porque a assinatura ad-hoc sai sem hardened runtime; com Developer ID o
runtime volta e sem ele o macOS negaria o microfone sem perguntar.

### Assinatura do pacote do macOS

Sem certificado da Apple, o pacote inteiro e assinado ad-hoc
(`mac.identity: "-"`, `app/scripts/sign-mac.cjs`): sem esse selo o macOS diz que
o app baixado esta danificado. No app, o requisito designado e so o
identificador, e nao o hash da versao: e o que deixa o Squirrel aceitar a versao
seguinte. Em troca, outro programa assinado ad-hoc com o mesmo identificador
tambem atende ao requisito.

O Keychain nao segue o requisito: sem Team ID, ele guarda o hash de quem criou o
item e pede a senha na primeira abertura de cada versao nova, mesmo sem chave
salva (o app cria o item "felixo-ai-core Safe Storage" sozinho). Certificado
proprio tambem pede; a expectativa, nao medida, e que so o Developer ID acabe
com o pedido. O smoke da release
(`scripts/release-smoke.cjs`) reprova `.app` do `.dmg` ou do `.zip` sem selo
integro ou com requisito preso ao hash.

### Modelo da nuvem

O padrao e `gpt-transcribe` em `https://api.openai.com/v1`. A OpenAI desliga
`whisper-1` e os `gpt-4o*-transcribe` em 2027: `normalizeConfig` troca esses
nomes por `gpt-transcribe` so quando o host e `api.openai.com` (vale na leitura
e ao salvar). Outro provedor ou servidor local fica com o nome que tem. A
confirmacao de custo e por endereco e modelo, entao a troca pergunta de novo.

### Servidor local de transcricao (motor offline)

Nao ha motor local embutido. O caminho local e um servidor de transcricao
rodando na propria maquina, apontado pelo campo "Endereco da API" (ou pelo
motor "Servidor local" nas configuracoes). Quando o endereco e de loopback
(`localhost`, `127.0.0.1`, `[::1]`; `isLoopbackBaseUrl`, com paridade testada
contra `isLoopbackEndpoint` do renderer), a chave NAO e exigida e nenhum
cabecalho `Authorization` e enviado — o audio nao sai da maquina. Fora do
loopback a chave continua obrigatoria e a requisicao nunca sai sem credencial.
Com chave configurada, ela e usada mesmo no local.

Contrato que o servidor precisa cumprir (o que o cliente faz de fato, coberto
por teste contra um servidor HTTP real em loopback): `POST {baseUrl}/audio/
transcriptions`, corpo `multipart/form-data` com `file` (audio; nome
`ditado.<ext>`; tipo `audio/webm` — o que o Chromium grava, sem parametros),
`model`, o idioma (2 letras) e `response_format=json`; resposta JSON
`{ "text": "..." }`. O idioma vai em `languages[]` quando o modelo e
`gpt-transcribe` e em `language` nos demais, nunca nos dois; sem idioma
configurado, em nenhum. Erros HTTP viram mensagem (401/403 chave, 404 modelo ou
endereco, 413 tamanho, 429 limite, demais com a mensagem da API redigida).
Servidor desligado diz para conferir se ele esta rodando.

Verificado em 05/10/2026 (Linux): o servidor de exemplo
`app/scripts/servidor-transcricao-local.py` (faster-whisper, so 127.0.0.1)
aceita o webm/opus do Chromium sem conversao. O app instalado ditou sem
internet (rede isolada com `bwrap --unshare-net`, so loopback), e o texto
caiu na linha do terminal sem Enter.

Decisao (Felipe, 05/10/2026, com medicao): NAO embutir motor no app. O
caminho local continua sendo o servidor a parte, documentado no guia do
usuario, com o modelo `small` como padrao. Motivo medido: o unico motor
embutivel sem Python, o whisper.cpp, tem a mesma qualidade do faster-whisper
(mesmos pesos), mas e de 2,3 a 2,8x mais lento nesta CPU (i5-6200U, 4
threads, decodificacao gulosa nos dois). No `small`, levou 18 s contra 7,3 s
por frase de voz humana. O que pesou para a pessoa foi nao pagar API, e isso
o servidor local ja resolve. O instalador fica do mesmo tamanho.

Numeros e roteiro no IA.md (entrada de 05/10/2026, "Motor local").

Se a decisao for revista: o whisper.cpp seria baixado sob demanda (a pessoa
nao aceita crescer o instalador). Antes disso, vale medir o backend Vulkan
na GPU integrada; so a CPU foi medida.

## Layout: altura dos paineis

Os paineis de ferramenta redimensionam a LARGURA (arrasto, `useResizablePanelWidth`,
que passa por `reportPanelWidth` no coordenador de superficies) e, desde a fatia
1 da task de layout, tambem a ALTURA (`useResizablePanelHeight`, alca na borda
de baixo, setas e `Home`). A altura nao fala com o coordenador: o painel ancora
no topo, so concorre com as outras superficies pela largura, e a altura tem o
mesmo teto que ele ja respeitava (`getPanelMaxHeight`, topo 64 + rodape 48) —
esticar na vertical nao cria uma posicao nova e, por isso, nao reabre o loop de
painel x gaveta de 12/09 (leitura circular entre superficies, ver
`splitHorizontalSpace`). Inventario completo, com o que ainda nao redimensiona:
`docs/projeto/LAYOUT-SUPERFICIES.md`. Estados, botões, persistência, IPC, testes e
lacunas de cada elemento: `docs/projeto/INVENTARIO-CANVAS.md`, gerado de
`app/src/features/canvas/inventory/` e conferido por `canvas-inventory.test.ts`.

## Cor de moldura dos blocos do canvas

Todo tipo de bloco aceita `data.frameColor` (`FrameColor` em `types.ts`), um
token de paleta curta (`frame-colors.ts`), nunca hex livre. E separado de
`NoteNodeData.color`, que segue sendo o papel da nota: notas antigas mantem a
cor que tinham sem migracao, porque nenhum campo existente muda de nome ou
significado. O CanvasView transforma o token em classe (`felixo-frame-*`) no
wrapper do no do React Flow; o CSS pinta so o contorno e um halo no primeiro
filho (o card), entao o conteudo — inclusive o terminal — nao e colorido. Um
valor desconhecido vindo de disco (`readFrameColor`) vira "sem cor". A escolha
e feita por um menu de clique direito unico (`NodeColorMenu.tsx`) e persiste
pelo mesmo `updateNodeData` das outras edicoes. Prioridade com notificacao:
o realce de notificacao, quando existir, deve ser declarado depois do bloco
`.felixo-frame` no CSS — a cor dela vence.

## Fetch All e inventario multiplataforma

O scanner em `services/fetch-all/repo-scanner.cjs` separa a descoberta de
raizes, montagens e poda da varredura de diretorios. No Windows ele testa as
letras de todas as unidades e conserva as que respondem como diretorio,
incluindo discos removiveis, mas nao unidades de rede. No Linux e no macOS ele
le `/proc/mounts` ou a saida BSD de `mount`, descarta sistemas virtuais/de rede
e, no macOS, nao repete `/System/Volumes` nem `Library/CloudStorage`.

Uma configuracao vazia nao e mais um alias silencioso para `/`: `resolveScanRoots`
devolve vazio por padrao e so inventaria os discos quando recebe a autorizacao
explicita da passada. O servico expoe `describeScanScope` com raizes configuradas,
raizes efetivas, discos candidatos, motivo, custo esperado e uma chave do escopo;
o painel so envia a confirmacao ampla para a chave que a pessoa viu. Se a lista
de montagens mudar antes do inicio, a chave deixa de coincidir e a confirmacao
precisa ser refeita.

O cache da varredura usa uma chave de ambiente composta por raizes, exclusoes,
caminhos ignorados, montagens podadas e discos locais detectados. Uma lista
obtida sob outro escopo nao pode virar uma varredura rapida por engano.

As funcoes aceitam plataforma, semantica de caminhos e IO injetaveis. Assim, a
suíte cobre letras de unidade, comparacao case-insensitive, montagens,
CloudStorage e exclusoes sem depender dos discos da maquina que executa os
testes; a API de producao continua usando os adaptadores nativos por padrao.

No canvas, `canvas-connection-index.ts` constrói uma vez os mapas de nós,
terminais ligados a arquivos e nomes de arquivos ligados a terminais, dentro de
um `useMemo` dependente da lista **estrutural** de nós e de `edges`. O mesmo
índice é usado pelo `data` injetado nos blocos e pelo efeito que resolve os
caminhos dos arquivos, eliminando buscas completas por aresta e `nodes.find()`
repetidos em cada terminal. O fixture de desempenho é opt-in com
`$env:FELIXO_CONNECTION_BENCHMARK='1'; npx vitest run src/features/canvas/services/canvas-connection-index-benchmark.test.ts`.

O quadro de arrasto separa o estrutural do posicional (`node-data-cache.ts`):
`stableNodeStructure` devolve a mesma lista enquanto só posição, tamanho ou
seleção mudam, e dela saem o índice, o `data` injetado (`nodeDataById`) e os
rótulos do minimapa (um `Map`, não um `find` por bloco). Por quadro só se
montam os objetos entregues ao React Flow, e `createReusePass` devolve o MESMO
objeto de nó, de nó com moldura e de aresta quando nada mudou: o React Flow 12
só pula o NodeWrapper de um bloco quando recebe o mesmo objeto
(`userNode === internalNode.internals.userNode`). O `CanvasView` assina dos
snapshots de sessão só o conjunto de blocos que pedem ação
(`useSessionSnapshotsSelector` + `sameIdSet`), e a linha da dock só a atividade
(`useSessionActivity`). Dois pontos seguram o memo de quem não se mexeu: os
handlers `onNode*` do `<ReactFlow>` têm identidade estável (o React Flow os
repassa a todo NodeWrapper) e a lista Elementos (`TerminalsPanel`, memoizada)
recebe a lista estrutural. O que fica fora do React Flow e renderiza junto com
o canvas também não pode varrer o DOM no render: a pilha dos avisos de baixo
(`NoticeStackItem`) é procurada só entre os filhos do `body`. A bancada pura do quadro de arrasto é opt-in com
`$env:FELIXO_CANVAS_DRAG_BENCHMARK='1'; npx vitest run src/features/canvas/services/canvas-drag-frame-benchmark.test.ts`.

Para medir o renderer, a bancada `npm run benchmark:canvas-connections --
--check --out=arquivo.json` abre uma rota controlada no Electron com ReactFlow
real, React Profiler (`actualDuration`) e heap antes/depois de GC. Ela compara
baseline e índice em 100, 500 e 1.000 nós, nos cinco cenários de render, drag,
resize, criação/remoção de aresta e mudança de dados. O modo usa Vite de
desenvolvimento para que o callback do Profiler exista; o resultado é uma
tabela p50/p95 e um JSON com host, viewport, repetições, GC e limitações.
`CanvasView` também possui uma fronteira opt-in em `?canvas-profiler=1`, que
registra commits em `window.__felixoCanvasProfiler` sem adicionar overhead ao
uso normal. A bancada não inicia PTYs nem acessa arquivos persistidos; por isso
seus nós leves e a equivalência da projeção não substituem a validação visual
manual de links, labels, prompts, retomada e remoção no Canvas real.

O custo da tela extra sai da mesma bancada, com o build de produção (`npx vite build`, depois
`npx electron scripts/canvas-connection-performance.cjs --screens`): ela abre a tela extra de verdade
(`CanvasScreens`), arrasta um bloco quadro a quadro com uma e com duas vistas, nos dois modos visuais, e
mostra quadros por segundo e o tempo de cada passo (commit, estilo, layout e pintura). Sem Vite, para o
React de desenvolvimento não pesar no número.

Medido em 22/12/2026 (Windows 11, 16 núcleos, Electron 45.3.3), arrastando um bloco, com as duas telas
desenhando todos os blocos:

| Blocos | 1 tela | 2 telas | Passo p95, 1 → 2 telas |
|---:|---:|---:|---:|
| 100 | 74 q/s | 31 q/s | 16 → 33 ms |
| 500 | 24 q/s | 8 q/s | 38 → 96 ms |
| 1000 | 12 q/s | 5 q/s | 92 → 220 ms |

A tela extra custa porque é o mesmo renderer desenhando tudo duas vezes. Por isso a que não está com o foco
recebe os blocos por `useDeferredValue` (`VistaDaTela`): quem arrasta não espera a outra tela, que segue uns
quadros atrás. Em medições alternadas, com o PC mais ocupado, a fluidez com 2 telas e 500 blocos foi de 36–39%
para 46–47% da de 1 tela, e a da segunda tela de 7 para 16 q/s; com 100 blocos não mudou. O Modo Performance
não altera a proporção. Um número de 2 telas só vale se a tabela mostrar quadros na segunda: a bancada reprova
quando ela não aparece.

## Canvas e terminais

- `CanvasView` compõe o quadro e persiste nós e conexões.
- Terminais de agentes usam PTY real (`node-pty`), com `xterm.js` no renderer;
  continuam executando em background quando o bloco é recolhido.
- No Windows, só o terminal do Claude abre com a `conpty.dll` e o `OpenConsole.exe`
  que vêm no node-pty (`app.asar.unpacked`, via `asarUnpack`), para o aviso de
  estado da CLI (OSC 7501) chegar. Os demais usam a ConPTY do sistema. Quem decide
  é só o `spawn` de `pty-process-manager.cjs`; se a DLL faltar ou não carregar, o
  terminal abre como os outros e o log de diagnóstico registra
  `conpty-dll-fallback`. Com a DLL o node-pty não fecha o leitor da saída
  quando o shell termina e o processo ficava preso para sempre (a trava que
  reverteu a DLL em 09/2026); quem fecha é `node-pty-windows-kill.cjs`. Medir com
  `npm run repro:pty-kill -- --dll --sozinha`.
- O `node-pty` é fixado numa versão exata, a 1.2.0-beta.19 (não há 1.2 estável; é a
  que o VS Code estável usa): no 1.1.0 a lista nativa de sessões não tinha trava e o
  app inteiro caía no Windows quando vários terminais terminavam juntos. O pacote
  leva os prebuilds que ele publica (`build.npmRebuild: false`). Nessa versão o
  Windows só cria o processo depois que o `spawn` volta: o `pid` começa em 0, e uma
  falha de abertura chega como fim sem `pid`, com o código do Windows. Ao sair, o
  `will-quit` encerra os terminais e espera o fim de cada shell (`holdQuitForShells`,
  teto de 3 s): o aviso que chega com o Node já saindo aborta o app (`0xC0000409`).
- `TerminalSessionStore` mantém a sessão fora da árvore React para que mover o
  terminal entre o bloco e a gaveta não reinicie o processo.
- `CanvasView.tsx` e `terminal-session-store.ts` têm teto de linhas, cobrado por
  `app/src/features/canvas/teto-de-tamanho.test.ts`. Funcionalidade nova nasce em
  módulo ou hook próprio, fora dos dois; quem mexer num trecho deles o leva para
  fora, com teste, e baixa o teto, que só desce. Não há refatoração ampla
  planejada.
- O scrollback visual é adaptativo por sessão: 20.000 linhas até 9 terminais e
  5.000 a partir de 10. `CanvasView` passa apenas o total renderizado; o dado
  não é persistido e uma sessão viva não é redimensionada depois. O processo
  principal mantém até 200.000 caracteres de replay para reanexar o renderer,
  enquanto o snapshot expõe o rollover para a UI. Quando o processo já emitiu
  mais que o replay, o `pty:spawn` do reanexo devolve `replayTruncated` e o aviso
  aponta o Histórico arquivado.
- A saída inteira de cada PTY do canvas vai para disco (`pty-output-archive.cjs`,
  `userData/pty-output`): uma pasta por sessão (hash do id), segmentos de 8 MB
  com o offset do primeiro byte no nome, 64 MB por sessão, 1 GB no total e 14 dias
  sem escrita, podado no boot. No `onData` o arquivo só empilha o pedaço; um timer
  único grava o lote de todas as sessões a cada 250 ms, assíncrono e em ordem por
  sessão, e o `will-quit` grava o último lote síncrono. O `pty:archive-read`
  pagina por offset do fim ao começo (Histórico arquivado da gaveta). A saída é
  crua, sem redação, por decisão de 11/11/2026; o custo por pedaço é medido pela
  variante `atual+arquivo` do `benchmark:pty-output`. Remover um bloco não apaga o
  arquivo dele. O **Limpar** só apaga com a caixa da confirmação marcada
  (`pty:archive-clear`, de todas as sessões), e o renderer pede isso depois de
  encerrar os terminais; processo morto à força deixa de gravar, para o resto
  que o SO ainda entrega não recriar o que foi apagado.
- O transporte para o renderer é agrupado (`pty-data-batcher.cjs`): a saída de
  todas as sessões sai numa mensagem `pty:data` a cada 8 ms (lista de
  `{ sessionId, data }`, concatenada por sessão; o preload desdobra), com saída
  imediata acima de 64 K caracteres pendentes, nos 100 ms depois de um
  `pty:write` (eco de tecla) e antes do `pty:exit` e do `pty:kill`. No reanexo o
  pendente é descartado, porque o replay já o contém. Controle de fluxo por
  marca d'água (`terminal-flow-control.ts`): o renderer pede `pty:flow` para
  pausar o socket do node-pty acima de 2 M caracteres ainda não processados pelo
  xterm e retomar abaixo de 500 K; o reanexo retoma sozinho. As marcas são altas
  porque pausar freia o agente. Pausado, o socket segura o `exit` no Windows; no
  Linux e no macOS o node-pty o destrói 200 ms depois do fim do processo, então,
  se ele estiver pausado, o principal volta a ler antes de fechar
  (`node-pty-unix-exit.cjs`). O `terminal.write` que lança
  ("write data discarded") vira aviso no snapshot em vez de perder o fim.
- Arquivos `.md` do canvas vivem na área de dados do usuário e podem ser
  ligados a vários agentes. Eles são a memória compartilhada recomendada.
- O manifesto `.fxcanvas` transporta layout, conexões e conteúdo dos arquivos
  referenciados, mas não leva comandos ou caminhos dependentes da máquina. Com a
  opção do menu, leva também `terminalOutputs` (a cauda do arquivo de cada
  terminal, até 1 MB cada e 8 MB no total), que a importação devolve só ao
  arquivo em disco do bloco, nunca ao terminal.
- A URL de um bloco Página Web sai redigida por `url-secret-redaction.cjs` (`redactUrlSecrets`), a mesma usada no rótulo que `canvas-agent-read.cjs` dá aos agentes. Saem usuário/senha, os parâmetros com nome sensível (os do `secret-redaction.cjs`, mais `code`, `key`, `otp`, `session`…), os prefixos `X-Amz-*`/`X-Goog-*` e os valores que o mesmo módulo reconhece como token. A query inofensiva e as âncoras ficam. O SQLite local guarda a URL completa (decisão de 16/11/2026).

### Serviço de terminais (pty-host)

Com "Manter os agentes vivos quando o app atualiza ou trava" (Configurações →
Agentes → opções avançadas, `app.keepAgentsAlive`, **desligada por padrão**), os
PTYs deixam de ser do processo principal. Desligada e nunca usada, nada disto
roda: o `PtyProcessManager` abre o `node-pty` como sempre, o preload não expõe
`pty.survivors` e não nasce pasta nem processo.

| Arquivo | Papel |
| --- | --- |
| `pty-host-server.cjs` | o serviço: processo, tamanho, `meta` e cauda de 200.000 caracteres |
| `pty-host-client.cjs` | `spawnPty` com a forma do `IPty`, `list`, `attach`, `close`, `shutdown` |
| `pty-host-wire.cjs` | endereço, token, prova nos dois sentidos e versões |
| `pty-host-runtime.cjs` | a cópia do runtime fora da instalação |
| `pty-host-keeper.cjs` | o lado do app: ligar, adotar, sair, avisar |

- **Cópia.** `userData/pty-host/runtime/<carimbo do conteúdo>`: o executável do
  app (que roda como Node com `ELECTRON_RUN_AS_NODE`, renomeado para
  `felixo-pty-host`), o que ele carrega ao lado, o `node-pty` desta plataforma e
  os arquivos do serviço (`SERVER_FILES`; um teste confere os `require`). É
  feita ao ligar, e de novo quando o conteúdo muda e um serviço precisa subir; as
  antigas sem uso saem na abertura, e desligar apaga a pasta `pty-host`. Sem ela o
  instalador do Windows fecha o serviço e, no AppImage, ele para de responder
  quando a montagem some.
- **O que o agente herda.** No ambiente do terminal, o `node` do app
  (`clis/runtime-bin`, que o instalador fecharia) troca pelo da cópia, e no
  AppImage saem os caminhos da montagem (`terminalEnv`).
- **Abertura.** O keeper conecta (ou sobe) o serviço e o `PtyProcessManager.adopt`
  recria cada sessão a partir do `meta` gravado por `publishSession` (pastas,
  pedido do bloco, conta, conversa; nunca o ambiente). `pty:spawn` e `pty:kill`
  esperam a adoção, e o canvas marca quem continuou vivo como já iniciado
  (`surviving-terminals.ts`): reanexa sem faixa de retomada. Do replay saem as
  perguntas ao terminal (atributos, cursor, cor) que o app anterior já tinha
  respondido: o xterm novo responderia de novo, e a resposta entraria como
  digitação no agente. Sessão cujo bloco
  não existe mais no canvas é encerrada: agente nunca fica vivo sem tela.
- **Sair e atualizar.** "Sair" (bandeja, menu, X) segura o `will-quit` até o
  serviço encerrar tudo. `before-quit-for-update` e "Reiniciar agora" só
  desconectam, e a confirmação de encerrar não aparece para o que sobrevive.
  Desligar a opção com agente aberto vale para os terminais novos; os abertos
  encerram no "Sair".
- **Prazo de órfão.** Com agente vivo e nenhum app conectado por **30 minutos**,
  o serviço encerra tudo e sai: cobre atualizar, reinstalar e reabrir depois de
  travar, e limita a cota gasta sem ninguém ver. Sem agente vivo e sem app, sai
  em 10 s. `FELIXO_PTY_HOST_ORPHAN_MS` encurta o prazo nos testes.
- **Acompanham a sessão, não o app:** arquivos de contexto (não expiram na
  abertura nem na saída para atualizar), temporários de MCP (`limparSobras`
  poupa os vivos) e a linha do registro de sessões (`reopen`).
- **Versões.** O serviço anuncia `v` e a versão mínima de app que aceita. O
  aperto de mão e o `shutdown` não mudam nunca. App e serviço que não se
  entendem: a pessoa escolhe entre deixar rodando (até o prazo, sem aparecer) ou
  encerrar. Uma atualização compatível não reinicia um serviço com agentes: eles
  seguem no código antigo até o serviço sair.
- **Descritores herdados.** No Linux e no macOS o intermediário troca por
  `/dev/null` tudo que o Electron deixou aberto; sem isso, renderer, GPU e rede
  do app morto seguiam vivos e as portas, presas. No Windows o Node sempre
  herda os handles herdáveis: o serviço fica com o soquete da porta de depuração
  (só existe na automação); o app reaberto funciona normalmente.
- **Segurança.** Named pipe ou socket Unix, nunca TCP. Os dois lados provam que
  conhecem o token (`userData/pty-host/token`, 0600) sem mandá-lo; o ambiente do
  terminal só sai depois de o serviço provar quem é. No Unix o app e o serviço
  recusam pasta de socket que não seja só do usuário. No Windows a segurança
  padrão do pipe dá a outros usuários só leitura, sem abrir conversa. Quem roda
  **como o mesmo usuário** (inclusive um agente) consegue ler o token e digitar
  nos outros terminais: é o mesmo limite de confiança do resto da pasta de dados.
- **Limites conhecidos.** Servidor MCP que roda no executável do app é fechado
  pelo instalador no Windows (a CLI o reabre pelo `/mcp`). O começo da saída
  produzida sem o app, além dos 200.000 caracteres, não vai para o histórico
  arquivado. Reiniciar o computador encerra tudo e cai na Retomada de sempre.
  Atualização no macOS e no `.deb` não foi medida.
- **Prova:** `scripts/agentes-vivos-smoke.cjs` no app empacotado (22/12/2026):
  matar à força e reabrir, prazo de órfão, "Sair" sem sobra e o retrato da opção
  desligada antes e depois, em Windows, macOS e Linux; atualização pelo botão,
  0.1.9001 → 0.1.9002, no NSIS e no AppImage.

### Retomada de conversa: plano com motivo

Um bloco de agente restaurado (o app reabriu com ele) ou reiniciado com uma
conversa associada passa por `explainAgentResume`
(`features/canvas/services/agent-session.ts`). A função é a fonte única da
retomada: recebe o comando, a pasta e a conta do bloco, a referência gravada
(`agentSession`), a falha registrada (`resumeFailure`) e a escolha da pessoa
(`resumeChoice`), e devolve `{ outcome, reason, reasons }`.
`canResumeAgentSession` e `buildAgentResumeArgs` (mesmo arquivo),
`resolveTerminalInitialText` (`quality-standard-prompt.ts`), a faixa do cartão
(`terminal-resume-banner.ts`) e a tabela do
[Guia do Usuário](../guias/GUIA-USUARIO.md#retomar-conversas-de-agentes)
derivam desse plano. Nenhum deles decide de novo, para o que a pessoa lê e o que
o spawn faz não divergirem.

| `outcome` | Quando | O que o spawn faz |
| --- | --- | --- |
| `exact` | Referência válida, mesmo provider, pasta e conta, nenhuma falha registrada para aquela `sessionId`, e a versão instalada da CLI retoma pelo ID (`capability.method === 'exact-id'`) | Sobe com `--resume <id>` (Claude e Gemini) ou `resume … <id>` (Codex), sem texto inicial |
| `picker` | Sem referência (motivo `fallback`), ou escolha `picker` | Digita `/resume` com Enter (`RESUME_INITIAL_TEXT`), e a CLI mostra a lista |
| `new` | Escolha `new` | Conversa nova; `buildResumeFallbackNotice` entra como contexto, sem Enter |
| `pending` | Referência presente, mas não exata, e sem escolha | Não sobe: `resolveTerminalInitialText` devolve `undefined` e a faixa pede a escolha |

Sem referência, a lista da CLI continua automática: não há conversa a
confirmar. Antes, uma referência não exata virava em silêncio o aviso de
conversa nova; agora o spawn espera a escolha, e a pessoa sabe se está voltando
à conversa ou começando outra.

| `reason` | Título (`REASON_TITLES`) | Quando |
| --- | --- | --- |
| `exact` | Retomando a conversa anterior | Tudo coincide |
| `fallback` | Sem conversa associada | Bloco sem referência |
| `invalid-reference` | Registro da conversa ilegível | `isAgentSessionReference` recusa a referência; nada mais é comparado |
| `provider-mismatch` | A conversa é de outro agente | O comando do bloco não é o provider da referência |
| `expired` | A CLI não encontrou a conversa | `resumeFailure` com a mesma `sessionId` da referência |
| `auth` | A CLI pediu login ao retomar | Idem |
| `unsupported` | Retomada pelo ID indisponível nesta versão do <agente> | A versão instalada da CLI do bloco não retoma pelo ID (Gemini anterior à 0.57, ou versão que não respondeu). Só com o mesmo provider: a conversa de outro agente já tem `provider-mismatch` |
| `missing-cwd` | Bloco sem pasta de trabalho | A pasta do bloco está vazia |
| `cwd-mismatch` | A conversa nasceu em outra pasta | A pasta do bloco difere de `reference.cwd` |
| `account-mismatch` | A conversa é de outra conta | A conta difere; vazia e ausente valem como login do sistema |

A ordem da segunda tabela, a partir de `invalid-reference`, é a de prioridade.
`reasons` acumula todos os motivos que se aplicam nessa ordem, `reason` é o
primeiro (vira o título), e o detalhe de `describeAgentResumeForPerson` explica
todos, para pasta e conta divergentes aparecerem juntas. `missing-cwd` e
`cwd-mismatch` se excluem.

**Pasta e conta antes do spawn.** O Claude e o Codex imprimem o mesmo texto para
uma conversa de outra conta e para uma que não existe (as conversas ficam por
`CLAUDE_CONFIG_DIR` e por `CODEX_HOME`), então a saída não separa os dois casos.
Quem separa é a referência: `agent-session-discovery.cjs` a grava com o `cwd`
real do PTY e procura só nas pastas de histórico do ambiente da conta
(`selectDiscoveryContext`), e o processo principal carimba o `accountId`. Assim,
`cwd-mismatch`, `missing-cwd` e `account-mismatch` são decididos sem gastar um
spawn.

**Capacidade pela versão instalada.** O método de retomada sai de
`resolveAgentResumeCapability` (`agent-resume-capability.ts`), por provider,
versão, modo (hoje só o terminal interativo do canvas) e sistema (nenhuma regra
difere por sistema hoje). Os métodos são `exact-id`, `numeric-index`,
`latest-only`, `interactive-only` e `unsupported`, e o app só retoma sozinho
pelo `exact-id`:

| Provider | Regra | Base | Sem versão |
| --- | --- | --- | --- |
| Claude Code | `exact-id` em qualquer versão | `documented`: `--help` da 2.1.285 | `exact-id` |
| Codex | `exact-id` em qualquer versão | `documented`: `codex resume --help` da 0.156.1 | `exact-id` |
| Gemini CLI | `exact-id` da 0.57.0 em diante; antes, `numeric-index` (`below-proven`) | `measured`: 0.57.0 e 0.62.0, no TTY com HOME isolada | `numeric-index` (`unknown-version`) |

O `--help` do Gemini só cita `latest` e o índice, mas a própria mensagem de erro
dele ensina `--resume {uuid}`, e a retomada pelo ID foi medida. Cada regra tem
as saídas medidas em `electron/__fixtures__/agent-resume-versions.json`
(`--version`, recusas e código de saída), que os testes dos dois processos
percorrem. Ao medir uma versão nova, acrescenta-se uma linha ali.

As frases de recusa (`expired`) do detector de saída vivem também no vocabulário de
falhas das CLIs (`electron/__fixtures__/cli-failure-vocabulary.json`, frases de
`kind: "resume"`), que `scripts/extract-cli-failure-vocabulary.cjs` confere no
pacote instalado depois de cada atualização de CLI. Um teste do detector
(`resume-outcome-detector.test.ts`) exige que as duas listas sejam as mesmas;
se a CLI mudar a frase, o extrator aponta "ausente no pacote" e a lista que
ficou para trás deixa o teste vermelho.

A versão vem do processo principal: `agent-cli-versions.cjs` reaproveita a
detecção da abertura (`detectAllClis`, que já roda `<cli> --version` com
tempo-limite) e responde ao canal `pty:cli-versions`. Uma leitura com versão
vale 10 min; sem versão, 1 min, e a da abertura nem isso, porque o `--version`
do Gemini (uns 7 s ocioso na 0.62) pode estourar o prazo disputando a CPU com
o boot do app. O canvas pede as versões ao montar (`loadAgentCliVersions`). Só
um bloco restaurado cuja regra depende de versão (o Gemini,
`resumeDependsOnVersion`) espera por elas antes de subir; Claude e Codex sobem na
hora. A versão usada no plano segue para o store (`resumeCliVersion` no dado de
render, `cliVersion` nas `SessionOptions`), que confere de novo em
`buildAgentResumeArgs`. Na instância roteirizada (`FELIXO_DEVTOOLS_FAKE_CLI_PTY`),
nenhuma versão é lida.

**Versão gravada e invalidação.** O processo principal carimba `cliVersion` na
referência, tanto na descoberta quanto na retomada por ID
(`PtyProcessManager.withCliVersion`, com a mesma regra de formato do renderer),
e o canvas acrescenta `resumeMethod` ao gravá-la (`withResumeMethod`, em
`agentSessionPatch`). O método gravado é registro, não decisão:
`explainAgentResume` sempre recalcula pela versão instalada agora e, quando ela
difere da gravada, devolve `versionChange = { from, to }`, que Detalhes do
terminal mostra ("Gemini CLI 0.62.0: pelo ID da conversa (gravada na 0.56.2)").
A referência nunca é apagada por mudança de versão, e a próxima retomada regrava
`cliVersion` com a versão nova.

**`expired` e `auth` vêm de depois do spawn.** São os únicos motivos que
dependem do que a CLI respondeu. `resume-outcome-detector.ts` lê a saída inicial
de um spawn que subiu com argumentos de retomada e a compara com as frases de
falha medidas, só as da CLI do spawn (`providers` de cada frase). Para
`expired` vale só a frase do Claude ("No conversation found with session ID:
<id>") ou do Codex ("No saved session found with ID <id>") com o ID TENTADO na
mesma linha: numa retomada que dá certo, a CLI redesenha a conversa anterior, e
uma linha antiga citando outra conversa não pode virar falha. O Gemini recusa
antes de abrir a interface, depois de "Error resuming session:", e sai com 42:
`Invalid session identifier "<id>".` (com o ID entre aspas) ou "No previous
sessions found for this project." (sem ID). As duas frases têm `exitCode: 42` e
só contam quando o processo sai com esse código dentro da janela
(`ResumeOutcomeDetector.exit`, chamado no começo de `finishExit`); a saída faz o
papel do ID que a segunda frase não traz, e uma conversa redesenhada que cite a
frase não termina assim. `auth` usa as frases de login da vigia de contas. Nos dois casos, linhas
da conversa redesenhada (com ⎿ ou ⏺, ou a continuação recuada delas) não contam
— uma falha de login desenhada como saída de ferramenta não é detectada, o lado
seguro. A janela é de 30 s e fecha na primeira tecla; se a CLI abriu antes numa
tela inicial (no Claude, o tema ou a confiança na pasta, que vêm antes de o ID ser
conferido), responder a ela não a fecha, e ela vale 5 min. O `TerminalSessionStore` chama `onResumeFailure(reason)`, opção de
`SessionOptions`, no máximo uma vez por spawn desses, e o bloco grava
`resumeFailure = { sessionId, reason, at }`, persistido. `explainAgentResume` só
a considera se `isAgentResumeFailure` a aceitar e se a `sessionId` for a da
referência atual: uma conversa nova não herda a falha da anterior. Com a falha
gravada, `canResumeAgentSession` é `false`, e nem o **Reiniciar terminal** nem a
reabertura do app repetem o mesmo `--resume`. O plano vira `pending`, e a faixa
oferece "Tentar retomar de novo". Se uma versão nova da CLI mudar o texto, nada
é detectado e vale o comportamento anterior: a mensagem fica no terminal e o
próximo spawn tenta a mesma conversa.

**Spawn segurado.** Em `pending`, o bloco não abre PTY. A faixa mostra o alvo
(`describeAgentResumeTarget`) e o motivo (`describeAgentResumeForPerson`), com
"Escolher outra conversa…" (só quando `plan.capability.method` é `exact-id` e o
bloco tem pasta), "Escolher na lista (/resume)" e "Abrir conversa nova" e, com
falha registrada, "Tentar retomar de novo". A escolha vira `resumeChoice`, que nunca vai para o
disco, e só então o spawn acontece. Sem escolha, o bloco fica parado e o resto
do canvas não muda. Com a faixa de falha sobre um agente de pé (login feito no
próprio terminal, por exemplo), "Dispensar aviso" limpa a `resumeFailure` sem
reiniciar.

**Escolher outra conversa.** "Escolher outra conversa…" não relança: abre o
`ResumeSessionPicker` dentro da faixa (cartão e gaveta). Ele chama
`pty:list-sessions` → `PtyProcessManager.listAgentSessions` → `listAgentSessions`
(`agent-session-discovery.cjs`), que usa os mesmos leitores e a mesma regra de
pasta da descoberta e o ambiente da conta do bloco (`selectDiscoveryContext`), e
devolve `{ folder, account }` com ID, pasta, data de modificação e `title` (até 30
por grupo, 400 conversas abertas no máximo). O `title` vem de
`agent-session-title.cjs`, o único trecho da lista que lê o corpo do histórico:
título da CLI (`custom-title`/`ai-title` do Claude, `thread_name` do Codex,
`summary` do Gemini) ou a primeira mensagem da pessoa, até 60 letras, sem ir para
log nem para o canvas salvo. Conversa sem mensagem nem resposta fica de fora (até
2000 delas não gastam o teto de 400), e a consulta de modelos
`claude -p /model` usa `--no-session-persistence` para não criar mais nenhuma.
`folder` são as conversas da pasta do bloco, as únicas que a retomada exata aceita;
`account` são as de outras pastas da mesma conta, e escolhê-las pede confirmação
porque `chosenSessionPatch` muda o `cwd` do bloco para o da conversa. O patch
associa a conversa (`agentSessionPatch`: a anterior vai para `previousAgentSession`),
limpa `resumeFailure` e `resumeChoice` e `handleChooseResumeSession` relança pelo
mesmo `relaunchTerminal`; o plano volta a ser `exact` e confere pasta e conta de novo.

Só o primeiro spawn de um bloco que veio do disco é segurado. O registro da
execução (`terminal-run-registry.ts`, na chave `felixo:canvas-terminal-run` do
`sessionStorage`, com cópia em memória se o storage falhar) guarda os blocos que
já subiram, os restaurados, a escolha da faixa e as conversas esquecidas. Ele
sobrevive a ir ao chat e voltar e a recarregar só a interface (os PTYs continuam
vivos no processo principal), e zera quando a janela fecha, como os PTYs. Um bloco
com processo vivo reanexa em vez de voltar para "aguardando escolha". O Reiniciar
do cartão, os da gaveta e os botões da faixa passam pelo mesmo caminho
(`relaunchTerminal`) e pelo mesmo plano. Enquanto a versão da CLI não chega a faixa
fica escondida; se o plano dessa hora for segurar o relançamento
(`resumeVersionPending`, nunca gravado), todos os Reiniciar ficam indisponíveis com
o motivo, em vez de um clique que não faz nada. Na gaveta, o painel de um processo
encerrado não fecha sozinho: além do menu "⋯", ele mostra "Este terminal
encerrou." com um Reiniciar à vista (a faixa de retomada, quando existe, toma o
lugar desse aviso).

**Relançamento automático do Codex.** Depois de o Codex se atualizar, o store
relança o processo. Ele usa `canResumeAgentSession` com a falha vista neste
spawn (ou a gravada). A pasta de um bloco "Local (sem projeto)" vem da referência
que o próprio processo reportou (`liveAgentSession`). Se não puder retomar
exato, relança numa conversa nova sem digitar nada e mostra o motivo no cartão
(`contextWarning`, com o texto de `describeAgentResumeForPerson`). Não segura
o bloco: ele estava rodando um instante antes, e ninguém pediu para pará-lo.
Se a pessoa já tinha escolhido na faixa (`resumeChoice`: lista ou conversa nova), o
relançamento a respeita: o texto vem de `resolveTerminalInitialText`, como no
primeiro spawn, e não há aviso de "conversa nova" (foi o que ela pediu).

**Retomada por ID já nasce com a referência.** Um PTY que sobe com
`resume … <id>` (Codex) ou `--resume <id>` (Claude e Gemini) recebe a referência no
spawn (`resolveResumeTarget` em `pty-process-manager.cjs`, `source:
'resume-args'`) e não passa pela descoberta: a CLI grava a retomada no arquivo
antigo da conversa, que a busca por "arquivo mais novo" nunca acharia, e a
descoberta acabaria adotando a conversa de outro terminal da mesma pasta. No
Windows, uma retomada recusada que sai cedo não cai no reenvio sem argumentos
nem no shell de emergência: o processo encerra e a faixa espera a escolha.

**Captura tardia.** O Claude e o Codex só criam o arquivo da conversa na
primeira mensagem. Por isso a descoberta (`agent-session-discovery.cjs`) é
reaberta quando um Enter (`\r`) chega a um PTY ainda sem referência, até três
vezes (`AGENT_SESSION_DISCOVERY_MAX_REARMS` em `pty-process-manager.cjs`).
Shift+Enter e colagem (bracketed paste) não contam. O reanexo só reemite a
referência que já existe; não reabre a janela do spawn. Depois da janela do
spawn, a busca prefere o arquivo nascido depois dessa mensagem (a folga de 1 s
para trás só vale quando nenhum nasceu depois), e as conversas já associadas a
outro terminal do app ficam fora da disputa. Os arquivos de subagente do Claude (`isSidechain`) são ignorados, e a
mesma `sessionId` em dois arquivos conta uma vez. O Gemini é a exceção: cria o
arquivo ao abrir, então, numa máquina em que ele leva mais de 15 s para abrir,
o arquivo nasce antes da primeira mensagem; depois da janela do spawn vale o
que nasceu desde o spawn, e só se for um. No Gemini, o
`.project_root` é comparado como o próprio Gemini normaliza (`path.resolve`, e
minúsculas no win32); antes, a descoberta do Gemini nunca casava no Windows.

**A status line diz qual conversa é a do bloco.** Num terminal do Claude com a
status line do app, o `session_id` que ela grava vale mais que a data dos
arquivos: a descoberta só aceita essa conversa (`onlySessionId`), inclusive a
escolhida no seletor do `/resume`, nascida antes do bloco. Enquanto ela não
fala, só vale conversa nascida depois do spawn. Sem isso, um bloco aberto logo
depois de fechar outro na mesma pasta ficava com a conversa do fechado (a CLI
grava no arquivo ao sair) e a retomada abria a conversa errada.

A descoberta roda no processo principal, a cada 250 ms enquanto a janela está
aberta, e por isso lê o disco de forma assíncrona, com 32 `stat` por vez: com
milhares de rollouts, a varredura síncrona congelava a janela do app. Há uma
varredura por terminal de cada vez, e o resultado é descartado se, enquanto ela
corria, outro terminal ficou com a conversa ou uma mensagem nova mudou a âncora.

**Nada é apagado.** Nem a falha nem a escolha apagam `agentSession`. Quando o
bloco passa a outra conversa, a referência anterior vai para
`previousAgentSession = { reference, replacedAt }`, persistido, e aparece em
Detalhes do terminal. Só "Esquecer associação da conversa" (em Detalhes, com
confirmação) remove a associação: leva `agentSession` e a `resumeFailure` dela, e
mantém `previousAgentSession` como histórico. O export `.fxcanvas`
(`canvas-transfer.cjs`) não leva `agentSession`, `previousAgentSession` nem
`resumeFailure`, que carregam ID de conversa, pasta e conta.

**Textos sem ID.** `describeAgentResumeForPerson` (título e detalhe da faixa),
`describeAgentResumeTarget` (`Codex · /repo · conversa de 28/09 21:40 · conta
própria`) e `buildResumeFallbackNotice` (texto para o agente no desfecho `new`)
não levam o ID da conversa nem o da conta. Para decidir, bastam provider, pasta,
data e se é a conta certa. O ID completo fica em Detalhes do terminal, com o
botão de copiar.

Os limites medidos de cada CLI (retomar por ID, retomar a última, listar,
resposta para conversa inexistente, pasta e conta), com as versões, estão em
[Retomar conversas de agentes](../guias/GUIA-USUARIO.md#retomar-conversas-de-agentes).
A cobertura fica em `agent-session.test.ts`, `quality-standard-prompt.test.ts`,
`terminal-resume-banner.test.ts`, `terminal-run-registry.test.ts`, `resume-outcome-detector.test.ts`,
`terminal-session-store.test.ts`, `canvas-context-e2e.test.ts`,
`agent-session-discovery.test.cjs`, `pty-process-manager.test.cjs` e
`canvas-transfer.test.cjs`.

### Leitura do terminal: o Markdown da tela

A aba **Leitura** da gaveta mostra a conversa de um terminal de agente como
Markdown renderizado. A fonte é só a tela do xterm — o buffer que o terminal
já interpretou (cursor, cor, tela alternativa, redesenho) —, não o arquivo de
conversa do agente nem o fluxo de bytes. As CLIs desenham o Markdown com estilo
de célula (título em negrito, código com cor de sintaxe, tabela com traços), e
é desse estilo que a estrutura é reconstruída.

Módulos, em `src/features/canvas/terminal/reading/`:

- `reading-lines.ts`: lê o buffer (`IBuffer`) em linhas lógicas com segmentos
  de estilo; junta as linhas que o xterm quebrou por largura, menos as falsas
  continuações que o ConPTY do Windows marca (depois de linha em branco, de
  régua ou de linha preenchida com espaços seguida de linha recuada). O leitor é
  incremental (o histórico acima de `baseY` não muda; o cache cai quando o
  buffer troca, encolhe, muda de largura ou desloca) e guarda no máximo 2.000
  linhas (`droppedLines` diz quantas ficaram só no terminal).
- `reading-profiles.ts`: como cada CLI marca as falas e o status. Só ganha
  perfil a CLI gravada em `__fixtures__/terminal-output` (Claude Code, nas telas
  clássica e cheia, Codex e Gemini CLI, nas versões de
  `reading-tested-versions.ts`); o resto (Antigravity, OpenCode, Hermes, Openia,
  shell) usa o perfil `texto`.
- `reading-blocks.ts`: divide a tela em falas (pessoa, agente, aviso; o que vem
  antes da primeira marca e a caixa de digitação ficam de fora) e a fala do
  agente em blocos. `sameReadingContent` confere se os blocos têm o mesmo texto
  das linhas; se não, a fala sai como texto puro.
- `reading-markdown.ts`: blocos → Markdown. Todo texto do terminal é escapado
  (cada pontuação ASCII ganha `\`); só URL `http(s)` vira autolink, que passa
  pela política central de links. Ênfase só quando os delimitadores fecham
  pelas regras de flanco do CommonMark.
- `terminal-reading.ts`: monta a Leitura e guarda as falas por chave de texto e
  estilo (no stream, só a fala que mudou é remontada).

O store expõe `getReadingSource` (buffer e largura) e `subscribeOutput` (no
máximo uma vez por quadro, via `onWriteParsed`; o snapshot continua mudando só
na troca de atividade). `useTerminalReading` relê com intervalo mínimo (250 ms
na gaveta, 1 s no cartão) e só enquanto a Leitura aparece. O painel
(`TerminalReadingPanel`) fica por cima do xterm, do mesmo tamanho: o PTY não é
redimensionado; o xterm fica `inert` e `aria-hidden` enquanto a Leitura
aparece. A prévia do cartão (`TerminalReadingPreview`) desenha os blocos como
texto com estilo, sem `MarkdownContent`, porque fica dentro do botão do cartão.
A escolha é do bloco (`readingMode`, persistido; ausente é o Terminal).

Testes: snapshot do Markdown e do HTML de cada gravação; o texto renderizado
igual ao da tela em todo ponto do stream; leitor incremental igual ao novo;
fuzz de bytes quaisquer; propriedades do escape; sessão F do smoke, com o PTY
roteirizado tocando as gravações (`__felixo_smoke_gravacao_<nome>__`). As
gravações saem de `scripts/record-terminal-fixture.cjs`, que roda a CLI real
num PTY, anonimiza e se recusa a salvar segredo, plano da conta ou regra de
configuração. Com `--synthetic` (Claude, Codex e Gemini) a CLI usa uma chave
falsa contra um `scripts/fake-*-backend.cjs`, numa pasta própria: sem conta nem
uso, só o texto do modelo é inventado, e a fixture sai com `synthetic: true`. O
`/status` do Codex, com os limites, só se grava com conta real. O Claude é
gravado sem as configurações do usuário (`--setting-sources project,local`): ao
abrir, ele imprime avisos sobre as regras de permissão delas.

O que o Claude anuncia por OSC 7501 (trabalhando, permissão, pergunta, repouso)
está em `claude-estado.json`, gravado com `--synthetic`: a CLI real, com chave
falsa, contra `scripts/fake-anthropic-backend.cjs`, sem conta nem uso; só o texto
do modelo é inventado. O passo F8 do smoke toca essa gravação e confere o selo do
cartão e a pílula de aprovações.

Com o turno encerrado e só shells ou monitores em segundo plano, o Claude
segue anunciando `working` com a mensagem `2 shells still running` (ou
`1 monitor still running`) até o último processo acabar; o selo trata esse
anúncio como `done`, porque um `npm run dev` o prenderia em "trabalhando" para
sempre. Agente ou workflow em segundo plano continua como trabalho. Medido em
22/12/2026 no Claude Code 2.1.355, contra um backend local.

No Windows a ConPTY do sistema não serve para isso: ela responde sozinha o `CSI c`
que fecha a sondagem e descarta todo OSC escrito na entrada, e o Claude Code
registra `programStatus=no` (medido em 22/12/2026, Windows 11 26300). Por isso os
terminais do Claude abrem com a `conpty.dll` do node-pty (`useConptyDll`, ver
[Canvas e terminais](#canvas-e-terminais)), a mesma com que o cenário `estado`
grava.

Medido num i5-6200U (2 núcleos), com a máquina em carga alta: num histórico de
2.000 linhas, a releitura incremental e a montagem custam ~14 ms por redesenho
(eram ~52 ms antes do cache das falas). `FELIXO_READING_PERF=1` roda a medição
(`terminal-reading.perf.test.ts`); ela não é portão de CI.

### Busca no terminal

`terminal/terminal-search.ts` procura no buffer ativo do xterm. É própria, sem o
`@xterm/addon-search`: não pede dependência nova, e a barra da gaveta
(`TerminalSearchBar`) e a Busca do canvas (`TerminalOutputHits`) leem o buffer
do mesmo jeito. A linha que a largura quebrou conta como uma só; o teto é de
1.000 ocorrências, as mais recentes, porque cada uma vira uma decoração
(`registerDecoration`, que pede `allowProposedApi`). Fechar a barra limpa a
seleção: com ela de pé, o `Ctrl+C` copiaria em vez de interromper o agente. A
Busca do canvas varre um terminal por tarefa do navegador e não grava trecho
nenhum.

### Geometria segura e acessibilidade das superfícies

`CanvasView` mantém o React Flow em uma área full-bleed para preservar pan e
zoom, mas todas as ações que escolhem uma posição usam
`canvas-interaction-geometry.ts`. O módulo traduz a ocupação publicada por
`CanvasSurfacesProvider` em um retângulo de tela que desconta topbar, sidebar,
painel, inspector e statusbar. A gaveta do terminal é irmã flex do container,
portanto seu espaço já saiu do `getBoundingClientRect` e não é descontado de
novo. Criação, foco, abertura de página/tarefa e `fitView`/organização aplicam
essa mesma geometria; o deslocamento do viewport mantém o resultado visível
quando o chrome muda de tamanho.

A gaveta aberta não desliga o culling do React Flow. Todos os blocos só voltam a
ser montados (`node-mount-latch.ts`) quando algo depende disso: um painel sem
sessão (é o cartão que cria o PTY), um bloco de página web no canvas (desmontar
recarrega o webview) ou o foco voltando a um cartão fora da janela, até sair dele.
O cenário `checarTravaDeMontagemSolta` do `canvas-smoke` abre e fecha a gaveta,
tira o foco, aproxima o zoom até um bloco do fixture sair da janela, confere que
ele sai do DOM e volta o zoom pelo mesmo número de passos. A auditoria E2E verifica landmarks, nomes
acessíveis, hit testing, arrasto curto, handles de conexão, `Tab`/`Escape`,
foco do terminal e reidratação sem duplicar nós, edges ou sessões. O cenário
usa `MockTerminalSessionStore`, ativado só no DevTools isolado por
`FELIXO_DEVTOOLS_MOCK_PTY=1`; nenhum shell ou CLI de fornecedor é iniciado.

Os tipos `drawing` e `excalidrawDrawing`, já expostos pelo renderer, também
fazem parte do contrato persistido. A migration 013 amplia o `CHECK` de
`canvas_nodes` e o teste de reabertura do banco prova que esses nós sobrevivem
ao restart.

O tipo `diagram` (migration 032) desenha a arquitetura de um projeto a partir de
um texto em DSL, ASCII ou JSON. Os três leitores terminam no mesmo modelo
(`src/features/canvas/diagrama/modelo.ts`), e o ELK (`elkjs`, usado sem alteração)
dá as posições. Leitura e layout rodam em `diagrama.worker.ts`, que abre o worker
do próprio ELK (1,6 MB): os dois só são baixados quando há um diagrama na tela,
saem da memória depois de 60 s sem uso e são encerrados se um desenho passar de
20 s, porque o texto vem de agente ou de arquivo de terceiros. O desenho é SVG
próprio, com as caixas em `foreignObject`: um React Flow dentro do React Flow do
canvas disputaria arrasto, zoom e rolagem. Tudo entra como texto do React, nunca
como HTML. O texto fica em `data.text`; ligado a um arquivo, o arquivo é a fonte
(`useFileNodeDocument`, o mesmo do bloco Arquivo) e `data.text` guarda a última
cópia, que é o que a exportação e o `felixo canvas ler` entregam.

A remoção de um nó é também uma fronteira de ciclo de vida. `CanvasView` passa
as mudanças do React Flow por `releaseRemovedCanvasNodes`: ids de terminal são
liberados no `TerminalSessionStore` e todos os ids removidos seguem para a
persistência, com deduplicação para operações em lote. Isso cobre seleção,
teclado e `deleteElements`, além do botão próprio do terminal, sem carregar o
runtime lazy para nós que não possuem PTY. O `DeferredTerminalSessionStore`
invalida `ensure` enfileirado durante um `clear`, para que um mount atrasado não
recrie uma sessão depois de o canvas ter sido limpo.

A investigação de degradação no Linux reproduziu o custo esperado de muitos
buffers xterm e encontrou esse caminho de remoção que podia deixar PTY, xterm,
listeners e timers vivos. A matriz e os limites de interpretação estão
registrados em [`app/benchmarks/README.md`](../../app/benchmarks/README.md); a
bancada de xterm usa `performance.memory` antes/depois de GC e não substitui
snapshot DevTools de uma sessão real com webviews e providers.

### Bundle e carregamento sob demanda

O renderer de produção é carregado em camadas para que a tela inicial do
canvas não pague pelo chat legado, pelas ferramentas raras ou pelos runtimes
que ainda não podem ser usados:

- `App` mantém `CanvasView` e `ChatWorkspace` como fronteiras `React.lazy`; o
  canvas é o primeiro caminho e o chat só é carregado quando escolhido.
- `CanvasToolPanels` usa um loader por ferramenta. Busca, projetos, notas,
  modelos, prompts, skills, Git, Fetch All, Tarefas Notion, Limites e uso,
  Orquestrador, QA e Configurações ficam em chunks sob demanda, cada um com
  estado de loading e erro recuperável. Foco ou ponteiro preaquece somente a
  opção apontada.
- `DeferredTerminalSessionStore` mantém o contrato síncrono usado pelos nós,
  mas importa `TerminalSessionStore` apenas quando existe uma sessão PTY para
  iniciar/anexar. O runtime xterm/node-pty não entra no canvas vazio.
- `DeferredMarkdownContent` deixa `MarkdownContent` (incluindo os realces de
  sintaxe) para o primeiro preview de nota, arquivo ou mensagem. A
  sanitização e as regras de URL permanecem no módulo original; a divisão não
  altera a fronteira de segurança.

O Vite usa `base: './'`: o app instalado abre o build por `app://felixo/` (ver
"Protocolo app:// do renderer") e os benchmarks ainda por `file://`, e o
caminho relativo funciona nos dois. Depois de gravar, o plugin
`felixo-clean-build-output` deixa no `dist` só o que o bundle emitiu e o que
veio da `public`. O `emptyOutDir` do Vite não basta: no Node 25, o
`fs.rmSync` dele não apaga em caminho com acento (ver o GUIA-DESENVOLVEDOR). O benchmark `npm run benchmark:bundle:check` abre o artefato
real em novas janelas com `userData` temporário, mede startup/menu, registra
bytes crus e gzip, confirma o `import()` do Fetch All e verifica todas as
referências relativas de JS/CSS. O mesmo check roda depois do build no CI dos
três sistemas. A compilação de 01/09/2026 gerou entry de 191,73 KiB cru
(60,37 KiB gzip), 41 assets JavaScript e nenhum aviso de chunk acima de
500 kB; os chunks grandes de PTY e Markdown permanecem isolados até serem
necessários.

### Instalador NSIS do Windows: ganchos próprios

`build.nsis.include` aponta para `app/installer/instalador.nsh`. O arquivo entra
no cabeçalho do instalador e do desinstalador, antes dos templates do
electron-builder. Existe por um defeito medido em 07/10/2026: a instalação
silenciosa (`/S`) por cima de uma instalação registrada em pasta 8.3
(`C:\Users\RUNNER~1\...`), com o app aberto e o chamador sem elevação, travava
para sempre.

- **Causa.** A checagem padrão de app aberto compara `Win32_Process.Path`, que
  vem com caminho longo, com `$INSTDIR`, que é curto, e não vê o app. O
  desinstalador antigo falha com os arquivos em uso. O `handleUninstallResult`
  padrão então mostra um `MessageBox` sem `/SD`, invisível em `/S`, num processo
  elevado que o chamador não consegue matar.
- **`customCheckAppRunning`.** Roda a MESMA `_CHECK_APP_RUNNING` do
  electron-builder, uma vez só, num laço por três pastas: o destino e o
  `InstallLocation` de HKCU e de HKLM. Cada uma é convertida para o caminho longo
  (`GetLongPathNameW`). Com `/D=` para outra pasta, só assim o app que roda da
  pasta antiga é fechado antes do desinstalador antigo, que já foi distribuído e
  não muda. O desinstalador novo só olha a própria pasta.
- **`customUnInstallCheck`/`customUnInstallCheckCurrentUser`.** São iguais ao
  padrão, com `/SD IDOK` no `MessageBox`: em `/S`, a falha vira código de saída 2.
- **`customPageAfterChangeDir` (pasta escolhida fica onde está).** Na página de
  instalação, o assistente do electron-builder acrescenta `\Felixo AI Core` ao
  destino sem esse nome. Acontecia no "reiniciar para atualizar" de quem instalou
  com `/S /D=` noutra pasta: o app mudava de lugar, e o ícone fixado e o "iniciar
  com o Windows" ficavam no caminho antigo. O gancho troca o `PRE` dessa página e
  só chama o do electron-builder quando o destino não é a pasta registrada com o
  app dentro. A atualização em `/S` não passa por páginas e nunca teve a subpasta.
- **`customInstall` (saída de %TEMP%).** Um release smoke antigo instalava com
  `/S /D=%TEMP%\felixo-release-smoke-*`, e o atualizador reinstala sempre em
  `InstallLocation`: a pasta errada se mantinha a cada versão. No fim da seção,
  com a pasta antiga já atualizada e registrada, o instalador copia o app para a
  pasta padrão do mesmo tipo de instalação (`Arquivos de Programas` ou
  `%LOCALAPPDATA%\Programs`) e troca registro, atalhos e associações. Só vale se
  a instalação anterior já era aquela pasta e ela fica em `$TEMP` ou em
  `\AppData\Local\Temp\` (elevado por outra conta, `$TEMP` é de quem elevou). Se
  a cópia falhar, a antiga segue registrada e a próxima atualização tenta de novo.
- **A outra metade, no app (`electron/core/mudanca-de-pasta.cjs`).** O instalador
  não apaga a pasta antiga: deixa `instalacao-nova.txt` nela e
  `instalacao-anterior.txt` na nova. Quem abre a antiga é levado para a nova. A
  nova, com a janela carregada, corrige o "iniciar com o Windows" e os ícones
  fixados da pessoa e só então apaga a antiga, começando pelo exe, que o Windows
  não deixa apagar enquanto roda. O resto que guarda o caminho do app se refaz na
  abertura: `bin\felixo.cmd`, os atalhos `node`/`npm` das CLIs e o comando dos
  MCPs npm do catálogo.
- **Armadilhas do build.** O electron-builder compila com `-WX`. Definir
  `customCheckAppRunning` desliga o `!include "getProcessInfo.nsh"` e o `Var pid`
  dos templates (o arquivo os repõe). Inserir a checagem padrão duas vezes na
  mesma seção duplica os rótulos dela, daí o laço.
- **Prova e gate.** `app/scripts/windows/reproduzir-nsis-app-aberto.ps1`
  reproduz os cenários num runner descartável. O I usa `/D=` e o L não; nos dois,
  a instalação é para todos, em 8.3, com o app aberto e o chamador limitado por
  uma tarefa agendada `RunLevel Limited`. Antes da correção os dois ficavam
  presos 180 s (runs 37591182111 e 37624204763). Depois, terminaram com exit 0
  em 38 s e 43 s (run 37625032022). O `release.yml` roda I e L com `-Verificar`
  no Windows, depois do smoke do canvas no pacote. Para abrir o app, o roteiro
  espera o primeiro processo por até 90 s e exige que ele continue aberto 20 s
  depois; se não, o log do app entra no relatório do cenário. O workflow manual
  `reproduzir-nsis-app-aberto.yml` constrói o instalador de um commit e roda os
  mesmos cenários, mais a saída de %TEMP% (M a S) e a pasta escolhida pelo botão
  de reiniciar (T) por cima da v0.1.689, com um
  controle negativo.
- **Fora do escopo, documentado.** Um usuário sem admin rodando `/S` sobre uma
  instalação para todos para no pedido de elevação do Windows (UAC). Isso é do
  sistema; o guia do usuário orienta a rodar elevado ou instalar por usuário.

### npm-runtime do instalador

Como o app instalado precisa instalar CLIs sem depender de Node/npm do usuário,
o `beforePack` copia `app/node_modules/npm` para o recurso externo
`resources/npm-runtime/npm`. A cópia preserva `bin/npm-cli.js`, `lib`,
`package.json`, dependências de produção e os arquivos Python/auxiliares do
`node-gyp`; comandos npm são carregados dinamicamente e não permitem uma lista
manual frágil de módulos.

A política remove somente documentação, source maps e diretórios reconhecidos
como não runtime (`test`, `tests`, `__tests__`, `example(s)`, `fixture(s)`,
`benchmark(s)`, `coverage`, `.github`, snapshots e `.nyc_output`), além dos
atalhos de `node_modules/.bin`: o app não os usa, e a cópia os transformava em
links absolutos para a máquina que montou a release. O release smoke reprova
qualquer atalho do pacote que aponte para fora dele ou para nada. O benchmark
`npm run benchmark:npm-runtime:check` compara essa política à cópia anterior,
mede tamanho descompactado e `tar.gz`, startup, primeira instalação e
atualização, e exercita a mesma árvore com Electron em um prefixo/cache
descartáveis offline. O smoke instala uma fixture com lifecycle, verifica
PATH, shims, permissões e persistência; o release smoke também registra o
tamanho do runtime que realmente entrou no artefato e seus tempos de npm.

O check roda nos três SOs no CI. A poda só é aceita quando reduz o artefato e
mantém instalação/atualização, comportamento offline, permissões e prefixo;
não há remoção baseada em adivinhar quais módulos JavaScript o npm poderá
carregar futuramente. Depois do empacotamento, `package-inventory.cjs` registra
o hash e os pacotes do `app.asar`, mede os recursos desempacotados e comprova a
presença do `resources/npm-runtime/npm` com seu manifesto e tamanho.

### Avaliação de gerenciadores alternativos

O launcher instala CLIs em `userData/clis` sem exigir Node/npm do usuário. Por
isso, substituir npm não é uma troca de dependência isolada: o novo gerenciador
teria de reproduzir prefixo privado, binários no PATH, shims `node`, atualização,
permissões, isolamento por perfil, modo offline e comportamento de CLIs com
dependências nativas em Linux, Windows e macOS.

`scripts/package-manager-alternatives-performance.cjs` deixa essa hipótese
reproduzível sem mudar a produção. Ele reaproveita o smoke do npm-runtime e
mede pnpm, Yarn Classic e Yarn moderno após bootstrap controlado por Corepack.
pnpm é exercitado com `global-dir` + `PNPM_HOME/bin`; Yarn Classic com
`global-folder` + `prefix/bin`; Yarn moderno somente prova a ausência do
comando global npm-style. O fixture é local e offline, e as alternativas usam
`--ignore-scripts`; CLIs oficiais reais e scripts nativos são um gate separado.

O resultado Linux de 03/09/2026 foi: npm 11.19.1 com 8,41 MiB descompactado,
startup p50 de 2.093 ms e primeira CLI p50 de 2.857 ms; pnpm 11.25.0 com
19,36 MiB, startup de 4.317 ms e primeira CLI de 11.678 ms; Yarn Classic
1.22.22 com 5,09 MiB, startup de 1.464 ms e primeira CLI de 5.283 ms. Yarn
moderno 4.10.3 não ofereceu global install; Corepack 0.34.6 precisou de
bootstrap frio de até 8.203 ms e cache/versionamento próprio. A recomendação
é manter o npm-runtime até que versões/hash, cache offline, scripts nativos,
matriz dos três SOs e smoke no instalador real sejam validados. O CI publica
um JSON da comparação por runner.

### Renderização segura de Markdown

`MarkdownContent` recebe texto de agentes, arquivos, histórico e saídas com
formato de terminal como conteúdo não confiável. Antes do parser, o módulo
remove sequências ANSI, normaliza quebras e limita o texto a 200.000
caracteres. O pipeline mantém `remark-gfm` e os elementos visuais necessários,
mas executa `rehypeRaw` seguido de um schema explícito do `rehype-sanitize`:
HTML ativo, embeds, SVG, mídia, CSS remoto e atributos de evento não chegam ao
DOM. A transformação final de URLs repete a decisão no boundary do React:
links ficam em `http:`, `https:`, `mailto:` ou âncoras; imagens remotas são
bloqueadas e viram texto alternativo; `data:` só aceita imagens raster base64
de até 2 MiB.

Uma referência relativa de imagem só vira a rota `app://felixo/__imagem-local`
quando o componente recebeu o `baseDir` derivado de um arquivo já autorizado. O
processo principal só serve a imagem depois de conferir que o caminho pedido e o
caminho real dela cabem no mesmo projeto registrado ou na mesma pasta de um
arquivo escolhido no seletor (`authorizeImageNear`). Caminhos absolutos e esquemas (`file:`, `app:`,
`javascript:`, desconhecidos) escritos no Markdown são recusados. A suíte testa o renderer estaticamente; a
validação de execução em Electron deve ser registrada separadamente quando
houver uma sessão gráfica disponível.

### Agente isolado numa worktree

O app cria a worktree e abre a CLI dentro dela; o `--worktree` das CLIs não é
usado, porque cada uma guarda num lugar diferente e a descoberta da conversa
procura pela pasta do bloco.

- `electron/services/git-worktree-service.cjs` é o único que cria, junta e apaga.
  Usa o `runGit` do `git-service.cjs`, cuja lista fechada só aceita branch
  `felixo/…` e pasta dentro de `<repositório>.wt/`. O pedido da interface é
  conferido de novo (pasta irmã do repositório, registrada em
  `git worktree list`) antes de qualquer apagamento, e o descarte recusa pasta
  com terminal vivo, mesmo com `force`.
- O bloco guarda `data.worktree` (`repoRoot`, `path`, `branch`, `baseBranch`).
  Ela vale só enquanto `cwd === worktree.path` (`services/worktree.ts`); é isso
  que o agrupamento, o contexto inicial e a passagem de responsabilidade leem.
- `worktreeRemoved` não é gravado: a faixa do cartão pergunta ao disco, e o bloco
  restaurado só sobe depois da resposta. Pasta removida vira o motivo de
  retomada `worktree-removed`.

### Links externos: uma política e um portão

Todo link que pode sair do app passa pela mesma decisão, `classifyExternalUrl`.
Isso vale para:

- texto que parece URL e hyperlink OSC 8 no terminal;
- Markdown de agente ou de arquivo;
- links dos painéis;
- popup de página no bloco "Página Web";
- pedido `abrir-pagina` de agente.

A allowlist vive num único JSON de fronteira,
`electron/services/external-url-policy.json`, com `http:`, `https:` e
`mailto:`, cada um com justificativa escrita. Página web (`http:`/`https:`) é o
subconjunto aceito pelo terminal, pelo bloco "Página Web" e pelos pedidos de
agente. O `mailto:` só leva `to`, `cc`, `bcc`, `subject` e `body`, porque
clientes de e-mail já anexaram arquivo local por `attach=`. Um teste falha se
a lista ganhar um esquema sem justificativa.

A decisão existe duas vezes, de propósito:

- `src/features/shared/external-url-policy.ts` decide, no renderer, o que vira
  link clicável;
- `electron/services/external-url-policy.cjs` decide, no processo principal, o
  que abre.

O renderer não é o portão: qualquer conteúdo que chegue a ele consegue pedir um
`window.open`. As duas implementações rodam a mesma tabela de casos
(`external-url-policy.cases.json`). Um teste diferencial compara as duas em
20.000 entradas aleatórias com controles, invisíveis, entidades e esquemas
disfarçados.

Esses testes rodam em Node, e o parser de URL do Chromium não é o mesmo. Por
isso `scripts/external-url-policy-chromium.test.cjs` sobe o Electron do projeto
sem janela, roda a tabela numa página e faz fuzz de rótulos `xn--` contra o
`.cjs` no Node do próprio Electron: nada que o renderer aprova pode ser recusado
pelo processo principal, e IDN legítimo passa nos dois. O contrário é aceito,
porque falha fechada: num Punycode não canônico (`xn---sor.com`), o main aceita
e o renderer não mostra o link. Host com um caractere tão novo que o Node do Electron
nem sabe codificar é a única exceção: o main recusa e a tela avisa (7 em 60.000 entradas).
No Linux sem `$DISPLAY` o teste é pulado.

A política recusa:

- controles C0/C1 e separadores de linha;
- caracteres invisíveis e de direção, por propriedade Unicode
  (`Default_Ignorable_Code_Point` e `Cf`), crus ou percent-codificados no
  host: o IDNA apagaria um `U+200B` e abriria outro domínio. No Markdown, que
  codifica a URL antes da política, um plugin remark recusa o link ainda cru;
- espaço interno;
- falta de esquema, ou esquema fora da lista;
- URL que o parser não aceita;
- falta de host (web) ou de destinatário (mailto);
- usuário ou senha no endereço: `https://google.com@evil.example` diz um
  domínio e abre outro, e uma senha iria em texto claro para o histórico do
  navegador;
- `mailto:` com fragmento: `#&attach=…` ficaria fora da checagem de campos;
- mais de 8.192 caracteres, na entrada ou no `href` serializado (cada
  ideograma vira `%XX%XX%XX`).

O que é aprovado sai na serialização do parser (`URL.href`), então o opener
recebe exatamente o que foi validado: IP decimal vira o IP canônico e IDN vira
punycode.

Portões do processo principal:

- `external-links.cjs` é o único caminho até `shell.openExternal`. A recusa
  registra só esquema e host (`describeExternalUrlForLog`), porque caminho,
  query e userinfo podem carregar token; a falha do sistema ao entregar o
  endereço segue a mesma regra no log. O handler de `window.open` da janela
  (`createExternalWindowOpenHandler`) responde `deny` na hora e, se a
  abertura rejeitar, avisa a própria janela (`external-links:open-failed`)
  para ela mostrar o aviso com "Copiar link".
  - No Linux, o `shell.openExternal` do Electron chama o `xdg-open` e resolve
    sem esperar a saída dele (`platform_util_linux.cc`: "Don't wait for exit").
    Medido no Electron 41.10.7: com o `xdg-open` saindo com 3 (sem navegador)
    ou ausente, a promessa resolve em milissegundos. Por isso, no Linux, o app
    roda o `xdg-open` ele mesmo (`linux-xdg-open.cjs`), como o Electron: o
    endereço vai como argumento único, sem shell, com `MM_NOTTTY=1`. A
    diferença é esperar 3 s: saída com erro (ou `xdg-open` inexistente) é
    falha; saída 0 ou processo vivo (o navegador em primeiro plano, no modo
    genérico) é sucesso. O processo nasce destacado e solto do app. No macOS
    e no Windows, o shell do Electron já rejeita, e fica como está.
  - Só na instância de automação que pediu (`FELIXO_DEVTOOLS_SHELL_OPEN=falha`,
    mesma guarda da CLI roteirizada), `devtools-shell-open-guard.cjs` troca o
    shell por um que sempre falha: o da janela (menu, botão da Página Web,
    navegação) e o do cartão de pedido de agente. A sessão D do smoke prova o
    aviso assim, sem abrir navegador nenhum. O mesmo substituto falha o
    `openPath` do **Abrir no sistema** do bloco de imagem; e
    `FELIXO_DEVTOOLS_SAVE_FILE` (`devtools-save-file-guard.cjs`) põe o arquivo
    combinado no lugar dos diálogos de salvar e de abrir (sessão K).
  - O caminho inteiro no **app empacotado** (gesto, menu, main, `shell`,
    sistema e navegador) tem uma validação à parte,
    `scripts/packaged-links-check.cjs`. Ela instala o artefato, dirige o
    binário por `felixo devtools launch --packaged` e conta, num servidor em
    127.0.0.1, os pedidos que o navegador faz: cada endereço tem de chegar uma
    vez e inteiro (porta, consulta, Unicode, pontuação em volta, pedaços de
    shell que não podem executar). O recusado não pode chegar, e o terminal
    tem de seguir respondendo. Não roda no release: é para repetir à mão ou num
    workflow temporário. No Linux, `--navegador curl` troca o `xdg-open` por um
    que faz o pedido com `curl`, e `--navegador ausente` por um que falha.
- `navigation-guard.cjs`:
  - a janela principal nega `will-navigate`/`will-redirect` para fora do
    próprio documento, porque o preload exporia a API do app a qualquer página
    carregada ali. O `will-redirect` só vale para o frame principal: o destino
    de um subframe (embeds do Excalidraw) é do `frame-src`;
  - todo `<webview>` anexado perde preload e Node e só nasce em página web
    (`will-attach-webview`), não importa o que o atributo `webpreferences`
    peça.
- `webview-lifecycle.cjs`: popup e `target=_blank` dentro do bloco só abrem
  página web. O `loadURL` feito pelo main não passa pelo filtro que o Chromium
  aplica à navegação do próprio site.
  - **Limite:** no máximo 2 popups abertos ao mesmo tempo por bloco (`createPopupTracker`), contando os que um popup abre. O excedente é negado, e o bloco recebe `webview-popups:blocked`.
  - **Órfãos:** o webview destruído fecha os popups dele.
  - **Título:** o da janela do popup é o site atual (`popupWindowTitle`), e a página não o troca sozinha.
  - **Sem `parent` nem `modal`:** o handshake de login (`postMessage` para quem abriu) segue igual.
- `session-security.cjs`: o Chromium pede a permissão `openExternal` quando uma
  página navega para `vscode:`, `ms-msdt:` e afins. Em toda sessão, inclusive
  nas partições dos perfis, essa permissão passa pela mesma política. As outras
  permissões dependem da sessão, lida pelo `storagePath`:
  - **Sessão do app** (padrão): concede, como antes (ditado, clipboard).
  - **Partição de um perfil** do navegador interno: o `webview-site-permissions.cjs` pergunta numa faixa do bloco e lembra a resposta por perfil e origem (migração 023). O `setPermissionCheckHandler` responde "concedido" só com decisão gravada.
    - **Sem decisão, a página lê "perguntar":** o Electron só sabe "concedido" ou "negado", e o site que olha antes de pedir (`if (Notification.permission !== 'denied')`) nunca pedia. O `webview-preload.cjs` troca, só nesse caso, o `Notification.permission` por `default` e o `permissions.query` por `prompt` (notificações, câmera, microfone, localização e ler a área de transferência). `clipboard-write` fica como está: com "negado" as páginas copiam por `execCommand`, sem faixa. Vale para a página do bloco; iframes e popups seguem lendo "negado".
    - **Tela cheia negada (limite do Chromium):** o Electron não avisa a página da recusa. O `requestFullscreen` fica pendente, a página segue funcionando e o botão de tela cheia só volta a responder depois de recarregar, mesmo com a decisão já revogada.
  - **Outra sessão:** nega.
- `download-guard.cjs`: o `will-download` de toda sessão endurecida (o app e as partições) passa pelo `handleDownload`:
  - o arquivo baixa numa pasta temporária (`<temp>/felixo-downloads`), sem pausa, porque um `blob:` não retoma;
  - programa ou script (`classifyDownload`: extensão; MIME só sem extensão) pergunta antes, com a origem, e o padrão é Cancelar;
  - o diálogo de salvar começa em Downloads, e o arquivo só vai para o destino no fim; recusar ou cancelar apaga o temporário;
  - o QA Logger registra `scope: download` com origem (esquema + host; num `blob:`, a origem de dentro), nome, tamanho e resultado, nunca a query;
  - os diálogos são assíncronos e não travam o processo principal; o app não conta com o diálogo implícito do Electron;
  - só na instância de automação, `FELIXO_DEVTOOLS_DOWNLOAD_DIR` (e `FELIXO_DEVTOOLS_DOWNLOAD_CONFIRM=sim`) respondem os diálogos sem abrir janela. Na janela do app, o Playwright do `felixo devtools` desvia os downloads dela; o webview dos blocos não é afetado.
- Exportar a conversa no desktop não é download: vai pelo `files:save-text` com `inDownloads`, para o diálogo começar em Downloads (só com o nome do arquivo, o Windows e o macOS abrem em Documentos, medido no app publicado). As outras exportações deixam o sistema escolher a pasta.

#### Escolha de destino: nenhum link abre direto

Todo link que vem de conteúdo pergunta antes de abrir. Vale para a saída do
terminal, o Markdown (notas, arquivos, chat, painel do Notion) e os links
dentro de uma "Página Web". O gesto abre um menu único, que mostra o destino e
oferece três escolhas: **Abrir no navegador**, **Abrir como Página Web** e
**Copiar link**. O gesto varia por superfície:

- Ctrl/Cmd+clique, toque, clique direito ou tecla de menu no terminal;
- clique, Enter ou clique direito no Markdown;
- clique direito num link da "Página Web".

Nenhuma preferência de destino fica guardada.

Peças, quase todas em `src/features/shared/links/`:

- `link-destination.ts` (puro) traduz a decisão da política:
  - para onde o link vai: host em punycode, ou os destinatários do e-mail,
    incluindo to/cc/bcc da query, lidos à mão porque `URLSearchParams` troca
    `+` por espaço;
  - quais escolhas cabem;
  - na recusa, o motivo em português comum.

  O título é encurtado **no meio** (`shortenAddress`): num host como
  `login.banco.com.aaa….evil.example`, o fim é o domínio de verdade. O texto
  recusado aparece com os invisíveis à mostra (`⟨U+200B⟩`). `runLinkChoice`
  classifica de novo antes de agir, e "Copiar" só conhece a área de
  transferência.
- `link-chooser-store.ts` guarda o pedido fora do React, porque o terminal é
  um store imperativo. O pedido é uma cópia do link no instante do gesto: se a
  saída rolar ou uma resposta em streaming reescrever o texto, o menu continua
  mostrando e abrindo o mesmo endereço. O canvas registra ali o criador de
  bloco Página Web, que devolve `{ id, cameraSettled }`. Sem canvas montado
  (tela do chat), o menu não oferece essa escolha.
- `LinkChooserHost.tsx`, montado uma vez no `App`, desenha o menu:
  - `role=menu` e cada `menuitem` com `aria-describedby` no resumo do destino
    (o NVDA não lê a descrição do menu ao cair numa escolha), setas,
    Home/End, Enter/Espaço, Esc e Tab. Enter ou Espaço repetidos pela tecla
    segurada não escolhem nada. O container tem `tabIndex=-1`, então clicar no
    resumo não solta o teclado para o que está atrás;
  - fecha com clique fora, roda, redimensionamento, perda de foco da janela ou
    foco levado a outro elemento (um diálogo que abre por cima). Na roda e no
    redimensionamento, o foco volta a quem abriu;
  - a escolha devolve o foco a quem abriu (a entrada do xterm, o link, o
    webview), com `preventScroll`: focar um elemento só em parte visível
    rolava o container do React Flow e tirava o canvas inteiro do lugar. Com "Abrir como Página Web", o foco só vai ao bloco novo depois
    que a câmera chega (`afterCamera`). O React Flow desenha o nó ainda sem
    medida e o desmonta quando o mede fora da tela, então focar antes jogaria
    o foco no `body`;
  - a região `status` anuncia "Link copiado" a cada cópia: fica vazia por 200 ms
    antes de receber o texto, senão o NVDA não anuncia a segunda cópia seguida;
  - o aviso de link que não abriu (`role=alert`, com "Copiar link" e fechar).
    O processo principal manda `{ url, kind, reason? }` pelo canal
    `external-links:open-failed` quando o `openExternalUrl` rejeita: `falhou`
    é o sistema (sem navegador padrão, handler quebrado) e `recusado` é a
    política do main. O texto sai de `link-open-failure.ts` (puro), e o motivo
    da recusa vem da política do renderer. O aviso não pega o foco, leva as
    duas marcas de `floating-layer.ts` e fica até copiar, fechar ou um aviso
    novo tomar o lugar.
- `shared/focus/floating-layer.ts` define duas marcas.
  - `data-felixo-floating-layer` está no menu e no cartão de pedido. Clicar
    ali não é "clicar fora" da gaveta do terminal: sem ela, "Copiar link" ou
    "Recusar" fechavam a gaveta com o agente.
  - `data-felixo-focus-transient` está só no menu. O `useFocusRestore` não
    troca o dono do foco por um item que some no blur da janela.

  Um teste estático trava as duas marcas no JSX.

Esquemas aceitos por origem: o terminal só aceita página web. O Markdown e os
links de dentro da "Página Web" aceitam também `mailto:`, que abre como "Abrir
no app de e-mail". Na página, o clique simples num `mailto:` já abre o app de
e-mail pela permissão `openExternal` da partição, e o menu diz o mesmo.

Um link recusado nunca some: o menu diz o motivo e oferece só "Copiar link".
No Markdown, o rótulo vira texto com o motivo na dica, e um botão pequeno ao
lado abre o menu. Um botão que embrulhasse os filhos poria o "copiar" de um
bloco de código dentro de outro botão.

A exceção é o destino com caracteres invisíveis, que vira só texto, sem botão:
o plugin remark o recusa ainda cru, e mostrar o endereço seria o disfarce.

Um destino escrito que a política aprova, mas que o `rehype-sanitize` apagou
(ele diferencia caixa: `HTTPS://`), volta a ser link pela forma serializada da
política. No `<a>` aprovado, o clique num controle de dentro do link (o
"copiar" de um bloco de código) é do controle, não pede o menu.

Os botões do app que já dizem o destino ("Abrir no Notion", "Abrir esta página
no navegador" no bloco) não perguntam. A escolha já está no rótulo.

No terminal, os dois caminhos de link (WebLinksAddon e OSC 8) usam o mesmo
`linkHandler`. Um clique simples de mouse continua sendo do terminal (foco,
seleção, mouse das CLIs de tela cheia). Ctrl/Cmd+arrastar é seleção, não
pedido. As regras de gesto e plataforma:

- **CLI com o mouse ligado.** Sobre um link da web, o botão principal não é
  repassado à CLI, nem no clique simples: o Claude Code e o Codex abrem o link
  sozinhos ao recebê-lo, sem o menu (visto no app publicado, com as CLIs reais;
  no Codex bastava o clique simples). O `mouseup` retido pede o menu direto,
  porque o xterm não chega a ver o gesto. Fora de um link, a CLI recebe tudo.
- **Toque.** Vale como gesto porque um dedo não tem Ctrl: o Chromium marca o
  evento de mouse que vem de toque em `sourceCapabilities.firesTouchEvents`.
  Com o mouse tracking ligado (Claude Code, Codex), o gesto retido leva essa
  marca até o menu; fora de um link, o replay a copia.
- **Ctrl no macOS.** Só Cmd é modificador de link. O Ctrl+clique é o clique
  secundário do sistema: chega como `contextmenu` já no mousedown, e contá-lo
  de novo no mouseup pedia o menu duas vezes. Por isso, com o mouse tracking,
  o Ctrl+clique do macOS também não é retido.
- **Dica.** Mostra o destino real (num OSC 8, o texto exibido pode dizer outra
  coisa) e, na recusa, o motivo.
- **Shift+F10.** Não abre o menu no terminal: o xterm entrega o F10 à CLI.

O que vira link em texto plano é definido por `TERMINAL_URL_REGEX`
(`terminal-url-regex.ts`), a mesma regra no `WebLinksAddon` (como `urlRegex`) e
nas URLs que a TUI de um agente quebrou em várias linhas:

- O esquema não diferencia caixa (`Https://`).
- `( )` e `[ ]` entram só em par, um nível, então a URL da Wikipedia com
  parênteses e um host IPv6 passam inteiros.
- Aspas (ASCII e tipográficas), `<>` e colchetes de qualquer escrita encerram a
  URL. A pontuação que fecha a frase fica fora do link.
- Uma URL com usuário na autoridade, ou com caractere invisível ou de controle,
  não é destacada. O portão a recusaria, e destacar o pedaço antes do
  caractere abriria outro host.

Um teste diferencial roda o addon de verdade sobre 3000 linhas geradas: todo
destaque é aprovado pelo portão. Numa linha de 10 mil caracteres, os padrões
de backtracking medem cerca de 1 ms. O `isUrl` do addon compara o texto com o
host em punycode, então um host IDN não é destacado.

Na "Página Web", o menu nasce do evento `context-menu` do `<webview>`. Os
`params.x/y` já chegam no espaço da janela do app, em DIP: o Electron soma a
posição do webview, o iframe e a escala do canvas. A âncora é o ponto
dividido pelo zoom da janela (`window.felixo.windowZoom.getFactor()`, via
`webFrame`); isso foi medido num experimento isolado no Electron 41.10.7 e é
conferido pelo smoke. Um link `javascript:` chega como `about:blank#blocked` e
não abre o menu. "Abrir como Página Web" a partir de uma Página Web herda o
perfil do bloco de origem.

A barra de endereço da "Página Web" e o formulário "Criar Página Web" usam
`explainUrlInput`, com o mesmo motivo do menu. Antes, um `file:///…` na barra
não fazia nada, e o formulário só dizia "endereço inválido". Na recusa, o foco
fica na barra, para um Backspace apagar texto e não o bloco selecionado
(`deleteKeyCode` do React Flow). O aviso some quando a página navega.

#### Pedido de agente para olhar uma Página Web (captura e DOM)

`felixo browser capture|read|logs|dom <id-do-bloco>` (`dom` = `agent-webpage-structure.cjs`: ate 2000 nos com atributos, classes, estilos e retangulos, JSON em arquivo e arvore resumida; campo sensivel marcado sem nome) (`logs` = `agent-webpage-log.cjs`: console, navegacao e falha de carga por webview, em memoria, ultimas 200, redigidas; rede por `webContents.debugger` (Network do CDP, sem porta; o `webRequest` da sessao e ouvinte unico); `scroll` e `key` sao acoes `pagina-agir` na mesma sessao curta, com lista fechada de teclas e confirmacao de Enter em campo sensivel) registra `pagina-inspecionar`
(`tipo` = `captura` ou `dom`, lista fechada em `normalizarPedido`) e bloqueia
até a pessoa decidir. Nada olha a página sem o clique em **Permitir** no
`AgentWebpageInspectCard`, uma permissão por pedido.

- O guest é rasterizado na escala em que aparece: com o canvas afastado o PNG saía
  ilegível. Antes de uma captura o cartão escala o `<webview>` pelo inverso do zoom
  (`renderAtFullScale`) e desfaz depois; o PNG sai em viewport × `devicePixelRatio`.
  O cartão assina o registro de guests para mostrar o endereço atual.
- O renderer é o único que liga bloco a guest (`webpage-guest-registry`,
  preenchido pelo `WebpageNode`) e manda `{ id, aprovar, idDoElemento, tipo,
  webContentsId }` (`agent-webpage:decide`). O main relê o pedido, confere que
  `idDoElemento` e `tipo` são os que o cartão mostrou e que o webContents é um
  `webview` cujo `hostWebContents` é a janela principal (`guestValido`).
- Captura por `webContents.capturePage()` (PNG em `userData/agent-captures`,
  varrido depois de 24 h). DOM lido por `executeJavaScriptInIsolatedWorld`:
  a página não enxerga o script. Nunca lê `value`; `input[type=password]` entra
  como "sensível", sem nome. Texto, nomes e endereços passam pela redação de
  segredos, e o endereço sai sem query nem hash.
- Não há porta de depuração, cookie, storage nem ação de entrada (clique,
  digitação, rolagem): essas ficam para a task de controle por coordenadas.
- O arquivo do pedido em `agent-requests` guarda quem pediu (`origem`), o
  quê, quando e o resultado: é o registro de auditoria desta fatia.

`felixo browser network <id> [--url=] [--metodo=] [--status=]` é o tipo `rede` da mesma fila e do
mesmo cartão. O `agent-webpage-log.cjs` guarda por webview as últimas 200 requisições (cabeçalhos e corpo
enviado de até 64 KB) e pede o corpo da resposta ao depurador só na hora da leitura, então ele some quando
a página navega. Tudo sai por `network-log-redaction.cjs` (puro): cabeçalho e campo sensível pelo nome,
token pelo formato (`secret-redaction.cjs`), corpo só de JSON ou formulário, redigido inteiro antes do
corte em 20 mil caracteres. O filtro de `--url` olha o endereço já redigido. O resultado vai para
`agent-captures/<id>-rede.json` (varrido depois de 24 h); o pedido gravado fica só com método, status e
endereço. Limites: não alcança iframe de outra origem nem service worker, e segredo opaco em campo de
nome inocente ou no caminho do endereço não tem como ser reconhecido.

#### Clicar e digitar num bloco Página Web (sessão curta)

`felixo browser click <id> <x> <y>` e `felixo browser type <id> "<texto>"`
registram `pagina-agir` (`tipo` = `clicar` ou `digitar`, lista fechada). O
`agent-webpage-act-ipc-handlers.cjs` mantém uma **sessão por bloco, só em
memória**, de 5 minutos: o cartão `AgentWebpageActCard` abre (Permitir por 5
min), o main atende sozinho os pedidos seguintes do bloco e a faixa do
`WebpageNode` (`useWebpageActSession`) mostra o tempo e encerra na hora
(`agent-webpage-act:end-session`). Sessão acabada, guest recarregado ou fechado
volta o pedido ao cartão. Capturar e ler continuam com permissão por pedido.

- Clique: `sendInputEvent` (mouseMove/Down/Up) no webContents validado por
  `guestValido`. Digitação: `insertText` no campo em foco, lido no mundo
  isolado.
- `classificarCampo` (`agent-webpage-field.cjs`) reconhece `input[type=password]`,
  `autocomplete` `cc-*`/`*-password`, nomes comuns de cartão e senha; frame
  interno conta como sensível (não dá para olhar dentro). Campo sensível não
  entra na sessão: o pedido fica pendente com `campoSensivel` e só digita com
  `confirmarCampo`, a cada vez. A leitura do DOM usa o mesmo classificador
  para marcar `sensivel`.
- O texto digitado nunca vai ao cartão (só `caracteres`), ao resultado nem a
  log; `resolver` apaga `texto` do arquivo do pedido no desfecho. Enquanto o
  pedido está pendente o texto está nesse arquivo.

#### Pedido de agente para abrir página

`felixo browser open` não abre nada sozinho, a não ser para o agente que a pessoa liberou. O pedido válido fica pendente na
fila `agent-requests`, e o cartão `AgentBrowserRequestCard` mostra à pessoa:

- de onde o pedido veio;
- o endereço inteiro, numa caixa com rolagem;
- a sugestão do agente (`--embedded`, `--profile`);
- três botões: navegador, Página Web ou recusar.

O cartão é montado no `App`, não no canvas, e aparece também na tela do chat.
Lá o bloco Página Web não tem onde nascer (o canvas está desmontado e ninguém
ouve `agent-browser:open-webpage`), então "Abrir como Página Web" vira "Ir para
o canvas": só troca de tela e não decide, o pedido continua pendente e o canvas
mostra o mesmo cartão completo. Navegador e Recusar valem iguais nas duas telas.
A sessão D do smoke prova o "Ir para o canvas" e o "Recusar" na tela do chat.

Pelo `felixo browser open`, um agente enganado por uma página que leu não abre
nada sozinho: quem abre é a pessoa, no cartão. O cartão não é barreira contra o
shell do agente. A CLI roda como a pessoa, no ambiente gráfico dela, e pode
chamar o abridor do sistema (`xdg-open`, `open`, `start`) diretamente. Isso
segue as permissões da própria CLI.

O renderer manda só o que a pessoa viu: `{ id, destino, url, perfil }`
(`agent-browser:decide`). O main relê o pedido gravado e só executa se ele
ainda for esse:

- mesmo id no nome e no conteúdo do arquivo (`ler` recusa id inseguro e
  conteúdo com outro id, e `lerTodos` descarta arquivo fora do padrão; isso
  vale para todas as intenções da fila);
- a mesma URL serializada;
- o mesmo perfil;
- dentro da validade.

Um arquivo reescrito depois de o cartão aparecer não abre, e o cartão recebe a
lista atual. Outras garantias:

- **Concorrência.** Duas decisões do mesmo pedido ao mesmo tempo abrem uma vez
  só (reserva em memória antes do primeiro `await`).
- **Falha ao abrir.** Se o navegador falha, ou se o perfil sumiu, o pedido não
  é resolvido: o cartão mostra o motivo, e a pessoa escolhe de novo.
- **Quem recusou.** Toda recusa grava `recusadoPor: 'pessoa' | 'app'`.
- **Robustez.** Pedido malformado (url, modo, perfil ou pedidoEm que não são
  texto, ou perfil com modo externo) é recusado pelo app na chegada. Ele nunca
  derruba o registro do main nem o render do cartão, e o log de recusa não
  leva a URL.
- **Custo.** Eventos da pasta viram uma rodada agrupada, com uma varredura, e
  o IPC só sai quando a lista muda.
- **Validade.** Um timer resolve cada pedido vencido (1 h) como expirado, pelo
  app, e o cartão o tira da tela.

O cartão não rouba o foco nem responde a teclas globais, para um Enter
digitado no terminal não confirmar nada. Os botões esperam 600 ms depois que o
pedido mostrado muda, e cliques repetidos (`detail > 1`) são ignorados: um
duplo clique não decide o pedido seguinte.

O resultado gravado diz o destino sugerido (`modoPedido`) e o escolhido
(`modo`). `felixo browser status` mostra quem recusou, o motivo ou a
expiração.

#### CSP do renderer

O build injeta uma `<meta http-equiv="Content-Security-Policy">` no
`dist/index.html`, pelo plugin `felixo-renderer-csp` do `vite.config.ts`. A
política e os `sha256` dos scripts inline vêm de `scripts/renderer-csp.cjs`,
calculados sobre o HTML final. O `generateBundle` confere o arquivo que vai
para o disco, e o build falha se algum script inline ficar sem hash. Sem essa
conferência, o botão "Recarregar interface" do fallback de boot seria
bloqueado em silêncio.

- `script-src 'self'` com hashes, sem `'unsafe-inline'` e sem `'unsafe-eval'`.
- `object-src`, `base-uri` e `form-action` como `'none'`.
- `frame-src` com os hosts dos embeds do Excalidraw (abaixo); é a única
  diretiva com host de rede.
- `connect-src 'self'`: o renderer não fala com a rede, tudo que é remoto
  passa por IPC. Vale para a foto das contas do GitHub:
  `services/github-avatar.cjs` baixa só de `avatars.githubusercontent.com` e
  entrega como `data:`.
- `style-src` precisa de `'unsafe-inline'` por causa do xterm, do Excalidraw e
  do `<style>` do boot.
- Fora o `frame-src`, nenhuma diretiva libera origem de rede. As fontes do desenho do Excalidraw
  saem do próprio build, em `dist/excalidraw-assets/fonts/`, emitidas pelo
  plugin `felixo-excalidraw-fonts` (`scripts/excalidraw-fonts.cjs`). Entram
  todas as famílias, inclusive a Xiaolai (CJK, 12,7 MB do total de 13,1 MB).
  O `main.tsx` define `window.EXCALIDRAW_ASSET_PATH` com a URL absoluta:
  um caminho relativo seria resolvido contra `location.origin`, que sob
  `file://` é `"null"`. Em dev, o servidor do Vite serve as mesmas fontes
  direto do `node_modules`.
- O Excalidraw põe o CDN dele (esm.sh) como última URL de cada fonte. O
  Chromium checa a CSP de cada URL ao criar a `FontFace` e reportava 230
  violações por montagem do desenho, embora a fonte carregasse da URL local.
  Por isso, no build, o plugin tira esse trecho do código do Excalidraw. O
  build falha se ele não aparecer exatamente uma vez, para uma versão nova não
  trazer o CDN de volta em silêncio.
- O export do desenho leva a fonte reduzida aos caracteres usados (subset). A
  redução usa WASM, que a política recusa na thread principal (`script-src`,
  "Skipped glyph subsetting"), então ela depende do worker do Excalidraw, que é
  o próprio chunk do build: tudo o que ele importa precisa rodar sem página.
  O `vite.config.ts` dá um chunk a cada módulo que o worker importa
  (`scripts/excalidraw-worker.cjs`), e o plugin `felixo-excalidraw-worker`
  reprova o build se o worker voltar a carregar código que não é do Excalidraw.
- Os embeds do Excalidraw voltaram (decisão do Felipe em 17/11/2026: a lista
  inteira dele, 14 domínios, inclusive X, Reddit e Gist; antes, desde 29/09, o
  bloco recusava todo embed). O `frame-src` tem só os hosts dos frames
  (www.youtube.com, player.vimeo.com, www.figma.com, link.excalidraw.com,
  gist.github.com, embed.reddit.com, *.simplepdf.eu, stackblitz.com, val.town,
  www.val.town, giphy.com), todos https, e o `script-src` do
  documento principal segue sem host remoto. O `validateEmbeddable` do
  `ExcalidrawCanvas.tsx` é `isExcalidrawEmbedLink` (`excalidraw-embeds.ts`):
  https e um dos 14 domínios, sempre boolean.
- O aviso de link recusado sai em português, sem o pedido de issue no GitHub
  do Excalidraw. A versão 0.18.1 não tem prop nem API de tradução e a chave
  pt-BR vem vazia, então o plugin `felixo-excalidraw-texts`
  (`scripts/excalidraw-texts.cjs`) troca a frase no build, que falha se ela não
  aparecer exatamente uma vez. Em dev o aviso segue em inglês.
- Script de terceiro nunca roda com a origem do app. O Excalidraw monta X,
  Reddit e Gist como `srcdoc` com `<script src>` do site e, em X e Reddit, com
  `allow-same-origin`. Por isso o `renderEmbeddable` não os devolve a ele:
  Reddit e Gist vão para `IsolatedEmbedFrame` (iframe `src` na página de embed
  do próprio site, outra origem, com `sandbox` sem `allow-same-origin` e sem
  `allow-top-navigation`). YouTube, Vimeo, Figma e os demais seguem no iframe
  simples do Excalidraw, de outra origem, limitado pelo `frame-src`.
- Três tipos de link viram um cartão com "Abrir no navegador"
  (`EmbedBrowserCard`), porque ficariam em branco: post do X (sem
  `allow-same-origin` ele busca o post com `Origin: null`),
  `link.excalidraw.com/l/` (o editor quebra no `localStorage`) e o endereço
  antigo do val.town, `/v/autor.nome` (o site o manda para um 404 que recusa o
  frame, e o Excalidraw 0.18.1 ainda o transforma em `embedal.town` sem
  `www.`). O endereço atual do val.town (`/embed/x/…`) carrega.
- No app instalado a janela é `app://felixo`, que os sites não tratam como
  página web. `electron/services/embed-frame-headers.cjs` manda ao YouTube o
  `Referer` do app (sem ele, "Erro 153") e acrescenta `app:` ao
  `frame-ancestors *` de Gist e Reddit (o `*` não cobre esse esquema).
  `scripts/excalidraw-embeds.test.cjs` prova no Chromium do Electron que o
  script de um frame assim não alcança `window.parent`, o storage do pai
  nem a navegação da janela (com um controle `allow-same-origin` que alcança).
- Medido em 22/12/2026 no app com o `dist` (Linux e Windows): carregam
  YouTube, Vimeo, Figma, link.excalidraw.com `/readonly/`, Gist, Reddit,
  SimplePDF, StackBlitz, val.town e Giphy, sem violação de `frame-src` e sem
  navegar a janela; link fora da lista vira texto. O Figma só mostra arquivo público (o
  de teste não era, e o quadro diz isso). Não medido: um desenho real do
  link.excalidraw.com `/readonly/` e um arquivo público do Figma.

O dev server fica sem CSP. Ele usa scripts inline do React Refresh e o
WebSocket do HMR, e uma política afrouxada para caber nele não provaria nada
sobre o instalador. Sob `app://felixo`, `'self'` é só o build, e a página não
carrega `file://` nenhum. Antes, sob `file://`, um script de qualquer pasta do
disco executava (ver "Protocolo app:// do renderer").
`frame-src` não controla `<webview>`, então o isolamento do webview continua
sendo do processo principal.

A política é conferida no artefato de cada SO pelo smoke de release
(`electron/release-smoke-renderer.cjs`). O pacote abre o próprio
`dist/index.html` por `app://felixo`, como a janela principal, numa janela
oculta, com o preload dela, sem rede e sem navegação. As violações são ouvidas por `securitypolicyviolation`,
instalado pelo CDP antes de qualquer script, e pelo `console-message`. No
Electron 42, um `eval` recusado não chega pelo console, só pelo evento.

Sondas fazem os mesmos pedidos das funcionalidades: imagem `data:` e
`blob:`, o som de notificação, worker `blob:`, o chunk do Excalidraw, o
worker de fontes dele (que precisa devolver a fonte reduzida) e uma fonte do
desenho, servida pelo build. Um controle positivo (`eval` e imagem `https:`)
precisa ser barrado e visto. Sem ele, uma `<meta>` que sumisse passaria como
"zero violações". Qualquer violação ou sonda falha reprova a release daquele
SO.

### Protocolo app:// do renderer

**Decisão (16/11/2026, Felipe): fazer.** O renderer empacotado carrega por
`app://felixo/index.html` (`electron/core/app-protocol.cjs`), não por
`file://`.

**Prova de conceito medida antes da decisão** (Electron 42, renderer do
build):

| Medida | `file://` | `app://felixo` |
|---|---|---|
| `<script src="file:///…">` de outra pasta do disco | executou | bloqueado |
| imagem e `fetch` de fora do build | carregaram | bloqueados |
| *path traversal* pela página (`..%2f..%2f`) | — | 404 |
| boot até o app pronto (mediana de 8) | 93 ms | 89 ms |
| smoke de CSP (sete sondas, controle positivo) | ok | ok, zero violações |

A brecha que existia exigia duas falhas, um arquivo malicioso no disco e a
injeção de um `<script>`, que a CSP e a sanitização já barravam. O protocolo é
uma camada a mais, sem custo de boot.

**O que mudou.**
- **Antes do `ready`:** o `main.cjs` registra o esquema `app` como privilegiado:
  `standard` (dá origem e armazenamento), `secure`, `supportFetchAPI` (o
  `fetch` das fontes no export), `stream` (o som).
- **No começo do `whenReady`, antes do smoke de release:** o `main.cjs`
  instala o handler. Ele serve só arquivos do `dist`, conferindo o caminho
  resolvido contra a raiz, com teste em `path.posix` e `path.win32`.
- **Rota da imagem relativa do Markdown:** `__imagem-local?caminho=…`. O main
  autoriza pelo `text-file-access` (projeto registrado ou pasta de arquivo
  escolhido, pelo caminho real) e exige imagem raster também no destino real.
  O caminho pedido e o destino real precisam caber na mesma raiz: isso fecha o
  link simbólico (ou junção) para fora, e de um projeto para outro, que a
  checagem por texto do renderer deixava passar.
- **Demais pontos:**
  - a `navigation-guard` reconhece `app://felixo/index.html` como o
    documento do app, e as rotas internas não;
  - a CSP perde o `file:` do `img-src`;
  - o smoke de release abre o renderer por `app://`;
  - as fontes do Excalidraw seguem pelo `document.baseURI`
    (`app://felixo/excalidraw-assets/`).
- **Janelas do início:** antes de a janela principal existir, fechar as janelas
  ocultas da migração não encerra o app (`shouldQuitWhenAllWindowsClosed`). No
  pacote, sem isso o app saía com código 0 logo depois de migrar.

**Migração do armazenamento** (`renderer-origin-migration.cjs`). A origem
`app://felixo` começa vazia, e cerca de 30 chaves de `localStorage` (tema,
Modo Performance, notificações, onboarding, larguras de painel) ficariam para
trás. Não há IndexedDB.

- **Uma vez, antes da janela principal:** uma janela oculta lê tudo numa página
  vazia `file://` (mesma origem de armazenamento do build). Outra grava na
  página vazia `app://felixo/__migracao-origem`, sem sobrescrever o que já
  existir.
- **Marcador:** `origem-app-migrada.json` no `userData`, gravado só no fim.
  Se algo falhar, o app sobe e tenta de novo no próximo início.
- **A cópia em `file://` fica intacta** (decisão do Felipe): voltar a
  `file://` não perde nada.
- **Medido:** 3 chaves em 244 ms no Electron de desenvolvimento, e 157 a
  201 ms no pacote com perfil vazio.
- **`sessionStorage`:** não migra, porque zera a cada sessão.

**Fora do protocolo:** os benchmarks (`bundle-load-benchmark`,
`canvas-connection-performance`) e o dev (servidor do Vite) continuam como
estavam.

### Sincronização segura do Felixo System Design

`system-design-service.cjs` executa `git` com `execFile` e argumentos
separados, sem shell. Antes de persistir ou usar a configuração, o processo
principal remove userinfo, parâmetros sensíveis e fragmentos de URLs de
repositório. A autenticação de repositórios privados fica a cargo do
credential helper do Git ou do gerenciador de credenciais do sistema; segredo
embutido na URL não é um mecanismo suportado.

**Quando o Git pode pedir login** (`core/git-failure.cjs`, 09/10/2026). Todo `git`
roda com `GIT_TERMINAL_PROMPT=0` (o app não tem terminal; num `npm run dev` a
pergunta iria para um terminal que ninguém vê). Sem clique da pessoa
(`interactive: false`, o padrão), também `GCM_INTERACTIVE=never` (o Git Credential
Manager falha em vez de abrir janela) e `SSH_ASKPASS_REQUIRE=never`, com prazo de
60 s; com clique, a janela de login do sistema pode abrir e o prazo é de 180 s.
Credencial já salva vale nos dois casos. `classifyGitFailure` lê o motivo do erro
cru, antes da redação (`login`, `not-found`, `branch`, `network`, `timeout`,
`other`); só esse nome acompanha o erro redigido, e `describeGitFailure` põe a frase
para a pessoa antes do diagnóstico. Um `fetch` que falha por login, repositório
sumido, rede ou prazo não apaga o clone em cache para tentar de novo (o re-clone
falharia igual).

Erros do Git passam por `git-secret-redaction.cjs` (padrões de
`secret-redaction.cjs`) antes de qualquer `lastError`,
evento do QA Logger ou resposta IPC. O diagnóstico mantém etapa, código,
branch e destino seguro, usa stderr apenas depois da redação e elimina a linha
de comando completa. A migração de configuração também regrava URLs e erros
legados já sanitizados no SQLite.

### Guias do System Design: camadas, contrato e precedência

**Camada do usuário — `electron/core/system-design-source.cjs` (`schemaVersion` 3).**
A configuração (`system-design.config`) só guarda escolhas: `enabled`, `sourceMode`
e `customSources` (lista de até 5 guias, sem repetir a mesma fonte canônica). No modo
`default` a lista é resolvida na leitura a partir do padrão do app, então um novo
padrão alcança quem o segue e nunca uma lista escolhida. O estado de sincronização
saiu da configuração para um store por fonte (`system-design.sync`: sha, data e
último erro de cada `sourceKey`, a forma canônica `url#branch`) — cada guia tem cache
(`config/system-design/sources/<hash>/repo`) e índice próprios, e o fallback offline
é o último conteúdo daquela fonte. A migração v1/v2 → v3 é idempotente: a escolha
vira lista, o entregue e o erro vão para a chave da fonte certa, e os documentos da
tabela antiga migram para a fonte que os entregou (migração SQL `018` cria
`system_design_source_documents`, chave `(source_key, path)`). `LEGACY_DEFAULT_SOURCES`
continua protegendo quem pula de uma versão v1 direto para uma com novo padrão.

**Camada de projeto — `electron/core/system-design-project.cjs`.** Três mecanismos que
somam, à escolha de quem usa: o arquivo `.felixo/system-design.json` (até 5 guias, 16
KB, cada URL pelo mesmo `validateSourceUrl`), as pastas `Padrão de qualidade - <nome>/`
na raiz (guias locais, sem rede, ligadas por padrão) e a escolha no app
(`system-design.projects`, por raiz). O arquivo **nunca vale sem confirmação**: a
confirmação guarda o hash da lista normalizada e só é aceita para o conteúdo atual;
mudou URL ou branch, o estado volta a `alterado`. Lista do projeto não vazia
**substitui** a do usuário naquele projeto (`resolveEffectiveGuides` devolve
`replaced`, que a UI e o lembrete citam).

**Leitura em disco — `services/system-design-project-service.cjs`.** A raiz de um
terminal é a primeira pasta com `.git` subindo do `cwd`, sem passar do que
`authorizeProjectDirectory` aceita — a mesma régua dos IPCs de projetos (pasta do
seletor ou projeto registrado), repassada por `registerProjectsIpcHandlers`. Nada
segue link simbólico (`.felixo` ou o arquivo como link não são lidos), e o documento
de uma pasta local não sai dela (comparação por caminho real).

**IPC.** `system-design:save-config` aceita `enabled`, `sourceMode: 'default'`,
`guides` (lista inteira) ou o par `repoUrl`/`branch` da v2 (lista branca).
`system-design:sync` sem argumento sincroniza os guias do usuário; com
`{ projectRoot }`, só os guias git que **já valem** no projeto (escolha no app e
arquivo confirmado) — um arquivo pendente nunca chega ao `git clone`. `{ interactive:
true }` marca o clique da pessoa; sem ele o Git não pede login. Sincronizações
da mesma fonte ao mesmo tempo compartilham a mesma execução (a tela e o canvas
chegavam juntos e o segundo clone falhava na mesma pasta); um clique que chega com
uma automática em andamento espera por ela e, se ela falhou por login, roda de novo
podendo pedir. Cada guia que falha volta com `reason` e `label`.
`system-design:resolve-project` e `system-design:save-project` expõem e gravam a
camada de projeto; `list-documents`/`get-document` aceitam a chave do guia (git pelo
índice, `local:` pelo disco, reautorizado).

**Renderer.** `useProjectGuides` resolve a camada das pastas em uso (cwds dos
terminais, projetos ativos do chat) e sincroniza os guias de projeto uma vez por
sessão. As duas sincronizações automáticas (a da sessão e a de projeto) passam por
`runAutomaticSync` (`system-design-sync.ts`), que nunca deixa o Git pedir login e
anuncia o guia que falhou por login; `SystemDesignLoginNotice` (montado no `App`,
na pilha única de avisos de baixo, `NoticeStackItem`) mostra o aviso uma vez por
guia e sessão, e o botão dele
sincroniza com `interactive: true`. Os cliques da tela passam `interactive: true`. No canvas, criar um terminal espera a resolução da pasta (com prazo) para o
lembrete nascer gravado com os guias certos; o render monta o lembrete só a partir de
estado. Com só o padrão do app, o lembrete é idêntico byte a byte ao texto histórico;
com lista ou projeto, `buildDefaultQualityStandardPrompt` usa o modelo de lista, e
`isCustomizedQualityStandardPrompt` reconhece os dois modelos como gerados. O bloco do
orquestrador (`createSystemDesignGuidesPromptBlock`) traz uma seção por guia e uma
para os projetos ativos com guias próprios.

## Tutorial do canvas, Ajuda e novidades

O tutorial é uma camada de explicação por cima do canvas: destaca controles reais
e nunca os aciona. O plano completo, com as decisões e as alternativas
descartadas, está em [`PLANO-TUTORIAL-CANVAS.md`](PLANO-TUTORIAL-CANVAS.md).

**Camadas do renderer (`app/src/features/onboarding/`).**

| Módulo | Papel | Chunk |
| --- | --- | --- |
| `onboarding-boot-signals.ts` | Foto das chaves `felixo*` do localStorage e marcador de primeiro boot, tirada em `main.tsx` antes do `createRoot` (o tema e o Modo Performance gravam no mount) | entrada |
| `onboarding-store-proxy.ts` | O `onboardingStore` da janela e os hooks (`useSyncExternalStore`): procurador que baixa o chunk da store quando o canvas monta, antecipa a leitura pelo IPC no `canvasReady`, guarda as chamadas feitas antes e as repassa na ordem, e espelha o snapshot da store (o badge da Ajuda lê daqui) | canvas |
| `onboarding-canvas-triggers.ts` | Tipos de bloco que podem anunciar novidade pelo canvas (o catálogo só aceita gatilho com tipo da lista) e o formato da chave de tipos | canvas |
| `OnboardingMount.tsx`, `OnboardingErrorBoundary.tsx` | Host na árvore, logo depois da sidebar (Tab: sidebar → tour → canvas), região live sempre montada e o boundary que isola falhas | canvas |
| `onboarding-catalog.ts` | Tours, passos, âncoras, novidades e o livro de versões (`CATALOG_HISTORY`); só chaves de texto | preguiçoso, da store |
| `onboarding-state.ts` | Schema v1, `normalize` (nunca lança), migrações, decisão automática, Ajuda e eventos puros | preguiçoso, da store |
| `onboarding-store.ts` | A store de verdade (a autoridade): leitura, decisão automática, compare-and-set com até 3 tentativas, sessão por janela e anúncios | preguiçoso, da store |
| `onboarding-ui-entry.ts` e o que ele exporta | Textos (`onboarding-messages.ts`), posicionamento (`onboarding-layout.ts`), camada, card, anel, aviso e menu Ajuda | preguiçoso, da interface |

São dois chunks preguiçosos (o catálogo, usado pelos dois, sai num terceiro, de
2,5 kB). O da store começa a baixar quando o canvas monta, depois do primeiro
desenho e durante a hidratação; a leitura do estado continua começando quando o
canvas hidrata, e a store recebe essa mesma leitura. O da interface só é baixado com tour ou aviso na tela ou com o menu Ajuda
aberto, e sempre depois de a store estar ligada (`loadOnboardingUi`). Um teste
estático (`onboarding-boundaries.test.ts`) confere essas fronteiras e proíbe no
módulo imports de criação de nó, PTY, terminal, chat, rede e ponte fora de
`onboarding`, `qaLogger` e `devtools`.

**Persistência.** O main é a única autoridade: linha `onboarding.state` da tabela
`settings` do SQLite, no envelope `{ "revision": n, "value": {…} }`.
`onboarding-state-repository.cjs` faz o compare-and-set dentro de um
`BEGIN IMMEDIATE` (um SELECT e um UPSERT); uma linha corrompida vira
`corrupted: true` com revisão 0 e pode ser regravada. Não há espelho no
localStorage. A retomada depois de um reload usa o `sessionStorage`
(`felixo:onboarding:sessao`, por janela), descartado quando o estado diz que o
tour foi pulado ou concluído depois da última abertura (outra janela). Próximo e
Voltar também gravam o passo no estado, para a Ajuda oferecê-lo depois de
reiniciar. Campos que um build mais novo acrescentou ao v1 são regravados como
vieram.

**Canais IPC** (`onboarding-ipc-handlers.cjs`, expostos em
`window.felixo.onboarding`):
- `onboarding:read` → `{ ok, revision, value, corrupted, appVersion, automation }`;
- `onboarding:write({ expectedRevision, value })` → aplicado com a revisão nova, ou
  conflito com o valor atual. O main recusa `value` que não seja objeto simples com
  `schemaVersion` inteiro ≥ 1 e acima de 64 KiB.

A versão do app chega na leitura só como contexto gravado; nenhuma decisão
depende dela. A detecção de novidade é por identidade (id do catálogo fora de
`knownFeatures`), nunca por versão, hash ou arquivo. Um schema mais novo que o
build (downgrade) fica em somente leitura: nada abre sozinho e nada é gravado.

**Política de automação** (`core/onboarding-automation.cjs`, decidida no main e
devolvida em `onboarding:read`): o app normal abre e grava sozinho; toda instância
com porta de depuração (`felixo devtools`, `canvas-smoke`, `ui-render-performance`,
`hardware-check`) não abre nem grava nada sozinha, salvo `FELIXO_DEVTOOLS_ONBOARDING=1`;
sem ponte (`dev:web`, bancada de bundle) nada é gravado. A decisão fica exposta em
`data-felixo-onboarding-decisao` na região live (por exemplo,
`suprimido:abriria-inicial`).

**Convivência.** O card é `position: fixed` em z 55, o anel em z 54: acima dos
toasts (z 50) e abaixo dos diálogos que bloqueiam agente (z 60). Nenhum ancestral
do host pode criar containing block ou stacking context (o smoke confere). O
posicionamento desvia de `[data-felixo-tour-avoid]` (toast das CLIs,
`NoticeToast` dos HardwareNotices e aviso de link) e nunca usa `scrollIntoView`. Ancorado num
botão do trilho, o card (ou o aviso) começa depois da coluna aberta da sidebar,
para não tampar Criar nem Página Web. O teste de alvo
(`elementFromPoint`) olha através do próprio card e do aviso, para a escolha do
alvo não depender de onde o card está. O recálculo acontece em resize, mudança de
tamanho dos alvos e do card, estrutura da sidebar, atributos dos alvos, fim de
transição da sidebar e do inspector e em qualquer rolagem que mova um alvo (abrir
a gaveta do terminal rolava o shell de lado por um instante, até o shell virar
`overflow: clip` em 05/11/2026; a escuta segue valendo para a sidebar e para
outros contêineres rolantes), sempre com no máximo
um quadro por vez e só com o tour ou o aviso na tela. Enquanto o tour aponta uma
alternativa ao alvo preferido (o menu do canvas com a sidebar recolhida, por
exemplo), a posição também é conferida a cada 500 ms: o que cobriu ou deslocou o
alvo pode sumir sem disparar evento nenhum. No mesmo compasso o tour compara os
retângulos dos avisos e reposiciona quando um nasce, muda ou sai, porque a pilha
de avisos fica no `body`, fora do que os observadores veem.

**Rolagem da sidebar.** Para mostrar um alvo abaixo da dobra, o tour rola só o
`.felixo-sidebar-scroll`, de forma instantânea, e só até a pessoa rolar: da
primeira rolagem dela naquele passo (roda do mouse, barra, teclado ou o foco levado
por `Tab`) em diante, o tour não mexe mais na rolagem até o passo seguinte
(`SidebarScrollGate`, em `onboarding-layout.ts`). O eco da rolagem do próprio tour
é reconhecido pelo valor escrito. O alvo pode então ficar recortado ou fora de
vista, e o anel mostra só a parte dele que aparece na sidebar (some quando nada
aparece). Sem essa regra, cada rolagem da pessoa disparava um recálculo que
devolvia a sidebar para o alvo, e o `Tab` focava controles que o tour tirava de
vista.

## Agente na nuvem (`claude --cloud`)

O bloco **Agente na nuvem** cria uma sessão do Claude Code na nuvem e a acompanha por
um cartão. Desenho completo em [`ESPEC-AGENTE-NUVEM.md`](ESPEC-AGENTE-NUVEM.md); o que
mora aqui é o que quem mexe no canvas precisa saber.

**Por que não é um bloco de terminal.** `claude --cloud` exige TTY mas **não abre TUI**:
cria a sessão em poucos segundos e sai com código 0 (medido no Claude Code 2.1.287).
O terminal do canvas é restaurado, reiniciado e redescoberto pelo app, e cada um desses
caminhos relançaria o comando e gastaria crédito de novo. O cartão é um nó `cloud-session`
só de dados; o único caminho que cria sessão é um clique confirmado.

**Camadas.**

| Camada | Arquivos | Responsabilidade |
|---|---|---|
| Parser (puro) | `electron/services/cloud-session/cloud-session-output.cjs` | Lê as 3 linhas da saída (`Created cloud session`, `View`, `Resume with`), a tela de confiança e falhas classificadas. |
| Entrada e executável | `cloud-session-input.cjs`, `cloud-session-executable.cjs` | Valida tarefa, follow-up e pasta; resolve o `claude.exe` nativo por trás do shim do npm. |
| Serviço | `cloud-session-service.cjs` | `launch` (PTY descartável) e `followUp` (`claude -p ... --cloud`), com trava por nó. |
| Borda IPC | `cloud-session-ipc-handlers.cjs`, `window.felixo.cloudSession` | Valida o payload; `open` só abre `https://claude.ai/code/session_*`. |
| Persistência | migração `019_canvas_cloud_session_nodes.sql` | Amplia o `CHECK` de `canvas_nodes.type`. Antes de publicar uma migração assim, `node scripts/ensaiar-migracoes-em-copia.cjs` a aplica numa **cópia** do banco real e reprova se alguma tabela perder linhas. |
| Renderer | `CloudSessionNode.tsx`, `services/cloud-session-state.ts` | Cartão e máquina de estados pura (`draft`, `launching`, `created`, `failed`). |

**Invariantes (cada uma com teste).** A tarefa e o follow-up chegam ao processo como **um
único argumento**, nunca interpretados por um shell, e o caminho muda por plataforma:

| Plataforma | Como o texto viaja |
|---|---|
| Windows (criação, PTY) | Linha de comando montada pela regra do `CommandLineToArgvW` (`quoteWindowsArg`): o `argsToCommandLine` do node-pty não cita um argumento que começa e termina com aspas. O teste confere contra o parser real do sistema. |
| Windows (follow-up) | Lista para o `execFile`, com o `claude.exe` resolvido por trás do shim do npm (sem ele, vale a recusa descrita abaixo). |
| macOS | Shell de login (um app com janela herda um `PATH` reduzido) e uma variável `FELIXO_ARG_n` por argumento, expandida só entre aspas duplas (`buildPosixExecLine`). |
| Linux | O node-pty entrega a lista como `argv`. |

Em todas, texto que começa com `-` é recusado: o `claude` o leria como opção (`--settings=…`
roda comando). No Windows, se só existir o shim `.cmd` (sem o `claude.exe` por trás), o
serviço recusa também texto com `%`, `"`, `^`, `&`, `|`, `<`, `>` ou quebra de linha, que o
`cmd.exe` reinterpretaria, em vez de arriscar. As credenciais herdadas do Claude (`ANTHROPIC_API_KEY` etc.) nunca entram no
ambiente, nem no Login do sistema, porque a nuvem exige login de assinatura. Um nó só tem uma
operação por vez (`busy`). Um cartão salvo em `launching` reabre como `failed (interrupted)`.
O `.fxcanvas` leva o cartão só como rascunho (nome e tarefa).

**Observabilidade.** Cada operação termina com um evento (`operation`, `ok`, `code`,
`durationMs`) que o `main.cjs` grava no QA Logger sob o escopo `cloud-session`
(`describeCloudSessionEvent`). O evento nunca leva a tarefa, a mensagem, a pasta nem o ID da
sessão, e um log com defeito não muda o resultado.

**Acessibilidade.** A confirmação é um contêiner focável: abrir leva o foco para ela, **Esc**
cancela e devolve o foco ao botão de origem, e a falha leva o foco ao aviso (`role="alert"`).
Os ícones que giram usam `motion-safe:animate-spin`.

**Campos do nó com prefixo `cloud`** (`cloudTask`, `cloudCwd`, `cloudAccountId`,
`cloudStatus`, `cloudSession`, `cloudFollowUps`, `cloudError`): `CanvasNodeData` é uma
intersecção plana de todos os tipos de bloco, e `cwd` e `accountId` já existem no terminal;
reaproveitá-los faria o código que varre "blocos com conta" tratar o cartão como um
terminal vivo daquela conta.

**Limites conhecidos.** O saldo do crédito não tem API: só aparece em *Configurações > Uso*.
`--model` e `--effort` são aceitos junto com `--cloud`, mas o efeito na sessão não foi
verificado, por isso ficam fora do cartão. A criação real de sessão foi conferida só no
Windows: no Linux e no macOS os testes automáticos rodam no CI (inclusive a prova do shell
POSIX), mas o roteiro manual ainda não foi executado.

## Sessões do celular (`claude remote-control`)

A conversa que a pessoa começa no **+** do app do Claude vira um bloco `phone-session`. Desenho em
[`2026-12-30-sessoes-do-celular-no-canvas-design.md`](../superpowers/specs/2026-12-30-sessoes-do-celular-no-canvas-design.md).
Tudo mora em `electron/services/phone-sessions/`.

| Arquivo | Responsabilidade |
| --- | --- |
| `phone-sessions-service.cjs` | Configuração, conversas, estados, pergunta antes de encerrar, suspensão do computador e saída do app. |
| `phone-server.cjs` | Um `claude remote-control` por pasta: sobe, religa com espera crescente (5 s, 15 s, 1 min, 5 min), reconhece o que só a pessoa resolve e encerra a árvore. |
| `phone-server-settings.cjs` | O `--settings` do servidor: ganchos e as regras do Google que todo agente recebe. |
| `phone-hook.cjs`, `phone-events.cjs` | O gancho grava um arquivo por evento em `userData/phone-sessions/eventos`; o app lê e apaga. |
| `phone-folders.cjs` | Pastas sugeridas pelos projetos e a conferência da que a pessoa adiciona. |
| `phone-orphans.cjs`, `phone-memory.cjs` | Encerra o servidor que sobrou de uma queda do app; mede a memória do que está no ar. |
| `createConversationReader` (`claude-conversation-transcript.cjs`) | Lê do arquivo da conversa só o que é novo, em bytes. |
| `PhoneSessionNode.tsx`, `usePhoneSessionNodes.ts` | O bloco (só leitura) e o nascimento dele. |

O que quem mexer aqui precisa saber:

- **A conversa fica em `projects/<pasta>/<id>/remote-control/<id>.jsonl`**, formato interno do
  Claude. A descoberta e a lista de retomar não entram em pastas `remote-control`: retomar essa
  conversa num terminal copia o histórico e cria uma segunda sessão no celular.
- **O `--settings` não muda com o servidor no ar**: o Claude deixa de abrir sessões novas. O app só
  regrava o arquivo quando o conteúdo mudou e o servidor está parado. Um gancho de evento que a
  versão não conhece faz o servidor recusar o arquivo (por isso `Interrupt` só entra na 2.1.335+).
- **Nenhuma opção antes do verbo `remote-control`**: o Claude recusa subir. O terminal em que a
  pessoa responde a primeira vez nasce sem o que o app põe nos outros (`pty-process-manager.cjs`), e só
  enquanto a pergunta está em aberto (`mayRunInTerminal`): gravado no canvas, o bloco poria o servidor
  no ar na abertura seguinte, por fora da chave. Quando a pasta entra no ar, o app o encerra e o remove.
- **O gancho não imprime nada**: a saída de um `UserPromptSubmit` entra na conversa da pessoa.
- **"Esperando você" tem três fontes**, porque nem todas são garantidas nessas sessões: o gancho
  `PermissionRequest`, o `Notification` (cerca de 6 s depois) e a pergunta em aberto no arquivo. A
  espera acaba quando o arquivo ganha a resposta.
- **Religar é o mesmo comando, sem `--continue`**: ele traz todas as conversas que o servidor
  atendia; o `--continue` traria só a primeira e sairia no fim dela. E o app nunca usa
  `--no-create-session-in-dir`, que faria o Claude arquivá-las.
- Estado no SQLite: `app.phoneSessions` (escolhas), `app.phoneSessionsKnown` (conversas que já
  viraram bloco, até 200) e `app.phoneServers` (PIDs e regras do que está no ar).

Prova no app empacotado: `scripts/sessoes-do-celular-smoke.cjs`, com o `claude` de mentira de
`electron/__fixtures__/claude-de-mentira.cjs`.

### Remote Control no bloco de terminal

O estado vem da tela: `terminal/remote-control-detector.ts` procura, no começo de uma linha, o
aviso "/remote-control is active · … https://claude.ai/code/session_…" (e os de queda ou recusa),
e o cartão mostra "Remote Control ligado" e "Abrir no navegador" (`cloud-session:open`, que só
abre links de sessão). `cli-accounts:claude-remote-control` diz só sim ou não para esconder a
opção quando o ambiente ou o `settings.json` da conta tiram o Claude do login claude.ai. O texto
da CLI é interno e pode mudar de versão: sem ele, some o botão e a linha segue a opção do bloco.

## Providers e contas

Os providers entram por adapters e pelo registry de Terminal Adapters. A
execução de agentes pode usar Claude, Codex, Gemini, Codex App Server, Gemini
ACP e o launcher Openia, conforme a instalação e a configuração local.

Cada conta pode ter um perfil isolado por terminal. O perfil escolhido é
persistido no nó e nas preferências reutilizáveis; credenciais continuam sob o
controle da CLI/provider. O painel **Limites e uso** consulta as fontes que cada
provider realmente publica, separa contas por fingerprint seguro e nunca
transforma ausência de informação em zero. Cada linha do banco é um login; quem
junta os logins da mesma conta real é `agent-usage-accounts.cjs`, na leitura.

O Openia tem duas fontes de chave deliberadamente distintas: sem `accountId`, o
login do sistema é consultado por `openia key status` e atualizado por
`openia key set-stdin`; com `accountId`, a chave é lida da loja cifrada da
conta e injetada apenas como `OPENROUTER_API_KEY` no processo filho. O renderer
recebe somente `secretConfigured`, um booleano que indica presença, nunca o
segredo. Não existe fallback implícito da conta para a chave global.

Ao preparar o lançamento, `useAgentConfig` relê a lista da conta e confere essa
fonte de verdade antes de liberar o spawn. A barreira do processo principal
repete a mesma regra em `validateAccount`, de modo que uma conta Openia sem
chave seja recusada antes de compor o ambiente ou criar o PTY.

O `providerId` acompanha a configuração do renderer até o spawn. O IPC e o
`PtyProcessManager` conferem a combinação `accountId`/provedor/comando antes de
chamar `buildAccountEnv`; a loja repete a validação antes de devolver as
variáveis do perfil. Nodes antigos sem `providerId` inferem o provedor somente
para comandos oficiais conhecidos. Uma resposta assíncrona de contas que já
não corresponde ao agente visível é descartada por token, e a troca limpa a
seleção anterior antes de iniciar nova consulta.

O drawer lateral não cria um contrato paralelo de autenticação: ao reiniciar
uma sessão expandida, `CanvasView` copia `accountId` e `providerId` do node para
as opções do drawer, e o drawer repassa as mesmas opções ao
`TerminalSessionStore.restart`. Sem `accountId`, o campo permanece ausente e o
PTY segue o login do sistema.

Quando a fonte responde, a coleta é marcada como atual e mostra o horário da
medição. O Claude é consultado em uma sessão PTY descartável por conta/perfil e
expõe os dados completos e redigidos do `/status`; Codex e Openia usam suas
fontes locais/oficiais disponíveis; providers sem cota consultável são
apresentados como indisponíveis ou sem informação.

### Cadeia de contas

A regra (decisões do dono, classes de falha, elegibilidade, estratégias, espera,
confirmação e privacidade) está em [`POLITICA-CONTAS.md`](POLITICA-CONTAS.md). O
plano, com o mapa de arquivos, a sequência de commits e o mapa de testes, está em
[`PLANO-CADEIA-CONTAS.md`](PLANO-CADEIA-CONTAS.md). Esta seção mostra como as
peças se encaixam.

A cadeia nasce **desligada** ao instalar e ao atualizar. Desligada, nenhum bloco
troca de conta: uma falha detectada só gera aviso e, numa conta própria, a
espera dela. Ligada, a cadeia **só propõe**; toda troca passa por uma confirmação
da pessoa, e quem cria a proposta, confere a confirmação e emite o ticket é o
processo principal.

**Camadas no processo principal (`app/electron/services/`).**

| Módulo | Tipo | Papel |
| --- | --- | --- |
| `accounts/account-chain-constants.cjs` | dados | Números e vocabulário num lugar só (tetos, prazos, estados, estratégias). As listas espelham os `CHECK`s da migração 017 |
| `accounts/cli-failure-patterns.cjs` | dados | Frases de falha por provedor e exclusões, escritas como cada CLI imprime |
| `accounts/failure-taxonomy.cjs` | puro | Texto ou sinal → `{failureClass, scope, ambiguous, evidence, evidenceHash}`. A evidência é redigida antes do corte (≤ 200 caracteres) |
| `accounts/reset-time.cjs` | puro | Leitor único do horário de reset: fuso impresso, formatos do Claude e do Codex, "try again in N", epoch e a retomada automática do Claude |
| `accounts/account-chain-policy.cjs` | puro | Elegibilidade (primeira razão que bloqueia), as quatro estratégias, capacidade, fim da espera e classe de cobrança |
| `accounts/account-output-watcher.cjs` | caminho quente | Vigia por sessão: marca no `onData` e lê depois a cauda do buffer de replay |
| `accounts/account-eligibility.cjs` | efeito | Checagem de login por conta, com o mesmo ambiente do spawn daquela conta |
| `accounts/account-chain-service.cjs` | efeito | Detecção → espera → proposta → ticket → registro, e a recuperação no início do app |
| `storage/account-chain-repository.cjs` e `storage/migrations/017_account_chain.sql` | persistência | Compare-and-set por revisão, índice parcial único e retenção |
| `account-chain-ipc-handlers.cjs` | IPC fino | Valida só o formato (string, enum, uuid, faixa), chama o serviço e devolve `{ok, …}` |

O vocabulário das CLIs tem um oráculo versionado:
`app/electron/__fixtures__/cli-failure-vocabulary.json` guarda, por provedor e
versão, cada frase com classe, escopo e uma linha de exemplo.
`app/scripts/extract-cli-failure-vocabulary.cjs` confere a fixture de novo nos
pacotes instalados, só lendo arquivos (sem executar CLI nem tocar credencial). O
CI de cada PR não tem as CLIs, então os testes rodam sobre a fixture. O job
`vocabulario-das-clis` da noturna (`nightly.yml`) instala a última versão do
Codex, do Claude Code e do Gemini CLI e roda o script com `--ci`: fica vermelho
se uma frase (de limite, login ou retomada) sumir ou voltar, ou se um pacote não
for encontrado. Versão nova com as mesmas frases passa. Ele lê texto do pacote:
um trecho que continua lá sem a CLI imprimi-lo não é percebido.

O banner de limite tem também gravações do fluxo real de bytes
(`app/electron/__fixtures__/limit-banners`, uma por CLI e sistema), feitas por
`app/scripts/record-limit-banner.cjs`. A CLI de verdade roda num PTY e desenha
o próprio banner, mas fala com um servidor local que responde 429 como o
backend no limite; nenhuma conta é usada. O workflow manual "Gravar banner de
limite" grava nos três sistemas, e o Claude duas vezes: como vem e com a
continuação automática desligada (`--sem-continuacao`). O teste da vigia
reproduz cada gravação pedaço a pedaço e exige a detecção. O rodapé do Claude
("Usage limit reached · limit resets") é sinal de reserva: perde para a linha
que diz o modelo ou o horário de continuação e não vira um segundo limite.

No renderer ficam o contrato tipado (`shared/types/account-chain.ts`), os
formatadores e o modelo de visão puros (`canvas/services/account-chain-view.ts`
e `account-switch-dialog.ts`), os hooks `useAccountChain` e
`useAccountContinuation`, o `AccountSwitchDialog`, as abas **Cadeia** e
**Trocas** do painel **Limites e uso** e, no chat, o card
`ProviderSwitchRequest`. O renderer só consome: não classifica falha, não
escolhe conta e não emite ticket.

**Um classificador só, com duas origens.** A taxonomia fecha as classes em
`limit | billing | auth | network | provider | timeout | cancelled | unknown`,
mais a marca `ambiguous` e o escopo (`account` ou `model`). A precedência é
`cancelled > auth > billing > limit > provider > network > timeout > unknown`.

- **Origem `pty`** (saída do terminal): valem só as frases inteiras do provedor
  da sessão, com as exclusões conferidas antes. Um agente pode imprimir
  "401 Unauthorized" ou "rate limit" como parte do trabalho, e isso não é falha
  da conta.
- **Origem `fluxo`** (erro de execução one-shot do orquestrador e do chat):
  valem também os códigos e as frases genéricas. Um código HTTP só conta colado
  a `status`, `error`, `http` ou `code`, então "line 429" não é limite.

O orquestrador e o chat já consomem essa taxonomia: `detectAvailabilityIssue`
(`orchestrator/model-availability.cjs`) e `account-limit-detector.cjs` mantêm a
assinatura e delegam a ela, e `sendCliEvent` (`ipc-handlers.cjs`) anexa
`failure: {failureClass, availabilityStatus}` aos eventos `error`. O chat lê esse
campo e não adivinha mais a classe por palavra solta. O motivo que vai para o
log QA e para o log de terminal sai redigido na origem (`createTextPreview`).

**Fluxo de uma detecção no terminal.**

```
ptyProcess.onData ─► entry.outputBuffer.append(data)                  (como antes)
                  ├► entry.onData?.(data)  → renderer                 (vai primeiro)
                  └► entry.watcher?.push()                            (flag + horário; 1 timer por sessão, unref)
watcher.scan()  (debounce de 400 ms, espera máxima de 2 s)
   └─ outputBuffer.tail(4096) → normaliza → pré-filtro do provedor
        └─ failure-taxonomy (origem 'pty') → dedupe pela impressão digital da evidência
             └─ onOutputFailure({sessionId, accountId|null, providerId, accountMode, lineageId, failure})
accountChainService
   ├─ limit/auth/billing numa conta própria → espera da conta (SQLite)
   ├─ registro: 'noticed' (bloco fixo, Login do sistema ou cadeia desligada),
   │            'proposed' ou 'no_candidate'
   ├─ bloco 'chain' com a cadeia ligada → política + checagem de login preguiçosa → proposta
   └─ push account-chain:detection / account-chain:proposal → faixa no bloco + item nas notificações
pessoa → "Ver opções" → AccountSwitchDialog → accountChain.confirm
   └─ o main revalida → proposed→confirmed (CAS) → ticket
renderer (useAccountContinuation) → redige o histórico no main → cria o bloco novo
   └─ pty:spawn {accountId: destino, accountMode: 'chain', chainTicket}
        └─ o main confere o ticket → confirmed→spawning→spawned (CAS)
```

A taxonomia devolve só a falha de maior precedência da janela. Quando ela já
saiu (um login antigo ainda na tela, que o redesenho manda de novo), a vigia
escolhe a de maior precedência **que ainda não saiu**, classe por classe: dentro
de uma classe conta só a linha que a taxonomia escolhe, para a segunda linha do
mesmo aviso não virar outra falha. Sai uma falha por varredura; havendo outra
nova na mesma tela, a vigia varre de novo sem esperar mais saída. As frases de
login longas (`hashByPhrase`) são identificadas pela frase, porque a linha quebra
em outro ponto quando o terminal muda de largura.

A vigia só existe em terminal de agente cujo provedor tem frases (Claude, Codex e
Gemini). Shell e Openia não pagam nada além de um `if`. Rede, servidor, tempo
esgotado e cancelamento nunca põem conta em espera nem geram proposta. O limite
de um **modelo** do Codex ("usage limit for ‹modelo›") também não: trocar de
modelo resolve.

**Máquina de estados da troca** (`account_switch_events`, tipos `continuation`,
`launch` e `manual`).

```
detecção em bloco 'chain' com a cadeia ligada
  ├─ teto de saltos da linhagem ou nenhum candidato apto ──► no_candidate
  ▼
proposed ──confirm──► confirmed ──pty:spawn com ticket──► spawning ──► spawned
  │                      │                                    └──────► spawn_failed (sem nova tentativa)
  ├─ Agora não ──────► declined    (a mesma evidência fica silenciada)
  ├─ Não era limite ─► dismissed   (libera a espera da origem)
  ├─ destino mudou ──► superseded  (nasce outra proposta; nada troca sozinho)
  └─ 30 min, origem encerrada, cadeia desligada, bloco fixado ou espera liberada ──► expired
confirmed ── ticket sem uso em 2 min ou reinício ──► expired
spawning  ── reinício do app ──► spawn_failed
bloco fixo, Login do sistema ou cadeia desligada: detecção ──► noticed (registro + aviso)
```

- Toda transição é `UPDATE … WHERE id = ? AND state = ? AND revision = ?` e só
  vale com uma linha alterada. Um índice parcial único garante no próprio banco
  no máximo **uma** proposta aberta (`proposed`, `confirmed` ou `spawning`) por
  sessão de origem, inclusive com dois Felixo no mesmo perfil.
- O `confirm` revalida tudo no main: prazo, destino entre os aptos, login ainda
  dentro do prazo, destino fora de espera, cadeia ligada, bloco ainda `chain`,
  teto de saltos e conta não visitada na linhagem. Se a origem produziu saída há
  menos de 5 s, o resultado é `SOURCE_ACTIVE` e a interface pede um segundo
  "abrir mesmo assim", que fica gravado. Confirmar duas vezes devolve o mesmo
  ticket.
- No `pty:spawn`, um ticket inexistente, vencido, de outro tipo ou para outra
  conta é recusado. Um ticket já `spawned` só é aceito de novo para a mesma
  sessão (recarga e reinício). Sem ticket, o spawn é o comum de sempre.
- No início do app, `recoverOnStartup` passa `proposed` e `confirmed` para
  `expired` e `spawning` para `spawn_failed` (o PTY morre com o app). Nada
  pendente é executado depois de um reinício. Esperas vencidas saem, e linhas de
  conta removida saem das tabelas de membros, espera e checagem; o registro de
  trocas fica.

**IPC (`account-chain-ipc-handlers.cjs`, namespace `accountChain` no preload).**

| Canal | O que faz |
| --- | --- |
| `account-chain:get-state` | Configuração, revisão, membros (rótulo, provedor, aptidão e motivo, login, espera, capacidade, cobrança e multiplicador com fonte), propostas pendentes, esperas e os **nomes** das variáveis de credencial presentes no ambiente. Nada de caminho, env ou segredo |
| `account-chain:update-settings` e `:update-members` | Ligar/desligar, estratégia, teto de saltos e a lista ordenada, sempre com `expectedRevision`. Conflito devolve `REVISION_CONFLICT` e o estado atual |
| `account-chain:check-login` | Confere o login de até 5 contas |
| `account-chain:preview-launch` | Proposta `launch` para um bloco "Automática (cadeia)", ou os motivos de não haver conta apta |
| `account-chain:confirm`, `:decline`, `:resolve-ambiguous` | Decisão da pessoa sobre uma proposta ou uma detecção ambígua |
| `account-chain:set-session-mode` | Fixa o bloco na conta atual ou devolve à cadeia; fixar expira as propostas abertas |
| `account-chain:release-cooldown` | "Não era limite", "Já recarreguei" ou liberação manual (login e cobrança exigem nova checagem) |
| `account-chain:redact-transcript` | Redige o histórico que vai para o bloco novo, no main, inclusive o segredo que a CLI partiu em várias linhas (`redactWrappedSecrets`) |
| `account-chain:record-manual` | Registra uma "Passar responsabilidade" feita por causa de uma detecção |
| `account-chain:history` | Página do registro de trocas (até 50) |
| push `account-chain:changed`, `:proposal`, `:detection` | Avisos ao renderer, já redigidos |

**Dados.** A migração `017_account_chain.sql` só acrescenta tabelas, então uma
versão antiga do app as ignora e voltar de versão é seguro. O
`cli-accounts.json` não muda de formato.

| Tabela | Guarda |
| --- | --- |
| `account_chain_settings` | Uma linha: ligada, estratégia, teto de saltos e revisão. Sem a linha, a cadeia está desligada |
| `account_chain_members` | A lista global ordenada, que pode cruzar provedores: habilitada, cobrança e multiplicador declarados. Sem índice único na posição: a lista é regravada inteira sob a revisão |
| `account_cooldowns` | A espera atual de cada conta, com classe, fim, fonte do fim e evidência redigida. Uma espera nova nunca encurta uma ativa |
| `account_login_checks` | A última checagem de login por conta: status, horário, fonte, plano e impressão digital da identidade (nunca e-mail ou token) |
| `account_switch_events` | O registro de trocas, avisos e decisões do orquestrador, com motivo redigido e os horários de detecção, proposta, decisão e spawn. Nunca guarda histórico do terminal, ambiente, caminho de perfil ou segredo. Ficam as 1.000 linhas mais recentes, e a poda nunca apaga linha aberta |

No canvas, `TerminalNodeData` ganha `accountMode` (`pinned` ou `chain`; ausente
vale `pinned`), `chainOrigin` e `chainSuccessorNodeId`, persistidos. O
`chainTicket` é transitório e nunca é salvo. `AgentSessionReference` ganha
`accountId`.

**Sessão, isolamento e retomada.**

- A entrada de sessão do `PtyProcessManager` guarda `accountId`, `providerId` e
  `accountMode`, e `listarSessoesVivas` os expõe. Reanexar um bloco a uma sessão
  viva de outra conta lança `PTY_SESSION_ACCOUNT_MISMATCH` ("A sessão viva deste
  bloco está em outra conta…"), sem matar a sessão viva. O card oferece
  reiniciar na conta do bloco, e nenhum ambiente antigo é reaproveitado.
- Um spawn com conta própria monta o ambiente por `applyProfileEnv`
  (`cli-account-profiles.cjs`). A função devolve um objeto novo **sem** as
  credenciais herdadas do provedor (`CREDENCIAIS_HERDADAS`: `ANTHROPIC_API_KEY`,
  `OPENAI_API_KEY`, `GEMINI_API_KEY` e as demais da política) e com as variáveis
  do perfil. O filtro fica nessa junção, e não no `buildEnv` da loja, porque o
  `node-pty` serializa um valor `undefined` como o texto `"undefined"`. No
  Windows o nome não diferencia maiúsculas. O Login do sistema não muda.
- No macOS o `-l -i` do shell relê os arquivos da pessoa e exportaria a chave de
  novo: `createPtyLaunchSpec` recebe os nomes (`listCredentialsToUnset`) e os
  retira dentro da linha do shell (`undoRcFiles`). As variáveis do perfil (pasta
  da conta e, na conta por chave, a chave) voltam ao valor dele na mesma linha, a
  partir de cópias `FELIXO_CONTA_*` no ambiente, apagadas antes da CLI: o valor
  nunca é escrito na linha.
- A descoberta de conversa recebe só as pastas de histórico do ambiente da conta
  (`selectDiscoveryContext`: `CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `GEMINI_HOME` e a
  HOME do perfil). O Claude procura em `${CLAUDE_CONFIG_DIR || ~/.claude}/projects`.
  A referência achada sai com o `accountId` do processo, e `canResumeAgentSession`
  só retoma na mesma conta. Em outra conta, o motivo é `account-mismatch` e o
  bloco pede uma escolha (ver
  [Retomada de conversa: plano com motivo](#retomada-de-conversa-plano-com-motivo)).
- O `cli-accounts.json` é gravado num temporário e entra com `rename`. Arquivo
  ausente é lista vazia. Arquivo ilegível lança `CLI_ACCOUNTS_STORE_UNREADABLE`
  e nunca é sobrescrito.
- O configurador de agente não cai no Login do sistema em silêncio:
  `selectAccountFromList` devolve `ok`, `saved-missing` ou `list-failed`, a
  seleção é mantida, e a abertura fica bloqueada até uma escolha explícita.
- O relançamento automático do Codex, depois de ele se atualizar, não reenvia o
  texto de uma passagem de responsabilidade (`initialTextIsHandoff`, transitório):
  reenviar faria o agente recomeçar a tarefa e cobrar de novo.
- A troca do login do sistema pelo gerenciador de CLIs não lista mais, entre os
  afetados, os terminais com conta própria.

**Orquestrador do chat.** `getProviderFamily(cliType)` (`claude` → Anthropic;
`codex` e `codex-app-server` → OpenAI; `gemini` e `gemini-acp` → Google) e
`requiresProviderSwitchConfirmation(from, to)` ficam puros em
`spawn-model-selector.cjs`. Quando a família muda (fallback entre provedores,
último recurso para outra família ou novo spawn no meio da tarefa), o runner não
chama `spawnAgent`: registra uma decisão pendente, emite
`provider_switch_request` e segue sem bloquear. O job fica `pending` até a
resposta por `cli:provider-switch:respond`. As pendentes são recuperadas por
`cli:provider-switch:list`. Sem resposta em 10 minutos, a varredura de 60 s que já
existia trata a decisão como recusa. O store do orquestrador é em memória, então
um reinício apaga a decisão sem executá-la. Cada decisão vai para o registro de
trocas como `provider_switch`, com `accepted` ou `refused`. Codex → Codex App
Server é só troca de transporte e não pergunta. `cli:stop` na conversa encerra o
run dela (decisão do dono, 11/11/2026): `stopRunsForThread` fecha as decisões como
`cancelled`, falha o run com "Execução interrompida pela pessoa." e esquece o
contexto, então nada o reinvoca e a próxima mensagem abre outro run. O handler
para junto o turno reinvocado (`<runId>:orchestrator-turn-N`) e os sub-agentes
`running` (`collectRunProcessThreadIds`), marcados em `stoppedSessions` para o
`close` não virar erro. Entre o sinal e o `close` o processo ainda escreve: a saída
de uma thread marcada não vira evento, e o runner ignora eventos cujo `runId` já
encerrou (um `spawn_agent` atrasado não abre sub-agente nem vira erro no chat).

**Turno automático do orquestrador.** Guarda de delegação e retorno dos sub-agentes abrem uma sessão
nova (`role: 'orchestrator'`), que nasce com `coordinatorOnly` (`createSpawnPermissionContext`):
Claude com `--tools ""`, `--strict-mcp-config` e `--permission-mode default`; Codex em `read-only`
sem `shell_tool` (o sandbox dele não limita leitura à pasta); Gemini sem `--yolo`; e o que o Codex
App Server ou o Gemini ACP ainda pedirem vai à pessoa. Como a sessão não tem histórico, a guarda
reenvia o pedido original junto do formato do `spawn_agent`, e não dispara quando o pedido dispensa
ferramentas ou agentes (`declinesDelegation`).

**Custo no caminho quente.** Por pedaço de saída, a vigia só marca uma flag,
guarda o horário e agenda um timer quando ainda não há um: sem regex, cópia ou
alocação. A varredura lê no máximo 4 KiB, no máximo uma vez a cada 400 ms por
sessão. Os tetos foram definidos antes de medir, e o `--check` da bancada
`benchmark:pty-output` reprova acima deles: custo extra por pedaço ≤ 10% (p50),
varredura no pior caso ≤ 1 ms (p95) e ≤ 5% de um núcleo com 20 sessões. Os
números medidos ficam no `IA.md`. O Modo Performance é do renderer e **não**
desliga a vigia, que tem orçamento fixo no processo principal.

## Cache offline do gerenciador de CLIs

Decisão registrada em 12/09/2026, fatia 1/5 de "Arquitetura — Desenhar e
implementar cache offline por perfil para o gerenciador de CLIs": **o cache
é compartilhado entre perfis da mesma CLI**, não isolado por perfil. Só
login/credencial é isolado (seção acima, `cli-account-profiles.cjs`); o
binário instalado não carrega segredo nenhum, então isolar o cache por
perfil só multiplicaria espaço em disco e tempo de instalação para N
contas do mesmo provider, sem ganho de segurança real. `getManagedCliLayout`
continua sem `profileId` por isso — decisão deliberada, não lacuna.

`getOfflineCacheLayout` (`managed-cli-paths.cjs`) separa o cache por
`provider/plataforma-arquitetura/versão`
(`userData/cli-cache/<provider>/<platform>-<arch>/<version>/`) — o
suficiente pra nunca servir um binário incompatível ou de outra CLI/versão,
e pouco o bastante pra caber uma vez só por versão instalada. A pasta
`cli-cache` nunca cruza com `cli-profiles` (onde vive a credencial):
são árvores irmãs dentro do `userData`, sem sobreposição de caminho —
coberto por teste (`managed-cli-paths.test.cjs`).

**Atualizado em 12/09/2026, fatias 2/5 e 4/5.** Em vez de reimplementar
leitura/escrita/verificação de hash do cache do zero, `installManagedPackage`
(`managed-cli-installer.cjs`) passa `--cache <dir> --prefer-offline` pro
`npm install`, apontando pra `getNpmRegistryCacheDir` (`managed-cli-paths.cjs`)
— uma pasta persistente e compartilhada dentro do `userData`, diferente de
`getOfflineCacheLayout` (que separa por versão e continua disponível pra uso
futuro, mas não é o que está em produção hoje). O cache do npm já é
endereçado por conteúdo e verificado por SRI internamente havia anos — reusar
esse mecanismo testado é melhor engenharia do que reinventar um motor
próprio, e resolve de graça os quatro estados que a fatia 2 pedia pra
decidir:

- **Vazio:** baixa normal da rede, popula sozinho.
- **Incompleto:** o `cacache` interno do npm escreve atomicamente; uma
  entrada nunca aparece parcial pra quem lê.
- **Corrompido:** falha de hash SRI descarta a entrada; com rede disponível
  (`--prefer-offline`), busca de novo sozinho — verificado ao vivo em
  12/09/2026 (cache corrompido manualmente, reinstalação com rede recuperou
  sem intervenção); sem rede (`--offline`), falha limpo com `EINTEGRITY`, sem
  instalar nada pela metade.
- **Incompatível:** a chave do cache do npm já inclui nome/versão/plataforma
  do pacote — uma entrada nunca "parece" servir outro alvo.

Os três cenários da fatia 5/5 (instalação offline com cache válido, cache
corrompido com rede bloqueada, recuperação quando a rede volta) foram
verificados manualmente ao vivo com esse mecanismo, com os comandos e saídas
reais documentados na task — não é comportamento hipotético.

**Expurgo (o resto da fatia 2/5):** `managed-cli-cache-maintenance.cjs`
mede o tamanho real da pasta de cache e roda `npm cache clean --force`
quando passa de um orçamento (200 MB por padrão — CLIs oficiais são
pequenas, isso comporta várias versões de várias CLIs sem crescer sem
limite). Zera o cache inteiro em vez de um LRU por entrada: pra um cache
desse tamanho, "zerar e deixar repopular" é mais simples de manter para um
ganho marginal que não compensa a complexidade de um LRU sob medida. Rodado
de forma oportunista, só depois de uma instalação de verdade acontecer — não
em toda checagem sem trabalho. O `npm` roda no próprio exe do app, então a
limpeza liga o modo Node (`createNodeEnv`, `ELECTRON_RUN_AS_NODE=1`) como as
outras chamadas do npm gerenciado: sem ele, o exe ignorava o `npm-cli.js` e
abria uma segunda janela do Felixo, e o cache nunca era limpo (corrigido em
29/10/2026; ver `IA.md`). A rodada de instalação espera essa limpeza, então
ela passa pelo mesmo `runCommand` do instalador: prazo de 3 minutos,
cancelamento por `signal` e kill da árvore. Vencer o prazo ou falhar só gera
um aviso no QA Logger; a instalação não é reprovada.

**Fatia 3/5 (garantia de segredo):** o cache do npm guarda só tarballs de
pacotes públicos — nunca é o lugar onde login/credencial (`cli-profiles`)
poderiam vazar por engano de path, já confirmado por teste na fatia 1/5.

**Fatia 4/5 (hash):** o manifesto (`managed-cli-manifest.cjs`) já confere o
hash contra o registry **antes** de instalar (implementado em 06/09/2026,
commit `16dc4bc`); o SRI do cache do npm é uma segunda camada, sobre o
artefato realmente baixado/servido, não uma duplicata da primeira.

## Comando filho com prazo, cancelamento e árvore

`electron/core/supervised-process.cjs` é o ciclo de vida de um comando que termina
sozinho: nasce (líder de grupo no POSIX), guarda o fim da saída, vence o prazo,
aceita `signal`, mata a árvore e resolve uma vez. Quem mata a árvore é quem resolve.
`runBufferedCommand` (pip, script e consultas às CLIs), `runCommand` do instalador
(npm e uv), `runOpeniaCommand` (registro, modelos e chave do Openia) e a geração de
imagem só traduzem o resultado. `onOutput` entrega cada pedaço de stdout e de stderr na
ordem em que chega, para o log ao vivo. Comando novo usa esse módulo, não um `spawn`
próprio.

## Instalação de CLI em andamento: Cancelar e fechar o app

`electron/core/active-installs.cjs` guarda um `AbortController` por instalação em
andamento: a do `cli:install-official` e a rodada automática inteira. Abortar usa o
`signal` que as rotas já aceitam (prazo e kill da árvore de processos).

- O botão **Cancelar** do gerenciador de modelos chama `cli:cancel-install-official`.
- Ao sair, o `will-quit` segura a saída (`holdQuitForInstalls`) até as instalações
  pararem, com teto de 8 s, e pede para sair de novo. É no `will-quit`, e não no
  `before-quit`, porque a confirmação de fechar ainda pode desistir. A espera também
  dá tempo de a guarda da versão anterior (`cli-update-guard`) devolver o que abria.
- Rodada interrompida não vira falha da versão: a próxima abertura tenta de novo.

## Remetente dos canais IPC

`electron/services/ipc-sender-guard.cjs` é instalado no `main.cjs` antes do primeiro canal e envolve
`ipcMain.handle` e `ipcMain.on`: só o quadro principal da janela principal é atendido. Pedido de outra
janela, de um `webContents` do bloco Página Web ou de um subquadro é recusado antes de o handler rodar
(o `handle` rejeita e fica no QA Logger; o `on` é ignorado, com aviso). Canal novo não precisa conferir nada.
Uma janela nova que precise de IPC próprio tem de ser liberada ali, de propósito.

## Persistência e comunicação

| Área | Responsabilidade |
|------|------------------|
| SQLite | projetos, canvas, notas, modelos, automações, contas, uso e configurações |
| `canvas-files` | arquivos Markdown compartilhados pelos blocos do canvas |
| `.fxcanvas` | importação/exportação portátil do canvas |
| `context-deliveries` | artefatos temporários somente leitura para prompts longos |
| `logs` e QA Logger | diagnóstico local da sessão e das execuções |

### Entrega de contexto entre sistemas operacionais

O processo principal ainda grava cada artefato dentro do `userData` nativo e
mantém a retenção por sessão/24 horas. A diferença importante está no contrato
da referência enviada à PTY: ela leva o nome gerado (`felixo-context-...txt`),
nunca o caminho absoluto da máquina que criou o arquivo. O agente lê o conteúdo
com `felixo context read "<nome>"` (ou `felixo contexto ler "<nome>"`); o shim
instalado pelo próprio app resolve o `userData` ativo no Linux, macOS ou
Windows. No Windows são dois arquivos, como nos pacotes do npm: `felixo.cmd`
(`cmd` e PowerShell) e `felixo`, sem extensão, para o Git Bash, que o Claude
Code usa e que não acha um `.cmd` pelo nome. Nome inválido, traversal, arquivo
ausente e erro de permissão são falhas explícitas; o agente não deve escolher
outro artefato silenciosamente.
No erro de sistema (permissão negada, arquivo em uso), a resposta e o registro
QA levam só o código e o nome do artefato: a mensagem do Node traz o caminho
absoluto do perfil, com o nome da conta, e fica de fora.

Os caminhos são resolvidos pelo `app.getPath('userData')`, não ficam dentro do
repositório do usuário e não devem ser documentados com caminhos privados ou
credenciais reais.

**Leitura recusada aparece no bloco.** O `felixo context read` roda no processo
do agente, sem canal com o app. A cada leitura num terminal do app
(`FELIXO_TERMINAL_ID`) ele grava um sinal em `context-read-signals/`, ao lado de
`context-deliveries/`, com o terminal, o nome do artefato e se falhou. O
processo principal observa a pasta, repassa `context-file:read-status` ao
renderer e apaga o sinal; o store põe o aviso no `contextWarning` do bloco e o
tira quando todos os artefatos que falharam forem lidos. É melhor esforço: se o
agente não puder gravar no `userData` (sandbox), o erro fica só na conversa dele.

**Sessão encerrada sem leitura.** O store guarda os artefatos gravados para a
sessão e tira cada um quando chega o sinal de leitura. Se um terminal de agente
sai com sobra, o bloco avisa que não há registro de leitura (um sinal que chega
depois do fim tira o aviso). O texto fala em registro porque o agente que leu mas
não pôde gravar o sinal cai no mesmo aviso. As duas regras ficam em
`terminal-context-reads.ts`. Se o processo sai enquanto o contexto inicial ainda
está sendo gravado, o store põe o aviso e libera os arquivos quando a gravação
termina, sem voltar o bloco para "trabalhando".

### Identidade das inserções de prompt

O renderer usa `PromptInsertion` como envelope de rastreabilidade ao inserir
texto no terminal. O envelope tem `id`, `name` opcional, `source`, `content`,
`combinedNames`, `autoSubmit` e `timestamp`; ele não altera o contrato textual
de `sendText(id, text)` nem o objeto `{ sessionId, data }` enviado a `pty.write`.

O catálogo usa o ID estável da definição resolvida (inclusive overrides
editados), skills usam seu próprio ID, e o texto digitado pelo usuário fica em
`source: manual`, sem nome presumido. A composição mantém os headings legados,
a ordem da seleção e nomes repetidos em `combinedNames`.

`TerminalSessionStore` expõe a última inserção no snapshot e em
`SessionMetadata`. O node persistido recebe apenas `PromptInsertionMetadata`,
sem `content`; o mesmo registro seguro acompanha a escrita de um artefato
temporário e o fallback inline. O cabeçalho do artefato e o QA Logger podem
mostrar ID, nome, origem, composição, intenção de envio e timestamp, nunca o
corpo da instrução como metadata.

**O que a pessoa vê de cada origem.** O cartão do bloco mostra
`resolvePromptDisplayLabel(lastPrompt, insertion)`: o nome (ou os nomes
combinados, na ordem) quando existe; sem nome, a origem (`Prompt do catálogo`,
`Skill`, `Arquivo do canvas`, `Contexto do app`…), porque o `lastPrompt` dessas
origens é a referência do arquivo de contexto ou o aviso do fallback inline e
não diz o que foi enviado. Só o texto `manual` usa o próprio `lastPrompt` como
rótulo. O `sendText` devolve `{ delivered: true, inline: true }` quando o
arquivo de contexto falhou e o texto foi direto (fallback), e
`toActivationResult` transforma isso em `sent-inline`, que os painéis de
prompts e de skills mostram com texto próprio, diferente do envio normal.

**Os painéis só digitam.** Catálogo, combinação e skill chegam ao PTY sem
Enter (`autoSubmit: false`, `terminalTextForInsertion`): o texto fica na linha
de entrada, e quem envia é a pessoa (decisão de 30/09/2026, depois de um relato
de prompts enviados sozinhos no Claude Code). A inserção fica em
`pendingPromptInsertions` até o Enter da pessoa: tecla comum e Shift+Enter a
mantêm (a pessoa está completando o pedido), e o envio sai com o nome dela;
Backspace, Ctrl+C e Ctrl+U a descartam, e o pedido seguinte é `manual`. Continuam
indo sozinhos `/resume`, a passagem de responsabilidade e as instruções que o app
manda ao ligar um `.md`, conectar agentes ou renomear um bloco.

**Caminhos entre aspas.** Todo caminho absoluto num texto para o agente passa
por `quotePromptPath` (`prompt-paths.ts`): a skill ativada, o manifesto de
skills, as skills do preset, os `.md` ligados, o arquivo de planejamento, a
pasta de trabalho da identidade e da passagem, e o comando `felixo` da
referência (`quoteContextFileName` delega a ela). Os modelos editáveis do link
de scratchpad usam `fillPathPlaceholder`, que põe aspas em `{{path}}` e não as
dobra quando o modelo já cercou o marcador. Com caminho de Windows
(`isWindowsCommandPath`), a referência ganha a linha `No PowerShell: & "<caminho>"
context read "<nome>"`: no PowerShell, um caminho entre aspas seguido de
argumentos é uma string, e a linha comum falha.

**Como isso é provado.** `prompt-origins-e2e.test.ts` passa cada origem
(catálogo, combinação, skill, arquivo do canvas e texto digitado) pelo store,
com PTY falso e xterm real: corpo byte a byte no arquivo, uma entrega e um
Enter por envio, rótulo do cartão, snapshot da metadata, fallback, repetição,
desistência, nova tentativa, reinício e o que `toPersistedNode` grava.
`context-file-delivery.shell.test.ts` roda a linha de leitura gerada no shell
de verdade, numa pasta com espaço e acento: `sh` no Linux e no macOS; `cmd.exe`,
PowerShell (com `&`, e a prova de que sem ele falha) e Git Bash no Windows. A
sessão E do smoke do canvas (`scripts/canvas-smoke-prompts.cjs`) clica nos
painéis do app real com a CLI roteirizada: o retorno de cada envio, o nome no
cartão, o fallback de verdade (a pasta `context-deliveries` trocada por um
arquivo), a área de transferência e o que o canvas gravou. No fim, abre Novo
bloco, Organizar e Gerar imagem, clica no terminal e digita: o texto tem de
chegar à CLI (o popover que fecha não pode puxar o foco de volta).

### Observabilidade: erros com causa, persistidos e reportáveis

O QA Logger guardava só até 400 entradas em memória — reiniciar o app (o
contorno mais comum quando algo trava) apagava o histórico. Agora:

- `qa-log-disk-store.cjs` persiste cada entrada em `logs/qa/qa-AAAA-MM-DD.jsonl`
  (um arquivo por dia), com rotação por idade (`maxDays`, padrão 14) e por
  orçamento de tamanho (`maxTotalBytes`, padrão 5 MiB — os arquivos mais
  antigos saem primeiro). No boot, `qa-logger.initQaDiskStore` hidrata o
  buffer em memória com o que sobreviveu ao restart anterior.
- Toda entrada passa por `redactValue` antes de gravar — `redactSecrets`
  (rótulo e formato de token dentro do texto, ex. `token=...`) mais
  `isSensitiveKeyName` (nome da propriedade já indica segredo, ex.
  `{"password": "..."}`, onde o rótulo não está no valor). As duas fontes são
  necessárias: nenhuma cobre sozinha o outro caso.
- `global-error-handlers.cjs` cobre `uncaughtException`, `unhandledRejection`,
  `render-process-gone` e `child-process-gone` no processo principal, e
  envolve `ipcMain.handle` uma única vez (`wrapIpcHandleWithLogging`) pra
  logar canal + `error.cause` de qualquer handler que lançar, sem precisar
  tocar cada `ipcMain.handle` do projeto individualmente. Nenhum handler
  decide encerrar o processo — só registra.
Eventos de entrega de contexto usam o mesmo arquivo QA e o escopo
`context-delivery`. O IPC registra `written` quando o artefato é fechado no
disco; o renderer registra `path-typed` somente depois que a referência foi
aceita pela PTY; e o comando standalone `felixo context read` registra `read`
ou `failed`. Cada transição leva o id do artefato e a associação segura de
terminal/agente, sem copiar o corpo do prompt. Isso permite conferir a cadeia
depois de restart e localizar uma falha sem depender do buffer em memória.

- No renderer, `renderer-error-reporting.ts` cobre `window.onerror` e
  `unhandledrejection`. O aviso `ResizeObserver loop completed with undelivered
  notifications` (um observer mudou o layout dentro da própria entrega; benigno)
  vira `warn` com escopo `renderer:resize-observer-loop`, uma entrada por janela
  de 10 s com a contagem das omitidas, e não `error`. `RendererRecoveryBoundary` (o último resort quando o
  React para de renderizar) também manda a entrada pro QA Logger antes de
  oferecer o botão de recarregar.
- Botão "Reportar problema" (painel QA Logger) monta um pacote —
  `qa-report-builder.cjs` — com versão do app, SO/arquitetura, as últimas N
  entradas do log e o estado de detecção de cada CLI, tudo redigido de novo
  (defesa em profundidade) antes de gravar em `reports/problema-<hora>.json`.
- Redação de segredo (auditada em 26/10/2026 com canários, `agent-usage-secrets.test.cjs`). Os
  padrões moram **só** em `electron/services/secret-redaction.cjs`: formato novo de token ou rótulo
  novo entra lá, e o marcador é um só, `[oculto]`. Quem usa: `redactSecrets` (saída de CLI no
  Limites e na cadeia de contas), `redactSensitiveText` (Git, leitura do canvas e da página pelos
  agentes), `redactDiagnosticText` (diagnóstico das CLIs, que além disso tira URL, sequência longa e
  nome de usuário), `redactValue` (QA Logger: na memória, no evento ao renderer e no disco),
  `redactUrlSecrets` (URL exportada) e o normalizador de uso, que descarta o valor inteiro
  (`looksLikeSecret`, mais largo: basta a palavra ou um prefixo cortado). Cobre rótulo (`api_key:`),
  nome de variável de ambiente (`OPENAI_API_KEY=`), credencial em URL, argumento de linha de comando
  (`--token xyz`), `Bearer`/`Basic`/`Token`, JWT, OAuth do Google, GitHub, GitLab, Slack, AWS, npm,
  PyPI e chave PEM. Entrada hostil de 1 MB fica abaixo de 3 s em todas (medido: até ~400 ms), e por
  isso todo trecho que pode recomeçar a cada posição tem teto. **Não cobre** um valor opaco sem
  rótulo nem prefixo (um hex longo): mascará-lo esconderia também hashes de commit e ids de sessão
  que a tela mostra.
- No histórico da passagem (manual e da cadeia), o terminal junta as linhas que só ele quebrou
  (`readTranscript`, `isWrapped`; a que começa com recuo é layout da CLI e fica separada) e o main
  emenda as que a própria CLI quebrou, com ou sem recuo (`redactWrappedSecrets`): a última palavra de
  uma linha de 32 colunas ou mais com o começo das seguintes. A emenda só altera o texto quando
  revela um segredo. **Não cobre** linha cercada por moldura (`│`) nem recuo maior que 8 colunas.

## Fluxo legado de chat

O código em `features/chat/` e o armazenamento de histórico continuam sendo
carregados para preservar sessões antigas e exportações. Esse caminho não é o
local para novos componentes do produto. Uma mudança que precise atravessar a
compatibilidade deve manter o canvas como fonte da experiência e registrar o
impacto no `IA.md`.

### Retenção dos Logs da CLI

O painel de logs do chat separa retenção visual de retenção para diagnóstico e
exportação. `useTerminalOutput` agrupa os eventos recebidos por frame antes de
atualizar o React e usa `terminal-output-store.ts` para manter, por sessão, até
240 chunks lógicos e 240.000 caracteres; um chunk individual fica limitado a
32.000 caracteres. A visão de orquestração aplica ainda uma janela global de
720 chunks, evitando que múltiplas sessões produzam milhares de nós DOM. A UI
exibe quantos chunks permanecem visíveis e quando há dados anteriores fora da
janela.

O processo principal recebe o mesmo evento antes de encaminhá-lo ao renderer e
o grava em JSONL em `logs/terminal-output`, na pasta de logs de `core/app-paths.cjs`:
dentro do `userData` no Windows e no Linux, em `~/Library/Logs/<app>` no macOS e,
com `FELIXO_USER_DATA_DIR`, sempre dentro desse perfil (vale para `logs/qa`
também). O arquivo é somente da execução atual do app: `clear` troca a geração
e ignora eventos
tardios das sessões limpas; a inicialização remove arquivos de sessão antigos;
o encerramento remove o arquivo corrente. A exportação de análise consulta o
arquivo completo, portanto a janela React não causa perda de conteúdo. Se a
ponte Electron não existir ou falhar, a sessão informa que só a janela visual
está disponível.

O benchmark `npm run benchmark:terminal-output -- --check` monta o
`TerminalPanel` real no Electron e compara baseline sem limite com a política
atual nos fixtures curto, longo, de alta frequência e múltiplas sessões. Ele
registra React Profiler p50/p95, latência de commit, DOM, heap pós-GC e RSS do
renderer. O benchmark conserva a mesma cadência de entrada nos dois modos para
isolar o ganho de retenção/render, usa uma nova janela por modo e declara essa
isolação no relatório; o agrupamento por `requestAnimationFrame` é o caminho de
produção e tem cobertura própria de unidade.

## Documentos relacionados

- [`README.md`](../../README.md): entrada pública e capacidades observáveis.
- `IA.md` da raiz (fora do repositório): decisões e evolução operacional, em ordem cronológica.
- [`ROADMAP.md`](ROADMAP.md): direção e ideias de contribuição.
- [`RODAR-VIA-CODIGO-FONTE.md`](RODAR-VIA-CODIGO-FONTE.md): execução local e
  atualização do checkout.
- [`GUIA-USUARIO.md`](../guias/GUIA-USUARIO.md): instalação e operação do
  canvas.


## Layout: modais redimensionáveis

Os 12 modais (exceto o `AgentQuestionDialog`, bloqueante) redimensionam nos dois
eixos com `useResizableDialog` e `DialogResizeHandles` (`features/shared/dialog/`).
A regra vive em `dialog-sizing.ts` (puro): clamp em [320x240, janela - 16 px],
crescimento `2*dx` por o modal ser centralizado, persistencia por modal e
`swallowNextClick`, que impede o clique gerado ao soltar o mouse fora da moldura
de fechar o modal pelo fundo. O hook devolve `frameProps` (ref por funcao + estilo)
para espalhar na moldura; um objeto com `ref` nomeado disparava `react-hooks/refs`.

## Terminal: rolagem do Claude Code e do Codex

Os dois usam a tela alternativa, onde o xterm não guarda histórico. A barra é a do app
(`terminal-agent-scrollbar.ts`), criada pelo store dentro do elemento do xterm: ocupa os 14 px que o
`FitAddon` já reserva e acompanha o terminal na gaveta e nas janelas soltas. Ela escreve no PTY a roda do
mouse, PageUp/PageDown e Ctrl+Home/End, e lê na tela só começo, meio ou fim (a CLI não informa a posição).

**Ponto no meio (só o Claude).** Ao subir, a barra pede `pty:read-conversation` (abaixo) uma vez, procura na
conversa a primeira linha da tela que aparece uma só vez nela (`locateScreen`, comparando só letras e números,
o que dispensa o Markdown e a quebra de linha) e leva o puxador para essa fração, dita como estimativa. Voltar
ao fim descarta o texto, e a próxima subida lê de novo. A conta é por caracteres do que foi dito, não por
linhas desenhadas: saída de ferramenta não entra. Sem arquivo ou sem trecho (e no Codex), o puxador fica no centro.

A alternativa de ter o histórico no xterm foi medida em 22/12/2026 com o Claude Code 2.1.355 no Windows, contra um
servidor falso: `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1`, `CLAUDE_CODE_NO_FLICKER=0` e `"tui": "default"` guardam as
120 linhas de teste no xterm, mas não ligam o mouse; `NO_FLICKER=1`, `CLAUDE_CODE_DISABLE_VIRTUAL_SCROLL` e
`CLAUDE_CODE_DISABLE_MOUSE_CLICKS` mantêm a roda, na tela alternativa, com 29 das 120. Nenhuma combinação testada
dá as duas coisas.

Há um caminho para o ponto exato que não foi adotado: um mod do Claude Code (hooks module), carregado por
`CLAUDE_CODE_PLUGIN_DIRS`, recebe em `onScreen` quais linhas de cada mensagem estão na tela. No teste respondeu
com `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` e veio vazio sem a variável; além disso põe código do app
dentro do Claude da pessoa, numa API que muda a cada versão, e ainda pediria um canal de volta para o app.

**Passagem e troca de conta nessa tela.** Como o xterm não tem a conversa, `getHandoffTranscript`
pede `pty:read-conversation` (só o ID do terminal atravessa) e `claude-conversation-transcript.cjs` lê
o `projects/*/<sessionId>.jsonl` da conta do processo, linha a linha. O ID é o da captura da status line
(acompanha `/clear` e `/resume`) e, sem ela, o da referência do app. O formato é interno do Claude Code:
o que não for reconhecido é ignorado, e sem texto aproveitável a passagem leva a tela. Ficam de fora
subagentes, raciocínio, resultados de ferramenta (menos as respostas às perguntas ao usuário) e o que a
CLI injeta. O texto passa pela mesma redação de segredos antes de ir ao terminal novo.

**Histórico arquivado nessa tela.** `TerminalArchivePanel` pede a mesma leitura e abre na conversa
(sem redação, como a saída crua do arquivo), com a saída do terminal a um botão. Reproduzir os bytes não
basta, e tratar a tela alternativa no visualizador não resolveria. Medido em 22/12/2026 com o Claude Code
2.1.355 pelo ConPTY, contra um servidor falso, 110×36, 24 respostas de 100 linhas num bloco só: 97 KB de
saída, 29% das linhas passaram pela tela alguma vez (o resto nunca chegou ao PTY), o xterm de leitura
mostrou 1,2% (a última tela) com o Claude aberto e nada depois de um processo novo, e ignorar `?1049` deu o
mesmo 1,2%. O arquivo da sessão trouxe as 2.400 linhas, uma vez cada. O disco cresce 3,8 KB por resposta e
205 B/s enquanto o Claude trabalha (até cerca de 1 MB por hora).

`terminal-scroll-preference.ts` guarda a opção do modo clássico do Claude (padrão desligado; só um `on` salvo liga). No spawn, o store envia
`classicScreen` (booleano) e `PtyProcessManager` o traduz em
`CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1` só para o executável `claude` (`isClaudeCommandName`).
O renderer não escolhe nome nem valor de variável de ambiente.

## Scripts de usuario nas paginas (Tampermonkey nativo)

O Tampermonkey de loja depende da API `userScripts` do Chrome (MV3), que o Electron nao tem; por isso o app
tem o proprio gerenciador, `agent-userscripts.cjs`: `@match` ao estilo do Tampermonkey (`compilarPadrao`,
`casaUrl`; so http e https), armazenamento em `userscripts.json` na pasta de configuracao (ate 50 scripts,
100 mil caracteres) e injecao em cada webview no `dom-ready` (`web-contents-created` no `main.cjs`), no
mundo da pagina (`executeJavaScript`) ou no isolado 1158. Com `// @run-at document-start` o script roda antes
do codigo da pagina, pelo unico preload dos blocos (`webview-preload.cjs`, fixado em `navigation-guard.cjs`):
ele pede a lista por `sendSync` no `ipc` do proprio webContents (o guarda do `ipcMain` so atende a janela
principal) e nao expoe nada ao mundo da pagina. `GM_getValue`/`GM_setValue` existem so no mundo isolado: a
leitura e um retrato gravado na injecao e a escrita passa pela ponte `felixoGM`, que o main so aceita de script
ligado cujo alcance casa com o endereco do quadro (no mundo da pagina o site leria e forjaria). O agente propoe (`felixo browser script add`, acao
`pagina-script`, `operacao: registrar`); `agent-script-ipc-handlers.cjs` guarda o pedido pendente e a fonte
`script` da fila de aprovacoes mostra codigo, mundo e alcance; so o aceite grava e roda (tambem nas paginas ja
abertas que casam). O codigo instalado e o do pedido gravado, nunca o que o renderer manda. `remover`,
`ativar` e `desativar` so reduzem o que roda e o app atende sozinho. O nome do script entra no codigo
injetado apenas como literal JSON. A pessoa gerencia em Configuracoes > Navegador (canais `userscripts:*`) e a
faixa do bloco (`WebpageScriptsStrip`) diz o que rodou no documento atual. Limites: sem `GM_xmlhttpRequest`
(pediria confirmacao propria e lista de dominios aprovada por script) nem `@require`.

## Rotinas do sistema (felixo rotina)

Uma rotina é persistência: continua rodando depois que o agente sai. Por isso o agente só propõe
(`felixo rotina propor|remover`, ações `rotina-criar` e `rotina-remover` na fila `agent-requests`, nunca
resolvidas sozinhas) e quem registra é o app. `core/routines.cjs` tem as listas fechadas (ações
`abrir-programa`, `atalho` e `ajuste`; gatilhos `diaria`, `semanal`, `uma-vez`, `ao-entrar`) e monta o XML do
Agendador de Tarefas, o plist do launchd e as unidades do systemd do usuário. O que o sistema guarda é só o
executável do app e `--rotina=<id>`, com id gerado pelo app: nenhum texto de agente vira comando, e o
programa sai do diálogo de arquivo no aceite. `routines-service.cjs` mantém `config/rotinas.json` (gravada
antes de registrar e apagada depois de remover; ilegível é erro, nunca lista vazia) e a última execução de
cada uma em `config/rotinas-execucoes/`. Em `main.cjs`, `--rotina` sai cedo: sem janela, sem GPU, sem a
trava de instância única e com `sessionData` à parte, porque o app pode estar aberto. Criar exige app
instalado e fora de pasta temporária (no AppImage o caminho é o `APPIMAGE`). Desinstalar no Windows apaga a
pasta de tarefas (`installer/instalador.nsh`, pulado na atualização). A ação `ajuste` repete uma receita de
nível `ajuste` (ver abaixo) com parâmetros validados no pedido, no aceite e de novo na hora de rodar; cada
execução passa pelo serviço das receitas, então fica no registro e pode ser desfeita.

## Ajustes do sistema (felixo sistema)

Para configurar o computador sem MCP de acesso total, o app tem uma lista fechada de receitas
(`electron/services/system-recipes/recipes.cjs`): `tema`, `inicializacao` e `rede`. Receita de ajuste tem
`ler`, `destino`, `texto` e `escrever`; aplicar é `escrever(destino)` e desfazer é `escrever(antes)`, o mesmo
caminho. Comandos saem por `execFile` com argumentos fixos (`reg.exe` pelo caminho completo do System32); os
dois scripts de PowerShell são constantes, sem nada vindo de fora (avisar a troca de tema e listar o que abre
com o Windows em UTF-8, porque o `reg.exe` estraga nome com acento). No macOS o tema e os Itens de Início
passam pelo System Events (`osascript`, com nome e caminho como argumentos do script; o pacote declara
`NSAppleEventsUsageDescription` e o entitlement `automation.apple-events`); no Linux o tema é `gsettings`
(GNOME) e os itens são os `.desktop` de `~/.config/autostart`, onde desligar grava `Hidden=true`. `service.cjs` grava
`userData/sistema/registro.jsonl` (antes, depois, quem pediu, resultado) ANTES de mexer, confere lendo de volta
e volta atrás se falhar. `felixo sistema listar|ler|historico` consulta direto; `propor` e `desfazer` só
registram `sistema-aplicar`/`sistema-desfazer` na fila `agent-requests` (nunca resolvidas sozinhas) e esperam
o clique no painel de aprovações (`system-recipes-ipc-handlers.cjs`). Receita nova não pode pedir
administrador nem mexer em segurança, contas ou instalação: o canal de hoje é o do preset leigo.

O preset "Ajustes do PC" (`execution.systemRecipesOnly`) limita o Claude ao canal: o `--settings` do terminal
leva `defaultMode: dontAsk` e `allow` só para `felixo sistema`, a leitura do contexto (`context read`, pelo
caminho do comando do app) e `--help` (`claude-statusline-service.cjs`). O que o Claude trata como só leitura
(Read, `ls` na pasta de trabalho) segue liberado; escrita, Monitor e subagentes são negados. Sem conseguir gravar as regras, o
Claude não abre. A marca fica no bloco, então reiniciar, retomar e trocar de conta a mantêm. O bloco de
conversa da conta por chave de API (`claude-api`) não recebe a trava: sem yolo, ele pergunta à pessoa. Codex e Gemini
não têm lista por comando equivalente ligada aqui: neles vale a instrução do preset e a confirmação do app.
No Windows, o app instala o comando como `felixo.cmd` e como `felixo` sem extensão, porque o Git Bash (o
shell do Claude Code) não acha o `.cmd` pelo nome curto.

## Canvas em várias telas

Uma tela extra do canvas é uma janela auxiliar (superfície destacável `screen:<n>`, ver abaixo) que desenha um **segundo `<ReactFlow>`**
(com o próprio `ReactFlowProvider`) sobre os mesmos blocos e ligações da principal. O estado dos blocos é um só (o da principal): as
telas recebem `nodes`, `edges`, `nodeTypes` e os tratadores de mudança por props (`CanvasScreens.tsx`), então mover, apagar ou
conectar numa tela vale em todas. **De cada tela são só a vista (x, y e zoom), gravada em `felixo.canvas.telas`, e a seleção.** Decisão (investigação de
15/10/2026): **uma janela por tela, nunca uma janela esticada pelos monitores**, que deixa área morta (28% num par vertical + horizontal),
usa uma escala só entre monitores de DPI diferentes e não funciona no Wayland nem com Spaces separados do macOS.

- **Processo principal** (`electron/windows/screens.cjs`, `aux-windows.cjs`): `screens:list` devolve os monitores como dados simples
  (`describeDisplays`: id, rótulo, bounds, workArea, `scaleFactor`, rotação, orientação) e se o app consegue escolher o monitor
  (`placementSupport`, falso no Wayland). `aux-window:place` põe a janela de tela (id `s-screen-…`) na `workArea` do monitor e maximiza
  (`placeOnDisplay`: `setBounds` antes de `maximize`). O gerenciador guarda em que monitor cada tela está (`getDisplayMatching`, e
  `moved`) e, em `display-removed`, **fecha as telas daquele monitor** em vez de empurrá-las para outro (a janela já teria sido
  movida pelo sistema, então só o monitor lembrado diz quem fecha). No Wayland a janela não sabe onde está
  (a posição vem 0,0): no sway com duas saídas (22/12/2026) a tela não fechou, e o compositor a levou
  para o monitor que sobrou.
- **Renderer** (`canvas/services/canvas-screens.ts`): funções puras testadas com listas de monitores fabricadas (`planScreenTargets`,
  `describeDisplay`, `rememberedScreenFor`, `positionsCenteredOn`, `viewCenterOf`) e o registro do centro de cada vista
  (`registerViewCenter`), que a principal e cada tela preenchem; mover blocos entre telas é `positionsCenteredOn(nós, ids, centro da
  vista da janela seguinte)` e a posição é gravada como a de um arrasto (`persistNode`). O canvas só monta depois de a janela existir
  (`useSuperficie().documento`); antes disso o conteúdo estaria à vista na principal.
- **Seleção por janela**: o campo `selected` do bloco e da ligação é o da principal. Cada tela guarda os seus ids fora deles
  (`useSelecaoDaTela`, só em memória) e entrega ao seu `<ReactFlow>` cópias com o `selected` dela; as mudanças `select` param na tela e
  as outras (mover, redimensionar, apagar) seguem para o canvas. O React Flow ouve `deleteKeyCode` no `document` da principal, então a
  tela usa `deleteKeyCode={null}` e trata Delete/Backspace no `document` da própria janela (`atalhoDeApagar`, `deleteElements` do
  seu fluxo, que passa pelo mesmo `onBeforeDelete`). "Mover seleção" e `Ctrl+Alt+M` levam a seleção da janela de onde partiram.
- **Menu do bloco**: o clique direito numa tela guarda o ponto do clique no estado dela e desenha ali o `NodeColorMenu` que a
  principal monta (`renderNodeMenu`, com `from` = a tela, para o "Mover para a próxima tela"). Foco e roda do menu são os da janela
  onde ele está (`documentoDe`/`janelaDe`).
- **Tela cheia por tela** (`aux-window:full-screen`, `screenFullScreen`): macOS `setSimpleFullScreen` (a nativa cria um Space, então
  as telas do canvas nascem com `fullscreenable: false` no macOS), Linux `setFullScreen`, Windows maximizar e restaurar (por isso
  `placeOnDisplay` deixa no Windows um retângulo de 80% por trás do maximizado).
- **Tela cheia do app** (`window-full-screen:*`, `electron/windows/full-screen.cjs`): `setFullScreen` da principal nos três
  sistemas. No Windows e no Linux a barra de menu é escondida à mão, e o F11 é tratado no `before-input-event`, porque o xterm
  consumia a tecla antes do menu. O renderer (`shared/tela-cheia`) marca `data-tela-cheia` no `<html>` e o CSS esconde a barra
  superior e encolhe `--felixo-topbar-height`; o enquadramento em JS (`medidasDoEstilo`) segue reservando a altura dela.
- **Estado próprio dentro do bloco**: cada vista monta o bloco de novo, e o que ele guarda fora dos props precisa
  acompanhar as outras. O editor Excalidraw só lê a cena na montagem, então funde a cena gravada por outra vista
  (`reconcileElements`); ele também ouve o arrasto no `window` da principal, e o bloco repassa os eventos da janela
  onde está. O observador do arquivo (`useFileNodeDocument`) é um por arquivo e só sai com a última vista.
- **Partes vivas**: o `<webview>` não pode estar em duas janelas, então a Página Web aparece nas telas extras como uma moldura
  (`webpage-espelho`). O card do terminal é só estado e aparece nas duas; o xterm vivo continua sob a regra de dono único.
- **Conferido em 22/12/2026** nas máquinas do GitHub, com monitor virtual vertical ao lado do horizontal: Windows (100% e
  150%), macOS e sway (Wayland). Abrir, mover terminal (mesmo PID), fechar e reabrir, desligar e religar o monitor passaram
  no app publicado. Ficaram de fora monitores físicos e o macOS com "Monitores têm Spaces separados" desligado.
- **Modo contínuo** (`canvas/services/canvas-continuous.ts`, chave no painel Telas, `felixo.canvas.telas.continuo`): as janelas
  viram vigias de um plano só. `screens:layout` (pedido) e `screens:layout-changed` (a cada mover, redimensionar ou mudança de
  monitor) dão a área de desenho de cada janela em DIP; a vista compartilhada é `canto da caixa + x, y` e o zoom é o mesmo em
  DIP, então um bloco não muda de tamanho ao atravessar além do que o sistema muda em qualquer janela. O movimento de qualquer
  janela é repassado às outras (guarda de reentrada); quando o layout muda, a principal é a âncora. A autorrolagem da borda é
  desligada. **No Windows**, o ponteiro preso à janela e levado a um monitor de outra escala chega medido com a escala de
  origem: um ouvinte em captura reescreve `clientX/Y` (`pointOnRealMonitor`, com os limites físicos de `dipToScreenRect`)
  antes de o React Flow ler; macOS e X11 não precisam. "Enquadrar todos" usa o melhor retângulo dentro da **união** das áreas
  visíveis (`fitIntoUnion`), nunca o retângulo que as envolve. Indisponível no Wayland.
- **Não conferido**: o modo contínuo em monitores de escalas diferentes (a conta do ponteiro só tem teste unitário).

## Janelas auxiliares (multijanela, mesmo renderer)

O app tem UM renderer, o da janela principal. Uma janela auxiliar e um `BrowserWindow` que a principal abre
com `window.open('about:blank', 'felixo-aux-<id>')` e onde desenha por portal do React (modelo do VS Code):
canvas, terminais e `<webview>` continuam com um estado so e mudam de janela sem reiniciar.

**Decisao (27/11/2026): arquitetura A.** A B (um renderer por janela, estado no processo principal) so volta
se algo daqui deixar de valer. Medido no Windows 11, com um PowerShell de verdade, no app empacotado v0.1.635
e no build do repositorio:

| Ponto | Resultado |
| --- | --- |
| (a) PID, historico e digitacao | mesmo PID na principal, na auxiliar e na volta; 400 linhas inteiras; nenhum `pty:kill`; 12 ciclos pelos tres caminhos de fechamento |
| (b) DPR entre monitores de escalas diferentes | medido em 22/12/2026 num Windows com dois monitores (o segundo, virtual) a 100% e 150%, arrastando com o mouse: `devicePixelRatio` 1, 1,5 e 1 de novo; na janela, 37, 36 e 37 linhas; a picture-in-picture fica em 18; na volta à gaveta nada cortado; texto desenhado na escala de cada tela. Monitor físico não testado |
| (c) estilos clonados, dev e build | mesma fonte, tamanho, cor e fundo do terminal nas duas janelas |
| (d) principal minimizada | timers (11,8/s) e quadros da auxiliar (71/s) iguais; saida do terminal 28 ms (841 ms antes de o xterm seguir a janela) |
| (e) `<webview>` na auxiliar | anexa e carrega; `will-attach-webview` chega no `webContents` da auxiliar, com `sandbox`, sem Node e sem preload pedido pelo renderer; `file:` vira `about:blank` |

- **Processo principal** (`app/electron/windows/`): `aux-windows.cjs` e o gerenciador (registro por id, opcoes
  fechadas, estado em `window.aux.<id>.state`, volta para um monitor visivel em `display-removed` e
  `display-metrics-changed`, fecha junto com a principal). `window-guards.cjs` e a fabrica unica de guardas
  (links externos, navegacao, `will-attach-webview`, zoom, foco): a principal e toda auxiliar passam por ela.
  O `setWindowOpenHandler` da principal so aceita `about:blank` com nome de quadro de prefixo fixo e id
  `[a-z0-9-]{1,40}` (maximo de 16); o resto segue a politica de links. A auxiliar nao tem preload (nao ha
  `window.felixo` nela), sandbox e contextIsolation ligados, e nao abre outras janelas.
  `getMainWindow` (`main.cjs`) nunca cai numa auxiliar.
- **Renderer** (`app/src/features/shared/janelas/multijanela.ts`): `documentoDe(no)` e `janelaDe(no)` dizem em
  que janela um elemento esta (nao use `document`/`window` globais dentro de algo que muda de janela, nem
  `instanceof Element`: cada janela tem as suas classes), `abrirJanelaAuxiliar(id)` e `clonarEstilos` (leva junto a classe, o `data-theme` e o `data-performance-mode` do `<html>`: e o que o CSS de tema e de Modo Performance le).
- **Dono unico por elemento vivo**: `TerminalSessionStore.hostOf(id)` e `moveTo(id, container)`. Trocar de
  janela e mover o xterm (`attach`), nunca `remove()` (mata o PTY).
- **Automacao**: `felixo devtools windows` lista todas as janelas e `--janela <titulo|indice>` escolhe em qual
  o comando roda (sem a opcao, a principal).
- **Terminal em janela propria** (`canvas/components/terminal-detach.ts`): a opcao "Abrir em outra janela" do menu
  "⋯" do painel da gaveta (`TerminalHeaderMenu.tsx`) abre `felixo-aux-t-<sessao>` e move o xterm vivo com `moveTo` (PID, historico e
  digitacao seguem). O painel mostra "Este terminal esta em outra janela" com "Trazer de volta"; fechar a
  janela pelo X (`pagehide`) devolve o xterm, fechar o painel fecha a janela e Reiniciar reencaixa o xterm
  novo nela. Como o JavaScript do xterm roda sempre no renderer da principal, `pty:data` e `pty:flow` ja
  chegam ao lugar certo: **nao ha roteamento por janela** nesta arquitetura (so se a decisao A x B for para
  um renderer por janela).
- **Bandeja** (`tray-controller.cjs`, Windows e Linux empacotados): o X da janela principal esconde o app na
  bandeja (as auxiliares continuam na tela, decisao de 01/12/2026) e NAO encerra os agentes; so excluir o agente do canvas ou o "Sair"
  confirmado os encerra. O "Sair" do menu da bandeja, o Ctrl+Q e o ⌘+Q passam pela
  guarda de fechamento (`close-guard.cjs`), que pergunta "encerrar N agentes?"; cancelar devolve o X ao
  comportamento de esconder. Antes de perguntar, a guarda traz a janela escondida para a frente: a pergunta e
  modal dela e, no Windows, nascia atras das outras janelas. No GNOME sem a extensao de icones (ninguem em
  `org.kde.StatusNotifierWatcher`, perguntado a cada X por `trayIconVisible`) nao ha onde desenhar o icone:
  o X nao esconde e cai na guarda. Os terminais so morrem no `will-quit`: o `before-quit` vem antes da pergunta. A
  instalacao de atualizacao nao pergunta no Windows e no Linux (o instalador ja esta rodando).
  No macOS nao ha bandeja e o app nao fica no Dock sem janela: fechar a janela pergunta (se houver terminal
  vivo) e encerra o app e os agentes (`app-lifecycle.cjs`; decisao de 22/12/2026). Em desenvolvimento, no
  release smoke e na automacao a bandeja fica desligada (o fechamento precisa encerrar o processo e liberar a
  porta do Vite); so o teste dela liga com `FELIXO_DEVTOOLS_TRAY=1` e porta de depuracao valida.
- **Sonda de abertura** (`boot-probe.cjs`): 6 s depois de cada carga da janela principal (ou aos 15 s, se ela
  nunca carregar) grava no QA Logger, escopo `main:boot-probe`, se o React montou e a fração de pixels claros da
  captura. Interface montada com a janela visível e preta em duas capturas seguidas (2 s entre elas: abrir o Chat escurece
  a janela por um instante), ou sem superfície de exibição: recarrega a interface uma vez por abertura (`recarregou`). A janela principal nasce oculta e só aparece no `ready-to-show`, já maximizada se for
  o caso (`revealWhenPainted`, limite de 3 s): mostrar e maximizar antes do primeiro quadro deixava a tela preta (Windows e macOS).
  A cada carga ela confere também se `window.felixo` existe: sem a ponte do preload, grava um erro com o locale
  (`LC_ALL`/`LC_CTYPE`/`LANG`) e o caminho do app, no QA Logger e no terminal do processo principal.
- **Picture-in-picture**: auxiliar de id `pip-<...>` (`aux-windows.cjs`, `isPipId`): nasce com 520x320 no canto
  inferior direito do monitor principal, `alwaysOnTop` e visivel em todas as areas de trabalho. O nivel do
  "por cima" e `pop-up-menu` no Windows e `floating` no resto: o `floating` do Electron poe a janela logo atras da
  barra de tarefas, e com a barra fora do topo a janela perdia o "por cima" e ia para o fundo (medido em 01/12/2026). Nenhuma auxiliar segue o `hide` da principal. Enquanto houver qualquer auxiliar, a principal
  roda com `setBackgroundThrottling(false)`: e ela quem desenha todas, e escondida teria os timers estrangulados.
- **Mosaico** (`canvas/components/terminal-mosaic.ts`, puro e testado): os paineis da gaveta sao as folhas de uma
  arvore de divisoes (`split` com direcao e proporcao), como no i3/bspwm. O agente novo divide o painel escolhido
  pelo lado mais comprido; fechar devolve o espaco ao irmao; a grade usa ceil(sqrt(n)) colunas e a ultima linha
  estica. `TerminalDrawer` desenha a arvore em porcentagem (`layoutMosaic` num quadrado de 100 000 unidades) e as
  divisorias como `role="separator"` arrastaveis (rascunho local, gravado ao soltar). O arrasto para onde o
  primeiro painel chegaria ao piso (240x120), contando as divisoes de dentro de cada lado (`clampMosaicRatio`).
  O cabecalho arrastado ate a borda de outro painel divide aquele painel; nos 16 px junto a borda da gaveta
  (`outerDropSide`) ele ganha uma coluna ou linha de fora a fora (`moveMosaicPane` sem destino), tambem sobre o proprio
  painel, fora do cabecalho dele. Mover leva o tamanho da gaveta: se as proporcoes antigas deixassem alguem abaixo
  do piso na area nova, elas sao presas a ele em vez de o mosaico empilhar.
  `terminal-drawer-panes.ts` guarda `tree` e deriva `panes` dela; teto de 8. "Tela cheia" faz a gaveta fixa cobrindo a janela.
- **Mesa de trabalho** (o mesmo mosaico): a folha diz o que mostra pelo id, um bloco do canvas ou `vazio:<uuid>`
  (conteudo excluido deixa o painel vazio). Bloco que nao e terminal continua montado no canvas e so o conteudo muda
  de lugar (`BlocoNaMesa.tsx` e `NaMesa.tsx`, `comMesaNosBlocos` em `nodeTypes`; grupo fica de fora): o cartao inteiro e desenhado dentro de
  uma caixa que vai para o painel com `moveBefore`, sem remontar, e o cartao diz "Na mesa". Nao ha portal: o React liga todos
  os ouvintes em cada conteiner de portal, e um por bloco encarecia a montagem do canvas em 60% a 70%. A Pagina Web nao pode
  mudar de lugar no DOM: a caixa vira `popover="manual"` (camada do topo, que ignora o `transform` do canvas) ancorada
  no painel por CSS anchor positioning. Como a camada do topo cobre tudo, ela some enquanto um menu, dialogo ou aviso
  cruza o painel e enquanto se arrasta um painel. Foco e atalhos de dentro do conteudo chegam ao painel por ouvintes
  na caixa (`MesaPane.tsx`), porque na arvore do React ele continua filho do bloco. Por isso a gaveta e a caixa usam
  `nokey` (Delete e setas nao chegam ao React Flow) e o clique na mesa nao seleciona o cartao. A virtualizacao segue
  ligada: so os blocos da mesa, e a Pagina Web que passou por ela, ficam montados fora da vista, marcados `dragging`
  (e o que o React Flow monta sempre); a caixa de selecao os ignora e as telas extras recebem o bloco sem a marca
  (`useMesaDeTrabalho.ts`).
- **Janela de outro programa no painel vazio** (`electron/services/window-dock/`): a janela continua sendo do
  programa dela, e o Felixo so a acompanha. A tela manda o estado inteiro por `window-dock:sync` (janela e
  retangulo do painel; sem retangulo, minimizar; fora da lista, soltar), e `window-dock-service.cjs` o traduz para
  o contrato de um adaptador por sistema (`dock`, `place`, `minimize`, `release`, eventos `closed`/`size`/`lost`;
  o comentario do modulo descreve). Cada adaptador conversa por linhas JSON com um ajudante que fica vivo
  (`window-dock-helper.cjs`), sem modulo nativo para compilar. No Windows (`window-dock-win32.cjs`) ele e um
  PowerShell (`window-dock-win32.ps1`, fora do asar). **Nunca ha
  relacao de dono entre as janelas** (juntaria as filas de entrada, e um programa travado travaria o Felixo); todo
  pedido e assincrono (`SWP_ASYNCWINDOWPOS`, `ShowWindowAsync`); enquanto ha janela encaixada o ajudante confere a
  cada 60 ms se ela fechou, se saiu do lugar (ate 4 reaplicacoes, para nao brigar em laco) e se continua logo acima
  do Felixo. O retangulo vai em pixels fisicos (`screenRect`), medido pela borda visivel (DWM), nao pelas bordas
  invisiveis do Windows 10/11. Minimiza, nunca esconde: menu ou dialogo sobre o painel, arrasto de painel, saida da
  tela cheia, zoom em outro painel, Felixo minimizado ou na bandeja. Aviso de baixo vai para um canto livre
  (`posicionarAvisos`) ou, sem canto, sai pelo sistema. O atalho de voltar (`globalShortcut`) so fica registrado
  enquanto ha janela encaixada. Fechada a entrada do ajudante (o Felixo saiu ou caiu), ele devolve cada janela. Ele
  sobe pelo `cmd` porque o Windows encerra com o app os filhos diretos do Node (o "job" da libuv), mas nao os netos.
  Morto junto com o app (a arvore inteira encerrada), as janelas continuam normais e na barra de tarefas. Nada e gravado (o identificador nao sobrevive) e
  titulos de janela nao vao para log. Prova com janelas de verdade: `window-dock-win32.integration.test.cjs` e o
  passo "janela encaixada" do smoke do mosaico (`electron/__fixtures__/window-dock-lab.*`).
- **Encaixe no macOS** (`window-dock-darwin.cjs` e `.jxa`, fora do asar): o ajudante e um `osascript` (JavaScript
  com a ponte ObjC) que mexe nas janelas pela **Acessibilidade**. A permissao e do Felixo (o filho herda), e so e
  pedida no clique (`window-dock:request-permission`, uma vez por execucao); sem ela `availability` responde
  `accessibility: false` e a imagem ao vivo continua oferecida. O macOS nao deixa por a janela de outro programa
  acima da janela ativa: quando o Felixo fica por cima de uma encaixada, o ajudante levanta a encaixada
  (`AXRaise`) e avisa `restack`, e o processo principal poe o **Felixo** logo acima da primeira janela que esta
  abaixo dela (`BrowserWindow.moveAbove`), sem perder o foco. Dialogo preso (`sheet-begin`) e tela cheia do sistema
  minimizam as encaixadas, mas o `hide` de janela so coberta por outra (ela segue
  `isVisible`) e ignorado; a lista so traz janelas de programas do Dock no Espaco atual ou minimizadas. Retangulos
  em pontos, sem escala (`screenRect`). Prova com janelas de verdade: `window-dock-darwin.integration.test.cjs`
  (`electron/__fixtures__/window-dock-lab-mac.cjs`).
- **Encaixe no Linux** (`window-dock-linux.cjs` e `linux/`): o ajudante e o proprio binario do app como Node
  (`linux/helper.cjs`, `ELECTRON_RUN_AS_NODE`). `core.cjs` faz o que e igual em todo lugar (guardar como estava,
  por sobre o painel, conferir a cada 200 ms enquanto ha encaixada, ate 4 reaplicacoes e so com a janela parada,
  devolver) e um driver por ambiente faz o resto: `x11.py` (EWMH com a libX11, por `python3`, fora do asar), sway
  (`swaymsg`; minimizar e o scratchpad), Hyprland (`hyprctl`, sintaxe classica ou Lua; minimizar e
  `special:felixo`), KDE (`kwin-script.js` carregado no KWin, que pergunta o proximo pedido por D-Bus) e GNOME
  (extensao em `linux/gnome-extension/`). No Wayland o app nao sabe onde esta: a posicao vem do compositor, somada
  ao deslocamento do conteudo (`getContentBounds` menos `getBounds`); no X11 o retangulo vai em pixels da tela.
  A **extensao do GNOME** so e instalada ou removida apos um dialogo do processo principal, expoe um metodo no D-Bus
  da sessao e so atende o executavel gravado na instalacao que seja (ou tenha sido aberto por) dono de uma janela;
  quando quem chamou some, ela devolve as janelas. O atalho de voltar usa o portal `GlobalShortcutsPortal`, onde
  o sistema tiver. `dbus.cjs` e o cliente D-Bus minimo (o Node nao traz um). Sem adaptador, o painel diz por que e
  oferece a imagem ao vivo. Testes: `window-dock-linux.test.cjs` (arvore do sway gravada).
- **Imagem ao vivo onde nao ha encaixe** (`window-live.cjs`, `useImagemAoVivo.ts`): quando `availability` responde
  `available: false`, o painel vazio (so em tela cheia) oferece a janela pela captura do Electron. A tela escolhe a
  janela (`window-dock:live-choose`) e chama `getDisplayMedia`; o `setDisplayMediaRequestHandler` da sessao padrao so
  entrega a captura para o quadro principal do app, uma vez por escolha, e as sessoes dos sites ficam sem captura. No
  Wayland nao ha lista (`picker: true`): o pedido abre o seletor do sistema, uma vez a cada captura. Video sem som, ate
  15 quadros por segundo; as faixas sao paradas ao fechar ou recolher o painel, por um bloco, sair da tela cheia, zoom
  em outro painel ou Felixo escondido, e nada volta sozinho. O clique chama `window-dock:live-raise`: X11 com `wmctrl`
  ou `xdotool`, macOS abrindo o `.app` dono da janela (sem Acessibilidade); no Wayland o painel explica. Nada e gravado.
- **O xterm segue a janela**: mover o elemento nao basta. `TerminalSessionStore` chama `open()` de novo a cada
  mudanca de hospedeiro (num terminal aberto, so troca a janela de que saem o quadro de animacao, o DPR e os
  observadores) e `release(id)` devolve o xterm a principal ANTES de uma janela fechar. Sem a primeira, com a
  principal minimizada a saida atrasava ~0,8 s; um xterm apontando para janela fechada derrubou o renderer.
- **Menus abrem na janela de quem chamou**: o pedido do menu de link leva o `documento`. A trava
  `shared/janelas/codigo-destacavel.test.ts` reprova `document.body`, `window.addEventListener` e `instanceof Node`
  novos no codigo do terminal; elemento que passar a ser destacavel entra na lista dela.
- **Reabertura** (`canvas/components/detached-windows-memory.ts`): o renderer lembra quem estava destacado e em que
  modo; a posicao e o tamanho ficam em `window.aux.<id>.state`. Na partida a gaveta abre esses paineis (ate o teto
  dela) e cada um destaca o seu quando o terminal existe. O X da janela so esquece depois de 2 s, porque sair do app
  tambem fecha as janelas. Ao Sair com agente rodando a principal fica segura para perguntar, e o Electron fecharia as
  outras mesmo assim (no macOS, antes dela): a guarda (`close-guard.cjs`) segura tambem as auxiliares ate a resposta.
  Recarregar ou travar a principal fecha as auxiliares (`aux-windows.cjs`), que reabrem.
- **Superficie destacavel** (`shared/janelas/SuperficieDestacavel.tsx`): painel de ferramenta (todo `CanvasPanel`),
  Elementos, Mini Map, nota, arquivo e Pagina Web. O conteudo e desenhado por portal num elemento que so muda de
  lugar, entao nao remonta: estado, rolagem e rascunho seguem. Quem esta la dentro pergunta por `useSuperficie()`
  (documento da janela, destacar, voltar). `superficies.ts` lembra quem esta fora e o "por cima"
  (`felixo.canvas.superficies-destacadas`) e reabre na partida; bloco apagado e esquecido.
- **Comandos da janela** (`aux-window:capabilities|set-on-top|focus|show-main`, preload `auxWindows`): o mesmo nivel
  do PiP para o "por cima", desligado por padrao e recusado no Wayland. A auxiliar nao tem o menu do app.
- **`<webview>` e documento**: movido de documento ou destruido junto com a janela ele derruba o app (medido ao
  recarregar com a Pagina Web destacada). A superficie remove os `<webview>` antes de mover, no `pagehide` da
  auxiliar e no `beforeunload` da principal; o bloco cria outro no documento certo, e por isso a pagina recarrega.
- **Historico que atravessa a troca** (`electron/services/webview-history.cjs`): antes de tirar o `<webview>`, a
  superficie manda o processo principal ler o historico do guest (`webview-history:keep`, sincrono). No attach do
  guest novo, da mesma sessao e endereco em ate 10 s, o `src` sai e entra `navigationHistory.restore`, que traz
  voltar/avancar, rolagem e campos (`pageState`). Nada volta ao renderer nem vai para o disco. Nao voltam: senha
  digitada, `contenteditable`, memoria JS e `sessionStorage`. O `pageState` e gravado com ate 1 s de atraso na
  pagina visivel e 5 s na escondida. `WebContentsView` moveria a pagina inteira viva, mas foi medido e recusado:
  e pintado por cima de todo o DOM (menus, avisos, outros blocos) e nao acompanha o zoom em CSS do canvas.
- **Virtualizacao**: com um bloco destacado o canvas nao usa `onlyRenderVisibleElements` (sair da tela
  desmontaria o bloco e esvaziaria a janela).
- **Mosaico lembrado** (`drawer-panes-memory.ts`, `felixo.canvas.mosaico`): salvo a cada mudanca, restaurado uma
  vez por execucao antes das janelas lembradas; agente que sumiu sai e o irmao herda o espaco.
- **Encaixar arrastando** (so Windows): enquanto uma destacada e arrastada (`will-move`), o processo principal manda a
  principal desenhar um alvo pequeno no alto do conteudo (`aux-window:dock-hint`, `shared/janelas/AlvoDeEncaixe.tsx`)
  e, com o cursor em cima, deixa a janela arrastada translucida e troca o titulo dela. Soltar ali (`moved`) fecha a
  janela, e o conteudo volta pelo mesmo caminho do X. Pegar a janela ja em cima do alvo, passar por ele ou cancelar
  com Esc nao encaixa; a tela do canvas fica de fora. No macOS o `moved` e o proprio `move` (nao ha fim de arrasto)
  e no Linux nao existe: la a volta e pelo botao, atalho ou X.
- **Wayland**: a posicao salva nao vale (o compositor decide).

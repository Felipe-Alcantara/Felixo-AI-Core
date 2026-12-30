# Auditoria de performance — Felixo AI Core

Última revisão: 2026-09-12  
Escopo: renderer do Canvas, terminal/xterm, carregamento do bundle e árvore de
processos Electron.

Este documento separa medições reais de hipóteses. Números sem uma execução
registrada ficam como **NÃO MEDIDO**.

## Contexto da medição

- Windows `10.0.19045`, x64
- 12 CPUs lógicas, 16.310 MiB de RAM
- Node `v24.18.0`, Electron `41.10.7`, xterm `6.0.0`
- Renderer dos benchmarks: viewport `1592×948`, device pixel ratio `1`
- App observado: árvore Electron de desenvolvimento com raiz PID `21896`
- A árvore de desenvolvimento tinha 7 processos; as amostras de memória
  abaixo somam a árvore inteira, não apenas o renderer.

## Mapa de execução auditado

```text
Electron main
├── janelas e ciclo de vida
├── IPC / preload tipado
├── PTY, node-pty e processos de agentes
├── persistência SQLite / preferências
└── serviços de arquivos, Git, modelos e automação
        │
        ▼
React renderer
├── App → CanvasView (rota principal, lazy)
├── CanvasSurfacesProvider (painéis, viewport e dimensões)
├── React Flow (nodes, edges, culling e minimap)
├── TerminalNode → TerminalSessionStore → xterm
├── CanvasToolPanels (ferramentas sob demanda)
└── camada ambiental CSS/SVG (decorativa, sem dados do grafo)
```

Decisões já saudáveis encontradas durante a auditoria:

- `onlyRenderVisibleElements` já está ativo no React Flow.
- O índice de conexões evita buscas completas repetidas por aresta.
- Nodes de terminal são memoizados e a sessão viva fica fora da árvore React.
- Saída de terminal é limitada por política de chunks/scrollback e preserva
  integridade no attach/detach/resume.
- Chat legado, Markdown pesado, Excalidraw e painéis raros entram por chunks
  sob demanda.
- A assinatura usada para distinguir trabalho real de spinner só publica
  transições relevantes; não há atualização React por byte de saída.

## Baseline observado

### Canvas / React Profiler

O benchmark de conexões compara duas projeções do mesmo fixture (busca
baseline versus índice). Ele não é um antes/depois isolado do patch ambiental;
serve para localizar a escala do Canvas e confirmar a área de maior custo.

| Fixture | Cenário | p50 | p95 | Heap Δ p95 | DOM |
|---|---|---:|---:|---:|---:|
| 100 nodes | render baseline | 43,85 ms | 45,515 ms | 6.106.981 B | 65 |
| 100 nodes | render indexado | 23,85 ms | 27,135 ms | 4.225.626 B | 65 |
| 100 nodes | drag baseline/indexado | 0,60 / 0,50 ms | 0,69 / 0,50 ms | 6.299.835 / 4.704.709 B | 65 |
| 500 nodes | render baseline | 108,30 ms | 133,68 ms | 7.825.010 B | 145 |
| 500 nodes | render indexado | 104,40 ms | 132,48 ms | 7.861.359 B | 145 |
| 500 nodes | drag baseline/indexado | 2,90 / 1,05 ms | 2,90 / 1,275 ms | 8.707.464 / 8.169.145 B | 145 |

Conclusão: o caminho normal de drag fica abaixo do orçamento de um frame no
fixture, mas o mount inicial de 500 nodes é naturalmente pesado e continua
acima de `16,67 ms`. Isso permanece um gargalo conhecido, não escondido.

### Terminal / xterm

Os cenários reduzidos escreveram 1.000 linhas por sessão, com 1 e 5 sessões.
As duas rodadas preservaram todas as linhas, o trecho final e o attach/detach.
As diferenças de tempo abaixo não devem ser tratadas como ganho do patch
ambiental, pois são janelas Electron novas e o cenário mede a política de
scrollback já existente.

| Rodada | Sessões | Política | Frame p50/p95 | Write p50/p95 | RSS renderer p95 |
|---|---:|---|---:|---:|---:|
| Antes | 1 | current / 5.000 | 6,9 / 7,0 ms | 5,3 / 7,96 ms | 133,006 MiB |
| Depois | 1 | current / 5.000 | 6,9 / 7,0 ms | 5,4 / 8,04 ms | 132,277 MiB |
| Antes | 5 | current / 5.000 | 7,0 / 27,7 ms | 5,8 / 17,57 ms | 186,103 MiB |
| Depois | 5 | current / 5.000 | 16,7 / 33,22 ms | 6,1 / 16,28 ms | 176,596 MiB |

O teste de saída de CLI em cenário curto também preservou DOM máximo (`27 →
27`) e heap p95 praticamente estável (`1.192.191 → 1.194.147 B`), sem perda
de chunks. A variação de p95 não é suficiente para declarar regressão do
produto com duas repetições.

### Idle da árvore Electron

Uma amostra de 15 segundos com a mesma raiz de desenvolvimento registrou:

| Métrica | Antes | Depois |
|---|---:|---:|
| CPU acumulada em 15 s | 0,000 s | 0,047 s |
| Working set da árvore | 557,8 MiB | 549,6 MiB |
| Private bytes da árvore | 499,2 MiB | 491,3 MiB |

Isso representa uma observação daquele estado da máquina, não uma garantia
universal. O custo de CPU ficou próximo de zero; a amostra posterior equivale
a aproximadamente `0,31%` de um core durante 15 s.

### Bundle e carregamento

O build posterior produziu:

- `10.137.916` bytes em `dist`;
- `201` assets JavaScript inventariados;
- entry inicial de `197.489` bytes;
- `0` referências de asset ausentes.

Os maiores chunks continuam sendo Excalidraw, runtime compartilhado,
Markdown/cytoscape e terminal. Eles já estão fora do caminho inicial quando a
arquitetura permite.

Startup real empacotado, primeira interação e abertura de Fetch All: **NÃO
MEDIDO**. A bancada `bundle-load-benchmark.cjs` conseguiu inventariar os
assets, mas o renderer empacotado falhou ao executar o script de medição em
duas tentativas nesta máquina Windows; a limpeza do perfil temporário também
encontrou `EPERM`. O erro foi mantido como limitação, não convertido em
latência falsa.

## Otimizações aplicadas nesta passada

1. A textura de grain da atmosfera saiu de um SVG com `feTurbulence` em tela
   inteira e virou um padrão CSS estático microscópico. A composição continua
   autoral e visualmente sutil, sem filtro procedural recalculado.
2. A rota ambiental superior deixou de usar animação CSS infinita. As rotas
   são composição estática e não consomem uma atualização contínua quando o
   app está ocioso, desfocado ou minimizado.
3. O callback de movimento do React Flow agora atualiza o percentual de zoom
   somente quando o valor arredondado mudou. Pan/drag não gera state update de
   zoom redundante.
4. Foi removido um `console.log` diagnóstico que copiava recortes de saída do
   terminal a cada mudança significativa. A lógica de assinatura, status,
   idle check e notificações permanece igual.
5. As transições de drawer, painel, toolbar, menus e dock foram reduzidas para
   uma faixa de aproximadamente `140–240 ms`. O feedback continua animado,
   mas nenhuma abertura fica aguardando uma coreografia longa.
6. O arrasto direto de nodes desabilita easing de posição durante o gesto. As
   duas bordas redimensionáveis coalescem eventos em `requestAnimationFrame` e
   ainda aplicam a última posição no `mouseup`, mantendo o movimento aderente
   ao ponteiro sem uma atualização React por evento de mouse.

Nenhuma dessas mudanças altera contratos de IPC, criação de PTY, persistência,
seleção, conexão, expansão de sidebar, ferramentas, arquivos ou agents.

## Guardrails para próximas mudanças

- Não adicionar loop `requestAnimationFrame`, `setInterval` ou polling para
  decoração. Se houver movimento futuro, ele deve ser orientado a estado e
  desligar com `prefers-reduced-motion`.
- Não usar `feTurbulence`, `backdrop-filter` amplo, blur gigante ou glow em
  centenas de elementos do canvas.
- Não serializar o grafo inteiro em `mousemove`, `onMove` ou cada frame.
- Não ligar a saída de cada byte do terminal a state React global.
- Manter nodes fora do viewport podados e evitar que uma mudança local invalide
  sidebar, inspector e todos os nodes.
- Batching de output deve preservar ordem, replay, attach/detach e limite de
  memória; qualquer alteração precisa rodar as bancadas de terminal.
- `will-change` só pode existir durante uma transição real, nunca como padrão
  em toda a superfície.
- Toda nova camada ambiental deve ser validada em canvas vazio e canvas cheio.

## Modo Performance (2026-09-13)

Motivo: feedback direto de um usuário com notebook mais fraco relatando o app
pesado. Em vez de só ajustar internamente, a saída ficou visível e sob
controle da pessoa: um interruptor em Configurações (logo abaixo do tema,
tanto no canvas quanto no chat), persistido em `localStorage` e aplicado via
`data-performance-mode` no elemento raiz — sem reload, sem reiniciar
terminal.

A preferência atual usa `felixo-ai-core.performance-mode.v1`. Na primeira
leitura, `on` ou `off` da chave antiga `felixo-ai-core.performance-mode` é
migrado sem mudar a escolha; sem um valor válido, Normal continua sendo o
padrão.

Quando ligado, corta apenas decoração e coreografia, nunca dado ou contrato:

- O céu animado do canvas (`CanvasAmbientLayer`) não monta: ~1.280 sombras de
  estrela e a camada de compositor que as anima somem, não só a animação.
- O minimapa do React Flow não monta.
- Painéis, menus, docas, toolbar, controles de formulário e o pulso da aresta
  ativa perdem transição/animação — o mesmo corte que `prefers-reduced-motion`
  já aplicava, agora também disponível por escolha manual (`index.css`, blocos
  logo após cada `@media (prefers-reduced-motion: reduce)`).
- `useDeferredExpansionPanel` para de esperar uma animação que não vai rodar.
- O painel **Limites e uso** permanece visível; a atualização automática passa
  de 30 segundos para 5 minutos. O botão **Atualizar** continua disponível, e
  uma consulta já iniciada não é cancelada quando o modo muda.

Fora do escopo desta passada, de propósito: scrollback do xterm, política de
batching de saída do terminal e modo gráfico (GPU/software, que já tem seu
próprio controle em "Renderização e recuperação"). Nenhum dado, replay,
attach/detach ou contrato de IPC muda.

## Reexecução

Na pasta `app/`:

```powershell
npm run typecheck:full
npm run build
$env:VITE_DEV_SERVER_URL='http://127.0.0.1:5173'
npx electron scripts/canvas-connection-performance.cjs --sizes=100,500 --scenarios=render-inicial,drag --iterations=2 --out=../docs/performance/after-canvas-dev.json
npx electron scripts/terminal-output-performance.cjs --scenarios=curta --iterations=2 --out=../docs/performance/after-terminal-output-dev.json
```

As duas bancadas aceitam `--performance-modes=normal,performance` e usam essa
matriz por padrão, cruzada com o modo de dados de cada uma. O benchmark de
conexões verifica o atributo visual e o minimapa no fixture React Flow; o de
saída do terminal verifica o painel, a transição de largura e os logs durante a
troca de modo. Eles isolam subsistemas e não substituem
`npm run benchmark:ui-render`, que mede o app completo. Para simular uma CPU
mais lenta com o app real e o tutorial aberto:

```powershell
npx vite build
node scripts/ui-render-performance.cjs --gpu=padrao --cpu-throttle=4 --onboarding --rounds=3 --out=../docs/performance/ui-render-throttled.json
```

O throttling usa CDP e é uma simulação; ele não substitui uma medição em um
notebook físico de referência. O harness da UI agora também mede um checkout
histórico em modo Normal: `--legacy-baseline=<hash>` valida o commit informado,
usa o marcador antigo do canvas e registra que aquela versão não tinha o toggle.
Para comparar com o código imediatamente anterior a `44f8cec`, use seu pai
`b9e3555` e a mesma carga, GPU e throttle nas duas execuções.

No PowerShell, com o comando rodado a partir da pasta `app/` do checkout atual:

```powershell
$baseline = Join-Path $env:TEMP 'felixo-perf-baseline-b9e3555'
git worktree add --detach $baseline b9e3555
Push-Location "$baseline\app"
npm ci
npx vite build
Pop-Location
node scripts/ui-render-performance.cjs "--app-dir=$baseline\app" --legacy-baseline=b9e3555 --render=software --rounds=5 --warmup=1 --duration-ms=3000 --nodes=48 --cpu-throttle=4 "--out=$env:TEMP\felixo-baseline.json"
node scripts/ui-render-performance.cjs --render=software --rounds=5 --warmup=1 --duration-ms=3000 --nodes=48 --cpu-throttle=4 "--out=$env:TEMP\felixo-current.json"
```

A execução local de 03/11/2026 (Windows x64, AMD Radeon integrada, CDP throttle
4×, 48 blocos, tutorial aberto, 3 rodadas de 3 s) mediu 16,33 FPS e quadro p95
de 133,1 ms em Normal; em Performance, 35,33 FPS e 83,1 ms. O estilo por quadro
caiu de 22,97 para 1,512 ms. A configuração completa e os limites da medição
estão em [Política de performance](../projeto/POLITICA-PERFORMANCE.md).

**Comparação histórica local (03/11/2026).** Windows x64, mesma instância do
Microsoft Basic Render Driver (renderização por software), CDP `cpuThrottle=4`,
48 nós/31 arestas, três rodadas de 3 s por condição, um aquecimento, tutorial
fechado e dois toggles da barra/sidebar por rodada. A referência é `b9e3555`,
pai de `44f8cec`; a versão atual é `f11da68`.

| Versão e modo | FPS | Quadro p95 | Estilo por quadro | Long tasks por rodada |
|---|---:|---:|---:|---:|
| `b9e3555` Normal | 58,00 | 33,3 ms | 0,948 ms | 0 |
| `f11da68` Normal | 19,67 | 116,57 ms | 19,203 ms | 27 |
| `f11da68` Performance | 36,33 | 66,6 ms | 1,282 ms | 15 |

Performance elevou o FPS em 85% frente ao Normal atual, reduziu o p95 em 43% e
o estilo por quadro em 93%. Ainda ficou 37% abaixo do FPS e 100% acima do p95
da referência histórica; o estilo por quadro ficou 35% maior. Portanto, o
ganho dentro da versão atual está confirmado, mas o critério de igualar ou
superar o baseline pré-`44f8cec` **não foi atendido**. É uma rodada exploratória
com CPU simulada e rasterização por software, não uma prova em notebook físico;
a otimização e a validação em hardware real seguem em acompanhamento. Os
relatórios JSON brutos ficaram no diretório temporário local e não foram
adicionados ao repositório.

**Comparação calibrada final (03/11/2026).** Esta tabela substitui os números
exploratórios de três rodadas acima: o harness passou a exigir dois toggles
de estado concluídos por rodada e calcula FPS usando o tempo real amostrado,
incluindo o tempo de interação, em vez de dividir pela duração configurada.
Ambas as execuções usaram Windows x64, Microsoft Basic Render Driver por
software, CDP cpuThrottle=4, 48 nós/31 arestas, um aquecimento, cinco rodadas
de 3 s e tutorial fechado. A carga do host oscilou entre 18% e 54% durante a
sessão; repita no notebook físico de referência antes de generalizar o ganho.

| Versão e modo | FPS | Quadro p95 | Estilo por quadro | Paint por quadro |
|---|---:|---:|---:|---:|
| b9e3555 Normal | 42,18 | 49,975 ms | 1,442 ms | 4,106 ms |
| atual Normal | 18,21 | 114,01 ms | 17,514 ms | 8,066 ms |
| atual Performance | 43,88 | 49,9 ms | 0,892 ms | 4,257 ms |

No estado atual, Performance ficou 4,0% acima do baseline em FPS, 0,075 ms
abaixo no p95 e 38,1% abaixo no custo de estilo por quadro. Frente ao Normal
atual, o modo aumentou o FPS em 141%, reduziu o p95 em 56% e o estilo por
quadro em 94,9%. O custo de paint por quadro ainda ficou 3,7% acima do
baseline; esse diagnóstico não faz parte dos três limites explícitos da task.
Cada amostra registrou dois toggles concluídos. O commit
[f23da83](https://github.com/Felipe-Alcantara/Felixo-AI-Core/commit/f23da833be85c392bcb23796cfc2c3e1705a69c4)
fez a calibração e a alteração medida: Performance deixa de montar a grade
pontilhada do React Flow; nós, conexões, seleção e arraste continuam
disponíveis. A versão histórica usa o
controle de toolbar equivalente porque ainda não tinha a sidebar atual.

### Roteiro: validar o baseline no notebook físico de referência

Pendente: a rodada acima foi por software e não vale como teste físico. No
notebook, na tomada, com navegador, IDE e outros agentes fechados, plano de
energia fixo e a janela do app visível (escondida, o `requestAnimationFrame`
é estrangulado). Sem `--render=software`: o padrão usa a GPU. Em PowerShell:

```powershell
# 1. Preparar os dois builds (o baseline precisa de npm ci e vite build próprios)
$baseline = Join-Path $env:TEMP 'felixo-perf-baseline-b9e3555'
git worktree add --detach $baseline b9e3555
Push-Location "$baseline\app"; npm ci; npx vite build; Pop-Location
Push-Location app; npx vite build; Pop-Location   # a partir da raiz do checkout atual

# 2. Medir (da pasta app/): mesmo cenário nos dois; 3 repetições do par, se o tempo deixar
$out = Join-Path $env:TEMP 'felixo-validacao'; New-Item -ItemType Directory -Force $out | Out-Null
$medida = '--rounds=5','--warmup=1','--duration-ms=3000','--nodes=48','--cpu-throttle=4'
node scripts/ui-render-performance.cjs "--app-dir=$baseline\app" --legacy-baseline=b9e3555 @medida "--out=$out\baseline.json"
node scripts/ui-render-performance.cjs @medida "--out=$out\atual.json"

# 3. Juntar tudo num arquivo (hardware, GPU/driver, backend, rodadas, veredito)
node scripts/ui-render-compare.cjs "--baseline=$out\baseline.json" "--current=$out\atual.json" "--out=$out\validacao.json"
```

O `ui-render-compare.cjs` grava `validacao.json` e `validacao.md` e sai com 0
só se o veredito for `aprovado`. Ele marca `invalido` (e não compara) quando o
renderer é de software ou sem GPU ativa, quando a configuração difere entre os
dois JSONs ou quando falta o par de toggles. Critério: em pelo menos 3 rodadas
Performance, FPS >= baseline, quadro p95 <= baseline e estilo por quadro <=
baseline (mediana do baseline). Se o driver cair para software, repita os dois
passos com `--render=software`, registre isso e mantenha a validação física
aberta.

Depois: anexe `baseline.json`, `atual.json`, `validacao.json` e `validacao.md`
à task, preencha na `validacao.md` a alimentação e a carga de fundo (o script
não as lê) e copie hardware, driver, backend e resultados para esta página e
para a [Política de performance](../projeto/POLITICA-PERFORMANCE.md). Limpe com
`git worktree remove --force $baseline`.

Artefatos desta auditoria:

- [baseline-canvas-dev.json](baseline-canvas-dev.json)
- [after-canvas-dev.json](after-canvas-dev.json)
- [baseline-terminal-output-dev.json](baseline-terminal-output-dev.json)
- [after-terminal-output-dev.json](after-terminal-output-dev.json)
- [baseline-terminal-scrollback.json](baseline-terminal-scrollback.json)
- [after-terminal-scrollback.json](after-terminal-scrollback.json)
- [baseline-bundle.json](baseline-bundle.json)
- [after-bundle.json](after-bundle.json)

Os JSONs de bundle incluem o inventário de assets mesmo quando a parte de
startup falhou. Os JSONs são evidência bruta; este documento é a interpretação
com as limitações acima.

## Validação desta passada

- TypeScript completo: passou.
- Build Vite: passou; o aviso de chunks grandes existente permanece.
- ESLint: passou com os dois warnings React pré-existentes em
  `features/chat/components/SearchPanel.tsx`; nenhum erro.
- Suíte frontend completa: passou — `90` arquivos, `836` testes e `1` skip.
- `git diff --check`: passou; o repositório tem alterações prévias amplas e
  não foi resetado.
- Input latency humana/frame time durante gesto: **NÃO MEDIDO** nesta rodada;
  a garantia aqui é estrutural (sem easing no drag e batching por frame), não
  uma promessa de milissegundos para todo hardware.

## Estado real com terminais e gaveta (2026-11-11)

A linha "Input latency humana/frame time durante gesto: **NÃO MEDIDO**" acima
deixou de valer para o canvas: a bancada `npm run benchmark:many-agents` mede,
no app de produção com 20 agentes transmitindo e 300 blocos, frame, long task,
entrada → quadro e **tecla → eco** em três fases (gaveta fechada, gaveta aberta
e arrasto), mais os blocos montados fora da área do canvas e as mutações de DOM
dentro deles. Resultados, procedimento e o gate entre commits (que agora
compara frame p95, long task p95 e tecla → eco p95, pela mediana de três
rodadas de cada lado) estão em `app/benchmarks/README.md`, seções "Muitos
agentes no mesmo renderer" e "Gate de regressão entre commits".

Baseline local do Windows (16 núcleos, 13,8 GiB), mediana de 3 rodadas no
`main` `c064518`: gaveta fechada frame p95 33,3 ms e long task p95 63,6 ms;
gaveta aberta 49,8 ms, 86,0 ms e tecla → eco p95 108,9 ms; arrasto 16,7 ms e
66,0 ms. Os três relatórios estão em
`baseline-canvas-many-agents-win32-{1,2,3}.json`, nesta pasta.

A sessão longa de heap (`npm run benchmark:canvas-heap-session`) passou a ler o
RSS da árvore de processos também no Windows (`Win32_Process` pelo PowerShell,
no mesmo formato do `ps`).

## Sessão longa de heap: matriz fechada (2026-12-30)

`npm run benchmark:canvas-heap-session -- --terminals=20 --webviews=3 --duration-minutes=120 --out-dir=<pasta>`,
em máquinas Linux do GitHub (4 núcleos, 16 GB), perfil descartável. Cada
terminal nasce com 20 mil linhas de histórico; a carga é um `echo` por minuto,
pela gaveta, um terminal de cada vez. `--packaged=<executável>` mede o app
empacotado. "Carga" vai do minuto ~20 (todos os terminais já usados) ao fim.

| Rodada | Fixture | Fim da carga | Heap por hora | Depois de limpar | Processos |
| --- | ---: | ---: | ---: | ---: | --- |
| Fonte, antes da correção (3×) | 95,4–95,9 MiB | 100,5–100,7 MiB | +1,5 a 1,6% | 41,8–42,0 MiB | 7 → 30 → 7 |
| Empacotado, antes (3×) | 66,1 MiB | 71,1 MiB | +2,1% | 19,5 MiB | 7 → 30 → 7 |
| Fonte, com a correção (3×) | 95,1–95,4 MiB | 98,7–98,8 MiB | +0,7% | 39,8–39,9 MiB | 7 → 30 → 7 |
| Empacotado, com a correção (3×) | 65,7 MiB | 69,1 MiB | +0,9 a 1,1% | 17,4 MiB | 7 → 30 → 7 |

- Nós DOM e listeners não mudaram em nenhuma amostra da carga (9.315 e 2.970
  pela fonte, 9.384 e 2.967 no pacote).
- **Vazamento achado e corrigido:** cada abrir e fechar da gaveta prendia quatro
  gerações do `CanvasView` (172 → 527 em 98 minutos, e "Limpar canvas" não
  soltava). Com a correção, 15 → 14. No pacote, a segunda hora caiu de 1,15 para
  0,32 MiB por hora, e a primeira, que ainda inclui a compilação do código, de
  5,0 para 3,7 a 3,9%.
- O heap depois de limpar não volta à linha de base (8,7 MiB no pacote): a maior
  parte é código já compilado. Nenhum terminal nem histórico fica.
- **RSS, sem explicação completa:** a árvore cresce 3,5% por hora no pacote e
  5,7 a 5,9% pela fonte, desacelerando, com ou sem a correção. No pacote, metade
  é o renderer do app e metade são as três páginas de teste.

As duas sessões de setembro usavam uma conexão nova por comando, e cada uma
deixa um contexto V8 na página (com aquele roteiro, 4 → 61 em três minutos). O
heap delas (49,9 → 77,2 MiB em 60 minutos) inclui a própria ferramenta e não se
compara com esta tabela.

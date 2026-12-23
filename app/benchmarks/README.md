# Benchmark de scrollback do terminal

Esta bancada mede os custos que podem ser confundidos quando há vários
terminais abertos:

- `native-pty`: processos `node-pty`, entrega de bytes, latência da primeira
  saída e RSS dos filhos, sem criar xterm;
- `renderer-xterm`: buffers visuais xterm, escrita, frames, long tasks,
  attach/detach, fechamento e replay de resume.

O histórico visual do xterm não é o mesmo que o replay em memória do processo
principal. Hoje o manager mantém até 200.000 caracteres para reanexar uma
sessão. O xterm usa 20.000 linhas até 9 terminais e 5.000 linhas quando um
canvas já tem 10 ou mais terminais; o limite é escolhido quando a sessão nasce
e não muda depois, para nunca apagar histórico existente silenciosamente.

O terminal avisa no cartão e na gaveta quando o histórico visual passa de 80%
da capacidade (linhas visíveis + scrollback, contadas em linhas visuais do
buffer normal) e de novo quando chega nela. O replay do processo principal
(até 200.000 caracteres) só é reaplicado quando o terminal é recriado
(recarregar a janela ou voltar do Chat) — reabrir a gaveta não reaplica nada.
Com linhas longas ele tem menos linhas que o histórico visual (cerca de 1.700
de 120 colunas); com linhas curtas pode ter mais. As ações Copiar e Handoff
continuam deliberadamente limitadas ao trecho visual atualmente disponível.

## Como executar

Em Linux, com um display virtual:

```bash
xvfb-run -a npm run benchmark:terminal -- --out=/tmp/felixo-terminal-scrollback.json
```

Para uma verificação menor que falha se houver perda de saída:

```bash
xvfb-run -a npm run benchmark:terminal -- \
  --counts=1,5,10,20 --scrollbacks=5000,20000 \
  --lines=128 --native-lines=128 --check
```

O `--check` padrão mede também a política adaptativa: compara o baseline fixo
de 20.000 com o limite compacto nos cenários de 10 e 20 sessões. Além de
contagem e resume não vazio, o check lê marcadores de identidade no xterm,
verifica que o trecho final é contíguo e confirma que attach/detach não o
modifica. O **tempo** de resume não reprova (decisão de 22/12/2026): o teto de
25% era menor que o ruído do runner (ver "Ruído medido no `Nightly`" abaixo).
Para ver uma regressão de resume, compare `resumeMs` entre `current` e
`adaptive`, ou entre noites, no JSON do artefato. Quando o
relatório contém `heapBefore` e `heapAfterStream`, o ganho de memória é
validado pelo delta de heap durante o stream. Isso evita um falso negativo
quando o working set do Chromium fica retido entre cenários no mesmo renderer;
relatórios antigos continuam usando RSS como fallback. Para validar o ganho de
memória, use pelo menos uma carga maior que o limite compacto, por exemplo
`--lines=8000`.

No `Nightly` (job `medicoes`), o mesmo comando roda nos quatro runners
suportados; saiu do CI de cada push no PR #124. Linux usa `xvfb-run`;
Windows e macOS abrem o Electron nativamente. Os JSONs são publicados como
artefatos do job para comparar p95 de RSS do renderer, latência de resume e
qualquer diferença de retenção entre sistemas.

Os limites das opções são deliberados: a bancada não aceita mais de 20
sessões, 50.000 linhas de scrollback ou 30.000 linhas por sessão. A coleta de
heap é habilitada pelo script npm e é forçada entre cenários para reduzir a
contaminação de uma rodada pela anterior.

## Baseline medido em 31/08/2026

Host: Linux x64, kernel `7.0.0-30-generic`, 4 CPUs, 11.6 GiB de RAM, Node
24.15.0, Electron 41.3.0 e xterm 6.0.0. A matriz usou 1/5/10/20 sessões,
8.000 linhas por terminal no renderer, 500 linhas por PTY nativo, 120 colunas,
prompts de 4.096 caracteres a cada 2.000 linhas, saída ativa em metade das
sessões e amostragem de 250 ms. Os valores são p50/p95 quando indicados.

### PTY nativo

| Sessões | Saída total | Primeira saída p50/p95 | RSS dos PTYs p95 |
| ---: | ---: | ---: | ---: |
| 1 | 64.995 B | 263/263 ms | 42.0 MiB |
| 5 | 324.975 B | 543/665 ms | 208.3 MiB |
| 10 | 649.950 B | 1.204/1.281 s | 418.7 MiB |
| 20 | 1.299.910 B | 2.145/2.146 s | 830.5 MiB |

Todas as sessões entregaram as 500 linhas pedidas. Esse custo é do backend e
de seus processos; ele existe mesmo quando não há buffer xterm.

### Renderer e scrollback

`heap Δ` é o aumento de heap usado entre o baseline coletado e o fim da
streaming, por cenário. RSS é o working set do renderer; `app RSS` soma os
processos Electron observados. Replay é agregado para todas as sessões.

| Sessões | Scrollback | Replay | Linhas retidas/terminal | Heap Δ | Renderer RSS p95 | App RSS p95 | Frame p95 | Long task p95 | Resume |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 5k | 0.59 MiB | 5.032 | 11.2 MiB | 213.0 MiB | 555.3 MiB | 50.0 ms | 327 ms | 0.84 s |
| 5 | 5k | 2.95 MiB | 5.032 | 43.3 MiB | 304.6 MiB | 649.2 MiB | 100.1 ms | 340 ms | 2.40 s |
| 10 | 5k | 5.89 MiB | 5.032 | 90.8 MiB | 417.9 MiB | 765.6 MiB | 150.0 ms | 321 ms | 4.15 s |
| 20 | 5k | 11.79 MiB | 5.032 | 167.2 MiB | 557.1 MiB | 905.2 MiB | 316.6 ms | 398 ms | 8.36 s |
| 1 | 20k | 0.95 MiB | 8.137 | 13.8 MiB | 277.9 MiB | 619.1 MiB | 50.1 ms | 226 ms | 0.77 s |
| 5 | 20k | 4.73 MiB | 8.137 | 70.6 MiB | 324.7 MiB | 668.6 MiB | 83.4 ms | 491 ms | 2.65 s |
| 10 | 20k | 9.46 MiB | 8.137 | 144.9 MiB | 448.9 MiB | 795.6 MiB | 100.0 ms | 490 ms | 5.68 s |
| 20 | 20k | 18.92 MiB | 8.137 | 264.0 MiB | 663.1 MiB | 1,014.1 MiB | 216.6 ms | 530 ms | 12.83 s |

## Decisão

A política adaptativa foi aplicada com 20.000 linhas para 1–9 terminais e
5.000 linhas a partir de 10. O resultado do baseline anterior mostra por que a
mudança é limitada ao cenário de carga: com 20 sessões, 5k reduziu o heap do
renderer de 264,0 para 167,2 MiB e o RSS p95 do renderer de 663,1 para 557,1
MiB, ao custo de 3.105 linhas visuais por terminal. A política conserva os
20k em canvases pequenos e evita redimensionar sessões já iniciadas.

O aceite só considera a política válida quando o `--check` comprova, no
runner de cada SO, saída final completa, suffix contíguo, attach/detach
preservado, resume não vazio e ganho de heap nos cenários de 10/20 sessões. O RSS continua publicado como evidência
observacional do custo do processo. Se um SO falhar esse contrato, o artefato
adaptativo não deve ser habilitado naquele release.

## Gate de regressão entre commits

`--check` (acima) compara a política `current` com a `adaptive` DENTRO da
mesma execução — não protege contra o benchmark inteiro piorando de um commit
para outro (ex.: os dois ficarem mais lentos igualmente). Para isso existe
`scripts/benchmark-regression-gate.cjs`, que compara um relatório contra o
baseline de um commit anterior:

```bash
node scripts/benchmark-regression-gate.cjs \
  --baseline=terminal-scrollback-baseline.json \
  --current=terminal-scrollback-ubuntu-latest.json \
  --threshold=20
```

**Hoje nenhum workflow roda o gate: o uso é manual**, com dois relatórios do
mesmo sistema (por exemplo, os artefatos `medicoes-<os>` de duas noites do
`Nightly`). De 25/09 a 19/10/2026 ele rodou no CI de cada PR, contra o artefato
do último CI verde da `main`; saiu no PR #124, junto com os benchmarks, para o
CI de cada push cair de 15–18 min para ~5 min. Em 04/11/2026, com as medições
abaixo, o Felipe decidiu mantê-lo fora (task "devolver métricas de tempo ao
gate e conter a deriva do baseline móvel"): sem gate, não há baseline móvel
para derivar. Se um dia voltar, a preferência registrada é que ele avise no
resumo do job em vez de reprovar.

`--baseline-missing-ok` faz o gate não falhar quando não há baseline
disponível (artefato expirado, por exemplo): ausência de baseline não é
evidência de regressão. O relatório do benchmark não carrega o commit, então
`--baseline-commit`, `--baseline-run-url` e `--current-commit` entram no texto
do gate, junto com o critério e as métricas medidas mas fora dele. Uma chave
desconhecida em `--exclude-metric` é erro, não é ignorada: um erro de digitação
manteria a métrica no critério em silêncio.

Cenários são casados por `phase+count+scrollback+policy+nodes`; um cenário que só
existe de um lado (nova contagem testada, por exemplo) é ignorado, não conta
como regressão nem falha o gate. Cada métrica também tem um piso de diferença
absoluta, além do percentual: um cenário de baixa carga (poucas sessões) pode
mostrar um percentual grande sobre uma base pequena sem representar diferença
real — medido no PR #89, o heap de `count=1` no macOS "regrediu" 72,8%
(19,8 → 34,2 MiB) entre duas execuções do mesmo commit, mas a diferença real
(~14 MiB) é ruído, não regressão.

O limiar padrão do script é 20%; no CI ele rodava com `--threshold=60` e
`--exclude-metric=resumeMs`. "resume (ms)" era instável demais para decidir o
gate: no PR #89 o mesmo cenário (`count=10`, `scrollback=20000`, política
`current`) variou entre 47% e 63% comparando o MESMO commit consigo mesmo, em
execuções diferentes do runner hospedado. Resume continua medido e aparece no
relatório, só não decide pass/fail. 20% sem exclusões continua o default para
quem comparar dois benchmarks da mesma máquina, onde esse ruído entre runners
não existe.

**Ruído medido no `Nightly` (04/11/2026).** 15 noites (20/10 a 03/11/2026),
quatro sistemas, os 8 cenários `renderer-xterm`, uma execução por noite. O
`Nightly` rodou o mesmo commit em várias noites (`49528bd` em 4, `b36bf81` em
3), o que dá ruído puro: nesses 64 grupos (2 commits × 4 sistemas × 8
cenários), a amplitude entre o maior e o menor valor com o MESMO código foi

| Métrica | Amplitude típica (mediana dos 64 grupos) | Pior caso |
| --- | --- | --- |
| resume (ms) | 46% | +111,5% (macOS, `current` `count=10`) |
| frame p95 | 2,7% | +139% (Linux, `adaptive` `count=20`) |
| long task p95 | 23% | +115% (macOS, `current` `count=1`) |
| RSS renderer p95 | 5,7% | +20% (Linux, `current` `count=1`) |
| delta de heap do stream | 15% | +131% (Linux, `adaptive` `count=1`; 14,5 → 33,5 MiB, abaixo do piso de 32 MiB) |

Comparar cada noite com a mediana das 5 anteriores (o baseline de tendência que
conteria a deriva) não resolve o tempo: o resume ainda passou de +190% num
cenário do macOS. O frame p95 é quantizado no quadro (16,7 / 33,3 / 50 ms),
então um padrão de quadro perdido dobra o valor. Por isso as métricas de tempo
ficam só no relatório; RSS e heap, com o piso absoluto, são as únicas que
caberiam num critério. Repetir o cenário N vezes por execução e comparar a
mediana não foi medido; cada execução leva 52–88 s por sistema.

**Frame, long task e tecla → eco no critério (11/11/2026).** Decisão do
Felipe: frame p95, long task p95 e tecla → eco p95 entram no critério com o
mesmo +20% e um piso absoluto (frame +8 ms, meio quadro a 60 Hz; long task
+50 ms, o próprio limiar de long task; eco +16 ms, um quadro), e o gate segue
manual. As três vêm das fases do `canvas-many-agents`. Frame de janela
estrangulada (`frameReliable: false`) fica fora da comparação; uma fase sem
nenhuma long task conta como 0, para a primeira que aparecer reprovar. Como o
frame p95 anda em degraus de um quadro, **uma rodada só não serve**: com o
mesmo código, `antes-2` × `antes-1` deu três "regressões" (frame p95
33,3 → 49,9 ms e 33,4 → 55,8 ms; eco 89,9 → 118,5 ms). Por isso `--baseline` e
`--current` aceitam várias rodadas separadas por vírgula, e cada métrica vira a
mediana delas; o procedimento é **três rodadas de cada lado**, na mesma máquina:

```bash
npx vite build
for i in 1 2 3; do npm run benchmark:many-agents -- --agents=20 --nodes=300 --out=depois-$i.json; done
node scripts/benchmark-regression-gate.cjs \
  --baseline=antes-1.json,antes-2.json,antes-3.json \
  --current=depois-1.json,depois-2.json,depois-3.json
```

Para o "antes" de outro commit: `git worktree add --detach <pasta> <commit>`, um
junction (ou symlink) de `app/node_modules` para a pasta, `npx vite build`
dentro dela e a bancada do commit atual com `--app-dir=<pasta>/app`. A
bancada só funciona em commits a partir de 04/11/2026 (o PTY roteirizado e o
`devtools.mainEval` entraram nessa data).

## Perda de saída do PTY nativo no Windows (`count=20`)

Sintoma: na fase `native-pty` com 20 sessões, no Windows, uma ou mais sessões
param no meio (por exemplo, 1.251 de 2.000 linhas) enquanto as outras terminam.
O `--check` reprova quando isso acontece, como em qualquer outro sistema e
`count`.

**Frequência no `Nightly`** (artefatos `medicoes-windows-latest`, 20/10 a
03/11/2026): 7 das 15 noites perderam saída no `count=20`. Nos outros três
sistemas e nos outros `count` do Windows foram 0 em 225 fases. Na época uma
quarentena fazia a perda virar só um aviso, e o Nightly ficava verde.

**O que a perda é.** Desde 04/11/2026, quando uma sessão para antes do fim, o
relatório grava em `forensics` o pid, se o filho segue vivo e recebeu `onExit`,
há quanto tempo veio o último dado e quantos bytes chegaram numa espera de 3 s e
depois do `kill`. Nas perdas medidas o filho já tinha saído, o último dado veio
cerca de 10 s antes, e nada chegou na espera nem depois do `kill`: a saída foi
**perdida**, e não está presa. Das 20 sessões ativas que pararam (7 nos Nightlies
e 13 no experimento), 19 pararam em exatamente `4096·k + 24` bytes (o corte
163.864 apareceu 7 vezes, 167.960 quatro e 172.056 duas; a exceção parou em
258.071, perto do fim), o que aponta para um limite de leitura de 4 KiB do
ConPTY e não para o filho.

**Gatilho.** Experimento descartável no `windows-latest` (branch
`exp/pty-count20-0411`, já apagada; runs `41874935929`, `41878868287`,
`41881775009`, `41883049895` e `41885001559`), com a mesma sequência do job do
Nightly (bancada do npm-runtime, bancada de saída do PTY e só então a de
scrollback) e um job por amostra:

| Variante | Perda no `count=20` | Tentativas que caíram antes do JSON |
| --- | --- | --- |
| bancada como estava | **8 de 28 (29%)** | 1 de 29 |
| mesma, com o repositório fora da varredura do Defender | 2 de 6 | 0 de 6 |
| `spawn` do app (`createNodePtySpawn`) | 0 de 7 | 0 de 7 |
| **um PowerShell por amostra de memória** | **0 de 23** (Fisher p = 0,005) | 0 de 23 |
| `spawn` do app e um PowerShell por amostra | 0 de 14 | 4 de 18 |

Nos jobs de oito rodadas seguidas (primeiras duas rodadas do experimento), a
bancada atual perdeu 1 vez em 2 primeiras rodadas e 0 em 14 das rodadas 2 a 8;
as outras variantes, 0 em 3 e 0 em 32. Com tão poucas primeiras rodadas isso é
só um indício de que o defeito aparece na primeira execução de uma máquina nova.
Antes, a amostragem de memória abria um PowerShell por PTY a cada
250 ms (20 em paralelo no `count=20`, num runner de 4 núcleos), em cima da carga
que a bancada mede. A exclusão do Defender não mudou nada.

**O que mudou.** `sumProcessRssKiB` usa um PowerShell só por amostra no Windows
(`Get-Process -Id a,b,c`). **Não** troquei o `spawn` da bancada pelo do app: ele
também some com a perda, mas a bancada caiu com segfault antes do JSON em 8 de 49
tentativas (16%) contra 2 de 63 (3%) com o `spawn` cru (Fisher p = 0,018), e um
job de oito rodadas ficou pendurado. É um sinal sobre o `kill()` do app que
merece medida própria.

**Quarentena.** Valeu de 26/09 a 22/12/2026. Saiu depois de o `native count=20`
do Windows vir completo (`linesBySession` com 2.000 ou mais nas 20 sessões) nas
44 execuções do `Nightly` que mediram a fase entre 05/11 e 21/12/2026, inclusive
as 10 agendadas mais recentes, seguidas. Outras 8 execuções do período pararam
antes da bancada de scrollback e não mediram nada. Se a perda voltar, o
`forensics` de `terminal-scrollback-windows-latest.json` diz como.

**Não medido.** O mecanismo dentro do ConPTY (por que a leitura para num limite
de 4 KiB). No app de verdade a perda não apareceu (ver **No app de verdade**).

### Quedas ao fechar várias PTYs

A queda do processo ao fechar terminais não vem da bancada. No `node-pty` 1.1.0 cada
shell tem uma thread que, quando ele termina, o tira de uma lista nativa sem trava
(`remove_pty_baton`, `conpty.cc`): dois shells terminando juntos corrompem a memória.
O 1.2.0-beta.13 pôs a trava. Até 22/12/2026, o `kill()` do app
(`node-pty-windows-kill.cjs`) só voltava depois que o shell morria, o que não cobria
shells que terminam sozinhos no mesmo instante; com a 1.2.0-beta.19 essa espera saiu.
As medições abaixo são do 1.1.0.

Medido em 22/12/2026 num Windows 11 (processo principal do Electron 45, `cmd.exe`,
todos os `kill()` no mesmo tick):

| Terminais por lote | `kill()` | Fechamentos em lote | Quedas | Pior lote de `kill()` |
| ---: | --- | ---: | ---: | ---: |
| 20 | antes | 12 | 1 (código 139) | 9 ms |
| 20 | agora | 47 | 0 | 559 ms |
| 5 | antes | 77 | 2 (código 127 no Git Bash) | 2 ms |
| 5 | agora | 76 | 0 | 216 ms |

A amostra é pequena e não dá uma taxa: mostra que o processo caía e que não caiu com o
`kill()` novo. O `spawn` cru do `node-pty` (20 terminais, 15 lotes) não caiu nesta
amostra, e o `windows-latest` não foi medido: o workflow `pty-kill-windows.yml` agora faz
100 lotes de 5 e de 20, com e sem o `kill()` do app
(`npm run repro:pty-kill -- --sessoes 20`).

**Terminais que saem sozinhos juntos.** Medido em 22/12/2026 no `windows-latest`,
sem o app: `FELIXO_PTY_KILL_SOZINHAS=1 node electron/__fixtures__/pty-kill-em-lote.cjs 20 25`
(20 terminais por lote, 25 lotes, sem `kill()`), 8 execuções por versão.

| `node-pty` | Execuções que caíram | Lotes concluídos |
| --- | ---: | ---: |
| 1.1.0 (a do app) | **8 de 8** (código 139) | 37 de 200 |
| 1.2.0-beta.19 | 0 de 8 | 200 de 200 |

É o pior caso (todos no mesmo instante), não uma taxa de uso real. A beta não é
só trocar o número: a espera do `kill()` em `node-pty-windows-kill.cjs` depende de
um campo que ela não tem (2 de 139 testes de PTY falham, os dois desse módulo).

### No app de verdade

`npm run benchmark:pty-loss` (Windows, depois de `npx vite build`) abre o app
isolado e sem mock, cria 20 terminais por `window.felixo.pty`, cada um com o
emissor da bancada (10 aos poucos e 10 de uma vez), e conta as linhas distintas
que chegam ao renderer por sessão. O caminho é o dos agentes (`cmd.exe /c`,
ConPTY, lote do processo principal, IPC). Condições, em `--conditions`:

- `sem-carga`;
- `processos`: 20 `Get-Process` a cada 250 ms, saindo do processo principal;
- `instalacao`: uma rodada de instalação das CLIs do app no perfil temporário
  (fora do padrão: baixa centenas de MB do npm).

```bash
npx vite build
npm run benchmark:pty-loss -- --cpus 4 --rounds 20 \
  --conditions sem-carga,processos,instalacao --out perda.json
```

`--cpus 4` limita o app, os terminais e a carga a 4 processadores lógicos, para
imitar o `windows-latest` num PC maior (o `cpus=` de cada rodada é o que o
terminal enxergou). A casa e o `PATH` do app medido são isolados, para a rodada
de instalação nunca tocar nas CLIs de quem roda. O resultado é o número de
sessões incompletas por 100 rodadas, por condição. Se o app cair no meio, a
queda é contada com o código de saída, o app reabre e a rodada é repetida.

Medido em 22/12/2026 no `windows-latest` (4 processadores lógicos, 16 GiB,
Electron 45), 20 terminais de 2.000 linhas por rodada:

| Condição | `node-pty` | Rodadas medidas | Incompletas por 100 rodadas | Quedas do app |
| --- | --- | ---: | ---: | ---: |
| sem carga | 1.1.0 | 30 | 0 | 4 |
| processos | 1.1.0 | 30 | 0 | 3 |
| instalação das CLIs | 1.1.0 | 24 | 0 | 1 |
| sem carga | 1.2.0-beta.19 | 30 | 0 | 0 |
| processos | 1.2.0-beta.19 | 30 | 0 | 0 |

- **Perda de saída: não apareceu.** Com 0 em 30 rodadas, a chance de uma rodada
  perder linhas fica abaixo de uns 10% (95% de confiança); a bancada perdia em 8
  de 28 tentativas (29%) com carga.
- **Queda do app: apareceu**, com `0xC0000005` na maioria. Os emissores terminam
  quase juntos, que é o caso de **Quedas ao fechar várias PTYs**. A taxa varia
  muito de máquina para máquina: outra rodada de instalação teve 9 quedas em 28
  tentativas (19 medidas, nenhuma incompleta).
- A rodada em que o app cai não conta linhas e fica fora da taxa de perda. Os
  terminais são abertos pela ponte, sem xterm desenhando.

## Fim da saída do PTY com pausa (Linux e macOS)

`npm run repro:pty-saida` passa processos reais que escrevem alguns MB e terminam
pelo `PtyProcessManager` do app, com o controle de fluxo do app e um renderer que
escoa devagar ou trava, contando linhas e conferindo o `FIM`; compara com o
`node-pty` cru. Em 22/12/2026, em runners do GitHub Actions (não são máquina de
usuário), com a tela travada desde o início, 50 execuções por cenário, o app
perdia o fim
([antes](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51080370680),
[depois](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51080746002)):

| Sobra além da marca alta | Linux antes | Linux depois | macOS antes | macOS depois |
| --- | ---: | ---: | ---: | ---: |
| ~0,5 KB (até 9 linhas) | 50 de 50 | 0 | 11 de 50 | 0 |
| ~4 KB (até 66 linhas) | 50 de 50 | 0 | 0 | 0 |
| ~16 KB (até 263 linhas) | 50 de 50 | 0 | 0 | 0 |
| ~64 KB | 0 | 0 | 0 | 0 |

O que se perde é o que cabe no buffer do terminal no sistema: entre 16 e 64 KB no
Linux, menos de 4 KB no macOS. Acima disso o processo fica bloqueado até a
retomada. Sem travar a tela (xterm escoando ~3 M caracteres/s), o Linux perdeu em
1 de 50 numa
[rodada anterior](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51079240866)
(227 linhas).

**Eco com 20 terminais no app** (19 imprimindo ~20 linhas/s e um `cat`, 3 rodadas
de 100 teclas, do `pty:write` à chegada no renderer, sem o desenho do xterm;
[rodada](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51080017209)):

| Sistema | Mensagens `pty:data`/s | Eco p50 | Eco p95 | Maior |
| --- | ---: | ---: | ---: | ---: |
| `ubuntu-latest` (x64) | 100–106 | 0,3–0,5 ms | 0,9–2,6 ms | 5,6 ms |
| `macos-latest` (arm64) | 55–65 | 0,8–1,3 ms | 6,8–32 ms | 77 ms |

## Degradação do Canvas no Linux

A investigação de 03/09/2026 separou duas perguntas que costumavam aparecer
misturadas: quanto custa manter muitos terminais vivos e se a remoção de um
bloco deixa recursos retidos. A bancada de scrollback mede PTYs nativos e
xterm em um Electron isolado; a bancada do índice mede o React Flow real com
uma fixture de nós e arestas. Nenhuma delas altera o canvas persistido do
usuário.

Para repetir a matriz de terminal em Linux com display virtual:

```bash
xvfb-run -a npm run benchmark:terminal -- \
  --counts=10,20 --scrollbacks=20000 --policies=current \
  --lines=8000 --native-lines=128 --sample-interval-ms=500 \
  --out=/tmp/felixo-canvas-linux-current-8k.json

xvfb-run -a npm run benchmark:terminal -- \
  --counts=10,20 --scrollbacks=20000 --policies=adaptive \
  --lines=8000 --native-lines=128 --sample-interval-ms=500 \
  --out=/tmp/felixo-canvas-linux-adaptive-8k.json
```

Os dois comandos foram executados em processos limpos, no Linux x64 com
kernel `7.0.0-30-generic`, 4 CPUs, 11,6 GiB de RAM, Node 24.18.0, Electron
41.10.7 e xterm 6.0.0. `heap Δ stream` é o heap usado depois da carga menos o
heap usado antes dela; o heap após limpeza foi coletado depois de GC exposto
pelo Electron. O RSS é p95 do working set do renderer, e `app RSS` soma os
processos Electron observados.

| Política | Sessões | Scrollback | Linhas retidas | Heap Δ stream | Renderer RSS p95 | App RSS p95 | Frame p95 | Long task p95 | Resume |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Atual | 10 | 20k | 8.137 | 151,33 MiB | 490,2 MiB | 841,5 MiB | 50,1 ms | 506 ms | 3,67 s |
| Atual | 20 | 20k | 8.137 | 264,20 MiB | 706,0 MiB | 1.054,2 MiB | 150,0 ms | 401 ms | 8,09 s |
| Adaptativa | 10 | 5k | 5.032 | 91,94 MiB | 432,3 MiB | 783,0 MiB | 66,7 ms | 410,85 ms | 2,28 s |
| Adaptativa | 20 | 5k | 5.032 | 180,08 MiB | 565,4 MiB | 914,7 MiB | 158,4 ms | 266,5 ms | 4,59 s |

Com 20 terminais, o limite adaptativo reduziu o RSS p95 do renderer em 19,9%,
o RSS agregado em 13,2%, o delta de heap do stream em 31,8% e o resume em
43,2%. A saída, a identidade das linhas, o attach/detach e o resume foram
preservados; a redução para 5.000 linhas é intencional e o replay do processo
principal continua limitado a 200.000 caracteres. O resultado reproduz a
degradação por carga acumulada, mas o heap pós-GC próximo da linha de base não
prova, sozinho, um vazamento.

A inspeção do ciclo de vida encontrou uma retenção concreta: a exclusão
genérica pelo React Flow chamava `removeNode` para persistência, mas não
chamava `TerminalSessionStore.remove`. Assim, excluir por seleção/teclado podia
deixar PTY, xterm, listeners e timers vivos, enquanto o botão próprio do
terminal já fazia a limpeza. `releaseRemovedCanvasNodes` agora é a fronteira
única do caminho de remoção: deduplica mudanças, libera somente ids de
terminal e remove o dado persistido para todos os tipos. O
`DeferredTerminalSessionStore` também invalida `ensure` enfileirado durante um
`clear`, impedindo que uma sessão lazy reapareça depois de limpar o canvas.

No React Flow real, a matriz de 03/09/2026 usou 1.000 nós e 2.503 arestas,
incluindo terminais, arquivos, grupos e notas. O p95 baseline → índice foi:
render inicial 2.102,37 → 1.959,59 ms; drag 57,62 → 98,57 ms; resize
69,09 → 75,67 ms; criação/remoção de aresta 59,70 → 14,38 ms; mudança de
dados 61,90 → 12,31 ms. A fixture confirmou a projeção do índice e não
mostrou aumento material de heap; drag e resize ficaram sujeitos à variância
local e não são tratados como ganho. O harness passou a carregar o CSS do
React Flow para que a medição não dependa de um aviso de estilo ausente.

Validação associada: os testes focados do ciclo de vida e do benchmark, os
testes do gate em Node, typecheck, build, lint e os smoke/benchmarks Electron.
O harness de xterm não cria webviews nem inicia CLIs reais; o harness do React
Flow usa nós leves. A coleta usa `performance.memory` antes/depois de GC, não
um snapshot DevTools de uma sessão de produção com webviews, providers e
window manager real. Portanto, a investigação fecha o caminho de terminal e
remoção identificado, mas não declara ausência de retenção dentro de guests
webview ou de uma sessão real de provider; esse cenário deve ser tratado em
uma tarefa específica se voltar a ser necessário.

## Logs da CLI no chat legado

O painel `Logs da CLI` do chat é uma superfície diferente do xterm dos
terminais do Canvas. Para não manter o stream inteiro no estado React, o
processo principal grava os eventos normalizados em JSONL temporário em
`<userData>/logs/terminal-output`. O renderer mantém apenas a janela necessária
para a navegação:

- até **240 chunks lógicos** e **240.000 caracteres** por sessão;
- até **32.000 caracteres** de um chunk individual, preservando o final com um
  marcador de truncamento;
- até **720 chunks** combinados na visão de orquestração;
- coalescência dos fragmentos contíguos do mesmo item `assistant` e atualização
  agrupada por `requestAnimationFrame`.

O contador e o aviso da UI distinguem o que está retido do que saiu da janela.
Status, metadados de início e tamanho acumulado continuam sendo mantidos. O
arquivo JSONL conserva o stream completo da execução atual, inclusive as
entradas que saíram do renderer; a opção **Markdown para análise** lê esse
arquivo antes de exportar. Limpar os logs, iniciar outra execução do app ou
encerrar o app remove o arquivo temporário. Se o arquivo não estiver disponível
(por exemplo, no preview web), a exportação declara que só possui a janela
visual.

### Como medir

Com o Vite disponível, em Linux use um display virtual:

```bash
xvfb-run -a npm run benchmark:terminal-output -- \
  --iterations=3 --performance-modes=normal,performance \
  --check --out=/tmp/felixo-terminal-output.json
```

A bancada abre o `TerminalPanel` real no Electron e executa os mesmos fixtures
curto, longo, de alta frequência e com quatro sessões nos modos `baseline` e
`atual`, em Normal e Performance. Ela coleta
`actualDuration` e latência do commit do React em p50/p95, quantidade máxima de
chunks no DOM, heap usado antes/depois de GC e working set (RSS) do renderer por
modo. A carga controlada usa 40 eventos brutos no fixture curto, 600 no longo,
2×320 no de alta frequência e 4×120 no de múltiplas sessões; o fixture longo
ultrapassa deliberadamente a janela visual. Cada modo roda em uma nova janela
Electron para evitar que o aquecimento de um modo contamine o RSS do outro. A
comparação usa a mesma cadência de um evento por atualização para isolar
retenção/coalescência de render; o batching de produção por frame é validado
separadamente pelo hook e pelos testes do fixture.

O relatório JSON registra a política, a carga, o host, os commits, a janela
visível e as limitações da coleta. O modo `--check` falha se faltar Profiler,
heap/GC, RSS, fixture ou se a janela atual montar mais de 720 chunks na visão
de orquestração. Também verifica que os logs e o painel continuam visíveis ao
trocar o modo, que a transição de largura é removida em Performance e que o
`data-performance-mode` corresponde ao eixo medido. Esse benchmark usa Vite de
desenvolvimento para manter o Profiler observável e não inicia CLIs, PTYs nem
altera dados persistidos.

## Benchmark do scanner do Fetch All

O scanner também tem uma bancada reproduzível. A raiz é obrigatória para evitar
que a própria medição inicie uma varredura da máquina inteira:

```bash
npm run benchmark:fetch-all -- \
  --root="/caminho/explicitamente-escolhido" \
  --iterations=5 --concurrency=16
```

Ela informa diretórios visitados, repositórios encontrados, concorrência e os
percentis p50/p95 do tempo de cada passada. No checkout do AI Core em
31/08/2026, com 5 passadas e concorrência 16, o resultado foi:

| Escopo | Diretórios | Repositórios | Concorrência | p50 | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| raiz do checkout | 187 | 1 | 16 | 40,006 ms | 42,125 ms |

Como referência da auditoria de 30/08/2026, uma raiz de trabalho maior mediu
3.335 diretórios e 51 repositórios, com p95 de 289 ms na concorrência 16. O
caso antigo de configuração vazia visitou aproximadamente 191.500 diretórios,
encontrou 0 repositórios e continuou por mais de 30 s. Depois da barreira, a
mesma configuração sem confirmação resolve 0 raízes e visita 0 diretórios; a
prévia de discos é apenas metadata. A varredura ampla continua disponível só
após confirmação explícita do escopo exibido.

## Benchmark do renderer do índice de conexões

O custo do índice também pode ser medido no renderer React real do Electron,
sem tocar no canvas persistido:

```bash
npm run benchmark:canvas-connections -- \
  --performance-modes=normal,performance \
  --check --out=/tmp/felixo-canvas-connection.json
```

No Windows, o mesmo comando grava o caminho indicado por `--out`. A bancada
sobe o Vite de desenvolvimento, carrega a rota `?benchmark=canvas-connections`
em uma janela Electron fora da área visível e coleta `actualDuration` do React
Profiler, `performance.memory.usedJSHeapSize` antes/depois e `window.gc` quando
exposto pelo Electron. O Vite de desenvolvimento é intencional: o bundle de
produção não emite os callbacks do Profiler sem uma variante de profiling.

O padrão é 100/500/1.000 nós, 253/1.253/2.503 arestas e 20/100/200 conexões
nomeadas, nos cenários render inicial, drag, resize, criação/remoção de aresta
e mudança de dados. Cada combinação cruza `baseline`/`índice` com Normal e
Performance, faz uma passada de aquecimento e repete cinco vezes. A ordem dos
modos de dados e visuais alterna entre cenários. A tabela usa p50/p95
interpolados; `--check` exige a matriz completa, repetições, commits do
Profiler, heap, GC, nós no DOM, atributo visual aplicado e minimapa presente só
em Normal. Use `--performance-modes=performance` para medir apenas o modo
Performance.

### Resultado reproduzível em 01/09/2026

Host Windows x64 (`10.0.26200`), 16 CPUs, 13,8 GiB, Node 24.18.0, Electron
41.10.7, viewport 1.584 × 936, cinco repetições e um aquecimento por
combinação. `heap Δ` é o delta de heap usado no fim da passada depois de GC;
não é um snapshot de retenção.

| Nós | Cenário | Baseline p50/p95 (ms) | Índice p50/p95 (ms) | Ganho p95 | Heap Δ p95 baseline → índice (MiB) |
| ---: | --- | ---: | ---: | ---: | ---: |
| 100 | render inicial | 17,50/38,00 | 17,30/32,06 | 15,63% | 5,75 → 4,92 |
| 100 | drag | 0,30/0,66 | 0,20/0,50 | 24,24% | 5,79 → 6,14 |
| 100 | resize | 0,50/0,76 | 0,30/0,40 | 47,37% | 6,12 → 6,16 |
| 100 | criação/remoção de aresta | 0,60/0,84 | 0,30/0,66 | 21,43% | 5,78 → 5,93 |
| 100 | mudança de dados | 0,30/0,56 | 0,30/0,46 | 17,86% | 5,79 → 5,75 |
| 500 | render inicial | 73,80/123,12 | 65,80/115,78 | 5,96% | 8,17 → 8,13 |
| 500 | drag | 3,30/3,56 | 0,90/1,16 | 67,42% | 8,85 → 8,00 |
| 500 | resize | 2,70/4,26 | 0,70/0,88 | 79,34% | 11,42 → 11,74 |
| 500 | criação/remoção de aresta | 2,40/3,42 | 0,70/1,02 | 70,18% | 8,64 → 7,85 |
| 500 | mudança de dados | 2,70/3,24 | 0,90/1,30 | 59,88% | 8,20 → 8,26 |
| 1.000 | render inicial | 144,70/269,92 | 126,80/131,66 | 51,22% | 9,99 → 9,95 |
| 1.000 | drag | 8,80/10,20 | 1,20/5,60 | 45,10% | 10,70 → 10,44 |
| 1.000 | resize | 10,20/15,50 | 1,20/1,58 | 89,81% | 11,06 → 11,11 |
| 1.000 | criação/remoção de aresta | 8,90/13,82 | 1,30/5,48 | 60,35% | 10,57 → 10,32 |
| 1.000 | mudança de dados | 9,40/9,84 | 1,40/1,96 | 80,08% | 10,54 → 10,60 |

O p95 melhorou em todas as combinações, de 5,96% a 89,81%. A diferença de
delta de heap entre os modos ficou pequena nesta coleta (mínimo -0,85 MiB,
máximo +0,36 MiB), sem aumento material; isso não substitui uma análise de
retenção ou de vazamento em sessão longa.

O fixture inclui terminais, arquivos, grupos e notas, links arquivo↔terminal
nas duas direções, pontas ausentes e uma aresta arquivo↔nota inválida. O
renderer é o `ReactFlow` real, mas os nós da bancada são componentes visuais
leves: não iniciam PTYs, não leem arquivos e não substituem a confirmação
manual do Canvas com links, nomes/labels, prompts iniciais, retomada do
terminal e remoção de nós/arestas. A projeção baseline/índice é conferida por
testes e a bancada exige DOM não vazio; por usar `onlyRenderVisibleElements`,
`domNodeCount` pode ser menor que a quantidade do fixture.

Para instrumentar o Canvas real sem deixar o Profiler ativo no uso normal,
abra o app com `?canvas-profiler=1`; os commits ficam disponíveis em
`window.__felixoCanvasProfiler`.

## Benchmark do bundle inicial

O build de produção usa carregamento sob demanda em três fronteiras:

- `App` carrega `CanvasView` (superfície padrão) e `ChatWorkspace` (legado)
  separadamente;
- cada ferramenta do menu do canvas (`Fetch All`, uso, configurações, Git,
  projetos e demais painéis) é um chunk próprio, com `Suspense` para loading e
  um estado recuperável de erro;
- o renderer Markdown e o runtime xterm/PTY também só entram quando uma nota,
  arquivo, mensagem renderizada ou terminal realmente os exige.

O foco ou a entrada do ponteiro em uma opção preaquece somente aquela opção.
Abrir o menu não baixa todos os painéis. Os chunks são relativos (`base: './'`)
para continuarem funcionando no `file://` usado pelo Electron empacotado.

### Como executar

Após `npm run build`, em Linux:

```bash
xvfb-run -a npm run benchmark:bundle:check -- \
  --iterations=10 --out=bundle-load-local.json
```

O script dá a cada iteração um `userData` temporário, abre uma nova
`BrowserWindow`, mede startup, abertura do menu e primeira ferramenta, além de
inventariar bytes crus/gzip. Também confirma que o chunk de `Fetch All` não foi
carregado no startup, que aparece depois da intenção de abrir a ferramenta e
que todas as referências relativas a JS/CSS existem no `dist`.

### Resultado reproduzível em 01/09/2026

Linux x64 local, dez amostras, perfil Electron limpo por amostra. A bancada
antiga foi recompilada no commit anterior (`a2efc42`) para a comparação.

| Medida | Baseline | Bundle dividido | Variação |
| --- | ---: | ---: | ---: |
| Entry JS cru / gzip | 1.687,23 / 483,71 KiB | 191,73 / 60,37 KiB | −88,6% / −87,5% |
| Arquivos JavaScript | 1 | 41 | chunks sob demanda |
| Startup p50 / p95 | 1.868,065 / 2.250,549 ms | 1.588,362 / 2.193,116 ms | −15,0% / −2,6% |
| Primeira interação — menu p50 / p95 | 656,519 / 741,861 ms | 685,680 / 731,206 ms | p95 −1,4% |
| Fetch All no primeiro uso p50 / p95 | 78,501 / 152,519 ms | 431,662 / 593,429 ms | custo explícito do lazy load |

O custo adicional do primeiro painel é intencional e fica isolado do startup:
depois que o chunk é carregado, novas aberturas usam o módulo em cache. O
benchmark verifica o comportamento sem aceitar o fallback de loading como
painel pronto. A variação do p50 do menu é a animação fixa de 620 ms somada à
jitter de criação de processos; o p95 melhorou, e o caminho comum do canvas
teve a redução principal no startup. O build final termina sem o aviso de chunk
JavaScript acima de 500 kB.

## Renderização da UI com Modo Performance e GPU

`npm run benchmark:ui-render` (`scripts/ui-render-performance.cjs`) mede o custo
de desenhar a interface real. As bancadas de conexões e de saída do terminal
agora cruzam a estratégia de dados com o eixo visual Normal/Performance em
fixtures dos respectivos subsistemas; esta mede o canvas completo e suas
superfícies reais.

A bancada sobe o app de verdade (`electron .` com o `dist` de produção, sem
Vite) num perfil temporário e popula o canvas pela ponte `window.felixo.canvas`
(notas, arquivos, grupos e conexões). Antes de medir, ela usa o toggle real de
Configurações, verifica acessibilidade e resumo, confirma que a preferência
persiste após reload e que um drag termina ao mudar o modo. Depois repete a
mesma interação em rodadas intercaladas: zoom e pan no canvas, abrir e fechar
grupos da sidebar, hover e drag nos blocos. Por rodada, ela também confirma que
o minimapa e o céu animado só aparecem em Normal e que, com `--onboarding`, o
card e o anel do tutorial permanecem visíveis nos dois modos. Ela registra:

- intervalos entre quadros (`requestAnimationFrame`): FPS, p95/p99 e quadros
  acima de 25 ms;
- o tempo do Chromium em estilo, layout, paint e composição, pelo tracing
  `devtools.timeline`, também normalizado por quadro, porque o modo que desenha
  mais quadros soma mais paint no total só por isso;
- long tasks do renderer.

O relatório registra a GPU que de fato renderizou (CDP `SystemInfo.getInfo`), e a
bancada falha se ela não for a pedida.

```bash
npx vite build
node scripts/ui-render-performance.cjs --gpu=integrada --cpu-throttle=4 --rounds=3 --out=ui-integrada.json
node scripts/ui-render-performance.cjs --gpu=dedicada --angle=vulkan --rounds=3 --out=ui-dedicada.json
node scripts/ui-render-performance.cjs --render=software --out=ui-software.json
```

`--cpu-throttle` usa `Emulation.setCPUThrottlingRate` do Chromium DevTools
Protocol (1 por padrão; por exemplo, 4 simula uma CPU quatro vezes mais lenta).
`--onboarding` mantém o tutorial aberto durante as rodadas e valida os seus
observadores visuais.

`--app-dir` aponta outro checkout (por exemplo, um worktree com outra versão do
CSS), que precisa ter o próprio `dist` e `node_modules`. A janela precisa ficar
visível, porque escondida o Chromium estrangula o `requestAnimationFrame`.

**GPU no Linux com PRIME (medido em 25/09/2026, Electron 41, X11, driver NVIDIA
580).** Três pontos foram medidos:

- A instância de automação (porta CDP aberta) rasterizava sempre por software, e
  por isso nenhuma bancada media a GPU. Agora ela aceita
  `FELIXO_GRAPHICS_MODE=hardware` explícito no lançamento
  (`shouldUseSoftwareRendering` em `electron/core/graphics-mode.cjs`). O app
  normal não muda.
- O offload da NVIDIA pelo GLX (`__GLX_VENDOR_LIBRARY_NAME=nvidia`) derruba o GL
  do Chromium com `ANGLE Display::initialize error 12289: Invalid visual ID
  requested`: o visual X vem da GLX padrão (Mesa), e o Electron fica preso. O
  caminho que funciona é o ANGLE sobre Vulkan (`--use-angle=vulkan` com
  `__NV_PRIME_RENDER_OFFLOAD=1` e `__VK_LAYER_NV_optimus=NVIDIA_only`), que
  renderizou na GeForce 920MX.
- Com Vulkan, o Chromium escolhe a GPU dedicada por conta própria: nem
  `__VK_LAYER_NV_optimus=non_NVIDIA_only` nem `MESA_VK_DEVICE_SELECT` trouxeram a
  Intel de volta. Por isso a integrada é medida pelo caminho padrão do app (ANGLE
  sobre GL) e a dedicada pelo Vulkan. A comparação reflete o que cada GPU entrega
  de verdade, com o backend que ela consegue usar.

A escolha de GPU só existe no Linux. Nos outros SOs, use `--gpu=padrao`.

## Muitos agentes no mesmo renderer

As bancadas acima medem partes isoladas: terminal sem canvas, conexões sem
terminais, UI sem agentes. `scripts/canvas-many-agents-benchmark.cjs` junta
tudo no app de verdade: agentes vivos transmitindo saída, blocos, conexões, o
painel Buscar aberto e refresh com os agentes de pé, em quatro fases de
`--duration-ms` cada (padrão 15 s): **gaveta fechada** (zoom girando),
**gaveta aberta** no terminal de digitação (zoom girando e uma tecla por volta
no xterm dela), **arrasto** de um bloco com a gaveta fechada de novo e **gaveta
dividida** (`gaveta-dividida-<n>`), com `--panes` agentes transmitindo à vista
(2 a 8, padrão 4), abertos pelo mesmo menu de dividir que o usuário usa. A
dividida roda depois do ponto de controle `fim-da-carga` e fica fora do RSS do
resultado principal, para as métricas antigas continuarem comparáveis; o
`--check` também reprova painel sem saída. `--performance-mode` liga o Modo
Performance na rodada inteira.

```bash
npx vite build
npm run benchmark:many-agents -- --agents=20 --nodes=300 --check
```

- **App:** o `dist` de produção, pelo lançador do `ui-render-performance.cjs`,
  com perfil temporário. A janela é mostrada sem foco (escondida, o Chromium
  estrangula o `requestAnimationFrame`) e, fora do Linux, com opacidade 0. No
  Linux ela fica visível: a opacidade 0 para o desenho e o app cai a 1 quadro
  por segundo. O relatório grava o fps ocioso (`idleFps`); abaixo de 30, o frame
  não conta no `--check`.
- **Agentes:** blocos de terminal com a CLI roteirizada do processo principal
  (`FELIXO_DEVTOOLS_FAKE_CLI_PTY=1`, `electron/services/devtools-fake-cli-pty.cjs`).
  Nenhuma CLI real roda. Cada agente recebe `__felixo_smoke_stream__` a cada
  3 s pelo `pty:write` e imprime ~20 linhas/s. Cada agente fica ligado a uma
  nota; os blocos comuns e as conexões vêm do mesmo fixture do `ui-render`. Um
  terminal a mais (`bench-digitacao`) fica parado e recebe a digitação: no PTY
  falso o eco entra na fila atrás do roteiro, então digitar num agente que
  transmite mediria essa fila (2,5 s), não o app.
- **Zoom:** depois de carregar, a bancada aproxima o zoom em 6 passos de roda
  logo abaixo do terminal de digitação (0,05 → 0,368 no Windows): enquadrados,
  todos os blocos ficam à vista e a virtualização não apareceria na medição.
- **Mede:** abertura até o canvas hidratado (`startupMs`), carga do fixture
  (`loadMs`), refresh com os agentes vivos (`resumeMs`), quanto a
  virtualização leva para voltar depois de fechar a gaveta
  (`virtualizationRestoreMs`), RSS do renderer e do app inteiro
  (`app.getAppMetrics`, uma amostra por segundo) e, em quatro pontos de
  controle (`vazio`, `carregado`, `fim-da-carga`, `apos-refresh`, depois de um
  GC), DOM, listeners e documentos (`Performance.getMetrics`), heap e os timers
  vivos do thread principal (contados por um script injetado antes do app, que
  embrulha `setTimeout`/`setInterval`). Por fase: frame, long task, entrada →
  quadro (do `timeStamp` do `wheel` ou do `pointermove` ao rAF seguinte),
  **tecla → eco** (do `keydown` de `q`, `z` ou `w`, que nem o roteiro nem o eco
  do gatilho imprimem, ao quadro seguinte à chegada do eco pelo `pty:data`),
  blocos montados e quantos estão fora da área do canvas (uma amostra por
  segundo) e mutações de DOM por segundo dentro dos blocos fora da área, com as
  dos blocos à vista como controle (sem o controle, um zero não provaria nada).
  Queda do renderer (`crash` ou janela fechada) e agente sem saída também ficam
  no relatório.
- **`--check`:** reprova queda, agente mudo e as metas de frame p95, long task
  p95 (em cada fase) e refresh do cenário da `docs/projeto/POLITICA-PERFORMANCE.md`
  (Leve até 9 agentes e 300 blocos; Carregado até 20 e 1.000). Acima do
  Carregado, só queda e agente mudo. Entrada → quadro, eco, RSS, heap, DOM,
  listeners e timers são só relatório: a política não tem meta para eles.
- **Relatório:** `canvas-many-agents-<plataforma>.json`. O primeiro resultado
  (`phase: canvas-many-agents`) tem os campos do `terminal-scrollback`
  (`resumeMs`, `rendererWorkingSetMiB`, `heapBefore`/`heapAfterStream`); cada
  fase é um resultado `canvas-many-agents:<fase>` com `frameMs`, `longTaskMs` e
  `keyEchoMs`. O `benchmark-regression-gate.cjs` compara os dois tipos (seção
  "Gate de regressão entre commits"). Não roda em nenhum workflow.

### Resultado em 04/11/2026 (Windows 11, `main` em `a25e73e`)

15 s de carga por cenário, 300 blocos comuns, uma execução cada:

| Cenário | Abertura | Carga | Refresh | Frame p95 | Long task p95 | Entrada → quadro p95 | RSS renderer p95 | RSS app p95 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Leve: 9 agentes, 309 blocos, 208 conexões | 1,99 s | 1,66 s | 0,70 s | 83 ms | 78 ms | 219 ms | 715 MiB | 1.754 MiB |
| Carregado: 20 agentes, 320 blocos, 219 conexões | 1,96 s | 2,99 s | 0,71 s | 116 ms | 101 ms | 271 ms | 722 MiB | 1.791 MiB |

Os dois passaram no `--check`. No Carregado, de `carregado` a `fim-da-carga`,
os listeners ficaram estáveis (4.855 → 4.856) e o DOM subiu 130 nós
(22.193 → 22.323). Os timeouts vivos foram de 1 a 40 com os 20 agentes
transmitindo e caíram para 23 depois do refresh; os intervalos ficaram em 1. O
refresh mede até o canvas hidratado com todos os blocos, não até cada terminal
redesenhar o histórico. Uma execução por cenário: pelo ruído medido no
`Nightly` (seção "Gate de regressão entre commits"), os tempos variam muito
entre execuções.

### Resultado em 11/11/2026 (Windows 11, 16 núcleos, 13,8 GiB; fases e eco)

Carregado (20 agentes, 300 blocos comuns + o terminal de digitação, 219
conexões), 15 s por fase, `dist` de produção. "Antes" é o `main` em `25ed4ad`
(10/11, antes das tasks de 11/11: saída do PTY em disco, `pty:data` em lote com
controle de fluxo, arrasto, varreduras de aceite, store ao ir ao Chat, logs do
chat); "depois" é o `main` em `c064518` com esta bancada. Mediana de 3 rodadas
de cada lado, intercaladas:

| Fase | Frame p95 | Long task p95 | Entrada → quadro p95 | Tecla → eco p95 | Blocos montados (fora da área) | Mutações/s fora da área (à vista) |
| --- | --- | --- | --- | --- | --- | --- |
| Gaveta fechada, antes | 33,3 ms | 61,0 ms | 49,0 ms | — | 53 (0) | 0 (5,0) |
| Gaveta fechada, depois | 33,3 ms | 63,6 ms | 49,2 ms | — | 53 (0) | 0 (4,9) |
| Gaveta aberta, antes | 49,8 ms | 84,2 ms | 66,9 ms | 104,3 ms (36 teclas) | 321 (300) | 0 (9,9) |
| Gaveta aberta, depois | 49,8 ms | 86,0 ms | 65,4 ms | 108,9 ms (36 teclas) | 321 (303) | 0 (9,9) |
| Arrasto, antes | 16,8 ms | 100,8 ms | 16,1 ms | — | 53 (0) | 0 (5,5) |
| Arrasto, depois | 16,7 ms | 66,0 ms | 16,1 ms | — | 53 (0) | 0 (5,3) |

Refresh 670 → 632 ms; virtualização de volta depois de fechar a gaveta
578 → 566 ms; RSS p95 do renderer 774 → 742 MiB e do app 1.195 → 1.162 MiB.

- **A gaveta aberta monta tudo:** de 53 blocos montados para os 321, 300 deles
  fora da área (`keepCanvasNodesMounted`), e o frame p95 sobe um quadro
  (33,3 → 49,8 ms). Fechada, a virtualização volta em ~0,57 s. Desde 22/12/2026
  a gaveta aberta não desliga mais a virtualização (`node-mount-latch.ts`); o
  antes e depois está em "Gaveta aberta: antes e depois da virtualização".
- **Fora da área, nada redesenha:** com 20 agentes transmitindo, zero mutação
  de DOM nos blocos fora da área em todas as fases e rodadas, contra 5–10/s nos
  blocos à vista (o controle). É a prova no app real do que a fatia 1 de 28/09
  provou por teste.
- **Gate:** antes × depois, mediana de 3, sem regressão nas 6 métricas dos 4
  cenários. Controles com o mesmo código: uma rodada contra uma acusou 3
  "regressões" (degraus de um quadro e eco); 2 contra 2 ainda acusou o eco no
  limite (+20,0%, +18,6 ms); 3 contra 3, nos dois sentidos, nenhuma.
- **Baseline local:** as três rodadas do "depois" estão em
  `docs/performance/baseline-canvas-many-agents-win32-{1,2,3}.json`.

### Resultado em 22/12/2026 (runners do GitHub Actions: Linux, macOS e Windows)

**Runner não é máquina de usuário:** máquina virtual compartilhada, sem GPU. Os
números servem para saber se o app cumpre as metas nesses sistemas e para
comparar runner com runner, não com os do Windows acima. macOS: `macos-latest`,
arm64, 3 CPUs, 7 GiB, tela 1024×768 (janela 1024×645). Linux: `ubuntu-latest`,
x64, 4 CPUs, 15,3 GiB, Xvfb 1920×1080 (janela 1320×733, o tamanho em que o app
abre). Windows: `windows-latest`, x64, 4 CPUs, 16 GiB, tela 1024×768 (janela
1008×655). Três execuções por cenário (quatro no de 20 agentes e 321 blocos do
macOS), 15 s por fase; cada célula é a mediana (mínimo–máximo). Rodado por
workflow descartável: macOS
([9 agentes](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51093018287),
[20 agentes](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51184157166),
[1.000 blocos](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51095294122)),
Linux ([300 blocos](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51180186982))
e [1.000 blocos no Linux e no Windows](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51180249251).

macOS (tempos de fase em ms):

| Métrica | 9 agentes, 310 blocos | 20 agentes, 321 blocos | 20 agentes, 1.021 blocos |
| --- | --- | --- | --- |
| Abertura | 3,74 s (2,70–5,18) | 3,41 s (2,27–4,56) | 3,23 s (2,57–5,23) |
| Carga | 1,89 s (1,65–1,95) | 1,59 s (1,14–2,55) | 3,76 s (2,15–3,98) |
| Refresh | 1,23 s (1,17–1,27) | 1,36 s (0,91–1,57) | 2,65 s (2,13–3,32) |
| Frame p95, gaveta fechada | 83 (82–83) | 67 (51–119) | 119 (100–291) |
| Frame p95, gaveta aberta | 32 (32–33) | 33 (18–34) | 30 (19–33) |
| Frame p95, arrasto | 34 (32–121) | 42 (35–59) | 67 (50–150) |
| Frame p95, gaveta dividida | 33 (21–33) | 33 (21–34) | 32 (19–33) |
| Long task p95, gaveta fechada | 147 (128–193) | 136 (93–261) | 126 (115–350) |
| Long task p95, gaveta aberta | 129 (129–131) | 106 (102–115), em 3 de 4 | 111 (60–111) |
| Long task p95, arrasto | 98 (88–325) | 109 (77–223) | 132 (99–139) |
| Long task p95, gaveta dividida | 102 (65–102) | 87 (73–128) | 98 (88–103) |
| Entrada → quadro p95, gaveta fechada | 118 (116–158) | 86 (75–210) | 203 (154–432) |
| Entrada → quadro p95, gaveta aberta | 58 (56–65) | 74 (52–139) | 69 (51–82) |
| Tecla → eco p95 | 92 (61–101) | 78 (53–95) | 58 (35–59) |
| RSS p95 do renderer (MiB) | 578 (566–647) | 657 (627–688) | 931 (923–985) |
| RSS p95 do app (MiB) | 1.027 (1.022–1.111) | 1.147 (1.056–1.183) | 1.474 (1.435–1.537) |
| fps ocioso | 60 (31–61) | 60 (58–61) | 60 (59–61) |

Linux e Windows (tempos de fase em ms; "nenhuma" é fase sem long task):

| Métrica | Linux: 9 agentes, 310 blocos | Linux: 20 agentes, 321 blocos | Linux: 20 agentes, 1.021 blocos | Windows: 20 agentes, 1.021 blocos |
| --- | --- | --- | --- | --- |
| Abertura | 1,67 s (0,99–7,00) | 1,00 s (1,00–1,01) | 1,01 s (0,98–10,52) | 3,36 s (3,08–5,22) |
| Carga | 0,70 s (0,69–0,96) | 0,72 s (0,70–0,72) | 2,17 s (1,45–2,37) | 35,74 s (35,56–75,77) |
| Refresh | 0,68 s (0,62–0,68) | 0,68 s (0,57–0,71) | 1,26 s (1,24–1,38) | 2,18 s (2,12–2,21) |
| Frame p95, gaveta fechada | 50 | 67 | 83 (67–83) | 97 (94–109) |
| Frame p95, gaveta aberta | 33 | 33 (20–33) | 33 (17–33) | 31 |
| Frame p95, arrasto | 33 | 50 (34–50) | 50 | 63 |
| Frame p95, gaveta dividida | 33 | 33 | 33 | 22 (16–31) |
| Long task p95, gaveta fechada | 63 (62–67) | 73 (69–81) | 98 (86–108) | 112 (109–120) |
| Long task p95, gaveta aberta | nenhuma | nenhuma | 53, em 1 de 3 | nenhuma |
| Long task p95, arrasto | nenhuma | nenhuma | 65 (65–66) | 82 (75–88) |
| Long task p95, gaveta dividida | nenhuma | nenhuma | 51 (50–55) | nenhuma |
| Entrada → quadro p95, gaveta fechada | 109 (105–120) | 107 (102–117) | 121 (119–124) | 153 (142–295) |
| Entrada → quadro p95, gaveta aberta | 85 (80–103) | 57 (57–72) | 66 (58–68) | 51 (37–55) |
| Tecla → eco p95 | 20 (20–33) | 41 (39–41) | 40 (37–45) | 31 (29–41) |
| RSS p95 do renderer (MiB) | 606 (605–606) | 687 (649–704) | 900 (876–907) | 782 (737–789) |
| RSS p95 do app (MiB) | 1.293 (1.288–1.310) | 1.367 (1.332–1.380) | 1.587 (1.583–1.589) | 1.014 (976–1.059) |
| fps ocioso | 61 (46–62) | 61 (61–62) | 62 (58–62) | 66 (64–66) |

- **Metas no macOS:** a mediana cumpre frame, long task e refresh nos três
  cenários. Fora da meta em execuções isoladas: 9 agentes, arrasto (long task
  325 ms numa, frame 121 ms noutra); 1.021 blocos, gaveta fechada (frame 291 ms
  numa).
- **Metas no Linux e no Windows:** as 12 execuções passaram no `--check` (frame,
  long task e refresh), sem queda e com os agentes todos produzindo saída.
- **Linux, antes do conserto:** uma primeira rodada do dia entregou 1 a 3
  quadros por segundo e não vale. A causa era da própria bancada:
  `setOpacity(0)` para o desenho no Linux (o compositor segura os quadros com
  `ThrottleUndrawnFrames`). A tabela acima é posterior ao conserto.
- **Carga no runner do Windows:** a primeira carga do fixture levou 36 a 76 s com
  1.021 blocos (refresh, 2,2 s) e 9 a 30 s com 321 blocos em outras rodadas do
  dia; no Windows 11 local, 1,9 a 2,8 s com 321. A política não tem meta para
  ela e a causa não foi investigada.
- **Entrada → quadro:** a mediana só passou de 200 ms no macOS, na gaveta fechada
  com 1.000 blocos. Como não passa em todos os sistemas, não há proposta de meta.
- **Tela pequena:** até 22/12 a bancada parava nesses runners, porque o terminal
  da vez ficava sob o painel Buscar ou a barra lateral e era desmontado. Agora o
  zoom vem antes do painel e o canvas é arrastado até o terminal quando preciso.

### Gaveta aberta: antes e depois da virtualização (22/12/2026, runner do Windows)

`windows-latest` (x64, 4 CPUs, 16 GiB, sem GPU), 20 agentes, 15 s por fase. A
tela do runner é 1024×768 e nela, com a gaveta aberta, sobra um bloco à vista:
por isso a viewport foi emulada em 1920×1080, com
`page.setViewportSize` posto na bancada só dentro do runner. "Antes" é o mesmo
código com a regra antiga (gaveta aberta monta tudo), para isolar essa mudança.
Três rodadas intercaladas de cada coluna, na mesma máquina; mediana (mínimo–máximo),
tempos em ms
([rodada](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51149359664)).

| Métrica | Antes, 300 blocos | Depois, 300 blocos | Depois, 20 blocos |
| --- | --- | --- | --- |
| Frame p95, gaveta fechada | 46,9 | 46,9 | 46,8 (31,3–46,8) |
| Frame p95, gaveta aberta | 62,5 | 46,9 (46,9–52,3) | 46,9 |
| Quadros entregues, gaveta aberta | 494 (476–496) | 560 (534–570) | 644 (641–695) |
| Long tasks, gaveta aberta (quantidade) | 32 (31–32) | 9 (0–11) | 0 (0–1) |
| Frame p95, gaveta dividida | 93,7 (78,2–93,8) | 62,5 | 46,9 (31,3–47) |
| Tecla → eco p95 | 84 (84–91) | 90 (70–107) | 47 (44–104) |
| Montados com a gaveta aberta (fora da área) | 321 (303) | 27 (0–4) | 19 (0) |

- **Critério (gaveta aberta = fechada):** cumprido nesta máquina e em mais
  duas das três outras medidas. Na terceira o p95 ficou em 46,9 ms antes e
  depois (fechada 31,2), com 23 a 27 blocos montados; as long tasks caíram de
  12, 4 e 3 para zero.
- **O que sobra não vem dos blocos:** com 20 blocos o p95 da gaveta aberta é o
  mesmo de 300. A tecla → eco não melhorou em todas as máquinas.
- **De onde vinha o quadro a mais:** numa sonda com trace (outra máquina da
  lista), a gaveta aberta com tudo montado gasta por segundo mais em `Layerize`
  (179–252 ms contra 92–104), `PrePaint` (50–58 contra 32–39) e `HitTest` (60
  contra 8–11); JavaScript, layout, estilo e pintura ficam perto. Esconder por
  CSS os blocos fora da área não recuperou o quadro de forma consistente.
- **Não medido em máquina com GPU:** o resultado de 11/11 (16 núcleos) não foi
  repetido.

### Gaveta dividida com 4 painéis: Windows e Linux (22/12/2026)

20 agentes transmitindo, 4 deles à vista na gaveta dividida (painéis de 360×258,
360×257, 359×516 e 719×515 px), 321 blocos, 15 s por fase. Runners
`windows-latest` e `ubuntu-latest` (x64, 4 CPUs, 16 GiB, sem GPU; Linux no Xvfb),
viewport emulada em 1920×1080 com `page.setViewportSize` posto na bancada só
dentro do runner. Três execuções de cada coluna, na mesma máquina; mediana
(mínimo–máximo), tempos em ms. Rodadas:
[Windows](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51162893697),
[Linux](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51173241218).

| Métrica | Windows normal | Windows Performance | Linux normal | Linux Performance |
| --- | --- | --- | --- | --- |
| Frame p95, gaveta dividida | 62,5 (62,4–62,5) | 15,7 | 83,3 (66,7–83,3) | 16,7 (16,7–16,8) |
| Long task p95, gaveta dividida | 70,4 (70,2–76,7) | 50 (50–55), em 2 de 3 | 80,6 (76,2–85,4) | 64 (60–68) |
| Entrada → quadro p95, gaveta dividida | 110,9 (104,4–116) | 43 (42,3–43,7) | 139,9 (127,8–146,6) | 31,1 (27,2–38) |
| Frame p95, gaveta fechada | 46,9 (46,9–62,4) | 15,7 | 83,3 (83,2–100) | 16,8 |
| Frame p95, gaveta com um terminal | 62,5 (46,9–62,5) | 15,7 | 66,7 (66,6–83,3) | 16,8 (16,7–16,8) |
| Painéis com saída | 4/4 | 4/4 | 4/4 | 4/4 |

- **Meta (Carregado: frame p95 ≤ 160, long task p95 ≤ 420):** cumprida nas
  12 execuções, na fase dividida e nas outras três.
- **Modo Performance:** não limita os painéis da gaveta. Com 4 à vista ele já
  fica a um quadro de 60 Hz; a decisão está na
  [política de performance](../../docs/projeto/POLITICA-PERFORMANCE.md).
- **Não medido:** máquina com GPU e a mesa com mais de 4 painéis (ela aceita 8).

## Benchmark do typecheck

Os projetos TypeScript do renderer usam `noEmit`, mas ainda precisam manter o
typecheck completo. Sem `incremental: true`, o `tsc -b` gerava `.tsbuildinfo`
mas considerava `src/App.js` e `vite.config.js` ausentes em toda execução,
reabrindo os dois programas. Os tsconfigs agora declaram o incremental
explicitamente, então o build mode reconhece o próprio `.tsbuildinfo` como
saída observável e pula projetos sem entradas alteradas.

Comandos:

```bash
npm run typecheck                  # caminho incremental usado pelo build
npm run typecheck:full             # auditoria forçada dos dois projetos
npm run benchmark:typecheck:check  # cinco frias + cinco incrementais
```

O benchmark executa o `tsc -b app/tsconfig.json` real, move somente caches
próprios para um diretório temporário ao preparar cada amostra fria e mede
tempo de parede e pico de RSS durante o processo. `--check` exige cinco
amostras completas e código de saída zero; em plataformas sem consulta de RSS,
o relatório informa `null` em vez de estimar memória.

Desde 25/09/2026 o `tsc` medido é o do TypeScript 7 (`@typescript/native`), o
mesmo de `npm run typecheck`, e o campo `typescript` do relatório traz a versão
dele. O lançador JS do 7 substitui o próprio processo pelo executável nativo
via `process.execve` em Linux/macOS com Node >= 22.15; no Windows, ou em Node
sem `execve`, o executável roda como processo filho e o RSS amostrado seria o
do lançador, por isso o relatório grava `null` nesses casos.

### Resultado reproduzível em 01/09/2026

Linux x64, Node 25.9.0, TypeScript 6.0.3, cinco amostras por modo, percentil
linear. O baseline foi medido com o mesmo `tsc -b` antes de declarar
`incremental: true`; a versão atual mantém `noEmit`, `skipLibCheck`,
`noUnusedLocals`, `noUnusedParameters` e os mesmos includes.

| Modo | Baseline p50/p95 | Atual p50/p95 | RSS baseline p50/p95 | RSS atual p50/p95 |
| --- | ---: | ---: | ---: | ---: |
| Frio | 51,41 / 54,67 s | 52,60 / 54,24 s | 673.060 / 683.753 KiB | 662.904 / 668.941 KiB |
| Sem mudança (incremental) | 54,96 / 58,01 s | 0,80 / 0,93 s | 674.420 / 682.664 KiB | 72.364 / 72.650 KiB |

O caminho repetido ficou aproximadamente 98,5% mais rápido e 89,3% menor em
RSS. A execução fria não foi artificialmente acelerada nem deixou de validar
tipos: o tempo p50 variou 2,3% dentro da medição local, o p95 caiu 0,8% e o
RSS caiu 1,5% no p50 e 2,2% no p95. Quando uma verificação limpa for necessária,
`npm run typecheck:full` usa `--force`; o CI e o build normal usam o cache
seguro, sem `noCheck`, exclusões novas ou permissões mais frouxas.

### Resultado reproduzível em 25/09/2026: TypeScript 6.0.3 x 7.0.2

Notebook de referência do projeto: Intel Core i5-6200U (2 núcleos, 4 threads),
12 GB de RAM com cerca de 2 GB livres e swap cheio, Linux x64, Node 25.9.0.
Mesmos tsconfigs, mesmos includes, mesmas regras; nenhum tsconfig mudou na
troca. A máquina estava ocupada por outros processos (load average de 1 minuto
entre 5,8 e 7,5 em 4 threads), então os números absolutos variam entre
sessões; a comparação que vale é a intercalada.

**A/B intercalado (o número principal).** Cinco pares alternando
`npx tsc6 -b --force` (TypeScript 6.0.3, o mesmo código do `typescript@6.0.3`
de antes) e `npx tsc -b --force` (TypeScript 7.0.2), medidos com
`/usr/bin/time -v` no mesmo intervalo de carga. Mediana das cinco execuções:

| Typecheck a frio (`tsc -b --force`) | TypeScript 6.0.3 | TypeScript 7.0.2 | Variação |
| --- | ---: | ---: | ---: |
| Tempo de parede (mín–máx) | 25,82 s (23,79–29,31) | 3,20 s (3,02–5,36) | −87,6% |
| CPU de usuário | 33,27 s | 6,53 s | −80,4% |
| Pico de RSS (mín–máx) | 774.436 KiB (772.000–782.664) | 462.596 KiB (449.536–482.124) | −40,3% |

**`npm run benchmark:typecheck` (três amostras por modo, p50/p95).** O TS 6 foi
medido na `main` antes da troca; o TS 7, depois, em outro momento de carga:

| Modo | TS 6.0.3 p50/p95 | TS 7.0.2 p50/p95 | RSS TS 6 p50/p95 | RSS TS 7 p50/p95 |
| --- | ---: | ---: | ---: | ---: |
| Frio | 34,34 / 35,44 s | 3,12 / 3,20 s | 775.220 / 776.588 KiB | 470.164 / 484.564 KiB |
| Sem mudança (incremental) | 0,35 / 0,50 s | 0,11 / 0,12 s | 71.944 / 72.228 KiB | 19.796 / 19.872 KiB |

O RSS incremental do TS 7 nessa tabela veio de uma rodada em que o amostrador
não caiu na fase do lançador. A revisão mostrou que isso não era garantido: no
Linux, o lançador (um Node) roda algumas centenas de ms no mesmo PID antes do
`execve`, e uma rodada chegou a 40.820 / 41.000 KB. Agora a bancada descarta as
amostras em que o PID ainda é o Node. Três rodadas depois do filtro deram
17.160 / 18.568, 19.604 / 19.626 e 19.252 / 19.677 KB (p50/p95). A mesma
máquina, com o filtro removido, deu entre 11.712 e 35.328 KB.

Na `main`, três `tsc -b --force` isolados do TS 6 levaram 33,3 / 36,6 / 34,3 s
com pico de 778.208–783.016 KiB. As três primeiras execuções do TS 7, logo
depois de um `npm ci` limpo e sem load average registrado naquele momento,
levaram 15,7 / 13,7 / 15,4 s com pico de 455.660–497.940 KiB: mesmo nesse pior
caso observado, menos da metade do tempo do 6.

O 7 detecta um `.tsbuildinfo` gravado pelo 6 e refaz os dois projetos
("output for it was generated with version '6.0.3' that differs with current
version '7.0.2'"), então o cache incremental restaurado pela CI não produz
falso verde. Um arquivo temporário com erro de tipo, variável não usada e
`enum` (proibido por `erasableSyntaxOnly`) gerou TS2322, TS6133 e TS1294 com
código de saída 1: o 7 continua aplicando as mesmas regras.

Para quem quiser explorar a memória em máquinas modestas: `tsc -b --force
--singleThreaded` (opção existente no 7.0.2) mediu 4,18–5,31 s e
361.248–375.196 KiB de pico contra 3,18–3,49 s e 456.504–495.056 KiB do
padrão, em três pares intercalados. O projeto mantém o padrão; a troca de tempo por memória fica
como ideia a avaliar.

## Benchmark do npm-runtime do instalador

O instalador precisa levar uma árvore própria do npm porque o usuário pode não
ter Node/npm instalado. O hook `scripts/bundle-npm-runtime.cjs` copia essa
árvore para `resources/npm-runtime/npm`; ele mantém `bin`, `lib`,
`package.json`, dependências de produção e arquivos auxiliares necessários ao
`node-gyp`, mas não leva documentação, mapas de source e diretórios de testes,
exemplos, fixtures, benchmarks, coverage ou `.github`.

### Como executar

```bash
npm run benchmark:npm-runtime -- \
  --iterations=3 --check --out=/tmp/felixo-npm-runtime.json
```

O relatório compara duas cópias do mesmo `app/node_modules/npm`:

- `baseline`: a política anterior, que removia apenas `docs`, `man` e
  Markdown;
- `current`: a política usada pelo `beforePack`, com a poda conservadora dos
  artefatos que não são carregados pelo npm em produção.

Para cada política a bancada mede bytes descompactados, quantidade de
arquivos e um `tar.gz` portátil com `mtime` fixo. Também abre o `npm-cli.js`
com o binário do Electron (`ELECTRON_RUN_AS_NODE=1`) e mede startup, primeira
instalação e atualização em um prefixo/cache descartáveis. A fixture é local e
usa `--offline`; seus scripts de ciclo de vida, binário via PATH, prefixo,
permissões POSIX/Windows e persistência entre processos são conferidos sem
alterar o npm global ou usar credenciais.

O `--check` falha se a política atual não reduzir bytes e arquivos ou se
qualquer uma das duas políticas deixar de instalar/atualizar a fixture. O
benchmark não impõe um ganho artificial de tempo: startup e instalação são
registrados por SO, enquanto a decisão de aceitar a poda exige redução de
artefato e smoke funcional completo.

No CI, o check roda depois do `npm ci` em Ubuntu, Windows e macOS e publica um
JSON por runner. Depois do empacotamento, `release-smoke-<SO>.json` mede ainda
o tamanho da árvore que realmente foi para `resources/npm-runtime` e os
tempos do npm dentro do artefato; o relatório é publicado como artefato do
workflow de release.

## Custo operacional de gerenciadores alternativos

`scripts/package-manager-operational-performance.cjs` mede o custo operacional
de uma fixture de CLI local nos gerenciadores detectados no `PATH`. O `npm-runtime`
vem de `release/*/resources/npm-runtime` quando o diretório existe; fora de um
artefato, o relatório marca a origem como `source-runtime`.

```bash
npm run benchmark:package-managers:performance:check -- \
  --iterations=2 --agents=1,2,5,10 \
  --out=build/package-manager-alternatives.json
```

Cada cenário usa um prefixo por agente e cache temporário, executa a instalação
offline em paralelo e repete a mesma operação no prefixo já preenchido para
representar o caminho quente. São registrados p50/p95 de duração, RSS, CPU,
árvore de processos, I/O de processo quando o SO fornece a métrica, arquivos e
bytes em disco antes/depois da repetição quente e o crescimento persistente.
O JSON inclui deltas contra o `npm-runtime`, ranking de
alternativas elegíveis e os budgets do gate: 120 s de p95, 512 MiB de RSS, 64
processos e 512 MiB em disco.

O escopo é o gerenciador e a CLI de fixture; o runner não abre o renderer nem
mede responsividade do canvas/terminal ou energia. Esses sinais continuam no
`release-smoke`/benchmarks Electron e devem ser combinados ao analisar uma
migração.

`--check` exige que o npm-runtime esteja disponível, que todas as fases fria e
quente terminem com sucesso, que cada gerenciador disponível tenha ao menos uma
fase com RSS/árvore observada e que os budgets não sejam excedidos. Fases
ultracurtas que terminam antes da coleta ficam marcadas como indisponíveis no
JSON, sem serem convertidas em zero. pnpm, Yarn ou Corepack ausentes são mantidos no relatório como
`available: false`; isso permite comparar os três sistemas operacionais sem
instalar ou alterar gerenciadores do usuário. O `Nightly` (job "Gerenciadores
de pacote") publica um relatório por SO; desde o PR #124 a bancada não roda no
CI de cada push nem no Release.

**Órfãos.** Um processo da árvore amostrada que segue vivo depois que a
instalação termina reprova a fase. "Vivo" quer dizer o mesmo processo: mesmo
nome e mesma data de criação da amostra, porque o Windows reaproveita PIDs em
segundos. No Windows, o detector ainda espera até 6 s a tabela de processos
assentar (PR #66). Quando sobra órfão, a fase grava em `orphans` o nome, o pai,
a data de criação e a linha de comando (sem a pasta temporária nem a do
usuário), e observa por mais 20 s: `exitedAfterMs` diz quando ele saiu, ou
`null` se continuou vivo. O veredito é o mesmo nos dois casos; a mensagem do
`--check` traz o nome e o destino de cada um.

Até 04/11/2026, a checagem de identidade nunca rodava no Windows: o script do
PowerShell montava a lista de PIDs como `[1,2]`, que no PowerShell é um tipo, e
saía com erro. O detector caía em `process.kill(pid, 0)`, que conta como órfão
qualquer processo novo com o mesmo PID. Medido nesta data, num Windows 11:
depois de ~440 processos curtos em 10 filas paralelas, 0 a 2 PIDs voltaram a
responder em menos de 6 s, reaproveitados por outro programa. É a causa provável
das falhas raras de 25/09 (yarn-classic, PID 7868) e de 29/10 (npm-runtime, PID
1236), em que todas as instalações tinham saído com código 0.

### Resultado reproduzível em 02/09/2026

Linux x64, Node 25.9.0, Electron 41.10.7 e npm 11.19.1, três repetições por
política. O tamanho é lógico (soma dos bytes dos arquivos); o tarball serve
para comparação estável do conteúdo, não é o formato final do instalador.

| Medida | Baseline | Política atual | Variação |
| --- | ---: | ---: | ---: |
| Arquivos | 1.557 | 1.527 | −30 (−1,93%) |
| Runtime descompactado | 8,47 MiB | 8,41 MiB | −67.388 B (−0,76%) |
| Runtime `tar.gz` | 2,20 MiB | 2,16 MiB | −46.686 B (−2,02%) |
| Startup p50 / p95 | 361,935 / 400,447 ms | 396,303 / 403,559 ms | medido; p95 +0,78% |
| Primeira instalação p50 / p95 | 1.071,468 / 1.336,693 ms | 1.073,195 / 1.347,825 ms | medido; dentro da variância |
| Atualização p50 / p95 | 1.091,226 / 1.154,682 ms | 1.099,577 / 1.110,710 ms | medido; p95 −3,81% |

O ganho é deliberadamente conservador: os 30 arquivos retirados são testes,
exemplos e um PNG de exemplo. Não foram removidos módulos por nome, arquivos
JavaScript/JSON/Python ou a árvore do `node-gyp`, porque o npm pode carregá-los
dinamicamente durante instalação de uma CLI. O smoke local passou nas duas
políticas com instalação e atualização offline, lifecycle, PATH, prefixo,
permissões e persistência; os valores de Windows e macOS ficam nos JSONs da
matriz CI/release.

## Avaliação de alternativas ao npm-runtime

Esta bancada responde à pergunta arquitetural de trocar o npm embutido sem
perder a instalação automática das CLIs. Ela não altera o runtime do produto.
O comando usa a bancada do npm para a política atual e, para pnpm e Yarn
Classic, cria em diretórios temporários um pacote local `tar.gz`, um prefixo,
um cache/store e os shims `node` do Electron. Cada alternativa é executada sem
rede depois do bootstrap do gerenciador; são conferidos instalação, atualização,
prefixo, binário no PATH, execução e isolamento. O `--ignore-scripts` torna a
comparação segura, portanto scripts nativos de CLIs reais continuam sendo um
gate de migração separado.

```bash
npm run benchmark:package-managers -- \
  --iterations=2 --check --out=/tmp/felixo-package-managers.json
```

O relatório JSON não grava caminhos da máquina nem saída ilimitada de processos.
Ele separa cinco papéis:

| Candidato | O que é medido | Limite importante |
| --- | --- | --- |
| npm-runtime | árvore embutida, startup, instalação e atualização offline | é o contrato já exercitado por CLIs oficiais, lifecycle, PATH, permissões e persistência |
| pnpm | runtime, bootstrap Corepack, startup e global add/update em `global-dir` + `PNPM_HOME/bin` | exige política própria de store, `PNPM_HOME`, scripts de build e cache offline |
| Yarn Classic | runtime, bootstrap Corepack, startup e `global add/update` em prefix/global-folder | mantém global install, mas não usa o layout nem os comandos de prefixo do npm |
| Yarn moderno | runtime, bootstrap e prova do comando global | PnP/`dlx` não fornece o global install npm-style que o launcher atual exige |
| Corepack | seu próprio runtime e bootstrap frio/quente de versões fixas | é uma ponte; não substitui os artefatos/cache dos gerenciadores nem remove a política de rede |

### Resultado reproduzível em 03/09/2026

Linux x64, Node 25.9.0, Electron 41.10.7, duas repetições de instalação e
atualização. Os bytes são a soma lógica da distribuição do gerenciador; o
`tar.gz` portátil é uma referência comparável, não o formato final do
instalador. O startup das alternativas é uma execução direta de `--version`;
o npm tem p50/p95 da bancada própria. Os números de instalação são p50/p95.

| Candidato | Versão | Arquivos / descompactado / `tar.gz` | Startup | Primeira CLI | Atualização |
| --- | --- | ---: | ---: | ---: | ---: |
| npm-runtime | 11.19.1 | 1.527 / 8,41 MiB / 2,16 MiB | 2.093 / 2.787 ms | 2.857 / 2.925 ms | 3.391 / 3.667 ms |
| pnpm | 11.25.0 | 456 / 19,36 MiB / 4,85 MiB | 4.317 ms | 11.678 / 12.244 ms | 11.542 / 12.322 ms |
| Yarn Classic | 1.22.22 | 12 / 5,09 MiB / 1,19 MiB | 1.464 ms | 5.283 / 5.672 ms | 5.087 / 5.116 ms |
| Yarn moderno | 4.10.3 | 2 / 2,85 MiB / 1,01 MiB | 1.509 ms | não aplicável | não aplicável |
| Corepack | 0.34.6 | 54 / 1016,0 KiB / 223,7 KiB | bootstrap frio: 2.682–8.203 ms | depende do gerenciador | depende do gerenciador |

O pnpm foi funcional, mas levou cerca de 2,3 vezes o tamanho descompactado do
npm e teve instalação/atualização mais lentas nesta máquina. Yarn Classic foi
menor que o npm, porém ainda precisou de uma hierarquia global própria e ficou
mais lento na instalação. Yarn moderno confirmou a incompatibilidade: em um
diretório sem projeto, `yarn global add` falhou de forma esperada; o fluxo
documentado é `yarn dlx`/projeto, que não mantém a CLI no prefixo isolado do
app. Corepack exigiu download no primeiro uso em cache vazia; um produto
offline teria de fixar versão/hash e distribuir ou pré-popular esse cache.

A decisão desta task é **manter o npm-runtime**. A alternativa não é aprovada
por ser menor em um único aspecto: ela precisa preservar instalação global de
CLIs oficiais, atualização, binários, shims, permissões, isolamento por
`userData`, lifecycle nativo, funcionamento offline e os três sistemas
operacionais. Uma migração futura só pode começar depois de fixar versões e
hashes, repetir o smoke em Linux/Windows/macOS com o artefato empacotado e
medir CLIs reais, memória, proxy e primeiro uso sem rede.

Referências de comportamento: [npm install global](https://docs.npmjs.com/cli/v11/commands/npm-install/), [pnpm install offline](https://pnpm.io/cli/install), [pnpm setup e PNPM_HOME](https://pnpm.io/cli/setup), [Yarn Classic global](https://classic.yarnpkg.com/lang/en/docs/cli/global/), [Yarn moderno `dlx`](https://yarnpkg.com/cli/dlx), [PnP do Yarn](https://yarnpkg.com/features/pnp) e [Corepack](https://github.com/nodejs/corepack#offline-workflow).

No CI, `ci.yml` executa `--check` e publica um JSON por runner. Em cada PR, a
matriz de SOs do job `benchmarks` mede só o npm-runtime
(`--managers=npm-runtime`) e o job `dependency-policy` roda a comparação
completa no Linux, sobre o app empacotado. A comparação completa nos quatro SOs
roda no workflow `nightly.yml`. A ausência de um gerenciador opcional fica
explícita como `unavailable`; se ele estiver presente e falhar no smoke, o job
falha. `--strict` fica disponível para uma bancada que exija pnpm e Yarn
Classic no host.

## E2E do contexto inicial do Canvas

Esta bancada protege a fronteira entre **digitar contexto** e **submeter uma
tarefa**. Ela usa o `TerminalSessionStore` real conectado ao
`PtyProcessManager` real; somente o factory do PTY é substituído por um processo
fake determinístico, sem CLI externa, login ou credencial. O fake registra cada
escrita que o manager entrega e classifica contexto, prompt explícito e Enter.

```bash
npm run test:canvas-context
```

O teste cobre shell, launcher opaco, Openia direto, Claude, Codex e Gemini. As
flags são construídas pelos mesmos builders usados pelo Canvas. O aceite exige,
para cada caminho com contexto, exatamente uma referência sem `\r`/`\n` final,
nenhuma execução causada por essa referência e um prompt explícito posterior.
Também cobre reidratação do mesmo node, preservação de `accountId`/`providerId`
e `cwd`, prontidão condicionada a conexões/arquivos e resume compatível/fallback
identificável.

O comando registra no log do runner a plataforma, Node/Electron disponíveis e a
ordem/quantidade das escritas. Ele é seguro para a matriz de desenvolvimento:

| Camada | Linux | macOS | Windows |
| --- | --- | --- | --- |
| Store + manager + PTY fake | `npm run test:canvas-context` | mesmo comando | mesmo comando |
| App empacotado + Canvas visual com CLI real | pendente de runner/fixture segura | pendente de runner/fixture segura | pendente de runner/fixture segura |

Na matriz CI, o mesmo comando também grava um JSON sanitizado em `build/` e o
publica como artefato por sistema operacional, inclusive quando o job falha.
Esse relatório contém somente o resultado do Vitest; não contém prompt,
credencial ou conteúdo de arquivo.

O teste não promete que uma CLI real esteja autenticada e não abre prompt de
login. A validação visual de um Canvas empacotado com cada CLI real continua
fora deste gate: o workflow de release atual valida o artefato e o PTY básico,
mas ainda não injeta este cenário no renderer empacotado. Ela depende de um
runner de CI/release e de uma fixture de sessão não pessoal; se um runner não
estiver disponível, o bloqueio deve ser publicado no artefato do runner, nunca
convertido em um falso sucesso local.

# Ciclo de instalação das CLIs (runner e workflow)

O app instala as CLIs de IA (Claude, Gemini e Codex) sozinho na abertura. O defeito que mais
incomoda quem usa é ele **reinstalar a cada abertura** ou a cada atualização do app. Os testes
unitários do ciclo (`cli-auto-install.test.cjs`) usam instalador e detecção falsos; este runner roda
o **módulo de produção de verdade**, com o npm de verdade, e prova o ciclo inteiro. Ele roda sozinho
no CI, em runners descartáveis, no workflow `Ciclo de instalação das CLIs`
(`.github/workflows/ciclo-instalacao-clis.yml`), de duas origens: o **código-fonte** do commit e o
**app empacotado** instalado pelo NSIS do último Release (seção "O app instalado", abaixo).

## O que o runner prova

Quatro rodadas, cada uma abrindo o serviço de instalação automática (`registerCliAutoInstallHandlers`)
num perfil isolado:

| Rodada | Situação | Esperado |
| --- | --- | --- |
| 1 | primeira abertura, CLI ausente | **instala** |
| 2 | segunda abertura, mesma versão do app | **não reinstala** |
| 3 | "upgrade" (a versão do app muda), binário intacto | **não reinstala** |
| 4 | "upgrade" com o binário apagado | **reinstala** |

"Não reinstalar" é conferido por dois sinais: o estado devolvido (`idle`) **e** o número de chamadas
ao instalador (zero). Só o estado esconderia uma reinstalação adiada por arquivo travado, que
também termina em `idle`.

O alvo (`latest` do registry) é consultado uma vez e **fixado** nas quatro rodadas. O Gemini publica
um `nightly` por dia (o alvo medido em 22/10/2026 foi `0.67.0-nightly.20261022…`); sem fixar, uma
publicação no meio do script faria o app reinstalar com razão e o runner acusaria uma regressão que
não existe.

## O app instalado (NSIS de verdade)

Rodar do código-fonte usa o `node_modules/npm` do projeto. O app que o usuário instala não: ele
resolve o npm por `resolveNpmCliPath` (`app/electron/core/node-runtime.cjs`), que procura primeiro
`process.resourcesPath/npm-runtime/npm/bin/npm-cli.js` e só depois o `node_modules`, e usa o próprio
executável do app como Node (`getNodeExecutable()` = `process.execPath`). Um defeito nesse caminho
(o `npm-runtime` não entrar no pacote, ou a resolução cair no `node_modules` que não existe no
instalado) passava despercebido pelas duas origens acima.

Com `--packaged "<Felixo AI Core.exe>"` o runner **se reexecuta dentro do executável do app**
(`ELECTRON_RUN_AS_NODE=1`), carrega os módulos de produção do `app.asar` dele e roda as mesmas quatro
rodadas. Além do comportamento, ele agora **julga o runtime**: cada rodada que instala precisa ter usado
o npm de `resources/npm-runtime/npm/bin/npm-cli.js` e o executável do app como Node; qualquer outro é
`regressao`. O resumo traz a linha "App instalado: `<exe>` (versão); o ciclo rodou dentro dele, com
npm X em `resources/npm-runtime/...`".

No workflow isso é a entrada `instalado` da matriz (só o `claude`: o que ela prova não depende da CLI).
O passo "Instalar o app pelo NSIS do Release" baixa o `*win-x64.exe` do último Release (ou da tag do
input `versao`) e o instala em silêncio (`/S /D=<pasta>`, em PowerShell, porque o Git Bash reescreve
`/S` e `/D=`). **O NSIS só é instalado nesse runner descartável**: numa máquina de uso pessoal ele
viraria a instalação do Felixo (registro, atalhos, auto-update). Ele prova a **versão já publicada**,
não o commit; só o script do runner vem do checkout.

Se o Release for mais velho que o runner e não tiver um módulo que ele usa (`install-retry.cjs`, por
exemplo), o filho sai com o código **4** (`erro-do-runner`) e nomeia o módulo, em vez de cair com o
código 1 do `require` quebrado, que seria lido como regressão.

## O upgrade real entre dois instaladores

A rodada 3 das outras origens **simula** a atualização (troca a versão que o app grava). A entrada
`upgrade` da matriz faz o que a pessoa vive, com dois instaladores publicados e o `userData` de
verdade do runner (`%APPDATA%\felixo-ai-core`, o que o NSIS novo não pode apagar):

1. instala em silêncio o Release anterior ao alvo que tenha instalador `win-x64` (quem não tem é
   pulado; sem nenhum, o job falha);
2. `--fase antes`: rodadas 1 e 2 **dentro do app antigo**, gravando o estado em `antes.json`, fora do
   `userData`;
3. instala o alvo (o último Release, ou a tag do input `versao`) **por cima, na mesma pasta**;
4. `--fase depois`: rodadas 3 e 4 **dentro do app novo**, sobre o mesmo `userData`. O veredito e o
   relatório são das quatro rodadas.

Se o app não mudou de versão entre as fases, a segunda sai com o código 4: o instalador novo não
substituiu o antigo e nada foi provado. O `latest` da CLI consultado na fase "antes" vai no estado,
para uma publicação no meio do job não virar uma reinstalação legítima lida como regressão. A fase
"depois" **não é repetida** em caso de infra (a rodada 4 apaga o binário, e repetir faria a rodada 3
reinstalar): rode a workflow de novo.

O ciclo roda em modo Node dentro do executável (o mesmo do job `instalado`): prova o instalador e o
módulo de instalação de cada versão, não a janela aberta nem a atualização pelo botão do app (o
instalador com o app aberto e com os parâmetros do `electron-updater` é exercitado pelo
`reproduzir-nsis-app-aberto.ps1`, que não olha as CLIs).

## O Codex num Windows sem Node

O `windows-latest` traz Node, então o `codex.cmd` do npm funciona nele e as quatro rodadas não veem o
`Error: stdin is not a terminal` de quem instala o app sem Node. O job `instalado` tem por isso um passo
a mais, `app/scripts/codex-sem-node.cjs`, que sobe o app recém-instalado (perfil isolado, `devtools
launch --packaged`) com o `PATH` sem Node e com `ProgramFiles` numa pasta vazia, porque o app acrescenta
`Program Files\nodejs` sozinho. O app instala as CLIs como na primeira abertura, e o passo abre o Codex
pelo mesmo `pty.spawn` do bloco do canvas, num PTY real:

1. **Com o atalho nativo** (`clis\native-bin\codex.cmd`), a interface do Codex precisa aparecer.
2. **Sem ele** (o passo o apaga), o mesmo Codex precisa falhar com `stdin is not a terminal`. É o
   controle negativo, em toda execução: se o Codex abrir mesmo assim, o passo reprova, porque deixou de
   olhar para o defeito.

O `CODEX_HOME` é isolado e aponta um provedor local que não existe, então a interface abre sem conta e
nada é enviado. Código de saída: 0 provado, 1 reprovado, 2 quando a instalação das CLIs não terminou (não
há o que provar). Como o resto do job, ele prova a **versão já publicada**.

## Quando o workflow roda

- **Push na `main`**, só quando muda código que o ciclo executa (a lista está em `on.push.paths`, sem
  os testes) ou o próprio workflow. É onde nasce "alguém muda o `planAutoInstall` e volta a
  reinstalar sempre".
- **Toda segunda-feira, 09:30 UTC.** Pega uma publicação nova da CLI de terceiros que quebre a
  instalação vista pelo app, sem depender de commit nosso.
- **Sob demanda:** Actions > *Ciclo de instalação das CLIs* > *Run workflow*. As opções
  `controle`, `controle_npm` e `infra` ligam os controles negativos (abaixo); `versao` escolhe a tag do
  Release cujo instalador os jobs `instalado` e `upgrade` instalam (vazio = o último).

Fica **fora do CI de PR** (rede real, minutos de duração, falha por instabilidade do registry) e
**fora do Release** (uma falha de rede de terceiros atrasaria a publicação do instalador e deixaria
um pré-release órfão). O `official-cli-install.yml` também roda instalação real fora do PR, mas com
`npm install -g` cru: prova que o npm instala a CLI, não que o Felixo decide certo sobre reinstalar.

No Windows a matriz é `gemini` (fonte), `claude` (fonte), `codex` (fonte), `claude` (instalado) e
`claude` (upgrade); o `claude` pela fonte roda também no Linux e no macOS.

O **Codex** tem no Windows o caso conhecido da dependência nativa opcional
(`@openai/codex-win32-x64`): sem ela o npm sai com 0, o app recusa a instalação e o veredito é
`falha-de-instalacao`, com a frase do app no problema da rodada. Se acontecer, é defeito para
investigar, não motivo para tirar o Codex da matriz. O alvo dele costuma ser um `alpha`, porque a
política de atualização do app é a versão mais nova entre todos os canais.

### Onde o vermelho da execução agendada aparece

- Na aba Actions, no workflow *Ciclo de instalação das CLIs* (filtro `event:schedule`).
- No e-mail ou no sino do GitHub de **quem criou o workflow ou mexeu por último no `cron`** (hoje, a
  conta dona do repositório), e só se as notificações de Actions estiverem ligadas em *Settings >
  Notifications* dessa conta ([regra do GitHub](https://docs.github.com/en/actions/concepts/workflows-and-actions/notifications-for-workflow-runs)).
  O workflow não abre issue nem manda outro aviso.

O `cron` é só o horário mínimo: nas nove segundas de 26/10 a 21/12/2026 todas as execuções agendadas
ficaram verdes, mas o GitHub as começou de quase 7h a mais de 21h depois do marcado. Conferir no dia seguinte.

## Veredito e código de saída

Em CI, "falhou" tem dois donos muito diferentes: o ciclo do Felixo regrediu, ou o registry do npm e a
rede do runner tropeçaram. O runner termina com um veredito, e o workflow o transforma numa anotação
que diz de quem é o problema:

| Código | Veredito | Significa | O que fazer |
| --- | --- | --- | --- |
| 0 | `ok` | as 4 rodadas como esperado | nada |
| 1 | `regressao` | reinstalou quando não devia (rodadas 2 e 3), não reinstalou quando devia (rodada 4) ou, no app instalado, a instalação usou um npm que não é o de `resources/npm-runtime` (ou um Node que não é o do app) | **defeito do Felixo.** Olhar o último commit que mexeu em `cli-auto-install*`, `managed-cli-*`, `node-runtime.cjs`, no catálogo ou no `bundle-npm-runtime.cjs` |
| 2 | `infra` | a instalação falhou **só** com assinatura de rede passageira, mesmo depois das repetições do app | **não é regressão.** O workflow já repetiu até 3 vezes; rodar de novo, e olhar o status do registry do npm se persistir |
| 3 | `falha-de-instalacao` | a instalação falhou sem sinal de rede, inclusive quando o npm sai com 0 e o app recusa o que ficou instalado | pacote publicado quebrado, dependência nativa ou defeito do Felixo; a saída do npm está no resumo da run |
| 4 | `erro-do-runner` | o ambiente isolado não estava limpo, a instalação automática estava desligada, o script quebrou ou o app instalado é mais antigo que o runner e não tem um módulo que ele usa | o resultado não prova nada sobre o ciclo; ver o log |

A distinção entre 2 e 3 usa o resultado **cru** do instalador (`output`, `timedOut`, `errorCode`) e a
mesma regra do retry do app (`isTransientNetworkFailure`, em `electron/core/install-retry.cjs`), não
o texto de status da interface. Uma falha de rede misturada com uma de outro tipo conta como 3.

**Só o código 2 é repetido** (até 3 tentativas, com 60 s e 120 s de espera). Uma regressão nunca é
repetida: repetir mascararia o vermelho que importa.

A página da run mostra o veredito na primeira linha, a tabela das rodadas e a saída do npm das
tentativas que falharam. Log, relatório JSON e resumo ficam no artefato
`ciclo-instalacao-<cli>-<origem>-<sistema>` (30 dias), também quando a run passa.

## Controles negativos

São três, e cada um PRECISA terminar vermelho com o veredito certo. Servem para provar que o vermelho
é visível: se um controle terminar em qualquer outro veredito, o runner deixou de enxergar o defeito
e nada do que ele diz vale.

- **`controle` (regressão).** `--control-regressao` no script. Apaga o binário **antes** da rodada 2,
  então ela reinstala; o veredito esperado é `regressao` (código 1), acusando só a rodada 2. No job
  `upgrade` o binário é apagado **entre os dois instaladores**, e quem acusa é a rodada 3.
- **`controle_npm` (caminho do npm, só no app instalado).** `--control-npm` junto de `--packaged`.
  Troca o npm esperado por um que não é o do pacote (`resources/npm-fora-do-pacote/...`); o app
  instalado, que usa o certo, precisa ser acusado: veredito esperado `regressao` (código 1) nas
  rodadas que instalam (1 e 4). Prova que o runner enxerga um npm resolvido no lugar errado. A frase
  do problema diz "não o do pacote" e cita o caminho que o app usou de verdade, que nesta execução é
  o certo; o resumo traz a nota de que é um controle.
- **`infra` (rede).** Só no workflow. Aponta `npm_config_registry` para uma porta fechada
  (`127.0.0.1:9`) apenas no passo do ciclo; o `npm ci` anterior usa o registry normal. O veredito
  esperado é `infra` (código 2), depois de 3 tentativas do script (cada uma com as 3 do app), com as
  esperas de 60 s e 120 s anunciadas em avisos e as rodadas 2 a 4 não executadas.

## Rodar à mão

```
cd app
npm ci --ignore-scripts          # basta: o ciclo só precisa do node_modules/npm
node scripts/cli-auto-install-real-repro.cjs --cli gemini
node scripts/cli-auto-install-real-repro.cjs --cli claude --report relatorio.json --summary resumo.md
node scripts/cli-auto-install-real-repro.cjs --cli gemini --control-regressao   # sai com 1
```

Contra um app já empacotado (pasta `win-unpacked` do `npm run pack` ou o conteúdo extraído do
instalador; o `--packaged` aceita o `.exe` do app):

```
node scripts/cli-auto-install-real-repro.cjs --cli claude --packaged "C:\caminho\Felixo AI Core.exe"
node scripts/cli-auto-install-real-repro.cjs --cli claude --packaged "C:\caminho\Felixo AI Core.exe" --control-npm   # sai com 1
```

**Não instale o NSIS na sua máquina para isso.** Para ver o conteúdo do instalador sem instalar, o
`7za.exe` que o electron-builder deixa em `%LOCALAPPDATA%\electron-builder\Cache\7zip@...\bin` abre
o `.exe` (`7za x -o<pasta-vazia> Felixo-AI-Core-<versão>-win-x64.exe`) e entrega exatamente a árvore
que o NSIS grava. Isso prova o app empacotado; o que só o instalador de verdade prova (a instalação
silenciosa em si) quem prova é o job `instalado` do workflow.

(`npm run repro:cli-auto-install -- --cli gemini` faz o mesmo.) Faz chamadas reais ao registry do npm.
Tudo acontece em pastas temporárias, com `HOME`, `APPDATA`, `LOCALAPPDATA` e `FELIXO_USER_DATA_DIR`
apontando para fora do que existe, só neste processo: **suas CLIs e o seu perfil do Felixo não são
tocados**, e o npm global do sistema nunca é consultado.

O teste offline do próprio runner (`app/scripts/cli-auto-install-real-repro.test.cjs`) roda
no CI de cada PR, sem rede: um instalador falso grava os arquivos que o npm gravaria e o módulo de
produção toma as decisões de verdade.

## Referência medida

| Onde | gemini | claude |
| --- | --- | --- |
| Windows 11 de desenvolvimento, Node 25 (22/10/2026) | 32 s / 3,6 s / 3,2 s / 45 s (rodadas 1 a 4) | 17 s / 2,1 s / 1,8 s / 36 s |
| `windows-latest`, Node 22.23.3 (run 39793776727) | ciclo de **237 s**; instalação de 131 s e de 65 s | ciclo de **42 s** |
| `windows-latest`, controle de regressão (run 39795135591) | 375 s, com a instalação extra | 78 s |
| `windows-latest`, controle de infra (run 39800353973) | `infra` em 15 s por tentativa; o passo todo levou 3 min 47 s | `infra` em 15 s por tentativa |
| `windows-latest`, app instalado pelo NSIS do v0.1.486 (run 40012434715) | não roda | ciclo `ok` em **46,9 s** (9,1 / 3,7 / 0,1 / 34,1 s); o NSIS silencioso levou 34 s (182 MB, npm 11.21.1 em `resources/npm-runtime`); job de 2 min 24 s |
| `windows-latest`, controle `controle_npm` (run 40013209966) | não roda | `regressao` nas rodadas 1 e 4, 48,1 s; só o job `instalado` ficou vermelho |

Nos três sistemas (run 51027508264, 22/12/2026, commit `f8ca5c2d`), o `claude` pela fonte terminou em
`ok`, com o job inteiro (checkout, `npm ci` e ciclo, sem a fila) em **34 s** no `ubuntu-latest`, **51 s**
no `macos-latest` e 1 min 48 s no `windows-latest`. Por isso o gatilho de push ficou nos três: o
job do macOS custa menos que o do Windows.

O job inteiro do gemini levou 5 min na run normal e perto de 7 na de controle de regressão; o
`timeout-minutes` (30 no job, 25 no passo) cobre o pior caso legítimo, que é o de infra com 3
tentativas (o controle de infra mede o piso desse caso: 15 s x 3 mais 60 s e 120 s de espera).

Medições locais que explicam o que o runner faz:

- **Codex, no Windows de desenvolvimento (22/10/2026):** 4 rodadas em `ok` (20 s / 0,7 s / 0,1 s /
  36 s), alvo `@openai/codex@0.164.0-alpha.12`. Foi a medição feita antes de ele entrar na matriz;
  no `windows-latest` os tempos ainda não foram anotados.
- **App empacotado, no Windows de desenvolvimento (23/10/2026):** o conteúdo do NSIS do v0.1.486,
  extraído com o `7za` (sem instalar), deu `ok` em 51,7 s (15,9 / 1,6 / 0,1 / 34,1 s); com
  `--control-npm`, `regressao` (código 1) em 50,5 s. Um `win-unpacked` de 21/10, anterior ao
  `install-retry.cjs`, saiu com 1 por `require` quebrado antes de o runner tratar isso (hoje sai com 4).
- **Empacotar no Node 25.3.0 do Windows de desenvolvimento** falhava no `cpSync` do
  `bundle-npm-runtime.cjs` (`node_modules/npm/bin/node-gyp-bin/node-gyp`, erro com texto "The operation
  completed successfully"). Corrigido em `8f3a26ac`; em 22/12/2026 o `electron-builder --dir` passou em
  caminho acentuado no Node 22.24.0, 24.22.3 e 25.3.0.
- **Registry apontado para uma porta fechada, local:** `infra` (código 2) em 15,5 s, com a saída real do
  npm (`ECONNREFUSED`).

## Isolamento do PATH

A detecção do app resolve o **primeiro** caminho do `PATH`. O runner tira do `PATH` a pasta gerenciada
real do Felixo, o npm global e **toda pasta que já tenha o executável da CLI sob teste**. Esta última
regra veio de um erro medido: na máquina de desenvolvimento, o `codex.cmd` do Openia estava no `PATH` e
passava na frente da pasta gerenciada; ele quebrava, a detecção dizia "Faltam CLIs de IA" e a
reprodução medida era a da máquina, não a do ciclo. Num runner limpo isso não acontece. A pasta de
**outra** CLI não é tocada.

## O que este runner não cobre

- **O Release só é provado depois de publicado.** Os jobs `instalado` e `upgrade` testam
  instaladores já publicados, não o do commit; um defeito no empacotamento só aparece na run seguinte
  à publicação.
- **macOS e Linux, só pela origem fonte.** Desde 15/11/2026 o Claude roda também no `ubuntu-latest`
  e no `macos-latest`. Lá o npm global grava em `lib/node_modules`, e o app lia `node_modules`
  (versão desconhecida, reinstalação a cada abertura) sem nenhum job ver. Os jobs `instalado` e
  `upgrade` continuam só no Windows (o NSIS); o AppImage e o DMG não passam pelo ciclo.
- **O Codex no Linux e no macOS.** Só o Windows o roda. O **Openia** não passa pela instalação
  automática (instala por `pip`, sob confirmação).
- **Quando o próprio GitHub está instável.** O Actions teve um incidente em 22/10/2026 (listagens de
  runs defasadas ou vazias). O ciclo em si não depende dessas listagens, mas o Release gate e o passo
  "Verificar o CI" do Release dependem, e dispararam Releases sem necessidade naquele dia.

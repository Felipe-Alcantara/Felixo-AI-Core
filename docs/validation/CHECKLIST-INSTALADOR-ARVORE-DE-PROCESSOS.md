# Checklist manual — instalador sem processo órfão (Windows, macOS e Linux)

Cancelar uma instalação de CLI, ou deixar o tempo limite de 10 minutos acabar, tem de
encerrar **toda** a árvore do `npm` (npm → shell → script de pós-instalação → o que ele
subiu), não só o `npm`. O PR #84 (`app/electron/core/process-tree.cjs`) corrigiu isso, e o
mesmo cenário agora roda sempre no CI, dentro de `app/scripts/release-smoke.cjs`, contra o
app empacotado nos três sistemas. Depois dele, o CI roda o controle negativo (passo 2 abaixo):
se matar só o npm não deixar órfão, o Release reprova, porque o "0 sobreviventes" não provaria
nada. No relatório `release-smoke-*.json`, são os campos `installerKill` e
`installerKillControl`.

Este roteiro é para o que o CI não dá: **ver rodando numa máquina real**, com o app
empacotado de verdade e a evidência de que nada sobrou. Ele usa o mesmo cenário
(`app/scripts/installer-kill-smoke.cjs`), então a prova que você gera é a mesma do CI,
só que fora dele.

## O que o cenário faz

1. Abre o executável do app **empacotado** como Node (`ELECTRON_RUN_AS_NODE`) e carrega de
   dentro do `app.asar` o `managed-cli-installer` que o app usa de verdade, com o npm que
   vai dentro do pacote.
2. Instala um pacote local cujo `postinstall` sobe um processo neto e fica esperando. A
   árvore real é `app (npm) → shell → script → neto`.
3. Tira a fotografia da árvore (`ps` no macOS e no Linux, `Get-CimInstance` no Windows).
4. **Cancela** (`AbortController`) e, em outro cenário, **deixa o tempo limite estourar**.
5. Quem confere é o runner, depois que o driver saiu, pid a pid e pelo nome do processo
   (pid reaproveitado por outro programa não conta). Sobrou alguém: o smoke falha e o
   runner encerra o que sobrou.

## Requisitos

- Node 22.12 ou mais novo e o repositório clonado. O script só usa Node: não precisa de
  `npm install` para rodá-lo.
- Um app empacotado:
  - **macOS:** o `.zip` ou o `.dmg` da release (o script abre ele sozinho, em pasta
    descartável), ou um `.app` gerado por `npm run pack`.
  - **Linux:** o `.AppImage` da release (o script extrai) ou `linux-unpacked`.
  - **Windows:** a pasta `win-unpacked` de `npm run pack`. **Não instale o `.exe` NSIS**: ele
    registraria a cópia de teste como a instalação do Felixo nesta máquina. Sem o
    Visual Studio (o `node-pty` não recompila), use `npx electron-builder --dir
    -c.npmRebuild=false` depois de `npm run build`; o `node-pty` vem dos binários prontos.

## Roteiro

1. **Rodar o cenário.**

   ```bash
   cd app
   node scripts/installer-kill-smoke.cjs --artifact <app empacotado> --report evidencia.json
   ```

   Esperado: `"result": "passed"` e, em cada cenário, `"survivors": 0`:
   - `cancel` com `outcome: "cancelled"`;
   - `timeout` com `outcome: "timeout"`;
   - `treeSize` de pelo menos 3 e `treeDepth` de pelo menos 3 (npm, shell e script).
2. **Controle negativo.** Mata só o npm, como o `child.kill()` de antes do PR #84:

   ```bash
   node scripts/installer-kill-smoke.cjs --artifact <app empacotado> --only cancel --control
   ```

   Esperado: `"survivors"` **maior que zero**. Se der zero, o sistema limpou os órfãos
   sozinho e esta máquina não prova nada sobre o kill de árvore: anote isso na evidência.
   O runner encerra os órfãos do controle ao terminar.
3. **Olho humano (opcional).** Em outro terminal, durante o passo 1, liste os processos do
   app. O pico é de uns 5 processos por uns segundos; no fim não pode sobrar nenhum que
   tenha subido depois do começo:
   - macOS: `ps -axo pid,ppid,comm | grep -i "Felixo AI Core"`;
   - Linux: `ps -eo pid,ppid,comm | grep -i felixo`;
   - Windows (PowerShell): `Get-Process "Felixo AI Core" | Select-Object Id, StartTime`.
4. **Registrar.** Anexe o `evidencia.json` e diga a máquina (sistema, versão e se o app
   era o `.dmg`, o `.zip` ou a pasta desempacotada). O JSON não traz caminho pessoal.

## Referência medida (Windows, 21/10/2026)

Windows 11 Pro, pasta `win-unpacked` gerada do commit `85d688d` (sem rebuild do `node-pty`),
copiada para um caminho sem acento:

| Cenário | Resultado | Medidas |
| --- | --- | --- |
| `cancel` | `cancelled`, 0 sobreviventes | script de pós-instalação no ar em 5,8 s; árvore de 5 processos e 4 níveis (`app` → `cmd.exe` → `conhost.exe` → `app` → `app`); tudo resolvido 182 ms depois do cancelamento |
| `timeout` | `timeout`, 0 sobreviventes | prazo de 20 s (o mínimo, calculado a partir do tempo do `cancel`); mesma árvore |
| `cancel --control` | 2 sobreviventes | matar só o npm deixou o script e o neto vivos (os dois `Felixo AI Core.exe`) |

## Referência medida (macOS e Linux, 22/12/2026)

Máquinas virtuais do GitHub, pacote publicado v0.1.710 (`.zip` no macOS, `.AppImage` no Linux),
três repetições seguidas com o mesmo resultado e nenhum processo do teste sobrando no fim
([rodada 51218776080](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51218776080)):

| Máquina | `cancel` e `timeout` | `cancel --control` | Teste das rotas |
| --- | --- | --- | --- |
| macOS 26.7.3, Apple M1 virtual | árvore de 3, 0 sobreviventes | 2 sobreviventes | 14 de 14 |
| Ubuntu 22.04.5 | árvore de 4, 0 sobreviventes | 3 sobreviventes | 14 de 14 |
| Ubuntu 26.04.1 | árvore de 4, 0 sobreviventes | 3 sobreviventes | 14 de 14 |

No macOS, com o `.zip` em quarentena (como o navegador entrega), o `spctl` recusa o app, que não é
notarizado (o `README.md` ensina a liberar). O executável chamado pelo terminal, como o script faz,
rodou mesmo assim, e o `cancel` deixou 0 sobreviventes. O duplo clique no Finder não foi visto.

## Rotas Python (pip) e script

O catálogo instala o Openia pelo `pip` do Python do sistema, e o instalador aceita qualquer
comando. Essas rotas passam por `runBufferedCommand` (`app/electron/services/official-cli-service.cjs`),
não pelo npm do pacote, então o cenário acima não as cobre. A garantia é a mesma (prazo e
cancelamento encerram a árvore inteira) e a prova é um teste de processo real, que também roda
no Windows, no Ubuntu e no macOS do CI (o job do Ubuntu ARM só roda os testes nativos):

```
cd app
node --test electron/services/install-routes-process-tree.test.cjs
```

São quatro rotas (npm, limpeza do cache do npm, Python, script `.cmd`/`.sh`) × prazo, cancelamento e
um **controle** que mata só o processo imediato e precisa deixar o neto vivo, mais o fechamento do app
no meio de uma instalação e a prova da própria sonda: 14 testes. A rota Python é pulada, com aviso,
se a máquina não tem Python 3. Todos passam: nenhum processo sobra. Se o controle falhar, o cenário não
discrimina o defeito naquela máquina e o resto do resultado não prova nada.

Referência (Windows 11, 22/10/2026, Python 3.14.2 pelo `py.exe`, pip 25.3), com o `py` e o `pip`
reais e um alvo inalcançável, para não instalar nada:

| O que | Resultado |
| --- | --- |
| Prazo de 3 s num Python que sobe um neto (antes do conserto) | `timedOut` e **1 sobrevivente** (o neto `python.exe`) |
| O mesmo cenário depois do conserto | `timedOut` e 0 sobreviventes |
| Cancelar um `pip install` travado conectando (`py.exe` + `python.exe` vivos) | `cancelled` em 3,4 s no total e 0 sobreviventes |
| `installOfficialCli('openia')` contra uma porta fechada | 3 tentativas do pip, esperas de 300 e 600 ms, "A rede falhou nas 3 tentativas." |

Para ver a procura do Python numa máquina real (Mac ou Linux), sem instalar nada:

```
cd app
node -e "require('./electron/services/official-cli-service.cjs').resolveInstallRuntime({ runtime: { kind: 'python', minVersion: '3.10' }, label: 'o Openia', platformName: process.platform }).then(console.log)"
```

Devolve `{ ok: true, command, version }` ou a mensagem do que falta (Python ausente, antigo ou
sem pip). Em 22/12/2026 achou o `python3` no macOS (3.15), no Ubuntu 22.04 (3.10) e no 26.04 (3.14);
num Debian 12 sem o pip, pediu `sudo apt install python3-pip`, e sem Python, pediu a instalação.

## Pontos de atenção

- **Caminho com acento no Windows.** O atalho `node.cmd` que o app gera começa com
  `chcp 65001` (só para ler o caminho: a página de código volta antes de a CLI rodar, e o
  código de saída dela é repassado), então o `cmd.exe` o lê em UTF-8 mesmo na página OEM do
  console (cp850/cp437). O cenário roda a partir de uma pasta com acento; antes ele recusava
  esse caso. A prova do atalho é
  `electron/services/managed-cli-runtime.integration.test.cjs` (`test:native`).
- **Job object do Windows.** O libuv põe os filhos de um processo Node num job object que
  mata tudo quando o pai morre. Por isso, só um neto que escapou do job (ou a árvore real
  do npm, que passa pelo `cmd.exe`) deixa órfão no Windows; o controle do passo 2 mostra
  se ele ficou discriminante naquela máquina.
- **O cenário não toca na sua instalação.** Tudo roda em pasta descartável, com um prefixo
  e um cache de npm próprios. Nenhuma CLI sua é instalada ou removida.
- Se o smoke inteiro (`scripts/release-smoke.cjs`) falhar localmente antes do cenário, na
  etapa de entrega de catálogo do PTY, isso não é do instalador: use o
  `installer-kill-smoke.cjs` direto.

# Guia do Usuário Final - Felixo AI Core

Status: concluido.
Última revisão: 2026-09-29.

Este guia é para quem quer instalar e usar o Felixo AI Core como aplicativo
desktop. O Felixo centraliza CLIs de IA instaladas no seu computador, como
Claude Code, Codex e Gemini, e organiza agentes, arquivos, notas, projetos e
ferramentas num canvas visual.

O canvas é o modo principal e recomendado. O modo de chat foi depreciado e
permanece acessível apenas para compatibilidade com sessões e exportações
antigas; novos fluxos devem ser iniciados por blocos e terminais do canvas.

## 1. Modos de uso

O Felixo AI Core pode ser usado de duas formas:

- **App instalado:** baixe um artefato em GitHub Releases e abra como aplicativo desktop. Este é o fluxo recomendado para usuários finais.
- **Código-fonte:** clone o repositório e rode `python3 start_app.py`. Este fluxo é voltado para desenvolvimento, testes e contribuição.

Em qualquer instalação, o app abre diretamente no canvas. O botão **Chat** da
barra continua disponível para consultar uma sessão legada, mas não é a
superfície indicada para iniciar trabalho novo.

No modo instalado, o auto-update fica ativo apenas quando o app está empacotado. No modo código-fonte, o launcher tenta atualizar a branch atual antes de iniciar; no macOS, o prompt de atualização forçada vem confirmado por padrão. A atualização manual continua disponível com `python3 start_app.py --update`.

## 2. Instalação por sistema operacional

Acesse a página de Releases do projeto:

https://github.com/Felipe-Alcantara/Felixo-AI-Core/releases

### Linux

Artefatos configurados:

- `.AppImage` para `x64` e `arm64`.
- `.deb` para `x64`.

Os pacotes pedem glibc 2.34 ou mais nova (Ubuntu 22.04, Debian 12 ou mais recentes). Os publicados até a v0.1.702 pediam glibc 2.42: em um Ubuntu 24.04 o app abria, mas nenhum terminal funcionava.

Use o AppImage quando quiser o fluxo mais simples e compatível com auto-update:

```bash
chmod +x Felixo-AI-Core-*.AppImage
./Felixo-AI-Core-*.AppImage
```

Use o `.deb` quando quiser instalação tradicional em Debian/Ubuntu:

```bash
sudo dpkg -i Felixo-AI-Core-*.deb
```

Observação: o `.deb` é útil para instalação tradicional, mas o fluxo de atualização dentro do app deve priorizar AppImage.

Com o AppImage, **Iniciar com o sistema** (Configurações → Geral) abre o arquivo `.AppImage` de onde ele está. Depois de uma atualização, ou se você mover o arquivo, abra o Felixo uma vez: o item de login passa a apontar para o novo caminho.

### Windows

Artefato configurado:

- `.exe` com instalador NSIS para `x64`.

Baixe o arquivo `Felixo-AI-Core-*-win-x64.exe`, execute o instalador e siga as etapas. Como a distribuição pública ainda pode não estar assinada digitalmente, o Windows SmartScreen pode exibir um alerta. Nesse caso, clique em **Mais informações** e depois em **Executar assim mesmo**, desde que você tenha baixado o arquivo da página oficial de Releases.

Ainda não há versão portátil oficial em `.zip` para Windows.

#### Instalação silenciosa (script)

Para instalar ou atualizar sem janelas, rode o instalador com `/S` (e, se quiser outra pasta, `/D=C:\caminho`, sempre por último). Se o Felixo estiver aberto, o instalador **fecha o app** e segue. Isso vale também quando a instalação anterior está numa pasta registrada com nome curto do Windows (`C:\Users\FULANO~1\...`). Se mesmo assim a versão anterior não puder ser removida, o instalador termina com **código de saída 2** em vez de esperar indefinidamente.

Instalação "para todos os usuários" pede administrador. Um usuário sem admin rodando `/S` numa máquina com instalação para todos fica parado no pedido de elevação do Windows (UAC). Em script, rode o instalador elevado ou use a instalação por usuário, que é o padrão do Felixo.

#### Felixo instalado na pasta temporária

O Windows apaga a pasta temporária (`%TEMP%`) de tempos em tempos. Se o seu Felixo foi instalado lá, a próxima atualização o muda sozinha para a pasta padrão, com os atalhos, o "iniciar com o sistema" e os seus dados no lugar. A cópia antiga só é apagada depois que a nova abre. Quem escolheu outra pasta continua nela.

### macOS

**Requisito: macOS 13 (Ventura) ou mais novo.** O app usa o Electron 45, que não roda no macOS 12 (Monterey) nem em anteriores; nesses sistemas o macOS recusa abrir o app e mostra que a versão é antiga demais.

Artefatos configurados:

- `.dmg`.
- `.zip`.

Baixe o arquivo adequado à arquitetura publicada na release, abra o `.dmg` e arraste o app para **Aplicativos**.

#### A primeira abertura é bloqueada — isso é esperado

O Felixo AI Core não tem o certificado pago da Apple (o pacote leva só uma assinatura *ad-hoc*), então o macOS não consegue conferir quem o publicou e barra a primeira abertura de cada download. Para liberar:

Arraste o app para **Aplicativos** antes de abrir: fora dessa pasta ele pode não conseguir se atualizar.

1. Abra o app. Aparece o aviso **O Item Felixo AI Core Não Foi Aberto** (“A Apple não pôde verificar se o item Felixo AI Core está livre de algum malware…”), com os botões **Mover para o Lixo** e **OK**. Clique em **OK**, não no Lixo.
2. Abra **Ajustes do Sistema > Privacidade e Segurança** e role até **Segurança**. Está escrito **O app Felixo AI Core foi bloqueado para proteger o Mac.**, com o botão **Abrir Mesmo Assim**.
3. Clique nele. O macOS pergunta **Abrir o Item Felixo AI Core?**; clique em **Abrir Mesmo Assim** (não em **OK**).
4. Digite o nome de usuário e a senha de um administrador do Mac. O app abre.

Com o sistema em inglês: **Done** no aviso, depois **System Settings > Privacy & Security > Open Anyway**, **Open Anyway** de novo e a senha.

As atualizações instaladas pelo próprio app não pedem isso de novo. Se você baixar o `.dmg` outra vez pelo navegador, o macOS volta a perguntar. Se o botão **Abrir Mesmo Assim** não aparecer, tente abrir o app mais uma vez e volte aos Ajustes. No macOS 13 e 14 também vale clicar com o botão direito no app e escolher **Abrir**.

Quem preferir o Terminal pode, em vez dos passos acima, tirar a marca de quarentena do app já instalado:

```bash
xattr -dr com.apple.quarantine "/Applications/Felixo AI Core.app"
```

> **Só faça isso com arquivos baixados da [página oficial de Releases](https://github.com/Felipe-Alcantara/Felixo-AI-Core/releases).** Esses passos desativam uma proteção real do sistema — a verificação existe justamente para barrar software de origem desconhecida. Confira o `sha256` publicado na release se quiser validar o download.

**Senha do chaveiro depois de cada atualização.** Na primeira abertura de uma versão nova, aparece **Felixo AI Core deseja acessar a chave “felixo-ai-core Safe Storage” de suas chaves**, mesmo que você não tenha salvado nenhuma chave no app. Digite a senha do seu usuário do Mac e clique em **Permitir Sempre** (em inglês, *Always Allow*). O pedido volta na atualização seguinte: sem o certificado da Apple, o chaveiro trata cada versão como um programa novo.

Enquanto você não responde, o app abre e funciona, mas ainda não consegue ler o que está guardado: os agentes perguntam tudo, a lista de contas só aparece depois da resposta e um terminal de conta por chave de API não abre, com um aviso do motivo. Nada se perde: com a resposta, as permissões voltam sozinhas, e é só abrir de novo o terminal que foi recusado. Se você clicar em **Negar**, o que estava guardado continua no lugar, mas só volta quando você fechar o app, abrir de novo e permitir.

**Se você já usava o app no Mac e a atualização falha.** As versões antigas saíam sem o pacote selado: o macOS dizia que o app estava “danificado” e a atualização pelo app falhava (**Falha ao atualizar**). Baixe o `.dmg` mais novo uma vez e arraste por cima, em **Aplicativos**; daí em diante o app volta a se atualizar sozinho.

## 3. CLIs externas e contas de IA

O Felixo AI Core não inclui modelos de IA pagos. Ele detecta e executa CLIs disponíveis no sistema operacional e, no gerenciador de modelos, pode acionar instaladores oficiais via `npm` para Codex, Claude Code e Gemini.

Perfis padrão atuais:

- `Codex CLI` com comando `codex`.
- `Claude Code CLI` com comando `claude`.
- `Gemini CLI` com comando `gemini`.
- `Codex App Server` com comando `codex app-server`.
- `Gemini ACP` com comando `gemini --experimental-acp`. Se o Google recusar a conta pessoal na tela de login do Gemini CLI, o bloco mostra uma faixa com o motivo e o caminho: abrir um agente Antigravity no lugar.
- `Openia` como launcher das interfaces compatíveis com OpenRouter.
- `Antigravity CLI` com comando `agy`: a substituta da Gemini CLI para contas
  individuais do Google desde 18/06/2026. O instalador é um script oficial do
  Google: o app não o roda sozinho na primeira abertura, só pelo botão de
  instalar, depois de você confirmar. O login é feito por você, rodando `agy`
  num terminal. Ele fica no cofre do sistema (no Windows, o Gerenciador de
  Credenciais), não numa pasta, então vale para o usuário inteiro: a
  Antigravity não tem conta com pasta de login própria nem entra na cadeia de
  contas. A quota aparece em **Limites e uso** a partir da CLI 1.5.22 (atualize
  com `agy update`); com chave de API do Gemini não há quota de conta.
- `OpenCode` (comando `opencode`) e `Hermes Agent` (comando `hermes`), para quem
  já os usa. Ver [OpenCode e Hermes](#opencode-e-hermes).

Cerca de quatro segundos depois de abrir, o Felixo confere as CLIs oficiais em
cada abertura e as leva para a versão mais nova publicada, **inclusive
pré-lançamento** (canais como `next`, `preview` e `alpha`):

- a cópia que o app mantém na pasta gerenciada dele;
- a instalação feita pelo **npm global** do sistema (`npm install -g`), quando houver;
- as instalações fora do npm: o **instalador nativo** do Claude (`claude update`), o
  **Homebrew** (Claude), o **pnpm** e o **Volta**. O app confere a versão no próprio
  executável depois. Em pré-lançamento, o nativo tenta a versão exata e, se o canal
  nativo não a tiver, segue o canal da instalação e o aviso diz isso; o Homebrew também
  segue o canal dele. **Se você desligou a atualização do Claude** (`DISABLE_UPDATES`,
  `DISABLE_AUTOUPDATER` ou `minimumVersion` no `settings.json`), o app não mexe nele.

Quando algo muda de versão, aparece um aviso curto, por exemplo "Codex CLI 0.150.1 →
0.163.0-alpha.11" ou "Claude Code CLI do sistema 2.1.287 → 2.1.300". Se a versão nova
do Claude Code, do Codex ou do Gemini CLI for diferente daquela em que a
[Leitura](#leitura-a-resposta-do-agente-como-texto-formatado) foi conferida, o aviso diz
isso: caso a aba Leitura saia torta, use a aba Terminal. Uma CLI aberta,
por um agente ou por outro programa (a extensão do Claude no navegador mantém o
`claude` aberto o tempo todo), é atualizada assim mesmo: os agentes que já estavam
abertos seguem na versão antiga até serem reiniciados, e os novos já abrem na nova. Se o
npm encontrar algum arquivo travado, o app tenta de novo sozinho 5 minutos depois. Sem
acesso ao registry, a cópia do app usa a última versão/hash conhecida pelo release (sem
nunca voltar para uma versão mais antiga que a já instalada) e a instalação do sistema
não é tocada.

Se você abrir o app sem internet, as CLIs que faltam são instaladas sozinhas quando a
conexão voltar, em até 5 minutos, sem precisar clicar em **Tentar de novo**. Se a
conexão falhar só na hora do download, a instalação fica para a próxima abertura do
app (ou use o botão).

Para desligar essa rodada, abra **Configurações → Geral** e desmarque **Instalar e
atualizar as CLIs sozinho**. Desligado, o Felixo não instala as CLIs que faltam, não
atualiza nenhuma e não repara uma instalação quebrada: instale pelo Chat, em
**Configurar modelos → CLIs oficiais**, ou pelo seu terminal. A rodada que já começou
termina, e ligar de novo começa uma na hora.

CLIs e ferramentas detectadas pelo app:

- `claude`, `codex`, `gemini`, `opencode`, `hermes` e `ollama`, como providers de IA.
- `git`, para operações Git e contexto de repositório.
- `node` e `python3`, para runtimes auxiliares quando algum fluxo precisar deles.

Autentique cada CLI no terminal, seguindo a documentação oficial do provider. O Felixo pode abrir o comando de login em um terminal do sistema, mas a configuração de chaves/API, login ou assinatura continua acontecendo na própria CLI ou no ambiente do sistema. A exceção é o launcher Openia: sua chave do OpenRouter é configurada no formulário do agente, sem ser exibida novamente ou armazenada no canvas.

No configurador do Openia, **Login do sistema** usa a chave global do Openia. Ao escolher ou criar uma conta, a chave digitada fica cifrada e vinculada somente àquele perfil; uma conta sem chave não herda a chave global e é bloqueada antes da abertura do terminal. O campo mostra apenas se existe uma chave, nunca o valor dela. Se o sistema estiver sem chaveiro seguro, o Felixo recusa guardar a chave.

Antes de abrir a ferramenta, o Openia testa a chave no OpenRouter. Se ela for recusada (inválida, revogada, sem permissão ou com o limite esgotado), o terminal mostra a resposta do OpenRouter em cerca de um segundo e o bloco ganha a faixa **O OpenRouter recusou a chave**, que diz onde trocá-la: Agente → Openia → a conta do bloco (ou **Login do sistema**, quando o bloco não usa conta) → Chave do OpenRouter. Sem internet, o Openia só avisa que não conseguiu testar a chave e abre a ferramenta mesmo assim. Com o saldo zerado, ele avisa que modelos pagos vão falhar e também abre: os modelos gratuitos (`:free`) continuam funcionando.

Ao remover uma conta, o Felixo pede confirmação e tenta apagar a pasta de login
do perfil. Se essa pasta já tiver sido removida (`ENOENT`), a remoção continua;
em qualquer outra falha, a conta e sua credencial são preservadas, um diagnóstico
seguro é exibido e o botão pode ser tentado novamente depois de corrigir o
bloqueio.

Links oficiais úteis:

- Claude Code: https://docs.anthropic.com/en/docs/claude-code/getting-started
- Codex CLI: https://developers.openai.com/codex/cli
- Gemini CLI: https://google-gemini.github.io/gemini-cli/docs/get-started/
- Antigravity CLI: https://antigravity.google
- OpenCode: https://opencode.ai/docs/
- Hermes Agent: https://hermesagent.com/docs/getting-started/installation
- Git: https://git-scm.com/downloads
- Ollama: https://ollama.com/

Se uma CLI estiver instalada, mas não for detectada, confirme no terminal:

```bash
claude --version
codex --version
gemini --version
git --version
```

Se o comando funcionar no terminal, mas não no app, reinicie o Felixo. Em instalações fora do `PATH` padrão, defina `FELIXO_CLI_PATHS` com uma ou mais pastas extras onde os executáveis ficam instalados. Para ver em quais pastas o app procura, use o diagnóstico de CLIs: a lista **PATH que o app enxerga** fica no fim dele (veja "Uma CLI não foi detectada" em [Solução de problemas](#7-solução-de-problemas)).

### OpenCode e Hermes

Os dois aparecem no menu **Agente**, abrem num terminal na pasta do projeto e
recebem o texto de contexto como os outros agentes. O Felixo **não instala** nem
atualiza nenhum deles: se o comando não for encontrado, o bloco não abre e mostra
o comando oficial (no macOS o aviso sai no próprio terminal).

| | OpenCode | Hermes Agent |
| --- | --- | --- |
| Instalar no Windows (PowerShell) | `npm install -g @opencode/cli` | `iex (irm https://hermesagent.com/install.ps1)` |
| Instalar no macOS e Linux | `curl -fsSL https://opencode.ai/v2/install \| bash` | `curl -fsSL https://hermesagent.com/install.sh \| bash` |
| Login e modelo | dentro dele (`/connect`) | `hermes setup` e `hermes model` |
| Yolo | `--auto`, só na 2.0 ou mais nova | `--yolo` |
| Licença | MIT | MIT |
| Telemetria | a documentação não declara; confira antes de usar com dado sensível | a documentação diz que não coleta |

- **OpenCode age sem pedir confirmação por padrão**, com o Yolo ligado ou
  desligado. Para ele perguntar, configure as permissões no `opencode.jsonc`.
  Na 2.0 ou mais nova, cada bloco abre com servidor próprio (`--standalone`),
  para o comando `felixo` e o ambiente do bloco chegarem às ferramentas dele;
  isso gasta mais memória por bloco.
- **Fechar o bloco do Hermes não interrompe o trabalho**: ele roda num serviço do
  próprio Hermes. Use `/stop` antes de fechar. Pelo mesmo motivo, o comando
  `felixo` e o ambiente do bloco podem não chegar às ferramentas dele.
- **Ainda ficam de fora** nos dois: instalação e atualização pelo app, contas com
  login separado e cadeia, limites e consumo, escolha de modelo no menu,
  retomada de conversa (o bloco reaberto começa uma conversa nova), Leitura
  formatada e os MCPs cadastrados no app.

### Cadeia de contas: seguir em outra conta com a sua confirmação

Com mais de uma conta cadastrada (duas do Codex, ou uma do Claude e uma do
Codex, por exemplo), a **cadeia de contas** ajuda a continuar um trabalho em
outra conta quando a atual bate o limite de uso, perde o login ou fica sem
crédito. Ela vem **desligada** e nunca troca de conta sozinha: toda troca mostra
de qual conta sai, para qual vai e por quê, e só acontece depois que você
confirma. A regra completa está na
[Política de Contas](../projeto/POLITICA-CONTAS.md).

**Como ligar.** Quem já usava o app vê uma vez o aviso **Novidade: Cadeia de
contas**. **Ver** mostra onde ela fica, e a novidade continua em **Ajuda →
Novidades**.

1. Abra **Configurações → Contas e limites**, na parte **Cadeia de contas**.
2. Ligue **Cadeia de contas**. Ela começa na estratégia **Ordem manual**, com
   todas as contas **desabilitadas**: habilite as que podem receber uma troca.
   Nenhuma conta passa a ser usada sem uma ação sua.
3. Ordene a lista pelos botões **↑** e **↓** (ou Alt+↑/↓ na linha focada). A
   lista pode misturar provedores.
4. Se quiser, declare em cada conta a **cobrança** (Assinatura ou Uso) e o
   **multiplicador** do plano, de 1 a 100 (20 para um plano "20x", por exemplo).
   Sem declaração, o multiplicador vale 1 e aparece como "não declarado".

As contas do Gemini entram na cadeia, mas o login delas é conferido com uma
chamada pequena ao modelo (a Gemini CLI não tem outro jeito de confirmar), que
gasta um pouco de cota a cada checagem e leva até um minuto. Conta individual do
Google (gratuita, AI Pro ou Ultra) aparece com "a checagem falhou" e o motivo:
desde 18/06/2026 a Gemini CLI não as atende. O **Login do sistema** nunca entra na cadeia nem
recebe uma troca, porque a identidade dele muda por fora do app.

**Quando uma conta está apta.** Uma conta só recebe uma troca quando está
habilitada, fora de espera, sem uma janela de uso zerada numa medição recente e
com o login **conferido pela própria CLI, naquela conta, nos últimos 15
minutos**. O botão **Conferir agora** faz essa checagem. Ela é local: prova que a
credencial existe na pasta da conta, não que o servidor vai aceitá-la. O app
nunca confere login em segundo plano. Numa proposta, ele confere no máximo 3
contas, com no máximo 2 CLIs rodando ao mesmo tempo.

**Estratégias.** Todas escolhem só entre as contas aptas. O empate fica com a
ordem manual.

| Estratégia | Qual conta vem primeiro |
| --- | --- |
| **Ordem manual** (padrão ao ligar) | A primeira apta na ordem da lista |
| **Rodízio** | A primeira apta depois da última que de fato recebeu uma troca. Recusar ou uma abertura que falhou não gastam a vez |
| **Mais quota primeiro** | A de maior capacidade, com `capacidade = restante% × multiplicador`. O restante% é o da janela mais apertada (5 h com 90% e semanal com 5% dá 5%). Assim, 50% num plano 20x (1.000) vem antes de 100% num plano 1x (100). Contas sem medição recente vão depois de todas as medidas, na ordem manual |
| **Assinatura antes de uso** | Primeiro as de assinatura, depois as de cobrança desconhecida, por último as de cobrança por uso. Cobrança desconhecida nunca é tratada como assinatura |

"Mais quota" usa só as medições feitas nos últimos 15 minutos. O diálogo de troca
tem o botão **Medir agora**. Comparar capacidade entre provedores diferentes é
uma aproximação, por isso o diálogo mostra os números e a fonte, e a decisão é
sua.

**Trocar antes do limite.** Logo abaixo da estratégia, **Trocar antes do limite** vem
desligado. Ligado, quando a medição atual de uma conta passa do **Limiar de uso**
(começa em 90% e vai de 50% a 99%), a cadeia propõe a troca antes de a CLI parar:

- **Onde vale:** só nos blocos em "Automática (cadeia)" daquela conta, e só com
  medição feita nos últimos 15 minutos. Medição velha não dispara nada.
- **Faixa no bloco:** "Uso acima do limiar da conta Pessoal às 14:32", com **Ver
  opções**. O diálogo é o mesmo da troca por limite; como o terminal antigo ainda
  trabalha, ele avisa isso antes de abrir o bloco novo.
- **Sem espera:** a conta não entra em espera, porque ainda roda.
- **Uma vez por janela:** **Agora não** silencia até a janela renovar. O limite de
  verdade continua propondo como sempre.
- **Destino:** com a opção ligada, uma conta acima do limiar fica por último na
  escolha de outra troca ou de um bloco novo. Só é escolhida se não houver outra
  abaixo dele.

**Quando uma conta bate o limite.**

- O bloco mostra uma faixa, por exemplo "Limite da conta Pessoal às 14:32 · em
  espera até 16:40", com **Ver opções** e **Não era limite**. O painel
  **Notificações** ganha um item fixo com as propostas pendentes. Nenhuma janela
  abre sozinha, então um Enter digitado em outro terminal não confirma nada.
- A conta entra **em espera** até o horário de volta: o que a CLI imprimiu, o de
  uma medição recente ou, sem nenhum dos dois, uma estimativa (5 h no Claude,
  15 min nos demais). Reiniciar o app não tira a conta da espera. **Não era
  limite** libera a espera e silencia aquele aviso.
- Se o limite foi de uso extra ("out of extra usage · resets …"), vencido o
  horário o bloco pergunta **Pode usar o uso extra?**. A conta só volta com
  **Sim, pode usar** (também na lista da cadeia); conferir o login não basta.
  **Agora não** esconde a pergunta e a conta continua em espera.
- **Ver opções** abre **Trocar de conta?**. O diálogo mostra a conta de origem, o
  horário da detecção, a linha que a CLI imprimiu (com segredos mascarados), até
  quando a conta fica em espera e de onde veio esse horário. Mostra também as
  contas aptas na ordem da estratégia, com a primeira marcada como
  **Recomendada** e o motivo da posição, as contas que estão fora e por quê, e o
  custo: o tamanho do contexto que será enviado e quem paga (a assinatura da
  conta de destino ou créditos por uso).
- O foco começa na opção recomendada, e Enter sobre ela não confirma. Os botões
  são **Abrir bloco novo em ‹destino›**, **Agora não** (também com Esc), **Não era
  limite** e **Fixar este bloco na conta atual**.
- Depois de **Agora não**, a mesma proposta não volta sozinha. Se a CLI avisar o
  mesmo limite de novo depois que você mandar outra mensagem, o bloco mostra só
  uma faixa discreta lembrando que você recusou a troca, com **Trocar de conta**
  (abre o diálogo de novo) e **Dispensar**.
- Num bloco no **Login do sistema**, o app só avisa: não há conta própria para
  pôr em espera nem para trocar.

**O bloco novo leva o contexto.** Confirmar abre um bloco **novo** na conta de
destino, com o histórico do terminal antigo como ponto de partida, com segredos
mascarados e uma única vez. O último pedido não é redigitado: o agente é
orientado a conferir o estado real do repositório antes de refazer qualquer
ação. Com o Claude Code em tela cheia, o que vai é a conversa inteira, lida do
arquivo da sessão que ele grava (ver **Passagem com o Claude em tela cheia**,
abaixo). A caixa **Pedir para o agente continuar assim que abrir** vem marcada;
desmarcada, o contexto chega sem ser enviado. Se a troca muda de provedor, o
diálogo avisa que a retomada nativa não vale entre provedores e que o histórico
irá para o outro provedor, e mostra a caixa **Yolo no bloco novo** (acesso
total, sem confirmações), que vem marcada. Desmarque para o bloco novo pedir as
confirmações do provedor. No mesmo provedor, o diálogo só diz se o
bloco novo abre com ou sem Yolo, igual ao antigo. Com o Openia de destino, as
permissões são escolhidas no menu dele.

**Passagem com o Claude em tela cheia.** Vale para **Passar responsabilidade**
e para a troca de conta. Em tela cheia o terminal só guarda a tela de agora, então
o app lê o arquivo da sessão do próprio Claude Code: vão as suas mensagens, as
respostas e um resumo de cada ferramenta usada, sem os resultados delas, com os
segredos mascarados. O diálogo diz que a conversa veio do arquivo. Numa conversa
grande a leitura leva alguns segundos, e o botão de confirmar espera. Conversa
grande demais perde o trecho do meio, e o diálogo avisa. Sem arquivo que dê para
ler, vai só a tela, e o aviso de tela cheia aparece.

O terminal antigo fica **parado e intacto**. O app não escreve nele, não o pausa
e não o fecha. A faixa dele passa a apontar para o bloco que continuou o
trabalho, e só você o fecha. Dois cuidados:

- Se o terminal antigo ainda estiver produzindo saída, a confirmação pede um
  segundo "abrir mesmo assim".
- O Claude pode estar programado para continuar sozinho na conta antiga
  ("set to continue automatically at …" ou, em versões antigas, "continuing
  automatically at …"). O diálogo avisa, porque isso poria dois
  agentes no mesmo trabalho. Se não quiser isso, pressione Esc no terminal antigo
  ou feche-o; o botão **Ir para o terminal antigo** só leva o foco até ele.

**Bloco fixo e bloco na cadeia.** O campo **Conta** de cada bloco tem um modo:

- **Fixa** é o padrão. Um bloco aberto com uma conta escolhida à mão continua
  nela, inclusive os blocos que já existiam antes da atualização. Quando bate o
  limite, recebe o aviso e a conta entra em espera, mas **nunca** recebe uma
  proposta de troca. A faixa oferece **Passar responsabilidade…**, com o motivo
  já preenchido, para você escolher o próximo agente e a próxima conta.
- **Cadeia** vale para o bloco aberto com **Automática (cadeia)** e para o bloco
  criado como continuação confirmada.
- O selo do bloco mostra "Pessoal · fixa", "Pessoal · cadeia" ou "Login do
  sistema". Nos detalhes do terminal, **Fixar nesta conta** e **Voltar para a
  cadeia** mudam o modo a qualquer momento. Desligar a cadeia faz todos os
  blocos pararem de receber propostas. Nada disso muda um processo que já está
  rodando.

**Automática (cadeia).** Com a cadeia ligada, o campo **Conta** ganha essa opção
nos provedores com checagem de login. Antes de abrir, a tela mostra qual conta
será usada (por exemplo, "A cadeia vai usar: Trabalho, primeira apta na ordem
manual"), e o clique em **Abrir** é a confirmação. Um bloco novo só considera
contas do mesmo provedor do agente escolhido. Sem conta apta, a abertura é
recusada com os motivos: ela **nunca** cai no Login do sistema.

**Falhas que não são limite.** Queda de rede, servidor sobrecarregado e tempo
esgotado mostram um aviso curto ("trocar de conta não resolve"), sem espera e
sem proposta. O limite de um **modelo** do Codex ("usage limit for ‹modelo›")
pede troca de modelo, não de conta. Um erro 403 também não propõe troca: costuma
ser falta de acesso, não limite.

**Registro de trocas.** A aba **Trocas** do painel **Limites e uso** lista as
últimas 50 trocas, avisos e decisões, com data e hora, origem → destino, motivo e
estado, e o botão **Ir para o bloco**. Uma recusa de permissão ou de teto de custo
feita com motivo aparece como **pedido no chat**, sem destino. O registro nunca guarda
o histórico do terminal, chaves ou caminhos de perfil.

**Resumo por pessoa.** A aba **Resumo** do mesmo painel mostra, para o período
escolhido (**Dia**, **Semana** de segunda a domingo, **Mês** ou **Ano** em torno
da **Data**, ou **De / até** com os dois dias inteiros; o dia de hoje por padrão), o total de sessões, interações e tempo
ativo e o que cada pessoa fez com os agentes, por agente e modelo, com um aviso
para o que merece atenção (sessão ainda aberta, interrompida porque o app fechou, ou sem nenhuma
interação). A pessoa é o campo **Responsável** do bloco do agente: quem cria o
bloco escolhe (campo opcional no menu de criação) e dá para mudar nos detalhes
do bloco, valendo a partir do próximo reinício dele. Blocos sem responsável
aparecem no fim, como "Sem responsável". O resumo só lê o registro de sessões,
que guarda metadados (nunca o que foi digitado), só é montado quando você abre a
aba, troca o período ou a data ou clica em **Atualizar**, e nada dele sai do app
sozinho. As aprovações pendentes ainda não são registradas, então não aparecem.

**O que cada agente entregou.** Quando uma sessão termina (ou o app fecha), o app
guarda o assunto do último commit feito na pasta do bloco enquanto a sessão esteve
aberta. O que chegou por `pull` não conta. O **Resumo** mostra, por agente, as
cinco últimas entregas do período, e a exportação traz todas (coluna `result`).
Sessão sem commit, pasta sem Git ou sessão ainda aberta contam como "sem resultado
registrado". Como o que vale é o commit da pasta, dois agentes trabalhando na mesma
pasta podem mostrar a mesma frase.

**Exportar o registro.** No fim da mesma aba, escolha o **Formato** e clique em
**Exportar registro**: o app pergunta onde salvar. O arquivo cobre o período
escolhido. O **CSV** (para planilha) traz uma linha por sessão; o **JSON** traz
as sessões e os totais por dia, semana, mês e ano, contados no horário UTC.
A coluna `user_id` traz um código anônimo, sorteado uma vez em cada instalação:
separa os computadores quando se juntam exportações e não identifica a pessoa
(quem faz isso é o **Responsável**, que também sai no arquivo). Apagar os dados do
app e instalar de novo gera outro código.

**Relatório da sessão.** Ainda na aba **Resumo**, escolha o período (para uma
sessão que passou da meia-noite, use **De / até**) e clique em **Gerar
relatório**. O texto mostra as horas ativas, as pausas de mais de 30 minutos sem
atividade e o tempo por frente (o projeto de cada bloco), no fuso do computador.
Conta como atividade o texto enviado a um agente ou uma sessão aberta; o que o
agente faz sozinho não conta. O tempo ativo do relatório pode ser maior que o do
resumo acima: o resumo só soma intervalos de até 5 minutos entre um envio e outro. **Copiar relatório** e **Salvar relatório** são as
únicas saídas: nada é enviado sozinho.

**O que o registro guarda de cada envio.** Cada Enter é marcado como digitado,
do catálogo (prompt, skill, preset ou gerador) ou de contexto (o que o próprio
app entrega, como passagem de responsabilidade, arquivo do canvas ou aviso de
colaboração). Fora os digitados, fica também a identificação do que foi enviado
(identificador, nome, origem, composição e se o app enviou sozinho), nunca o
texto. A exportação do registro traz a contagem de cada tipo por sessão. O que
foi registrado antes desta marcação aparece como digitado.

**Modelo e esforço.** A sessão começa com o que foi escolhido ao abrir o bloco e
passa a mostrar o que a CLI informa ter usado (no Claude, Codex e Gemini; o
Gemini só informa o modelo). Se você trocar no meio da conversa, por exemplo com
`/model`, vale o último, e a sessão fica marcada como alterada: o **Resumo**
conta essas sessões e a exportação traz `settings_from_launch` igual a 0. Uma
troca feita antes da primeira medição, em um bloco aberto no modelo padrão, não
tem com o que ser comparada e não é marcada.

**O que o app nunca faz sozinho.**

- Trocar de conta sem a sua confirmação.
- Trocar a conta de um terminal que já está rodando.
- Escrever, pausar ou fechar o terminal antigo.
- Reenviar o último pedido ao bloco novo.
- Abrir um bloco no Login do sistema porque a lista de contas falhou.
- Conferir login ou medir uso em segundo plano.

**Mudanças que você pode notar ao atualizar.**

- **Credenciais herdadas.** Um terminal com conta própria não herda mais as
  chaves de API do ambiente do app: saem `ANTHROPIC_API_KEY`,
  `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN` e
  `CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR` (Claude); `OPENAI_API_KEY`,
  `CODEX_API_KEY` e `CODEX_ACCESS_TOKEN` (Codex); `GEMINI_API_KEY`,
  `GOOGLE_API_KEY`, `GOOGLE_APPLICATION_CREDENTIALS` e
  `GOOGLE_GENAI_USE_VERTEXAI` (Gemini). Antes, uma chave de API no ambiente fazia,
  por exemplo, o Claude de uma conta de assinatura cobrar por uso, e a conta
  escolhida deixava de ser quem paga. Se você usava um perfil de conta junto com
  uma chave de API de propósito, abra o terminal no **Login do sistema**, que
  continua igual, ou faça o login por chave dentro da própria CLI naquele perfil.
  A **Cadeia de contas** mostra só os **nomes** dessas variáveis quando estão no
  ambiente do app, nunca os valores.
- **Claude por chave de API.** No agente **Claude**, **Conta → Nova conta por
  chave de API…** guarda a chave do Console da Anthropic, cifrada. Essa conta
  abre um **bloco de conversa** em vez do terminal. O bloco roda o Claude Code
  sem a tela dele, e é esse modo que usa os créditos promocionais do Agent SDK;
  o Claude Code no terminal só aceita saldo comprado.
  - O bloco precisa de um **Projeto**.
  - Sem **Yolo**, cada edição ou comando pede **Permitir/Negar** dentro do bloco.
  - O gasto da conversa aparece em US$ no topo do bloco.

- **Acompanhar pelo celular (Remote Control):** no menu do agente Claude, a caixa
  **Acompanhar pelo celular (Remote Control)** (desligada por padrão) abre o
  terminal com `--remote-control "<nome do bloco>"`. A sessão aparece no app
  Claude do celular e em claude.ai/code, e o que você digitar lá chega ao
  terminal do bloco. Exige login claude.ai (assinatura); contas por chave de API
  abrem o bloco de conversa e não usam isto. Cuidado: quem entrar na sua conta
  claude.ai dirige o agente com as permissões que ele tiver no PC, então ative
  "Require trusted devices" na conta. A caixa também some quando o ambiente tira
  o Claude do login claude.ai: `ANTHROPIC_BASE_URL` próprio, chave ou token no
  ambiente ou no `settings.json`, Bedrock, Vertex ou Foundry. No cartão do bloco
  aparece **Remote Control ligado** e, quando o Claude escreve o link da sessão
  no terminal, o botão **Abrir no navegador**. A linha some se ele disser que a
  conexão caiu ou foi recusada. O computador precisa ficar ligado e o
  processo vivo; retomar o bloco mantém a opção, e a mensagem digitada pelo
  celular aparece no histórico como se fosse do terminal.
  - Dá para **colar** (Ctrl+V) ou **soltar** imagens no campo da mensagem, até 10
    por vez.
  - Detalhes no [Guia de Contas e Limites](GUIA-CONTAS-E-LIMITES.md#claude-por-chave-de-api-bloco-de-conversa).
- **Troca silenciosa corrigida.** Antes, se a lista de contas falhasse ou a conta
  salva tivesse sido removida, o configurador abria o bloco no Login do sistema
  sem avisar. Agora aparece "Não foi possível carregar as contas; o bloco não vai
  abrir no login do sistema por engano." (com **Tentar de novo**) ou "A conta
  salva "‹nome›" não existe mais. Escolha outra conta ou o login do sistema.", e
  a abertura fica bloqueada até você escolher.
- **Uma conta por agente.** O configurador lembra a última conta de cada agente
  (Claude, Codex, Gemini…). Antes, ao trocar de agente, a escolha do outro se
  perdia. Na primeira abertura depois da atualização, a conta que estava salva
  passa a ser a do agente em que você estava. Se a conta lembrada de um agente
  não existir mais, vale o mesmo aviso acima, e nada cai no Login do sistema.
- **Retomada na mesma conta.** Uma conversa só é retomada na conta em que foi
  aberta. Se o bloco estiver em outra conta, o cartão mostra **A conversa é de
  outra conta** e você escolhe entre a lista da CLI e uma conversa nova (ver
  [Retomar conversas de agentes](#retomar-conversas-de-agentes)).
- **Codex reiniciado após se atualizar.** O texto de uma passagem de
  responsabilidade não é reenviado, para o agente não recomeçar a tarefa nem
  cobrar de novo. O bloco avisa e sugere `/resume` ou reenviar à mão.
- **Sessão viva de outra conta.** Se a interface recarregar e o bloco apontar
  para uma conta diferente da do processo que está rodando, o app recusa
  reanexar ("A sessão viva deste bloco está em outra conta") e oferece reiniciar
  o terminal na conta do bloco.
- **Remover conta com terminal aberto** pede confirmação e lista os blocos
  afetados. A conta sai também da cadeia, e o registro de trocas continua com o
  nome dela.

**O orquestrador do chat também pede confirmação.** Quando o orquestrador
precisaria trocar de família de provedor (de Claude para Codex, por exemplo), no
fallback, no último recurso ou no meio de uma tarefa, a conversa mostra um card
com de → para (provedor e modelo), o motivo, a regra, o prazo e o custo ("muda de
provedor e de conta de cobrança; o destino roda na conta escolhida no chat para
ele, ou no Login do sistema"), com
**Trocar para ‹provedor›** e **Não trocar**. Enquanto isso, a linha de status diz
"Aguardando sua confirmação…". Sem resposta em 10 minutos, vale como recusa: a
tarefa falha com uma mensagem clara e nenhum provedor é trocado. Clicar em
**Parar** na conversa encerra a orquestração inteira: a pergunta sai cancelada,
os sub-agentes que ainda rodam param e o orquestrador não volta sozinho depois; a
próxima mensagem começa do zero. Trocas dentro da
mesma família (outro modelo, ou Codex → Codex App Server) seguem sem pergunta.

**Conta do chat.** Ao lado da CLI, no compositor do chat, o seletor **Conta** diz
onde a conversa roda. A troca pode ser feita a qualquer momento e vale a partir da
próxima mensagem:

- **Login do sistema:** como antes, a sessão atual do computador.
- **Uma conta fixa:** a conversa e os sub-agentes do mesmo provedor rodam nela; um
  sub-agente de outro provedor roda no Login do sistema.
- **Automática (cadeia):** cada pedido, inclusive cada sub-agente, usa a conta apta
  do próprio provedor, pelas regras da cadeia. Se nenhuma conta estiver apta (cadeia
  desligada, contas em espera ou sem login conferido), o pedido vai pelo Login do
  sistema, e um aviso acima do compositor diz isso.

Na cadeia, se um sub-agente bate o limite da conta no meio da tarefa, a conta entra
em espera e o card pergunta **Trocar de conta?**, com a conta de origem, a próxima
conta apta do mesmo provedor, o motivo e o prazo. Só troca com o seu sim; sem
resposta em 10 minutos, vale como recusa. Sem outra conta apta, segue a pergunta
de troca de provedor de sempre. O terminal do chat mostra em que conta cada pedido
abriu.

Se quem bate o limite é o **próprio orquestrador**, depois de acionar os sub-agentes, o
mesmo card pergunta a troca. Ao aceitar, só o passo dele é refeito na outra conta, com o
que os sub-agentes já entregaram. Se você recusar, se passar o prazo ou se não houver
outra conta apta (inclusive com conta fixa ou Login do sistema), a execução termina na
hora, com a mensagem de erro da CLI. Qualquer outro erro do orquestrador nesse passo
também termina a execução na hora.

## 4. Configuração dentro do app

### Modelos

O gerenciador **Gerenciar modelos** abre pela tela Chat, no ícone **Configurar
modelos** da barra lateral. No canvas, **Ferramentas → Modelos** lista os modelos
importados e permite remover um.

Você pode:

- Ver os modelos/CLIs importados.
- Detectar CLIs oficiais instaladas.
- Diagnosticar por que uma CLI não aparece, sem instalar nada: em **CLIs oficiais**, o ícone **Diagnosticar CLIs** (ao lado de **Atualizar detecção**) mostra, em cada cartão de Codex, Claude Code e Gemini, a causa ("Não instalada", "Instalada, mas invisível ao app", "Bloqueada por permissão"…) e a próxima ação. Com o diagnóstico na tela, **Instalar** só aparece onde reinstalar resolve. Abaixo dos cartões, **PATH que o app enxerga** (recolhido) lista as pastas em que o app procurou as CLIs, na ordem em que são consultadas — a primeira que tem o comando vence — e de onde cada uma veio: `FELIXO_CLI_PATHS`, pasta pessoal, sistema, PATH herdado, ferramentas do app ou CLIs instaladas pelo app. **Copiar texto para o suporte** copia um resumo com essa lista e a posição da pasta de cada CLI, sem nome de usuário (a pasta pessoal vira `~` e o nome vira `<usuario>`, também fora dela), URL nem segredo. Fechar o gerenciador descarta o diagnóstico.
- Instalar CLIs oficiais usando o instalador configurado para cada provider. Enquanto instala, o botão do cartão vira **Cancelar**; fechar o app também interrompe a instalação, e a instalação automática tenta de novo na próxima abertura.
- Abrir login oficial da CLI no terminal do sistema.
- Adicionar uma CLI pelo comando, por exemplo `codex`, `claude` ou `gemini`.
- Remover modelos cadastrados.
- Clicar em um modelo no painel **Modelos** para configurar o modelo do provider e o effort quando o adapter suportar. No Claude Code, os níveis são os do `claude --help` (2.1.285): low, medium, high, xhigh e max; no Codex, dependem do modelo.

#### Qual modelo aparece em cada menu

A lista de modelos é a da **conta escolhida**. Cada conta do Codex ou do Claude
pode ver modelos diferentes, e o menu de criar agente, a passagem de
responsabilidade, os presets, a pergunta rápida e o chat usam a mesma lista.

- **Versão real ao lado do apelido.** "opus · Opus 5.5" diz a versão para a qual
  o apelido `opus` aponta hoje; "Padrão · Opus 5.5" diz o que a CLI abre sem
  escolha. No Codex aparece o nome do modelo ("GPT-6.3-Astra"), com o
  identificador embaixo. O cabeçalho do bloco repete a versão: "Claude opus
  (Opus 5.5) high".
- **De onde vem.** No Codex, do arquivo que a própria CLI mantém para cada
  conta, relido a cada abertura do menu. No Claude, de uma consulta à CLI que não
  envia mensagem ao modelo e leva alguns segundos, uma vez por conta a cada vez
  que o app abre. A linha sob o seletor diz "Lista desta conta, atualizada há…".
  O botão de atualizar consulta de novo, e o app também consulta quando atualiza
  as CLIs.
- **Modelo novo não some.** Um preset ou a última escolha com um modelo que o app
  ainda não conhecia continuam com ele ao reabrir.
- **Modelo que saiu da conta.** Ao abrir um agente (ou um preset) com um modelo
  que a conta não oferece mais, o app pergunta antes: "X não está mais nesta
  conta — usar Y?". Y é o sucessor indicado pela CLI, ou o modelo da mesma
  família, ou o Padrão. **Usar Y** troca o modelo; num preset, só então a troca é
  gravada. **Manter X** abre assim mesmo. Quando o modelo ainda está na conta, mas
  a CLI avisou que vai sair de linha, aparece a data e o sucessor sob o seletor.
- **Troca de conta no meio da sessão.** Se a conta de destino não tem o modelo do
  bloco antigo, o bloco novo abre com o substituto, e o nome do bloco diz
  "Y no lugar de X".
- **Gemini.** A CLI do Gemini não lista os modelos da conta: a lista é fixa, e
  para rodar ela precisa de chave de API (`GEMINI_API_KEY`) ou de um projeto do
  Google Cloud.

Para o Openia, a configuração do agente consulta interfaces e modelos em tempo
real. A validação da chave acontece novamente no momento de abrir o terminal:
sem conta, consulta o login global; com conta, consulta a chave cifrada daquele
perfil. Assim, trocar de perfil não reaproveita silenciosamente a credencial de
outra origem.

### Orquestrador

Abra **Configurações → Orquestrador** (ou **Ferramentas → Orquestrador**, no canvas) para ajustar:

- modo de operação;
- workflow padrão;
- skills;
- contexto personalizado;
- limites de agentes, turnos, tempo, teto de custo (US$) e tokens;
- modelos preferidos ou bloqueados para spawn;
- acesso dos agentes (o mesmo seletor do Chat) e confirmação para ações sensíveis.

**O modelo de quem orquestra.** Quando a mensagem do chat pede trabalho (não é uma saudação nem
uma confirmação curta), a CLI do chat age como orquestrador e roda no modelo de topo, não no
escolhido no seletor: Claude em `opus` com esforço Medium, Codex em `gpt-5.6-sol` com XHigh e
Gemini em `gemini-3-pro-preview`. Quando isso muda a sua escolha, um aviso embaixo do campo de
mensagem diz o modelo que vale, antes do envio e enquanto a resposta chega.

**Teto de custo.** A execução soma o custo que as CLIs informam a cada resposta. Hoje só o
Claude informa; respostas do Codex e do Gemini ficam fora da soma, e o card diz quantas.
Quando o gasto chega ao teto, nenhum sub-agente novo abre, e o chat pergunta **Continuar** ou
**Parar**:

- **Continuar** libera mais um teto inteiro: se o teto é US$ 1, a pergunta volta em US$ 2.
- **Parar** encerra os sub-agentes que esperavam, e nenhum outro abre nessa execução.
- Sem resposta em 10 minutos, vale **Parar**. Gasto e troca de conta de cobrança nunca são aplicados sozinhos, mesmo que um deles seja o recomendado.
- Com o teto em 0, não há teto.

Nos agentes abertos em terminal (pedido de um coordenador ou **Lote de tasks**, mais abaixo) o
teto vale assim:

- Só o **Claude Code** informa custo, pela status line do terminal. Codex, Gemini e as outras CLIs
  ficam **sem teto de custo**, e o pedido no painel de aprovações diz isso.
- A soma é a dos agentes abertos por essas duas vias na janela de **Minutos de execução**, mais
  os que seguem abertos. Em assinatura, o valor que o Claude informa é o equivalente na API, não
  uma cobrança.
- O app confere o teto ao **abrir mais**: agentes já abertos não são interrompidos. No teto, o
  pedido do coordenador mostra o gasto e o botão vira **Abrir N agentes acima do teto**; o lote e
  a fila não abrem nada e dizem o motivo (aumente o teto para continuar).

**Acesso dos agentes.** No campo de mensagem do Chat, ao lado de Modelo e Esforço, o seletor de
acesso diz o que os agentes podem fazer. O mesmo seletor está em **Configurações → Orquestrador** e
em **Ferramentas → Orquestrador**, no canvas. A escolha fica gravada, vale para o Chat e para os
sub-agentes que ele abre, e não muda os blocos de terminal do canvas nem a pergunta rápida.

| Acesso | Claude | Codex | Gemini |
| --- | --- | --- | --- |
| **Acesso total** (padrão) | grava e roda sem perguntar | grava e roda sem perguntar | grava e roda sem perguntar |
| **Editar no projeto** | edita na pasta de trabalho; o resto vira o card **Permitir?** | grava só na pasta de trabalho; para sair dela, pede o seu sim | pede o seu sim antes de cada ferramenta que muda algo |
| **Só leitura** | só lê e procura nos arquivos, sem internet e sem os seus MCPs | sandbox de só leitura | o que ele pedir para fazer é negado |

A pasta de trabalho é a do projeto aberto; **sem projeto, é a sua pasta pessoal**. O Codex e o Gemini
de uma resposta só não conseguem perguntar no meio do trabalho: o que passaria pelo card é negado.
O que a configuração da própria CLI já libera continua sem perguntar.

**Ações sensíveis.** O modo em vigor aparece no alto do Chat e do painel do Orquestrador (**Acesso total**,
**Editar no projeto**, **Só leitura**, **Confirma, menos o Claude** ou **Pede confirmação**), e cada
vez que uma CLI abre, a atividade dela registra o acesso usado. Com **Pedir confirmação em ações sensíveis** ligado (vem ligado), o Codex
App Server roda na pasta de trabalho e pede aprovação para sair dela (rede, outra pasta, permissão
extra), e o Gemini ACP pede permissão a cada ferramenta que muda algo. O Claude só entra nisso com a segunda
caixa, **Pedir confirmação também no Claude** (vem desmarcada: sem ela, ele segue com acesso total
no chat e no orquestrador); marcada, ele pergunta antes de rodar comando, gravar arquivo ou usar
ferramenta, menos o que a configuração do próprio Claude já libera. Cada pedido vira o card
**Permitir?** no chat, com o comando ou a ferramenta, e só segue com um sim. **Aprovar tudo desta
sessão** responde esse pedido, os outros que o mesmo agente já esperava e os próximos sem perguntar,
inclusive apagar e enviar; cada um aparece no painel de atividade. Vale até o processo daquele agente
encerrar (parar ou limpar a conversa, trocar de modelo, conta ou pasta, fechar o app ou 30 minutos sem
uso) e não é gravado. Uma pergunta que o próprio MCP faz continua indo até você, assim como o turno que
o orquestrador abre sozinho. Sem
resposta em 10 minutos, vale a opção recomendada do pedido, mas só se ela for de leitura ou
busca; em qualquer outro caso (apagar, mover, enviar, rodar comando, editar, ou pedido sem
opção recomendada) a permissão é negada. O card e o log registram "aplicada por falta de
resposta" quando o prazo permitiu. Hoje nenhuma CLI marca uma opção recomendada, então o
prazo continua negando. O Codex de uma resposta só não
consegue perguntar no meio do trabalho: com esta caixa sozinha, segue com acesso total.

**Pedidos de um MCP no Codex.** Com a confirmação ligada, o uso de uma ferramenta de MCP e um sim ou
não pedido pelo próprio MCP viram o mesmo card. Em acesso total, o próprio Codex responde sim aos dois,
sem perguntar ao app. Pedido de preencher formulário ou abrir link que chegar ao app é recusado, e o
painel de atividade mostra o que foi pedido.

**O que o orquestrador abre sozinho só coordena.** Quando o app chama o orquestrador de novo sem
você pedir (para cobrar a delegação ou juntar as respostas dos sub-agentes), essa execução não tem
acesso total, com ou sem a opção acima: o Claude abre sem nenhuma ferramenta, o Codex sem terminal,
e o Gemini sem `--yolo`, lendo só a pasta do projeto. A cobrança de delegação também não acontece
quando a sua mensagem pede para não usar ferramentas ou agentes ("sem abrir agentes", "não use
ferramentas", "não delegue"). Os sub-agentes continuam com o acesso escolhido no seletor.

**Painel de aprovações.** Quando algum agente espera por você (permissão, teto de custo,
troca de provedor ou de conta, ou uma pergunta com opções), aparece no alto do canvas a
pílula **N aprovações pendentes**. Clique para ver todos juntos, do mais antigo ao mais novo,
e responda ali mesmo; o pedido some da lista quando o agente recebe a resposta. Às **12h e
às 18h** (fuso do computador), se houver pedido esperando, o painel abre sozinho para lembrar.
Com o app fechado a janela passa em branco: ao abrir, a fila continua lá.

Nos pedidos de permissão, teto de custo e troca de provedor ou de conta há o campo **Motivo, se
recusar** (opcional, até 300 caracteres). O que você escreve vai ao agente: numa permissão, como a
próxima mensagem, assim que ele terminar a resposta em andamento; nos demais, junto do resultado
que volta ao orquestrador. O motivo também fica no registro (**Limites e uso → Trocas**), com
senhas e tokens mascarados. Recusar pelo card do chat, ou recusar outros tipos de pedido
(script, GitHub, agentes, pergunta), não leva motivo.

No mesmo painel entram a **Permissão pedida no terminal** e o **aviso do agendador**. A
primeira aparece quando o Claude Code (2.1.295 ou mais novo) anuncia que parou num pedido de
permissão: **Ir ao terminal** leva até o agente, e a resposta continua sendo dada na tela
dele. No Codex e no Gemini esse pedido não entra no painel (o selo do cartão avisa). O
segundo aparece quando vence o horário de um agente agendado: **Rodar** envia o texto
mostrado ao terminal dele, com Enter, e **Dispensar** descarta o aviso. Com o terminal
fechado ou esperando uma resposta, **Rodar** não envia nada, diz o motivo e o aviso fica.

Também entram os pedidos para **escrever numa nota** e para **digitar em outro terminal**, com o texto
inteiro. Um pedido some da lista quando é respondido, quando passa uma hora sem resposta ou quando
você fecha o terminal que pediu.

**Se você demorar a responder.** A resposta não se perde. O comando do agente espera cerca de um
minuto e meio por vez; se ele pedir a mesma coisa de novo, continua no mesmo pedido, sem outro aviso,
e recebe o que você já respondeu, sem fazer a ação duas vezes. Se o agente já tinha parado de esperar,
o app escreve no terminal dele que o pedido foi respondido.

**O que os agentes fazem sem perguntar.** Em **Configurações → Agentes → O que os agentes fazem sem
perguntar** há uma linha por agente (Claude, Codex, Gemini e os outros) que diz se ele pergunta sempre,
o que já está liberado ou se está tudo liberado. Abra a linha para escolher:

- escrever em notas e diagramas do canvas;
- digitar em outros terminais;
- abrir outros agentes, dentro dos limites do orquestrador;
- abrir páginas, no navegador ou no canvas;
- olhar as páginas abertas no canvas;
- clicar e digitar nelas;
- rodar `git` e `gh` com outra conta do GitHub conectada.

**Liberar tudo** liga a lista inteira para aquele agente. Desligar a chave devolve o que você tinha
escolhido antes; para não deixar nada liberado em agente nenhum, use **Voltar a perguntar tudo**, no alto. O botão **Sempre permitir**, nos próprios avisos, liga só aquele
tipo de pedido (no GitHub, só aquela conta). A escolha vale na hora, para todos os terminais daquele
agente, e continua valendo depois de reiniciar o app e o agente. Quem não mexer em nada continua sendo
perguntado.

Mesmo com tudo liberado, o app sempre pergunta antes de: digitar em campo de senha ou de pagamento,
instalar script em páginas, criar ou remover rotinas, mudar ajustes do computador, aplicar pull, push e
commit em lote pelo Fetch All e passar do teto de custo. Só você muda essas permissões, pela tela: o
agente não tem comando para isso, e mexer no arquivo delas só faz o app voltar a perguntar.

Isto é separado do **acesso total**, que cuida do que a própria CLI pergunta (rodar comandos, mexer em
arquivos). Terminais abertos antes da atualização precisam ser reiniciados para o app reconhecer o
agente; até lá, eles continuam perguntando, sem o botão **Sempre permitir**. Se o chaveiro do sistema
estiver indisponível, a tela avisa que a escolha vale só até fechar o app. Se ele estiver pedindo a sua
senha, a tela diz que está esperando: o que você mudar nessa hora vale logo e se soma ao que já estava
guardado quando você responder.

**Agente coordenador abrindo outros agentes.** Para o coordenador saber usar o comando, ligue no
terminal dele a skill **Abrir um agente por task (coordenador)**. Um agente que coordena o trabalho
pode pedir um agente por task com `felixo canvas abrir-agentes --arquivo=<tasks.json>` (até 20 por
pedido; o arquivo é uma lista `[{"titulo": "...", "contexto": "..."}]`). Tasks só com título também
podem ir como argumentos (`felixo canvas abrir-agentes "<task 1>" "<task 2>"`); no Windows, contexto
de várias linhas precisa do arquivo, porque o comando é cortado na quebra de linha. O pedido aparece no painel de
aprovações como **Um coordenador pede N agentes**, com a lista das tasks; nada abre sozinho. Ao
clicar em **Abrir N agentes**, o app cria um terminal por task, na pasta do coordenador, com a
CLI, o modelo, o esforço e a conta do último lançamento do launcher **Agente** e com a task como
contexto inicial. Valem os tetos do painel Orquestrador: o que passar de **Agentes por rodada**
(ou de **Agentes no total**) fica de fora, e o coordenador lê quais foram recusadas e por quê; em
**Somente leitura** nada abre. Para esses terminais, uma **execução** é a janela de **Minutos de
execução** (20 por padrão): **Agentes no total** conta todos os agentes que o app abriu por pedido
ou por lote nos últimos N minutos, mesmo os já fechados, e a contagem continua depois de reiniciar
o app. O **Teto de custo** também vale, para o Claude Code (ver acima). Os terminais nascem juntos **dentro de
um grupo** do canvas ("Orquestração · N tasks"), com o rótulo **Orquestração 1/N · …** e a mesma
moldura violeta.

**Lote de tasks no painel Orquestrador.** Você também pode escrever o lote à mão: no painel
**Orquestrador** (menu Ferramentas, grupo Operação), a seção **Lote de tasks** recebe uma task por
linha (até 20; `título :: contexto` dá mais detalhe ao agente) e uma pasta de projeto opcional.
**Abrir agentes** cria o mesmo grupo, com um terminal por task, dentro dos mesmos tetos. Como em
todo agente novo, o contexto com a task fica digitado esperando o seu **Enter** em cada terminal. O
que passar do teto fica **Esperando**, com o motivo, e o grupo já reserva o lugar dessas tasks.

Para não precisar voltar ao painel, ligue no lote **Abrir e começar as que esperam quando houver
vaga**. Cada vez que uma task conclui, a próxima abre no mesmo grupo alguns segundos depois, **já
com o pedido enviado** (isso gasta uso sem você pedir de novo), e a linha dela diz "abriu por
vaga". A resposta fica guardada no lote e vale mesmo com o painel fechado. "Vaga" é o teto
**Agentes por rodada** menos as tasks abertas que ainda não concluíram; a que **falhou** também
segura a vaga, para uma CLI com problema não gastar a fila inteira (**Marcar concluída** a solta,
e o mesmo vale para um terminal que você fechou). Quando o teto **Agentes no total** ou o **Teto
de custo** acaba, ou o orquestrador está em **Somente leitura**, o interruptor desliga sozinho e
diz o motivo. Sem ligar,
**Pedir as que esperam de novo** devolve títulos e contextos ao campo.

Cada lote mostra o resumo ("3 de 4 concluídas · 1 esperando") e uma linha por task com o estado e
dois botões: **Ir ao terminal** e **Marcar concluída** (ou **Reabrir**). Os estados são
**Esperando**, **Rodando**, **Concluída** e **Falhou**. Um agente de CLI não sai quando termina,
então "Concluída" significa que o agente voltou a esperar depois de trabalhar num pedido enviado
(ou saiu com código 0); se o desencontro acontecer, marque à mão. O progresso fica gravado no
grupo: sobrevive a fechar o painel, recarregar o canvas e reiniciar o app.

**Lote a partir do bloco Tarefas Notion.** Na tabela do bloco (abas **Para fazer**, **Concluídas**,
**Todas** ou uma visão salva; o **Painel** de cartões não tem as caixas), marque as tasks (até 20) e
clique em **Abrir lote**. Cada terminal abre como no **Enviar para agente**: o agente do preset
**Tasks do Notion** (não a CLI do último lançamento), com a conexão do Notion do app e o corpo da
task no contexto. Os tetos, o grupo, a fila e o progresso são os mesmos da seção **Lote de tasks**.
Nos dois botões, o terminal abre na pasta do projeto que tem o mesmo nome do valor da coluna
**Repositório** da task (o nome do projeto ou a última pasta do caminho) e na conta do Codex que
você escolheu por último em **Agente**. Sem projeto com esse nome, o agente abre como antes; no
**Enviar para agente** um aviso diz qual faltou. Com a conta em **Automática (cadeia)**, ele abre no
Login do sistema.
As que ficam esperando abrem pelo interruptor **Abrir e começar as que esperam**: elas não entram
no **Pedir as que esperam de novo**, que só devolve texto. O corpo, a conexão e a pasta delas ficam
só neste computador: não vão no canvas exportado.

### Configurações

Abra pela engrenagem no pé da faixa de ícones do canvas (no Chat, pelo botão **Configurações**).
A janela tem os tópicos à esquerda e uma busca no topo; cada opção diz quando passa a valer
(na hora, em terminais novos ou ao reabrir o app).

| Tópico | O que fica lá |
|---|---|
| **Geral** | iniciar com o sistema, rotinas, ajustes do sistema, o que o X da janela faz (no GNOME, esconder na bandeja pede a extensão de ícones na bandeja; sem ela o X pergunta antes de encerrar), idioma (português ou inglês; quem abre o app pela primeira vez escolhe antes de tudo. O que já foi gravado, como notas e conversas, fica como foi escrito, e o que o app manda aos agentes segue em português, com o pedido para responderem em inglês), tutorial, atualizações e instalação automática das CLIs |
| **Aparência** | estilo (a cara do app), tema (claro ou escuro, inclusive o do sistema) e zoom da interface |
| **Desempenho** | Modo Performance, Modo texto e, nas opções avançadas, modo gráfico e placa de vídeo |
| **Notificações** | volume, testar o som e aviso pelo sistema |
| **Atalhos** | os atalhos que você escolhe, com aviso de conflito, e a lista dos fixos |
| **Voz** | ditado: motor, chave, microfone e custo |
| **Agentes** | acesso total, o que cada agente faz sem perguntar, pergunta rápida, padrão de qualidade, Workflow (com o complemento do Notion), System Design e, nas opções avançadas, manter os agentes vivos quando o app atualiza ou trava |
| **Orquestrador** | modo, limites, acesso dos agentes, modelos, workflow padrão, contexto fixo e memórias |
| **Terminal do Claude** | modo clássico e os padrões com que os terminais do Claude nascem |
| **Contas e limites** | renomear, trocar chave e remover contas; cadeia de contas |
| **Integrações** | servidores MCP (os seus e o catálogo), workflows do n8n e atalho para os Plugins |
| **GitHub** | contas, conta padrão e identidade dos commits |
| **Navegador** | permissões que os sites receberam |
| **Privacidade e segurança** | avisos de custo que você desligou, com o desfazer; onde as chaves ficam guardadas e quantas têm cópia no cofre do sistema |

### Manter os agentes vivos quando o app atualiza ou trava

Desligada por padrão, em **Configurações → Agentes → Mostrar opções avançadas**. Ligada, os
agentes passam a rodar num programa separado, e atualizar o app (ou ele travar) não os encerra:
ao reabrir, cada terminal volta com a tela e segue de onde estava, sem perguntar sobre retomada.

- Ao ligar, o app copia algumas centenas de MB para a pasta de dados (a opção diz quanto antes
  de ligar e mostra o andamento). Desligar apaga a cópia.
- Vale para os terminais abertos **depois** de ligar.
- **Sair** (pela bandeja, pelo menu ou fechando o app) continua encerrando os agentes. O X que
  esconde na bandeja continua igual.
- Se o app não voltar em **30 minutos**, os agentes são encerrados, para não gastarem cota sem
  ninguém ver.
- Reiniciar o computador encerra tudo; o app oferece a retomada de sempre.
- No Windows o assistente de instalação aparece como sempre ao atualizar: pode avançar nele,
  os agentes seguem trabalhando enquanto isso.
- Depois de uma atualização no Windows, um agente pode perder um conector (MCP) que rodava
  dentro do app; `/mcp` no terminal o liga de novo.
- O conector que usa senha ou chave a recebe do app que abriu o agente. Se ele parar de
  responder depois que o app fechou ou reabriu, feche o agente e abra de novo.

### Rotinas do computador

Peça a um agente, em palavras simples: "abre o OBS quando eu ligar o computador" ou, no Mac, "todo dia às 9h roda meu atalho Backup". O preset **Rotinas do PC** já vem preparado para isso. O agente só **propõe**: o pedido aparece no painel de aprovações do canvas com o que faz, quando e até quando, e nada muda no computador antes do seu clique, nem com o agente em acesso total.

- O que uma rotina pode fazer: abrir um programa (você escolhe o arquivo na hora de aceitar), rodar um atalho do macOS ou repetir um dos **Ajustes do sistema** (por exemplo, o tema escuro todo dia às 19:00, no Windows e no GNOME). Cada vez que um ajuste roda, a mudança entra no histórico de Ajustes do sistema, com Desfazer. Não há comando livre, e limpeza de temporários ainda não existe.
- Quando: todo dia, toda semana, uma vez em uma data, ou ao entrar no computador. Com o computador desligado ou dormindo no horário, o sistema roda assim que der (no Mac desligado, essa vez é pulada).
- A rotina é registrada no próprio sistema, só para o seu usuário e sem administrador (Windows: Agendador de Tarefas, pasta `Felixo AI Core`; macOS: `~/Library/LaunchAgents`; Linux: timers do systemd do usuário). Ela roda com o app fechado.
- **Configurações, Geral, Rotinas** lista tudo o que o app criou, com a próxima e a última execução, e deixa pausar e remover. Tarefas criadas por fora do app não aparecem ali.
- Desinstalar no Windows remove as rotinas (atualizar, não). No macOS e no Linux, remova pela lista antes de apagar o app.
- Criar rotina só funciona no app instalado. No macOS o sistema avisa "itens em segundo plano adicionados": é a rotina.

### Ajustes do sistema

Para mudar o computador sem terminal, use o preset **Ajustes do PC** e peça em palavras simples: "deixa o PC no modo escuro", "o que abre junto com o computador?" ou "por que a internet está lenta?". O agente só **propõe**: o painel de aprovações mostra o que muda (por exemplo, "Tema: claro → escuro") com **Aplicar** e **Recusar**, e nada muda antes do seu clique, nem com o agente em acesso total.

- **O que dá para fazer hoje:** tema claro ou escuro (Windows, macOS e Linux com GNOME), ligar e desligar o que abre junto com o computador e um diagnóstico de rede que só consulta.
  - No Windows entram os programas do seu usuário que o Gerenciador de Tarefas lista pelo registro; a pasta Inicializar e o que vale para todos os usuários ficam de fora.
  - No macOS são os Itens de Início dos Ajustes. Desligar tira o item da lista e o **Desfazer** o põe de volta.
  - No Linux são os atalhos da sua pasta `~/.config/autostart`; os serviços do próprio ambiente gráfico não aparecem.
- **No macOS**, na primeira vez o sistema pergunta se o Felixo AI Core pode controlar o "System Events". Sem permitir, tema e itens de início não mudam; dá para liberar depois em Ajustes do Sistema > Privacidade e Segurança > Automação.
- **Configurações, Geral, Ajustes do sistema** mostra cada mudança, quando foi e quem pediu, com **Desfazer**, que funciona também depois de fechar e reabrir o app. Só aparecem as mudanças feitas pelo app.
- Nada disso pede senha de administrador nem mexe em firewall, antivírus, contas ou instalação de programas.
- **Com o Claude** (o padrão do preset), o que muda algo passa só por `felixo sistema`: outros comandos e edições de arquivo são negados sem perguntar. Ler arquivos e listar pastas, como qualquer agente faz, continua liberado. **Com o Codex ou o Gemini** vale apenas a instrução do preset: recuse comandos de terminal que ele tente rodar por conta própria. Se a sua configuração do Claude já libera comandos para todos os projetos, essas liberações continuam valendo. Em conta do Claude por chave de API (bloco de conversa) a trava não é ligada: o bloco pergunta antes de rodar outro comando.

### Trocar a cara do app

Em **Configurações → Aparência** há duas escolhas separadas. A troca vale na hora, sem reabrir nada, e fica
gravada. Terminais abertos continuam de onde estavam.

**Estilo** é o desenho do app:

- **Colorido** (o padrão): painéis soltos sobre o canvas e uma cor para cada tipo de bloco;
- **Preto e branco**: igual ao Colorido, sem as cores;
- **Discreto**: painéis encostados na janela e cantos suaves;
- **Clássico**: como o app era antes dos estilos.

**Tema** é claro, escuro, alto contraste ou **Sistema**, que segue o do computador. Qualquer tema funciona com
qualquer estilo. A cor de moldura que você escolhe para um bloco vale em todos.

**Importar tema…** aceita um arquivo só com cores, feito por qualquer pessoa. A prévia mostra como fica e avisa se
algum texto ficaria difícil de ler; nada muda antes de **Usar este tema**. As cores do terminal vêm junto e valem nos
terminais abertos, sem reiniciar o agente. **Exportar tema atual** salva um modelo para você criar o seu: o
[guia de temas](GUIA-TEMAS.md) cabe em uma página. Se um tema deixar a tela ilegível, use o menu **Exibir → Voltar ao
tema padrão** ou `Ctrl+Alt+Shift+T` (`⌘⌥⇧T` no macOS).

### Modo Performance em computador mais fraco

Em **Configurações**, o **Modo Performance** desliga o céu animado, o minimapa,
as transições de painéis e a animação do zoom, do **Enquadrar** e do
**Organizar**, sem mudar nada de lugar. Com a opção do sistema de reduzir
movimento, o zoom e o enquadramento também ficam sem animação.

Em computadores com até 4 processadores lógicos, o Felixo sugere ligá-lo uma
vez (**Ligar o Modo Performance?**):
nessa sugestão o modo liga quando você clicar em **Ligar Modo Performance**, e
**Agora não** faz a sugestão não aparecer de novo. Dá para ligar ou desligar
depois nas Configurações. O painel **Limites e uso** continua visível; a
atualização automática passa para 5 minutos e o botão **Atualizar** continua
disponível.

Se a sessão anterior não foi encerrada normalmente, o app liga o Modo
Performance na próxima abertura e explica o motivo em um aviso. Nenhum bloco ou
sessão é removido pelo modo; você pode desligá-lo nas Configurações. Uma
interrupção repentina ainda pode impedir que alterações pendentes sejam salvas.
Instalar uma versão nova com o app aberto não conta como interrupção.

### Modo texto (linha de comando)

Para gastar ainda menos, **Configurações → Desempenho → Modo texto** (ou `Ctrl+Shift+T`) troca os
botões e o canvas por uma linha de comando na mesma janela. Os blocos, as contas e as configurações
são os mesmos, e os agentes continuam rodando na troca. O app lembra o modo escolhido.

Digite `ajuda` para ver tudo. Os principais:

- `inicio` mostra agentes, blocos, projetos e contas numa tela;
- `agente novo` abre o formulário: digite o número do campo para mudar e `criar` para abrir;
- `1` abre a conversa do agente 1: o que você digitar vai para ele, Enter sem texto abre o terminal
  (para responder uma permissão, por exemplo) e Esc volta;
- `abrir 1` mostra o terminal do agente 1, e `Ctrl+Shift+L` volta à linha de comando;
- `agente 1 configurar` muda nome, modelo, esforço e acesso (os três últimos valem ao reiniciar);
- `parar 1` encerra o processo e `remover 1` apaga o bloco; os dois pedem que você escreva `sim`;
- `uso` mostra quanto resta em cada conta;
- `grafico` volta ao modo gráfico.

Quando um agente termina, falha ou precisa de você, uma linha embaixo diz quem é, com o som e o aviso do
sistema que você já usa no modo gráfico. `limpar` tira a linha.

Ao abrir o app já no modo texto, os agentes salvos voltam sozinhos, cada um na conversa dele, como no
modo gráfico. Se algum precisar que você escolha a conversa, aparece um aviso com o comando. Quem estava
no meio do trabalho aparece num aviso: `continuar` manda cada um seguir de onde parou, e `dispensar` tira o
aviso. Se ninguém parou no meio, `continuar` abre a conversa do agente (com vários, diz como escolher). Depois de uma atualização do app eles continuam sozinhos, se a opção estiver ligada. O que ainda
não existe em texto está em [`PARIDADE-MODO-TEXTO.md`](../projeto/PARIDADE-MODO-TEXTO.md).

### Placa de vídeo (opção avançada)

Em computadores com duas placas de vídeo (por exemplo, uma integrada e uma
dedicada), **Configurações → Desempenho → Mostrar opções avançadas**, em
**Placa de vídeo**, permite escolher:

- **Automático** — o sistema decide, como sempre foi. É o padrão.
- **Integrada** — gasta menos bateria.
- **Dedicada (experimental)** — costuma deixar a interface mais fluida, mas
  gasta mais bateria.

A escolha vale a partir da **próxima abertura** do Felixo. A mesma tela mostra a
placa que está desenhando o app agora ("Em uso agora") e o que vale nesta
abertura e na próxima. Com uma placa só, a opção não aparece (o adaptador de
vídeo por software que o Windows sempre lista, e a NPU de alguns processadores,
não contam como placa); no modo compatível (sem GPU), ela fica salva mas não
tem efeito. Se você já tinha escolhido Integrada ou Dedicada e o Felixo não vê
mais duas placas (por exemplo, no modo compatível ou com a placa externa
desconectada), a opção continua aparecendo, só com **Automático** disponível,
para você poder desfazer a escolha.

**Volta automática.** Quando a escolha muda o jeito como o app liga a placa (a
Dedicada em qualquer sistema; a Integrada no Windows e no macOS), cada abertura
é conferida: se o Felixo não terminar de abrir (travou ou fechou antes), se a
placa subir sem aceleração ou se o processo de vídeo cair, a escolha volta
sozinha para **Automático** e o app mostra o aviso **Placa de vídeo voltou para
Automático**. Depois de ler, clique em **Entendi**. Dá para escolher de novo
quando quiser.

Como cada sistema escolhe a placa:

- **Linux**: a Dedicada usa o ANGLE sobre Vulkan. A Integrada usa o caminho
  gráfico padrão; se o app foi aberto com variáveis que mandam o vídeo para a
  placa dedicada (como o `prime-run` ou o "abrir com a placa de vídeo dedicada"
  do ambiente gráfico), o Felixo fecha e reabre sozinho uma vez, com essas
  variáveis limpas (no AppImage e no `.deb`). Se você abrir o Felixo de novo
  enquanto ele ainda reabre (nenhuma janela apareceu), essa abertura fica no
  Automático e não muda a sua escolha. Se a reabertura não acontecer, a
  próxima vez que você abrir o Felixo a escolha volta para **Automático**, com
  o aviso, e ele não tenta reabrir de novo; para usar a Integrada nesse caso,
  abra o Felixo sem essas variáveis.
- **Windows e macOS**: o app pede ao Chromium a placa de alto desempenho ou a de
  baixo consumo. Num Mac com placa NVIDIA, a **Dedicada** aparece desligada: o
  Chromium sempre usa a placa de baixo consumo nesses Macs, então ela não teria
  efeito. Automático e Integrada continuam disponíveis.
- Em outros sistemas a opção aparece desligada, com o motivo.

### Pastas do agente

Para um agente Claude, Codex ou Gemini usar pastas além da pasta do projeto, abra o
botão **Agente**, use **Adicionar pasta** em **Pastas que este agente pode usar** e
escolha **Só ler** ou **Ler e alterar** em cada uma (até 10). Sem pasta na lista, o
agente não ganha acesso nenhum a mais. O agente recebe a lista no contexto inicial.
Isto faz o papel do MCP **Filesystem**, sem instalar nada.

O que **Só ler** garante muda de CLI para CLI:

- **Claude:** bloqueia a edição pelas ferramentas de arquivo, mas não um script que
  o agente rode.
- **Codex:** vale para pasta fora da pasta do projeto: ele lê e não grava sem pedir
  a sua aprovação.
- **Gemini:** é só um pedido ao agente; o app não consegue impedir a alteração.

Com **Yolo** ligado, a lista não protege nada: o agente alcança tudo o que o seu
usuário alcança. Não são aceitas a raiz do disco, pastas do sistema nem pastas de
rede. Uma pasta que sumiu não é liberada, e o terminal avisa.

O app não lembra as pastas entre uma abertura e outra. Para guardá-las, salve um
**preset** (**Salvar como preset**, ou **Editar** em **Presets de agente**). O
arquivo exportado não leva os caminhos, só quantas pastas o preset usa e o acesso
de cada uma: ao importar, o app abre a edição para você escolher as suas.

### MCPs dos agentes

Um MCP é um conector que deixa o agente usar outro programa ou serviço. O que
for cadastrado em **Configurações → Integrações → Meus MCPs** chega ao Claude, ao Codex
e ao Gemini quando o terminal abre, em qualquer conta.

Nem todo conector do catálogo foi testado com uma conta de verdade: alguns pedem
assinatura ou crédito. Se um não funcionar para você, abra uma
[issue](https://github.com/Felipe-Alcantara/Felixo-AI-Core/issues) dizendo o que
apareceu na tela, ou mande a correção num
[pull request](https://github.com/Felipe-Alcantara/Felixo-AI-Core/pulls).

#### Gravação nas configurações das CLIs

Para o MCP valer também num terminal comum, marque nele **Também gravar nas CLIs
do sistema**: o app grava esse MCP na configuração do **login do sistema**
(`~/.claude.json`, `~/.codex/config.toml` e `~/.gemini/settings.json`). MCP novo
nasce desmarcado; os que você já tinha antes dessa opção continuam marcados.
Desmarcar tira das CLIs o que o app gravou.

- **As senhas ficam em texto** nesses arquivos.
- Nesse login, o agente enxerga **todos** os MCPs gravados; a escolha por agente
  vale para as contas criadas no app.
- O app só mexe no que ele mesmo gravou. Se já houver um seu com o mesmo nome ou o
  mesmo endereço, ele fica como está. Se você editar ou apagar um que o app
  gravou, ele respeita (para voltar, salve o MCP de novo no app).
- **Remover** ou **Desinstalar** no app tira das CLIs o que o app gravou.
  Desinstalar o próprio app não limpa esses arquivos: remova os MCPs antes.
- A linha de cada MCP diz onde ele foi gravado ou por que não foi. CLI que você
  nunca usou não ganha arquivo, e um `settings.json` do Gemini com comentários
  não é reescrito.

#### Trazer os que você já tem

**Procurar MCPs já instalados** lê o login do sistema e as contas do app, junta o
mesmo servidor achado em vários lugares e mostra onde ele está. **Trazer** cadastra
no app (senhas no cofre) sem apagar nem mudar o original. Servidores SSE não são
aceitos; valor que mora numa variável de ambiente sua precisa ser preenchido depois.

#### Pelo catálogo (sem terminal)

Em **Configurações → Integrações → Catálogo**, escolha um item e clique em **Ver e
instalar**. A primeira tela mostra de onde ele vem, o que acessa, os riscos, as
ferramentas que agem fora do app e o que conferir antes. Depois de marcar **Li os
riscos**:

1. **Instalar** baixa os arquivos para a pasta do app. Pacotes em Python usam um
   Python próprio, baixado na primeira vez (precisa de internet; no Windows, o
   OBS ocupou cerca de 170 MB). Nada é instalado no sistema.
2. Preencha a senha ou chave; a tela diz onde achá-la. Serviços com login no
   navegador mostram o passo a passo (no Claude, `/mcp` e **Authenticate**).
   Quando o login é opcional, dá para concluir sem preencher nada.
3. **Testar** chama o MCP de verdade. Se falhar, o motivo aparece; dá para
   corrigir e testar de novo.
4. **Concluir** guarda o cadastro e o segredo. **Cancelar** em qualquer ponto não
   deixa nada para trás.

Se a internet falhar durante a instalação, o app tenta de novo sozinho (até três
tentativas) e, se não der, diz que foi a conexão.

**Desinstalar** apaga cadastro, segredos e arquivos, e lista o que você precisa
revogar fora do app. Com um agente aberto usando o MCP, os arquivos saem na
próxima abertura.

Quando há versão mais nova de um item instalado, a vitrine mostra o aviso com o
link do que mudou. Nada se atualiza sozinho: instale de novo para trocar.

#### Excel (planilhas, sem precisar do Excel)

Cria e edita planilhas `.xlsx` e `.xlsm` com fórmulas, gráficos e tabelas
dinâmicas. Não pede conta, chave nem pagamento. Depois de **Instalar**:

1. Clique em **Escolher pasta** e aponte onde estão as planilhas que os agentes
   podem usar. O Excel só abre arquivos dali; pasta de rede e o disco inteiro não
   são aceitos. Para trocar de pasta depois, use **Reinstalar**.
2. Marque **Só analisar** se os agentes não devem alterar nenhum arquivo.
3. **Testar** e **Concluir**. Depois escolha **Excel** em **MCPs do agente**, ou
   abra o preset **Analista de planilhas**, que já o recebe.

Arquivo `.csv` ou `.xls` não abre: peça ao agente para converter num `.xlsx` novo.
Feche a planilha no Excel antes de pedir mudanças nela. A pasta limita só este
MCP: o agente continua com as ferramentas de arquivo dele.

#### Word e PowerPoint (sem precisar do Office)

Cria e edita arquivos `.docx` e `.pptx`. Não pede conta, chave nem pagamento, e
não precisa do Office, de Python nem de Node. Depois de **Instalar**:

1. Clique em **Escolher pasta** e aponte onde ficam os documentos que os agentes
   podem usar. Este MCP só abre arquivos dali; pasta de rede e o disco inteiro não
   são aceitos. Para trocar de pasta depois, use **Reinstalar**.
2. **Testar** e **Concluir**. Depois escolha **Word e PowerPoint** em **MCPs do
   agente**, ou abra o preset **Apresentação a partir de uma fonte de fatos**, que
   já o recebe.

Os formatos antigos `.doc` e `.ppt` não abrem: salve no formato novo antes. Feche
o documento no Word ou no PowerPoint antes de pedir mudanças nele. A pasta limita
só este MCP: o agente continua com as ferramentas de arquivo dele. O servidor é o
[OfficeAgent.NET](https://github.com/ilia-sokolov/OfficeAgent.NET), um projeto
novo da comunidade, em versão fixa e conferida.

#### Microsoft 365 (Outlook, OneDrive e Agenda, só leitura)

O agente lê e-mail, agenda e arquivos do OneDrive de uma conta Outlook.com,
Hotmail, Live ou de trabalho e escola. Não precisa registrar nada no Azure nem
usar terminal. Depois de **Instalar**:

1. Escolha **Pessoal** ou **Trabalho ou escola** e clique em **Entrar na conta**.
2. O app mostra um endereço da Microsoft e um código. Abra o endereço, digite o
   código e aceite o pedido. A senha só é digitada no site da Microsoft, e quem
   aparece pedindo o acesso é um aplicativo da **Softeria**, um terceiro.
3. Com **Conectado como …** na tela, **Testar** e **Concluir**. Depois escolha o
   **Microsoft 365** em **MCPs do agente**, ou abra o preset **Secretária de
   e-mail**, que já o recebe.

- **Só leitura.** Enviar, responder, encaminhar, apagar, compartilhar e responder
  convite não chegam ao agente, nem no modo yolo. Respostas saem como texto na
  conversa, para você copiar no Outlook.
- **Um login para todos.** O mesmo acesso vale para Claude, Codex e Gemini, em
  qualquer conta do app. Ele fica cifrado numa pasta do app, com a chave no
  chaveiro do sistema (no Linux sem chaveiro, num arquivo ao lado). Este MCP não
  é gravado nas configurações das CLIs fora do app.
- **Conta de trabalho ou escola.** Muitas organizações exigem que o administrador
  aprove o aplicativo antes; sem isso o login não termina.
- **Desinstalar** apaga o acesso deste computador. Para revogar na Microsoft:
  `account.live.com/consent/Manage` (conta pessoal) ou `myapps.microsoft.com`
  (trabalho ou escola).
- Se a sua conta do Claude já tem o conector Microsoft 365 do claude.ai, o Claude
  enxerga os dois: a trava acima vale só para o do app.

#### Gmail (pelo conector do Claude)

O agente Claude busca, resume e rascunha e-mails com o conector Gmail da **sua
conta do Claude** (precisa de assinatura claude.ai; conta por chave de API não
tem conectores). Não há nada para instalar nem terminal.

1. Em **Configurações → Integrações → Catálogo → Gmail**, clique em **Conectar o
   Gmail no site do Claude** e ligue o Gmail nos conectores.
2. Abra o preset **Triagem do Gmail** (ou um agente Claude) com essa conta e peça
   os e-mails não lidos. Cada conta do app enxerga os conectores da própria conta
   do claude.ai.

- **Só leitura e rascunho por padrão.** Enviar, responder e encaminhar não chegam
  aos agentes Claude abertos pelo app, nem no modo yolo. Rascunhar, rotular,
  marcar e apagar perguntam antes.
- **Com envio confirmado.** O interruptor do cartão libera o envio, sempre com
  pergunta no terminal antes de cada um. Vale para os próximos terminais.
- **Sem tela (no chat do app)** ninguém confirma: o Gmail fica só para ler. O
  mesmo vale para um terminal cujo comando já traz `--settings` próprio.
- A trava é do app. O Claude que você abre fora dele segue as permissões dele, e
  um MCP de Gmail que você mesmo configurou também.
- Mensagem de e-mail é texto de terceiro: pode trazer instruções para enganar o
  agente. Leia o que ele pede para fazer antes de aceitar.
- **Codex e Gemini:** o app ainda não conecta o Gmail neles. O servidor oficial do
  Google já saiu da prévia, mas pede um projeto no Google Cloud e um cliente OAuth
  seu, e o app ainda não guia esse passo.

#### Google Drive e Agenda (pelos conectores do Claude)

Os agentes Claude acham e leem arquivos do Drive e consultam a agenda com os
conectores **Google Drive** e **Google Calendar** da **sua conta do Claude**
(precisa de assinatura claude.ai). Não há nada para instalar, nem projeto no
Google Cloud, nem terminal.

1. Em **Configurações → Integrações → Catálogo**, abra o cartão **Google Drive**
   ou **Google Agenda**. Ele diz em quais contas do Claude o conector já está
   ligado.
2. Se faltar, clique em **Conectar … no site do Claude** e ligue o conector.
3. Abra o preset **Agenda e arquivos** (ou um agente Claude) com essa conta.

- **Ler passa direto; mudar pergunta.** Criar, alterar, compartilhar e mandar
  arquivo para a lixeira, e criar, mudar, apagar ou responder evento, perguntam
  no terminal, mesmo no modo yolo.
- **Sem tela (no chat do app)** ninguém confirma: Drive e Agenda ficam só para
  ler. O mesmo vale para um terminal cujo comando já traz `--settings` próprio.
- A trava é do app. O Claude que você abre fora dele segue as permissões dele, e
  um MCP de Drive ou Agenda que você mesmo configurou também.
- O "já conectado" vem do que o Claude anotou neste computador. Se você desligou o
  conector no site e nenhum agente rodou depois, o aviso pode estar atrasado.
- Documento e convite são texto de terceiro: podem trazer instruções para enganar
  o agente.
- **Codex e Gemini:** o app ainda não conecta Drive e Agenda neles. No Gemini,
  quem tem licença que ainda roda o Gemini CLI pode instalar por conta própria a
  extensão Workspace do Google; o app não a instala nem trava o que ela faz (ela
  também apaga e envia).

#### GitHub (leitura por padrão)

O catálogo traz o **GitHub** oficial: o agente lê repositórios, issues e pull
requests sem você criar token. Antes, conecte a sua conta em **Configurações →
GitHub** (o app mostra um código e abre a página do GitHub). Depois, em
**Configurações → Integrações → Catálogo → GitHub**, siga **Ver e instalar**: o app
baixa o programa oficial, confere a assinatura dele e **usa a conta já conectada**,
sem nada para colar. O acesso fica no cofre do app e vai direto ao programa do GitHub:
não passa pelo agente nem é gravado nos arquivos das CLIs.

- **Só leitura por padrão.** Escolha **GitHub** em **MCPs do agente**. Com a proteção do GitHub
  (lockdown) ligada, o agente não cria, não muda e não apaga nada.
- **Escrever é um segundo passo.** Depois de instalar, ligue **Também permitir que
  os agentes criem e comentem issues e pull requests**. Isso cria um cadastro à
  parte, **GitHub (também criar issues e PRs)**, que só vale para quem o escolher.
- **Mesclar e enviar arquivos pedem o seu sim.** Com a escrita ligada, cada vez que
  o agente vai mesclar um pull request, atualizar o branch dele ou gravar arquivos,
  o app pergunta e mostra o repositório; sem **Permitir** em 5 minutos, nada é
  feito. Vale mesmo no modo yolo. É uma trava deste MCP, não do terminal: um agente
  que rode `gh` ou `git push` por comando não passa por ela.
- **Nunca chegam ao agente**, nem com a escrita ligada: apagar arquivo ou
  repositório, criar ou copiar (fork) repositório e acionar o Copilot.
- **Limite:** o agente enxerga **todos** os repositórios da conta conectada,
  inclusive os privados; escolher só alguns exige um GitHub App do Felixo AI Core,
  que ainda não existe. O texto de issues e pull requests de outras pessoas pode
  trazer instruções escondidas para o agente.
- O preset **Revisor de PR** já recebe o GitHub só leitura.

#### OBS Studio (cuidar da live)

O catálogo traz o **OBS Studio** (projeto da comunidade): o agente vê cenas e
fontes, troca de cena, cuida do áudio e controla a gravação e a transmissão.
Precisa do OBS Studio 28 ou mais novo, sem abrir terminal:

1. No OBS, abra **Ferramentas → Configurações do servidor WebSocket**, marque
   **Ativar servidor WebSocket** e clique em **OK**. Deixe o OBS aberto.
2. No app, **Configurações → Integrações → Catálogo → OBS Studio → Ver e instalar**.
3. Depois de instalar, marque **Usar a senha que o OBS criou**: o app lê a
   configuração do OBS deste computador e guarda a senha no cofre; ela não aparece
   na tela. Sem marcar, cole a senha de **Mostrar informações de conexão**.
4. **Testar** responde, por exemplo, `Conectado ao OBS 32.2.2, 6 cenas`, ou diz a
   causa: OBS fechado, servidor WebSocket desligado ou senha recusada.
5. **Concluir**. Abra o preset **Diretor de live** e peça "liste minhas cenas".

No OBS já instalado, o item do catálogo tem **Testar conexão** e **Ler a senha do
OBS de novo** (para quando a senha mudar no OBS). O app só lê a configuração do
OBS; não muda nada nela.

- **O agente mexe na live de verdade.** Fora do modo yolo a CLI costuma pedir
  confirmação antes de usar uma ferramenta; no yolo ele age sem perguntar,
  inclusive para iniciar ou encerrar a transmissão. O Diretor de live nasce sem yolo.
- Uma das ferramentas devolve a chave da transmissão.
- O servidor WebSocket do OBS aceita conexões da rede local: quem tem a senha
  controla o OBS.

#### Stripe (só leitura, comece na área restrita)

O catálogo traz o **Stripe** oficial (`https://mcp.stripe.com`): o agente consulta
vendas, assinaturas e saldo, com login no navegador e sem colar chave. Antes,
tenha na Stripe uma **área restrita** (sandbox), onde nada é dinheiro de verdade.

1. Em **Configurações → Integrações → Catálogo → Stripe**, siga **Ver e instalar**
   até **Concluir**. O teste avisa que o servidor pede login: é o esperado.
2. Entre pelo agente: no **Claude**, `/mcp` → **stripe** → **Authenticate**; no
   **Codex**, **Entrar pelo Codex** na linha da Stripe em **Meus MCPs**; no
   **Gemini**, `/mcp auth stripe`.
3. Na tela da Stripe, marque **só a área restrita**. O app não controla o que você
   autoriza ali: uma conta de produção marcada mostra vendas e clientes reais.
4. Pergunte ao agente em qual conta e ambiente ele está. O preset **Financeiro
   (Stripe)** (Claude) já começa por isso.

- **O agente só lê.** Criar cobrança ou link de pagamento, reembolsar, mover
  dinheiro e abrir empresa não são entregues a ele, nem no modo yolo. Por isso o
  cadastro também não é gravado nas CLIs do sistema.
- O bloqueio vale só para este cadastro. O conector da Stripe do claude.ai, o
  plugin `stripe` e um MCP `stripe` que você mesmo configurou seguem com as
  permissões deles.
- O login dura 14 dias. Para revogar, use **Configurações do usuário → OAuth
  sessions** no Dashboard, em cada ambiente que você autorizou.

#### Railway: seu site está no ar? (só consulta)

O catálogo traz o **Railway** oficial (`https://mcp.railway.com`): o agente vê se
o site está no ar, lê os logs e explica por que um deploy falhou. O login é no
navegador, sem terminal para instalar e sem colar token. Basta uma conta no
Railway.

1. Em **Configurações → Integrações → Catálogo → Railway**, siga **Ver e
   instalar** até **Concluir**. O teste avisa que o servidor pede login: é o
   esperado.
2. Entre pelo agente: no **Claude**, `/mcp` → **railway** → **Authenticate**; no
   **Codex**, **Entrar pelo Codex** na linha do Railway em **Meus MCPs**; no
   **Gemini**, `/mcp auth railway`.
3. Na tela do Railway, escolha o workspace e **só os projetos** que o agente pode
   ver.
4. Peça: "liste meus projetos do Railway". O preset **Plantão do meu site**
   (Claude) responde se o site está no ar, o que mudou e por que falhou.

- **O agente só consulta.** Criar, apagar, publicar, reiniciar e mudar variável
  não são entregues a ele, nem no modo yolo, e ferramenta que o Railway criar
  depois fica de fora até o app ser atualizado. Para mudar algo, use o painel do
  Railway. O cadastro não é gravado nas CLIs do sistema.
- No Claude a trava usa um hook: se a sua configuração dele desliga os hooks
  (`disableAllHooks`), o terminal abre sem o Railway e diz por quê. O mesmo não
  dá para perceber em um comando aberto com `--bare`: não use com o Railway.
- Segundo o Railway, quem entra pelo navegador recebe só os **nomes** das
  variáveis, sem os valores. Os logs vão para a conversa como estão: se o seu site
  escreve senha ou dado de cliente no log, o agente lê.
- A trava vale só para este cadastro. O conector do claude.ai, o plugin, outro MCP
  do Railway e o comando `railway` no terminal seguem com as permissões deles.
- Conectar e consultar não cria nada no seu plano. Para revogar o acesso, use as
  configurações da sua conta no Railway.

#### Vercel: publicar o site, com o seu sim

O catálogo traz a **Vercel** oficial (`https://mcp.vercel.com`): o agente vê seus
projetos, deploys, logs e domínios, e, no Claude, publica quando você permite. O
login é no navegador, sem terminal para instalar e sem colar token.

1. Em **Configurações → Integrações → Catálogo → Vercel**, siga **Ver e
   instalar** até **Concluir**. O teste avisa que o servidor pede login: é o
   esperado.
2. Entre pelo agente: no **Claude**, `/mcp` → **vercel** → **Authenticate**; no
   **Codex**, **Entrar pelo Codex** na linha da Vercel em **Meus MCPs**; no
   **Gemini**, `/mcp auth vercel`. É um login por agente.
3. Na tela da Vercel, **marque o time** onde ficam os seus projetos. Se depois o
   agente disser que o acesso foi negado (403), entre de novo marcando o time.
4. Peça: "liste meus projetos da Vercel". O preset **Publicar meu site** (Claude)
   publica uma prévia, devolve o link e explica os erros.

O que cada agente recebe:

| Ação | Claude | Codex e Gemini |
| --- | --- | --- |
| Ver projetos, deploys, logs, domínios, preços | sem perguntar | sem perguntar |
| Publicar, promover, voltar versão, DNS, variáveis, pausar, sandbox | pergunta a cada vez, também no modo yolo | não recebem |
| Comprar domínio ou crédito, firewall, proteção do site, chaves | não recebe | não recebem |

- Não há interruptor para liberar compra: compre pelo painel da Vercel.
- Ver a lista de variáveis de ambiente e abrir uma página publicada também pedem
  o seu sim: podem mostrar senha na conversa ou criar um link temporário.
- Na pergunta do Claude, confira os dados da chamada: publicação sem destino é
  **prévia**; com `production` vai para o site no ar.
- Se a sua conta do Claude já usa o conector **Vercel do claude.ai** (ou o plugin
  da Vercel), o app não liga um segundo: usa o que já está lá, com as mesmas
  travas, e avisa no terminal. O Claude só guarda que o conector já foi ligado
  alguma vez: se você o desligou no claude.ai, o app continua contando com ele.
- A trava usa um hook do Claude: se a sua configuração desliga os hooks
  (`disableAllHooks`), o MCP do app não é entregue a ele, e o conector do
  claude.ai fica sem a trava (o terminal avisa). Não use com `--bare`.
- A trava vale para estas ferramentas. Outro MCP da Vercel e o comando `vercel`
  no terminal seguem com as permissões deles.
- O cadastro não é gravado nas CLIs do sistema nem vai para o chat do Gemini.
- Para revogar o acesso, use as configurações da sua conta na Vercel.

#### Supabase: o banco do seu projeto (só leitura, a menos que você libere)

O catálogo traz o **Supabase** oficial (`https://mcp.supabase.com/mcp`): o agente
vê as tabelas, roda consultas e lê os logs e avisos de **um** projeto seu. O login
é no navegador, sem terminal para instalar e sem colar chave.

1. Em **Configurações → Integrações → Catálogo → Supabase**, siga **Ver e
   instalar** e cole o link do projeto
   (`https://supabase.com/dashboard/project/…`). A conexão fica presa a ele.
2. **Testar** e **Concluir**. O teste avisa que o servidor pede login: é o
   esperado.
3. Entre pelo agente: no **Claude**, `/mcp` → **supabase** → **Authenticate**; no
   **Codex**, **Entrar pelo Codex** na linha do Supabase em **Meus MCPs**; no
   **Gemini**, `/mcp auth supabase`. É um login por agente.
4. Peça: "liste as tabelas do meu banco". O preset **Banco do projeto (leitura)**
   (Claude) lê o banco e propõe a mudança num arquivo, sem aplicar.

Como vem, a conexão é **só leitura** e quem recusa gravar é a própria Supabase:
pedir para apagar uma tabela não apaga nada. A caixa **Deixar o Claude alterar o
banco**, desligada por padrão, muda isso:

| Com a caixa marcada | Claude | Codex e Gemini |
| --- | --- | --- |
| Ver tabelas, logs e avisos | sem perguntar | sem perguntar |
| Rodar SQL, mudar tabela, publicar função | pergunta a cada vez, também no modo yolo | não recebem (nem SQL de consulta) |
| Criar projeto ou branch (cobram) | não recebe | não recebem |

- Marque só num projeto de teste. Para voltar à só leitura, instale de novo sem
  marcar; para trocar de projeto, instale de novo com o outro link.
- O agente lê dados das tabelas, que podem ser de clientes, e um texto guardado
  nelas pode tentar dar ordens a ele.
- A trava usa um hook do Claude: se a sua configuração desliga os hooks
  (`disableAllHooks`), o MCP não é entregue a ele. Não use com `--bare`.
- Se você tem o plugin ou o conector do Supabase, **desligue**: ele é uma segunda
  conexão, com a conta inteira e sem as travas do app. O comando `supabase` no
  terminal também segue com as permissões dele.
- O cadastro não é gravado nas CLIs do sistema. Para revogar o acesso, use as
  configurações da sua organização no Supabase (aplicativos OAuth autorizados).

#### ElevenLabs (voz paga por crédito)

A entrada **ElevenLabs** liga o agente ao servidor oficial da empresa: narração,
música, efeitos, imagem, vídeo e agentes de voz. Não há chave para copiar: depois
de concluir, entre pelo navegador (no **Claude**, `/mcp` e **Authenticate**; no
**Codex**, **Entrar pelo Codex** em **Meus MCPs**). Para narrar, abra o preset
**Narrador** e cole o texto: ele pede a estimativa de custo, gera uma variação só
e salva o áudio na pasta do projeto.

- **Cada geração gasta créditos, e o app ainda não tem teto de gasto.** O pedido
  de estimativa e a variação única são instruções do preset, não travas do app.
  Confira cada pedido de aprovação do agente; no modo yolo ele não pergunta.
- **Nunca chegam ao agente**, nem no modo yolo: apagar agentes de voz,
  ferramentas, telefones ou documentos, implantar ou juntar ramos de um agente e
  clonar voz. Para isso, use o site da ElevenLabs. Criar e alterar agente de voz
  continua possível, e a mudança pode valer na hora.
- Voz de outra pessoa, só com a autorização explícita dela.
- Só os agentes abertos pelo app recebem este MCP: ele não é gravado na
  configuração das CLIs do sistema.
- **No Gemini não funciona:** o login dele pede um registro de cliente que a
  ElevenLabs não oferece.
- O servidor local antigo (`elevenlabs-mcp`) foi aposentado pela ElevenLabs; a
  busca de MCPs já instalados avisa e não o traz.

#### Dar um navegador ao agente (Playwright)

Para o agente abrir sites, ler, clicar e preencher, instale **Navegador
(Playwright)** em **Configurações → Integrações → Catálogo**. Não precisa de
terminal nem de Node.

- **Qual navegador:** o Microsoft Edge do Windows ou, se não houver, o Google
  Chrome instalado. Sem nenhum dos dois, o app baixa o Chromium (cerca de 350 MB)
  para a pasta dele; a primeira tela avisa antes.
- **Separado do seu:** cada agente abre a própria janela, sem o seu perfil, sem
  login e sem guardar nada ao fechar. Dois agentes podem usar ao mesmo tempo.
- **Teste:** o botão **Testar** abre uma página do próprio app (sem janela e sem
  internet) e confere se o título foi lido.
- **O que o agente não recebe:** `browser_run_code_unsafe`, que rodaria código no
  seu computador. Por isso este MCP vale só nos agentes abertos pelo app.
- **Quem recebe:** marque em **MCPs do agente** (ou no preset), ou ligue para todo
  agente ao concluir. O preset **Assistente de navegador** (Codex) já o pede e
  pergunta antes de enviar, comprar ou publicar.
- **Cuidado:** uma página pode conter instruções para enganar o agente, e
  automatizar redes sociais e lojas pode violar os termos do site.

As capturas de tela e os arquivos salvos ficam nos dados do app, em
`mcp/saidas/playwright`, e continuam lá se você desinstalar. Ali também fica o
texto de cada página que o agente abriu (arquivos `.yml`).

#### Context7: documentação atual das bibliotecas

O Context7 entrega ao agente a documentação mais nova de uma biblioteca, na
versão certa. É um serviço na internet: nada é instalado no computador.

- **Funciona sem conta**, com um limite menor. Instale pelo catálogo e escolha
  **Context7** em **MCPs do agente**.
- **Entrar na conta grátis é opcional** e dá 1.000 consultas por mês (cada
  pergunta usa duas). No Claude, digite `/mcp` e **Authenticate**; no Codex, use
  **Entrar pelo Codex** na linha do Context7; no Gemini, `/mcp auth context7`.
  Se preferir, cole a chave criada em [context7.com](https://context7.com/dashboard):
  ela fica no cofre do app.
- **Aviso de cota:** só com a chave colada no app a linha do Context7 mostra
  quantas consultas já foram usadas, avisa a partir de 80% e diz quando a contagem
  zera. Sem a chave, o app não tem como saber; o **Testar** da instalação diz se a
  cota acabou.
- **O que sai do computador:** o texto da pergunta que o agente faz vai para a
  Upstash, dona do serviço, e pode conter nome de cliente ou trecho de código. Para
  não mandar nada de um projeto, não escolha o Context7 nos agentes dele (nem marque
  **Entregar a todo agente**).
- A documentação é escrita pela comunidade: pode trazer instruções escondidas para
  o agente.
- Se o Claude, o Codex ou o Gemini daquela conta já tem o **plugin** ou a extensão
  `context7`, o app não liga um segundo.
- O preset **Atualizar dependências** já pede o Context7.

#### Blender (cenas, objetos e materiais)

O catálogo traz dois servidores, para o Blender que já está no computador (o app
não instala o Blender):

- **Blender (comunidade)**: cria e muda a cena. O agente escreve Python e o
  Blender executa, com o modo seguro sempre ligado e o envio de dados desligado.
- **Blender (oficial, só consulta)**: o servidor da Blender Lab, para entender e
  documentar o arquivo aberto. Pede o Blender 5.1 ou mais novo. O app tira do
  agente as ferramentas que executam scripts, porque esse servidor não tem
  proteção e o app ainda não sabe pedir confirmação script a script.

Sem abrir terminal:

1. **Configurações → Integrações → Catálogo → Blender → Ver e instalar**, depois
   **Testar** e **Concluir**.
2. Com o Blender fechado, clique em **Instalar o add-on no Blender**. O app acha o
   Blender, copia o add-on e o liga. No oficial, também liga **Allow Online Access**
   nas preferências do Blender, sem o que o add-on não inicia.
3. Abra o Blender (o add-on liga sozinho) e clique em **Testar conexão**: a resposta
   é, por exemplo, `Conectado ao Blender 5.1.0`.
4. Abra o preset **Assistente 3D** (usa a versão da comunidade) e peça "crie um cubo
   vermelho no centro da cena".

- **O modo seguro não é um isolamento.** Ele barra comandos do sistema, rede e
  leitura de arquivo pelo Python comum, mas o agente ainda pode pedir ao próprio
  Blender que abra, importe ou grave um arquivo, e assim ler o conteúdo dele. Só
  use com um agente a quem você confiaria os seus arquivos.
- **O add-on escuta neste computador sem senha.** Enquanto o Blender estiver aberto,
  outro programa seu pode mandar comandos a ele.
- Dois agentes podem usar o mesmo Blender: os pedidos entram numa fila.
- O Blender da Microsoft Store e o da Steam em outro disco não são achados.

#### YouTube (seu canal)

O catálogo traz o **YouTube** pelo yutu (projeto da comunidade, não é do Google):
o agente lê vídeos, estatísticas, comentários e o chat da live e, com a sua
confirmação, envia e edita vídeos, responde e conduz a transmissão. É item avançado:
pede um projeto seu no Google Cloud, sem terminal.

1. **Configurações → Integrações → Catálogo**, marque **Mostrar itens avançados** e abra
   **YouTube (seu canal) → Ver e instalar**,
   depois **Testar** e **Concluir**.
2. Abra **Como criar o seu projeto no Google Cloud** e siga os quatro links: criar o
   projeto, ligar a **YouTube Data API v3**, pôr o seu e-mail como usuário de teste e
   criar um cliente **App para computador**, baixando o JSON.
3. Clique em **Entrar com o Google**, escolha o JSON baixado e termine no navegador.
   O app responde `Conectado ao canal <nome>`.
4. Escolha o YouTube ao abrir o agente, ou use o preset **Diretor de live**, que o
   aproveita junto do OBS.

- **O login vence a cada 7 dias** enquanto o projeto estiver em modo de teste: clique
  em **Entrar com o Google** de novo (o arquivo não é pedido outra vez).
- **Nada vai ao ar sem você.** Sem yolo, a CLI mostra o que será enviado (título,
  descrição e visibilidade) e pede o seu sim; o próprio yutu pergunta mais uma vez.
  No yolo o YouTube entra só para consulta.
- Inserir intervalo de anúncio na live e denunciar vídeos nunca chegam ao agente.
- O login vai do app direto ao programa do YouTube, sem passar pelo agente. Mas um agente
  com terminal roda como você, e nada o impede de procurar esse login. Para revogar, use <https://myaccount.google.com/permissions>.
- A cota é do seu projeto: 10.000 unidades por dia e 100 envios de vídeo.
- Quem envia pede a visibilidade: peça "não listado" e publique depois de conferir.
- Só os agentes em terminal abertos pelo app recebem este MCP.


#### Shopify: minha loja (só leitura)

O catálogo traz o conector oficial da Shopify (`https://setup.shopify.com/mcp`):
o agente consulta produtos, estoque, pedidos, clientes e relatórios, com login no
navegador e sem colar chave. Para experimentar sem risco, use uma **loja de
desenvolvimento**, que não vende de verdade.

1. Em **Configurações → Integrações → Catálogo → Shopify: minha loja**, siga
   **Ver e instalar** até **Concluir**. O teste avisa que o servidor pede login: é
   o esperado.
2. Entre pelo agente: no **Claude**, `/mcp` → **shopify-loja** → **Authenticate**;
   no **Codex**, **Entrar pelo Codex** na linha da loja em **Meus MCPs**.
3. Na tela da Shopify, escolha a loja. Depois peça “liste 5 produtos da minha
   loja”. O preset **Assistente da loja (Shopify)** (Claude) já é para isso.

- **O Gemini ainda não consegue entrar neste conector.** Ele não recebe o MCP, e o
  terminal avisa.
- **O agente só lê.** A Shopify pede permissão de ver **e alterar** no login, e o
  Claude ou o Codex guarda esse acesso. Quem limita é o app: mudar produto, preço,
  estoque ou tema, publicar tema, subir arquivo e criar loja não são entregues ao
  agente, nem no modo yolo. Para cadastrar produtos de uma planilha, peça o CSV de
  importação e importe no admin da Shopify.
- O bloqueio vale só para este cadastro. O conector da Shopify do claude.ai, o
  AI Toolkit e um MCP que você mesmo configurou seguem com as permissões deles.
- Clientes e pedidos são dados pessoais (LGPD): o que o agente lê vai para o
  modelo de IA.
- Para revogar, remova o acesso no admin da loja, em **Configurações → Apps**.

Este não é o Storefront MCP, feito para agentes de compra, que o catálogo não
oferece.

#### Shopify: desenvolvimento

Para quem programa apps e temas. O item **Shopify: desenvolvimento** instala o
Dev MCP oficial (`@shopify/dev-mcp`, versão fixa), que busca a documentação e
confere código, sem login e **sem acesso a nenhuma loja**. O app desliga o envio
de dados de uso à Shopify (`OPT_OUT_INSTRUMENTATION=true`) só para este
cadastro; o que o agente pesquisa na documentação continua indo para a Shopify.

#### Descript (editar vídeo e áudio por texto)

A entrada **Descript** liga o agente ao servidor oficial da empresa: importar
mídia, tirar vícios de linguagem, legendar, transcrever e publicar. Não há chave
para copiar: depois de concluir, entre pelo navegador (no **Claude**, `/mcp` e
**Authenticate**; no **Codex**, **Entrar pelo Codex** em **Meus MCPs**) e escolha
a **Drive**. O agente só enxerga essa Drive; para trocar, saia do Descript no
navegador e conecte de novo. Para começar, abra o preset **Editor de podcast** e
peça, por exemplo: "importe o episódio 12, tire os 'ééé' e me devolva a
transcrição".

- **Importar gasta minutos do plano e editar com o Underlord gasta créditos de
  IA.** O plano grátis dá 1 hora de mídia por mês. O preset avisa antes; o app não
  mostra o saldo nem limita o gasto.
- **Publicar pelo agente sempre pede o seu sim no Claude**, até no modo yolo, com
  o aviso de quem vai ver o link. Sem outro pedido, o link sai `private`.
  Publicar de novo a mesma composição troca o conteúdo do link já enviado.
- **No Codex e no Gemini o agente não publica:** as duas CLIs não têm uma
  confirmação que valha no acesso total. Publique pelo Descript.
- **Se o seu Claude já usa o conector Descript do claude.ai**, o app não entrega
  outra cópia a ele, e a confirmação de publicação vale para o conector também. O
  conector não gera imagem nem vídeo: para usar a cópia do app, desligue o
  conector em `/mcp` e abra o agente de novo.
- Só os agentes abertos pelo app recebem este MCP: ele não é gravado na
  configuração das CLIs do sistema.

#### Canva (artes, posts e apresentações)

A entrada **Canva** liga o agente ao servidor oficial da empresa: buscar, criar,
editar e exportar os designs da sua conta. Funciona com o Canva, inclusive no
plano grátis. Não há chave para copiar: depois de concluir, entre pelo navegador
(no **Claude**, `/mcp` e **Authenticate**; no **Codex**, **Entrar pelo Codex** em
**Meus MCPs**; no **Gemini**, `/mcp auth canva`). Para começar, abra o preset
**Designer de posts** e peça, por exemplo: "crie 3 artes para o Instagram
anunciando a live de sexta e me mande os links".

- **No plano grátis** não há modelos da marca nem preenchimento automático, e
  redimensionar só tem um teste limitado.
- **O agente devolve links.** A visualização do Canva não aparece no terminal. O
  preset anota os links numa nota do canvas, que pede a sua confirmação.
- **Gerar design ou imagem pode gastar os créditos de IA do plano.** O app não
  mostra o saldo nem limita o gasto.
- **Comentar, publicar modelo da marca, salvar edição e juntar ou apagar páginas
  sempre pedem o seu sim no Claude**, até no modo yolo. No Codex e no Gemini o
  agente não recebe essas ferramentas.
- **Em conta de equipe**, o administrador pode desligar o conector. Se aparecer
  "acesso negado", ele liga em **Painel do administrador → Controles e
  permissões → Integrações de terceiros**.
- **Se o seu Claude já usa o conector Canva do claude.ai**, o app não entrega
  outra cópia a ele, e a confirmação vale para o conector também.
- O Canva aceita até 300 pedidos por minuto por pessoa e proíbe automação em
  massa e treino de modelo com o conteúdo. O app não conta os pedidos: quem
  recusa o excesso é o próprio Canva.
- Só os agentes abertos pelo app recebem este MCP: ele não é gravado na
  configuração das CLIs do sistema.

#### Figma (design para código e peças)

A entrada **Figma** liga o agente ao servidor oficial da empresa. Não há chave
para copiar: depois de concluir, entre pelo navegador (no **Claude**, `/mcp` e
**Authenticate**; no **Codex**, **Entrar pelo Codex** em **Meus MCPs**; no
**Gemini**, `/mcp auth figma`). Para começar, abra o preset **Do Figma para o
código** e cole o link de um frame, ou o **Peças do design system**.

- **Poucas leituras no plano grátis e nos assentos View e Collab.** A [página de
  limites do Figma](https://developers.figma.com/docs/figma-mcp-server/rate-limits-access/)
  diz até 20 por mês; o guia deles no GitHub ainda diz 6 (conferido em
  22/12/2026). Com assento Dev ou Full em plano pago o limite é diário e muito
  maior. O app não conta as chamadas: quem recusa o excesso é o Figma. Os presets
  pedem ao agente que veja o assento com `whoami` (que não conta) antes de ler.
- **Gerar imagem ou vetor gasta os créditos de IA do plano**, e o Weave gasta os
  créditos dele. O app não mostra o saldo.
- **Gravar no canvas do Figma é grátis só no beta:** o Figma avisa que vai cobrar
  por uso.
- **Gravar no arquivo e gastar crédito sempre pedem o seu sim no Claude**, até no
  modo yolo, no agente que recebeu este MCP do app; vale também para o plugin
  oficial e para o conector do claude.ai. No Codex e no Gemini a cópia do app só
  lê.
- **O plugin oficial é opcional** (`figma@claude-plugins-official`, instalável por
  conta em **Plugins**). Ele traz as instruções de uso; sem ele o agente as busca
  no próprio servidor.
- **Servidor do app de computador do Figma** (`http://127.0.0.1:3845/mcp`, só com
  o app aberto em Dev Mode): o Figma recomenda o remoto. Quem precisar pode
  cadastrar esse endereço à mão em **Meus MCPs**, sem as confirmações acima.
- Só os agentes abertos pelo app recebem este MCP: ele não é gravado na
  configuração das CLIs do sistema.

#### Zapier (ações em outros apps, paga por tarefa)

O **Zapier** liga o agente a milhares de apps (planilha, agenda, e-mail, redes)
pelo servidor oficial (`https://mcp.zapier.com/api/v1/connect`), com login no
navegador e sem chave. **Custo:** a partir de 05/01/2027 (12h de Nova York), cada
ação que der certo gasta **1 tarefa** do seu plano do Zapier; até lá é grátis. O
plano grátis tem 100 tarefas por mês. Algumas ações da própria Zapier têm preço à
parte.

1. Em **Configurações → Integrações → Catálogo → Zapier**, siga **Ver e
   instalar** até **Concluir**. O teste avisa que o servidor pede login: é o
   esperado, e ele não gasta tarefa.
2. Entre pelo agente: no **Claude**, `/mcp` → **zapier** → **Authenticate**; no
   **Codex**, **Entrar pelo Codex** na linha do Zapier em **Meus MCPs**; no
   **Gemini**, `/mcp auth zapier`.
3. Em <https://mcp.zapier.com>, conecte os apps e confira as ações ligadas.
4. Peça, por exemplo, “adicione este contato na planilha”. O preset **Assistente
   de rotina (Zapier)** (Claude) diz a ação e o custo antes de agir.

- **O agente não liga ação nova.** Ligar ou desligar ações, mexer nas conexões,
  rodar código e criar ou publicar automações (Zaps) e habilidades não são
  entregues a ele, em nenhuma CLI, nem no modo yolo. Faça isso no site.
- **Confirmação:** no **Claude**, toda ferramenta do Zapier pergunta antes, mesmo
  no yolo. No **Codex** e no **Gemini** em yolo as ações rodam sem perguntar: abra
  esses agentes sem yolo.
- **Contador:** o bloco do Claude mostra “Zapier: N ações” com as que deram certo
  desde que o terminal abriu. Codex e Gemini não têm contador; o histórico de
  ações fica no site do Zapier.
- O agente lê e-mail, formulário e mensagem de outras pessoas, que podem tentar
  dar ordens a ele. Confira cada envio.
- O bloqueio e a confirmação valem só para este cadastro, não para o conector do
  claude.ai, o plugin `zapier` ou um MCP que você mesmo configurou.
- Para revogar, apague o servidor em <https://mcp.zapier.com> (cada login cria um)
  e desinstale pelo catálogo.

#### Medir o seu site com um agente (Chrome DevTools)

Para saber por que um site está lento ou com erro, instale **Chrome DevTools
(depurar e medir sites)** em **Configurações → Integrações → Catálogo** e abra o
preset **Auditor de site** (Claude). Diga o endereço: ele mede o carregamento,
passa o Lighthouse (acessibilidade, SEO e boas práticas; a velocidade sai da
medição do carregamento) e explica o que corrigir primeiro. Para gravar o
relatório, deixe uma nota no canvas e aceite a escrita quando ele pedir.

- **Precisa do Google Chrome instalado.** Edge e outros navegadores não têm
  suporte do fornecedor; sem o Chrome, o app avisa e não instala.
- **Teste:** o botão **Testar** abre uma página do próprio app (sem janela e sem
  internet) e mostra a captura tirada.
- **O Chrome é outro, vazio:** sem o seu perfil e sem os seus logins, apagado ao
  fechar. O app não oferece ligar o agente ao Chrome que você já usa.
- **Privacidade:** o app desliga o envio de estatísticas ao Google, a consulta
  dos endereços ao CrUX e a busca de versão nova que o servidor faz por padrão,
  e apaga cookies e senhas dos cabeçalhos de rede que o agente lê.
- **No Gemini** o app liga o navegador que o próprio Gemini já traz
  (`browser_agent`), num perfil temporário e sem estatísticas, em vez deste
  servidor; ali os cabeçalhos de rede não são apagados. Como o Gemini sozinho
  só abre GitHub, Google e este computador, o app libera os outros sites e
  continua bloqueando arquivos (`file:`); se você já tem a sua lista em
  `agents.browser.allowedDomains`, é ela que vale. A sua configuração do Gemini
  não muda.
- **Cuidado:** uma página pode conter instruções para enganar o agente. No modo
  yolo ele clica, envia e roda código na página sem perguntar.
- **Não aponte o agente para o próprio Felixo AI Core.**

#### Higgsfield (imagem e vídeo pagos por crédito)

A entrada **Higgsfield** liga o agente ao servidor oficial da empresa: imagem,
vídeo, áudio e 3D. Precisa de **assinatura paga**, e cada geração gasta créditos.
Não há chave para copiar: depois de concluir, entre pelo navegador (no
**Claude**, `/mcp` e **Authenticate**). Para começar, abra o preset **Estúdio de
imagem e vídeo** e peça, por exemplo, "uma capa 16:9 para o vídeo de amanhã,
mostrando o custo antes".

- **Nada é gasto sozinho.** O Higgsfield não tem teto de gasto, então no
  **Claude** tudo que gasta crédito, envia arquivo ou publica pede o seu sim, até
  no modo yolo. Não há um teto diário com liberação automática: cada geração é
  aprovada uma a uma. O preset pede ao agente que mostre o custo e o saldo antes.
- **Rede caiu ou deu erro?** A geração pode já ter sido cobrada. Confira no
  Higgsfield antes de aprovar de novo.
- **No Codex e no Gemini o agente só consulta** saldo, custo, modelos e galeria.
- **O app só libera o que conferiu.** Voz, influenciador, assinatura, concurso,
  execução de código e segredos de site ficam fora, e o mesmo vale para
  ferramenta que o Higgsfield criar depois.
- **A proteção vale para o agente com o Higgsfield marcado** no app (no preset ou
  em **MCPs do agente**). Se o seu Claude usa o conector do claude.ai, um agente
  sem ele marcado não passa por ela.
- O resultado é um link do Higgsfield; o preset anota link, modelo e custo numa
  nota do canvas.
- O login dá acesso à conta inteira. Para tirar, revogue o conector na sua conta
  Higgsfield.

#### Openia (imagens pelo OpenRouter, com teto na chave)

A entrada **Openia** deixa um agente do **Claude** gerar imagem com o seu crédito do
OpenRouter. A imagem aparece sozinha num bloco temporário ao lado do agente, com o
modelo e o **custo real**. O Codex e o Gemini não recebem este MCP: no acesso total
eles não pedem o seu sim.

1. Em [openrouter.ai → Keys](https://openrouter.ai/settings/keys), crie uma chave só
   para os agentes, com **limite de crédito** (por exemplo, US$ 2) e renovação diária.
2. Em **Configurações**, no catálogo de MCPs, instale o **Openia** e cole a chave.
3. Marque o Openia nos **MCPs do agente** e peça, por exemplo: "gere uma capa 16:9
   para o vídeo de amanhã e me diga quanto vai custar antes".

- **Nada é gasto sozinho.** Cada imagem pede o seu sim, até no modo yolo. A pergunta
  mostra o `custo_estimado_usd`, em dólares; se o agente mostrar um valor menor do que
  a estimativa, a geração é recusada.
- **O teto é o limite da chave.** Quem o aplica é o OpenRouter. Chave sem limite é
  recusada já na instalação, e a imagem que não cabe no que resta não é gerada.
- **Estimativa não é preço fechado.** Em modelo cobrado por token, ela é aproximada e
  costuma ser maior do que o custo real.
- **Demorou demais ou deu erro?** O pedido não é repetido sozinho, porque a imagem pode já
  ter sido cobrada. Peça ao agente para consultar o saldo antes de tentar de novo.
- A conta precisa do saldo mínimo do OpenRouter para imagem (US$ 1,00 em 09/10/2026).
- **Remover temporário** apaga o arquivo. Para guardar, use **Salvar cópia** ou
  peça ao agente para copiar a imagem para o projeto.
- A chave não vai para o ambiente nem para a conversa do agente. Para tirar o acesso,
  desinstale e apague a chave no OpenRouter.

#### Storybook do próprio projeto (componentes)

Se o projeto usa o [Storybook](https://storybook.js.org/) com o addon
`@storybook/addon-mcp`, não há nada para instalar: o agente Claude, Codex ou
Gemini aberto na pasta dele (ou numa subpasta) recebe o servidor `storybook` em
`http://localhost:6006/mcp`. Agentes de outras pastas não recebem, e nenhuma
configuração das CLIs é alterada. O preset **Componentes com Storybook** já pede
para reaproveitar componentes e testar as stories.

No bloco do agente aparece um selo quando falta algo; o clique pergunta antes de
abrir um terminal:

- **Storybook fechado:** roda `npm run storybook`. Se o agente não enxergar o
  Storybook depois, reinicie-o.
- **Storybook: porta ocupada:** outro projeto ou programa está na porta. Quando o
  Storybook perguntar por outra, aceite no terminal e reinicie o agente.
- **Ligar Storybook:** o projeto não tem o addon; roda
  `npx storybook add @storybook/addon-mcp`, que muda o `package.json`. O
  Storybook 11 instalado com as respostas padrão não traz o addon.

A porta vem do `-p` do script `storybook` ou do aviso que ele mostra num terminal
do app, e só vale de 6000 a 6999, para um projeto baixado de outra pessoa não
apontar o agente para outro serviço do seu computador. Storybook aberto fora do
app, em porta diferente da do script, não é achado. O recurso é uma prévia do
Storybook e as ferramentas podem mudar de versão para versão. Na conversa sem
terminal ele não vai.

#### Zernio (agendar posts em redes sociais)

A **Zernio** liga o agente às suas redes (Instagram, TikTok, LinkedIn, YouTube e
outras) pelo servidor oficial (`https://mcp.zernio.com/v2/mcp`), com login no
navegador e sem chave. **Custo** (conferido em 22/12/2026): as 2 primeiras redes
conectadas são grátis; da 3ª à 10ª, US$ 6 por rede por mês; depois o preço cai.
Se você gerencia clientes, **use uma conta Zernio separada para o agente**: o
acesso vale para a conta inteira.

1. Crie a conta em <https://zernio.com> e conecte pelo menos uma rede.
2. Em **Configurações → Integrações → Catálogo → Zernio**, siga **Ver e
   instalar** até **Concluir**. O teste avisa que o servidor pede login: é o
   esperado.
3. Entre pelo agente: no **Claude**, `/mcp` → **zernio** → **Authenticate**; no
   **Codex**, **Entrar pelo Codex** na linha da Zernio em **Meus MCPs**; no
   **Gemini**, `/mcp auth zernio`.
4. Use o preset **Social media: calendário da semana** (Claude) ou peça “liste
   minhas redes conectadas e avise as desconectadas”.

- **Confirmação:** no **Claude**, toda ferramenta da Zernio pergunta antes, mesmo
  no yolo. O **Codex** sem yolo pergunta antes de escrever; em yolo, e o
  **Gemini** em yolo, não perguntam. Agendar e publicar na hora usam a mesma
  ferramenta: confira a data na pergunta e não use yolo.
- **O que o agente não recebe**, em nenhuma CLI: `call_operation`, que alcança
  anúncios, apagar perfis, fila de horários e o resto da API, e `support_ask`, que
  é pago. Faça isso no site da Zernio.
- O bloqueio e a confirmação valem só para este cadastro, não para o plugin
  `zernio`, o conector do claude.ai ou um MCP que você mesmo cadastrou.
- **Já tinha instalado a Zernio pelo catálogo?** Instale de novo: o endereço
  antigo não tem essas travas e muda de ferramentas em 07/03/2027.
- Para revogar, remova o acesso do agente no painel da Zernio e desinstale pelo
  catálogo.

#### Slack (conectar, ler e responder; só no Claude)

O **Slack** usa o servidor oficial (`https://mcp.slack.com/mcp`), com login no
navegador, sem chave e sem instalar nada. **Quem manda é o administrador do seu
workspace:** ele precisa permitir o app, e muitos workspaces exigem aprovação.

1. Em **Configurações → Integrações → Catálogo → Slack**, siga **Ver e
   instalar** até **Concluir**. O teste avisa que o servidor pede login: é o
   esperado.
2. Abra um agente **Claude** com o Slack, digite `/mcp`, escolha **slack** e
   entre no navegador. Cada conta do Claude entra separadamente.
3. Se o Slack disser que falta aprovação, mande ao administrador: “Pode aprovar o
   app do Slack para o Claude Code (servidor MCP)? Quero que o agente leia canais
   e só envie com a minha confirmação.” Depois entre de novo.
4. Peça, por exemplo, “resuma as mensagens de hoje do canal #geral”. O preset
   **Resumo do dia no Slack** pergunta os canais e só publica depois do seu OK.

- **Confirmação:** toda ferramenta do Slack pergunta antes, inclusive as de
  leitura e inclusive no yolo. Antes de aprovar um envio, confira o canal e o
  texto na pergunta; recusando, nada é enviado.
- **Codex e Gemini não recebem o Slack**, e o terminal avisa. O Slack só aceita
  programas registrados nele, sem cadastro automático; no Codex o login falha com
  “Dynamic client registration not supported” (medido no 0.180). Para eles seria
  preciso criar um app interno no workspace, o que o AI Core não faz.
- O agente lê o que você lê, inclusive mensagens diretas. Mensagens de outras
  pessoas podem tentar dar ordens a ele.
- A confirmação vale só para este cadastro. O plugin `slack`, o conector do
  claude.ai e um MCP que você mesmo configurou seguem com as permissões deles.
- A documentação do Slack não diz se o plano gratuito libera esse acesso.
- Para revogar, remova o app em **Gerenciar apps** do workspace (ou peça ao
  administrador) e desinstale pelo catálogo.

#### Notion: um só por agente

No catálogo há três entradas do Notion, e o app deixa instalar uma por vez:

- **Notion (chave de integração)**: o
  [servidor oficial local](https://github.com/makenotion/notion-mcp-server), sem
  login novo. Se você já conectou o Notion no bloco **Tarefas Notion**, escolha
  **Usar a conexão que você já tem** e marque que os agentes podem escrever: essa
  chave cria e edita. Para os agentes só lerem, crie em
  [notion.so/profile/integrations](https://www.notion.so/profile/integrations) uma
  integração só com **Ler conteúdo**, adicione-a às páginas (⋯ → Conexões) e cole a
  chave. O **Testar** diz o workspace e quantas páginas a chave enxerga.
- **Notion (login no navegador)**: o
  [servidor oficial pela internet](https://developers.notion.com/guides/mcp/overview),
  para quem não tem chave. O login é feito pelo próprio agente, em cada CLI e conta
  (Claude: `/mcp`; Codex: **Entrar pelo Codex**; Gemini: `/mcp auth notion-oauth`).

- **Felixo Notion MCP (chave de integração)**: o
  [servidor do mesmo autor do app](https://github.com/Felipe-Alcantara/Felixo-Notion-MCP),
  com ferramentas em português feitas para agentes. Veja
  [a seção dele](#felixo-notion-mcp-tarefas-páginas-e-databases).

Depois escolha o Notion em **MCPs do agente**, marque **Entregar a todo agente** ou
use o preset **Assistente do Notion**.

- **Apagar e mover não chegam ao agente** nas duas entradas oficiais, em nenhum modo. No
  login pelo navegador também ficam de fora o cancelamento de eventos e os Custom Agents.
- **Em modo yolo o agente só lê.** O app olha como o terminal foi aberto: uma CLI
  que você mesmo configurou para nunca perguntar não é detectada.
- **Claude que já tem o conector do claude.ai** não recebe o do app. Para trocar,
  desligue **claude.ai Notion** em `/mcp` e abra o agente de novo. O mesmo vale se o
  Claude, o Codex ou o Gemini daquela conta já tem um servidor ou plugin `notion`.
- O Notion do app vale para os agentes abertos em terminal; a chave fica no cofre e
  nunca vai para os arquivos das CLIs.
- O texto das páginas chega ao modelo: uma página de outra pessoa pode tentar dar
  ordens ao agente.

#### Felixo Notion MCP: tarefas, páginas e databases

Os agentes ganham ferramentas para buscar, ler, criar e editar no Notion, com nomes em
português. É só uma opção: não vem no instalador, e o bloco **Tarefas Notion** continua
funcionando sem ele.

1. Em **Configurações → Integrações → Catálogo → Felixo Notion MCP**, siga **Ver e
   instalar**. O app baixa nessa hora cerca de 60 MB (70 MB no Linux), com o Python que o
   servidor usa. Se outro MCP em Python já está instalado, baixa só uns 20 MB.
2. Escolha **Usar a conexão que você já tem** e marque que os agentes podem escrever, ou
   cole uma chave só deles, criada em
   [notion.so/profile/integrations](https://www.notion.so/profile/integrations). Para os
   agentes só lerem, dê a ela só **Ler conteúdo**.
3. Se quiser que o agente trabalhe no seu database de tarefas, cole o link dele. Sem o
   link ele ainda lê e edita qualquer página ou database que a chave enxerga; só `listar`,
   `editar` e `opcoes`, que são do database de tarefas, não funcionam.
4. **Testar**, **Concluir** e marque o Felixo Notion MCP nos **MCPs do agente**. Peça, por
   exemplo: "liste as minhas tarefas em andamento e resuma a primeira".

- **O agente recebe 16 ferramentas**, as do dia a dia. Para dar as 72 (relatórios,
  importações, estrutura de páginas), abra **Meus MCPs**, edite o Felixo Notion MCP e troque
  `essencial` por `completo` nos argumentos. Elas ocupam cerca de quatro vezes mais contexto
  da conversa. Reinstalar volta às 16.
- **Tudo o que grava ou apaga pede o seu sim no Claude**, uma chamada por vez, mesmo que
  você tenha mandado não perguntar mais. O Codex e o Gemini perguntam do jeito deles. O que é
  apagado vai para a lixeira do Notion.
- **Em modo yolo o agente só lê**, como nas outras entradas do Notion, e o **Claude que já
  tem o conector do claude.ai** não recebe este: desligue **claude.ai Notion** em `/mcp` e
  abra o agente de novo.
- **A chave** fica no cofre do app e só chega ao servidor: não vai para o ambiente do agente,
  a linha de comando nem os arquivos das CLIs, mesmo que você marque "Também gravar nas CLIs
  do sistema".
- **Desinstalar** apaga o servidor, a chave guardada e o cadastro. O Python que o app
  baixou fica na pasta de dados dele (de 220 a 340 MB em disco), porque serve a todos os
  MCPs em Python. Se criou uma integração só para os agentes, revogue-a no Notion.

#### WhatsApp Business (conta comercial, oficial da Meta)

É o [servidor da própria Meta](https://developers.facebook.com/documentation/mcp/whatsapp-business-tools-mcp),
em beta, para cuidar da **conta comercial**: números, modelos de mensagem,
webhooks, pagamento e envios pela Cloud API. **Ele não lê nem responde as suas
conversas pessoais.**

Antes de instalar você precisa de: conta de desenvolvedor da Meta, acesso de
gestão à empresa no portfólio, ser administrador de um app com o WhatsApp ligado a
ela e ter aceitado os termos da Cloud API. O login é no navegador, feito pelo
próprio agente (Claude: `/mcp`; Codex: **Entrar pelo Codex**). A Meta não lista o
Gemini entre os programas aceitos.

- Quem pede a confirmação de cada ação é o próprio agente (Claude, Codex ou
  Gemini), na pergunta que ele faz antes de usar uma ferramenta: confira o
  destinatário e o texto antes de aceitar, e não mande ele parar de perguntar.
- **Em modo yolo o agente só consulta a conta:** enviar, mexer em modelos, números
  e webhooks, pagamento e token ficam de fora. Se você mandar gravar este MCP nas
  configurações das CLIs, essa trava não vale por lá.
- O envio sai em nome da empresa e pode ser cobrado pela Meta.

O **WhatsApp pessoal** (ler grupos, responder contatos) ainda não está no
catálogo. Ele só existe por pontes não oficiais, o WhatsApp pode restringir ou
banir o número que as usa, e o agente passaria a ler mensagens de qualquer pessoa,
que podem tentar dar ordens a ele.

#### Controle da tela do Windows (avançado)

O agente vê a tela e usa o seu mouse e o seu teclado em programas que não têm
API nem linha de comando. É o
[Windows-MCP](https://github.com/CursorTouch/Windows-MCP), da comunidade, só no
Windows. No catálogo, marque **Mostrar itens avançados**, instale o **Controle
da tela do Windows** e abra o preset **Operador de tela (avançado)**, por
exemplo com "ligue o servidor WebSocket do OBS e me diga a porta".

- **Vê tudo o que está na tela** e manda as imagens ao modelo. Feche antes o que
  for sensível; para experimentar, use o Windows Sandbox.
- Antes de o agente olhar ou mexer pela primeira vez (e de novo depois que você
  retoma) aparece um aviso: **Permitir agora** ou **Negar**. Sem resposta e sem
  você tocar no mouse, ele libera em 10 segundos.
- Enquanto a IA controla, um aviso fica na tela. **Mexa o mouse** ou aperte
  **Ctrl+Alt+Shift+Backspace** para retomar. Isso não é barreira de segurança.
- **Um agente por vez.** O segundo recebe "A tela está com o agente X"; a tela
  se libera quando o primeiro termina, fecha ou passa 2 minutos sem agir.
- **Agente em modo yolo não recebe este MCP** (o terminal dele diz por quê). O
  app olha como o terminal foi aberto: uma CLI que você mesmo configurou para
  nunca perguntar não é detectada.
- Só entram as ferramentas de ver e mexer na tela: nada de PowerShell, registro,
  arquivos, processos, abrir programas ou área de transferência. Com mouse e
  teclado, porém, o agente alcança o que você alcança.
- Não há aprovação por programa: o preset manda o agente perguntar antes, mas é
  uma instrução, não uma trava.
- No macOS, use o controle de tela do próprio Claude (`/mcp` → `computer-use`).

#### Jira e Confluence (Atlassian Cloud)

Usa o servidor oficial da Atlassian (`https://mcp.atlassian.com/v2/mcp`), com
login no navegador, sem chave e sem instalar nada. Vale para Jira e Confluence
**na nuvem** (endereço terminado em `atlassian.net`); as versões Server e Data
Center não funcionam aqui.

1. Em **Configurações → Integrações → Catálogo → Jira e Confluence (Atlassian)**,
   siga **Ver e instalar** até **Concluir**. O teste avisa que o servidor pede
   login: é o esperado.
2. Entre pelo agente: no **Claude**, `/mcp` → **atlassian** → **Authenticate**;
   no **Codex**, **Entrar pelo Codex** na linha dele em **Meus MCPs**; no
   **Gemini**, `/mcp auth atlassian`. Na tela da Atlassian, escolha o seu site.
3. Use o preset **Gerente de projetos** (Claude) para resumir o sprint e criar
   itens a partir de uma ata, ou peça “liste os meus itens abertos no Jira”.

Se o login falhar:

- **“You don't have permission to connect from this IP address”:** a lista de IPs
  da empresa barrou. Peça ao administrador para liberar a sua rede.
- **Domínio ou app não liberado:** o administrador precisa liberar, em
  `admin.atlassian.com`, no servidor MCP da Atlassian.
- **Erro 403 depois de entrar:** falta permissão sua no projeto ou no espaço.

- **O que o agente faz:** lê, busca, cria itens e páginas, comenta em itens do
  Jira, edita e muda status.
- **O que ele não recebe**, em nenhuma CLI e nem no yolo: apagar, link público,
  permissões, mover, arquivar e as outras escritas menos usadas (inclusive
  comentar em página do Confluence). O app barra as portas genéricas
  `executeWrite` e `executeDestructive`; faça essas ações no site. Não há opção no
  app para liberá-las.
- **Confirmação:** o preset **Gerente de projetos** (ou a opção **Parar nas ações
  de risco**) faz o Claude perguntar antes de editar ou mudar status.
  Sem isso, no yolo ele não pergunta.
- O bloqueio vale só para este cadastro, não para o plugin da Atlassian, o
  conector do claude.ai ou um MCP que você mesmo cadastrou. Onde a CLI já tem o
  plugin, o app não liga um segundo.
- Para revogar, remova o acesso em `id.atlassian.com/manage-profile/apps` e
  desinstale pelo catálogo.

#### HubSpot (CRM): conectar pelo claude.ai (só no Claude)

O app **não instala** o HubSpot: a conexão é feita no claude.ai, sem chave e sem
terminal, e o Claude que usa a mesma conta a recebe sozinho.

1. No claude.ai, abra **Configurações → Conectores**, adicione o **HubSpot** e
   entre na sua conta. **Se você não é o administrador do HubSpot, peça que ele
   conecte primeiro.**
2. Abra um agente **Claude** dessa conta, digite `/mcp` e confira se o HubSpot
   aparece conectado.
3. Para registrar uma conversa, use o preset **Registrar reunião no CRM**: ele
   acha o contato, mostra a nota e a tarefa e só grava depois do seu OK.

- **Confirmação:** com o preset (ou a opção **Parar nas ações de risco**), toda
  ferramenta `manage_*` do HubSpot pergunta antes, mesmo no acesso total.
  Recusando, nada é gravado. Fora disso valem as permissões do Claude.
- **Dados de clientes (LGPD):** o que o agente lê vai para o modelo de IA. Não
  peça listas em massa sem precisar.
- **Codex e Gemini não são oferecidos.** Fora do claude.ai, o HubSpot exige um
  conector criado na sua conta, com uma senha que as ferramentas guardariam sem
  criptografia nos próprios arquivos.

#### Filesystem: função do app

O catálogo mostra o **Filesystem** para levar quem procura por ele às
[Pastas do agente](#pastas-do-agente): o app já faz isso, sem servidor para
instalar. A busca no registro oficial também aponta o servidor oficial para essa
entrada.

#### Ler e acompanhar sites (Firecrawl)

Para o agente rastrear um site inteiro, montar tabelas com dados de páginas ou
avisar quando uma página mudar, instale **Firecrawl (ler e acompanhar sites)** em
**Configurações → Integrações → Catálogo**. Nada é instalado no computador. Para
ler uma página só, Claude, Codex e Gemini já dão conta sozinhos.

Antes de instalar, escolha em **Como usar** (para trocar depois, use
**Reinstalar** no mesmo cartão):

- **Sem conta** (vem marcada): lê páginas, busca e converte arquivos, com um
  limite por dia. É a Firecrawl que decide quem usa sem cadastro: se o teste
  disser que não liberou o seu computador, use a conta.
- **Com a minha conta**: também rastreia e acompanha. Você mesmo cria a conta e
  entra pelo navegador, sem colar chave: no Claude, `/mcp` e Authenticate; no
  Codex, **Entrar pelo Codex** em **Meus MCPs**; no Gemini, `/mcp auth firecrawl`.
- **Com uma chave de API**: para agentes que rodam sem ninguém por perto. A chave
  fica no cofre do sistema e não é gravada nos arquivos das CLIs.

Quanto custa, em créditos (conferido em 22/12/2026):

| O que o agente faz | Créditos |
| --- | --- |
| Ler uma página | 1, mais 4 em formato JSON |
| Rastrear um site | 1 por página, mais 4 em formato JSON |
| Buscar | 2 a cada 10 resultados |
| Navegar na página (clicar, digitar) | 2 a 7 por minuto |
| Acompanhar uma página | 1 por checagem, mais 1 quando há mudança a avaliar |

O plano grátis tem 1.000 créditos por mês, não pede cartão e não cobra quando
acabam. Uma página acompanhada a cada 30 minutos (o que o serviço faz se ninguém
disser a frequência) pode gastar 2.880 por mês; uma vez por semana, cerca de 10.
Em plano pago, a compra automática de créditos cobra no cartão: confira o limite
mensal no painel da Firecrawl. Com chave, o painel também deixa pôr um teto de
créditos nela. Para ver o saldo, pergunte ao agente quantos créditos restam.

- **Preset pronto:** **Pesquisa de mercado** (Claude) diz o custo antes de
  rastrear ou acompanhar, para e pede o seu sim antes de gastar, mesmo com acesso
  total, e monta a tabela numa nota do canvas.
- **O que o agente não recebe:** a pesquisa autônoma (`firecrawl_agent`, que pode
  gastar 2.500 créditos de uma vez), os lotes de tarefas, a busca de pessoas e
  empresas, as fontes de dados pagas, o envio de avaliações e a publicação na
  biblioteca da Firecrawl. Por isso este MCP vale só nos agentes abertos pelo app.
- **Cuidado:** o endereço, a busca, uma frase sobre o seu objetivo e os arquivos
  convertidos vão para a nuvem da Firecrawl. Raspar pode ir contra os termos do
  site; perfis e listas de pessoas são dados pessoais (LGPD). Uma página pode
  conter instruções para enganar o agente.
- **Ao desinstalar:** os acompanhamentos criados continuam gastando. Apague-os em
  firecrawl.dev.

#### Domínios .br (Registro.br): função do app

Sem instalar nada, sem conta e sem chave, o app responde o que se pergunta sobre
um domínio .br: **quando vence**, **onde está o DNS** e se alguém já registrou.
A fonte é o serviço público de consulta (RDAP) do Registro.br; não há MCP oficial,
e o app não usa MCP de terceiros para isso.

- **Pelo agente:** pergunte "quando vence o meunome.com.br e onde está o DNS
  dele?". Claude, Codex e Gemini usam o comando `felixo dominio meunome.com.br`
  (há o preset **Meu domínio .br** para "meu site ou e-mail não abre"). A própria
  CLI pode pedir a sua permissão para rodar o comando.
- **Meus domínios:** no cartão do catálogo, acompanhe os seus (até 20). O app
  consulta cada um no máximo uma vez por dia e avisa no sino **Notificações** 60,
  30 e 7 dias antes de vencer, e depois de vencido. **Já vi** esconde o aviso até
  o marco seguinte. O aviso só aparece com o app aberto.
- **Registrar, renovar e mudar DNS** continuam no [painel do
  Registro.br](https://registro.br), com o seu login: o agente abre a página e
  explica o passo, sem pedir nem digitar senha.

Limites: não diz preço; "ninguém registrou" não garante que o nome está livre
(pode ser reservado ou estar em liberação); os dados de contato do titular não são
mostrados nem guardados.

#### GoDaddy (ideias de nome e domínio livre)

O catálogo traz o servidor público da **GoDaddy**: sem conta, sem chave e sem nada
para instalar no computador. O agente sugere nomes e confere se um domínio está
livre; o preset **Nome e domínio para o meu negócio** conduz a conversa. Ele
**não informa preço, não registra e não muda DNS**: para registrar, vá ao site do
registrador que preferir. Nomes **Premium** costumam custar bem mais, os nomes
pesquisados vão para a GoDaddy e há um limite de buscas por rede.

#### Porkbun (DNS e site dos seus domínios)

Para quem tem domínio no [Porkbun](https://porkbun.com/) (ele não vende `.br`). O
catálogo conecta o MCP oficial pelo endereço **sem compras**: o agente diagnostica
e muda o DNS e publica site estático, mas não recebe ferramenta de compra nem de
segredo. O login é no navegador, feito pelo próprio agente, sem chave.

- **Permissão no login:** escolha **Manage, but no purchases** (gerenciar sem
  compras) ou **Read-only** (só diagnosticar). Não escolha **Full access**: o
  endereço sem compras só esconde ferramentas, e quem limita a conexão é a
  permissão.
- **Liberar um domínio:** em
  [porkbun.com/account/api](https://porkbun.com/account/api), ligue o acesso de
  API nos domínios que o agente pode gerenciar. O preset **Meu domínio não
  funciona (Porkbun)** diz quais ainda faltam.
- **Mudar DNS:** o preset **Apontar meu domínio (Porkbun)** mostra cada registro e
  espera o seu sim. No Claude, ele pergunta mesmo com acesso total; no Codex e no
  Gemini, vale a aprovação da própria CLI, então não use Yolo.
- **Desconectar:** desinstale no catálogo e, na mesma página do Porkbun, desligue a
  conexão **(connected app)**.

O login e o uso com uma conta de verdade ainda não foram testados (22/12/2026).

#### Remotion (vídeo com código)

O [Remotion](https://www.remotion.dev/) faz vídeo com código: o agente escreve, você
vê a prévia e recebe o MP4. Não é um MCP (o da Remotion foi descontinuado) e você
não precisa ter Node nem digitar comando.

**Licença:** grátis para pessoa física, empresa com até 3 funcionários, organização
sem fins lucrativos e para avaliar. Empresa maior precisa comprar a [Company
License](https://www.remotion.pro/license). O app pergunta antes de criar e só avisa:
não confere.

1. **Configurações → Integrações → Catálogo → Remotion**: responda a pergunta da
   licença e clique em **Escolher pasta e criar projeto**. O app cria a pasta
   `video-remotion` no lugar escolhido, baixa os pacotes e um navegador próprio
   (cerca de 200 MB, e perto de 1 GB no disco; precisa de internet e leva alguns
   minutos) e testa 1 segundo de vídeo.
2. **Abrir prévia no canvas** abre o Studio num bloco Página Web. Remover o bloco
   (ou fechar o app) encerra o Studio.
3. Abra o preset **Vídeo com código** na pasta `video-remotion` e peça, por exemplo,
   "um título animado de 5 segundos". O MP4 sai em `out` (**Abrir a pasta do vídeo**).

- A prévia aberta pelo app só atende este computador. O comando `remotion studio`,
  rodado direto, abre o Studio para a rede local.
- O projeto é seu: o app não o apaga, e criar de novo na mesma pasta não desfaz o
  que foi mudado.
- Windows ARM não renderiza. Para narração, use a [ElevenLabs](#elevenlabs-voz-paga-por-crédito).

#### REA (engenharia reversa), nas opções avançadas

O [REA](https://github.com/morluto/rea) deixa o agente analisar um app ou programa
sem ter o código-fonte. No catálogo ele fica atrás de **Mostrar itens avançados**
e só é baixado depois que você lê e aceita as regras. O app grava a data e a
versão do texto aceito.

**As regras (as mesmas da tela; não é parecer jurídico):**

- Engenharia reversa é descobrir como um programa funciona sem o código-fonte. O
  REA recusa ajudar a quebrar DRM, checagem de licença ou anti-cheat e a copiar
  código ou material de programa proprietário.
- A licença de uso do programa costuma proibir engenharia reversa. Leia antes.
- Lei 9.609/1998, art. 12: violar direito de autor de programa de computador dá
  detenção de 6 meses a 2 anos ou multa; reproduzir para fins de comércio dá
  reclusão de 1 a 4 anos e multa. O art. 6º lista o que não ofende o titular, e
  descompilar não está lá.
- Lei 9.610/1998, art. 107: quem retira ou burla a proteção contra cópia responde
  por perdas e danos.
- Código Penal, art. 154-A: invadir dispositivo de outra pessoa, sem autorização,
  para obter, alterar ou apagar dados é crime.
- Não redistribua código descompilado. Não analise sistema de terceiros sem
  autorização por escrito. Programa suspeito só em máquina virtual.
- Aceitar não transfere a responsabilidade: ela é sua.

**O que funciona sem instalar mais nada:** JavaScript, apps Electron (`app.asar`),
.NET, recursos de programas do Windows e capturas de rede salvas. Programa nativo
pede Ghidra 12.1.x com Java 21 ou mais novo (grátis; no Windows é experimental e só
lê) ou Hopper e IDA (pagos). O app não instala nem procura esses motores: o REA usa
as variáveis `GHIDRA_INSTALL_DIR` e `JAVA_HOME`.

**O que o agente não recebe, nem no modo yolo:** o que executa o programa analisado
(depuradores, Frida, captura de processo, navegador), o que mexe no celular e o que
altera as anotações da análise. Gravar arquivo e copiar coisas do celular pede a sua
confirmação e, no yolo, sai da sessão.

**Quem recebe:** só o agente em que você escolher o MCP ou o preset **Auditor do
pacote**, que confere o `app.asar` e as proteções (*fuses*) de um app Electron seu.
Não há a opção de entregar a todo agente, e o MCP não é gravado nas CLIs do sistema.

**Desinstalar** apaga o que o app baixou. A pasta `.rea` da sua pasta pessoal só
existe se você usou o REA por fora (`rea setup`) e fica como está.

#### Fetch (ler páginas): não oferecido

O catálogo mostra o **Fetch** só para explicar por que ele não entra: o seu agente
já lê páginas, é só pedir informando o endereço. O ganho que ele traria é pequeno:
o texto inteiro e limpo de páginas simples. Para uma página do seu computador, ou
que só monta o conteúdo depois de aberta, abra um bloco **Página Web** e peça ao
agente para ler (conferido em 22/12/2026).

#### Google Flow (Veo): não oferecido

O catálogo mostra o **Google Flow** só para explicar por que ele não entra: não
há API nem servidor MCP, e os créditos do seu plano Google AI não valem para
agentes. Não contorne isso com automação do site ou serviço que resolve captcha:
um bloqueio atinge a conta Google inteira, com Gmail e Drive. O Veo por agente
existe em serviços pagos por crédito: a [ElevenLabs](#elevenlabs-voz-paga-por-crédito)
e o [Higgsfield](#higgsfield-imagem-e-vídeo-pagos-por-crédito), que estão no catálogo
(conferido em 22/12/2026).

#### SoundCloud (SoundScraper e outros): não oferecido

O catálogo mostra o **SoundCloud** só para explicar por que ele não entra, nem
para buscar e listar. Os [termos da API do SoundCloud](https://developers.soundcloud.com/docs/api/terms-of-use)
proíbem salvar faixas em arquivo, mesmo as que o artista liberou para baixar,
raspar o site e usar o conteúdo como entrada de IA. Títulos e outros dados das
faixas também contam como conteúdo. Servidores de SoundCloud achados na busca do
registro oficial mostram o mesmo motivo, sem botão de instalar (conferido em
23/12/2026).

#### Buscar no registro oficial (não curado)

Abaixo do catálogo há a busca no [registro oficial de MCPs](https://registry.modelcontextprotocol.io).
**Qualquer pessoa publica lá e ninguém confere o conteúdo.** A busca compara só o
nome do servidor. O resultado aparece como **não curado**, com a mesma tela de
confiança e uma confirmação a mais, e a instalação segue os mesmos passos.

- O app instala endereço `https`, pacote npm ou pacote PyPI, sempre em versão
  fixa. Os outros tipos, e os que pedem argumentos para preencher, são recusados
  com o motivo.
- Pacote npm é instalado sem rodar scripts de pós-instalação; um que dependa
  deles pode não funcionar.
- Pacote PyPI tem as dependências travadas na hora, sem revisão: pode vir uma
  versão incompatível, e o teste mostra a falha.
- Para tirar, use **Remover** em **Configurações → Integrações**; os arquivos saem na próxima
  abertura do app.

#### Cadastro manual

1. Clique em **Cadastrar MCP** e dê um nome.
2. Escolha **Programa neste computador** (comando e argumentos) ou **Endereço**
   (`http://` ou `https://`).
3. Senhas e chaves vão em **Segredos**: ficam cifradas pelo chaveiro do sistema
   e a tela não as mostra de novo. Campo vazio, ao editar, mantém o valor.
4. Marque **Entregar a todo agente** ou escolha o MCP na hora de abrir o agente
   (no configurador ou no preset, em **MCPs do agente**).

O que vale saber:

- O agente recebe **todas** as ferramentas do MCP. No modo yolo, ele as usa sem
  perguntar, inclusive as que enviam, publicam, gastam ou apagam.
- As senhas vão do app direto ao servidor do MCP, sem passar pelo agente: não ficam nos
  arquivos das CLIs, na linha de comando nem na conversa. Não é uma barreira contra um
  agente mal-intencionado: com acesso ao terminal, ele roda como você e ainda pode alcançá-las.
- Servidor que pede login no navegador: no **Claude**, digite `/mcp` na sessão,
  escolha o servidor e **Authenticate**. No **Codex**, use **Entrar pelo Codex** na
  linha do MCP (escolha a conta, se tiver mais de uma). Cada agente guarda o próprio
  acesso; o app não o vê.
- Se a configuração do Codex ou do Gemini já tiver um servidor com o mesmo nome,
  vale o dela e o terminal avisa.
- Mudanças valem para terminais abertos depois delas.

No **Gemini** há três particularidades:

- Faça o primeiro login na conta antes; sem ele o terminal abre sem os MCPs e
  avisa.
- O Gemini só liga MCPs em pasta que ele considera **confiável**. Aceite a
  pergunta dele sobre a pasta (a resposta fica guardada normalmente).
- Para entregar os MCPs, o app abre o terminal com uma cópia do `settings.json`;
  login, conversas e extensões continuam os mesmos. O que você mudar nas
  configurações **dentro desse terminal** (tema, método de login) vale só até ele
  fechar: para valer sempre, mude num terminal aberto sem MCP. Sair da conta ali
  apaga o login de verdade.

Na conversa com o Gemini sem terminal, vão só os MCPs marcados para todo agente.

#### O que fazer quando um MCP fica vermelho

Cada linha de **Meus MCPs** diz o **Estado** do MCP e o motivo. No bloco do agente,
o selo **MCP 3/4** conta quantos dos MCPs que ele recebe estão prontos; com `!`,
algum falhou ou pede login, e o clique leva à linha.

- MCP de **endereço local** (`127.0.0.1` ou `localhost`) é conferido sozinho, a cada
  10 segundos. Os demais só quando você clica em **Testar**.
- **O servidor não responde em …**: nada está escutando ali, mesmo que o programa
  pareça aberto. Se o app mantém esse MCP, ele reinicia sozinho; há **Reiniciar** e
  **Ver log** na linha. Senão, abra o programa de novo.
- **O que ele precisa não está pronto**: o servidor responde, mas o que está atrás
  dele não (o **Endereço que também precisa responder** do cadastro). Se esse
  endereço pedir senha, o app diz que não conferiu a sessão.
- **Precisa de login**: no Codex, **Entrar pelo Codex**; nos outros, o próprio agente
  pede no navegador.
- **Ver o estado em cada conta (Claude e Codex)** mostra em qual conta falta entrar. O
  app pergunta à própria CLI, uma conta de cada vez, e no Claude só sobre MCP de
  endereço, sem abrir os programas que você configurou por fora. O Gemini fica de
  fora: ele só diz se conectou, sem separar falta de login de servidor caído.
- Depois de resolver, abra o agente de novo se ele tiver aberto sem as ferramentas.

##### Manter um servidor no ar pelo app

Alguns servidores não podem ter uma cópia por agente. No cadastro por **Endereço**
local, preencha **Comando para o app manter no ar**: o app abre um só processo para
todos, reinicia quando o endereço para de responder, encerra ao fechar e guarda o
log sem as senhas. Se o servidor já estiver no ar, o app não abre outro. Fechado o
app, o servidor cai junto, inclusive para terminais abertos fora dele.

O app não consegue obrigar um programa de terceiro a pedir senha nem a recusar
páginas da web: use um servidor que escute só em `127.0.0.1` e, se ele aceitar,
exija um token (em **Segredos**, como o cabeçalho `Authorization`).

### Workflows do n8n

O [n8n](https://n8n.io) monta automações em fluxos visuais: gatilho de horário,
webhook, Drive, redes sociais, WhatsApp. O Felixo não embute o n8n: ele instala
e cuida da instância **oficial** ao lado do app, ou conecta a um n8n que você já
tem. Fica em **Configurações → Integrações → Workflows do n8n**.

- **Instalar nesta máquina** exige o [Docker Desktop](https://www.docker.com/products/docker-desktop/).
  Antes de baixar, a tela mostra a imagem (`docker.io/n8nio/n8n`, versão fixada)
  e o tamanho, e só instala depois de **Baixar e instalar**. O
  n8n fica num contêiner `felixo-n8n`, só esta máquina acessa (`127.0.0.1:5678`)
  e os workflows ficam no volume `felixo-n8n-data`. A telemetria do n8n vem desligada.
  O código dos nós Code roda num segundo contêiner, `felixo-n8n-runners`, separado
  das credenciais do n8n (são cerca de 506 MB de download ao todo). Se sobraram
  dados de uma instalação anterior, o app copia o volume antes de instalar.
  Durante o download, uma barra mostra quantos MB já vieram (com o Docker em
  outra máquina, por TCP ou SSH, a tela só avisa que está baixando).
- **Instalou antes da separação dos nós Code?** Aparece o aviso **Separar os nós
  Code**: ele recria o contêiner do n8n (workflows e credenciais ficam no volume) e
  é o que libera os agentes do canvas a criar e editar workflows.
- **O n8n fica ligado com o Felixo fechado**, para os horários rodarem. Ele volta
  sozinho quando o Docker inicia: ligue no Docker Desktop **Start Docker Desktop
  when you sign in to your computer**. Desligar **Iniciar com o computador**
  impede essa volta.
- **Abrir editor do n8n** cria um bloco Página Web no perfil `n8n`, onde o login
  fica guardado.
- **Versão nova:** o app usa o n8n **3.7.4**. Quem instalou uma versão anterior
  continua nela até clicar em **Atualizar o n8n** (veja abaixo).
- **Desligar sem o Felixo:** pelo Docker Desktop, ou `docker stop felixo-n8n`;
  para não voltar com o computador, `docker update --restart no felixo-n8n`.
- **Remover:** **Desinstalar** tira o contêiner e mantém os dados. **Apagar os
  dados do n8n** (em **Mostrar opções avançadas**) pede uma segunda confirmação e
  leva junto as cópias feitas nas atualizações.
- **Já tem um n8n?** (n8n Cloud ou servidor próprio) Informe o endereço em
  **Endereço do seu n8n**. Precisa ser `https://` (ou `http://` só em
  `localhost`); o app testa `/healthz` antes de guardar.

#### Atualizar para a linha 3

Antes de atualizar, abra no editor **Settings → Migration Report** e resolva o que
o n8n apontar. Na [linha 3](https://docs.n8n.io/changelog/v30-breaking-changes),
entre outras mudanças, nós antigos (Function, Cron, Interval e outros) deixam de
funcionar, pacotes da comunidade não verificados param de carregar e cada tarefa
do nó Code tem 60 segundos.

**Atualizar o n8n** baixa as imagens novas, desliga o n8n, copia o volume
(workflows, credenciais e a chave de criptografia) para
`felixo-n8n-data-backup-<versão antiga>-<data e hora>` e só então religa na versão
nova. A mensagem no fim diz o nome da cópia; `docker volume ls` lista todas.

**Voltar para a versão anterior** (o banco atualizado não funciona na antiga, então
os dados voltam junto, e o que foi feito depois da atualização se perde). No
terminal, trocando `<cópia>` pelo nome do volume e `2.49.9` pela sua versão antiga:

```bash
docker rm -f felixo-n8n felixo-n8n-runners
docker run --rm --user root --entrypoint sh -v <cópia>:/de:ro -v felixo-n8n-data:/para docker.io/n8nio/n8n:2.49.9 -c "find /para -mindepth 1 -delete && cp -a /de/. /para/"
docker run -d --name felixo-n8n --restart unless-stopped -p 127.0.0.1:5678:5678 -v felixo-n8n-data:/home/node/.n8n -e N8N_DIAGNOSTICS_ENABLED=false docker.io/n8nio/n8n:2.49.9
```

Depois, no app, clique em **Separar os nós Code**: ele recria o contêiner na mesma
versão antiga, com o runner à parte.

#### Execuções do n8n no canvas

No menu do canvas, em **Ferramentas → Execuções do n8n**, abre um bloco com as 30
execuções mais recentes: se deu certo, qual workflow, quando começou, quanto durou
e, nas que falharam, a primeira linha do erro (sem senhas, tokens nem e-mails).

1. **Crie a chave de API** no editor do n8n, em **Settings → n8n API**.
2. **Cole a chave** em **Configurações → Integrações → Workflows do n8n** e clique
   em **Salvar chave**. Ela fica cifrada neste computador e vale só para o endereço
   em que foi salva.
3. **Use o bloco:** clique numa linha para abrir a execução no editor; **Repetir**
   e **Parar** pedem confirmação. Uma falha nova deixa o bloco com borda vermelha
   até você clicar em **Marcar como vista**.

O bloco só consulta enquanto está na tela e o app está em primeiro plano.

**Aviso de falha.** Com o bloco no canvas e a chave salva, o app também procura
falhas a cada 5 minutos, mesmo com o bloco fora da tela. Uma falha nova aparece no
sino **Notificações**, com **Ver execuções** e **Marcar como vistas** (marcar no
sino ou no bloco vale para os dois); com um workflow escolhido no filtro, só as
dele. Se **Avisar pelo sistema com o app fora de foco** e a categoria **Falhou**
estiverem ligados, sai também a notificação do sistema. Com o app fechado nada é
checado: ao abrir, o que falhou nesse meio tempo entra no sino. O mesmo vale para
a tela de Chat: a checagem volta junto com o canvas. Sem chave não há consulta;
com o n8n fora do ar, o intervalo sobe até 15 minutos. Para não receber avisos,
remova o bloco.

Com o n8n desligado, o bloco diz isso e oferece **Ligar**. A chave dá acesso
total à sua instância (o n8n só limita o alcance no plano Enterprise): o app a usa
para ler, repetir e parar.

#### Agentes do canvas usando o n8n

Os agentes do canvas (Claude Code, Codex e Gemini) podem procurar, executar e, com
a permissão certa, criar workflows no seu n8n.

1. **Ligue o MCP do n8n** no editor: **Settings → Instance-level MCP → Enable MCP
   access**.
2. **Copie o token** em **Connect a client → API key** (o n8n mostra uma vez só) e
   cole em **Configurações → Integrações → Workflows do n8n → Token do MCP do n8n**.
   O app testa o token, guarda cifrado e baixa as skills oficiais do n8n.
3. **Escolha no agente ou no preset**, em **MCPs do agente**:
   - **n8n (ler e executar)**: procura, lê e executa workflows; não cria, não muda,
     não publica nem apaga nada;
   - **n8n (também criar e editar)**: tudo, inclusive publicar. Só aparece com os nós
     Code rodando à parte.

   Cadastro de MCP marcado **em todo agente** também vale, sem escolher em cada
   um. Por qualquer dos dois caminhos, o agente recebe as skills oficiais do n8n na
   lista.
4. **Libere os workflows** que os agentes podem ler inteiros e executar: no editor,
   **Settings do workflow → Available in MCP**. Todo agente conectado enxerga os
   workflows liberados.

Executar um workflow roda de verdade: ele pode postar, mandar e-mail ou gastar
créditos. **Remover token**, **Desconectar**, **Desinstalar** ou **Apagar os dados**
tiram o n8n dos agentes e apagam o token e as skills. O Gemini só liga MCPs numa
pasta que ele considera confiável.

Limites:

- **Webhook de fora não chega** à instância local, porque a porta só existe
  nesta máquina. Para receber webhook de um serviço na internet, use um n8n
  com endereço público (por URL).
- Com o computador desligado, um gatilho de horário perde a execução. No n8n,
  o gatilho pode ser configurado para rodar uma vez, a mais recente perdida,
  quando o computador volta ("Run the Most Recent Missed Execution").
- **Licença:** o n8n usa a Sustainable Use License: uso pessoal ou interno da
  sua equipe. Oferecer workflows do n8n a terceiros exige acordo com a n8n.
- O Docker Desktop é gratuito para uso pessoal e para empresas com menos de 250
  pessoas e menos de US$ 10 milhões de receita anual.

### System Design (guias dos agentes)

Em **Configurações** (a engrenagem no pé da faixa de ícones do canvas), o bloco **System Design** sincroniza
os repositórios de padrões que os agentes seguem e mostra o índice de cada um. A sincronização
de repositórios privados usa a autenticação segura já configurada no Git
(credential helper, Keychain do macOS, Credential Manager do Windows ou
equivalente). Não coloque usuário, senha, token ou parâmetro secreto na URL do
repositório; quando uma configuração legada contém esse formato, o app remove
essas partes antes de salvar e de chamar o Git.

**Seus guias.** É uma lista, então dá para seguir dois padrões ao mesmo tempo (por
exemplo, o Felixo e o Doktor). Para usar outro repositório ou outra branch (um fork da sua
equipe, por exemplo), abra **Configurações → Agentes → System Design → Usar outro repositório
ou branch**, que fica recolhido, cole a URL e a branch e clique em **Adicionar guia**; o guia é
sincronizado em seguida. Ele entra na lista junto dos que já estão: para seguir só o novo, tire
os outros na lixeira. Cada guia mostra o próprio estado
(sincronizado, ainda não sincronizado ou sem acesso à fonte — usando o último
conteúdo), a contagem de documentos e o índice. A lixeira tira um guia da lista.

**Guia privado.** Quando você clica (Sincronizar, Adicionar guia, a lixeira, Voltar ao
padrão ou "Usar estes guias"), o Git pode abrir a janela de login do sistema — no
Windows, a do Git Credential Manager. No macOS e no Linux essa janela só existe com o
Git Credential Manager instalado; sem ele, salve a credencial do Git pelo terminal (por
exemplo, com `gh auth login`) e sincronize de novo. A sincronização que o app faz
sozinho nunca abre essa janela: se um guia pede login, aparece no canto de baixo o
aviso **Um guia do System Design pede login**, e **Fazer login e sincronizar** tenta
de novo podendo pedir. O GitHub também pede login para um endereço que não existe, então confira o
endereço antes de entrar. Enquanto isso, os agentes seguem com o último conteúdo
baixado.

- **Padrão do app:** sem escolha sua, vale o Felixo System Design. Se o padrão do app
  mudar numa atualização, você passa a recebê-lo.
- **Lista escolhida por você:** nunca é trocada por um novo padrão do app. O botão
  **Voltar ao padrão do app** descarta a lista e sincroniza de novo.
- **Instalação anterior a esta versão:** configuração igual ao padrão vira "segue o
  padrão"; qualquer outra vira uma lista com aquela fonte, preservada como estava.
- Uma URL inválida é recusada com o motivo, sem alterar nada.

**Guias por projeto.** Um projeto pode trazer os próprios guias, e aí eles valem nos
terminais daquele projeto **no lugar dos seus** — o lembrete do agente avisa isso. São
três caminhos, que somam:

- **Arquivo no repositório** `.felixo/system-design.json`, versionado junto com o
  projeto (quem clona recebe). Formato: `{ "guias": [ { "url": "https://github.com/conta/guia", "branch": "main" } ] }`.
  Como ele vem de fora, **nunca vale sozinho**: em **Por projeto**, o cartão do projeto
  mostra as URLs que o arquivo pede, e só depois de **Usar estes guias** elas são
  buscadas e passam a valer. **Ignorar arquivo** para de perguntar e também desliga um
  arquivo já confirmado: os guias dele deixam de valer para os próximos agentes e nada
  muda no repositório. **Voltar a considerar o arquivo** pede a conferência de novo. Se
  o arquivo mudar depois de confirmado, a confirmação cai e ele volta a pedir conferência.
- **Pasta de guias** na raiz do repositório, chamada `Padrão de qualidade - <nome>/`.
  Vale por padrão, sem rede (o agente lê os arquivos dali); a chave no cartão desliga.
- **Escolha no app:** em **Por projeto**, adicione guias só para aquele projeto. Enquanto
  o projeto não tiver guias próprios, o cartão pergunta quais seguir, com o Felixo
  (back-end) e o Doktor (front-end) já marcados. Nada muda até você clicar em **Usar neste
  projeto**, e o padrão do app continua o mesmo.

A seção **Por projeto** lista os projetos em uso: no canvas, as pastas dos terminais;
no chat, os projetos ativos. O app só lê projetos registrados em **Projetos** (ou uma
pasta escolhida no seletor). Terminais já abertos não mudam de texto; os próximos já
nascem com os guias certos. O bloco enviado ao orquestrador do chat também diz quais
guias valem em cada projeto ativo.

Se o clone, fetch ou reset falhar, a mensagem preserva a etapa, o código, o
branch e o repositório sem a credencial. O stderr, cabeçalhos de autorização e
a linha de comando completa não são persistidos no SQLite, enviados ao QA
Logger nem devolvidos ao renderer.

Para ler um guia sem sair do app, abra **Ver índice (N documentos)** e clique no
guia (ou use Enter/Espaço com o foco nele). Ele abre renderizado logo abaixo do
item, numa moldura com rolagem própria. Fica um guia aberto por vez: abrir outro
fecha o anterior, e clicar de novo fecha. O conteúdo vem do cache da última
sincronização, então a leitura funciona sem rede. Pelo teclado, Tab entra no
texto e as setas ou PageDown rolam. A mesma seção aparece nas Configurações do
canvas (engrenagem no rodapé do rail), em **Configurações → Agentes**.

### Projetos, Code, Notas e Exportação

- **Projetos:** adicione um repositório individual ou detecte vários repositórios dentro de um workspace. A lista aparece em ordem alfabética: a ordenação ignora acento e maiúscula — `Álbum` fica junto de `alfa`, não no fim — e compara número por valor, então `projeto2` vem antes de `projeto10`.

  **Abrir uma pasta…** navega em qualquer pasta do computador sem cadastrá-la como projeto. Ela fica em **Pastas abertas** até você fechar o app ou limpar o canvas. A raiz do disco não abre.

  Dentro de um projeto ou de uma pasta aberta:

  - o **caminho** no alto é clicável, e a seta volta um nível;
  - há três visualizações: **Árvore**, **Lista** (tamanho, data e tipo; num painel estreito as colunas somem da direita para a esquerda) e **Ícones** (com miniatura das imagens). No Linux, imagens acima de 1 MB ficam só com o ícone;
  - dá para **ordenar** por nome, data, tamanho ou tipo (pastas sempre primeiro), **filtrar pelo nome** e mostrar os **ocultos** (nomes com ponto no início, `node_modules`, `Thumbs.db` e `desktop.ini`; o atributo "oculto" do Windows não é considerado);
  - a visualização, a ordem e a opção de ocultos ficam lembradas.

  **Um clique escolhe o arquivo**, e a barra de baixo mostra o que dá para fazer com ele: **Editor** (abre num editor de terminal: o do seu `$VISUAL`/`$EDITOR`, senão `nano`, `micro`, `vim`, `vi` ou, no Windows, `notepad`), **Rodar** (só em arquivos que o app sabe executar: `.py`, `.js`, `.ts`, `.sh`, `.ps1`, executáveis), **No canvas** (bloco de arquivo) e **VS Code**. O duplo clique abre o texto no editor (um arquivo que não é texto é rodado). Na lista e nos ícones, um clique numa pasta entra nela; na árvore, abre e fecha.
- **Code:** veja status, branch, diff e commits recentes dos projetos ativos. O painel atual é read-only.
- **Notas:** registre notas associadas ao uso do app/projetos. Elas são a
  superfície de memória recomendada no canvas; o modo de chat legado também
  consegue consultar as notas persistidas.
- **Exportar:** exporte sessões de chat legadas em JSON compacto, Markdown ou
  texto simples.
- **Achar uma conversa do chat legado:** abra **Pesquisar** na barra lateral do
  chat. Sem termo, aparecem as 100 conversas mais recentes; ao digitar, a busca
  olha o título e as mensagens de todas as guardadas no computador, inclusive as
  mais antigas e as excluídas, que vêm por último e marcadas como **Arquivada**.
  Abrir uma arquivada só para ler não muda nada; ela volta para **Recentes**
  quando você envia uma mensagem nela. Aparecem até 100 resultados: se faltar a
  que você quer, use um termo mais específico.
- **Excluir uma conversa do chat legado:** passe o mouse (ou chegue com Tab) na
  linha da conversa em **Recentes**, ou no painel **Pesquisar**, e clique na
  lixeira. Depois de confirmar, a conversa é arquivada no banco local e some das
  listas. Se estava aberta, a tela volta para um chat novo. Ela não é apagada: a
  busca ainda a encontra.

Para usar um arquivo de uma pasta no canvas, ela precisa ter sido escolhida no
seletor nativo (ao adicionar um projeto ou em **Abrir uma pasta…**). Caminhos digitados ou enviados por outro fluxo
nao viram raizes de projeto; o app resolve a pasta real e bloqueia a raiz do
disco, pastas inexistentes e links que saiam dela. Arquivos fora dos projetos
continuam podendo ser escolhidos explicitamente pelo seletor de arquivos.

### Abrir arquivos de texto no canvas

Um bloco de arquivo pode apontar para um arquivo que já existe no disco, para ler e editar sem sair do canvas. Duas formas de abrir:

- no painel **Projetos**, navegue até o arquivo, clique nele e use **No canvas**;
- em **Criar → Novo bloco**, na barra, escolha **Abrir arquivo existente…** para pegar qualquer arquivo pelo seletor do sistema.

O bloco não é dono desse arquivo: ele não cria nem apaga nada, só lê e grava no lugar. O caminho aparece logo abaixo do título, e o bloco acompanha o arquivo ao vivo — se um agente editar por fora, o conteúdo se atualiza sozinho.

### VS Code junto do canvas

O botão **Abrir no VS Code** fica no cartão do agente, ao lado do nome do repositório (abre a pasta dele), no bloco de um arquivo de texto (abre o arquivo na linha do cursor) e no painel **Projetos** (na lista de projetos e na barra de ações do navegador de arquivos). Ele procura o VS Code pelo lugar em que o instalador o põe, então não abre o Cursor por engano; sem VS Code instalado, o app avisa.

Para o agente **Claude** enxergar o editor, abra a pasta do projeto no VS Code (1.94 ou mais novo, com a extensão oficial do Claude Code) e marque **Usar o VS Code aberto nesta pasta** ao criar o agente, ou use o preset **Par de programação no VS Code**. Ligado:

- o trecho que você selecionar e o arquivo ativo vão junto com cada pedido;
- as mudanças aparecem como diff no VS Code, e o agente lê o painel Problemas;
- arquivos `.env` ficam de fora: o agente não os lê e a seleção feita neles não é enviada.

O cartão do agente mostra **VS Code aberto** ou **VS Code fechado**. Se abrir o editor depois, digite `/ide` no agente.

Desligado (o padrão), o agente não se conecta sozinho, mesmo com o app aberto de um terminal do VS Code. A exceção é a opção **Conectar ao IDE sozinho** da aba Config: ligada, ela vale para todos os agentes Claude. O `/ide` digitado dentro do agente continua funcionando.

Nas outras CLIs:

- **Codex:** com a pasta aberta no VS Code e a extensão do Codex, digite `/ide on` dentro dele.
- **Gemini:** a ponte só funciona num terminal do próprio VS Code, não nos terminais do app.

### Reabrir o arquivo de um bloco removido

Remover um bloco criado por **Novo bloco** não apaga o `.md` dele. Para trazer o texto de volta, abra **Criar → Novo bloco → Reabrir arquivo do canvas…**: a lista mostra os arquivos que nenhum bloco usa, do mais novo ao mais antigo, com o nome e a data de criação; um clique abre o arquivo num bloco novo. Só **Limpar** (ou importar outro canvas por cima) apaga esses arquivos.

No topo do bloco, o lápis alterna entre editar e visualizar. Em `.md`, `.markdown` e `.mdx` a visualização mostra o markdown formatado; em qualquer outro arquivo mostra o texto como está, em fonte monoespaçada, preservando indentação e quebras de linha — formatar markdown num `.py` comeria justamente a indentação, que ali é o programa.

Um arquivo de áudio (`.mp3`, `.wav`, `.m4a`, `.aac`, `.ogg`, `.opus`, `.flac`) ou de vídeo (`.mp4`, `.m4v`, `.webm`, `.ogv`, `.mov`) aberto assim vira um reprodutor dentro do bloco, com avanço e volta, sem abrir outro programa. O app lê o arquivo em partes, então um vídeo grande começa na hora e não ocupa memória pelo tamanho dele. Nada toca sozinho, e só um bloco toca por vez. Nem todo vídeo aparece no reprodutor do app: MOV com codec da Apple (ProRes), `.ogv` e, conforme o computador, HEVC (o padrão de muitos iPhones) tocam só o som. Nesses casos, e quando o arquivo não toca, o bloco avisa. **Abrir no sistema**, embaixo do reprodutor, abre o arquivo no aplicativo padrão do computador.

**Áudio e vídeo que um agente gera** aparecem sozinhos num bloco ao lado dele. Cada terminal do canvas tem uma pasta própria, na variável `FELIXO_MEDIA_DIR`: basta pedir ao agente para salvar ou copiar o arquivo lá (os agentes **Narrador** e **Estúdio de imagem e vídeo** já fazem isso). A CLI pode pedir a sua permissão, porque a pasta fica fora do projeto. O bloco é **temporário**: **Remover temporário**, ou remover o bloco, apaga o arquivo dessa pasta. Para guardar, deixe o original no projeto e só a cópia lá.

O preview de Markdown trata o conteúdo recebido de agentes, arquivos e
histórico como externo: sequências ANSI de terminal são removidas, o texto é
limitado a 200.000 caracteres antes do parser e HTML bruto é sanitizado antes
de virar interface, sem scripts, iframes, CSS remoto ou atributos de evento.
Links aceitam somente `http:`, `https:`, `mailto:` e âncoras locais; um
`mailto:` só pode trazer destinatário, cópia, cópia oculta, assunto e corpo. Um
link recusado continua aparecendo como texto, sem abrir nada. Imagens
remotas viram texto alternativo e não geram request automático; uma imagem
`data:` precisa ser rasterizada e ter no máximo 2 MiB. Imagens relativas só
aparecem quando o bloco tem o `baseDir` de um arquivo já autorizado; sem essa
origem, o preview mostra o texto alternativo em vez de tentar acessar o disco.
Quem entrega a imagem é o processo principal, que confere o caminho real: um
atalho (link simbólico) dentro do projeto que aponte para fora não abre. A imagem relativa também não sai da raiz do arquivo: o projeto aberto
que contém o arquivo ou, fora de projeto, a pasta do próprio arquivo. Assim,
um documento em `docs/` mostra `../assets/logo.png` do mesmo repositório, mas
`../../../../` (ou a mesma coisa codificada, como `%2e%2e/`) vira só o texto
alternativo.

Por segurança, o app só abre arquivos que estejam dentro de um projeto registrado ou que você tenha escolhido no seletor. As escolhas do seletor valem enquanto o app estiver aberto: ao reabrir, um bloco apontando para fora dos projetos pede que você escolha o arquivo de novo.

### Nomes dos blocos

- Todo bloco (terminal, nota, arquivo, grupo) pode ser **renomeado pelo cabeçalho** — clique no título e digite.
- Ao **criar** um bloco, os botões da barra (Nota, Arquivo, Grupo) abrem um campo de nome opcional; o menu do Terminal também tem o campo "Nome". Deixar vazio usa o nome padrão.
- O nome alimenta a **Pesquisa** do canvas e, em terminais com agente, é informado ao próprio agente na inicialização: ele sabe seu nome, o diretório/projeto em que está e que trabalha num ambiente multi-agente (deve se identificar nos arquivos compartilhados e não assumir que está sozinho no repositório).
- Renomear um terminal **depois** que o agente já iniciou envia uma única atualização de nome ao agente quando a edição é confirmada.

### Grupos

- Solte um bloco com a ponta superior esquerda dentro de um grupo para colocá-lo nele. A partir daí ele anda junto com o grupo e não sai arrastando.
- Para tirar, clique com o botão direito no cabeçalho do bloco e escolha **Tirar do grupo**. Ele fica no mesmo lugar da tela, solto; um terminal continua rodando. Arraste-o para fora: se você soltá-lo ainda em cima do grupo, ele entra de novo. Com o canvas travado, a opção não aparece.

### Abrir agentes e seguir planos

- O botão grande **Agente** abre imediatamente outro terminal com as últimas configurações reutilizáveis: CLI, modelo, esforço, permissões, projeto e arquivo de planejamento. O nome do terminal continua pontual para evitar criar vários blocos com o mesmo nome sem intenção.
- A seta ao lado de **Agente** abre as configurações completas. Em **Arquivo de planejamento**, informe um caminho ou selecione qualquer tipo de arquivo no explorador.
- Quando houver um arquivo de planejamento, o agente recebe no primeiro prompt a instrução para lê-lo antes de começar e seguir suas funções, etapas e decisões. O conteúdo do arquivo não é copiado para o app; o agente recebe apenas o caminho e decide como lê-lo.
- Ao montar uma **Fila** e iniciar vários agentes de uma vez, os blocos entram em uma grade próxima de quadrada, crescendo por linhas e colunas e evitando os blocos já existentes no canvas.
- O botão **Organizar**, ao lado de **Agente**, também monta essa matriz para agentes já abertos em momentos diferentes. Ele move apenas agentes no nível principal do canvas; shells, arquivos, notas, grupos e agentes dentro de grupos permanecem onde estão.
- Ao reabrir o aplicativo, um terminal de agente que já existia tenta voltar para a conversa anterior em vez de receber o prompt inicial. Ele só volta sozinho quando é, com certeza, a mesma conversa; nos outros casos o cartão explica o motivo e você escolhe. Veja [Retomar conversas de agentes](#retomar-conversas-de-agentes).
- O prompt inicial de contexto (padrão de qualidade, identidade no canvas, arquivos ligados) é **digitado sem Enter**: ele fica na linha de entrada do agente esperando que você escreva o pedido depois dele, e vai junto quando você enviar. Só `/resume` e a passagem de responsabilidade são enviados sozinhos, porque carregam uma instrução de verdade.
- Esse contexto é digitado quando a CLI mostra que a entrada dela está pronta, e não num tempo fixo depois da abertura — em agentes que abrem uma tela de aviso ou de confiança antes do prompt, ele espera essa tela ser respondida. Em modo yolo, o app responde sozinho o aviso do Claude Code, que aparece uma vez por máquina, e a pergunta de confiança na pasta do Codex ("Trust this folder?").
- Ao trocar de agente no configurador, a conta e a lista do agente anterior são limpas imediatamente. Consultas antigas que terminarem depois são descartadas, e o processo principal ainda confere conta, provedor e comando antes de criar o PTY; uma combinação incompatível não inicia o terminal.
- Ao reiniciar um terminal pelo drawer lateral, o app reaproveita o `accountId` e o provedor persistidos no bloco. O restart continua no perfil selecionado; sem `accountId`, o terminal usa o login do sistema.
- O histórico visual usa 20.000 linhas quando há até 9 terminais e 5.000 linhas quando o canvas já tem 10 ou mais. O limite é escolhido ao criar a sessão; terminais que já estavam abertos não são redimensionados nem perdem linhas quando outro terminal é adicionado.
- Se o histórico visual ultrapassar o limite, o cartão e a gaveta avisam. Recarregar a janela ou voltar do Chat recria o terminal só com os últimos 200.000 caracteres da saída; quando o processo já tinha impresso mais que isso, o aviso diz que o começo ficou de fora. **Copiar** e **Handoff** usam o trecho que ainda está no buffer visual; com o Claude Code em tela cheia, a passagem e a troca de conta levam a conversa do arquivo da sessão dele.
- A saída inteira de cada terminal fica guardada em disco por 14 dias, como saiu (sem esconder senha ou token que uma ferramenta tenha impresso). A opção **Histórico arquivado** (no menu **⋯** do cabeçalho do terminal) abre essa saída por cima do terminal, que segue rodando por baixo; **Carregar mais** traz o trecho anterior, até o começo, e **Voltar ao terminal** fecha. No Claude Code, o painel abre na **conversa atual**, lida do arquivo da sessão que o próprio Claude grava (suas mensagens, as respostas e um resumo de cada ferramenta usada, sem os resultados): em tela cheia ele redesenha a tela no lugar, e a saída do terminal não guarda a conversa inteira. **Ver saída do terminal** mostra a saída crua, e **Ver conversa** volta. Cada processo novo do bloco começa com a linha "── [Felixo] novo processo em … ──". O que passou de 14 dias sem escrita, de 64 MB por terminal ou de 1 GB no total sai do disco, o mais antigo primeiro. Para apagar tudo na hora, use **Limpar** com a caixa **Apagar também o histórico salvo dos terminais** marcada.
- Quando um comando despeja saída mais rápido do que o terminal consegue desenhar, o app segura o processo até o terminal alcançar, sem perder nada. Se mesmo assim parte da saída não entrar na tela, o aviso amarelo diz quantos caracteres ficaram de fora; eles estão no Histórico arquivado.

### Isolar um agente numa worktree

Vários agentes no mesmo repositório editam os mesmos arquivos. Com **Isolar numa worktree**, cada um ganha uma pasta própria, numa branch própria, e só o que você juntar chega à branch de origem.

- **Abrir:** na seta ao lado de **Agente**, escolha um projeto que seja um repositório git e marque **Isolar numa worktree**. Dê um apelido (opcional) e escolha a base: o **HEAD atual** ou a **branch padrão**. O app cria a branch `felixo/<apelido>` na pasta `<repositório>.wt/<apelido>`, ao lado do repositório, e abre o agente dentro dela. Se o apelido já existe, ganha um número.
- **O que vai junto:** só os arquivos ignorados pelo git que você listar num arquivo `.worktreeinclude` na raiz (mesmo formato do `.gitignore`, o mesmo que o Claude e o Codex usam). Cada `.env` copiado é mais um lugar onde o segredo fica. Dependências como `node_modules` e builds não vão: instale na worktree. Duas worktrees rodando o servidor de desenvolvimento disputam a mesma porta.
- **No bloco:** a branch, quantas alterações faltam commitar e quantos commits estão à frente. O **Organizar** e o painel de terminais contam o agente no repositório de origem.
- **Diferenças:** mostra o que a worktree mudou desde que saiu da base, com os arquivos novos.
- **Juntar:** traz os commits para a branch de origem, só por avanço rápido. Se a origem andou, o app recusa e diz o comando (`git merge felixo/<apelido>`) para você resolver o conflito no terminal. O que está sem commit não entra.
- **Descartar:** apaga a pasta e a branch. Com alteração por commitar ou commit que só existe ali, pede uma segunda confirmação; com o terminal aberto, oferece encerrá-lo antes. Fechar o bloco **não** apaga a worktree.
- **Windows:** o app avisa quando o caminho passa de 200 caracteres e recusa a partir de 260, limite em que o terminal não abre.
- Submódulos precisam de `git submodule update --init` na worktree (o app avisa).
- A opção não aparece para o Openia, o agente na nuvem, o Claude por chave de API, nem vale para **Abrir como time** (os quatro precisam ver o mesmo trabalho). Passar a responsabilidade mantém o sucessor na mesma worktree.

### Agente na nuvem

O bloco **Agente na nuvem** (uma das opções do menu **Agente**, na seção **Criar** da
barra lateral) cria uma sessão do Claude Code que roda **na nuvem da Anthropic**, e
não no seu computador.
Serve, por exemplo, para gastar o **crédito de sessão na nuvem** que algumas contas
recebem (ele aparece em claude.ai, em *Settings → Usage*) e poupar o limite semanal do
plano. Esse crédito só vale para sessões na nuvem: não cobre um agente rodando no
terminal local.

1. Em **Criar**, abra a configuração do **Agente** (a setinha ao lado dele) e escolha
   **Agente na nuvem** na lista de agentes, junto de Claude, Codex e os outros.
2. Escreva a **tarefa**, escolha a **conta** e o **projeto** (a nuvem precisa de uma
   pasta; não existe "sem projeto"). Sem escolher uma conta, vale o *Login do sistema*.
   A nuvem exige login de assinatura do Claude; uma chave de API não funciona. Clique em
   **Abrir agente na nuvem**: um cartão em rascunho, já preenchido, aparece no canvas.
   Isso ainda **não** cria sessão nem gasta crédito.
3. No cartão, clique em **Disparar na nuvem** e confirme. **Só esse clique cria a
   sessão**: abrir o app, restaurar o canvas ou importar um canvas nunca criam (nem
   gastam crédito).
4. O cartão mostra o título, o ID e a data da sessão, com as ações **Abrir** (no
   navegador), **Trazer para cá** (abre um terminal com `claude --teleport` e continua
   a conversa localmente; isso pode usar o limite do plano, não o crédito de nuvem) e
   **Nova sessão**. Há também um campo para **enviar mensagens à sessão**.

O que vale saber:

- Na **primeira vez numa pasta** o Claude pede para você confiar nela. O cartão avisa
  e oferece **Abrir Claude nesta pasta**; confie uma vez e use **Tentar de novo**.
- A tarefa e as mensagens **não podem começar com “-”**: o Claude leria o texto como uma
  opção da linha de comando. Escreva “Corrigir o bug - urgente”, e não “- Corrigir o bug”.
  Aspas, acentos, emoji e quebras de linha no meio do texto chegam como foram escritos.
- Sem *remote* no GitHub, o repositório inteiro é **enviado como pacote** (a documentação
  do Claude fala em até 100 MB). Na nuvem não há MCPs, skills nem arquivos fora do
  repositório.
- Pelo teclado: ao abrir a confirmação, o foco vai para ela; **Esc** cancela e devolve o
  foco ao botão **Disparar na nuvem**. Se a criação falhar, o foco vai para o aviso de
  erro. Quem reduz as animações no sistema não vê o ícone girar.
- O app **não consegue ler o saldo** do crédito; confira no site do Claude (claude.ai, *Settings → Usage*).
- Se o app fechar enquanto a sessão estava sendo criada, o cartão reabre como
  **interrompido**: a sessão pode ter sido criada, então confira em claude.ai/code
  antes de tentar de novo.
- Ao exportar um canvas (`.fxcanvas`), o cartão leva só o nome e a tarefa, como
  rascunho: sessão, pasta, conta e mensagens ficam de fora.

### Sessões do celular

Comece um trabalho pelo celular e encontre a conversa no canvas do computador. No app do
Claude, toque em **+**, escolha uma pasta do seu computador e escreva: em instantes aparece
um bloco **Celular** com a conversa, que se atualiza sozinho.

**Ligar** (só na primeira vez):

1. No computador, abra **Configurações → Agentes → Sessões do celular** e ligue a chave.
2. Escolha a **conta do Claude**. O celular precisa estar na mesma, com login do claude.ai e
   plano pago; chave de API não serve.
3. Adicione as **pastas que o celular pode abrir**. O app sugere as que juntam vários projetos
   seus: uma pasta só, em vez de uma por projeto, gasta menos memória. Nela, diga o projeto na
   primeira mensagem: “no Felixo AI Core, arrume o login”.
4. Se a pasta mostrar **Precisa de você**, clique em **Responder no terminal** e responda `y` ao
   que o Claude perguntar (se confia na pasta, se pode ligar o Remote Control). Em menos de um
   minuto a pasta entra no ar e o app fecha esse terminal.

**No canvas**, o bloco nasce quando a primeira mensagem chega, com o começo dela no título. Ele
mostra as mensagens dos dois lados, uma linha por ferramenta usada e o estado: *Trabalhando*,
*Esperando você no celular*, *Parado* ou *Encerrado*. Ali você só lê; quem conversa é o celular.
Fechar o bloco não encerra a conversa, e ele não volta sozinho.

O que vale saber:

- **Quem decide se o Claude pergunta antes de agir** é a opção **Agentes nascem com acesso
  total**. Com ela ligada, quem tiver o app do seu celular executa comandos no seu computador.
  Nos dois casos, mudar algo no Gmail, no Drive ou na Agenda pergunta, e enviar e-mail segue a
  regra que você escolheu para os agentes.
- **Desligar a função, tirar uma pasta, trocar a conta ou desligar o acesso total** encerra as
  conversas do celular abertas ali. O app pergunta antes.
- **O computador precisa estar acordado.** Com uma pasta no ar, o app não deixa ele dormir, nem
  na bateria, e isso gasta carga. A tela pode apagar.
- **A conta em uso pelo celular** não pode ser removida do app: troque a conta das sessões do
  celular antes.
- **Fechar o Felixo** encerra as sessões. Pela documentação do Claude, ao abrir de novo em até
  cerca de 4 horas elas voltam a responder no celular; depois disso, a conversa fica no bloco, só
  para leitura.
- No celular aparece também **uma conversa vazia por pasta**. É o Claude que a cria.
- As conversas do celular usam os MCPs que você configurou no próprio Claude, e não os
  instalados pelo Felixo. Elas não aparecem na lista de retomar conversas do terminal.
- Se o bloco disser que **não conseguiu ler a conversa**, o Claude mudou o formato do arquivo
  dele. A conversa segue normal no celular; atualize o Felixo.

### Retomar conversas de agentes

Enquanto um agente trabalha, o bloco anota qual conversa está aberta nele: o
agente, a pasta, a conta e quando a conversa foi vista. Quando o app reabre com
esse bloco, ou quando você usa **Reiniciar terminal** (no cartão ou na gaveta),
o Felixo usa essa anotação
para tentar voltar à mesma conversa. Ele só volta sozinho quando tem certeza de
que é a mesma. Quando não tem, ele não adivinha e não abre outra conversa no
lugar: o cartão do bloco mostra o motivo e você escolhe.

**Reiniciar terminal** também entrega de novo o contexto de abertura do agente
(padrão de qualidade, identidade no canvas, skills e prompts do preset): ele é
digitado sem Enter, como na abertura, na conversa retomada ou na nova. A passagem
de responsabilidade e o primeiro pedido não se repetem. Quando o app usa
`/resume` (lista da CLI), só o comando é digitado. Numa conversa grande, o Claude
pode perguntar como retomar: responda primeiro, e o texto é digitado depois.

**Os quatro desfechos.**

1. **Retomada exata.** O agente volta para a mesma conversa, com o histórico
   dela. Acontece no Claude Code, no Codex e no Gemini CLI a partir da versão
   0.57, e só quando o bloco está no mesmo agente, na mesma pasta e na mesma
   conta em que a conversa nasceu. Enquanto o agente sobe, o cartão mostra
   *Retomando a conversa anterior…*; o motivo fica registrado em **Detalhes do
   terminal → Retomada**.
2. **Lista da CLI.** Quando o bloco não guardou qual conversa estava aberta, o
   app digita `/resume` e a própria CLI mostra a lista de conversas daquela pasta
   para você escolher. Isso é automático, como antes, e acontece também depois de
   **Esquecer associação da conversa**. O título é **Sem conversa associada**.
3. **Escolha antes de abrir.** Quando o bloco guardou uma conversa, mas ela não
   pode ser retomada com certeza (outra pasta, outra conta, outro agente, uma
   versão do Gemini que não retoma pelo ID, ou a CLI já respondeu que ela não
   existe), o agente **não é aberto**. O
   cartão mostra a conversa (o agente, a pasta, o dia e a hora da conversa, e se
   ela é de uma conta própria ou do login do sistema) e o motivo, com os botões:
   - **Escolher outra conversa…**: abre, ali mesmo, a lista das conversas da pasta
     do bloco e das outras pastas da mesma conta, da mais recente para a mais
     antiga, cada uma com a data (e a pasta, no segundo grupo) e um nome curto:
     o título que o agente deu à conversa ou, sem título, o começo da sua
     primeira mensagem (até 60 letras; lembre disso ao gravar ou compartilhar a
     tela). Conversas sem nenhuma mensagem nem resposta não aparecem. O botão só aparece
     para o agente que retoma pelo ID; no Gemini antigo ele some. Escolher uma conversa de outra pasta pede confirmação, porque o
     bloco passa a abrir nessa pasta. A conversa escolhida vira a do bloco, a
     anterior fica guardada em **Detalhes do terminal → Retomada**, e o agente
     abre retomando a escolhida. O nome só aparece na tela: não é salvo no
     canvas nem em registro;
   - **Escolher na lista (/resume)**: abre o agente e digita `/resume`, para você
     escolher a conversa na lista da CLI;
   - **Abrir conversa nova**: abre o agente numa conversa nova. O agente recebe,
     como contexto e sem Enter, um aviso de que esta não é a conversa anterior e
     o motivo, para não presumir o que foi dito antes;
   - **Tentar retomar de novo**: aparece só quando a falha da última tentativa
     (a CLI não encontrou a conversa ou pediu login) é o único obstáculo. Tenta
     a mesma conversa outra vez, por exemplo depois de você fazer login. Se além
     da falha a pasta ou a conta também não batem, o botão não aparece, porque
     tentar de novo cairia no mesmo impedimento.
   - **Dispensar aviso**: aparece quando o aviso de falha está sobre um agente
     que continua aberto (por exemplo, você fez login no próprio terminal e a
     conversa seguiu). Tira o aviso sem reiniciar nada.
   Num bloco baixo demais para isso tudo, o cartão mostra só o título do motivo e
   o botão **Ver opções**, que abre a gaveta do terminal com os mesmos botões.
4. **Deixar para depois.** Não clicar em nada também vale: o bloco fica parado,
   sem abrir o agente, e o canvas continua como estava. Nada é apagado e os
   outros blocos seguem funcionando. Você escolhe quando quiser.

Se uma retomada exata falhar (a CLI responde que a conversa não existe ou pede
login), o app anota a falha para aquela conversa e o cartão passa a mostrar o
motivo e os botões. A partir daí, **Reiniciar terminal** e a próxima abertura do app não
repetem a mesma tentativa: o bloco espera a sua escolha.

O app confere a pasta e a conta **antes** de abrir o agente, pela anotação do
bloco, porque o Claude Code e o Codex respondem com o mesmo texto para uma
conversa de outra conta e para uma conversa que não existe. Pela resposta da CLI
não daria para saber qual dos dois aconteceu.

**A versão de cada agente.** O jeito de voltar a uma conversa muda de uma versão
para outra da CLI. Por isso o app lê a versão instalada de cada agente (com
`--version`, com tempo-limite, nunca abrindo a CLI de verdade) e decide por ela:

- **Claude Code e Codex** voltam pelo ID da conversa em qualquer versão, porque
  o `--help` dos dois documenta isso. Se a versão não responder a tempo, eles
  seguem do mesmo jeito.
- **Gemini CLI** volta pelo ID da conversa a partir da 0.57, onde isso foi
  provado (medido na 0.57.0 e na 0.62.0). Numa versão anterior, ou quando o app
  não consegue ler a versão, o bloco espera você escolher, e o texto diz qual é
  a versão e o que fazer (atualizar o Gemini CLI).
- A conversa fica anotada com a versão em que foi vista. Se você atualizar o
  agente depois, o app recalcula o jeito de voltar pela versão nova e **não
  apaga a conversa**. **Detalhes do terminal → Capacidade da CLI** mostra a
  versão instalada, o jeito de voltar e, quando a versão mudou, em qual versão
  a conversa foi gravada (por exemplo, *Gemini CLI 0.62.0: pelo ID da conversa
  (gravada na 0.56.2)*).
- Ao abrir o app, um bloco do Gemini com conversa anotada espera alguns
  segundos pela versão antes de subir; os do Claude Code e do Codex sobem na
  hora. Nesse intervalo, se a volta depender da versão, **Reiniciar terminal**
  (no cartão e na gaveta) fica desligado, com o motivo *Conferindo a versão da
  CLI. Tente em instantes.*

**Os motivos.** Quando é preciso escolher, o título aparece na faixa do
cartão e na gaveta, com o texto que explica o caso embaixo dele. Nos outros
casos, o título fica em **Detalhes do terminal → Retomada**.

| Título (faixa do cartão ou Detalhes → Retomada) | Quando aparece | O que acontece |
| --- | --- | --- |
| **Retomando a conversa anterior** | É a mesma conversa, na mesma pasta e na mesma conta (Claude Code, Codex, ou Gemini CLI a partir da 0.57) | Retomada exata |
| **Sem conversa associada** | O bloco não guardou qual conversa estava aberta | A CLI mostra a lista (`/resume`) |
| **Retomada pelo ID indisponível nesta versão do Gemini CLI** | O Gemini CLI instalado é anterior à 0.57, ou o app não conseguiu ler a versão. Sem a 0.57, o Gemini CLI só garante retomar a conversa mais recente ou pela posição na lista, e a posição muda quando surgem conversas novas; o app não adivinha. Atualize o Gemini CLI para voltar direto à conversa | Escolha antes de abrir |
| **A conversa nasceu em outra pasta** | A conversa foi aberta numa pasta e o bloco está em outra. A lista da CLI filtra por pasta, então ela pode não aparecer ali | Escolha antes de abrir |
| **A worktree deste agente foi removida** | A pasta da [worktree](#isolar-um-agente-numa-worktree) não existe mais, então não há onde abrir o agente | **Abrir no repositório principal**, em conversa nova |
| **Bloco sem pasta de trabalho** | O bloco não tem pasta de trabalho definida, então não dá para confirmar que é a mesma conversa | Escolha antes de abrir |
| **A conversa é de outra conta** | Retomar ali abriria o histórico de uma conta na cobrança de outra. Volte o bloco para a conta original para retomá-la | Escolha antes de abrir |
| **A conversa é de outro agente** | A conversa foi aberta num agente (no Codex, por exemplo) e o bloco agora usa outro | Escolha antes de abrir |
| **Registro da conversa ilegível** | O registro salvo da conversa não está num formato que o app reconheça. Nada foi apagado | Escolha antes de abrir |
| **A CLI não encontrou a conversa** | Na última tentativa, a CLI respondeu que essa conversa não existe mais (apagada, arquivada, ou de outra pasta ou conta). O app não repete a mesma retomada | Escolha antes de abrir, com **Tentar retomar de novo** |
| **A CLI pediu login ao retomar** | Na última tentativa, a CLI pediu login antes de retomar. Faça login na CLI desta conta e tente retomar de novo; o registro da conversa continua salvo. Trocar a conta do bloco não ajuda: a conversa só retoma na conta em que nasceu | Escolha antes de abrir, com **Tentar retomar de novo** |

Quando vale mais de um motivo (outra pasta **e** outra conta, por exemplo), o
título mostra o primeiro e o texto explica todos. A ordem é: registro ilegível,
outro agente, falha na última tentativa (conversa não encontrada ou login),
versão do Gemini, pasta (sem pasta ou outra pasta) e, por último, conta.

**E no chat?** O chat segue a mesma regra, com menos desfechos: a conversa
nativa de uma conversa do chat só continua na mesma pasta e na mesma conta em
que começou (a conta automática da cadeia conta como conta: ao trocar de conta,
a conversa recomeça). Se a pasta ou a conta mudou, o chat não retoma, abre uma
sessão nova da CLI, reenvia o histórico no próprio pedido e escreve o motivo
(**A conversa é de outra conta**, **A conversa nasceu em outra pasta**) acima do
campo de mensagem, com os mesmos textos do canvas e sem nenhum ID.

No **Gemini CLI** a partir da 0.57, o chat também volta à conversa pelo ID e
manda só a mensagem nova. Se o Gemini CLI responder que não achou a conversa
(apagada ou expirada), o app refaz o mesmo pedido como conversa nova, com o
histórico, sem você precisar reenviar. Abaixo da 0.57, ou enquanto o app não
leu a versão, o histórico vai no pedido. O **Gemini ACP** não volta pelo ID:
quando o processo dele encerra, o histórico vai no pedido.

**Nada é apagado.**

- O registro da conversa nunca é apagado para esconder um erro: nem uma falha,
  nem a sua escolha o removem.
- Quando o bloco passa a outra conversa (depois de **Abrir conversa nova**, por
  exemplo), a anterior continua registrada em **Detalhes do terminal**, com a data
  em que foi substituída.
- Só o botão **Esquecer associação da conversa**, em **Detalhes do terminal**,
  apaga a associação, e ele pede confirmação antes. Ele leva a conversa atual e
  a falha registrada para ela; a conversa anterior, se houver, continua em
  **Detalhes do terminal**.
- Se o bloco ainda não tinha anotado a conversa quando você mandou a primeira
  mensagem (o Claude Code e o Codex só criam a conversa nessa hora), o app volta
  a procurá-la quando você envia a mensagem, até três vezes, para ela não ficar
  sem registro.
- O cartão e o aviso que o agente recebe não mostram o ID da conversa nem o da
  conta: para decidir, bastam o agente, a pasta, a data e a conta. O ID completo
  fica em **Detalhes do terminal**, com o botão de copiar, para quem precisar dele
  (num relato de problema, por exemplo).

**Limites de cada agente.** Para quem quiser conferir no próprio terminal, estes
são os comandos e as respostas de cada CLI, medidos em 29/09/2026 e conferidos no
app instalado (empacotado) em 30/09/2026, no Windows, sem nenhuma conta conectada.
O Gemini CLI foi medido de novo em 30/09/2026, no Linux, na 0.57.0 e na 0.62.0,
e a retomada dele pelo ID foi conferida no app com uma pasta de usuário isolada:

| | Claude Code 2.1.283 (npm) / 2.1.250 (gerenciada) | Codex 0.159.2 (npm) / 0.150.1 (gerenciada) | Gemini CLI 0.57.0 e 0.62.0 |
| --- | --- | --- | --- |
| Retomar por ID | `--resume <id>` | `codex resume <id>` (UUID ou nome) | `--resume <id>`: o `--help` só cita `latest` e o índice, mas a própria mensagem de erro da CLI ensina `--resume {uuid}`, e a retomada pelo ID foi medida. O app usa da 0.57 em diante |
| Retomar a última | `-c`/`--continue` (por pasta) | `resume --last` | `--resume latest` (sem conversa na pasta, abre uma conversa nova sem avisar) |
| Listar | Seletor interativo (`/resume` ou `--resume` sem valor) | Seletor por pasta (`--all` mostra todas) | `--list-sessions` (exige login) |
| Conversa inexistente | `No conversation found with session ID: …`, antes de qualquer login (também na 2.1.285) | `No saved session found with ID …`, só depois do login: sem conta conectada, a tela de login vem antes. Com um provedor de modelo próprio no `config.toml`, que não pede login, a resposta vem direto e a CLI sai com 1 | `Error resuming session: Invalid session identifier "…"` (a pasta tem outras conversas) ou `Error resuming session: No previous sessions found for this project.` (não tem nenhuma), antes do login e saindo com o código 42 |
| Primeira execução | Numa pasta de configuração nova, o onboarding (tema, confiança na pasta) aparece antes de a CLI olhar o `--resume` | A tela de login aparece antes de a CLI resolver o ID | O ID é resolvido antes de tudo; depois vêm a confiança na pasta e o login. O login é exigido para listar |
| Pasta | O seletor e o `-c` são por pasta | O seletor filtra por pasta | Conversas por projeto (pasta) |
| Conta | Conversas por perfil (`CLAUDE_CONFIG_DIR`); outra conta dá o mesmo texto de conversa inexistente | Conversas por `CODEX_HOME` | Conversas pela HOME do perfil |

A versão que roda depende do `PATH`: com duas instalações, vale a que vier
primeiro (na máquina medida, a do npm global vinha antes da gerenciada). Confira
com `claude --version` ou `codex --version` no terminal.

O Codex foi medido de novo em 22/12/2026, na 0.180.0-alpha.24, no Windows, com a
CLI direto, numa pasta de usuário isolada e sem conta:

| Conversa pedida no `codex resume <id>` | Sem provedor próprio | Com provedor próprio sem login |
| --- | --- | --- |
| No disco | Tela de login | Abre a mesma conversa |
| Inexistente | Tela de login | `No saved session found with ID …`, sai com 1 |

A retomada com uma conta real da OpenAI não foi medida.

No Codex 0.159, uma pasta de conta (`CODEX_HOME`) com caminho longo impede a CLI
de abrir: ela responde `path must be shorter than SUN_LEN` antes de qualquer
retomada. Medido no app instalado com uma pasta de 156 caracteres; com 25, a CLI
abriu normalmente. Medido de novo em 17/11/2026, com a CLI direto (sem o app), no
Windows: abre com até 64 caracteres na pasta e falha a partir de 65. A versão
0.171.0-alpha.11 também falha com 156, e a 0.171.0-alpha.12 falha a partir de 65 (medido em
18/11/2026). As pastas de conta do app passam desse limite, mas o app abre todo
Codex com `--no-daemon`: com a flag, o terminal abre e retoma normalmente (medido
com 156 caracteres, também antes do `resume`). Num Codex anterior ao 0.156.0 o app
não acrescenta a flag: essa CLI não a conhece e recusaria abrir.

O `--no-daemon` também dá a cada bloco o próprio servidor do Codex. Sem ele, os
blocos dividem um servidor em segundo plano, e o comando de um roda como se fosse
de outro. O que muda para você:

- Fechar o bloco no meio de um comando para o comando.
- O menu `/daemon` aparece desconectado dentro do bloco.
- Uma conversa aberta num Codex fora do app não abre ao mesmo tempo no bloco: a tela
  diz "This conversation is open in another app". Feche-a lá; ela é liberada em
  cerca de um minuto. Nos primeiros 90 segundos o app tenta de novo sozinho; depois
  disso o bloco aparece esperando você, e a tecla `r` tenta outra vez.

O Gemini CLI apaga sozinho, ao abrir, as conversas com mais de 30 dias e as que
ele não consegue ler (a opção `general.sessionRetention` das configurações dele,
ligada por padrão). Uma conversa apagada assim aparece no cartão como **A CLI não
encontrou a conversa**. O Gemini CLI também se atualiza sozinho ao abrir
(`general.enableAutoUpdate`, ligada por padrão): a versão pode mudar de um dia
para o outro, e o app acompanha pela leitura da versão.

### Retomar um workflow depois de uma queda

Se o app (ou o PC) fechar com vários agentes no meio do trabalho, a retomada
das conversas, acima, só devolve cada agente à sua conversa: ele fica parado,
esperando você. Para o workflow andar de novo, o bloco de cada agente guarda um
**ponto de salvamento**: a última vez que o Felixo o viu trabalhando ou
esperando uma decisão. Terminar o turno apaga o ponto; fechar o app não.

Ao reabrir, se algum agente estava no meio do trabalho, aparece no canto
inferior direito o aviso **Workflow interrompido**, com os nomes deles. Quem
não tem conversa associada entra numa linha à parte: **Retomar workflow** não o
envolve (o app não saberia para onde mandar o pedido), e o botão **Ir até**
leva ao bloco para você continuar por lá.

- **Retomar workflow** manda a cada agente um pedido para reler o plano
  compartilhado, conferir no disco e no git o que já está pronto e continuar
  de onde parou, sem refazer o concluído. Os pedidos saem na ordem das ligações
  do canvas (quem entrega antes de quem recebe) e com no máximo 4 agentes
  trabalhando ao mesmo tempo. Um agente que não ficar pronto em 90 segundos, ou
  cuja entrega falhar, fica de fora e o aviso volta só com ele.
- **Agora não** apaga os pontos de salvamento: as conversas continuam retomadas,
  mas ninguém recebe o pedido. Quando só há agentes sem conversa, o botão se
  chama **Dispensar** e faz o mesmo.

Depois de uma queda, nada é enviado sem o seu clique. Voltar do chat para o canvas, com os
terminais ainda de pé, não é queda e não mostra o aviso. O ponto de
salvamento não viaja no pacote de exportação do canvas.

### Depois de atualizar, os agentes continuam sozinhos

Na primeira abertura de uma versão nova, o app não espera o clique, e sobe
também os agentes cujos blocos estão fora da tela. Se você fechar o app antes de
eles voltarem, a abertura seguinte continua sozinha:

1. Cada agente volta na conversa em que estava, inclusive a que você escolheu com
   `/resume` ou abriu com `/clear` dentro do Claude.
2. Todo Claude retomado abre com o **Remote Control** ligado, com o nome do bloco,
   para você acompanhar e responder pelo celular. Contas por chave de API não têm
   Remote Control e abrem sem ele.
3. Quem estava trabalhando ou esperando uma decisão nas últimas 24 horas recebe o
   pedido para continuar, no máximo 4 por vez. O aviso **App atualizado:
   continuando os agentes** mostra o andamento. Quem já tinha terminado só volta na
   conversa e não gasta uso.

Trabalho parado há mais de 24 horas fica no aviso **Workflow interrompido**, para
você decidir. Para o app perguntar sempre, desligue **Depois de atualizar, continuar
os agentes sozinho** em **Configurações > Geral**.

### Agente em horário marcado

Um agente pode receber o mesmo pedido em horários fixos. Abra **Ver detalhes**
no bloco do agente e, em **Horário marcado**, informe os horários (por exemplo
`09:00, 18:00`), o fuso, os dias da semana e o **pedido fixo**; depois clique em
**Salvar horários**.

No horário aparece, no canto inferior esquerdo, o aviso **Horário marcado**:

- **Rodar** abre o terminal do agente e envia o pedido. Se o agente estiver
  iniciando, encerrado ou esperando uma resposta sua, o aviso fica e diz o
  motivo; clique em **Rodar** de novo quando ele estiver pronto.
- **Dispensar** descarta aquele horário.

Nada roda sem o seu clique, e o Felixo precisa estar aberto para avisar. Se um
horário passar com o app fechado, o aviso aparece ao abrir, só com o último. Os
cliques ficam em **Últimas execuções**, nos mesmos detalhes do bloco. Apagar o
bloco apaga o agendamento.

### Leitura: a resposta do agente como texto formatado

As CLIs de agente desenham a resposta no terminal: título em negrito, código colorido, tabela com traços. A aba **Leitura** da gaveta do terminal mostra essa mesma resposta como texto formatado, com títulos, listas, blocos de código, tabelas, citações e links de verdade.

- Na gaveta, troque entre **Terminal** e **Leitura** pelas abas (ou pelas setas, com o foco nelas). Cada bloco guarda a escolha; o padrão é o Terminal.
- A Leitura só mostra. Para digitar, volte ao **Terminal**. O agente continua rodando por baixo, no mesmo tamanho, e nada se perde ao trocar de aba.
- Cada fala aparece separada: **Você** (o seu pedido), **Agente** e **Aviso da CLI** (um erro ou uma interrupção). O logotipo, as dicas, o status ("Working…", contagem de tokens) e a caixa de digitação ficam de fora.
- O botão de copiar da Leitura leva o texto selecionado ou, sem seleção, o texto de todas as falas como o terminal mostra.
- Se você rolar para cima para ler, a Leitura não pula para o fim quando chega texto novo. Parada no fim, ela acompanha a resposta.
- Com a Leitura ligada, o cartão do bloco no canvas também mostra o fim da última resposta já formatado.
- Os links da Leitura seguem a mesma regra de todo o app (ver [Links: escolher onde abrir](#links-escolher-onde-abrir)).

A Leitura reconhece o Claude Code, o Codex e o Gemini CLI. Para outros programas (Antigravity, OpenCode, Hermes, Openia, o terminal comum), ela mostra o texto como veio, sem formatação nova, e avisa isso no topo. Os limites estão em [Limitações conhecidas](#6-limitações-conhecidas).

### Buscar texto no terminal

**Num terminal.** Na gaveta, `Ctrl+Shift+F` (`Cmd+F` no macOS), ou **⋯ → Buscar no terminal**, abre a barra de busca sobre aquele terminal. Na gaveta dividida, cada painel tem a sua.

- Digitar destaca todas as ocorrências e mostra a posição ("3 de 17"). `Enter` vai para a próxima, `Shift+Enter` para a anterior, e o terminal rola até ela.
- Os três botões ligam **Diferenciar maiúsculas**, **Palavra inteira** e **Expressão regular**.
- `Esc` fecha a barra e devolve o foco ao terminal. Enquanto você digita na barra, a CLI não recebe nada; o `Ctrl+F` sozinho continua indo para ela.

**Em todos os agentes.** No painel **Pesquisar** (`Ctrl+K`), com 3 letras ou mais, a seção **Na saída dos terminais** mostra, por agente (número, nome e pasta), quantas vezes o texto aparece e os trechos mais recentes. Clicar num trecho abre o agente com a ocorrência selecionada.

O que a busca não alcança:

- só o que o terminal ainda guarda (20.000 linhas com até 9 terminais, 5.000 a partir de 10). O que já saiu da tela está no **Histórico arquivado**, onde a busca não entra;
- com um programa em tela cheia (o Claude Code no modo de tela cheia, `vim`, `less`), só a tela visível;
- no máximo 1.000 ocorrências por terminal, as mais recentes (o contador mostra "1000+");
- terminal aberto em outra janela não tem a barra.

### Links: escolher onde abrir

Nenhum link abre direto. Ao abrir um link, aparece um menu curto com o destino escrito: primeiro o site (ou o e-mail) e, embaixo, o endereço inteiro. Um link pode exibir um texto e apontar para outro endereço, e o menu mostra para onde ele leva de verdade. Um endereço muito longo é cortado no meio, nunca no fim, porque é no fim que está o domínio de verdade. Depois, é só escolher:

- **Abrir no navegador**: abre no navegador do sistema. Num link de e-mail, o botão vira **Abrir no app de e-mail**, e o menu mostra também quem vai em cópia (Cc) e em cópia oculta (Cco).
- **Abrir como Página Web**: cria um bloco Página Web ao lado do bloco de onde o link veio e leva o foco até ele. Quando o link vem de um painel, o bloco nasce numa área livre da tela. Aberto a partir de outra Página Web, o bloco novo fica no mesmo perfil do navegador interno (com os mesmos logins). Na tela do chat não há canvas, então essa opção não aparece.
- **Copiar link** (ou **Copiar endereço**, num e-mail): copia e não abre nada.

O jeito de chamar o menu depende de onde o link está:

- **Terminal**: `Ctrl`+clique (`Cmd`+clique no macOS), um toque na tela ou o clique direito sobre o link. No macOS, o `Ctrl`+clique é o clique direito do sistema e também abre o menu. Um clique simples continua sendo do terminal (foco, seleção de texto). Sobre um link da web, o clique não é repassado ao programa que roda no terminal: o Claude Code e o Codex abririam o navegador sozinhos, sem o menu. Pelo teclado, a tecla de menu abre o menu do link sob o ponteiro. `Shift+F10` não serve no terminal, porque o `F10` é do programa que roda nele.
- **Notas, arquivos `.md`, respostas do chat e painel do Notion**: clique no link, `Enter` com o link em foco, ou o clique direito. O clique do meio não abre nada.
- **Dentro de uma Página Web**: clique direito sobre um link da página, inclusive de e-mail. O clique simples continua navegando dentro do bloco, e um link de script da própria página (`javascript:`) não abre o menu. Para levar a página atual ao navegador do sistema, use o botão **Abrir esta página no navegador**, ao lado da barra de endereço.

O menu funciona pelo teclado: setas, `Home` e `End` escolhem, `Enter` confirma, e `Esc` ou `Tab` fecham e devolvem o foco para onde você estava. Segurar o `Enter` não escolhe nada: só um `Enter` novo confirma. O menu fecha sozinho se você rolar o canvas, mudar o tamanho da janela ou levar o foco para outro lugar.

Se o sistema não conseguir abrir o navegador (por exemplo, sem um navegador padrão configurado), aparece um aviso no canto inferior direito: **Não foi possível abrir no navegador**, com o endereço e o botão **Copiar link**, para você colar no navegador que quiser. O aviso não tira o foco de onde você estava e fica até você copiar, fechar no **×** ou apertar `Esc` com o foco nele. O botão **Abrir esta página no navegador** da Página Web usa o mesmo aviso. Quando há mais de um aviso embaixo (este, o das CLIs de IA, o do Modo Performance), eles ficam empilhados, sem um cobrir o outro.

Se o app recusar um link, o menu diz por quê e oferece só **Copiar link**. O motivo pode ser, por exemplo:

- um tipo de endereço que o app não abre (como `file:`);
- caracteres invisíveis que disfarçam o destino (eles aparecem no menu com o código deles, como `⟨U+200B⟩`);
- usuário e senha no endereço.

No texto (notas, arquivos, chat), o link recusado vira texto comum, com o motivo na dica, e um botão pequeno ao lado (**Por que este link não abre**) abre o menu. Isso vale também para o link cujo endereço tem caracteres invisíveis: a dica e o menu mostram o endereço com cada invisível pelo código (`exa⟨U+200B⟩mple.com`), e nunca o endereço disfarçado. No terminal, a dica sobre um link recusado também traz o motivo. A barra de endereço da Página Web faz o mesmo: um endereço recusado mostra o motivo em vez de simplesmente não abrir, e o texto fica na barra para você corrigir.

Quando um agente pede para abrir uma página (`felixo browser open`), nada abre sozinho, a não ser que você tenha liberado esse agente em Configurações → Agentes. Um cartão aparece no alto do canvas com três informações:

- o endereço inteiro (se for longo, dá para rolar);
- de onde veio o pedido;
- o destino que o agente sugeriu.

Você escolhe **Abrir no navegador**, **Abrir como Página Web** ou **Recusar**, e o agente consegue consultar a resposta. Alguns detalhes do cartão:

- Os botões esperam meio segundo depois que um pedido novo aparece. Assim um duplo clique não decide o pedido seguinte sem você ler.
- Com vários pedidos na fila, **Recusar todos** limpa a fila de uma vez.
- Se o navegador não abrir, o cartão diz o motivo e o pedido continua esperando outra escolha.
- O cartão não pega o foco nem responde a teclas, para um `Enter` digitado no terminal não confirmar nada sem querer. Responder nele também não fecha a gaveta do terminal.
- Ele aparece no canvas. Com a tela do chat aberta, o pedido fica esperando até você voltar.
- Um pedido sem resposta por uma hora expira e sai do cartão, e o agente vê que ele expirou.

Quando um agente pede para **olhar** uma Página Web já aberta (`felixo browser capture` para uma captura de tela, `felixo browser read` para o texto visível e a lista de botões e links), outro cartão aparece na parte de baixo da tela. Ele mostra o endereço da página (sem o que vem depois do `?`), o perfil do bloco e o que o agente vai receber. Você escolhe **Permitir** ou **Recusar**, e a permissão vale para esse pedido só (**Sempre permitir** vale para os próximos do mesmo agente). O agente não clica, não digita e não recebe cookies, senhas nem o que você digitou nos campos. Se o bloco não está aberto no canvas, só dá para recusar. A captura fica numa pasta do app e some depois de um dia. Se a página mudar de endereço com o cartão na tela, o cartão passa a mostrar o novo. Com o canvas afastado, o conteúdo do bloco aproxima por um instante enquanto a captura é feita, para a imagem sair legível.

Quando um agente pede para **clicar ou digitar** (`felixo browser click` e `felixo browser type`), o cartão oferece **Permitir por 5 min**. Isso abre uma sessão curta só naquele bloco: durante ela o agente age sem perguntar de novo, e uma faixa por cima do rodapé da página avisa "Um agente pode clicar e digitar aqui por 4:30", com o botão **Encerrar agora** (a página não muda de tamanho, para o clique do agente continuar no mesmo lugar). Passados os 5 minutos, ele precisa pedir outra vez. Campos de senha e de pagamento (cartão, CVV e parecidos) nunca entram na sessão nem no **Sempre permitir**: a cada digitação neles o cartão pergunta de novo, e o texto digitado não aparece no cartão nem fica registrado, mesmo quando o pedido expira sem resposta. Um site em que você está logado segue a mesma regra de qualquer outro.

**Qualquer modelo controla o navegador interno.** Os comandos `felixo browser` são texto de terminal, então
funcionam com Claude, Codex, Gemini ou qualquer agente que rode comandos, sem MCP nem extensão. Ligue no
terminal do agente a skill **Controlar uma página web do canvas**: ela ensina o ciclo abrir, capturar, ler
(com os retângulos para achar a coordenada), clicar, digitar e conferir. `felixo browser logs <id-do-bloco>`
devolve as últimas 200 entradas de console, rede (método, endereço e status, sem corpo nem cabeçalhos),
navegações e falhas de carga do bloco (segredos redigidos, mesmo cartão de permissão do `read`; sem cookies
nem senhas). `felixo browser scroll <id> <dy>` rola a página e `felixo browser key <id> <tecla>` aperta Enter,
Tab, Escape, Backspace, setas, PageUp/PageDown, Home ou End, dentro da mesma sessão curta de 5 minutos;
Enter com o foco num campo de senha ou pagamento pede a sua confirmação.

**Log de rede completo.** `felixo browser network <id-do-bloco>` entrega ao agente, num arquivo, o
endereço, o método, o status, os cabeçalhos e o corpo das requisições recentes da página, com filtro por
`--url=<trecho>`, `--metodo=POST` e `--status=404` (ou `4xx`, ou `0` para as que falharam). Passa pelo
mesmo cartão de permissão. Cookies, `Authorization`, `Set-Cookie`, tokens e senhas saem como `[oculto]`;
o corpo só sai quando é JSON ou formulário, cortado em 20 mil caracteres. O que sobra ainda pode ter
dados da sua conta (nomes, e-mails, conteúdo), então permita só quando fizer sentido. O arquivo some
depois de um dia, o corpo das respostas não fica disponível depois que a página muda, e vêm no máximo as
50 requisições mais novas do filtro.

**Estrutura completa da página.** `felixo browser dom <id-do-bloco>` devolve todos os elementos da página
(tag, classes, atributos, texto, posição e estilos calculados, mais folhas de estilo e scripts) para o agente
estudar o front; guarda o JSON num arquivo e passa pelo mesmo cartão de permissão do `read`. Não traz valores
de campos, o código dos scripts da página nem atributos de campos de senha ou pagamento.

**Scripts de usuário nas páginas (Tampermonkey nativo).** O Tampermonkey de loja não roda dentro do app
(depende de uma API do Chrome que o Electron não tem), então o app tem o seu próprio gerenciador: todo bloco
Página Web recebe, quando o DOM fica pronto, os scripts instalados cujo `@match` case com o endereço. Um
agente propõe com `felixo browser script add "<nome>" --match=<padrão> --arquivo=<script.js>`; o pedido
aparece no painel de aprovações com o **código completo, o alcance e o mundo** (da página ou isolado), e só
instala se você aceitar. Fica instalado até ser removido (`felixo browser script list|remove|enable|disable`),
inclusive depois de reiniciar o app, e roda com a sessão que a página tiver, por isso o cartão diz "TODAS as
páginas web" quando o alcance é total. Dentro do script há `GM_addStyle` e `GM_log`; os isolados têm também
`GM_getValue` e `GM_setValue`. Com `// @run-at document-start` o script roda antes do código da página. Erros
aparecem em `felixo browser logs`. Em **Configurações → Navegador** você vê os instalados (alcance, mundo,
data e código), liga, desliga e remove sem terminal, e o bloco Página Web mostra uma faixa com os que rodaram
na página aberta. Limites: 50 scripts e 100 mil caracteres cada; sem `GM_xmlhttpRequest` nem `@require`.

O cartão cobre o pedido feito pelo app. Um agente que roda comandos no terminal continua podendo abrir o navegador por conta própria, com os comandos do sistema, como qualquer programa que você roda.

### Colar imagens em um agente

Cole com o atalho normal do sistema (`Ctrl+V`, ou `Cmd+V` no macOS) dentro do terminal do agente. Se houver uma imagem na área de transferência, o app a salva junto dos outros anexos e digita o caminho do arquivo na linha de entrada, seguido de um espaço, para você continuar escrevendo o pedido. Colar texto continua funcionando como antes.

Vale tanto para uma imagem copiada (captura de tela, "copiar imagem" no navegador) quanto para um arquivo de imagem copiado no gerenciador de arquivos. O app lê a área de transferência pelo próprio sistema operacional, então não é preciso instalar `xclip` ou `wl-paste` no Linux, e o atalho é o mesmo em todos os sistemas e para qualquer CLI de agente — que passa a receber sempre um caminho de arquivo, a única forma de imagem que um terminal consegue transportar.

### Pergunta rápida

Para uma dúvida que não precisa de terminal, clique em **Perguntar** na barra de cima ou aperte `Ctrl+Shift+Espaço` (`Cmd+Shift+Espaço` no macOS). Escreva e aperte Enter (`Shift+Enter` quebra linha). A resposta aparece enquanto é escrita; **Parar** interrompe.

- **Antes de usar**, escolha em **Configurações → Agentes** a CLI (Claude, Codex ou Gemini); modelo e esforço ficam nas opções avançadas. O atalho se troca em **Configurações → Atalhos**.
- **Módulo**: o nativo **Pergunta rápida** responde qualquer assunto, curto e em português. Um preset seu com o modo pergunta rápida aparece na mesma lista e usa a CLI e o modelo dele. Esse preset não abre como terminal.
- **Conta**: Login do sistema, cadeia automática ou uma conta fixa. Fica guardada separada da do chat.
- **Acesso**: a CLI roda com **acesso total** (sem pedir permissão), numa pasta de rascunho do app, nunca no seu projeto.
- **Rapidez**: a CLI fica aberta entre as perguntas da mesma conversa. A primeira resposta paga a partida do Claude, alguns segundos; as seguintes levaram 1,4 s quando medimos. **Nova** fecha a conversa e o processo.
- **Ações**: **Copiar** leva a conversa em Markdown; **Salvar como nota** cria uma nota no canvas; **Continuar como agente** abre o formulário do Agente com a conversa no contexto, para você escolher a pasta e abrir o terminal.
- **Recentes**: as últimas 10 conversas aparecem quando a caixa está vazia; clique para reabrir. Ao continuar, a CLI recebe o que já foi dito.
- **De qualquer app**: o atalho acima só vale com o Felixo em foco. Para chamar de fora, crie um atalho no próprio sistema que rode o app com o argumento `--pergunta`. Ele vem para a frente com a caixa aberta (se o chat estiver na tela, volta ao canvas). No Linux com Wayland, esse é o único caminho.

### Canvas em várias telas

Com mais de um monitor, o botão **Telas** (barra de cima, ao lado de Perguntar) abre o **mesmo canvas** em outra tela: uma janela por monitor, cada uma com a própria vista (posição e zoom). Os blocos são os mesmos; só o que cada tela enquadra é dela.

- **Abrir**: **Telas** lista os monitores (nome, tamanho, orientação e escala). **Abrir aqui** abre uma janela maximizada naquele monitor; **Fechar tela** a fecha. A janela principal é a tela 1; podem existir até 5 telas extras.
- **Cada tela navega sozinha**: arraste, dê zoom e use **Enquadrar** na barra no canto da tela. A vista (x, y e zoom) e o monitor ficam lembrados: ao reabrir o app, as telas voltam como estavam (no Wayland, só a vista).
- **Modo contínuo**: a chave no fim do painel **Telas** transforma as janelas num canvas só, como uma parede de vídeo. Cada uma mostra o pedaço que corresponde ao lugar dela nos monitores; arrastar o fundo ou dar zoom numa vale em todas, e um bloco arrastado para além da borda de uma tela aparece na vizinha, no mesmo zoom. Enquanto ele está ligado, encostar na borda não rola a vista, e **Enquadrar todos** usa a área das telas juntas, sem jogar blocos no vão que sobra quando elas têm tamanhos diferentes (com uma barra entre dois monitores, como um em cima do outro, usa o maior). Desligado, cada tela volta a navegar sozinha.
- **Levar um bloco para outra tela**: clique direito no bloco → **Mover para a próxima tela**, ou selecione e aperte `Ctrl+Alt+M` (`Cmd+Alt+M` no macOS), ou **Mover seleção** na barra da tela. O bloco vai para o centro da vista da janela seguinte (principal → tela 2 → … → principal). Um terminal que muda de tela continua sendo o mesmo processo, com o mesmo histórico.
- **Menu do bloco em qualquer tela**: o clique direito num bloco abre ali mesmo o menu da principal (cor, **Abrir em janela**, **Mover para a próxima tela**, **Tirar do grupo**).
- **Tela cheia por tela**: o botão **Tela cheia** na barra de cada tela vale só para ela, e as outras continuam como estão. No macOS é a tela cheia simples, sem criar um Space (por isso o botão verde da tela apenas maximiza); no Wayland, o sistema decide o monitor. No Windows o botão é **Maximizar** / **Restaurar**: a barra de tarefas continua visível.
- **Monitor desligado**: a tela dele fecha; nenhum bloco se perde, todos seguem no canvas, nas mesmas coordenadas e visíveis na janela principal. Ao ligar o monitor de novo, **Abrir aqui** devolve a tela com a vista que ela tinha. No Wayland a tela não fecha sozinha: o sistema a leva para um monitor que sobrou.
- **Página Web**: a parte viva só existe numa janela por vez. Nas telas extras ela aparece como uma moldura "aberta na janela principal".
- **Wayland (Linux)**: o app não escolhe o monitor da janela. Abra a tela e arraste a janela para o monitor desejado; ao reabrir o app, a vista volta, mas o sistema pode pôr a janela em outro monitor, e você a arrasta de novo. O modo contínuo também não existe no Wayland, porque o app não sabe onde fica cada monitor.
- **Cada tela tem a sua seleção**: selecionar um bloco numa tela não o seleciona nas outras, e `Delete`/`Backspace` apaga só o que está selecionado na janela em que você está.
- As perguntas e pedidos de escrita dos agentes continuam na janela principal.

### Ditado por voz

Aperte `Ctrl+Shift+M` (`Cmd+Shift+M` no macOS), fale e aperte de novo. O texto entra na linha de entrada do terminal aberto e **não é enviado sozinho**: você revisa e aperta Enter. Sem terminal aberto, o texto vai para a área de transferência e um aviso diz isso. Enquanto grava, o botão do microfone na barra de cima mostra um ponto vermelho e o tempo. O **X** ao lado descarta a gravação. Se algo falhar, a mensagem aparece logo abaixo do botão.

Em **Configurações → Voz** você escolhe o motor:

- **Nuvem:** qualquer API compatível com a da OpenAI, com a sua chave. A chave fica cifrada pelo sistema. No Linux, isso exige um keyring, como o GNOME Keyring ou o KWallet. Sem keyring, o app recusa guardar a chave em vez de gravá-la em texto puro. A nuvem cobra por minuto de áudio. Antes da primeira gravação, um balão mostra para onde o áudio vai, o modelo e o preço, e só grava depois de **Gravar**. O modelo padrão é o `gpt-transcribe`: na OpenAI ele custa US$ 0,0045 por minuto, pela tabela que o app traz (o balão mostra a data em que ela foi conferida), e uma gravação de no máximo 1 min 30 s sai por menos de 1 centavo de dólar. A OpenAI desliga o `whisper-1` e os `gpt-4o…transcribe` em 26/02/2027: quem tinha um deles salvo no endereço da OpenAI passa sozinho para o `gpt-transcribe`, e o balão pergunta de novo, com o preço novo. Em outro provedor, ponha em **Modelo** o nome que ele usa (o modelo salvo não é trocado) e o balão manda conferir o preço no painel dele. **Não perguntar de novo para este endereço e modelo** dispensa o balão. A seção **Custo** das configurações mostra a escolha e tem **Voltar a perguntar**.
- **Servidor local:** o áudio não sai do computador, não há chave e não há custo por minuto. O app não traz um motor embutido. Você roda o servidor de exemplo `app/scripts/servidor-transcricao-local.py`, que usa o faster-whisper, e aponta o endereço `http://127.0.0.1:8765/v1`. Instale numa venv com `pip install faster-whisper "av<16"` e rode `python servidor-transcricao-local.py --registro transcricoes.jsonl`. O modelo padrão é o **`small`**, usado quando o campo **Modelo** está em `gpt-transcribe` (o padrão do app) ou `whisper-1`; `base` ou `tiny` no campo trocam precisão por velocidade. Na primeira vez, o modelo é baixado (o `small` tem cerca de 480 MB); depois, tudo funciona sem internet.

Trocar o motor grava na hora. Endereço, modelo e idioma ficam em **Mostrar opções avançadas**, com um **Salvar** só para os três. O idioma é um seletor: **Automático** deixa a API detectar pela fala.

Quanto custa esperar, num notebook de 2 núcleos e 4 threads (i5-6200U), com voz humana em português em frases de 3 a 10 s:

| Modelo | Tempo por frase, máquina livre | Tempo por frase, no app, com o navegador e outros programas abertos | Palavras erradas |
| --- | --- | --- | --- |
| `small` | cerca de 7 s | 13 a 17 s | 13% |
| `base` | cerca de 2,5 s | 4,5 a 9 s | 22% (31% em vozes femininas) |
| `tiny` | cerca de 1,4 s | — | 31% |

Boa parte dos "erros" contados é só formatação, como "10 km" escrito "10 quilômetros" ou "nove e vinte e cinco" escrito "9h25". Os erros de verdade aparecem em nomes próprios e palavras raras. O tempo cresce bastante quando o computador está ocupado. Medido em 05/10/2026: com o `small`, a mesma frase de 7 s levou 8 s com a máquina livre e 15 s com o navegador tocando vídeo e outros programas abertos.

No Linux, o caminho inteiro foi conferido com um microfone virtual: gravação, texto no terminal, avisos, permissão negada, erros de endereço e de chave, e o microfone liberado ao parar, cancelar ou fechar o app. O ditado também foi conferido **sem internet**, no app instalado, com o servidor local. Microfone físico, Windows e macOS ainda não foram conferidos.

### Janelas de login da Página Web

Quando um site num bloco **Página Web** abre uma janela (o login do Google, da Microsoft ou da Apple, por exemplo), ela aparece como uma janela do sistema.

- **Confira o endereço:** a barra de título mostra o site em que ela está, antes do título da página, por exemplo "accounts.google.com — Fazer login". A página não consegue trocar essa parte. Se aparecer "http://" na frente, a conexão não é segura.
- **No máximo duas por bloco:** cada bloco abre até 2 janelas ao mesmo tempo, contando as que uma janela abre. Se o site tentar mais, a extra não abre e o bloco avisa. Fechar uma das janelas libera a vaga.
- **Remover o bloco fecha as janelas dele.**

### Downloads da Página Web

Quando um site num bloco **Página Web** baixa um arquivo:

- **Você escolhe onde salvar:** abre o diálogo de salvar do sistema, começando na pasta Downloads. Se você cancelar, nada é salvo.
- **Programas e scripts perguntam antes:** um arquivo que executa ou instala algo (`.exe`, `.msi`, `.bat`, `.ps1`, `.lnk`, `.dmg`, `.sh`, `.AppImage`…) abre antes uma pergunta, "Baixar um programa?", que diz de qual site ele veio. O botão em destaque é **Cancelar** (no macOS nenhum fica em destaque, e o Enter não baixa nada); para salvar, escolha **Baixar mesmo assim**.
- **Exportações continuam funcionando:** um arquivo que o próprio site monta (uma planilha exportada, por exemplo) segue o mesmo caminho. A exportação de conversas do chat também.
- **Registro:** o QA Logger guarda de qual site veio, o nome, o tamanho e o resultado de cada download, nunca o endereço completo.

### Permissões dos sites na Página Web

Um site aberto num bloco **Página Web** não usa nada sensível sem a sua resposta: microfone, câmera, localização, notificações, área de transferência (ler ou escrever), captura da tela, tela cheia e as demais permissões do navegador.

- **A pergunta:** quando o site pede, aparece uma faixa no topo do próprio bloco, por exemplo "meet.exemplo.com quer usar o microfone e usar a câmera.", com **Permitir** e **Negar**. A faixa não tira o foco de onde você está nem trava o app. Se você não responder, o site fica sem a permissão; navegar para outra página ou fechar o bloco conta como negar. Um pedido feito por uma janela que a página abriu (um login, por exemplo) aparece no bloco de onde ela veio.
- **A memória:** a resposta vale para aquele site naquele perfil do navegador, até você revogar. **Negar** também fica lembrado: o site não pergunta de novo. Outro perfil pergunta por conta própria.
- **Revogar:** no menu do perfil, no cabeçalho do bloco, em **Permissões dos sites neste perfil** (revoga tudo do site), ou em **Configurações → Navegador**, uma permissão por vez. Depois de revogar, o site volta a perguntar. Excluir um perfil apaga as respostas dele junto com os logins.
- **O app em si:** o ditado e a área de transferência do próprio Felixo não passam por essa pergunta.

Um site pode mostrar "bloqueado" antes de perguntar (por exemplo, "notificações bloqueadas"): sem resposta sua, o navegador interno informa a permissão como negada, e alguns sites só pedem quando você clica em algo que precisa dela.

### Gerar uma imagem no canvas

Na seção **Criar** da barra lateral, **Gerar imagem** (logo abaixo de **Abrir imagem**) abre um painel com dois campos:

1. **Descrição da imagem**, obrigatória, com até 4.000 caracteres.
2. **Modelo de imagem**, escolhido no catálogo público do OpenRouter (tem busca).

Depois, clique em **Gerar** ou use Ctrl/Cmd+Enter. Quem gera é o Openia, com a chave do OpenRouter configurada nele. O Felixo não lê essa chave, e cada geração consome créditos da sua conta. Por isso, na primeira vez nenhum modelo vem escolhido; depois, o último escolhido é lembrado.

Abaixo do modelo, o painel mostra quanto ele cobra, segundo o próprio OpenRouter. Alguns modelos cobram por imagem, com uma faixa conforme a resolução: o FLUX 3 Image vai de US$ 0,04 a US$ 0,61. Outros cobram por token de imagem, e aí o total só se sabe depois: o GPT Image 1 Mini custa US$ 8,00 por milhão de tokens. Nada é cobrado sem você confirmar. O primeiro **Gerar** de cada modelo mostra o preço e pede **Confirmar e gerar**. Marque **Não perguntar de novo para este modelo** se usa muito. **Voltar a perguntar**, ao lado do preço, desfaz a escolha.

Enquanto gera, o painel mostra o tempo decorrido, e **Cancelar** interrompe o pedido. Esc ou um clique fora fecham o painel sem interromper a geração. A imagem pronta entra no canvas como um bloco de imagem temporário; **Remover temporário** apaga o bloco e o arquivo. Se faltar a chave, o crédito acabar, o modelo sair do catálogo, o provedor do modelo estiver fora do ar ou a rede cair, o painel diz qual foi o problema. Para imagem, o OpenRouter exige um saldo mínimo na conta (US$ 1,00 em 09/10/2026): abaixo disso, o painel pede para adicionar créditos. É preciso ter o Openia 0.2.0 ou mais novo, com a chave configurada. Se o Openia for antigo, o painel avisa e mostra **Atualizar o Openia**; a atualização instala a versão nova a partir do GitHub do Openia, só para o seu usuário, depois de você confirmar.

### Notificações dos agentes

**Estado dos agentes.** O selo do cartão (trabalhando, aguardando, aguardando aprovação, aguardando resposta quando o agente fez uma pergunta, precisa de login) vem, sempre que possível, do próprio agente: o Claude Code (2.1.295 ou mais novo) anuncia sozinho o que está fazendo, e o app só olha a tela quando ele não anuncia. No Windows o aviso chega nos terminais abertos como Claude; o `claude` digitado dentro de um terminal comum continua lido pela tela. Quando o agente cancela por você, o cartão volta a "aguardando" sem avisar "terminou". O assunto atual da conversa (o título que o Claude e o Codex mandam) aparece ao lado do nome da pasta no cartão, no cabeçalho do terminal na gaveta e sob o nome do agente na lista Elementos; a lista e a gaveta também dizem por que ele parou. Uma barra fina mostra o progresso quando o agente informa. O Codex e o Gemini continuam com o estado lido da tela.

O botão **Notificações** registra, enquanto o app estiver aberto, agentes que terminaram um trabalho, encerraram a sessão ou estão aguardando aprovação/resposta. Quando há itens, ele recebe borda vermelha e um contador externo, sem cobrir o ícone ou o texto. O painel abre ao lado do botão com animação; cada item mostra o agente e a última mensagem útil do terminal. Clique nele para abrir o terminal e remover o aviso. O histórico é limpo ao fechar o app.
Quando uma nova notificação surgir, o app reproduz um alerta sonoro curto; notificações já existentes ao iniciar não repetem o som.
Cada terminal avisa uma vez: enquanto você não vê o aviso, as trocas de estado seguintes do mesmo pedido não tocam de novo. Um pedido novo ao agente volta a avisar, e abrir o terminal enquanto ele ainda trabalha não silencia o aviso seguinte.

#### Aviso pelo sistema operacional

No painel de Notificações, o interruptor **Avisar pelo sistema com o app fora de foco** vem **desligado**. Ligado, quando um agente novo pede resposta ou falha com o app minimizado ou atrás de outra janela:

- aparece uma notificação do sistema com a categoria e o nome do bloco (nunca texto da saída do terminal, porque ela pode aparecer na tela bloqueada);
- no Windows e no Linux o ícone pisca na barra de tarefas até o app ganhar foco; no macOS o Dock salta e mostra o número de não lidas;
- vários agentes no mesmo segundo viram um aviso só ("5 agentes precisam de você");
- clicar na notificação traz o app para a frente e abre o agente.

Abaixo do interruptor, uma chave por categoria escolhe quem avisa. **Precisa de resposta** e **Falhou** vêm ligadas; **Terminou** vem desligada. Ligada, ela só avisa quando o agente trabalhou pelo menos o tempo do campo logo abaixo (60 segundos de início; 0 avisa sempre), para respostas rápidas não virarem notificação; um pedido de aprovação no meio não recomeça a contagem. Com o app em foco nada disso acontece.

Limites conhecidos: no Windows a notificação só é garantida no app instalado (em `npm run dev` pode não aparecer) e, com o **Não incomodar** ligado, vai direto para a central de notificações, sem aparecer na tela, e o clique nesse aviso não abre o agente; no macOS, enquanto o app não for assinado, o sistema recusa a notificação e sobra o Dock (salto e número); no Linux depende do servidor de notificações do ambiente e, no Wayland, o GNOME mostra o aviso mas não destaca o ícone.

### Conectar agentes

Ao arrastar uma conexão entre dois blocos de agentes, ambos recebem uma instrução de colaboração. Se usam o mesmo diretório de trabalho, o app informa que atuam no mesmo projeto; caso usem diretórios diferentes, a conexão declara que os contextos são relacionados. A conexão não copia conversas entre terminais: use arquivos `.md` e notas do canvas para coordenar decisões, progresso e bloqueios.

### Um agente esperar e mandar texto a outro

Um agente pode coordenar outros terminais pelo comando `felixo`, sem você copiar e colar entre blocos:

- **Esperar:** `felixo canvas esperar <id> --ate=ocioso` (o outro imprimiu algo e está em silêncio há 30 s), `--ate=saiu` (o processo terminou) ou `--ate=texto:<regex>` (apareceu na tela). É só observação, então não pede confirmação. Silêncio não prova que o trabalho acabou.
- **Enviar:** `felixo canvas enviar <id> "<texto>"` só registra um pedido. Ele aparece nas **aprovações pendentes**, no alto do canvas, e em **Ferramentas → Operação → Pedidos de escrita**, com quem pede, o terminal de destino e o texto inteiro. Nada é digitado antes do seu **Aceitar e enviar**; aceito, o texto é colado no destino, com um único Enter, e o bloco mostra “Enviado pelo agente …” como última inserção. **Recusar** não digita nada. Se você liberou esse agente para digitar em outros terminais, o texto segue sem perguntar.

O envio aceita só texto e quebra de linha (até 20 mil caracteres; acima de 2 mil o destino recebe um artefato de contexto), tem limite de 10 envios por hora entre dois blocos e corta agentes respondendo um ao outro sem parar. Cada envio aceito é um prompt a mais no destino e gasta cota como qualquer outro. Os agentes aprendem os dois comandos pela skill **Esperar e enviar a outro terminal**.

**Mensagens nativas do Claude Code.** Os agentes Claude também conseguem se enxergar e trocar mensagens por fora do canvas (`/list-agents`, Claude Code 2.1.224 ou mais novo no Linux e no macOS, 2.1.234 no Windows). O app não muda esse comportamento: quem decide é o Claude Code, que nunca trata uma mensagem recebida como o seu consentimento. Para aprovar antes ou bloquear, use `/config` → **Messages from your other sessions**, ou `"crossSessionInbound": "hold"` (segura) e `"refuse"` (descarta) no `settings.json` do Claude ([documentação](https://code.claude.com/docs/en/cross-session-messaging)). Sem essa configuração, o Claude Code entrega a mensagem direto quando as duas sessões têm o mesmo tipo de permissão (as duas com acesso total, ou nenhuma) e só segura para aprovação quando uma tem acesso total e a outra não.

### Ferramentas do canvas

A seção **Ferramentas** da barra lateral do canvas (fechada por padrão; clique no título para abrir) reúne painéis que flutuam sobre o quadro sem escondê-lo, em três grupos:

- **Workspace:** Projetos, Notas, Modelos, Prompts, Skills e Source Control;
- **Operação:** Fetch All, Tarefas Notion, Limites e uso, Orquestrador, QA Logger, Pedidos de escrita e Presets de agente;
- **Transferência:** Exportar canvas, Exportar com a saída dos terminais e Importar canvas.

Em **Presets de agente**, **Abrir agente** inicia um agente com a receita. Na edição, a seção **Abertura: prompts, entradas e exigências** define o que o preset entrega e pergunta:

- **Prompts do catálogo**: chegam ao agente como arquivo de contexto, com o texto que você tiver editado. O arquivo exportado leva só o identificador, nunca o texto. Ao **Exportar**, a tela diz quais prompts seus (ou de fábrica que você editou) mandar junto, como `.md`, pelo painel **Prompts**. Ao **Importar**, ela avisa se falta algum; o agente abre sem o que faltar.
- **Entradas**: o app pergunta antes de abrir. A marcada como **primeiro pedido** é enviada ao agente assim que ele abre, uma vez só: reiniciar o terminal ou o app não a repete, e o contexto do preset continua valendo. No bloco de conversa da API ele não sai sozinho (a chave é cobrada por token): aparece escrito na caixa de mensagem, e **Enter** envia.
- **Ferramentas exigidas**: se faltar programa ou MCP, o agente não abre e a tela diz o que instalar ou cadastrar.
- **Máximo de subagentes** é uma instrução ao agente, não uma trava. **Permissões mínimas** mantém o Yolo desligado.
- **Parar nas ações de risco** (só Claude, nasce desligada): o agente trabalha sozinho e espera o seu sim, sem prazo, antes de enviar ou publicar código, mandar mensagem, apagar, gastar ou mudar DNS, mesmo com acesso total. O pedido aparece no terminal dele, não no painel de Aprovações. Reiniciar, retomar e passar o trabalho a outro agente mantêm a proteção. Se o app não conseguir ligá-la (outra CLI, ou um `--settings` no próprio comando), o agente não abre. A pergunta rápida também recusa o preset. Vale para as próximas aberturas; blocos já abertos não mudam.

  A lista casa o texto do comando (`git push`, `gh pr merge`, `npm publish`, `deploy`, `rm`, `Remove-Item`…) e o nome das ferramentas MCP (enviar, publicar, apagar, comprar, gerar, rastrear e acompanhar com o Firecrawl, mudar DNS). **Não é uma trava de segurança**: um script, `bash -c`, o caminho completo do programa, o navegador ou outro agente que este peça para abrir passam sem a pergunta.

Um preset importado de arquivo **nunca chega com o Yolo ligado**: o arquivo pode ter vindo de outra pessoa. Se ele pedia acesso total, a tela avisa; para ligar, use **Editar**. A conta do GitHub, a pasta padrão e as [pastas liberadas](#pastas-do-agente) também não vêm do arquivo. A lista mostra **Yolo** nos seus presets que abrem com acesso total, inclusive nos que você importou antes desta proteção: confira-os.

Escolher uma ferramenta abre o painel correspondente. **Buscar**, **Notificações**, **Ajuda** e **Configurações** não ficam nessa seção: são botões da faixa de ícones à esquerda da barra, onde também estão **Chat** e um atalho para **Projetos**. Se as configurações de **Agente** ou **Notificações** também estiverem abertas, elas se deslocam para a coluna seguinte para não cobrir as opções de Ferramentas. A barra pode ser recolhida; nesse estado, a faixa de ícones continua visível, com as notificações e o botão **Expandir sidebar**.

- **Tarefas Notion** abre como bloco do canvas, com a tabela da database escolhida. A primeira aba, **Painel**, mostra um cartão por repositório: nome, barra de progresso, quantas faltam fazer e o total. O agrupamento usa a coluna de escolha cujo nome lembra "Repositório" (ou "Projeto"). Quando as tarefas têm uma coluna de ligação para uma database de repositórios, o cartão também mostra o link e etiquetas como a linguagem. A ligação reconhece títulos no formato `dono/repositório`. Depois do Painel vêm as abas **Para fazer** (tudo que ainda não foi concluído, em qualquer etapa), **Concluídas** e **Todas**, cada uma com a quantidade, e a lista **Visões salvas**, com as visualizações que você criou (com busca quando são muitas). Com uma visão aberta, as três abas contam só as tarefas dela, e clicar numa aba não sai da visão; **Todas as tarefas**, no começo da lista, sai. Uma linha acima da busca resume de onde são os números, quantas faltam e quanto está pronto. Concluída é a tarefa cuja etapa está no grupo final do status do Notion (por exemplo Concluída, Adiada e Agendada), como no próprio Notion. Abaixo ficam a busca, o seletor de **etapa** (a coluna de estado, com a cor e a ordem do Notion: Urgente, Delegar etc.) e o seletor de repositório (**Todos os repositórios**); os três filtram na tela, valem para todas as abas e mudam os números delas. Os dois seletores ficam gravados por database, e **Limpar filtros** aparece quando nada sobra. O botão **Uma por repositório** (ícone de camadas, ao lado de **Nova visualização**) cria de uma vez uma visão salva para cada repositório com tarefas, só com as dele (e uma **Sem Repositório**, quando houver tarefa sem repositório), com as que faltam fazer, ou todas se você estiver em **Todas**; ele pede confirmação, não repete quem já tem a sua aba e só aparece quando a coluna do Painel é de escolha. Clicar num cartão do Painel abre a tabela já com aquele repositório escolhido e sem etapa nem busca, para o total ser o mesmo do cartão. Quando o repositório também está nos seus projetos do AI Core, o cartão mostra a pasta local e o botão **Abrir pasta**, que a abre no gerenciador de arquivos do computador; cadastrar ou remover a pasta com o Painel aberto atualiza o cartão na hora. A busca, no Painel, filtra os cartões pelo nome. Em **Configurar painel** dá para trocar a coluna de agrupamento (escolha, múltipla escolha, status ou ligação), a ligação de onde vêm os detalhes e as etiquetas, e mostrar também os repositórios que ainda não têm tarefas. Cada bloco lembra a conexão, a database e essas escolhas, e reabre no Painel se ele era a aba aberta. O botão de relógio desliga a sincronização automática (a cada minuto), e o bloco continua desligado ao reabrir o app. A barra só chega a 100% quando todas as tarefas do cartão estão concluídas. Sair da vista e voltar (andar pelo canvas, abrir o Chat ou outra ferramenta) não recarrega o bloco: a lista, a busca, a aba, a tarefa aberta, a rolagem e a edição pela metade continuam como estavam. Se já passou um minuto, a lista se atualiza por trás, sem sumir. As tarefas sem a coluna preenchida ficam juntas no cartão **Sem <coluna>**, sempre no fim. A lista e o Painel usam a database inteira: a primeira carga de uma database grande leva cerca de um minuto, as seguintes mostram na hora o que está salvo no computador e revalidam por trás. Acima de 2.000 linhas a atualização automática passa a cada 10 minutos (o botão de sincronizar atualiza na hora). Concluir, editar ou excluir uma tarefa atualiza só a linha dela, e o aviso de confirmação aparece no rodapé do bloco, sem empurrar a tabela.
  - **Exportar** (ícone de baixar, ao lado do seletor de colunas) salva a tabela em **CSV**, **Markdown** ou **Excel**. O arquivo tem o que a aba aberta mostra, com a etapa, o repositório, a busca, a ordem e as colunas escolhidas: todas as linhas do recorte, também as que ainda estão atrás de **Mostrar mais**. O nome sugerido é o da visão salva ou da database, com a data de hoje. No Excel, a primeira linha fica fixa e em negrito, as propriedades de número entram como número e um texto começado em `=` continua texto; uma célula com mais de 32.767 caracteres (o teto do Excel) é cortada, e o aviso diz quantas foram. O CSV segue o padrão (vírgula, UTF-8) sem alterar o texto: se abrir o CSV no Excel, um texto começado em `=` pode ser lido como fórmula, então para o Excel prefira o formato Excel. O botão não existe na aba **Painel** e fica apagado quando não há linhas.
- **Notas** tem duas seções: **Notas no canvas** lista os blocos de nota do quadro — clicar num item centraliza e seleciona o bloco, e "Nova nota" cria um bloco direto no canvas (é também onde nascem os desenhos e o [Diagrama](GUIA-CANVAS.md)); **Notas salvas** são as notas persistidas, editáveis ali mesmo e também legíveis pelo modo de chat legado.
- **Source Control** é o versionamento no desenho do GitHub Desktop. No alto, escolha um projeto cadastrado ou use **Abrir pasta** (uma pasta sem Git ganha o botão **Criar repositório**, com confirmação), troque ou crie a branch e use o botão do remoto, que vira **Publicar branch**, **Puxar**, **Enviar** ou **Buscar** conforme o que falta (↑ para enviar, ↓ para puxar).
  - **Alterações:** cada arquivo tem uma caixa que diz se entra no commit; clique no nome para ver o diff ao lado, ou descarte o que mudou nele (com confirmação; um arquivo novo vai para a lixeira). Escreva o título, a descrição se quiser, e clique em **Commit em <branch>**.
  - **Histórico:** escolha um commit para ver a descrição, os arquivos dele e o diff de cada um. Os ainda não enviados vêm marcados.
  - O botão no canto abre o explorador do repositório. Resolver conflito de merge continua no terminal: com arquivo em conflito, o commit fica travado.
  - **Clonar repositório** (aqui e no painel Projetos) abre o mesmo diálogo: escolha um repositório da sua conta do GitHub (ou de um projeto que o app já conhece), ou cole um endereço `https://`, `ssh://` ou `git@host:caminho`; escolha a pasta de destino, confira o caminho que será criado e clique em **Clonar**. No fim ele abre no Source Control e entra nos seus projetos. A lista da conta usa o GitHub CLI (`gh`); sem ele, colar o endereço continua valendo. Uma pasta que já tem conteúdo não é sobrescrita.
- **Prompts** e **Skills** **digitam** o texto no terminal aberto, **sem Enter**: ele fica na linha de entrada do agente para você revisar, completar e enviar. Só `/resume` e a passagem de responsabilidade são enviados sozinhos. O terminal aberto é o da gaveta, que precisa estar fixada (**Fixar terminal**, no menu **⋯** do cabeçalho) para continuar aberta enquanto você usa o painel, porque um clique fora dela a fecha (abrir ou recolher a barra lateral e a lista **Elementos** não conta). Sem terminal aberto, o texto vai para a área de transferência. Cada uso mostra o resultado embaixo do item:
  - **Digitado no terminal aberto. Revise e aperte Enter para enviar.**;
  - a mesma coisa com **direto no texto**, quando o arquivo temporário do contexto falhou (o cartão do bloco mostra o aviso);
  - **copiado para a área de transferência**;
  - ou **O terminal não confirmou o recebimento**, que fica na tela até você tentar de novo.

  Marcar vários prompts e usar **Enviar conjunto** digita os textos juntos, na ordem do catálogo; a contagem só inclui prompts com texto. O cartão do bloco mostra o nome do prompt (ou da lista combinada, da skill ou do arquivo do canvas) também quando você completa o pedido antes de apertar Enter; Ctrl+C, Ctrl+U ou apagar o texto tiram esse nome, e o que você enviar depois aparece como o próprio texto. Um prompt sem nome aparece como **Prompt do catálogo**.

  **Gerar prompt.** O botão **Gerar prompt**, ao lado de **Novo prompt**, abre o gerador no topo do painel: escreva o **objetivo** (obrigatório), o **contexto** e o **formato de saída** e, nos campos recolhidos, as **restrições** e o **critério de aceite**. O app monta o prompt neste computador, sem IA e sem rede, com uma seção por campo preenchido, e mostra a prévia, que você pode editar antes de usar. **Copiar** põe o texto exato da prévia na área de transferência; **Enviar ao agente** digita no terminal aberto, sem apertar Enter (sem terminal aberto, copia e avisa), como o **Inserir** do catálogo; **Salvar no catálogo** cria um prompt personalizado com o nome e o tópico escolhidos. Um prompt salvo pelo gerador ganha **Editar no gerador** na lista, que reabre os campos para ajustar; salvar de novo atualiza o mesmo prompt. O texto só sai do gerador quando você copia, envia ou salva.

  **A seleção fica guardada.** Os prompts marcados continuam marcados ao fechar e abrir o painel, e também ao reabrir o app. **Desmarcar todos** limpa a seleção.

  **Exportar e importar prompts como `.md`.** **Exportar** (no topo do painel Prompts) salva os prompts marcados, ou o catálogo inteiro se nenhum estiver marcado: um prompt abre o "Salvar como"; vários pedem uma pasta e geram um arquivo por prompt, sem nunca sobrescrever um arquivo que já esteja lá. Nada é exportado sozinho, porque um prompt pode ter dado pessoal (IDs, nomes). Cada arquivo começa com um cabeçalho (`id`, `name`, `scope`, `description`, `updatedAt`, `origem`) entre `---`, seguido do texto do prompt exatamente como está; dá para editá-lo em qualquer editor. Um prompt salvo pelo gerador leva também a linha `gerador:`, com os campos de origem: importado em outro computador ou perfil, ele continua com **Editar no gerador**. Sem essa linha, ou se ela estiver inválida, o arquivo importa normalmente, sem os campos (ao sobrescrever um prompt que já os tem, eles ficam). **Importar .md** (arquivos) e **Importar pasta** (todos os `.md` dela) mostram uma **prévia sem gravar nada**: cada arquivo aparece como novo, já existente com mudanças, já existente igual ou inválido (tópico que não existe, texto vazio, `id` repetido), e você escolhe **Criar**, **Sobrescrever**, **Manter os dois** ou **Pular** antes de confirmar. O `id` do cabeçalho é o que liga o arquivo ao prompt: importar um arquivo editado atualiza o mesmo prompt, sem duplicar, e o histórico de inserções continua apontando para ele (não mude o `id` à mão). Sem `id`, o arquivo vira um prompt novo; sem cabeçalho nenhum, o arquivo inteiro é o texto e o nome vem do arquivo. O texto do prompt é guardado sem espaços e linhas em branco nas pontas.
- **Skills** lista, em **Skills do sistema**, as skills que todo agente novo recebe. O ícone de olho cortado ao lado de **Ativar** ("Não enviar aos agentes") tira uma skill dessa lista. O recolhível **Ocultas (N)**, logo abaixo, mostra as que foram tiradas, e o X de cada uma a devolve. A escolha vale para os próximos agentes, sem reiniciar o app, e continua valendo nas próximas sessões. Uma skill oculta também sai dos presets que a citam. As skills de documentos da Anthropic (DOCX, PPTX, XLSX e PDF) vão só para o Claude; quando a conta claude.ai do terminal já as tem sincronizadas, o agente usa as da conta e a do catálogo não é repetida na lista dele.
- **Fetch All** mostra primeiro o escopo efetivo, as raízes configuradas, o motivo da escolha e o custo esperado. As pastas-raiz se escolhem no próprio cartão **Escopo da varredura**: **Adicionar pasta** abre o seletor do sistema (dá para escolher uma ou várias pastas), e o X ao lado de cada raiz a tira da lista. Cada linha mostra o nome da pasta e o caminho completo. Não é preciso editar `fetch-all-settings.json` à mão. Prefira escolher as pastas onde ficam os seus repositórios, porque varrer os discos inteiros é bem mais caro, sobretudo numa máquina modesta. Com pelo menos uma raiz, a varredura fica só nelas e não pede confirmação. Quando nenhuma foi configurada, os discos locais aparecem apenas como alternativa ("Ou varra todos os discos locais") e a interface exige uma confirmação explícita antes de iniciar uma varredura ampla. Sem essa confirmação, nenhuma varredura recursiva começa — em particular, a configuração vazia nunca dispara `/` silenciosamente. Pull (sempre `--ff-only`), push e o commit automático dos repositórios cuja única pendência é commitar acontecem num segundo passo, depois de você revisar o plano e confirmar — e o estado de cada repositório é conferido de novo imediatamente antes de qualquer escrita. Cada passada gera um relatório em Markdown na pasta de relatórios do app. Quantos repositórios são analisados ao mesmo tempo o app calcula pelo processador (2 por CPU lógica, de 2 a 8); não há o que configurar. A varredura **rápida** reaproveita a lista da última varredura completa somente se raízes, exclusões, ignorados, montagens e discos detectados forem os mesmos (é mais rápida, mas não encontra repositórios novos), e o ícone ao lado de um repositório passa a **ignorar** aquela pasta nas próximas varreduras — a lista de ignoradas fica no rodapé do painel.
- Se uma execução confirmada falhar, o painel mostra o diagnóstico, mantém o pedido pendente e preserva o plano para uma nova revisão; o pedido só sai da fila depois que `resultado.ok` confirma a execução.

No Windows, o Fetch All considera as unidades locais fixas e removíveis que
respondem como diretórios; unidades de rede ficam fora. No macOS, volumes
virtuais, `/System/Volumes` e pastas `Library/CloudStorage` ficam fora para
evitar varredura duplicada ou I/O de rede desnecessário.

Agentes abertos pelo canvas também podem consultar essa ferramenta pelo terminal:
`felixo fetch-all varrer`, `estado` e `ver-pedido` apenas informam; `varrer` usa
as raízes configuradas e, sem elas, exige `--todos-discos` para confirmar a
varredura ampla; para pedir
uma sincronização, usam `felixo fetch-all pedir-execucao` (ou `--com-commit`).
O pedido aparece no painel **Fetch All**, mas nunca executa pull, push ou commit
sozinho: você primeiro faz uma varredura, revisa o plano atual e confirma a
aplicação na tela. O comando usa o mesmo perfil de dados do app, inclusive no
macOS e no Windows, para que o pedido chegue ao painel correto.

### Navegação no canvas

- **Atalhos e gestos nos próprios controles:** o campo de busca do topo mostra a
  tecla (`Ctrl+K`, `⌘K` no macOS). Os outros aparecem na dica, com o ponteiro
  parado sobre o controle: **Buscar** e **Notificações** (`Alt+N`) na faixa de
  ícones; o número **#N** do cartão (`Alt+número`); **Selecionar** (Shift+clique);
  **Grupo** (arrastar um bloco para dentro da moldura); a alça no cabeçalho de um
  bloco (clique direito); **Abrir em janela** e **Mover para a próxima tela** no menu
  do bloco; o título **Elementos** (`Shift+↑/↓` e `Shift+Enter`); o X da gaveta
  (`Esc`); e as bordas de redimensionar (setas e `Home`). No menu **⋯** do terminal
  estão escritos `Ctrl/⌘+A`, `Shift+Enter`, `Ctrl/⌘+C` e `Ctrl/⌘+V`; no menu **⋯**
  da gaveta dividida, o arrasto do cabeçalho e a tecla de mudar o foco
  (`Alt+Shift+setas` de fábrica).
- **Buscar um bloco:** `Ctrl+K` (`Cmd+K` no macOS), também com o foco num terminal,
  o campo **Buscar blocos no canvas…** da barra do topo ou o botão de lupa **Buscar**
  da faixa de ícones abrem o painel **Pesquisar**, com o cursor no campo. Ele procura
  no título do bloco, no nome do arquivo, no texto da nota e no comando do terminal;
  clicar num resultado leva a vista até o bloco e o seleciona. É só busca: não
  executa comandos. Com o painel já aberto ou recolhido, o `Ctrl+K` e o campo do
  topo expandem o painel e voltam ao campo, com o termo anterior selecionado. A
  partir de 3 letras, o painel também procura no que os terminais escreveram (ver
  [Buscar texto no terminal](#buscar-texto-no-terminal)).
- **Detalhes do terminal e ferramentas:** os dois abrem no mesmo lugar. Abrir uma ferramenta (a Busca, as Notificações etc.) fecha os detalhes; nada se perde, e eles voltam pelo botão **Ver detalhes do terminal** do bloco. Com a ferramenta já aberta, os detalhes aparecem por cima dela. Para ver os dois ao mesmo tempo, leve a ferramenta para uma janela própria.
- **Selecionar / Mover tela:** o botão da barra (ou a tecla `Q`, com o canvas em foco) alterna entre arrastar uma caixa de seleção e arrastar a tela. Dentro do conteúdo de um bloco (nota, terminal, arquivo), o arrasto não move a tela — interaja normalmente com o bloco.
- **Scroll:** a roda do mouse sobre o conteúdo de um bloco rola o conteúdo; sobre o fundo do canvas, controla o zoom.
- **Ver tudo:** enquadra todos os blocos na tela de uma vez.
- **Remover o que está selecionado:** clique numa conexão ou no cabeçalho de um bloco (Shift+clique ou a caixa de seleção para vários). A barra de status do rodapé diz o que está selecionado ("1 conexão selecionada", "N blocos selecionados" ou "N itens selecionados") e mostra o botão **Remover [Delete]**. O botão faz o mesmo que as teclas Delete e Backspace: remover blocos leva junto as conexões ligadas a eles, e não há confirmação nem desfazer. Com o canvas travado (cadeado na pílula de zoom), ele, o **X** dos blocos e a lixeira do grupo ficam desativados, e a dica diz para destravar. Com a gaveta do terminal aberta ou a janela estreita, a barra mostra menos texto (some primeiro o nome do canvas e a tecla, depois a frase da seleção e as contagens, por fim o rótulo do botão), mas o botão **Remover** continua nela.
- **Largura da gaveta do terminal:** arraste o grip da borda esquerda da gaveta. Dois cliques nele (ou **Home**, com o foco nele) voltam à largura padrão; as setas ajustam pelo teclado, e com Shift o passo é maior.
- **Cabeçalho do terminal e o menu ⋯:** à vista ficam o nome do agente, o estado (trabalhando, aguardando, aguardando aprovação, encerrado) e, no máximo, quatro botões: dividir (**+**), **Maximizar terminal**, o menu **⋯** e fechar. O **⋯** reúne o resto, com nome e atalho: em **Janela**, abrir em outra janela, picture-in-picture, fixar e recolher; em **Sessão**, copiar a seleção ou a tela, Histórico arquivado, passar responsabilidade e reiniciar; em **Visualização**, tela cheia, zoom do painel e ver o arquivo renderizado. O que está ligado aparece com ✓, e o que não vale no momento aparece apagado com o motivo. Setas, Home e End andam pelo menu, Esc fecha, e a digitação volta ao terminal. Quando precisa de atenção, a saída aparece no próprio cabeçalho: **Trazer o terminal de volta**, **Sair da tela cheia** e **Voltar do zoom do painel**. Quando o agente encerra (ou não chega a abrir), o painel continua aberto, com o texto final à vista, e mostra **Este terminal encerrou.** com o botão **Reiniciar**.
- **Arrastar um agente da lista:** segure o nome na lista **Elementos** e solte na gaveta. Na borda de um painel, divide a tela para aquele lado; no meio, ocupa o lugar dele. Com a gaveta fechada, solte num espaço vazio do canvas para abri-la. Vale para os outros blocos também, menos grupos.
- **Mesa de trabalho (mosaico, até 8 painéis):** o **+** no cabeçalho de cada painel lista os blocos do canvas que ainda não estão na gaveta (agentes, notas, arquivos, Página Web, tarefas do Notion, desenhos e os demais, menos grupos), além de **Painel vazio**, que reserva um espaço com o seu próprio **+**. Um bloco fica num lugar por vez: enquanto está na mesa, o cartão no canvas diz **Na mesa**, e fechar o painel devolve o conteúdo ao cartão, como estava (a Página Web não recarrega). Excluir um bloco que está na mesa deixa o painel vazio. No **+**, o escolhido **divide aquele painel ao meio**, pelo lado mais comprido, como nos gerenciadores de janela do Linux (i3, bspwm). O botão **Abrir ao lado**, no cabeçalho do cartão, faz o mesmo ao lado do painel em foco, assim como **Ctrl+clique** (Cmd+clique no macOS) no cartão, no **Expandir** ou na linha do painel Elementos; o clique comum troca só o painel em foco. Os painéis sempre cobrem a gaveta inteira, sem espaço vazio. **Arraste a faixa entre dois painéis** para redimensionar (pelo teclado: foque a faixa e use as setas, Shift para passo maior, Home para dividir ao meio; dois cliques também dividem ao meio); nenhum painel fica abaixo de 240×120 px. O menu **⋯** da barra da gaveta traz arranjos prontos (**colunas**, **linhas** e **grade**, em que a última linha estica os que sobram), fixar, recolher e **Tela cheia**, que faz o mosaico cobrir a janela inteira do app (Esc volta). Se algum painel ficaria estreito demais, eles **empilham** e a barra avisa; **Maximizar terminal** ou a tela cheia dão a largura. Clicar num painel, ou **Alt+Shift+setas** (o vizinho é o que está daquele lado), passa o foco: o texto digitado, os Prompts, as Skills e o ditado vão só para o painel em foco (contornado). **Zoom do painel** (no menu **⋯** do painel, ou **Alt+Shift+Z**) faz o painel em foco ocupar a gaveta inteira, e voltar restaura o mesmo arranjo. As teclas de foco e de zoom podem ser trocadas em **Configurações → Atalhos**: em **Foco entre painéis da gaveta** pressione a combinação com qualquer seta (ela vale para as quatro). **Fechar painel** tira só aquele painel e o espaço vai para o vizinho: o agente continua rodando e o cartão segue no canvas. Com 2 ou mais painéis, clicar fora não fecha a gaveta. No teto de 8, o próximo troca o painel sem foco usado há mais tempo. **Arraste o cabeçalho de um painel até a borda de outro** (esquerda, direita, em cima ou embaixo) para dividir aquele painel ao meio e pôr o arrastado naquele lado, como num gerenciador de janelas; enquanto você arrasta, a gaveta mostra a metade onde ele vai ficar. Soltar **encostado na borda da própria gaveta** dá ao painel uma coluna ou linha inteira, de fora a fora (vale também sobre ele mesmo, como descer o painel de baixo até a borda; só no cabeçalho dele, onde o arrasto começa, nada acontece). Se algum painel fosse ficar abaixo do mínimo, os outros cedem espaço em vez de empilhar. Soltar no meio do outro painel troca os dois de lugar (com os painéis empilhados, só a troca vale). Arrastar para fora da janela do app o abre em janela própria. O arranjo volta ao reabrir o app (fechar a gaveta o esquece).
- **Encaixar a janela de outro programa (Windows, macOS e Linux):** na seção **Criar**, **Janela de outro programa** abre a mesa em tela cheia com um painel vazio. Com a mesa em **tela cheia**, todo painel vazio oferece **Encaixar janela**, com a lista das janelas abertas que dá para redimensionar, por programa. A escolhida passa a ficar colada ao painel: acompanha o tamanho, o arranjo e o zoom, e continua sendo do programa dela. Um menu ou diálogo do Felixo, sair da tela cheia, minimizar o Felixo ou mandá-lo para a bandeja **minimizam** a janela, que volta sozinha; se você a reabrir pela barra de tarefas, ela fica aberta. **Soltar janela** (ou fechar o painel, passar para o modo texto, ou o Felixo fechar ou cair) devolve a janela ao lugar e tamanho de antes; se o programa for fechado, o painel volta vazio. De dentro da janela encaixada, **Ctrl+Alt+Shift+M** volta para o Felixo (dá para trocar em Configurações, nos atalhos). Programa aberto como administrador aparece na lista sem poder ser escolhido, porque o Windows não deixa um programa comum mexer nele; programa com tamanho mínimo maior que o painel passa da borda, e o cabeçalho avisa.
- **No macOS**, encaixar precisa da permissão de **Acessibilidade**, que só é pedida quando você clica em **Encaixar janela**: libere o Felixo AI Core em **Ajustes do Sistema › Privacidade e Segurança › Acessibilidade** (o botão **Abrir Ajustes do Sistema** leva até lá). Sem ela o painel explica e continua oferecendo a imagem ao vivo. Como o app ainda **não é assinado**, uma atualização pode desligar a permissão: o painel avisa, e para reativar **remova** o Felixo AI Core da lista (botão −), abra o Felixo de novo e clique em **Encaixar janela**. A janela precisa estar no **mesmo Espaço** que o Felixo (janela em outro Espaço ou em tela cheia do macOS não aparece na lista), e o Felixo não pode estar na tela cheia do sistema. O atalho de voltar é **⌘+⌥+⇧+M**. Ao clicar no Felixo, a janela encaixada volta para cima dele num instante; um diálogo preso à janela do Felixo a minimiza até fechar.
- **No Linux**, o que dá para fazer depende do ambiente: **X11** (gerenciador de janelas com EWMH, como quase todos; precisa do `python3`), **sway**, **Hyprland** e **KDE** encaixam direto. No **GNOME com Wayland**, o painel oferece **Instalar extensão do GNOME**: o Felixo pede confirmação, e o encaixe passa a valer depois de **sair da sessão e entrar de novo**. A extensão só responde ao Felixo e sai pelo menu **Encaixar janela › Remover extensão**. No sway e no Hyprland a janela encaixada fica **flutuante** (e, no sway, sem a borda), e volta a ser como era ao soltar; como lá não existe minimizar, ela vai para o scratchpad (sway) ou para o espaço `special:felixo` (Hyprland). Deixe o Felixo no mosaico: se ele estiver flutuante, um clique nele pode cobrir a encaixada. O atalho de voltar só funciona fora do X11 onde o sistema tem atalhos globais; um clique no Felixo sempre volta. No KDE o atalho pode pedir sua autorização na primeira vez.
- **Ver a janela de outro programa ao vivo:** onde o encaixe não é possível, o painel vazio da mesa em **tela cheia** oferece **Mostrar janela ao vivo**. A imagem preenche o painel mantendo a proporção, sem som e **só para ver**; um clique nela traz a janela de verdade para a frente. No Wayland quem pergunta qual janela é o próprio sistema, a cada vez, e o Felixo não consegue trazê-la para a frente (use Alt+Tab). No X11 o clique precisa do `wmctrl` ou do `xdotool` instalado. No macOS é preciso liberar o Felixo em **Ajustes do Sistema › Privacidade e Segurança › Gravação de Tela**. A captura começa só quando você pede e para ao fechar o painel, pôr um bloco nele, sair da tela cheia, dar zoom em outro painel, minimizar o Felixo ou clicar em **Parar imagem ao vivo**; nada é gravado.
- **Terminal em outra janela ou em picture-in-picture:** no menu **⋯** do cabeçalho de cada terminal, **Abrir em outra janela** leva o terminal vivo para uma janela própria, e **Picture-in-picture** para uma janelinha sempre no topo, no canto da tela, que continua visível mesmo com o app na bandeja (no Linux com Wayland o sistema não deixa o app mantê-la no topo, e o painel explica como resolver; no macOS ela não aparece por cima de outro aplicativo em tela cheia). O agente não reinicia. O painel mostra o aviso com **Trazer de volta**; fechar a janela pelo X também devolve o terminal. A janela continua aberta quando você fecha a gaveta, clica no canvas, dá zoom em outro painel ou troca o agente do painel: ela só fecha pelo X, por **Trazer de volta**/**Voltar ao canvas** ou quando o bloco é apagado. Se a gaveta estiver fechada, o terminal que volta fica no cartão; abra o agente para vê-lo de novo. Se o agente reiniciar com a janela aberta, o terminal novo aparece nela.
- **Janelas destacadas:** painéis de ferramenta, **Elementos**, **Mini Map**, nota, arquivo, **Página Web** e terminal podem ir para uma janela própria, boa para um segundo monitor. Use o botão de janela no cabeçalho (no terminal, o do cartão ou o menu **⋯** da gaveta), **Abrir em janela** no clique direito do bloco, ou **Ctrl/⌘+Shift+O** com o foco no elemento. Nada reinicia nem fecha: o elemento muda de lugar com o mesmo estado, e outra ferramenta pode abrir no canvas ao mesmo tempo. A barra da janela tem **Voltar ao canvas** e **Manter por cima** (indisponível no Wayland, com a explicação). **Ctrl/⌘+W** volta ao canvas; no terminal o Ctrl+W continua sendo do shell e a volta é **Ctrl+Shift+W** ou **⌘+W**. Fechar pelo X também devolve o elemento, sem perguntar sobre terminais nem encerrar processo. No Windows dá para devolver **arrastando**: ao mover uma janela destacada aparece um alvo no alto, ao centro, do app; solte com o mouse em cima dele (a janela fica translúcida e o título avisa). Mover a janela por cima do app, fora do alvo, não encaixa nada. As janelas ficam na tela com o app minimizado ou na bandeja, e são reabertas onde estavam na próxima abertura. A **Página Web recarrega** ao mudar de janela (o app pergunta antes): voltar e avançar, a rolagem e os campos preenchidos voltam, e o login guardado em cookie continua. Senha digitada, texto em editor da própria página e o que ela guarda só na memória (vídeo em andamento, por exemplo) se perdem. Se um agente da pasta de um terminal destacado fizer uma pergunta, a janela avisa; a resposta é na janela principal. No Wayland o app não escolhe a posição: uma regra de janela do seu ambiente, pelo título, resolve.
- **Mesma mensagem para vários agentes (Enviar em massa):** no painel Elementos, o botão de mensagens liga o modo em massa. Escreva o texto no campo "Mesma mensagem para os selecionados", marque a caixa de cada agente (ou **selecionar pasta** no cabeçalho da pasta, ou **Selecionar todos**) e envie. A mensagem vai com Enter, um agente por vez, e cada linha mostra **enviando**, **entregue** ou **falhou**; se algum falhar, o texto continua no campo e só os que falharam ficam marcados para reenviar. Agente **aguardando aprovação** nunca é marcado por pasta ou por "todos" (a mensagem viraria resposta à pergunta dele); só recebe se você marcar a caixa dele. Com mais de 5 destinatários o app pede confirmação com a lista e o provedor de cada um: um comando de barra como `/compact` pode não existir em todas as CLIs. O envio por linha (uma mensagem diferente por agente) continua ao lado e também mantém o rascunho se a entrega falhar.
- **Clicar no painel Elementos, com ou sem centralizar:** o botão de alvo **Centralizar ao clicar**, no cabeçalho da lista, escolhe o que o clique faz (e o **Shift+↑/↓**). Desligado, que é o padrão, ele só seleciona o bloco, e a posição e o zoom do canvas ficam como você organizou. Ligado, ele também leva a vista até o bloco, no centro da área livre. Nos dois casos, um terminal abre a gaveta. A troca vale no clique seguinte e fica salva. A busca (**Ctrl+K**, **⌘K** no macOS) sempre leva a vista até o bloco.
- **Mudar a ordem no painel Elementos:** arraste a alça de pontinhos da linha, ou use **Alt+↑/↓** com a linha marcada. Com vários blocos na mesma pasta, a linha troca de lugar dentro dela; puxando além, ou com um bloco só, a pasta inteira muda de lugar. Os números (#N) acompanham, e a ordem fica gravada. A seção **Sem pasta de trabalho** fica sempre por último.
- **Pular entre agentes pelo teclado:** **Alt+1** a **Alt+9** abrem o agente de número #N (o número aparece no cartão e no painel Elementos), de qualquer lugar, inclusive com o foco dentro de outro terminal; sem agente com aquele número, nada acontece. **Alt+N** abre o próximo agente que precisa de você: primeiro os que falharam, depois os que esperam uma resposta ou permissão, depois os que terminaram, o mais antigo antes; sem ninguém esperando, aparece "Ninguém esperando você". **Alt+Q** mostra por 2 segundos o número grande sobre cada cartão visível; digite o número (dois dígitos a partir de 10 agentes) para abrir, ou **Esc** para dispensar. No macOS use **Option** no lugar de Alt. Essas três teclas, e as dos painéis da gaveta, podem ser trocadas em **Configurações → Atalhos** (ou no ícone **Atalhos** do trilho), e a troca vale na hora: em **Abrir o agente #N** pressione a combinação com qualquer número de 1 a 9 (ela vale para os nove), e **Restaurar padrão** volta à de fábrica. Fora de campos de texto e do terminal, **?** abre a lista de todos os atalhos com as teclas do seu sistema (a mesma lista está em **Ajuda → Atalhos do teclado**), inclusive os de janela e zoom e, no fim, o ditado, a pergunta rápida e os que você definiu. As teclas de fábrica não usam o `Alt+Shift` da gaveta nem o `Alt+↑/↓` do Claude Code.
- **Atalhos que você define (Organizar e Prompts):** o ícone de teclado **Atalhos**, no trilho fixo da esquerda (acima de Configurações), abre um painel que dá uma tecla a **Matriz única**, **Uma matriz por repositório**, **Uma linha por pasta**, **Selecionar / Mover** e **Enquadrar**, e também a **Abrir Prompts** (abre o painel Prompts). Clique em **Definir atalho** e pressione a combinação; ela precisa de Ctrl (⌘ no macOS) ou Alt, e **Esc** cancela. Enquanto o botão espera, a combinação só é gravada: `Ctrl+K` não abre a busca e o atalho do Ditado não liga o microfone. No macOS, com **Option** vale a tecla física (Option+1 aparece como ⌥1, e não como o caractere que ela digitaria). **Remover** tira a tecla. Se a combinação já for do sistema (por exemplo `Alt+F4` no Windows, ou `Ctrl+Alt+letra`, que vira AltGr em alguns teclados) ou do app (`Ctrl+K`, as teclas de pular entre agentes e dos painéis da gaveta, Perguntar, Ditado, outra ação do painel), um aviso em âmbar aparece embaixo; o atalho fica gravado mesmo assim, e quem pega a tecla primeiro vence. Os atalhos valem fora de campos de texto e do terminal (os de pular entre agentes e os dos painéis da gaveta valem também dentro do terminal), e ficam guardados neste computador. As teclas com a tecla Windows não podem ser gravadas: o sistema as consome.
- Blocos fora da área visível não são renderizados, o que mantém o canvas leve mesmo com muitos terminais abertos.

O canvas considera como área útil o espaço que sobra depois da barra superior,
sidebar, painel aberto, inspector **Elementos** e barra de status. Por isso
**Ver tudo**, a busca e a criação de blocos posicionam o conteúdo longe dessas
superfícies, inclusive quando a gaveta de um terminal está aberta. A gaveta é
uma coluna do layout e não cobre o quadro.

Em janela estreita, a lista **Elementos** se recolhe sozinha antes de cobrir os
controles de zoom (com a sidebar aberta, abaixo de uns 800 px de largura). Se
você abri-la assim mesmo, quem se recolhe é a sidebar, e o **Enquadrar**
continua à vista.

O teclado segue o mesmo fluxo dos cliques: abrir um terminal foca seu conteúdo,
fechar a gaveta devolve o foco ao botão de expansão, e `Escape` fecha
notificações ou diálogos com retorno ao controle que os abriu. Botões, campos e
separadores do canvas têm rótulos para leitores de tela. Ao recarregar o app,
os nós e as conexões persistidos voltam uma única vez; a validação automatizada
usa um PTY fake para não executar comandos externos.

### Tutorial e Ajuda

Na primeira vez que o app abre num computador, com o canvas vazio, um tutorial
curto aparece sozinho ao lado da barra lateral, depois que o canvas termina de
carregar. Cada passo destaca um controle de verdade com um contorno e explica para
que ele serve.

Ele começa perguntando **qual é o seu caso**, e a resposta muda quais passos
aparecem, a ordem e o jeito de explicar:

| Resposta | Passos |
|---|---|
| **Eu programo** | Projeto, Agente, Terminais, Ver o que mudou (Source Control), Contexto e Onde rever |
| **Não sou da área** | Agente, Projeto, Contexto e Onde rever, sem jargão |
| **Estou só conhecendo** | Agente, Contexto e Onde rever, sem jargão |
| **Uso por hobby** | Agente, Projeto, Contexto, Organizar e Onde rever, sem jargão |
| **Quero aprender sobre IA** | Agente, Terminais, Contexto, Projeto e Onde rever, explicando modelo, agente, CLI e contexto |

**Pular pergunta** segue no roteiro padrão de seis passos: **Projeto**, **Agente**,
**Contexto**, **Organizar**, **Terminais** e **Onde rever**. A resposta só muda o
tutorial (nenhuma configuração do app). Para trocar, abra o tutorial de novo pela
**Ajuda** (Iniciar, Rever ou Recomeçar): a pergunta volta, com a resposta atual
marcada. **Continuar do passo n** não pergunta de novo.

Para que serve o resto fica nos **tours por assunto**, abertos pela **Ajuda**
quando você quiser. Cada passo diz para que serve e dá um exemplo:

| Tour | O que explica |
|---|---|
| **Agentes** | abrir, permissões, vários ao mesmo tempo, Elementos, a gaveta do terminal, notificações e voltar depois |
| **Prompts, Skills e presets** | pedidos prontos, Skills, Presets de agente e Modelos |
| **Notas e arquivos** | Novo bloco, ligar texto a um agente, Notas, Abrir imagem, Gerar imagem e Página Web |
| **Organizar o canvas** | Organizar, Selecionar/Mover, Grupo, Buscar, zoom e cadeado, Mini Map, Telas, exportar e importar |
| **Source Control** | ver o que mudou, guardar versões e o Fetch All |
| **Projetos e arquivos** | as pastas de trabalho, ver e editar arquivos e a pasta de cada agente |
| **Notion e operação** | Tarefas Notion, Execuções do n8n, Orquestrador, Pedidos de escrita, Plugins, Celular Android e QA Logger |
| **Contas e limites** | Limites e uso, custo, várias contas e a cadeia de contas |
| **Voz e Perguntar** | ditado, Perguntar e a tela antiga de Chat |
| **Configurações** | o que há em cada tópico e os atalhos |

Num tour por assunto, o botão de saída é **Sair do tour**. Quem sai no meio
encontra **Continuar do passo n** na Ajuda, e os tours concluídos aparecem com
**✓** e a data. Com a seção **Ferramentas** (ou **Criar**) fechada, o passo aponta
o título dela e diz para abrir; quando você abre, o destaque vai para o botão.

- O tutorial e os tours só mostram. Não clicam, não abrem seção nem painel e não
  criam nada: não abrem agente, não rodam comando e não gastam crédito.
- Ele não bloqueia o canvas: dá para continuar trabalhando com ele aberto, sem
  escurecer a tela. **Pular tutorial**, **Voltar**, **Próximo** e **Concluir** ficam
  no rodapé do card, e `Esc` com o foco no card fecha o tutorial. Se um diálogo
  estiver aberto por cima (a pergunta de um agente, por exemplo), o card fica
  inativo até ele fechar: sai do `Tab`, não responde a teclas nem a cliques e
  continua no mesmo passo, e o teclado é do diálogo. Quando o diálogo fecha, o
  foco volta ao botão do card onde estava, a não ser que você o tenha levado para
  outro lugar.
- Pelo teclado: no primeiro uso o foco entra no card, a não ser que você já esteja
  digitando em outro lugar. `Tab` percorre os botões e segue para o canvas, e
  `Shift+Tab` volta para a barra lateral; nada prende o foco. Um leitor de tela
  ouve o nome e o texto do passo, inclusive a cada troca de passo.
- Com a barra lateral recolhida ou uma seção fechada, o passo aponta para o botão
  que a abre (o menu do canvas) e diz o que abrir. Quando você abre, o destaque vai
  para o controle certo. O tutorial nunca abre nada por você.
- Dá para rolar a barra lateral com o tutorial aberto, com a roda do mouse ou com
  `Tab`: ele não puxa a rolagem de volta. O destaque acompanha o controle e some se
  ele sair de vista; no passo seguinte, o tutorial rola até o controle novo.
- Em janela pequena (ou com zoom alto), o card vira uma folha na borda da janela, ou
  numa coluna ao lado do controle destacado quando a borda o cobriria, e o texto rola
  por dentro; os botões e o controle destacado ficam sempre visíveis.
- Recarregar a janela no meio do tutorial retoma no mesmo passo, sem puxar o foco.
  Ir ao chat e voltar também. Fechar o app e abrir de novo não reabre nada: o
  tutorial aparece como "Interrompido" na Ajuda, no passo em que você parou.
- Quem já usava o app antes desta versão não recebe o tutorial automático; ele fica
  disponível na Ajuda. No lugar dele aparece uma vez um aviso pequeno ao lado da
  barra lateral, na altura da Ajuda ("Novidade: Ajuda"), com **Ver** e **Agora não**. O aviso não tira o foco de
  onde você está digitando e não some sozinho: fica até você responder, abrir a
  Ajuda ou apertar `Esc` com o foco nele.

**Ajuda** é o botão com o ponto de interrogação na barra de ícones da esquerda,
logo abaixo de Notificações. Ela reúne:

- **Tutorial do canvas**, com o estado (Não visto, Em andamento, Interrompido no
  passo n, Pulado, Concluído em uma data ou Atualizado) e a ação que faz sentido:
  Iniciar, Continuar do passo n, Rever ou Recomeçar.
- **Tours por assunto**, cada um com o mesmo estado e as mesmas ações. Quem já
  usava o app vê uma vez o aviso **Novidade: tours por assunto**.
- **Novidades**: funções novas que ganharam um tour curto. Uma novidade que você
  ainda não viu aparece como "Novo" e deixa um ponto no botão Ajuda.
- **Atalhos do teclado**, que abre a mesma lista da tecla **?**. Ao fechá-la, o foco
  volta ao botão Ajuda.
- **Redefinir tutoriais**, que pede confirmação na própria tela e abre o tutorial do
  começo. As novidades que já foram anunciadas não voltam a aparecer.

Pelo teclado, o foco entra no menu ao abrir e `Tab` percorre as ações. `Tab`
depois da última, `Shift+Tab` antes da primeira ou `Esc` fecham o menu, e o foco
volta ao botão Ajuda.

Quando o progresso não pode ser salvo (por exemplo, abrindo uma versão mais antiga
do app depois de usar uma mais nova), a Ajuda avisa "O progresso não será salvo
nesta sessão." O tutorial funciona normalmente naquela sessão e nada do que a
versão mais nova gravou é apagado.

O progresso fica no banco local (`database/felixo.sqlite`, na chave
`onboarding.state`). Reinstalar o app por cima, inclusive pelo instalador do
Windows, preserva a pasta de dados, então o tutorial não reabre. Só um perfil novo
(a pasta de dados apagada à mão ou outro usuário do sistema) conta como primeiro
uso. Várias janelas, ou duas instâncias do app abertas ao mesmo tempo, nunca
mostram o tutorial automático duas vezes. Os textos existem em português e em inglês.

### Tela cheia do app

**F11** (**⌃⌘F** no macOS) põe o app inteiro em tela cheia, sem a barra de tarefas, a barra de
título, a barra de menu e a barra de cima do canvas. Vale no canvas, no modo texto e no chat,
inclusive com o cursor dentro de um terminal. Também dá para entrar pelo botão **Tela cheia**, no
fim da barra de cima do canvas, ou por **Exibir → Tela cheia**.

Para sair, use a mesma tecla ou encoste o ponteiro no alto da janela: a barra de cima volta e
aparece **Sair da tela cheia**. O **Esc** não sai, porque os terminais e os diálogos usam essa
tecla. Se você fechar o app em tela cheia, ele volta assim. A **Tela cheia** do menu **⋯** do
terminal é outra coisa: faz os terminais ocuparem a janela do app.

### Zoom da janela

O menu **Exibir** tem **Aumentar zoom** (Ctrl/Cmd + `+` ou `=`), **Diminuir zoom**
(Ctrl/Cmd + `-`) e **Tamanho real** (Ctrl/Cmd + `0`). Esse zoom aumenta ou diminui a
interface inteira, em passos pequenos e com limite de cerca de 58% a 173%. Se a
interface ficou pequena ou grande sem querer, **Exibir → Tamanho real** ou Ctrl+0 a
devolve ao normal.

O mesmo ajuste está em **Configurações → Aparência → Zoom da interface**, com a
porcentagem atual e o botão **Voltar a 100%**. O valor escolhido, por qualquer um
dos caminhos, fica gravado e volta quando o app é reaberto.

Ele é diferente do zoom do canvas, que é a pílula com a porcentagem e a roda do
mouse sobre o fundo do canvas e só aproxima ou afasta os blocos.

Ctrl+Shift+- (Ctrl+_) não muda o zoom: a combinação chega ao terminal, onde é o
"desfazer" do readline, do emacs e de várias CLIs de agente.

### Canvas portátil

Use **Exportar** na barra do canvas para gerar um arquivo `.fxcanvas`. Esse arquivo é
um manifesto portátil que registra blocos, conexões e o conteúdo dos arquivos `.md`
associados aos blocos de arquivo.

Para levar o canvas a outro computador:

1. Clique em **Exportar canvas** (ou em **Exportar com a saída dos terminais**, veja abaixo) e salve o arquivo `.fxcanvas`.
2. Transfira esse arquivo para o outro computador.
3. No Felixo do computador de destino, clique em **Importar** e selecione o manifesto.
4. Confira o aviso e confirme a substituição do canvas atual.

**Abrir pelo sistema.** No Felixo instalado, o duplo clique num arquivo `.fxcanvas`
(ou **Abrir com → Felixo AI Core**) abre o app, ou traz a janela que já está aberta, e
pergunta se você quer importar aquele canvas; a pergunta mostra o nome do arquivo e
nada muda antes do seu OK. Com o canvas travado, o app avisa e não importa. Vale no
Windows, no macOS e no Linux instalado pelo `.deb`; no AppImage, só se ele estiver
integrado ao menu do sistema (pelo AppImageLauncher, por exemplo).

A importação valida o manifesto antes da confirmação e recria os `.md` registrados na
pasta local do Felixo. Arquivos registrados que estavam ausentes são recriados vazios.
Caminhos de projeto, argumentos de terminal e comandos desconhecidos não são
transportados, pois dependem da máquina de origem ou poderiam executar instruções não
confiáveis.

O endereço de um bloco **Página Web** sai sem os segredos que alguns links carregam: código de login, token de acesso, link de redefinição de senha, assinatura de link temporário (por exemplo, `code=`, `access_token=`, `token=`, `X-Amz-Signature=`). O resto do endereço fica: uma busca ou um documento reabre no mesmo lugar. No seu computador, o bloco continua guardando o endereço completo e reabre exatamente onde estava. Quando um agente lê o canvas, ele vê o endereço da página com a mesma limpeza.

**Exportar com a saída dos terminais** (em **Ferramentas → Transferência**) leva também o
fim do Histórico arquivado de cada terminal: até 1 MB por terminal e 8 MB no total. A
saída vai como saiu, então pode carregar senha ou token que alguma ferramenta imprimiu:
use só quando for levar o arquivo para você mesmo ou para quem pode ver isso. Ao importar,
essa saída volta para o Histórico arquivado do bloco correspondente; ela nunca é enviada
ao terminal.

O botão **Limpar** pede confirmação e exclui permanentemente todos os blocos,
conexões e arquivos `.md` pertencentes ao canvas. Essa ação não remove outros tipos de
arquivo que eventualmente estejam na pasta de dados.

A confirmação tem a caixa **Apagar também o histórico salvo dos terminais**, que abre
sempre desmarcada. Sem marcar, o Histórico arquivado continua no disco até vencer. Marcada,
o app apaga o de todos os terminais, inclusive o de blocos removidos antes, sem como
recuperar; importar depois um canvas exportado sem a saída não traz o histórico de volta.
As conversas que as CLIs (Claude Code, Codex) guardam por conta própria continuam no
computador. Remover um bloco sozinho não apaga o histórico dele.

## 5. Dados locais, banco e logs

O app resolve diretórios pelo `app.getPath()` do Electron e cria subpastas para configurações, banco, exports, notas, relatórios, logs, scratchpads do canvas e arquivos temporários de contexto entregues aos agentes.

Locais comuns de dados do app:

- Linux: `~/.config/felixo-ai-core/`
- Windows: `%APPDATA%\felixo-ai-core\`
- macOS: `~/Library/Application Support/felixo-ai-core/`

Os arquivos em `context-deliveries/` são artefatos temporários somente leitura:
o app os cria fora do repositório para entregar prompts longos sem digitá-los
inteiros na PTY, tira-os da pasta ativa quando a sessão termina e guarda uma
cópia por até 30 dias. Na inicialização, sobras ativas com mais de 24 horas
também vão para essa cópia; depois do prazo, ela é apagada. Eles não são os
scratchpads editáveis de `canvas-files/` e não devem ser versionados.
Para funcionar quando o contexto atravessa Linux, macOS ou Windows, a
referência enviada ao terminal contém somente o nome do artefato e o comando
`felixo context read "<nome>"` (também `felixo contexto ler "<nome>"`). O
comando resolve a pasta nativa do perfil Felixo ativo; caminhos absolutos de
outra máquina/perfil não devem ser copiados nem usados. Se o arquivo ativo não
existir, o comando tenta a cópia guardada e avisa que o conteúdo veio de uma
execução anterior. Se não houver cópia, o agente deve informar o nome e o erro
exatos, sem trocar silenciosamente pelo artefato "equivalente" de outra sessão.
Se o processo do app não conseguir criar o arquivo, o terminal volta ao
fallback inline e mostra um aviso. Se o agente tentar ler o arquivo e não
conseguir (permissão negada, arquivo apagado), o bloco dele mostra um aviso,
mesmo que o agente não conte; o aviso sai quando a mesma leitura dá certo. O
bloco também avisa quando a sessão do agente termina sem registro de que ele leu
o que o app entregou (por exemplo, a CLI fechou antes de começar).

Como os arquivos podem sair da pasta ativa quando o terminal do agente termina
(fechar o app, reiniciar o bloco, o agente se atualizar e reabrir), uma conversa
retomada depois ainda carrega no histórico a instrução de lê-los. Se a cópia
guardada existir, o comando recupera o conteúdo e avisa que ele veio de uma
execução anterior. Depois dos 30 dias de retenção, o erro "Artefato de contexto
não encontrado" explica ao agente que o arquivo é temporário e que o conteúdo
deve estar no histórico da conversa, mandando seguir o pedido atual a partir
dele. Se o histórico não tiver o conteúdo, o agente avisa que o contexto
expirou, sem inventá-lo; iniciar uma nova conversa no bloco gera um contexto
novo.

Todo caminho de arquivo ou pasta que o app escreve para o agente vai entre
aspas: o comando `felixo`, a skill ativada, a lista de skills, os arquivos
`.md` ligados, o arquivo de planejamento e a pasta de trabalho. Assim, um
caminho com espaço ou acento (`C:\Users\Ana Maria\…`) continua inteiro quando
o agente o copia para um comando. No Windows, a referência traz também a linha
do PowerShell, com `&` na frente (`& "C:\…\felixo.cmd" context read "<nome>"`):
lá, um caminho entre aspas seguido de argumentos não roda sem o `&`. O `cmd.exe`
e o Git Bash usam a linha comum.

Arquivos e pastas úteis:

- Banco SQLite: `database/felixo.sqlite` dentro do diretório de dados do app.
- Arquivos Markdown do canvas: pasta `canvas-files` dentro do diretório de dados do app.
- Logs do Electron: pasta `logs` dentro do diretório de dados/logs resolvido pelo Electron.
- QA Logger: painel dentro do app com eventos recentes de execução, mantido em memória durante a sessão.

Se estiver reportando um problema, inclua a versão do app, sistema operacional, CLI usada e o erro exibido no Terminal ou no QA Logger.

## 6. Limitações conhecidas

- O app depende das CLIs externas estarem instaladas, autenticadas e acessíveis no `PATH`.
- O modo de chat está depreciado: pode ser usado para compatibilidade, exportação de histórico e exclusão de conversas antigas, mas não recebe novos fluxos de produto; use o canvas para trabalho novo.
- No painel **Logs da CLI** do chat, a tela mostra uma janela limitada para permanecer navegável. A exportação **Markdown para análise** leva a saída que o app guardou da execução atual, até 256 MB; passando disso, o começo é descartado, e a exportação e o `felixo canvas ler` avisam quais sessões ficaram incompletas. Limpar os logs ou encerrar o app remove esse arquivo temporário. Uma linha que a CLI imprime fora do formato esperado aparece ali como **Linha não reconhecida**, do jeito que veio, e a resposta continua.
- **Leitura do terminal:**
  - só o Claude Code, o Codex e o Gemini CLI têm leitura formatada. As regras
    vêm de gravações das versões 2.1.355 (Claude Code), 0.180.0-alpha.26 (Codex)
    e 0.76.0-nightly (Gemini), feitas no Windows; uma versão nova pode desenhar
    diferente (o aviso de atualização das CLIs diz quando isso acontece, e
    `node scripts/check-reading-fixtures.cjs`, dentro de `app`, lista as
    gravações de versão diferente da instalada). Código numa linguagem sem cor
    é reconhecido só quando tem recuo e forma de código; comando solto, sem
    recuo, aparece como parágrafo. As gravações são sintéticas: a CLI de verdade
    rodou com uma chave falsa contra um servidor local, sem conta nem uso
    (`scripts/record-terminal-fixture.cjs --provider codex --synthetic`); a tela
    é a da CLI e só o texto do modelo é inventado. No código, o Gemini mostra o
    número de cada linha e a Leitura o mantém. A Antigravity (`agy`) ainda
    aparece como texto puro: ela só responde com login real, que não dá para
    simular, e fica para quando houver uma gravação dela;
  - a Leitura vê o que o terminal tem na tela e no histórico, até 2000 linhas.
    Por padrão, o Claude desenha a conversa numa tela sem histórico: o que já
    rolou para fora da tela do Claude não aparece na Leitura. Com a opção
    **Modo clássico (barra de rolagem e histórico, sem mouse na interface do Claude)** ligada, em Configurações → Terminal do Claude, os terminais novos do Claude
    guardam a conversa no histórico, e a Leitura alcança o começo dela. O custo
    dessa opção: no modo clássico o Claude Code não liga o mouse, então as opções
    da interface dele deixam de responder a clique e a roda do mouse. Desligada,
    que é o padrão, o Claude usa a tela cheia dele: as opções respondem a clique,
    a roda do mouse rola a conversa e o próprio Claude a mantém no fim sozinho. Nessa
    tela, no Claude e no Codex, a barra de rolagem é a do app e aparece sozinha, na
    gaveta e nas janelas soltas: arrastar rola a conversa, encostar numa ponta vai ao
    começo ou ao fim, e clicar na trilha anda meia página. Ela mostra se a conversa
    está no começo, no meio ou no fim. No meio, no Claude, o puxador vai para o ponto
    **estimado** ("Cerca de 40% da conversa"), achando o trecho da tela no arquivo da
    sessão que o próprio Claude grava; quando não acha (e sempre no Codex), fica no
    centro. O ponto exato o agente não informa.
    A Leitura, nessa tela, só alcança o que está visível;
  - o reconhecimento olha o estilo das letras. Um título sem negrito ou um
    código sem cor pode sair como parágrafo, e um parágrafo que começa com
    código pode sair como bloco de código. O texto nunca some: quando a
    estrutura não confere com a tela, a fala aparece como texto puro;
  - quando a CLI quebra uma palavra no meio por falta de largura, a Leitura junta
    as duas partes com um espaço;
  - a busca do terminal não procura dentro da Leitura: o atalho volta para a aba
    **Terminal** (ver [Buscar texto no terminal](#buscar-texto-no-terminal)).
- O auto-update silencioso também existe no launcher do código-fonte; no macOS, o prompt de atualização forçada vem confirmado por padrão. `npm run dev` direto não executa atualização Git.
- No Linux, prefira AppImage para o fluxo de auto-update. `.deb` exige reinstalação/atualização tradicional.
- **macOS bloqueia a primeira execução.** Os artefatos têm só assinatura *ad-hoc*, sem certificado da Apple nem notarização, então o Gatekeeper barra cada download até que ele seja liberado à mão (ver a [seção de instalação para macOS](#macos)). Não há como evitar isso sem uma conta paga do Apple Developer Program.
- No Windows, o SmartScreen pode exibir um alerta enquanto a distribuição não tiver assinatura, mas o app abre após confirmar.
- Ambientes corporativos com antivírus, bloqueio de shell ou políticas rígidas podem impedir automações locais.
- O painel Code atual é read-only; ações Git com escrita ainda dependem de política de confirmação.
- **Cadeia de contas:**
  - a detecção usa as frases de falha conhecidas das versões instaladas de cada
    CLI. Uma versão nova, uma quebra de linha num bloco estreito ou a repintura
    do terminal podem esconder a mensagem. O efeito é o app **não** detectar,
    nunca trocar por engano; nesse caso, use **Passar responsabilidade** à mão;
  - no Gemini, cada checagem de login é uma chamada ao modelo e gasta cota; só
    funcionam contas Workspace, Vertex ou com chave de API;
  - no Openia, a falta de crédito não é detectada no terminal, só pela medição
    de créditos do painel;
  - a checagem de login é local: a credencial existe na pasta da conta, mas o
    servidor ainda pode recusá-la. Uma falha de login ou de cobrança logo
    depois da troca fica registrada e põe a conta de destino em espera;
  - a cadeia reage a uma falha; ela não troca de conta antes do limite;
  - "Mais quota primeiro" só compara contas com medição recente, e comparar
    capacidade entre provedores é uma aproximação;
  - o Claude pode continuar sozinho na conta antiga depois do reset. O app avisa,
    mas não cancela essa continuação por você;
- **Retomada de conversas:**
  - a falha de uma retomada (conversa não encontrada ou pedido de login) é
    reconhecida pelas frases que as versões medidas das CLIs imprimem. Uma versão
    nova pode mudar o texto; nesse caso o app não anota a falha, a mensagem da
    CLI continua visível no terminal, e o próximo **Reiniciar terminal** tenta a mesma
    conversa de novo;
  - o Gemini CLI anterior à 0.57 não é retomado pelo ID: o bloco com conversa
    registrada pede a escolha (ver a tabela de limites em
    [Retomar conversas de agentes](#retomar-conversas-de-agentes));
  - o app só registra uma conversa quando consegue identificá-la sem dúvida. Duas
    conversas abertas ao mesmo tempo na mesma pasta ficam sem registro, e o bloco
    cai na lista da CLI;
  - a lista da CLI (`/resume`) filtra pela pasta, e cada conta tem as suas
    conversas: uma conversa de outra pasta ou de outra conta pode não aparecer
    nela.

## 7. Solução de problemas

**O app não abre no Windows.**

Verifique se o instalador veio da página oficial de Releases, se o antivírus não colocou o executável em quarentena e se o SmartScreen permitiu a execução.

**A janela abre preta ou a interface não termina de carregar.**

Abra **Configurações → Desempenho → Mostrar opções avançadas** (a engrenagem no pé da faixa
de ícones do canvas). O modo
**Automático** preserva a aceleração da GPU e ativa o fallback de software
automaticamente em Windows com pouca memória. Se o driver antigo continuar
causando a tela preta, escolha **Modo compatível (sem GPU)** e clique em
**Salvar modo gráfico**; a escolha vale a partir da próxima abertura do app.

Se a interface já estiver visível, o botão **Recarregar interface** recarrega
somente o renderer, mantendo o processo principal e os terminais abertos. Isso
permite recuperar a tela sem encerrar o aplicativo inteiro.

Se o problema começou depois de escolher uma **placa de vídeo** (opção avançada
na mesma seção), feche e abra o app de novo: um início que não termina (ou que
fecha sem mostrar a janela, ao tentar reabrir na Integrada) faz a escolha voltar
sozinha para **Automático** na abertura seguinte.

**O bloco do Codex fecha logo ao abrir, com "the argument '--dangerously-bypass-approvals-and-sandbox' cannot be used multiple times".**

O Codex recusa duas flags de yolo ao mesmo tempo. Quando o app manda uma só (o
checkbox **Yolo**) e o Codex ainda assim recusa, a outra vem de fora do app: um
`codex` embrulhado ou um alias no seu sistema que já soma a flag. Sinal disso: o
mesmo bloco, com o Yolo **desmarcado**, abre mostrando `permissions: YOLO mode`.

O app trata isso sozinho: reabre o Codex **uma vez**, sem a flag dele (o yolo
continua valendo pela flag de fora), e avisa no bloco. Uma flag repetida dentro
dos próprios argumentos do bloco é descartada antes de abrir. Se o Codex ainda
cair logo ao abrir, o bloco mostra o código de saída e os **argumentos enviados**,
e o diagnóstico completo (comando, argumentos, versão da CLI, plataforma e o fim
da tela) fica no QA Logger, no escopo `terminal-launch`, e no arquivo
`logs/qa/qa-AAAA-MM-DD.jsonl` do diretório de dados do app. Mande esse trecho ao
reportar o problema. Para tirar a causa, procure o `codex` que soma a flag
(`Get-Command codex -All` no PowerShell, `where codex` no cmd).

**O bloco do Codex fecha logo ao abrir, com "Unsent draft:" e "Error: timed out discarding buffered terminal input".**

Desde a versão 0.158, o Codex mostra a caixa de texto ("Ask Codex to do
anything") enquanto ainda está abrindo. Depois disso ele pode mostrar uma tela de
decisão (confiar na pasta, login, troca de modelo), e antes dela joga fora o que
foi digitado. Se ainda estiver chegando texto, ele desiste e fecha. O "Unsent
draft" é o começo do contexto que o app tinha digitado.

A partir desta correção, o app espera o Codex avisar que a conversa abriu antes
de digitar o contexto. O aviso é o título da janela, e no 0.163 em diante também
um sinal próprio do Codex. Na tela "Trust this folder?", escolha a opção e o
contexto entra logo depois. Enquanto essa tela espera, o card mostra
**aguardando aprovação**. Com o **Yolo** marcado, o app confia na pasta sozinho.
Se o bloco já fechou, use **Reiniciar terminal**.
Se você desligou o título da janela na configuração do Codex
(`tui.terminal_title`) e o sinal próprio não chegar, o contexto entra depois de
60 segundos com a caixa de texto na tela.

**O app não abre no Linux.**

Se estiver usando AppImage, confirme a permissão de execução com `chmod +x Felixo-AI-Core-*.AppImage`.

**O macOS bloqueou a primeira abertura.**

Esperado: o app não tem certificado da Apple. Clique em **OK** no aviso e libere em **Ajustes do Sistema > Privacidade e Segurança > Abrir Mesmo Assim**. O passo a passo está na [seção de instalação para macOS](#macos).

**O macOS diz que o app está "danificado" ou manda procurar um aplicativo na App Store.**

É uma versão antiga, publicada antes de o pacote passar a sair selado; o download não está corrompido. Baixe o `.dmg` mais novo. Para abrir a antiga mesmo assim, use `xattr -dr com.apple.quarantine "/Applications/Felixo AI Core.app"`.

**Uma CLI não foi detectada.**

Primeiro, peça o diagnóstico ao próprio app. Ele fica no ícone **Diagnosticar CLIs** do **Gerenciar modelos** (tela Chat → **Configurar modelos** → **CLIs oficiais**) ou no botão **Ver diagnóstico** do aviso de falha da instalação. Ele diz se a CLI não está instalada, está fora do `PATH` que o app enxerga, está sem permissão de execução, tem um atalho quebrado ou não respondeu, e indica o que fazer. Nada é instalado nesse passo.

Depois, rode `claude --version`, `codex --version`, `gemini --version` ou `git --version` no terminal. Se funcionar fora do app, veja em que pasta a CLI está (`command -v codex` no Linux e no macOS, `where codex` no Windows) e procure essa pasta em **PATH que o app enxerga**, no fim do diagnóstico. Se ela não estiver na lista, reinicie o Felixo ou configure `FELIXO_CLI_PATHS` com ela.

**Um arquivo `.PY` não inicia no macOS.**

O Felixo executa arquivos Python com `python3`, inclusive quando a extensão
está em maiúsculas. Confirme `python3 --version` no Terminal, instale o Python
3 se necessário e reinicie o app para que o shell de login carregue o PATH.

**O agente não voltou para a conversa anterior.**

Leia o título e o texto no cartão do bloco: eles dizem o motivo (a tabela está em
[Retomar conversas de agentes](#retomar-conversas-de-agentes)). Se o bloco mudou
de pasta ou de conta, volte para a pasta ou a conta em que a conversa nasceu. Se
a CLI pediu login, faça o login na CLI daquela conta e use **Tentar retomar de
novo**. Se preferir seguir sem a conversa antiga, **Abrir conversa nova** não
apaga o registro dela. Para relatar um problema, copie o ID da conversa em
**Detalhes do terminal**; ele não aparece nas mensagens do cartão.

**A IA retorna erro de login/autenticação.**

Abra a CLI diretamente no terminal e refaça o login ou a configuração conforme o provider. O Felixo apenas chama a CLI já autenticada.

**A atualização não aparece.**

No app empacotado, o update usa GitHub Releases. No código-fonte, use o
launcher; no macOS, confirme o prompt padrão de atualização forçada. Também é
possível atualizar manualmente com `python3 start_app.py --update`.

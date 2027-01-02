# Novidades

Resumo do que muda no Felixo AI Core, escrito para quem usa o app. Cada bloco cobre uma atualização publicada: o mais recente fica no topo e é o texto da release dessa versão. As notas técnicas de cada versão estão nas [Releases](https://github.com/Felipe-Alcantara/Felixo-AI-Core/releases), e o histórico completo está no `git log`.

## Próxima atualização

### Novidades

- **Sessões do celular:** toque em **+** no app do Claude no celular, escolha uma pasta do seu computador e escreva. A conversa aparece sozinha no canvas, num bloco que se atualiza ao vivo e mostra os dois lados, as ferramentas usadas e se o Claude está trabalhando ou esperando você. No computador ela é só para ler. Ligue em Configurações → Agentes → Sessões do celular, onde você escolhe a conta e as pastas; o app sugere as que juntam seus projetos. Precisa do Claude Code 2.1.321 ou mais novo, de uma conta de plano pago e do app aberto. Com uma pasta no ar, o computador não dorme sozinho.
- **Temas de cor feitos por qualquer pessoa:** em Configurações → Aparência → Tema você importa um arquivo só com cores, vê a prévia antes de usar, exporta o tema atual como modelo e remove o que não quer mais. O tema vale nos quatro estilos, nas janelas soltas e nos terminais já abertos, sem reiniciar nenhum agente, e o app avisa quando um texto ficaria difícil de ler. Dois exemplos vêm prontos (Maré e Papel) e "Como criar um tema" abre um guia de uma página. Se um tema deixar a tela ilegível, use Exibir → Voltar ao tema padrão ou Ctrl+Alt+Shift+T.
- **Felixo Notion MCP no catálogo:** os agentes ganham ferramentas em português para buscar, ler, criar e editar tarefas, páginas e databases do Notion. Ele só é baixado quando você instala, em Configurações → Integrações → Catálogo (cerca de 60 MB na primeira vez), e usa a conexão que você já tem no bloco Tarefas Notion ou uma chave só dos agentes. No Claude, tudo o que grava ou apaga pede o seu sim, e no modo yolo o agente só lê. O bloco Tarefas Notion continua igual.
- **O agente lê o bloco Tarefas Notion:** ele passa a ver as tarefas guardadas da última sincronização, pelo mesmo comando que lê notas e terminais do canvas.
- **Registro do que os agentes fazem:** o fim de cada sessão e o resultado de cada revisão ficam anotados num arquivo no seu computador, com nomes, o assunto do último commit, datas e custo, sem o que você digitou.
- **Openia 0.4.0:** as chaves passam a ficar na sua pasta de usuário e continuam lá quando o Openia ou o Python são atualizados.
- **O que os agentes fazem sem perguntar:** em Configurações → Agentes você vê e escolhe, para cada agente, o que ele pode fazer no app sem aviso (escrever em notas, digitar em outros terminais, abrir agentes, abrir, olhar e usar páginas, usar outra conta do GitHub), com "Liberar tudo" e "Voltar a perguntar tudo". Os avisos ganharam o botão "Sempre permitir". A escolha continua valendo depois de reiniciar o app e o agente. Senha, pagamento, scripts, rotinas, ajustes do computador, Fetch All e o teto de custo continuam perguntando. Reinicie os terminais que já estavam abertos para valer neles.
- **Estatísticas de uso:** nova aba em Limites e uso, com os tokens que você gastou e o tempo que o agente ficou trabalhando em cada modelo do Claude e do Codex, do mais usado ao menos, as sessões recentes, dias seguidos de uso e um mapa de atividade, em tudo, 30 ou 7 dias. O tempo vai do pedido até a resposta, sem a espera por você. O app guarda esse registro no seu computador, só com números, nomes de modelo, datas e o nome da pasta, então o histórico continua depois que o Claude ou o Codex apagam a conversa.
- **Tutorial do seu jeito:** o tutorial do canvas começa perguntando qual é o seu caso (eu programo, não sou da área, estou só conhecendo, uso por hobby ou quero aprender sobre IA) e muda os passos, a ordem e o jeito de explicar. Dá para pular a pergunta, e para trocar a resposta é só reabrir o tutorial pela Ajuda. Nenhuma configuração do app muda.
- **Modo texto:** o app inteiro numa linha de comando, sem botões nem canvas, para gastar menos memória e processador. Dá para ver tudo, criar e configurar agentes, abrir o terminal deles e mudar as principais configurações digitando. Os blocos são os mesmos e os agentes continuam rodando quando você troca de modo. Ligue em Configurações → Desempenho, ou com Ctrl+Shift+T; digite `ajuda` para ver os comandos. Nesta primeira versão, algumas ferramentas ainda só existem no modo gráfico.
- **Tela cheia do app:** F11 (⌃⌘F no macOS) ou o botão no fim da barra de cima deixa só o app na tela, sem a barra de tarefas, a barra de título, o menu e a barra de cima. Vale no canvas e no modo texto, também com o cursor dentro de um terminal. Para sair, use a mesma tecla ou encoste o ponteiro no alto da tela e clique em "Sair da tela cheia".
- **Conversar com o agente no modo texto:** digite o número do agente para ler a conversa dele e escrever nela. Enter sem texto abre o terminal, e Esc volta.
- **Avisos e limites no modo texto:** uma linha diz quem terminou, falhou ou espera você, com o som e o aviso do sistema de sempre, e `uso` mostra quanto resta em cada conta.
- **Clonar repositório:** no Source Control ou em Projetos, escolha um repositório seu do GitHub (ou de um projeto que o app já conhece, ou cole o endereço), escolha a pasta e ele já abre e entra nos seus projetos.
- **Janela de outro programa:** novo botão na seção Criar do canvas. Ele abre um painel em tela cheia, e em "Encaixar janela" você escolhe um programa que já está aberto para usar ali mesmo, ao lado dos agentes.

### Correções

- **Senha do chaveiro no Mac:** depois de atualizar, enquanto você não respondia ao pedido de senha do chaveiro, "O que os agentes fazem sem perguntar" aparecia vazio, e mudar uma permissão nessa hora apagava as que você já tinha. Agora a tela avisa que está esperando o chaveiro, o que você mudar se soma ao que estava guardado, e os blocos abertos antes da resposta passam a ser reconhecidos assim que ela chega. A conta por chave de API diz que falta a resposta do chaveiro, em vez de dizer que não tem chave. Negar o pedido também não apaga nada.
- **Parar nas ações de risco:** o Claude também espera o seu sim antes de apagar, limpar ou trocar o corpo inteiro de uma página pelo Felixo Notion MCP, que passa a ter ferramentas com nome em português.
- **Senhas e chaves dos MCPs:** elas não passam mais pelo agente. Antes, no macOS e no Linux, o Codex as copiava em texto para um arquivo dele ao abrir, e em qualquer sistema elas iam parar na conversa se o agente listasse o ambiente. Agora o app as entrega direto ao servidor de cada MCP, do catálogo ou cadastrado por você. As cópias que o Codex já fez ficam na pasta `shell_snapshots` dele e ele as apaga alguns dias depois da última conversa; na dúvida, troque a chave.
- **Vários blocos do Codex abertos:** cada bloco agora age em nome próprio. Antes, com dois ou mais blocos do Codex no login do sistema, os comandos do segundo rodavam como se fossem do primeiro: o pedido dele saía em nome do outro, a resposta ia para o bloco errado e fechar o primeiro cancelava o pedido. Cada bloco usa cerca de 20 MB a mais de memória. Logo depois de atualizar, uma conversa do Codex pode mostrar "This conversation is open in another app" por até um minuto: é só esperar, o app tenta de novo sozinho.
- **Códigos antigos do Codex não valem mais:** no macOS e no Linux, o app deixa de aceitar os códigos dos blocos do Codex que ele já tinha copiado para um arquivo. Se você mantém os agentes vivos durante a atualização, os pedidos de um Codex que ficou aberto voltam a esperar o seu clique até você reabrir o bloco.
- **Código que identifica cada bloco do Codex:** no macOS e no Linux, o Codex copiava esse código em texto para um arquivo dele, e outro agente poderia ler e fazer pedidos ao app em nome do bloco. Agora ele não vai mais para arquivo nenhum, e os pedidos continuam funcionando igual. Precisa do Codex 0.158 ou mais novo. As cópias antigas ficam na pasta `shell_snapshots` do Codex, que as apaga sozinho alguns dias depois de a conversa parar.
- **Chave do Notion nos terminais de task:** no macOS e no Linux, o Codex aberto numa task do Notion copiava a chave em texto para um arquivo dele, e ela passava para os outros terminais do Codex abertos depois, que podiam até usar a conexão errada. Agora a chave fica só no terminal da task, e o `notion-tasks` continua funcionando nele. As cópias antigas ficam na pasta `shell_snapshots` do Codex e ele as apaga alguns dias depois da última conversa; para tirar a chave do que já estava aberto, reinicie o computador e, na dúvida, troque a chave.
- O canvas não acumula mais memória a cada vez que você abre e fecha a gaveta de um terminal.
- Listar as conversas para retomar e encerrar uma sessão não travam mais o app.
- **Gerar imagem:** quando o provedor do modelo está fora do ar, o painel diz isso e sugere esperar ou trocar de modelo, em vez de só avisar que não deu certo. E cada confirmação de preço vale uma cobrança no máximo: se o tempo esgotar, o app não repete o pedido sozinho.
- A integração do Claude com o Chrome não se perde quando o arquivo de regras fica de fora.
- **A sua resposta chega ao agente:** permitir um pedido depois de alguns minutos não se perde mais. O agente que pede de novo continua no mesmo pedido, sem criar outro aviso e sem fazer a ação duas vezes, e, se ele já tinha parado de esperar, o app avisa no terminal dele que você respondeu.
- **Avisos dos agentes em dia:** pedidos para escrever numa nota ou digitar em outro terminal agora aparecem nas aprovações pendentes (antes só com o painel "Pedidos de escrita" aberto). O aviso some quando o pedido vence, quando você fecha o terminal que pediu ou quando a permissão é respondida no próprio terminal.
- **Agentes voltam sozinhos no modo texto:** ao abrir o app no modo texto, os agentes salvos voltam cada um na conversa dele, sem você passar pelo modo gráfico. E a conversa que você troca com `/resume` ou `/clear` fica guardada mesmo com o modo texto na tela, para a próxima abertura não começar uma vazia.
- **Agentes continuam o trabalho no modo texto:** quem estava no meio de uma tarefa quando o app fechou agora aparece num aviso, e `continuar` manda cada um seguir de onde parou. Depois de uma atualização eles continuam sozinhos, como no modo gráfico; antes voltavam na conversa certa, mas parados.
- **Abrir e fechar com animação:** diálogos, menus, balões, seções dos painéis, cartões de pedido dos agentes e avisos do rodapé agora saem com uma animação curta em vez de sumir de uma vez, e os que também apareciam de uma vez ganharam a entrada. A troca entre canvas e chat clareia a tela. Com o Modo Performance ou "reduzir movimento", continua sem animação.
- **Prompts por cima da tela cheia:** com os terminais maximizados ou em tela cheia, os Prompts e os outros painéis abrem por cima deles, e o atalho de abrir Prompts funciona também com o cursor dentro do terminal.
- **Guias depois de reiniciar o terminal:** "Reiniciar terminal" volta a entregar ao agente os guias de abertura (padrão de qualidade, identidade, skills e preset), também quando ele retoma a conversa. O texto fica digitado, esperando o seu Enter.
- **Guias numa conversa grande do Claude:** quando o Claude pergunta como retomar (a conversa inteira, o resumo ou uma nova), os guias esperam a sua resposta e são digitados depois dela. Antes caíam dentro da pergunta e se perdiam.
- **Contas sem reiniciar o app:** contas do GitHub e das CLIs que você adiciona, renomeia, remove ou define como padrão nas Configurações aparecem na hora nos seletores.
- **Nome da conta no painel de agente:** com uma conta escolhida, o campo e a lista de contas mostravam só a primeira letra de cada nome; agora o nome aparece.
- **Fotos das contas do GitHub:** em Configurações > GitHub elas voltam a aparecer no app instalado, em vez da imagem quebrada.
- **Agentes fora da tela também voltam:** depois de atualizar (e no botão "Retomar workflow"), o agente cujo bloco estava fora da tela agora abre e continua; antes ele só subia quando você ia até o bloco.
- **Fechar logo depois de atualizar:** se o app for fechado antes de os agentes voltarem, a abertura seguinte continua sozinha em vez de perguntar.
- **Desfazer "Liberar tudo":** desligar a chave devolve o que você já tinha escolhido para aquele agente, em vez de apagar tudo. E uma permissão desfeita com o chaveiro do sistema travado não volta mais na abertura seguinte.
- **Janela encaixada no Linux:** quando você reabre pela barra de tarefas a janela que o Felixo minimizou, ela fica aberta. Antes ele a minimizava de novo no mesmo instante. No macOS, a que você minimiza não volta mais sozinha.
- **Janela encaixada quando o app cai, no Windows:** se o Felixo travar ou for encerrado à força, a janela de outro programa volta ao lugar e tamanho de antes; ela ficava do tamanho do painel, ou minimizada. Passar para o modo texto também a devolve.
- **Sair da tela cheia:** no Windows a barra de menu volta a aparecer. E, se o app foi fechado em tela cheia, sair dela na abertura seguinte devolve o tamanho de antes, maximizado se era o caso. No Linux, um aviso ou a pergunta de sair não tira mais o app da tela cheia.
- **"continuar" no modo texto:** os cartões de aviso não cobrem mais a linha que manda digitar `continuar`. E, se ninguém parou no meio do trabalho, `continuar` abre a conversa que voltou. Digitado dentro de uma conversa, com o aviso na tela, ele vale para todos os agentes.
- **Nome da pasta no Windows:** uma pasta sem repositório Git entra em Projetos com o nome dela, e não com o caminho inteiro.

## Atualização de 22 de dezembro de 2026 (reúne o que entrou desde 25/11)

### Novidades

- **Animações mais fluidas:** abrir, fechar e recolher a gaveta, os painéis, a barra lateral e as seções Criar, Organizar e Ferramentas agora deslizam em vez de pular. Quem usa menos movimento ou o Modo Performance continua sem animação.
- **Arrastar o agente para a gaveta:** segure o nome na lista Elementos e solte na borda de um painel para dividir a tela, ou no meio para ocupar o lugar dele.
- **Source Control como no GitHub Desktop:** escolha um projeto ou abra qualquer pasta (sem Git, o app oferece criar o repositório), marque os arquivos que entram no commit, escreva título e descrição, veja no Histórico os arquivos e o diff de cada commit, crie branches e use o botão que busca, puxa ou envia conforme o que falta.
- **Tutorial por assunto:** o tutorial de abertura ficou curto (seis passos), e a **Ajuda** ganhou tours para cada assunto: Agentes, Prompts e Skills, Notas e arquivos, Organizar o canvas, Source Control, Projetos, Notion e operação, Contas e limites, Voz e Perguntar e Configurações. Cada passo diz para que serve e dá um exemplo. Dá para sair no meio e continuar depois, e o que você já viu fica marcado.

- **Em inglês:** o app inteiro agora fala inglês. Quem abre pela primeira vez escolhe o idioma, e dá para trocar em Configurações > Geral. Quem já usa continua em português.
- **Aparência:** quatro estilos (Colorido, Preto e branco, Discreto e Clássico), em qualquer tema.
- **Mesa de trabalho:** pelo "+" da gaveta entram notas, arquivos, Página Web, tarefas do Notion, desenhos e painéis vazios ao lado dos agentes.
- **Outros programas na mesa:** com a mesa em tela cheia, um painel vazio recebe a janela de outro programa. Ela encaixa no painel e você usa ali mesmo. O macOS pede a permissão de Acessibilidade no primeiro clique, e o GNOME com Wayland pede uma extensão, que o app oferece instalar. Onde não dá para encaixar, aparece uma imagem ao vivo dela.
- **Agentes que sobrevivem à atualização:** em Configurações > Agentes, nas opções avançadas, dá para manter os agentes trabalhando quando o app atualiza ou trava; ao reabrir, cada terminal volta como estava. Vem desligado e ocupa cerca de 250 MB. "Sair" continua encerrando.
- **Canvas contínuo:** no painel Telas, o "Modo contínuo" junta as janelas do canvas num plano só, e um bloco arrastado para fora de uma aparece na outra.
- **Extensões do Gemini:** instalar, ligar, desligar, atualizar e remover pelo painel de plugins agora funciona com o Gemini de verdade.
- **Ajustes do PC:** o preset muda o tema e o que abre junto com o computador também no macOS e no Linux, sempre com o seu clique e com Desfazer.
- **Rotinas:** além de abrir um programa, uma rotina pode mudar o tema num horário, com o app fechado e com Desfazer.
- **Conectores por conta:** o app mostra em qual conta do Claude e do Codex falta fazer login em cada um.
- **Claude mais rápido:** a primeira resposta de cada conversa, no Chat e na caixa Perguntar, chega uns 5 segundos antes.
- **Aprovações no alto do canvas:** os pedidos pendentes não cobrem mais o zoom, o Mini Map nem a linha onde você digita.
- **Rolagem do Claude Code:** em tela cheia, a barra mostra em que ponto aproximado da conversa você está, e o Histórico arquivado abre na conversa inteira.
- **Agentes continuam depois de atualizar:** ao abrir na versão nova, cada agente volta na conversa dele, o Claude já vem com o Remote Control para você acompanhar no celular, e quem estava trabalhando continua sem você mandar nada. Dá para desligar em Configurações > Geral.
- **Reiniciar para atualizar:** com agentes rodando, o app pergunta antes de fechar.
- **Tarefas Notion:** o agente aberto por uma task já começa na pasta do repositório dela e na conta do Codex que você escolheu.
- **Áudio e vídeo:** o bloco ganhou "Abrir no sistema" e avisa quando um vídeo toca só o som.
- **REA:** nas opções avançadas do catálogo de MCPs dá para instalar a engenharia reversa com agentes, depois de aceitar as regras.
- **Janelas:** o terminal, os painéis, os blocos e o canvas inteiro podem ir para outra janela ou outro monitor sem reiniciar o agente. Há também um modo picture-in-picture, sempre no topo. No Windows e no Linux, fechar a janela esconde o app na bandeja e os agentes seguem rodando.
- **Terminais lado a lado:** arraste o cabeçalho até a borda de outro painel para dividir a tela, use tela cheia e pule entre agentes com Alt+1 a Alt+9.
- **Configurações:** viraram um diálogo sobre o app, com busca e tópicos (Aparência, Agentes, Contas e limites, Integrações, Privacidade, Voz, Atalhos e outros).
- **MCP:** um catálogo instala e testa servidores sem terminal, com OBS, Zernio e GitHub, e você escolhe quais cada agente recebe.
- **n8n:** instale e ligue o n8n pelo app, veja as execuções recentes num bloco e deixe os agentes listarem, criarem e rodarem workflows.
- **Contas e modelos:** a lista de modelos é a da conta escolhida, com a versão real ao lado do apelido, e o app avisa quando um modelo vai sair de linha.
- **Limites e uso:** uma tela só diz qual conta usar agora, quanto falta e quem está gastando.
- **GitHub:** várias contas ao mesmo tempo, escolhidas por agente.
- **Presets:** levam prompts, campos para preencher na abertura e as ferramentas que exigem.
- **Pergunta rápida:** a caixa Perguntar consulta uma IA sem abrir terminal.
- **Tarefas Notion:** o Painel ganhou o botão "Abrir pasta" nos repositórios que têm pasta local.
- **Tarefas Notion:** o botão "Exportar" salva a tabela que está na tela em CSV, Markdown ou Excel, com o filtro, a busca, a ordem e as colunas escolhidas.
- **Cofre:** chaves e tokens ganharam uma cópia no cofre do sistema operacional.
- **Agente em horário marcado:** defina os horários e um pedido fixo nos detalhes do bloco. Na hora, o app avisa e só envia quando você clica em Rodar.
- **Orquestrador:** o teto de custo vale também para os agentes Claude abertos em terminal, "Agentes no total" conta os últimos "Minutos de execução", e as tasks que esperam vaga podem abrir sozinhas. O campo "Tokens de contexto" saiu, porque não limitava nada.
- **Relatórios:** em Limites e uso, a aba Resumo mostra dia, semana, mês, ano ou um intervalo, o modelo e o esforço usados e o que cada agente entregou. Dá para gerar o relatório da sessão e exportar o registro em CSV ou JSON.
- **Limites do Claude:** com a tela aberta, as contas se atualizam sozinhas a cada 5 minutos, sem reler o seu histórico de conversas.
- **Aprovações:** ao recusar um pedido, você pode escrever o motivo, e o agente o recebe.
- **Conversas:** "Escolher outra conversa" mostra o nome de cada uma e esconde as vazias. A busca do Chat acha também as antigas e as arquivadas.
- **Canvas:** "Tirar do grupo" no botão direito do bloco, e atalhos e gestos visíveis nos próprios controles.
- **Notion:** um interruptor em Configurações > Agentes entrega aos agentes novos as instruções de registro no Notion (desligado por padrão).
- **Catálogo de MCPs:** explica por que o Fetch e o Google Flow não são oferecidos.
- **Permissões:** o Chat e o painel do Orquestrador mostram o modo em vigor. O Claude também pode pedir permissão no Chat (a opção vem desmarcada), o pedido ganhou "Aprovar tudo desta sessão", e os presets do Claude têm "Parar nas ações de risco".
- **Remote Control:** o cartão do bloco diz quando está ligado e abre a sessão no navegador.
- **Lote pelo Notion:** marque várias tasks no bloco Tarefas Notion e use "Abrir lote" para abrir um agente para cada uma.
- **Sessões de fora:** Limites e uso mostra, marcadas como "Externa", as sessões do Claude abertas fora do app.
- **Assunto e motivo:** a gaveta e a lista Elementos dizem o assunto de cada agente e por que ele parou.
- **Atalhos:** a lista da tecla ? traz todos os atalhos do app e os seus, e também abre pelo menu Ajuda.
- **Arquivos .fxcanvas:** duplo clique abre o app e oferece importar aquele canvas, com confirmação.
- **Acesso dos agentes:** um seletor no Chat e no Orquestrador escolhe entre acesso total (padrão), só editar no projeto e só ler.
- **Revisões:** o canvas mostra as revisões entre produtor e checador. Quando uma trava após três recusas, você libera a nova rodada com um clique.
- **Pastas do agente:** as pastas liberadas valem também para Codex e Gemini, e o "Só ler" do Claude protege pastas com colchete no nome.
- **Falha no n8n:** o sino avisa quando um workflow falha, mesmo com o bloco de execuções fora da tela. Ao instalar o n8n, uma barra mostra quantos MB já baixaram.
- **Rede da Página Web:** o agente pode pedir o log de rede completo, com a sua permissão e com senhas, cookies e tokens escondidos.
- **CLI do Notion:** quando ela falta ou está antiga, "Enviar para agente" oferece instalar pelo pipx e continua o envio.
- **System Design:** um projeto sem guias próprios pergunta se deve seguir o Felixo (back-end), o Doktor (front-end) ou os dois.
- **OpenCode e Hermes:** dois agentes novos no canvas, para quem já os tem instalados. Se faltar, o bloco mostra o comando oficial de instalação.
- **Celular Android:** nova ferramenta do canvas que espelha a tela do celular (scrcpy) e transforma uma captura em bloco de imagem que os agentes conseguem abrir.
- **Catálogo de MCPs:** entraram a Stripe (só leitura, com login no navegador), a ElevenLabs (com o preset Narrador) e a conexão do OBS Studio sem copiar a senha (com o agente "Diretor de live").
- **Saúde dos MCPs:** o bloco do agente mostra quantos conectores estão prontos, o cadastro diz por que um falhou, e o app pode manter no ar um servidor compartilhado.
- **Domínios .br:** pergunte ao agente quando o seu domínio vence e onde está o DNS, e acompanhe em "Meus domínios", com aviso no sino 60, 30 e 7 dias antes.
- **Contas do Gemini por chave:** cadastre uma chave da API do Gemini ou do Vertex AI no campo Conta. Ela fica cifrada e vai só para o terminal daquela conta.
- **Custo:** a aba soma também o Codex, por projeto, modelo e dia, e abre mais rápido da segunda vez em diante.
- **Scripts da Página Web:** veja, leia, ligue, desligue e remova em Configurações → Navegador. O bloco mostra quais rodaram na página.
- **Plugins:** adicione e remova marketplaces do Claude Code e do Codex, só na conta escolhida.
- **Várias telas:** cada tela do canvas tem a sua própria seleção, o menu do clique direito e o botão de tela cheia. As telas extras e as janelas destacadas seguem o tema e o Modo Performance.
- **Atalhos:** as teclas de pular entre agentes, mudar de painel e ampliar o painel podem ser trocadas em Configurações → Atalhos. O cartão do agente ganhou "Abrir ao lado".
- **CLIs:** dá para cancelar uma instalação em andamento e para desligar a instalação automática em Configurações → Geral.
- **Time de agentes:** "Abrir como time" cria um plano compartilhado, ligado aos quatro agentes. Os presets guardam também as pastas liberadas.
- **Reabrir arquivo do canvas:** textos de blocos removidos voltam por "Novo bloco → Reabrir arquivo do canvas…".
- **Arquivos no painel Projetos:** "Abrir uma pasta…" navega em qualquer pasta sem cadastrá-la como projeto. O caminho no alto é clicável, há visualização em árvore, lista com detalhes e ícones com miniatura, dá para ordenar, filtrar pelo nome e mostrar os ocultos, e um clique no arquivo mostra os botões Editor, Rodar, No canvas e VS Code (antes o clique já abria ou rodava; agora isso é o duplo clique).
- **Também:** áudio e vídeo tocam no bloco de arquivo, um gerador monta prompts a partir do objetivo e do contexto, e a mesma mensagem pode ir para vários agentes de uma vez.

### Correções

- **Source Control:** descartar um arquivo com colchete no nome (como `[id].tsx`) não apaga mais junto o arquivo vizinho, e uma linha removida que começa com `--` voltou a aparecer no diff. Descartar um arquivo novo agora o manda para a lixeira, em vez de apagar de vez.
- **Tarefas Notion:** sair da vista e voltar não recarrega mais o bloco. A lista, a busca, a rolagem e a edição pela metade ficam como estavam, e a atualização acontece por trás.
- **Seleção no painel Prompts:** os prompts marcados continuam marcados ao fechar e abrir o painel ou o app. "Desmarcar todos" limpa a seleção.
- **Mudar a ordem no painel Elementos:** arrastar uma linha voltou a funcionar, também com um agente por pasta: nesse caso a pasta inteira muda de lugar.
- **Pedidos aos agentes:** o texto enviado pelo app parte sozinho, sem esperar um Enter seu, e um envio vazio não responde mais uma pergunta do agente.
- **Prazo no painel do Notion:** não aparece mais um dia antes, e editar uma tarefa grava só o que você mudou.
- **Excalidraw:** abre no idioma do app.
- **Pedido de permissão:** o app podia apertar Enter de novo depois de enviar um pedido ao Claude, o que aprovaria uma permissão aberta nesse instante. Não acontece mais.
- **O app fechava sozinho no Windows:** acontecia quando vários terminais terminavam quase juntos, e levava todos os agentes. Não acontece mais.
- **Linux ARM:** os terminais abrem.
- **Memória no Windows:** cada terminal que terminava sozinho deixava cerca de 9 MB presos até fechar o app. Agora devolve tudo.
- **Ajuda:** a novidade da cadeia de contas aponta o lugar certo, em Configurações.
- **Ditado pela nuvem:** o modelo padrão agora é o `gpt-transcribe` (US$ 0,0045 por minuto). A OpenAI desliga o `whisper-1` e os `gpt-4o…transcribe` em 26/02/2027: quem usa um deles no endereço da OpenAI passa sozinho para o novo e vê o aviso de preço mais uma vez. Em outro provedor, nada muda.
- **Canvas depois do Chat:** ele volta na posição e no zoom em que você o deixou, em vez de reenquadrar todos os blocos.
- **Diálogos encolhidos:** em Projetos, Notas, Exportar, Automações, Skills e Code, o que não cabe passa a rolar por dentro, sem ficar cortado nem coberto. Em janela estreita, a lista de notas fica acima do editor em vez de sumir.
- **Conversa certa ao reabrir:** se você trocou de conversa dentro do Claude com `/resume` ou `/clear`, é essa que volta quando o app reabre ou atualiza. Antes voltava a primeira do bloco, em geral vazia.
- **Mensagens ao Codex:** o que o app manda a um agente do Codex (pedido do Diagrama, passagem de responsabilidade, retomada, mensagem a vários agentes) é enviado na hora. Antes ficava escrito na entrada dele, esperando você apertar Enter.
- **Retomar workflow:** os agentes voltam sempre na ordem das ligações. Às vezes, ao reabrir o app, a ordem vinha trocada.
- **Ditado pelo botão do microfone:** clicar no microfone, ou em descartar, não fecha mais o terminal aberto ao lado: o texto ditado entra nele e o Enter seguinte já é do terminal. Antes o texto ia para a área de transferência.
- **Passar responsabilidade:** o Tab chega às alças que mudam o tamanho do diálogo.
- **Mac:** o app baixado deixa de aparecer como "danificado" e volta a se atualizar sozinho. Quem já o tem precisa baixar o .dmg mais uma vez. Depois de cada atualização, o Mac pede a senha do chaveiro.
- **Limites e uso:** atualizar uma conta mexe só nela e responde em poucos segundos, também para quem tem muito histórico no Claude.
- **Iniciar com o sistema no Linux:** funciona também no AppImage.
- **Linux:** o terminal volta a abrir no Ubuntu 24.04. Os pacotes anteriores pediam um sistema mais novo.
- **Claude instalado fora do app:** a atualização também funciona com o app aberto pelo ícone no Mac, com o instalador oficial no Windows e com o pnpm mais novo.
- **Computador sem Node:** o consumo do Claude aparece também nele. No Windows, a linha de status que você personalizou volta a sair certa.
- **Limites do Claude:** a primeira medição conta logo depois de ligar a coleta, e o app diz por que veio sem os limites.
- **Notion:** "Adicionar" cria outra conexão em vez de trocar a escolhida, e as tarefas de uma conta não ficam à vista depois de mudar para outra.
- **Chat:** o Gemini responde também com conta por chave de API, o pedido do Codex diz quais arquivos ele quer mudar, e no Mac não aparece mais "kill EPERM".
- **Janelas destacadas:** ao Sair com agente rodando, elas esperam a sua resposta, e o "Manter por cima" volta depois de reabrir.
- **Links no terminal:** dentro do Claude Code e do Codex, clicar num link abre o menu do app, em vez de ir direto ao navegador.
- **Limites sem internet:** o Claude aparece como sem rede, em vez de mostrar um número antigo como se fosse de agora.
- **Avisos do sistema:** no Windows 11, o aviso aparece também com o app minimizado.
- **Skills no Windows:** o terminal do Claude encontra o comando `felixo`.
- **Conversa certa ao reabrir:** um agente aberto logo depois de fechar outro na mesma pasta podia retomar, no dia seguinte, a conversa do agente fechado. Agora cada bloco guarda a sua.
- **Limites do Claude:** o painel volta a mostrar a barra de 7 dias, que sumia com o Claude mais novo, e espera mais por quem tem muito histórico.
- **Várias telas:** o desenho feito numa tela extra não some mais, o traço acompanha o mouse nela, e o bloco de arquivo continua se atualizando depois que ela fecha.
- **Contas do Codex:** com um Codex antigo, o terminal de uma conta própria volta a abrir.
- **Agentes:** no Linux, um agente que fecha logo ao abrir aparece como encerrado, em vez de "aguardando".
- **Escritor de tasks:** começa a trabalhar nas anotações sem perguntar o que fazer, e escolher de novo o mesmo database não trava o botão de abrir.
- **Gemini no Chat:** ele volta à própria conversa no Chat, em vez de reenviar o histórico a cada mensagem.
- **Durante o Limpar:** as teclas Delete e Q não mexem mais no canvas.
- **Tutorial:** o cartão não cobre mais os botões, e a Ajuda lembra o passo em que você parou.
- **Desenhos:** YouTube, Gist, Reddit, Figma e val.town abrem dentro do desenho; o que não pode abrir mostra um cartão com "Abrir no navegador".
- **Tema claro:** exemplos dentro dos campos, horários e tamanhos de arquivo ficaram legíveis.
- **Página Web:** ao mudar de janela ela mantém voltar e avançar, a rolagem e os campos preenchidos, menos senhas.
- **Leitor de tela:** o menu de links diz para onde o link leva, e o primeiro pedido de troca de provedor no Chat é lido.
- **Caixa Perguntar:** a resposta não fica mais presa em "Parar", "Continuar como agente" abre o formulário e, no Windows, "Parar" encerra o Claude de verdade.
- **App que se recarregava sozinho:** acontecia ao abrir o Chat poucos segundos depois de iniciar.
- **Orquestrador:** parar uma conversa encerra tudo; nenhum sub-agente nasce depois.
- **Contas:** escolher de novo o mesmo agente não volta mais para o "Login do sistema". No macOS, uma chave de API no `.zshrc` não entra mais no terminal de uma conta com login próprio.
- **Página Web:** sites que verificam antes de pedir câmera, microfone, localização ou notificações agora conseguem perguntar. O clique do agente não erra mais o campo, e campos de cartão pedem a sua confirmação também quando só o rótulo os identifica.
- **Gaveta:** arrastar a divisória não empilha mais os painéis, e abrir a barra lateral ou a lista Elementos não fecha o terminal.
- **Desenhos:** com o canvas afastado, o Excalidraw ocupa o bloco inteiro e o traço sai debaixo do ponteiro.
- **Tela cheia do terminal:** os pedidos de aprovação aparecem por cima, e recolher não deixa mais a janela escura.
- **Atalhos:** dá para ver o aviso ao gravar uma combinação que o app já usa, e no macOS os atalhos com Option são gravados pela tecla.
- **Configurações:** dá para percorrer tudo pelo teclado, e mudar "Agentes nascem com acesso total" vale já para o próximo agente.
- **Linux:** o pacote `.deb` mostra o ícone do app no lançador, e no GNOME sem ícones de bandeja o X pergunta em vez de sumir com o app.
- **Contexto do agente:** o que você escreve em seguida não cola mais no nome do arquivo.
- Uma nota editada logo antes de fechar o app não se perde mais.
- Se o terminal for encerrado no meio de um texto grande, o app não diz mais que o texto foi enviado. O aviso de "enviado sem o arquivo de contexto" também não aparece quando o terminal recusou o texto.
- Chaves, tokens e senhas são escondidos do mesmo jeito em todo o app, inclusive nos erros do Git e no que os agentes leem do canvas.
- Os menus "Ligar agente" e de cor da moldura não saem mais do bloco nem da janela.
- O Ctrl+K se apresenta como busca de blocos e, apertado de novo, volta o cursor ao campo.
- Um prompt do catálogo que você editou aparece uma vez só no Chat, com o botão "Restaurar padrão".
- As CLIs instaladas pelo app são consertadas na abertura quando ficam incompletas, e a versão anterior volta se a atualização falhar.
- As últimas colunas do terminal não saem mais cortadas, e a barra de rolagem aparece sozinha no Claude Code e no Codex.
- Recolher a gaveta do terminal não apaga mais o que você estava digitando.
- Com o canvas travado, os botões de remover aparecem desativados e dizem o motivo.
- Um preset recebido de outra pessoa chega sempre com o acesso total desligado, e o app avisa quais prompts faltam.
- Exportar um prompt em .md leva os campos do gerador, e ele continua com "Editar no gerador" depois de importado.
- O painel de aprovações mostra quando o Claude Code para pedindo permissão no terminal, com um botão para ir até ele, e os avisos de horário agendado.
- O app volta a perceber o limite de 5 horas do Claude mais novo e a oferecer a troca de conta.
- Passar responsabilidade ou trocar de conta com o Claude em tela cheia leva a conversa inteira, com senhas e chaves mascaradas.
- A pergunta de um agente aparece também no Chat e fica por cima das outras janelas.
- O que o orquestrador do Chat abre sozinho não usa mais ferramentas nem acesso total, e pedir "sem abrir agentes" é respeitado. O Chat avisa quando a mensagem vai usar outro modelo.
- Um aviso antigo sem ler não faz mais você perder o pedido de permissão seguinte. O "Terminou" do sistema só aparece depois de 60 segundos de trabalho (ajustável).
- Os avisos de baixo ficam empilhados no canto direito, e os painéis não se cobrem mais com a gaveta do terminal aberta.
- Arrastar a borda de um painel deixa os blocos parados e ajusta a vista ao soltar. Com o Modo Performance ou "reduzir movimento", o zoom não tem animação.
- "Workflow interrompido" mostra também os agentes sem conversa associada, com um atalho para cada bloco.
- No Mac, fechar a janela encerra o app e os agentes, perguntando antes se houver terminal ativo.
- O Fetch All ajusta sempre ao processador quantos repositórios analisa ao mesmo tempo.
- O leitor de tela lê os passos do tutorial e os avisos do cartão do terminal.
- No Painel de Tarefas Notion, a marca "pasta local" muda na hora.
- O erro ao abrir um arquivo de contexto não mostra mais o caminho da sua pasta de usuário.
- Se o orquestrador bate o limite da conta no meio de uma tarefa, o Chat oferece trocar de conta e refaz só aquele passo. Os outros erros dele aparecem na hora.
- Quando a espera do uso extra do Claude vence, a conta só volta a ser usada com o seu "Sim, pode usar".
- "Passar responsabilidade" esconde também a senha que o agente quebrou em várias linhas, e o diagnóstico para o suporte não leva mais texto cru das ferramentas.
- Quando um agente encerra, o painel avisa e mostra o botão Reiniciar. Relançar um preset traz o contexto de volta sem repetir o primeiro pedido.
- Na revisão entre agentes, quem produziu o trabalho não aprova o próprio resultado.
- No Windows, o coordenador consegue pedir agentes com o contexto completo de cada task.
- Em janela estreita, a lista Elementos não tapa mais o botão Enquadrar, e a busca do topo não passa por cima do nome do app. O menu de perfil da Página Web fecha quando o canvas se move.
- Tarefas Notion: abrir um cartão mostra todas as tarefas dele, e o bloco lembra que você desligou a sincronização automática.
- Com o MCP do n8n em todo agente, as instruções oficiais do n8n vão junto.
- Links com endereço internacional inválido são recusados também pelo processo principal.
- Quando a saída de uma execução passa de 256 MB, a exportação avisa que o começo foi descartado.
- Ao limpar o canvas, dá para apagar também o histórico salvo dos terminais (a opção vem desmarcada).
- Abrir o terminal na lateral não carrega mais todos os blocos do canvas de uma vez.
- Na prévia de Markdown, um atalho dentro de um projeto não carrega mais imagem de outra pasta.
- Terminais pequenos com retomada pendente mostram uma linha com "Ver opções", em vez de botões cortados.
- Com o computador lento, o app não manda mais um Enter repetido que podia enviar o contexto inicial ao Claude sem você pedir.
- Limites: quando o tempo não dá para todas as contas, a rodada seguinte começa pelas que estão há mais tempo sem consulta. A leitura do Codex funciona também com a pasta temporária de caminho muito comprido.
- A aba Custo cobra o preço certo do Claude Haiku 5.5 em pedidos grandes e avisa que conversas já apagadas pelo Claude Code não entram na soma.
- Com três avisos abertos numa janela estreita, o de cima não sai mais da tela.
- Se a interface quebrar logo ao abrir, a tela "A interface não conseguiu carregar" aparece, em vez de "Carregando a interface…" para sempre.
- Windows: corrigida uma queda do app que podia acontecer ao fechar vários terminais de uma vez. Sem o Node instalado, o Gemini abre num terminal de verdade.
- O último traço do desenho Excalidraw não se perde mais ao ir para o Chat, recarregar ou fechar o app. Exportar um desenho leva só os caracteres usados da fonte.
- O bloco avisa quando o agente não consegue ler o contexto entregue pelo app, e o Gemini continua como "Trabalhando" enquanto pensa sem escrever.
- A atualização das CLIs não falha mais por um aviso do npm, não volta uma CLI para versão antiga quando o servidor está fora, e não fica presa em "Instalando". Fechar o app interrompe a instalação em andamento.
- Limites: um login de CLI travado desiste em 15 segundos.
- Um agente Claude não recebe mais em dobro as skills de Word, PowerPoint, Excel e PDF que a conta dele já tem.
- O teto de gasto do workspace no Codex 0.180 é reconhecido como cobrança.

Ficaram de fora os ajustes internos de testes, de integração contínua e de release. Estão no `git log`.

## Atualização de 25 de novembro de 2026 (reúne o que entrou desde 18/11)

### Novidades

- **Navegador:** o agente controla o bloco Página Web com rolagem, teclas e logs de console, navegação e rede. Qualquer modelo pode usar isso.
- **Scripts de página:** o bloco Página Web aceita scripts de usuário, no estilo do Tampermonkey.
- **Orquestrador:** um coordenador pede um agente por task, e o app abre os terminais depois que você aceita o plano, dentro dos limites. O painel também aceita um lote de tasks, com um grupo de terminais e o progresso de cada task no canvas.
- **Agentes:** o resultado do produtor só é liberado depois que o checador aprova, e as recusas ficam registradas.
- **Retomada:** um workflow multiagente interrompido guarda um ponto de salvamento por agente e ganha o botão Retomar workflow.
- **Prompts:** o app pode oferecer o WORKFLOW 3.0 no contexto inicial. A opção liga e desliga nas Configurações.
- **Terminais:** a leitura dos terminais reconhece o Gemini CLI. Um aviso no bloco do Gemini explica a recusa da conta pessoal e indica a Antigravity.
- **Esforço:** o rótulo do terminal mostra o esforço escolhido, depois do modelo.
- **Painel Notion:** a database de detalhes recarrega sozinha a cada 10 minutos, e o cartão mostra se o repositório tem pasta local.
- **Openia:** o app avisa quando o Openia instalado é anterior à versão 0.2.0.
- **Canvas:** a gaveta encolhe até 320 px em janela estreita, e uma dica ensina a fixar Prompts e Skills.
- **Performance:** quando o processo de GPU cai, o app recomenda o modo compatível.

### Correções

- Ações do canvas que falhavam sem aviso agora mostram a falha, em vez de sumir ou parecer bem-sucedidas.
- Uma falha ao carregar um bloco fica contida e não derruba o resto do canvas.
- O selo de plano do Codex mostra o plano da conta, não o nível do limite.
- O Codex sobe mesmo com uma pasta de perfil de caminho longo.
- Foco, teclado e nomes acessíveis em menus e painéis do canvas.

Ficaram de fora os ajustes internos de testes, de integração contínua e de release. Estão no `git log`.

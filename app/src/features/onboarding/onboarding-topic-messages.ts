/**
 * Textos dos tours por assunto (`onboarding-topic-tours.ts`), somados a `PT_BR` e
 * `EN` em `onboarding-messages.ts`. Cada passo diz para que serve e dá um
 * exemplo, em linguagem simples. Mesmo orçamento do resto: título até 32, corpo
 * até 240 caracteres, e o corpo cita o nome do controle como está na tela.
 */
export const TOPIC_PT_BR = {
  // Linha a mais quando o controle está escondido
  'dica.criar': 'Para ver o botão, abra a seção Criar.',
  'dica.ferramentas': 'Para ver o botão, abra a seção Ferramentas.',
  'dica.menu': 'Para ver no lugar certo, abra o menu do canvas.',
  'dica.puck': 'A lista de elementos está recolhida neste botão.',
  'dica.canvas': 'Os agentes também aparecem como blocos no canvas.',
  'dica.zoom': 'Os botões ficam no canto de baixo do canvas.',
  'dica.minimapa': 'Ele fica num canto do canvas quando há espaço na janela.',

  // Agentes
  'tour.agentes.titulo': 'Agentes',
  'passo.agentes-abrir.titulo': 'Abrir um agente',
  'passo.agentes-abrir.corpo':
    'O botão Agente abre um terminal com uma IA que faz tarefas no seu computador. A seta ao lado escolhe a IA, o modelo e a pasta. Ex.: abra um na pasta do seu site e peça “conserte o menu no celular”.',
  'passo.agentes-permissoes.titulo': 'O que ele pode fazer sozinho',
  'passo.agentes-permissoes.corpo':
    'Na seta do Agente, escolha se ele pergunta antes de agir ou tem acesso total. Ex.: numa pasta importante, deixe perguntando; numa pasta de testes, dê acesso total para ele não parar a cada passo.',
  'passo.agentes-varios.titulo': 'Vários ao mesmo tempo',
  'passo.agentes-varios.corpo':
    'Na seta do Agente dá para abrir um time, separar o agente numa cópia do projeto ou rodá-lo na nuvem. Ex.: um escreve e outro confere, sem um atrapalhar o outro.',
  'passo.agentes-falar.titulo': 'Falar com o agente',
  'passo.agentes-falar.corpo':
    'Em Elementos fica a lista de agentes e blocos. Clique num agente para abrir a gaveta com o terminal dele, escreva o pedido e aperte Enter. Ex.: veja quem ainda trabalha e quem já terminou.',
  'passo.agentes-gaveta.titulo': 'Dentro da gaveta',
  'passo.agentes-gaveta.corpo':
    'Na gaveta, segure o nome de outro agente em Elementos e solte na borda para dividir a tela, ou use o +. O ⋯ copia, busca ou reinicia, e a aba Leitura formata a resposta. Ex.: compare dois lado a lado.',
  'passo.agentes-avisos.titulo': 'Quando ele chama você',
  'passo.agentes-avisos.corpo':
    'Notificações mostra quem terminou ou espera sua resposta, e Alt+N (Option+N no Mac) vai ao próximo. Ex.: deixe três trabalhando, faça outra coisa e volte quando o sino acender.',
  'passo.agentes-voltar.titulo': 'Fechar e voltar depois',
  'passo.agentes-voltar.corpo':
    'Ao reabrir o app, cada agente volta à conversa dele (na dúvida, o app pergunta). Abra um por Elementos e, em Ver detalhes do terminal, marque um horário para repetir um pedido. Ex.: às 9h, “procure erros”.',

  // Prompts, Skills, presets e modelos
  'tour.receitas.titulo': 'Prompts, Skills e presets',
  'passo.receitas-prompts.titulo': 'Pedidos prontos',
  'passo.receitas-prompts.corpo':
    'Prompts guarda pedidos que você repete. Um clique escreve o texto no agente aberto, sem enviar, para você revisar e apertar Enter. Ex.: “revise o código antes de eu publicar”.',
  'passo.receitas-skills.titulo': 'Ensinar um jeito de fazer',
  'passo.receitas-skills.corpo':
    'Skills são instruções que ensinam o agente a fazer um tipo de tarefa. As do sistema vão para todo agente novo. Ex.: com a de planilhas, ele monta um Excel sem você explicar como.',
  'passo.receitas-presets.titulo': 'Agente sob medida',
  'passo.receitas-presets.corpo':
    'Presets de agente guarda a receita de um agente (IA, modelo e instruções) para abrir igual com um clique. Ex.: um “Revisor” que você chama antes de entregar um trabalho.',
  'passo.receitas-modelos.titulo': 'Quais IAs existem',
  'passo.receitas-modelos.corpo':
    'Modelos lista as IAs cadastradas no app e deixa remover as que você não usa. Ex.: conferir se o Claude já aparece antes de abrir um agente.',

  // Notas e arquivos
  'tour.notas.titulo': 'Notas e arquivos',
  'passo.notas-bloco.titulo': 'Escrever no canvas',
  'passo.notas-bloco.corpo':
    'Novo bloco cria um arquivo de texto no canvas ou abre um que já existe. Ex.: escreva ali o plano do trabalho, com o que precisa ser feito e o que não pode mudar.',
  'passo.notas-ligar.titulo': 'Entregar o texto ao agente',
  'passo.notas-ligar.corpo':
    'No bloco criado por Novo bloco, clique em Ligar agente (ou puxe uma linha até ele): o agente é avisado e passa a ler e editar o texto. Ex.: o mesmo plano para dois agentes seguirem.',
  'passo.notas-notas.titulo': 'Lembretes e desenhos',
  'passo.notas-notas.corpo':
    'Notas junta os lembretes do canvas e as notas salvas, e cria notas, desenhos e diagramas. Ex.: anote uma ideia sem parar o que está fazendo, ou desenhe o caminho das telas de um site.',
  'passo.notas-imagem.titulo': 'Ver uma imagem',
  'passo.notas-imagem.corpo':
    'Abrir imagem põe uma foto ou captura de tela no canvas, como referência. Para mandar uma a um agente, cole no terminal dele com Ctrl+V (Cmd+V no Mac). Ex.: o print de um erro.',
  'passo.notas-gerar.titulo': 'Criar uma imagem',
  'passo.notas-gerar.corpo':
    'Gerar imagem cria uma figura pela sua descrição e a põe no canvas. Usa um serviço pago, com a sua chave, e mostra o preço antes de gastar. Ex.: “ícone simples de uma padaria”.',
  'passo.notas-pagina.titulo': 'Um site dentro do canvas',
  'passo.notas-pagina.corpo':
    'Página Web abre um site num bloco, com navegador de verdade. Um agente só olha ou clica nele se você permitir. Ex.: deixe à vista o site que ele está mudando e confira o resultado.',

  // Organizar o canvas
  'tour.organizar.titulo': 'Organizar o canvas',
  'passo.organizar-arrumar.titulo': 'Arrumar tudo',
  'passo.organizar-arrumar.corpo':
    'Em Organizar, o botão Organizar põe os agentes em fileiras (a seta separa por projeto) e Enquadrar mostra tudo de uma vez. Ex.: depois de abrir vários, um clique acha todos.',
  'passo.organizar-selecionar.titulo': 'Marcar ou arrastar',
  'passo.organizar-selecionar.corpo':
    'Em Organizar, Selecionar/Mover troca o arrasto (tecla Q): marcar blocos ou andar pela tela. Ex.: marque três blocos antigos e aperte Delete. Cuidado: não há como desfazer.',
  'passo.organizar-grupos.titulo': 'Juntar por assunto',
  'passo.organizar-grupos.corpo':
    'Grupo cria uma moldura: arraste blocos para dentro e eles andam juntos. Ex.: um grupo para cada cliente, com o agente, as notas e o site dele.',
  'passo.organizar-buscar.titulo': 'Achar qualquer coisa',
  'passo.organizar-buscar.corpo':
    'Buscar (Ctrl+K, ou ⌘K no Mac) procura blocos, notas e o que os terminais escreveram, e leva você até lá. Ex.: digite “erro” para descobrir qual agente falou nisso.',
  'passo.organizar-zoom.titulo': 'Zoom e cadeado',
  'passo.organizar-zoom.corpo':
    'Os botões de zoom ficam no canto de baixo: − e + afastam e aproximam, um enquadra tudo e o cadeado impede mover ou apagar blocos sem querer. Ex.: trave antes de mostrar a sua tela.',
  'passo.organizar-mapa.titulo': 'Mapa em miniatura',
  'passo.organizar-mapa.corpo':
    'O Mini Map mostra o canvas inteiro em miniatura: arraste nele para andar e role para aproximar. Ex.: num quadro grande, volte ao grupo certo sem procurar.',
  'passo.organizar-telas.titulo': 'Usar outro monitor',
  'passo.organizar-telas.corpo':
    'Telas abre o mesmo canvas em outro monitor. Pelo botão direito, um bloco também vai para uma janela só dele. Ex.: os agentes numa tela e o site em que trabalham na outra.',
  'passo.organizar-guardar.titulo': 'Guardar e levar o canvas',
  'passo.organizar-guardar.corpo':
    'Exportar canvas salva o quadro num arquivo, e Importar canvas o traz de volta. Ex.: levar para outro computador, ou guardar antes de usar Limpar, no rodapé, que apaga tudo.',

  // Source Control
  'tour.git.titulo': 'Source Control',
  'passo.git-mudancas.titulo': 'Ver o que mudou',
  'passo.git-mudancas.corpo':
    'Source Control mostra o que mudou nos arquivos de um projeto que usa Git. Ex.: depois de um agente trabalhar, veja o que ele alterou antes de aceitar a mudança.',
  'passo.git-versoes.titulo': 'Guardar versões',
  'passo.git-versoes.corpo':
    'No Source Control você também guarda uma versão (commit) do projeto, com um recado, para saber o que mudou e quando. Ex.: guarde uma antes de pedir uma mudança grande.',
  'passo.git-todos.titulo': 'Todos os projetos juntos',
  'passo.git-todos.corpo':
    'Fetch All confere vários projetos Git de uma vez e mostra quais estão atrasados. Só baixa ou envia depois que você confirma. Ex.: ao começar o dia em outro computador.',

  // Projetos e arquivos
  'tour.projetos.titulo': 'Projetos e arquivos',
  'passo.projetos-pastas.titulo': 'Suas pastas de trabalho',
  'passo.projetos-pastas.corpo':
    'Projetos guarda as pastas do computador onde os agentes trabalham. Adicione uma vez e escolha ao abrir um agente. Ex.: a pasta “Site da padaria”.',
  'passo.projetos-arquivos.titulo': 'Ver e editar arquivos',
  'passo.projetos-arquivos.corpo':
    'Em Projetos dá para abrir qualquer pasta e ver os arquivos em árvore, lista ou ícones. Um clique escolhe o arquivo; o duplo clique abre para ler ou editar. Ex.: conferir o texto de uma página.',
  'passo.projetos-agentes.titulo': 'Cada agente na sua pasta',
  'passo.projetos-agentes.corpo':
    'O agente trabalha na pasta escolhida ao abri-lo; cadastre as suas em Projetos. Sem projeto, ele abre em modo Local. Ex.: um agente no site e outro no aplicativo, sem misturar.',

  // Notion e operação
  'tour.operacao.titulo': 'Notion e operação',
  'passo.operacao-notion.titulo': 'Suas tarefas do Notion',
  'passo.operacao-notion.corpo':
    'Tarefas Notion traz as tarefas do seu Notion para o canvas, com quanto falta em cada projeto. É preciso conectar o Notion uma vez. Ex.: escolha uma tarefa e peça a um agente para fazê-la.',
  'passo.operacao-n8n.titulo': 'Automações do n8n',
  'passo.operacao-n8n.corpo':
    'Execuções do n8n mostra, para quem usa o n8n, as automações que rodaram e as que falharam. Ex.: perceber que o envio automático de pedidos parou.',
  'passo.operacao-orquestrador.titulo': 'Um agente que divide tarefas',
  'passo.operacao-orquestrador.corpo':
    'Orquestrador define as regras de um agente que divide o trabalho entre outros: quantos, com quais IAs e o que podem fazer. Ex.: no máximo 3 de cada vez.',
  'passo.operacao-pedidos.titulo': 'Você aprova',
  'passo.operacao-pedidos.corpo':
    'Pedidos de escrita junta o que um agente quer escrever numa nota ou mandar a outro agente. Nada acontece sem o seu sim. Ex.: um agente passando o resultado para outro.',
  'passo.operacao-plugins.titulo': 'Extras das IAs',
  'passo.operacao-plugins.corpo':
    'Plugins instala extras no Claude, no Codex ou no Gemini, em cada conta. Ex.: um plugin de revisão de código, que os agentes daquela conta passam a ter.',
  'passo.operacao-android.titulo': 'Testar no celular',
  'passo.operacao-android.corpo':
    'Celular Android mostra o telefone ligado por cabo (com a depuração USB ligada), espelha a tela e tira capturas. Ex.: testar no aparelho o app que o agente está fazendo.',
  'passo.operacao-qa.titulo': 'Quando algo dá errado',
  'passo.operacao-qa.corpo':
    'QA Logger é o diário do que o app fez por dentro desde que abriu. Ex.: se um terminal não abrir, veja o erro aqui e conte a um agente ou a quem cuida do app.',

  // Contas e limites
  'tour.contas.titulo': 'Contas e limites',
  'passo.contas-uso.titulo': 'Quanto ainda dá para usar',
  'passo.contas-uso.corpo':
    'Limites e uso mostra quanto falta em cada conta de IA, quando renova e quem está gastando. Ex.: antes de uma tarefa grande, escolha a conta com mais folga.',
  'passo.contas-custo.titulo': 'Custo e histórico',
  'passo.contas-custo.corpo':
    'Limites e uso também traz as trocas de conta, o custo estimado, os preços e um resumo por período. Ex.: saber quanto a semana custaria se fosse paga por uso.',
  'passo.contas-contas.titulo': 'Mais de uma conta',
  'passo.contas-contas.corpo':
    'Crie contas ao configurar um agente e cuide delas em Configurações, Contas e limites. Ex.: uma do trabalho e outra pessoal, cada agente na sua.',
  'passo.contas-cadeia.titulo': 'Continuar em outra conta',
  'passo.contas-cadeia.corpo':
    'Em Configurações, Contas e limites, a cadeia de contas propõe outra conta quando uma chega ao limite; nada troca sem o seu sim. Vem desligada. Ex.: seguir o trabalho sem esperar.',

  // Voz e Perguntar
  'tour.voz.titulo': 'Voz e Perguntar',
  'passo.voz-ditado.titulo': 'Falar em vez de digitar',
  'passo.voz-ditado.corpo':
    'Ditar por voz (Ctrl+Shift+M, ou Cmd no Mac) passa a sua fala para o agente aberto, sem enviar: você revisa e aperta Enter. Ex.: explicar uma tarefa longa falando.',
  'passo.voz-preparar.titulo': 'Preparar o ditado',
  'passo.voz-preparar.corpo':
    'Em Configurações, Voz, escolha quem transcreve a sua fala, o microfone e o atalho. Há opções que usam uma chave paga. Ex.: conferir o microfone antes do primeiro ditado.',
  'passo.voz-perguntar.titulo': 'Uma dúvida rápida',
  'passo.voz-perguntar.corpo':
    'Perguntar responde sem abrir terminal; na primeira vez, escolha a IA em Configurações, Agentes. Ex.: “como escrevo um e-mail de cobrança?”. A resposta pode virar nota.',
  'passo.voz-chat.titulo': 'A tela antiga de conversa',
  'passo.voz-chat.corpo':
    'Chat é a tela de conversa antiga, com o histórico dela e o cadastro de modelos. Para trabalho novo, use os agentes do canvas. Ex.: reler uma conversa de semanas atrás.',

  // Configurações
  'tour.config.titulo': 'Configurações',
  'passo.config-onde.titulo': 'Onde se ajusta o app',
  'passo.config-onde.corpo':
    'Configurações reúne os ajustes por assunto, com uma busca no topo. O tour não abre nada: abra quando quiser. Ex.: digite “tema” para achar como deixar a tela clara.',
  'passo.config-aparencia.titulo': 'Aparência e velocidade',
  'passo.config-aparencia.corpo':
    'Em Configurações dá para mudar tema, estilo, zoom e idioma; num computador fraco, ligue o Modo Performance. Ex.: aumentar o zoom para ler melhor.',
  'passo.config-integracoes.titulo': 'Ligar outros programas',
  'passo.config-integracoes.corpo':
    'Em Configurações, Integrações, adicione conectores (MCP) para os agentes usarem outros serviços, como Gmail, Drive ou Stripe. Ex.: “resuma os e-mails de hoje”.',
  'passo.config-github.titulo': 'Contas do GitHub',
  'passo.config-github.corpo':
    'Em Configurações, GitHub, conecte suas contas e escolha a padrão; cada agente pode usar uma. Ex.: não misturar o GitHub do trabalho com o pessoal.',
  'passo.config-computador.titulo': 'O app e o computador',
  'passo.config-computador.corpo':
    'Em Configurações, Geral: abrir o app ao ligar o computador, ver as rotinas e desfazer o que um agente mudou no sistema. Ex.: voltar o tema que ele trocou.',
  'passo.config-avisos.titulo': 'Sons e avisos',
  'passo.config-avisos.corpo':
    'Em Configurações, Notificações, ajuste o som e o aviso do sistema para quando um agente chamar. Ex.: deixar mudo durante uma reunião.',
  'passo.config-atalhos.titulo': 'Teclas do app',
  'passo.config-atalhos.corpo':
    'Atalhos mostra as teclas do app e deixa criar as suas. Fora de um campo de texto, a tecla ? lista todas. Ex.: uma tecla para arrumar o canvas.',
  'passo.config-privacidade.titulo': 'Chaves, gastos e sites',
  'passo.config-privacidade.corpo':
    'Em Configurações, Privacidade mostra onde as chaves ficam e os avisos de custo; Navegador, o que cada site pode usar. Ex.: tirar o acesso de um site à sua câmera.',
} satisfies Record<string, string>

export const TOPIC_EN = {
  'dica.criar': 'To see the button, open the Create section.',
  'dica.ferramentas': 'To see the button, open the Tools section.',
  'dica.menu': 'To see it in place, open the canvas menu.',
  'dica.puck': 'The list of elements is collapsed into this button.',
  'dica.canvas': 'Agents also show up as blocks on the canvas.',
  'dica.zoom': 'The buttons sit at the bottom corner of the canvas.',
  'dica.minimapa': 'It sits in a corner of the canvas when the window has room.',

  'tour.agentes.titulo': 'Agents',
  'passo.agentes-abrir.titulo': 'Open an agent',
  'passo.agentes-abrir.corpo':
    'The Agent button opens a terminal with an AI that does tasks on your computer. The arrow next to it picks the AI, model and folder. E.g. open one in your site’s folder and ask “fix the mobile menu”.',
  'passo.agentes-permissoes.titulo': 'What it may do on its own',
  'passo.agentes-permissoes.corpo':
    'On the Agent arrow, choose whether it asks before acting or gets full access. E.g. in an important folder, let it ask; in a test folder, give it full access so it does not stop at every step.',
  'passo.agentes-varios.titulo': 'Several at once',
  'passo.agentes-varios.corpo':
    'On the Agent arrow you can open a team, keep the agent in its own copy of the project or run it in the cloud. E.g. one writes and another checks, without getting in each other’s way.',
  'passo.agentes-falar.titulo': 'Talk to the agent',
  'passo.agentes-falar.corpo':
    'Elements lists agents and blocks. Click an agent to open the drawer with its terminal, type your request and press Enter. E.g. see who is still working and who has finished.',
  'passo.agentes-gaveta.titulo': 'Inside the drawer',
  'passo.agentes-gaveta.corpo':
    'In the drawer, drag another agent’s name from Elements to an edge to split the screen, or use +. ⋯ copies, searches or restarts, and the Reading tab formats replies. E.g. compare two.',
  'passo.agentes-avisos.titulo': 'When it calls you',
  'passo.agentes-avisos.corpo':
    'Notifications shows who finished or waits for your answer, and Alt+N (Option+N on Mac) jumps to the next one. E.g. leave three working, do something else and come back when the bell lights up.',
  'passo.agentes-voltar.titulo': 'Close and come back',
  'passo.agentes-voltar.corpo':
    'Reopen the app and each agent returns to its conversation (if unsure, the app asks). Open one from Elements and, in View terminal details, set a time to repeat a request. E.g. 9 am, “look for errors”.',

  'tour.receitas.titulo': 'Prompts, Skills and presets',
  'passo.receitas-prompts.titulo': 'Ready-made requests',
  'passo.receitas-prompts.corpo':
    'Prompts keeps requests you repeat. One click types the text into the open agent, without sending, so you can review it and press Enter. E.g. “review the code before I publish it”.',
  'passo.receitas-skills.titulo': 'Teach a way of doing it',
  'passo.receitas-skills.corpo':
    'Skills are instructions that teach the agent a kind of task. The system ones go to every new agent. E.g. with the spreadsheet one, it builds an Excel file without you explaining how.',
  'passo.receitas-presets.titulo': 'A tailor-made agent',
  'passo.receitas-presets.corpo':
    'Agent presets keeps the recipe of an agent (AI, model and instructions) to open it the same way in one click. E.g. a “Reviewer” you call before handing in work.',
  'passo.receitas-modelos.titulo': 'Which AIs are there',
  'passo.receitas-modelos.corpo':
    'Models lists the AIs registered in the app and lets you remove the ones you do not use. E.g. check that Claude shows up before opening an agent.',

  'tour.notas.titulo': 'Notes and files',
  'passo.notas-bloco.titulo': 'Write on the canvas',
  'passo.notas-bloco.corpo':
    'New block creates a text file on the canvas or opens one that exists. E.g. write the work plan there, with what must be done and what must not change.',
  'passo.notas-ligar.titulo': 'Hand the text to an agent',
  'passo.notas-ligar.corpo':
    'On a block made with New block, click Link agent (or drag a line to the agent): it is told about it and can read and edit the text. E.g. the same plan for two agents to follow.',
  'passo.notas-notas.titulo': 'Reminders and drawings',
  'passo.notas-notas.corpo':
    'Notes gathers the canvas reminders and saved notes, and creates notes, drawings and diagrams. E.g. jot down an idea without stopping, or sketch the path between a site’s screens.',
  'passo.notas-imagem.titulo': 'See a picture',
  'passo.notas-imagem.corpo':
    'Open image puts a photo or screenshot on the canvas, for reference. To send one to an agent, paste it into its terminal with Ctrl+V (Cmd+V on Mac). E.g. a screenshot of an error.',
  'passo.notas-gerar.titulo': 'Make a picture',
  'passo.notas-gerar.corpo':
    'Generate image makes a picture from your description and puts it on the canvas. It uses a paid service, with your key, and shows the price before spending. E.g. “simple bakery icon”.',
  'passo.notas-pagina.titulo': 'A site inside the canvas',
  'passo.notas-pagina.corpo':
    'Web page opens a site in a block, with a real browser. An agent only looks at it or clicks if you allow it. E.g. keep the site it is changing in view and check the result.',

  'tour.organizar.titulo': 'Organize the canvas',
  'passo.organizar-arrumar.titulo': 'Tidy everything',
  'passo.organizar-arrumar.corpo':
    'In Organize, the Organize button lines the agents up in rows (the arrow splits them by project) and Fit view shows everything at once. E.g. after opening several, one click finds them all.',
  'passo.organizar-selecionar.titulo': 'Select or drag',
  'passo.organizar-selecionar.corpo':
    'In Organize, Select/Pan changes what dragging does (Q key): select blocks or move around. E.g. select three old blocks and press Delete. Careful: there is no undo.',
  'passo.organizar-grupos.titulo': 'Group by subject',
  'passo.organizar-grupos.corpo':
    'Group creates a frame: drag blocks into it and they move together. E.g. one group for each client, with their agent, notes and site.',
  'passo.organizar-buscar.titulo': 'Find anything',
  'passo.organizar-buscar.corpo':
    'Search (Ctrl+K, or ⌘K on Mac) looks through blocks, notes and what the terminals wrote, and takes you there. E.g. type “error” to find out which agent mentioned it.',
  'passo.organizar-zoom.titulo': 'Zoom and padlock',
  'passo.organizar-zoom.corpo':
    'The zoom buttons sit at the bottom corner: − and + zoom out and in, one fits everything and the padlock stops blocks from being moved or deleted by accident. E.g. lock before sharing.',
  'passo.organizar-mapa.titulo': 'Miniature map',
  'passo.organizar-mapa.corpo':
    'The Mini Map shows the whole canvas in miniature: drag it to move and scroll to zoom. E.g. on a big board, go back to the right group without searching.',
  'passo.organizar-telas.titulo': 'Use another monitor',
  'passo.organizar-telas.corpo':
    'Screens opens the same canvas on another monitor. With a right click, a block can also go to a window of its own. E.g. agents on one screen and the site they work on on the other.',
  'passo.organizar-guardar.titulo': 'Save and move the canvas',
  'passo.organizar-guardar.corpo':
    'Export canvas saves the board to a file, and Import canvas brings it back. E.g. take it to another computer, or save it before using Clear, in the footer, which erases everything.',

  'tour.git.titulo': 'Source Control',
  'passo.git-mudancas.titulo': 'See what changed',
  'passo.git-mudancas.corpo':
    'Source Control shows what changed in the files of a project that uses Git. E.g. after an agent works, look at what it altered before accepting the change.',
  'passo.git-versoes.titulo': 'Keep versions',
  'passo.git-versoes.corpo':
    'In Source Control you also keep a version (commit) of the project, with a message, to know what changed and when. E.g. keep one before asking for a big change.',
  'passo.git-todos.titulo': 'All projects together',
  'passo.git-todos.corpo':
    'Fetch All checks several Git projects at once and shows which are behind. It only downloads or sends after you confirm. E.g. when starting the day on another computer.',

  'tour.projetos.titulo': 'Projects and files',
  'passo.projetos-pastas.titulo': 'Your working folders',
  'passo.projetos-pastas.corpo':
    'Projects keeps the folders on your computer where agents work. Add each one once and pick it when you open an agent. E.g. the “Bakery site” folder.',
  'passo.projetos-arquivos.titulo': 'See and edit files',
  'passo.projetos-arquivos.corpo':
    'In Projects you can open any folder and see its files as a tree, list or icons. One click picks a file; double-click opens it to read or edit. E.g. check the text of a page.',
  'passo.projetos-agentes.titulo': 'Each agent in its folder',
  'passo.projetos-agentes.corpo':
    'An agent works in the folder picked when you open it; add yours in Projects. Without a project, it opens in Local mode. E.g. one agent on the site and another on the app, never mixed.',

  'tour.operacao.titulo': 'Notion and operation',
  'passo.operacao-notion.titulo': 'Your Notion tasks',
  'passo.operacao-notion.corpo':
    'Notion tasks brings your Notion tasks to the canvas, with how much is left in each project. You connect Notion once. E.g. pick a task and ask an agent to do it.',
  'passo.operacao-n8n.titulo': 'n8n automations',
  'passo.operacao-n8n.corpo':
    'n8n executions shows n8n users which automations ran and which failed. E.g. notice that the automatic order e-mail stopped.',
  'passo.operacao-orquestrador.titulo': 'An agent that splits work',
  'passo.operacao-orquestrador.corpo':
    'Orchestrator sets the rules for an agent that splits work among others: how many, which AIs and what they may do. E.g. no more than 3 at a time.',
  'passo.operacao-pedidos.titulo': 'You approve',
  'passo.operacao-pedidos.corpo':
    'Write requests gathers what an agent wants to write into a note or send to another agent. Nothing happens without your yes. E.g. one agent passing its result to another.',
  'passo.operacao-plugins.titulo': 'Extras for the AIs',
  'passo.operacao-plugins.corpo':
    'Plugins installs extras into Claude, Codex or Gemini, per account. E.g. a code review plugin that the agents of that account then have.',
  'passo.operacao-android.titulo': 'Test on the phone',
  'passo.operacao-android.corpo':
    'Android phone shows the phone plugged in by cable (USB debugging on), mirrors its screen and takes captures. E.g. try on the device the app the agent is building.',
  'passo.operacao-qa.titulo': 'When something goes wrong',
  'passo.operacao-qa.corpo':
    'QA Logger is the diary of what the app did inside since it opened. E.g. if a terminal does not open, read the error here and tell an agent or whoever looks after the app.',

  'tour.contas.titulo': 'Accounts and limits',
  'passo.contas-uso.titulo': 'How much is left',
  'passo.contas-uso.corpo':
    'Limits and usage shows how much is left in each AI account, when it renews and who is spending. E.g. before a big task, pick the account with more room.',
  'passo.contas-custo.titulo': 'Cost and history',
  'passo.contas-custo.corpo':
    'Limits and usage also has account switches, estimated cost, prices and a summary by period. E.g. know what the week would cost if paid per use.',
  'passo.contas-contas.titulo': 'More than one account',
  'passo.contas-contas.corpo':
    'Create accounts while configuring an agent and manage them in Settings, Accounts and limits. E.g. a work one and a personal one, each agent on its own.',
  'passo.contas-cadeia.titulo': 'Go on with another account',
  'passo.contas-cadeia.corpo':
    'In Settings, Accounts and limits, the account chain offers another account when one hits its limit; nothing switches without your yes. It comes off. E.g. keep working without waiting.',

  'tour.voz.titulo': 'Voice and Ask',
  'passo.voz-ditado.titulo': 'Speak instead of typing',
  'passo.voz-ditado.corpo':
    'Voice dictation (Ctrl+Shift+M, or Cmd on Mac) puts your speech into the open agent, without sending: you review it and press Enter. E.g. explain a long task out loud.',
  'passo.voz-preparar.titulo': 'Set up dictation',
  'passo.voz-preparar.corpo':
    'In Settings, Voice, pick what transcribes your speech, the microphone and the shortcut. Some options use a paid key. E.g. check the microphone before your first dictation.',
  'passo.voz-perguntar.titulo': 'A quick question',
  'passo.voz-perguntar.corpo':
    'Ask answers without opening a terminal; the first time, choose the AI in Settings, Agents. E.g. “how do I write a payment reminder e-mail?”. The answer can become a note.',
  'passo.voz-chat.titulo': 'The old chat screen',
  'passo.voz-chat.corpo':
    'Chat is the old conversation screen, with its history and the model registry. For new work, use the agents on the canvas. E.g. reread a conversation from weeks ago.',

  'tour.config.titulo': 'Settings',
  'passo.config-onde.titulo': 'Where the app is adjusted',
  'passo.config-onde.corpo':
    'Settings gathers the options by subject, with a search at the top. The tour opens nothing: open it whenever you like. E.g. type “theme” to find how to make the screen light.',
  'passo.config-aparencia.titulo': 'Looks and speed',
  'passo.config-aparencia.corpo':
    'In Settings you can change theme, style, zoom and language; on a weak computer, turn on Performance Mode. E.g. zoom in to read more easily.',
  'passo.config-integracoes.titulo': 'Connect other programs',
  'passo.config-integracoes.corpo':
    'In Settings, Integrations, add connectors (MCP) so agents can use other services, such as Gmail, Drive or Stripe. E.g. “summarize today’s e-mails”.',
  'passo.config-github.titulo': 'GitHub accounts',
  'passo.config-github.corpo':
    'In Settings, GitHub, connect your accounts and pick the default; each agent can use one. E.g. keep work GitHub apart from your personal one.',
  'passo.config-computador.titulo': 'The app and the computer',
  'passo.config-computador.corpo':
    'In Settings, General: open the app when the computer starts, see routines and undo what an agent changed on the system. E.g. bring back the theme it switched.',
  'passo.config-avisos.titulo': 'Sounds and alerts',
  'passo.config-avisos.corpo':
    'In Settings, Notifications, adjust the sound and the system alert for when an agent calls. E.g. mute it during a meeting.',
  'passo.config-atalhos.titulo': 'App keys',
  'passo.config-atalhos.corpo':
    'Shortcuts shows the app’s keys and lets you set your own. Outside a text field, the ? key lists them all. E.g. a key to tidy up the canvas.',
  'passo.config-privacidade.titulo': 'Keys, spending and sites',
  'passo.config-privacidade.corpo':
    'In Settings, Privacy shows where keys are kept and the cost warnings; Browser, what each site may use. E.g. take away a site’s access to your camera.',
} satisfies Record<keyof typeof TOPIC_PT_BR, string>

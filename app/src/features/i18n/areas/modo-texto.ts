/** Textos do modo texto (a interface sem botões). O tipo do inglês obriga a traduzir toda frase nova. */
export const MODO_TEXTO_PT = {
  'texto.titulo': 'Felixo AI Core, modo texto',
  'texto.cabecalho': 'Felixo AI Core · modo texto · digite "ajuda" para ver os comandos · {alternar} volta ao modo gráfico',
  'texto.entrada': 'Linha de comando',
  'texto.carregando': 'Carregando…',
  'texto.sim': 'sim',
  'texto.nao': 'não',
  'texto.arquivoAberto': 'Um arquivo foi enviado ao app. Ele abre no modo gráfico (digite "grafico").',

  'texto.tela.agentes': 'AGENTES E TERMINAIS',
  'texto.tela.blocos': 'BLOCOS',
  'texto.tela.outrosBlocos': 'OUTROS BLOCOS',
  'texto.tela.projetos': 'PROJETOS',
  'texto.tela.contas': 'CONTAS',
  'texto.tela.config': 'CONFIGURAÇÕES',
  'texto.tela.uso': 'LIMITES E USO',
  'texto.tela.ajuda': 'COMANDOS',

  'texto.coluna.estado': 'estado',
  'texto.coluna.tipo': 'tipo',
  'texto.coluna.resumo': 'resumo',
  'texto.coluna.limites': 'limites',
  'texto.campo.nome': 'nome',
  'texto.campo.agente': 'agente',
  'texto.campo.conta': 'conta',
  'texto.campo.pasta': 'pasta',
  'texto.campo.modelo': 'modelo',
  'texto.campo.esforco': 'esforço',
  'texto.campo.acesso': 'acesso total',
  'texto.campo.responsavel': 'responsável',
  'texto.campo.preset': 'preset',
  'texto.campo.contexto': 'contexto inicial',
  'texto.campo.planejamento': 'arquivo de planejamento',
  'texto.campo.worktree': 'worktree isolada',
  'texto.campo.assunto': 'assunto',
  'texto.campo.conversa': 'conversa para retomar',

  'texto.tipo.terminal': 'terminal',
  'texto.tipo.nota': 'nota',
  'texto.tipo.grupo': 'grupo',
  'texto.tipo.arquivo': 'arquivo',
  'texto.tipo.pagina': 'página web',
  'texto.tipo.notion': 'tarefas do Notion',
  'texto.tipo.n8n': 'execuções do n8n',
  'texto.tipo.desenho': 'desenho',
  'texto.tipo.diagrama': 'diagrama',
  'texto.tipo.nuvem': 'agente na nuvem',
  'texto.tipo.conversa': 'conversa por chave de API',
  'texto.tipo.celular': 'conversa do celular',

  'texto.estado.parado': 'parado',
  'texto.estado.rodando': 'rodando',

  'texto.agente.nenhum': 'Nenhum ainda. Digite "agente novo" para criar o primeiro.',
  'texto.agente.nadaIniciado': 'Nada foi iniciado.',
  'texto.agente.esperaEscolha': '{nome} não voltou sozinho: falta você escolher a conversa. Digite "abrir {n}".',
  'texto.agente.jaParado': '{nome} já está parado.',
  'texto.agente.confirmarParar': 'Encerrar o processo de {nome}? O que ele estiver fazendo é interrompido. O bloco continua na lista, e voltar ao modo gráfico o inicia de novo.',
  'texto.agente.parou': '{nome} foi encerrado.',
  'texto.agente.dizerVazio': 'Escreva a mensagem depois do comando. Exemplo: agente 1 dizer olá',
  'texto.agente.dizerAbraAntes': 'Abra o agente uma vez antes (por exemplo, "abrir 1"): sem a tela dele não dá para saber se ele está fazendo uma pergunta.',
  'texto.agente.dito': 'Mensagem enviada.',
  'texto.agente.naoDito': 'A mensagem não foi entregue. O terminal pode ter fechado.',
  'texto.agente.esquecida': 'Conversa esquecida. A próxima abertura começa outra.',
  'texto.agente.ultimasLinhas': 'Últimas linhas:',
  'texto.agente.dicaLista': 'Digite o número para conversar com o agente (ex.: 1), ou "abrir 1" para ver o terminal dele.',
  'texto.agente.dica': 'agente {n} conversar · abrir · configurar · dizer <mensagem> · reiniciar · parar · remover',

  'texto.retomada.semConversas': 'Nenhuma conversa encontrada para este agente.',
  'texto.retomada.qual': 'Qual conversa retomar?',
  'texto.retomada.interrompidos': 'No meio do trabalho quando o app fechou: {nomes}. Digite "continuar" para cada um seguir de onde parou, ou "dispensar".',
  'texto.retomada.semConversa': 'Também estavam trabalhando, mas sem conversa para retomar: {nomes}. Digite "dispensar" para tirar o aviso.',
  'texto.retomada.nada': 'Não há agente esperando para continuar.',
  'texto.retomada.jaVoltaram': 'Ninguém parou no meio do trabalho: as conversas já voltaram. Digite o número do agente para seguir a dele.',

  'texto.aviso.agentes': 'Esperando você: {lista}. Digite o número para ver, ou "limpar".',

  'texto.conversa.cabecalho': '#{n} {nome} · {estado} · Enter envia · Enter sem texto abre o terminal · Esc volta',
  'texto.conversa.entrada': 'Mensagem para {nome}',
  'texto.conversa.tela': 'Na tela dele agora:',
  'texto.conversa.responda': 'Ele espera uma resposta sua: aperte Enter sem texto para abrir o terminal e responder.',

  'texto.uso.nenhuma': 'Nenhuma conta com limite para mostrar.',
  'texto.uso.atualizando': 'Atualizando…',

  'texto.bloco.nenhum': 'Nenhum bloco.',
  'texto.bloco.titulo': 'Bloco {n}:',
  'texto.bloco.confirmarRemover': 'Remover {nome}? Isso não pode ser desfeito.',
  'texto.bloco.removido': '{nome} foi removido.',
  'texto.bloco.soNota': 'Só dá para escrever em notas por aqui. Os outros blocos se editam no modo gráfico.',
  'texto.bloco.dica': 'bloco {n} renomear <nome> · bloco {n} remover · o conteúdo se edita no modo gráfico',
  'texto.bloco.dicaNota': 'bloco {n} escrever <texto> · bloco {n} renomear <nome> · bloco {n} remover',
  'texto.bloco.dicaTerminal': 'É um terminal: digite "agentes" para ver o número dele e abrir.',
  'texto.nota.criada': 'Nota criada.',
  'texto.nota.texto': 'Texto a acrescentar à nota',

  'texto.projeto.nenhum': 'Nenhum ainda. Digite "projeto novo" para escolher uma pasta.',
  'texto.projeto.adicionado': 'Projetos na lista: {total}.',
  'texto.projeto.confirmar': 'Tirar {nome} da lista de projetos? Nada é apagado do disco.',
  'texto.projeto.removido': '{nome} saiu da lista de projetos.',
  'texto.projeto.falhou': 'Não foi possível tirar {nome} da lista.',

  'texto.conta.nenhuma': 'Nenhuma conta própria: os agentes usam o login do sistema.',
  'texto.conta.falhaLer': 'Não foi possível ler as contas.',
  'texto.conta.criada': 'Conta {nome} criada. Escolha-a em "agente novo": a CLI pede o login no terminal.',
  'texto.conta.renomeada': 'Conta renomeada para {nome}.',
  'texto.conta.falhouRenomear': 'Não foi possível renomear a conta.',
  'texto.conta.removida': 'Conta {nome} removida.',
  'texto.conta.chaveNoDialogo': 'Esta conta usa uma chave secreta. Crie-a em "config completas", onde a chave fica escondida.',

  'texto.config.tema': 'Tema',
  'texto.config.acesso': 'Agentes novos com acesso total',
  'texto.config.dica': 'config <número> muda · config completas abre todas, no diálogo gráfico',
  'texto.config.naoExiste': 'Não há configuração "{nome}" aqui. Digite "config" para ver a lista, ou "config completas".',
  'texto.config.salva': '{nome}: salvo.',
  'texto.config.ajuda': 'Troca os botões e o canvas por uma linha de comando, para gastar menos memória e processador. Os blocos e os agentes são os mesmos nos dois modos, e o que está rodando continua. {teclas} alterna a qualquer momento.',

  'texto.configurar.titulo': 'Configurar {nome} (agente, pasta e conta são fixos: para mudar, crie outro)',
  'texto.configurar.pronto': 'pronto',
  'texto.configurar.salvo': 'Salvo. Vale na próxima abertura.',
  'texto.configurar.valeAoReiniciar': 'Salvo. Vale quando o agente reiniciar.',
  'texto.configurar.confirmarAcesso': 'Com acesso total o agente age sem pedir permissão. Ligar?',

  'texto.novo.titulo': 'AGENTE NOVO',
  'texto.novo.dica': 'número ou nome do campo muda (ex.: "3" ou "modelo opus") · criar · cancelar',
  'texto.novo.mcp': 'MCP para ligar ou desligar',
  'texto.novo.semPreset': 'nenhum',
  'texto.novo.criando': 'Preparando o agente…',
  'texto.novo.naoAbriu': 'O agente não foi criado. O motivo está no formulário.',
  'texto.novo.campoInvalido': 'Não há campo "{valor}". Use o número ou o nome de um campo, "criar" ou "cancelar".',
  'texto.novo.contaPorChave': 'Conta por chave de API abre um bloco de conversa, que só existe no modo gráfico. Escolha outra conta.',
  'texto.novo.modeloSaiu': '{modelo} não está mais nesta conta. Digite "usar" para trocar por {novo}, ou "manter".',

  'texto.pergunta.confirmar': 'Digite "sim" para confirmar. Qualquer outra resposta cancela.',
  'texto.pergunta.texto': 'Digite e aperte Enter. Esc cancela.',
  'texto.pergunta.escolher': 'Digite o número. Esc cancela.',
  'texto.pergunta.opcaoInvalida': 'Escolha um número de 1 a {total}.',
  'texto.pergunta.valorInvalido': '{campo}: "{valor}" não é uma das opções.',

  'texto.terminal.cabecalho': '#{n} {nome} · {teclas} volta à linha de comando (o agente continua)',

  'texto.erro.desconhecido': 'Não conheço o comando "{texto}". Digite "ajuda".',
  'texto.erro.faltaNumero': 'Falta o número. Exemplo: {objeto} 1',
  'texto.erro.numero': 'Não há item {n} nessa lista.',
  'texto.erro.semLeitura': 'Não foi possível ler os blocos salvos. Nada foi apagado; reabra o app antes de mudar algo.',
  'texto.erro.falhou': 'O comando falhou.',

  'texto.ajuda.lista': `Ver
inicio | tudo em uma tela
agentes · blocos · projetos · contas | uma lista por vez
agente 1 | detalhes do agente 1
uso | quanto resta em cada conta
bloco 1 | conteúdo do bloco 1
Agentes
agente novo | configura e cria um agente
1 · conversar 1 | lê a conversa do agente 1 e escreve nela; Esc volta
abrir 1 | abre o terminal; {voltar} volta para cá
agente 1 configurar | nome, modelo, esforço, acesso, responsável e GitHub
agente 1 dizer <mensagem> | envia uma mensagem sem abrir o terminal
agente 1 renomear <nome> | muda o nome
agente 1 reiniciar | encerra e sobe de novo, retomando a conversa
agente 1 esquecer | solta a conversa gravada
parar 1 | encerra o processo e mantém o bloco
remover 1 | encerra e apaga o bloco
continuar · dispensar | manda seguir quem estava trabalhando quando o app fechou, ou tira o aviso
Blocos, projetos e contas
nota nova <texto> | cria uma nota
bloco 1 escrever <texto> | acrescenta uma linha à nota
bloco 1 renomear <nome> · remover | muda o nome ou apaga
projeto novo · projeto 1 remover | a lista de pastas
conta nova <agente> <nome> | cria uma conta
conta 1 renomear <nome> · remover | muda o nome ou apaga
App
config | configurações principais
config tema escuro | muda direto
config completas | abre todas, no diálogo gráfico
limpar | esvazia os avisos e marca os dos agentes como vistos
grafico | volta ao modo gráfico ({alternar})
Teclado
Setas · Esc · PageUp/PageDown | comandos anteriores · cancelar · rolar`,
} as const

export const MODO_TEXTO_EN: Record<keyof typeof MODO_TEXTO_PT, string> = {
  'texto.titulo': 'Felixo AI Core, text mode',
  'texto.cabecalho': 'Felixo AI Core · text mode · type "help" to see the commands · {alternar} goes back to graphic mode',
  'texto.entrada': 'Command line',
  'texto.carregando': 'Loading…',
  'texto.sim': 'yes',
  'texto.nao': 'no',
  'texto.arquivoAberto': 'A file was sent to the app. It opens in graphic mode (type "graphic").',

  'texto.tela.agentes': 'AGENTS AND TERMINALS',
  'texto.tela.blocos': 'BLOCKS',
  'texto.tela.outrosBlocos': 'OTHER BLOCKS',
  'texto.tela.projetos': 'PROJECTS',
  'texto.tela.contas': 'ACCOUNTS',
  'texto.tela.config': 'SETTINGS',
  'texto.tela.uso': 'LIMITS AND USAGE',
  'texto.tela.ajuda': 'COMMANDS',

  'texto.coluna.estado': 'status',
  'texto.coluna.tipo': 'type',
  'texto.coluna.resumo': 'summary',
  'texto.coluna.limites': 'limits',
  'texto.campo.nome': 'name',
  'texto.campo.agente': 'agent',
  'texto.campo.conta': 'account',
  'texto.campo.pasta': 'folder',
  'texto.campo.modelo': 'model',
  'texto.campo.esforco': 'effort',
  'texto.campo.acesso': 'full access',
  'texto.campo.responsavel': 'owner',
  'texto.campo.preset': 'preset',
  'texto.campo.contexto': 'initial context',
  'texto.campo.planejamento': 'planning file',
  'texto.campo.worktree': 'isolated worktree',
  'texto.campo.assunto': 'subject',
  'texto.campo.conversa': 'conversation to resume',

  'texto.tipo.terminal': 'terminal',
  'texto.tipo.nota': 'note',
  'texto.tipo.grupo': 'group',
  'texto.tipo.arquivo': 'file',
  'texto.tipo.pagina': 'web page',
  'texto.tipo.notion': 'Notion tasks',
  'texto.tipo.n8n': 'n8n executions',
  'texto.tipo.desenho': 'drawing',
  'texto.tipo.diagrama': 'diagram',
  'texto.tipo.nuvem': 'cloud agent',
  'texto.tipo.conversa': 'API key conversation',
  'texto.tipo.celular': 'phone conversation',

  'texto.estado.parado': 'stopped',
  'texto.estado.rodando': 'running',

  'texto.agente.nenhum': 'None yet. Type "agent new" to create the first one.',
  'texto.agente.nadaIniciado': 'Nothing was started.',
  'texto.agente.esperaEscolha': '{nome} did not come back on its own: you need to pick the conversation. Type "open {n}".',
  'texto.agente.jaParado': '{nome} is already stopped.',
  'texto.agente.confirmarParar': 'End the process of {nome}? Whatever it is doing is interrupted. The block stays in the list, and going back to graphic mode starts it again.',
  'texto.agente.parou': '{nome} was ended.',
  'texto.agente.dizerVazio': 'Write the message after the command. Example: agent 1 say hello',
  'texto.agente.dizerAbraAntes': 'Open the agent once first (for example, "open 1"): without its screen there is no way to know if it is asking a question.',
  'texto.agente.dito': 'Message sent.',
  'texto.agente.naoDito': 'The message was not delivered. The terminal may have closed.',
  'texto.agente.esquecida': 'Conversation forgotten. The next time it opens, it starts another one.',
  'texto.agente.ultimasLinhas': 'Last lines:',
  'texto.agente.dicaLista': 'Type the number to talk to the agent (e.g. 1), or "open 1" to see its terminal.',
  'texto.agente.dica': 'agent {n} chat · open · configure · say <message> · restart · stop · remove',

  'texto.retomada.semConversas': 'No conversation found for this agent.',
  'texto.retomada.qual': 'Which conversation do you want to resume?',
  'texto.retomada.interrompidos': 'In the middle of work when the app closed: {nomes}. Type "continue" for each one to pick up where it stopped, or "dismiss".',
  'texto.retomada.semConversa': 'Also working, but with no conversation to resume: {nomes}. Type "dismiss" to clear this notice.',
  'texto.retomada.nada': 'No agent is waiting to continue.',
  'texto.retomada.jaVoltaram': 'Nobody stopped in the middle of work: the conversations are already back. Type the agent number to go on with it.',

  'texto.aviso.agentes': 'Waiting for you: {lista}. Type the number to see it, or "clear".',

  'texto.conversa.cabecalho': '#{n} {nome} · {estado} · Enter sends · Enter with no text opens the terminal · Esc goes back',
  'texto.conversa.entrada': 'Message to {nome}',
  'texto.conversa.tela': 'On its screen now:',
  'texto.conversa.responda': 'It is waiting for your answer: press Enter with no text to open the terminal and reply.',

  'texto.uso.nenhuma': 'No account with a limit to show.',
  'texto.uso.atualizando': 'Refreshing…',

  'texto.bloco.nenhum': 'No blocks.',
  'texto.bloco.titulo': 'Block {n}:',
  'texto.bloco.confirmarRemover': 'Remove {nome}? This cannot be undone.',
  'texto.bloco.removido': '{nome} was removed.',
  'texto.bloco.soNota': 'Only notes can be written to from here. Other blocks are edited in graphic mode.',
  'texto.bloco.dica': 'block {n} rename <name> · block {n} remove · content is edited in graphic mode',
  'texto.bloco.dicaNota': 'block {n} write <text> · block {n} rename <name> · block {n} remove',
  'texto.bloco.dicaTerminal': 'This is a terminal: type "agents" to see its number and open it.',
  'texto.nota.criada': 'Note created.',
  'texto.nota.texto': 'Text to add to the note',

  'texto.projeto.nenhum': 'None yet. Type "project new" to pick a folder.',
  'texto.projeto.adicionado': 'Projects in the list: {total}.',
  'texto.projeto.confirmar': 'Take {nome} off the project list? Nothing is deleted from disk.',
  'texto.projeto.removido': '{nome} left the project list.',
  'texto.projeto.falhou': 'Could not take {nome} off the list.',

  'texto.conta.nenhuma': 'No accounts of your own: agents use the system login.',
  'texto.conta.falhaLer': 'Could not read the accounts.',
  'texto.conta.criada': 'Account {nome} created. Choose it in "agent new": the CLI asks you to log in in the terminal.',
  'texto.conta.renomeada': 'Account renamed to {nome}.',
  'texto.conta.falhouRenomear': 'Could not rename the account.',
  'texto.conta.removida': 'Account {nome} removed.',
  'texto.conta.chaveNoDialogo': 'This account uses a secret key. Create it in "config full", where the key stays hidden.',

  'texto.config.tema': 'Theme',
  'texto.config.acesso': 'New agents with full access',
  'texto.config.dica': 'config <number> changes one · config full opens all of them, in the graphic dialog',
  'texto.config.naoExiste': 'There is no "{nome}" setting here. Type "config" to see the list, or "config full".',
  'texto.config.salva': '{nome}: saved.',
  'texto.config.ajuda': 'Replaces the buttons and the canvas with a command line, to use less memory and processor. Blocks and agents are the same in both modes, and whatever is running keeps running. {teclas} switches at any time.',

  'texto.configurar.titulo': 'Configure {nome} (agent, folder and account are fixed: to change them, create another one)',
  'texto.configurar.pronto': 'done',
  'texto.configurar.salvo': 'Saved. It applies the next time it opens.',
  'texto.configurar.valeAoReiniciar': 'Saved. It applies when the agent restarts.',
  'texto.configurar.confirmarAcesso': 'With full access the agent acts without asking for permission. Turn it on?',

  'texto.novo.titulo': 'NEW AGENT',
  'texto.novo.dica': 'field number or name changes it (e.g. "3" or "model opus") · create · cancel',
  'texto.novo.mcp': 'MCP to turn on or off',
  'texto.novo.semPreset': 'none',
  'texto.novo.criando': 'Preparing the agent…',
  'texto.novo.naoAbriu': 'The agent was not created. The reason is in the form.',
  'texto.novo.campoInvalido': 'There is no "{valor}" field. Use the number or name of a field, "create" or "cancel".',
  'texto.novo.contaPorChave': 'An API key account opens a conversation block, which only exists in graphic mode. Choose another account.',
  'texto.novo.modeloSaiu': '{modelo} is no longer in this account. Type "use" to switch to {novo}, or "keep".',

  'texto.pergunta.confirmar': 'Type "yes" to confirm. Any other answer cancels.',
  'texto.pergunta.texto': 'Type and press Enter. Esc cancels.',
  'texto.pergunta.escolher': 'Type the number. Esc cancels.',
  'texto.pergunta.opcaoInvalida': 'Choose a number from 1 to {total}.',
  'texto.pergunta.valorInvalido': '{campo}: "{valor}" is not one of the options.',

  'texto.terminal.cabecalho': '#{n} {nome} · {teclas} goes back to the command line (the agent keeps running)',

  'texto.erro.desconhecido': 'I do not know the command "{texto}". Type "help".',
  'texto.erro.faltaNumero': 'The number is missing. Example: {objeto} 1',
  'texto.erro.numero': 'There is no item {n} in that list.',
  'texto.erro.semLeitura': 'Could not read the saved blocks. Nothing was deleted; reopen the app before changing anything.',
  'texto.erro.falhou': 'The command failed.',

  'texto.ajuda.lista': `See
home | everything on one screen
agents · blocks · projects · accounts | one list at a time
agent 1 | details of agent 1
usage | how much is left in each account
block 1 | content of block 1
Agents
agent new | sets up and creates an agent
1 · chat 1 | reads agent 1's conversation and writes to it; Esc goes back
open 1 | opens the terminal; {voltar} comes back here
agent 1 configure | name, model, effort, access, owner and GitHub
agent 1 say <message> | sends a message without opening the terminal
agent 1 rename <name> | changes the name
agent 1 restart | ends it and starts again, resuming the conversation
agent 1 forget | lets go of the saved conversation
stop 1 | ends the process and keeps the block
remove 1 | ends it and deletes the block
continue · dismiss | tells agents that were working when the app closed to go on, or clears the notice
Blocks, projects and accounts
note new <text> | creates a note
block 1 write <text> | adds a line to the note
block 1 rename <name> · remove | renames or deletes
project new · project 1 remove | the folder list
account new <agent> <name> | creates an account
account 1 rename <name> · remove | renames or deletes
App
config | main settings
config tema dark | changes one directly
config full | opens all of them, in the graphic dialog
clear | empties the messages and marks agent notices as seen
graphic | back to graphic mode ({alternar})
Keyboard
Arrows · Esc · PageUp/PageDown | previous commands · cancel · scroll`,
}

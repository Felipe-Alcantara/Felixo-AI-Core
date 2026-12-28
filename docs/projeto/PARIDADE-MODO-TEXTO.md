# Modo texto: o que já tem e o que falta

O modo texto é a mesma janela do app sem botões, ícones, canvas nem animação: telas em texto e uma
linha de comando. Usa os mesmos blocos, contas, projetos e configurações do modo gráfico. Código em
`app/src/features/modo-texto/`; os comandos estão em `ajuda`, dentro do modo.

Entrar: **Configurações → Desempenho → Modo texto**, ou `Ctrl+Shift+T` (`⌘⇧T` no macOS).
Sair: `grafico`, ou o mesmo atalho. A escolha fica lembrada.

A lista segue as superfícies do [inventário do canvas](INVENTARIO-CANVAS.md). "Parcial" diz o que
falta. Situação de 28/12/2026.

## Ver

| Função | Situação |
|---|---|
| Blocos, com tipo, nome, grupo e resumo | feita (`blocos`, `bloco 1`) |
| Agentes e terminais com estado, modelo, conta e pasta | feita (`agentes`, `agente 1`) |
| Estado de um agente não aberto no modo texto | parcial: usa o que a CLI anuncia (OSC 7501 e título). Quem não anuncia aparece só como "rodando" |
| Últimas linhas do agente | parcial: só depois de abri-lo no modo texto (a conversa inteira está em `conversar 1`) |
| Projetos e contas das CLIs | feita (`projetos`, `contas`) |
| Conexões entre blocos | falta |
| Busca de blocos e na saída dos terminais | falta |
| Notificações, com som e aviso do sistema | parcial: uma linha com quem terminou, falhou ou espera resposta, com o som, o aviso do sistema e o histórico do gráfico. Só de quem subiu ou foi aberto no modo texto; painel do histórico falta |
| Limites das contas | feita (`uso`), não conferida no app |
| Consumo por agente, custo, preços e estatísticas | falta |

## Agentes

| Função | Situação |
|---|---|
| Criar com agente, pasta, conta, modelo, esforço, acesso total, fast, Remote Control, VS Code, MCPs, contexto, arquivo de planejamento, GitHub, nome, responsável | feita (`agente novo`) |
| Criar pela cadeia automática de contas | feita, não conferida no app |
| Criar pelo Openia (interface e modelo) | feita, não conferida no app; a chave se cadastra em `config completas` |
| Isolar numa worktree | parcial: liga e desliga; o nome da branch e a base são os sugeridos |
| Presets | parcial: aplica os que não pedem entradas nem conferem ferramentas; criar, editar e salvar preset falta |
| Pastas extras do agente | falta (as de um preset são aplicadas) |
| Conta do Claude por chave de API | falta: o bloco de conversa só existe no gráfico |
| Agente na nuvem, time de agentes, fila de abertura e lote | falta |
| Abrir o terminal, conversar e voltar | feita (`abrir 1`, `Ctrl+Shift+L`) |
| Ler a conversa e escrever nela, sem o terminal | feita (`1` ou `conversar 1`), não conferida no app. É a Leitura do gráfico, em texto puro; no Claude em tela cheia vem do arquivo da sessão, relido quando o estado muda. Anexar imagem, prompts prontos e responder permissão continuam no terminal (Enter sem texto) |
| Continuar quem estava no meio do trabalho quando o app fechou | feita (`continuar`, `dispensar`); depois de uma atualização continua sozinho, como no gráfico. Não conferida no app |
| Enviar mensagem sem abrir | feita (`agente 1 dizer`), depois de abrir o agente uma vez; recusada enquanto ele pede permissão |
| Configurar um agente que já existe: nome, modelo, esforço, acesso total, responsável, GitHub | feita (`agente 1 configurar`); modelo, esforço e acesso valem ao reiniciar |
| Reiniciar, com a faixa de retomada (lista, conversa nova, tentar de novo, outra conversa) | feita (`agente 1 reiniciar`) |
| Esquecer a conversa gravada | feita (`agente 1 esquecer`) |
| Encerrar o processo e manter o bloco | feita (`parar 1`; não existe no gráfico, que sobe o agente de novo ao voltar) |
| Remover, com confirmação | feita (`remover 1`) |
| Passar responsabilidade e trocar de conta | falta |
| Vários terminais lado a lado, janela própria, busca e Histórico do terminal | falta |
| Horário marcado, aprovações em lista, revisões produtor × checador | falta |
| Status, limpeza e remoção da worktree do agente | falta |

## Blocos

| Função | Situação |
|---|---|
| Renomear e remover qualquer bloco (grupo leva os de dentro) | feita (`bloco 1 renomear`, `bloco 1 remover`) |
| Nota: criar, ler e acrescentar texto | feita (`nota nova`, `bloco 1 escrever`); editar ou apagar um trecho falta |
| Arquivo, Página Web, desenhos, diagrama, grupo, Notion, n8n: criar e editar | falta: aparecem na lista, com o endereço ou o caminho |
| Mover, redimensionar, organizar, cor, várias telas | não se aplica ao texto; a posição fica como estava |
| Ligar blocos (arquivo a agente, agente a agente) | falta; as ligações feitas no gráfico continuam valendo |
| Limpar, exportar e importar o canvas | falta |

## Projetos, contas e configurações

| Função | Situação |
|---|---|
| Adicionar pasta (seletor do sistema) e tirar da lista | feita (`projeto novo`, `projeto 1 remover`) |
| Clonar repositório, Source Control, Fetch All, navegador de arquivos | falta |
| Conta de CLI: criar, renomear, remover | feita (`conta nova`, `conta 1 …`); as que usam chave secreta, em `config completas` |
| Contas do GitHub | parcial: escolhe a do agente; entrar e sair, em `config completas` |
| Idioma, tema, Modo Performance, acesso total padrão, iniciar com o sistema, ao fechar a janela | feita (`config`) |
| As outras configurações | parcial: `config completas` abre o diálogo gráfico por cima |

## Ferramentas

Faltam todas em texto: Prompts, Skills, Orquestrador, Pergunta rápida, ditado, Notion, n8n, MCPs
(além de ligar no agente novo), plugins, Celular Android, QA Logger, gerar imagem, tutorial e o aviso
de atualização do app.

## Pedidos dos agentes enquanto o modo texto está aberto

- `felixo perguntar`, abrir página e olhar ou clicar numa Página Web: o cartão gráfico aparece por
  cima, como no chat, porque o agente fica parado esperando a resposta.
- Agente que manda abrir outros agentes, escrita em bloco e outros pedidos com aprovação: esperam o
  modo gráfico.
- Imagem gerada por agente e arquivo aberto pelo sistema: ficam guardados e entram ao voltar.

## O que muda de comportamento

- Abrir o app já no modo texto sobe os agentes salvos, como no gráfico (até a 0.1.739 cada um só subia
  quando a pessoa o abria). A diferença: quem foi parado com `parar` continua parado até a próxima
  abertura do app, e no gráfico ele sobe de novo na entrada.
- Quem estava trabalhando quando o app fechou aparece num aviso, e `continuar` manda cada um seguir (até a
  0.1.740 o modo texto subia os agentes na conversa certa, mas ninguém recebia o pedido para continuar, nem
  depois de uma atualização). `parar` apaga esse ponto: quem foi parado de propósito não é mandado continuar.
- A conversa de cada agente é acompanhada mesmo sem abrir o terminal dele aqui, para a próxima abertura
  retomar a certa.
- Trocar de modo não encerra processo nenhum: eles vivem no processo principal.
- Um agente que subiu ou foi aberto no modo texto mantém o terminal dele na memória até sair do modo.

## Medida

Windows 11, 25/12/2026, app da fonte com Vite, janela invisível, CLI roteirizada, 20 s parado, uma
execução de cada. Serve de ordem de grandeza, não de benchmark.

| Processo da interface | Modo texto (2 agentes parados, 1 nota) | Modo gráfico (2 agentes de pé, 1 nota, Modo Performance ligado) |
|---|---|---|
| Memória (working set) | 144 MB | 222 MB, mais 86 MB de um processo auxiliar |
| Heap do JavaScript | 23 MB | 35 MB |
| CPU (`percentCPUUsage`) | 0,14 | 0,42 |

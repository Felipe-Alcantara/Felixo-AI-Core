# Felixo AI Core — Roadmap

Status: em desenvolvimento.
Última revisão: 2026-12-22.

> Este arquivo descreve direção de produto e ideias de contribuição. O estado
> entregue deve ser conferido no [`README.md`](../../README.md) e nos registros
> do `IA.md` da raiz (fora do repositório); uma ideia aqui não significa que a funcionalidade já
> existe ou que há prazo de entrega.

## Direção do produto

O Felixo AI Core é uma aplicação desktop para Linux, Windows e macOS, com o
**canvas** como superfície principal:
agentes, terminais, arquivos, notas, grupos e páginas web convivem no mesmo
espaço e podem compartilhar contexto por conexões e arquivos Markdown.

O modo de chat foi depreciado. Ele continua no produto somente para abrir
sessões antigas e exportar dados legados. Não é uma frente de evolução: novas
experiências, ferramentas e capacidades devem nascer no canvas.

## Direção: módulos de agentes

O produto deve servir a áreas além da programação: criação de conteúdo, redes sociais, configuração de sistemas, geração de imagem e vídeo, entre outras. Hoje boa parte do produto está voltada à programação (repositórios, Git e terminais). A definição de um módulo (contrato, inventário do que já existe e áreas-alvo) ainda está em aberto.

Isto é direção, não cronograma. Uma ideia de módulo entra pelo [pedido de módulo](https://github.com/Felipe-Alcantara/Felixo-AI-Core/issues/new/choose).

## Base entregue

### Canvas e execução

- Canvas persistente com nós de agentes, notas, arquivos, grupos e páginas web.
- Terminais PTY reais com `node-pty` e `xterm.js`, execução em background,
  gaveta lateral e estado visual por agente.
- Conexões entre agentes e arquivos compartilhados, com suporte a vários
  agentes ligados ao mesmo Markdown.
- Organização por matriz, repositório ou pasta, dock de elementos,
  notificações, QA Logger e superfícies que não se cobrem.
- Importação e exportação do manifesto portátil `.fxcanvas`.

### Providers, contas e uso

- Adapters e registry para Claude, Codex, Gemini, Codex App Server, Gemini ACP
  e launcher Openia, conforme as ferramentas instaladas.
- Perfis de conta isolados por terminal, sem exigir logout entre contas do
  mesmo provider.
- **Limites e uso** separado por conta, com fonte, horário de medição, estado
  atual/antigo/indisponível/erro e sem inventar quota ausente.
- Consulta ao `/status` do Claude em tempo real por conta/perfil, incluindo os
  dados completos e redigidos publicados pela CLI.

### Ferramentas e persistência

- Projetos e contexto Git, painel Git, Fetch All com plano de leitura e
  confirmação antes de pull/push/commit.
- Catálogo de prompts, skills incorporadas, automações e orquestrador com
  limites por execução, seleção de modelos e políticas de delegação.
- Banco SQLite, arquivos do canvas fora do repositório e entregas temporárias
  de contexto somente leitura.
- Launcher Python com menu, descoberta de Node/npm em múltiplos sistemas e
  atualização silenciosa da branch atual.

## Frentes prioritárias de contribuição

As frentes abaixo são oportunidades abertas, priorizadas pelo risco e pelo uso
observado. Elas não substituem uma task específica e devem ser detalhadas
contra o código antes de começar.

### 1. Desempenho e previsibilidade

- Permitir escolher e limitar as raízes da varredura do Fetch All; a busca
  ampla padrão pode visitar muitos diretórios antes de produzir um resultado.
- Instrumentar tempo por etapa, volume de diretórios e consumo de memória,
  preservando progresso e cancelamento seguros.
- ✅ Dividir o bundle inicial por carregamento sob demanda: canvas/chat,
  ferramentas, Markdown e runtime PTY têm fronteiras próprias; o entry caiu
  para 191,73 KiB (60,37 KiB gzip) e o build deixou de emitir o aviso de chunk
  grande. O benchmark Electron continua sendo o guard de startup, primeira
  interação, assets relativos e primeiro painel.
- ✅ Reduzir o custo repetido do typecheck: `tsc -b` agora observa o cache
  incremental dos projetos `app` e `node`; cinco amostras locais reduziram o
  caminho sem mudança de 54,96 s para 0,80 s p50 e o RSS de 674.420 KiB para
  72.364 KiB. `npm run typecheck:full` permanece disponível para auditoria
  forçada.
- Evitar trabalho duplicado no carregamento inicial do canvas, painéis e
  catálogos sem transformar dados antigos em estado incorreto.

### 2. Confiabilidade multi-SO

- Exercitar no CI e em máquinas reais os fluxos de PTY, login por perfil,
  clipboard, atualização e empacotamento em Linux, Windows e macOS.
- Cobrir falhas de rede, CLI ausente, credencial expirada, processo órfão e
  encerramento inesperado com mensagens recuperáveis.
- Manter a política de não destruir trabalho local durante update, Fetch All,
  importação ou remoção de perfil.

### 3. Uso por conta e providers

- Adicionar novas fontes somente quando o provider publicar uma API/comando
  estável para isso; continuar mostrando explicitamente quando não há cota
  consultável.
- Melhorar o diagnóstico de uma conta/perfil sem expor token, cookie, chave ou
  saída sensível nos logs, no painel ou nos relatórios.
- Aumentar a cobertura de cenários com várias contas reais do mesmo provider.

### 4. Orquestração no canvas

- Tornar pipelines gráficos mais expressivos, com dependências, retomada,
  cancelamento e aprovação visíveis no grafo.
- Exibir melhor custo, duração, modelo, erro e resultado de cada execução sem
  deslocar a responsabilidade de confirmação para ações sensíveis.
- Evoluir ferramentas MCP de leitura e adicionar confirmações auditáveis para
  futuras operações de escrita.

#### Vários agentes na mesma tela

Ordem decidida em 25/11/2026. Estado conferido no código em 22/12/2026. A base
dos itens abaixo é o estado e o assunto que a CLI anuncia (OSC 7501 e título,
`25b5f177`) e o `felixo canvas ler` lendo a tela dos agentes (`2c2304c6`).

1. ✅ **Teclas para pular entre agentes**
   ([task](https://app.notion.com/p/3fa91f95497e813da58ee17857fe27b9)):
   `Alt+1` a `Alt+9`, `Alt+N` (próximo que precisa de você), `Alt+Q` e a folha
   de atalhos no `?` (`138b501a`); as teclas se trocam em Configurações
   (`506b7235`).
2. **Multijanela e layout livre**: dividir, redimensionar e desencaixar como
   num gerenciador de janelas, à escolha de quem usa; grade fixa é só uma das
   formas.
   - ✅ Base multijanela
     ([task](https://app.notion.com/p/3fa91f95497e81c99ea5fa0d3e45425e),
     `5ff83517`), terminal e outras superfícies em janela própria (`3fb027cb`,
     `bba27400`), canvas em vários monitores (`5407aef7`) e encaixe de volta
     arrastando (`5b9ae2b2`).
   - ✅ Agentes vivos lado a lado na gaveta: começou com até 4 painéis
     (`d2d55a18`) e hoje é um mosaico de até 8, redimensionado pela borda
     (`19ee83e7`), dividido ao arrastar um cabeçalho (`57532308`) e lembrado
     entre sessões (`bba27400`).
   - Em aberto
     ([layout livre](https://app.notion.com/p/41b91f95497e81a4a735eae5b332f52b)):
     arrastar um cartão do canvas para dentro da gaveta, soltar na borda da
     gaveta inteira e conferir o arrasto com um mouse de verdade.
3. ✅ **Fechar a janela não encerra agentes** (Windows e Linux;
   [task](https://app.notion.com/p/3fa91f95497e810e8e64db15c36de6e6)). A regra:
   só excluir o agente do canvas ou o **Sair**, com confirmação, encerram
   ([decisão](https://app.notion.com/p/42391f95497e81ceb6c8c3e81430376c)). No
   Windows e no Linux instalados, o X esconde o app na bandeja (`5d1a1f7c`);
   **Sair** e `Ctrl+Q` perguntam antes quando há terminal ativo (`05d199df`), e
   **Cancelar** mantém tudo rodando. Onde o código ainda difere da regra:
   - no macOS, fechar a janela encerra o app e os agentes, depois de perguntar;
   - em Configurações → Geral dá para escolher que o X encerre o app
     (`f3a11e47`);
   - no Windows e no Linux, instalar uma atualização com **Reiniciar agora**
     encerra os agentes sem perguntar.
4. O resto segue a ordem do
   [mapa de recursos](https://app.notion.com/p/3fa91f95497e81eeb209d35b6da26d63):
   - ✅ aviso do sistema com o app fora de foco (`e9a149d9`);
   - ✅ busca no terminal e na saída de todos os agentes (`4e994c70`);
   - ✅ a mesma mensagem para vários agentes no Enviar em massa, com confirmação
     acima de 5 destinatários (`019470da`).

### 5. Experiência de contribuição e documentação

- Manter README, guias, arquitetura e `IA.md` sincronizados com o
  comportamento realmente entregue.
- Documentar skills e adapters com exemplos portáveis e sem dados privados.
- Criar smoke tests de instalação e atualização para que uma release seja
  reproduzível nos três sistemas suportados.
- Publicar notas de versão e um changelog legível para quem usa o app, em
  [CHANGELOG.md](../../CHANGELOG.md).

## Projetos futuros

As frentes prioritárias acima são a direção atual. Os projetos desta seção e as ideias de longo prazo abaixo são **candidatos**: não têm prazo, ordem nem garantia de entrega.

- Relatório automático de sessões longas.
- Retomar um fluxo de agentes depois de uma queda do computador.
- Catálogo de papéis de agente, com permissões mínimas, verificação por um checador e custo.
- Pareamento automático entre um agente que produz e outro que confere.
- Custo equivalente por projeto e por modelo.
- Resumo diário do que cada agente fez.
- Agendamento de agentes em horários fixos.
- Painel de aprovações pendentes.
- Modelos de canvas prontos para equipes de agentes.

## Ideias de longo prazo

Estas ideias podem ser avaliadas depois que a base local estiver previsível:

- memória persistente com busca e relevância por projeto;
- plugins e marketplace de skills;
- integração com editores, calendários e serviços externos;
- IDE leve com editor, diff e Git assistidos por agentes;
- cliente-servidor para tarefas longas e acesso remoto;
- conexão com modelos locais e balanceamento de custo entre providers.

## Critério para considerar uma frente concluída

Uma mudança de roadmap só deve ser apresentada como entregue quando o código,
os testes automatizados, a documentação vigente e a validação observável no
app estiverem alinhados. Se algum deles ficar pendente, registre o limite no
`IA.md` e descreva a condição restante em vez de marcar a frente como pronta.

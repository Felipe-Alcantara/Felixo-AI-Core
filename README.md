# Felixo AI Core

![Felixo AI Core: pare de trocar de IA, comece a orquestrar. Ao lado, o canvas do app com três agentes, uma página e um cartaz.](docs/divulgacao/pecas/banner-readme.webp)

Times de agentes de IA para qualquer área, começando por código e tarefas no Notion, num canvas, com as contas de IA que você já tem.

> **Pare de trocar de IA. Comece a orquestrar.**

**Página do produto:** [aicore.felixo.com.br](https://aicore.felixo.com.br)

![No canvas do Felixo AI Core, dois agentes são criados e ligados, e um deles responde a um pedido](docs/midia/canvas.gif)

<sub>Demonstração no app real; a resposta do agente é roteirizada, sem conta de IA.</sub>

---

## Índice

- [Veja funcionando](#veja-funcionando)
- [Para quem não programa](#para-quem-não-programa)
- [O que é](#o-que-é)
- [Arquitetura atual](#arquitetura-atual)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Status atual](#status-atual)
- [Stack](#stack)
- [Como rodar](#como-rodar)
- [Rodar em outro PC](#rodar-em-outro-pc)
- [Guias de uso](#guias-de-uso)
- [Openia como launcher de OpenRouter](#openia-como-launcher-de-openrouter)
- [n8n como adição opcional](#n8n-como-adição-opcional)
- [Como distribuir](#como-distribuir)
- [Validação](#validação)
- [Roadmap](#roadmap)
- [Licença e contribuições](#licença-e-contribuições)

---

## Veja funcionando

**Vários agentes ao mesmo tempo.** Cada um no seu bloco, com a resposta aparecendo ao vivo.

![Três agentes, Claude, Gemini e Codex, trabalhando lado a lado no canvas, ligados a uma nota com o pedido.](docs/divulgacao/pecas/animacao-agentes.webp)

**O agente pede, você decide.** Uma página só abre no canvas depois do seu clique.

![Um agente pede para abrir uma página; a pessoa clica em Abrir como Página Web e o site aparece num bloco.](docs/divulgacao/pecas/animacao-pagina.webp)

**Imagem no canvas.** Descreva, veja o preço antes e confirme.

![A pessoa descreve um cartaz, confirma o preço e a imagem gerada vira um bloco do canvas.](docs/divulgacao/pecas/animacao-imagem.webp)

**Nada é escrito sem você ver.** O agente propõe o texto da nota, e você aceita ou recusa.

![Um agente propõe o texto de uma nota no painel Pedidos de escrita; a pessoa aceita e o texto entra na nota.](docs/divulgacao/pecas/animacao-escrita.webp)

As telas são do app real. O projeto e as respostas dos agentes são exemplos.

---

## Para quem não programa

O Felixo AI Core é um aplicativo de computador que reúne, num canvas (uma tela com blocos), as inteligências artificiais de linha de comando que você já usa, como Claude, Codex e Gemini. Cada agente vira um bloco, e os blocos podem trocar contexto entre si e com arquivos e notas.

- **Sistemas:** Windows, macOS 13 ou mais novo, e Linux.
- **Antes de abrir:** instale pelo menos uma das CLIs (`claude`, `codex` ou `gemini`) e entre com a sua conta nela, no próprio computador. O app usa as CLIs que você já tem.
- **Baixar:** a página de [Releases](https://github.com/Felipe-Alcantara/Felixo-AI-Core/releases) tem o instalador de cada sistema. Depois de instalado, o app procura atualizações e as instala quando você fecha (no Linux, use o AppImage para isso).
- **macOS:** o app não tem certificado pago da Apple, então a primeira abertura é bloqueada. Libere uma vez em **Ajustes do Sistema > Privacidade e Segurança > Abrir Mesmo Assim**. Depois de cada atualização o macOS pede a senha do chaveiro: clique em **Permitir Sempre**. O passo a passo está no [Guia do Usuário](docs/guias/GUIA-USUARIO.md#macos).
- **Para onde vai:** o [roadmap](docs/projeto/ROADMAP.md) mostra a direção e as ideias abertas.
- **Em inglês:** [README.en.md](README.en.md).

Se você é desenvolvedor, pule para [Como rodar](#como-rodar).

---

## O que é

Uma aplicação desktop que transforma as CLIs de IA que você já usa no terminal — Claude, Codex, Gemini e outros — em blocos de trabalho conectados num canvas visual.

O canvas é a superfície principal e recomendada do produto. O modo de chat foi
depreciado: continua acessível apenas como caminho legado para consultar,
exportar ou excluir sessões antigas, mas novas funcionalidades e fluxos devem
ser criados no canvas.

O objetivo de longo prazo é evoluir para um sistema capaz de escolher modelos, coordenar agentes, manter memória persistente e executar pipelines inteligentes com base em custo, contexto e objetivo da tarefa.

## Arquitetura atual

O projeto agora segue uma arquitetura híbrida:

- **Terminal Adapters** controlam CLIs autenticadas por assinatura.
- **Orchestrator Core** decide modo de execução, continuidade e contexto.
- **MCP Layer** (em construção): os servidores cadastrados em [Configurações → Integrações](./docs/guias/GUIA-USUARIO.md#mcps-dos-agentes) chegam ao Claude, ao Codex e ao Gemini ao abrir o terminal e são gravados também na configuração das CLIs do login do sistema (ali as senhas ficam em texto); no app, os segredos ficam no cofre do sistema. Dá para trazer os MCPs que você já tinha e entrar pelo Codex sem terminal. Cada MCP mostra o [estado e o motivo](./docs/guias/GUIA-USUARIO.md#o-que-fazer-quando-um-mcp-fica-vermelho), por agente e por conta do Claude e do Codex, e o app pode manter no ar um servidor compartilhado, um só para todos os agentes. O [catálogo curado](./docs/guias/GUIA-USUARIO.md#pelo-catálogo-sem-terminal) instala OBS Studio, [Blender](./docs/guias/GUIA-USUARIO.md#blender-cenas-objetos-e-materiais) (com o add-on), [YouTube](./docs/guias/GUIA-USUARIO.md#youtube-seu-canal) (com o seu projeto Google), Zernio, um [navegador para o agente](./docs/guias/GUIA-USUARIO.md#dar-um-navegador-ao-agente-playwright), o [Chrome DevTools para medir um site](./docs/guias/GUIA-USUARIO.md#medir-o-seu-site-com-um-agente-chrome-devtools), o [Firecrawl para ler e acompanhar sites](./docs/guias/GUIA-USUARIO.md#ler-e-acompanhar-sites-firecrawl) e o [GitHub oficial](./docs/guias/GUIA-USUARIO.md#github-leitura-por-padrão) (só leitura por padrão, usando a conta já conectada) sem terminal, com a origem e os riscos à vista ([formato das entradas](./docs/guias/GUIA-DESENVOLVEDOR.md#entrada [MCP do Storybook do próprio projeto](./docs/guias/GUIA-USUARIO.md#storybook-do-próprio-projeto-componentes) é reconhecido sozinho e vai só aos agentes abertos na pasta dele. Os [domínios .br](./docs/guias/GUIA-USUARIO.md#domínios-br-registrobr-função-do-app) são função do próprio app, sem MCP: os agentes consultam vencimento e DNS com `felixo dominio`, e o app avisa antes de vencer.

MCP não substitui as CLIs nem vira uma API universal de modelos. No Felixo AI Core, MCP é a camada de ferramentas; os modelos continuam entrando por adapters de terminal, APIs futuras ou modelos locais.

Veja a [visão da arquitetura atual](./docs/projeto/ARQUITETURA.md). A antiga
[especificação do orquestrador híbrido com MCP](./docs/_legado/arquitetura/ORQUESTRADOR-HIBRIDO-MCP.md)
fica preservada apenas como referência histórica.

---

## Estrutura do repositório

```text
Felixo-AI-Core/
├── start_app.py         porta de entrada: menu que instala, configura, inicia e mostra o status
├── felixo_launcher/     pacote Python por trás do menu (Git, Node, dependências, processos)
├── tests/               testes do launcher (unittest)
├── app/                 o aplicativo desktop (Electron + React/Vite)
│   ├── electron/        processo principal: IPC, PTY, SQLite, janelas e a CLI `felixo`
│   ├── src/             interface em React: canvas, terminais e o chat legado
│   ├── scripts/         automações do app: dev, benchmarks, smoke e release
│   ├── installer/       ganchos do instalador NSIS do Windows
│   └── resources/       skills e catálogo de MCPs que acompanham o app
├── docs/                documentação ativa (guias, projeto, validação, design) e registros arquivados
├── scripts/             utilitários do repositório (relatório diário de commits)
├── ai-clis/             atalhos de shell que abrem as CLIs de IA no Konsole (Linux/KDE, uso legado)
├── .github/             workflows de CI e Release, e os scripts que eles usam
├── CONTRIBUTING.md      como rodar, testar e enviar uma contribuição
├── SECURITY.md          como relatar uma falha de segurança
└── LICENSE              MIT
```

Instruções e configuração de agentes de IA (`CLAUDE.md`, `AGENTS.md`, `IA.md`, `.claude/`, `.agents/` e similares) não fazem parte do repositório: cada contribuidor usa as próprias, na sua máquina. Veja [CONTRIBUTING.md](./CONTRIBUTING.md#arquivos-para-agentes-de-ia).

O mapa da documentação está em [docs/README.md](./docs/README.md).

---

## Status atual

Base funcional entregue:

- Canvas visual como superfície principal, com agentes, arquivos, notas, grupos e páginas web
- Modo de chat legado, mantido somente para compatibilidade com sessões e exportações antigas; uma conversa pode ser excluída pela lixeira que aparece ao passar o mouse (ou chegar com Tab) na linha dela em **Recentes** ou no painel **Pesquisar**, depois de confirmar. A conversa é arquivada no banco local, sai da lista e, se estava aberta, a tela volta para um chat novo. Ainda não há como restaurá-la pela interface.
- Logs da CLI do chat com janela visual limitada, batching por frame e exportação de análise a partir do histórico completo da execução
- Backend Electron executando CLIs reais em streaming
- Adapters para `claude`, `codex` e `gemini`
- Launcher Openia para as interfaces compatíveis com OpenRouter, sem duplicar seu catálogo de modelos
- Perfis padrão para CLIs instaladas no sistema, sem depender dos scripts locais em `ai-clis/`
- Registry de Terminal Adapters
- Orchestrator Core inicial para decidir processo persistente, retomada nativa ou one-shot
- MCPs cadastrados pela interface, escolhidos por agente ou entregues a todos (Claude, Codex e Gemini), com segredos no cofre
- Catálogo curado de MCPs com instalação guiada (Context7, [Notion](./docs/guias/GUIA-USUARIO.md#notion-um-só-por-agente), OBS Studio, Blender, YouTube, [Zernio](./docs/guias/GUIA-USUARIO.md#zernio-agendar-posts-em-redes-sociais), GitHub, ElevenLabs, Firecrawl, Stripe, [Jira e Confluence](./docs/guias/GUIA-USUARIO.md#jira-e-confluence-atlassian-cloud), [Slack](./docs/guias/GUIA-USUARIO.md#slack-conectar-ler-e-responder-só-no-claude), [Zapier](./docs/guias/GUIA-USUARIO.md#zapier-ações-em-outros-apps-paga-por-tarefa), [Shopify](./docs/guias/GUIA-USUARIO.md#shopify-minha-loja-só-leitura) (a loja só com leitura), Railway (só consulta), Vercel (publica só com o seu sim), Supabase (preso a um projeto e só leitura, a menos que você libere), GoDaddy, [WhatsApp Business oficial da Meta](./docs/guias/GUIA-USUARIO.md#whatsapp-business-conta-comercial-oficial-da-meta), Navegador com Playwright, Remotion (vídeo com código, sem MCP), Chrome DevTools, Descript, Canva, Figma, Higgsfield, [Openia](./docs/guias/GUIA-USUARIO.md#openia-imagens-pelo-openrouter-com-teto-na-chave) (imagens pelo OpenRouter, com teto na chave), Microsoft 365 (só leitura), Excel e Word e PowerPoint, estes dois presos à pasta que você escolhe) e, só nos itens avançados e com aceite das regras legais, o [REA de engenharia reversa](./docs/guias/GUIA-USUARIO.md#rea-engenharia-reversa-nas-opções-avançadas), teste de saúde e desinstalação; o [Gmail da sua conta do Claude](./docs/guias/GUIA-USUARIO.md#gmail-pelo-conector-do-claude) só lê e rascunha até você liberar o envio, sempre com confirmação; [Google Drive e Agenda](./docs/guias/GUIA-USUARIO.md#google-drive-e-agenda-pelos-conectores-do-claude) usam o conector da sua conta do Claude, sem projeto no Google Cloud, e só mudam algo depois de perguntar; o [HubSpot se conecta pelo claude.ai](./docs/guias/GUIA-USUARIO.md#hubspot-crm-conectar-pelo-claudeai-só-no-claude); o [Google Flow aparece como não oferecido](./docs/guias/GUIA-USUARIO.md#google-flow-veo-não-oferecido), porque não tem API nem MCP
  - Nem todo conector foi testado com uma conta de verdade. Se algum não funcionar para você, abra uma [issue](https://github.com/Felipe-Alcantara/Felixo-AI-Core/issues) ou mande a correção num [pull request](./CONTRIBUTING.md)
- Empacotamento Electron Builder e base de auto-update via GitHub Releases
- Append incremental de resposta com cursor de streaming
- Botão de parar para interromper processo em andamento
- Canvas visual para organizar agentes, arquivos compartilhados, notas, grupos e páginas web (mini-navegador embutido)
- Launcher **Agente** com reutilização das últimas configurações e arquivo de planejamento opcional
- **Conta por terminal**: cada conta tem login próprio, então duas contas da mesma CLI convivem sem logout e o terminal escolhe em qual nasce
- **Configurações do Claude Code nos terminais**: a aba Config do `/status` em Configurações, como padrão global dos terminais novos com exceção por conta. Vale só nos terminais do app (`--settings`, flag ou variável da CLI); o `settings.json` e o `.claude.json` do Claude nunca são lidos nem gravados, e as opções do `.claude.json` sem caminho na CLI ficam só para leitura. O modo fast (Opus) cobra crédito pago e pede confirmação a cada terminal
- **Plugins das CLIs por conta** (Ferramentas > Plugins): lista o que a CLI da conta informa (Claude e Codex: instalados, disponíveis e marketplaces; Gemini: extensões instaladas) e instala, liga, desliga, atualiza e remove, além de adicionar e remover marketplaces do Claude e do Codex, sempre depois de você confirmar com a origem à vista
- **Cadeia de contas**, desligada por padrão: quando uma conta bate o limite, propõe continuar em outra, sempre com a sua confirmação, num bloco novo com o contexto e sem tocar no terminal antigo
- **Retomada de conversas com motivo**: ao reabrir o app ou reiniciar um bloco, o agente só volta sozinho à mesma conversa quando agente (Claude Code, Codex, ou Gemini CLI a partir da 0.57, conforme a versão instalada), pasta e conta coincidem; nos outros casos o cartão explica o motivo, sem mostrar IDs, e você escolhe entre a lista da CLI e uma conversa nova, sem apagar o registro (ver o [Guia do Usuário](docs/guias/GUIA-USUARIO.md#retomar-conversas-de-agentes))
- Entrega de contexto inicial por artefatos somente leitura, com trilha persistida `written → path-typed → read` em `logs/qa` para diagnosticar reinícios e trocas de terminal/agente
- Tela **Limites e uso**, no canvas e no Chat: a melhor conta para usar agora, quanto sobra em cada janela, quando volta e quem está gastando; no Codex, também os resets guardados de cada conta, com uso protegido por confirmação
- Bloco **Tarefas Notion** no canvas (**Ferramentas → Tarefas Notion** cria o bloco ou foca o que já existe), com conexão própria cifrada, seleção de database compartilhada, cache offline, CRUD de tarefas e a aba **Painel**: um cartão por repositório (ou por valor de qualquer coluna de escolha/ligação) com o placar de abertas e concluídas; o botão **Enviar para agente** (linha e detalhe) abre o agente do preset "Tasks do Notion" com a task no contexto e a CLI `notion-tasks` já autenticada: o token da conexão sai do cofre no processo principal e vai só para o ambiente (`NOTION_TOKEN`) daquele terminal, nunca para o renderer, argumento, log nem arquivo de contexto (sem a CLI, ou com uma versão anterior à 0.5.0, o app pergunta antes de instalar `notion-automacoes` com o `pipx` e segue o envio; o `pipx` e o Python 3.10+ precisam já estar no computador; um perfil ativo da própria CLI vence a conexão do app)
- Preview de Markdown com sanitização de HTML/URLs externos, remoção de ANSI, limite de 200.000 caracteres e imagens remotas bloqueadas por padrão; GFM e imagens locais seguem a autorização do arquivo
- Sincronização do Felixo System Design com diagnóstico Git redigido antes de chegar ao SQLite, QA Logger ou renderer; lista de guias (dá para seguir dois padrões juntos) e guias por projeto — arquivo `.felixo/system-design.json` no repositório (só vale depois de confirmado), pasta de guias ou escolha no app
- Superfícies do canvas que dividem o espaço entre si: painel, gaveta do terminal, Mini Map e dock encolhem uns pelos outros em vez de se cobrirem
- Escolha da **placa de vídeo** (Automático, Integrada ou Dedicada experimental) como opção avançada, com volta automática para Automático se a GPU falhar, e sugestão do **Modo Performance** em máquina com até 4 CPUs lógicas
- **Tutorial do canvas** no primeiro uso (projeto, agente, contexto, terminais, ferramentas e onde rever), não bloqueante e sem criar nada, e **Ajuda** na barra de ícones para reabrir o tutorial, ver novidades e redefinir. Quem já usava o app recebe só um aviso discreto da Ajuda, uma vez; o progresso fica versionado no SQLite local, sem reabrir a cada atualização (ver o [Guia do Usuário](docs/guias/GUIA-USUARIO.md#tutorial-e-ajuda))
- Frontend organizado por feature em `app/src/features/`, com o que é comum às telas em `features/shared/`
- Processo Electron modularizado em `core/`, `services/` e `windows/`
- **Sessões do celular** (Configurações → Agentes): a conversa que você começa no **+** do app do Claude no celular aparece sozinha no canvas, num bloco só de leitura que se atualiza ao vivo.
- Bloco **Agente na nuvem** (opção do menu **Agente**, em **Criar**): cria uma sessão do Claude Code na nuvem (`claude --cloud`) por um cartão no canvas, com confirmação antes de gastar crédito, follow-up e **Trazer para cá** (`--teleport`). A sessão só nasce de um clique confirmado: abrir, restaurar ou importar o canvas nunca criam (ver o [Guia do Usuário](docs/guias/GUIA-USUARIO.md#agente-na-nuvem))
- **Atalhos configuráveis** (ícone de teclado **Atalhos** no trilho fixo da esquerda): uma tecla para cada ação de Organizar (as três organizações, Selecionar / Mover e Enquadrar) e para abrir o painel Prompts, com aviso quando a combinação já é do sistema ou do app (ver o [Guia do Usuário](docs/guias/GUIA-USUARIO.md#navegação-no-canvas))
- **Canvas em várias telas** (botão **Telas** na barra de cima): abre o mesmo canvas em outro monitor, uma janela por tela, cada uma com a própria vista; blocos passam de uma tela para a outra com o clique direito ou `Ctrl+Alt+M` (ver o [Guia do Usuário](docs/guias/GUIA-USUARIO.md#canvas-em-várias-telas))
- **Pergunta rápida** (botão **Perguntar** na barra de cima, `Ctrl+Shift+Espaço` com o app em foco, ou `--pergunta` num atalho do sistema): responde sem abrir terminal, por streaming, com a CLI, o modelo e a conta que você define nas Configurações. A CLI fica aberta entre as perguntas da mesma conversa (Claude: ~8 s na primeira, ~1,4 s nas seguintes), em acesso total numa pasta de rascunho do app. A conversa pode ser copiada, virar nota ou continuar como agente (ver o [Guia do Usuário](docs/guias/GUIA-USUARIO.md#pergunta-rápida))
- Testes unitários para adapters, orquestrador, catálogo MCP e leitura JSONL

### Sincronização segura do Felixo System Design

O guia obrigatório é sincronizado pelo processo principal com `git`, sem shell, e nunca guarda credencial na URL. O Git só pode pedir login quando você clica; a sincronização automática falha com um aviso e os agentes seguem com o último conteúdo. Detalhes no [guia da sincronização](./docs/guias/GUIA-SYSTEM-DESIGN.md).

### Contas do GitHub

Em **Configurações**, a seção de contas do GitHub deixa várias contas conectadas ao mesmo tempo, o que o GitHub Desktop não faz. O login abre o navegador, no estilo do GitHub Desktop, e nenhum token aparece na tela. Uma conta vira a **padrão**, e cada agente nasce na conta escolhida ao abri-lo (ou na padrão). O projeto não lembra conta. O painel de Git e o Fetch All usam sempre a conta padrão.

Quando um agente precisa de outra conta, ele roda `felixo github pedir --conta <login> --motivo "..."`. O app mostra o pedido e só executa o comando depois de você escolher **Aprovar esta ação** (roda só aquele comando) ou **Liberar o agente para usar a conta** (vale para os próximos pedidos daquele agente).

- **Requisito:** o GitHub CLI (`gh`) instalado.
- **Nunca é tocado:** o `~/.gitconfig` e o login global do `gh`. Cada sessão tem a própria pasta, e o token fica nela.

## Stack

| Camada | Tecnologia |
|--------|-----------|
| Desktop | Electron 45 (macOS 13 ou mais novo) |
| Frontend | React 19 + TypeScript 7 + Vite 8 |
| Estilos | Tailwind CSS 4 (plugin `@tailwindcss/vite`) |
| Ícones | lucide-react |
| Tooling | ESLint 10 + typescript-eslint (sobre a API do TypeScript 6), Node 24.22.3 via `.nvmrc` |
| Testes | `node:test` nativo + Vitest |

### TypeScript 7 lado a lado com a API do 6

O `tsc` do projeto é o TypeScript 7 (compilador nativo), usado por
`npm run typecheck` e `npm run build`. O TypeScript 7.0 ainda não publica uma
API programática, e o typescript-eslint só aceita `typescript` abaixo de 6.1
enquanto a issue typescript-eslint#10940 está aberta. Por isso o `app/package.json`
segue a forma oficial do anúncio do 7.0 ("Running Side-by-Side with TypeScript
6.0") e instala os dois lado a lado por alias npm:

```json
"@typescript/native": "npm:typescript@^7.0.2",
"typescript": "npm:@typescript/typescript6@^6.0.2"
```

- `@typescript/native` é o TypeScript 7 e fornece o bin `tsc`;
- `typescript` é o pacote de compatibilidade do 6: `require('typescript')`
  (o que o typescript-eslint faz) recebe a API do TypeScript 6 e o bin dele se
  chama `tsc6`.

O nome do alias importa: o pacote do 6 também traz um `tsc`, e o npm resolve o
conflito pela ordem do nome (microsoft/typescript-go#4567). Com
`@typescript/native` o `node_modules/.bin/tsc` aponta para o 7 no npm 10 e no
npm 11; outros gerenciadores (Yarn Berry, Bun) resolvem esse conflito de outro
jeito e não são suportados aqui. Para conferir:

```bash
cd app
npx tsc -v                                  # Version 7.x
node -p "require('typescript').version"     # 6.0.x
```

O `npm test` confere essa fiação em cada SO onde roda, inclusive nos runners
Linux, macOS e Windows da CI (`app/scripts/typescript-toolchain.test.cjs`). No
notebook de referência (2 núcleos, 4 threads), o typecheck a frio caiu de
25,8 s para 3,2 s (p50) e o pico de RSS de 756 MiB para 452 MiB; números e
método em
[`app/benchmarks/README.md`](app/benchmarks/README.md#benchmark-do-typecheck).
Quando o typescript-eslint suportar o TypeScript 7, o alias do 6 pode sair e o
`typescript` volta a ser o pacote normal.

### Tailwind CSS 4

O renderer usa o Tailwind 4 pelo plugin oficial `@tailwindcss/vite`, registrado
em `app/vite.config.ts`. Não existem mais `tailwind.config.js` nem
`postcss.config.js`: a configuração mora no próprio `app/src/index.css` —
`@import 'tailwindcss' source('.')` (varre só `src/`), `@theme` com as fontes e
sombras extras e `@utility` para os tokens de tema (`text-theme-error`,
`rounded-theme`...).

Onde pôr CSS novo no `index.css` (motivo e medição em
[ARQUITETURA.md](docs/projeto/ARQUITETURA.md#tailwind-4-e-a-cascata-do-css-próprio)):

- regra de elemento ou variável global (`button`, `select`, `body`, `:root`):
  dentro de `@layer base`;
- classe própria (`.felixo-*`, override de `.react-flow__*`): fora de camada,
  como o resto do arquivo — ela vence qualquer utility sem `!`;
- utility reaproveitável que precisa de variantes (`hover:`, `disabled:`):
  `@utility`.

O Tailwind 4 exige Chromium 111+ (`color-mix()`, `@property`); o Electron 45 do
projeto traz o Chromium 156.

---

## Como rodar

Forma mais simples — abre o menu interativo onde você instala, configura e inicia:

```bash
python3 start_app.py
```

No menu você tem: **Iniciar/Rodar** (app desktop ou preview web), **Instalar/Setup**, **Configurar** (CLIs, permissões dos agentes e branch usada pela atualização explícita) e **Status/Sair**.

### Atualização automática

Ao iniciar, o launcher verifica sozinho se há uma versão nova da branch em que você está e atualiza antes de abrir o app — você não precisa ficar rodando `git pull` para saber se saiu novidade. Quando já está em dia, não mostra nada e não custa nada perceptível.

No macOS, ao escolher **Iniciar/Rodar**, aparece também uma confirmação de
atualização forçada, ativada por padrão. Se confirmada, ela sincroniza a branch
atual exatamente com `origin/<branch>` antes de abrir; alterações locais são
guardadas em `git stash`; commits locais divergentes são substituídos, mas
ficam recuperáveis pelo reflog do Git. Se essa atualização explícita falhar, o
app não abre uma versão antiga silenciosamente.

A atualização automática silenciosa só atualiza quando é seguro e **nunca impede o app de abrir**. Ela pula a atualização quando:

- há alterações locais não commitadas (seu trabalho sempre ganha da atualização);
- não há rede, ou o `fetch` demora demais (é interrompido e o app abre normalmente);
- o histórico divergiu, quando um fast-forward reescreveria commits locais;
- o checkout está em *detached HEAD*, sem branch para atualizar.

Atualiza a branch em que você **já está** — não troca de branch.

Para desligar (necessário em CI, que deve compilar exatamente o commit que baixou):

```bash
FELIXO_AUTO_UPDATE=off python3 start_app.py
python3 start_app.py --no-auto-update --web
```

Ou manualmente:

```bash
cd app
nvm use
npm install
npm run dev
```

Scripts/CI que já chamam `start_app.py` com flags continuam funcionando sem o menu (`--web`, `--skip-install`, `--update`, `--branch`) — ver [`docs/projeto/RODAR-VIA-CODIGO-FONTE.md`](docs/projeto/RODAR-VIA-CODIGO-FONTE.md).

## Rodar em outro PC

Pré-requisitos:

- Git
- Python 3
- Node.js 24 com npm (a versão do `.nvmrc`; o mínimo aceito é 22.12)
- Pelo menos uma CLI de IA instalada e autenticada: `codex`, `claude` ou `gemini`

Linux/macOS:

```bash
git clone https://github.com/Felipe-Alcantara/Felixo-AI-Core.git
cd Felixo-AI-Core
python3 start_app.py
```

Windows PowerShell:

```powershell
git clone https://github.com/Felipe-Alcantara/Felixo-AI-Core.git
cd Felixo-AI-Core
py start_app.py
```

O `start_app.py` instala as dependências Python do lock `requirements.txt`
(hoje `questionary`, `rich` e o grafo transitivo usado pelo menu) e as
dependências Node com `npm install` quando necessário. O arquivo
`requirements.in` contém somente as dependências diretas editáveis; o
`requirements.txt` é gerado pelo `uv` com versões exatas, marcadores para o
Python 3.9+ suportado e hashes de todas as distribuições. Não edite o lock
diretamente.

Para atualizar o lock de forma reproduzível, instale o `uv` e rode:

```bash
uv pip compile --universal --python-version 3.9 --generate-hashes \
  --upgrade --output-file requirements.txt requirements.in
python3 -m pip install pip-audit==2.10.1
python3 -m pip_audit --requirement requirements.txt --strict --progress-spinner off
```

O CI instala o mesmo lock com `--require-hashes` em todos os sistemas e
executa o `pip-audit` contra ele antes de aceitar a alteração.

### Se o Python for "externally managed" (macOS com Homebrew, Debian/Ubuntu)

Nessas instalações o `pip` recusa instalar pacotes no Python do sistema e responde `error: externally-managed-environment` (PEP 668).

O launcher lida com isso sozinho: primeiro verifica se os pacotes já estão disponíveis (é o caso de várias distribuições Linux, e aí nem tenta instalar); se faltarem, tenta `--user` e, se o sistema também bloquear, `--break-system-packages`.

Essas dependências servem só para desenhar o menu — o app em si é Node. Se a instalação falhar mesmo assim, o launcher avisa e **segue rodando o app normalmente**.

Se quiser o ambiente mais previsível em qualquer SO, use um virtualenv:

```bash
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
python3 start_app.py
```

No macOS, o launcher procura Node/npm em instalações comuns de Homebrew Apple Silicon, Homebrew Intel, MacPorts, NVM, fnm, Volta, asdf, mise e nodenv, mesmo quando o app é iniciado por uma GUI com `PATH` reduzido. Se precisar forçar um diretório específico, use `FELIXO_NODE_BIN=/caminho/do/bin`.

No Windows, o launcher resolve `npm.cmd` automaticamente e também procura Node.js em instalações comuns do instalador oficial, NVM for Windows, Volta, Scoop e `%APPDATA%\npm`.

Se quiser apenas abrir sem instalar dependências automaticamente:

```bash
python3 start_app.py --skip-install
```

Se alguma CLI não estiver no `PATH`, defina `FELIXO_CLI_PATHS` com a pasta onde o comando está instalado.

Os blocos de agente do canvas abrem com o **Yolo** (acesso total) desligado de fábrica: vale a permissão configurada na própria CLI, que normalmente pede confirmação. Para um agente rodar sem perguntar, marque **Yolo** ao abri-lo ou ligue **Configurações → Agentes → Agentes nascem com acesso total**.

O Chat e a Pergunta rápida não têm terminal e usam acesso total por padrão: o Claude com `--permission-mode bypassPermissions`, o Codex com `--dangerously-bypass-approvals-and-sandbox` e o Gemini com `--yolo`. A exceção é o Chat com Codex App Server ou Gemini ACP, que pede confirmação enquanto **Pedir confirmação em ações sensíveis** estiver ligado (vem ligado), e o Claude, se também for marcada **Pedir confirmação também no Claude** (vem desmarcada). O interruptor fica em **Configurações → Orquestrador**, que mostra **Acesso total ativo** quando ele está desligado. Para reduzir o acesso, use o seletor **Acesso** no campo de mensagem do Chat ou no Orquestrador: **Acesso total** (padrão), **Editar no projeto** ou **Só leitura**. O modo em vigor aparece no alto do Chat e do painel do Orquestrador, e cada abertura de CLI o registra na atividade da CLI. Um pedido sem resposta em 10 minutos é negado, a não ser que traga uma opção recomendada e a ação seja só de leitura ou busca (hoje nenhuma CLI marca uma recomendada). Para reduzir o acesso no Chat e na Pergunta rápida, use `FELIXO_CLAUDE_PERMISSION_MODE=default|plan|auto|dontAsk|acceptEdits|off`, `FELIXO_CODEX_FULL_ACCESS=off` ou `FELIXO_GEMINI_FULL_ACCESS=off` (também em **Configurar**, no menu do `start_app.py`). Essas variáveis não mudam os blocos do canvas.

## Guias de uso

Os recursos do dia a dia têm guias próprios, para este README ficar no essencial:

| Guia | O que cobre |
|------|-------------|
| [Guia do canvas](./docs/guias/GUIA-CANVAS.md) | Organizar os blocos, área útil e foco, remover a seleção, identidade das inserções de prompt e máquinas com poucas CPUs ou mais de uma placa de vídeo. |
| [Guia de temas](./docs/guias/GUIA-TEMAS.md) | Criar, importar e compartilhar um tema de cores, com o terminal. |
| [Guia de contas, limites e diagnóstico das CLIs](./docs/guias/GUIA-CONTAS-E-LIMITES.md) | Ver e trocar a conta da CLI oficial, diagnóstico das CLIs, **Limites e uso por conta**, conta por terminal e cadeia de contas. |
| [Guia da sincronização do Felixo System Design](./docs/guias/GUIA-SYSTEM-DESIGN.md) | Como o guia obrigatório é sincronizado e quando o Git pode pedir login. |
| [Guia de auditoria de dependências e SBOM](./docs/guias/GUIA-DEPENDENCIAS-E-SBOM.md) | O que o CI audita, o SBOM e como repetir localmente. |

## Openia como launcher de OpenRouter

O gerenciador de modelos (Modelos > CLIs oficiais) também identifica o `openia` como
launcher oficial. Ele não é apresentado como um modelo fictício: na configuração
de spawn, o Felixo consulta o registro do Openia e oferece interface, modelo e
chave na própria interface, mantendo o catálogo no Openia como fonte única.

Quando o Openia não está instalado, o botão **Instalar** mostra o repositório de
origem e pede confirmação antes de executar o `pip` remoto. A instalação usa o
Python do sistema (`python3` no Linux/macOS ou `py` no Windows), não depende de um
clone local e não entra na instalação automática baseada em npm do app. Depois de
instalado, o botão de spawn já pode abrir a interface escolhida sem repetir a
configuração no terminal. O botão de terminal do gerenciador continua abrindo o
menu manual do Openia para quem quiser administrá-lo diretamente.

O spawn usa `openia list --json` e `openia models --json`. Sem uma conta
selecionada, a chave do login do sistema é enviada ao
`openia key set-stdin felixo --json` exclusivamente por stdin. Com uma conta
selecionada, a chave é guardada cifrada no perfil daquela conta e chega ao
processo somente como `OPENROUTER_API_KEY`; ela não é herdada do login do
sistema nem compartilhada com outra conta. Em ambos os casos, nenhum segredo
entra em argumento, log, preferência do canvas ou dado do node. O terminal já
nasce com `openia run <interface> --provider --model <id> --dir <projeto>` (ou
`--no-model`), sem o prompt de interface, modelo ou pasta. Se Python, `pip` ou o
comando `openia` não estiverem disponíveis, o cartão informa a falha e o restante
do app continua utilizável. A versão pode ser conferida com `openia --version`.

### Gerar imagem pelo canvas

Na seção **Criar** da barra lateral do canvas, **Gerar imagem** (logo abaixo de
**Abrir imagem**) abre um painel com dois campos. O primeiro é a descrição da
imagem, com até 4.000 caracteres (Ctrl/Cmd+Enter gera). O segundo é o modelo,
escolhido no catálogo público de imagem do OpenRouter. O Openia gera com a chave
do OpenRouter configurada **nele**: o Felixo nunca lê essa chave, e a geração pode
consumir créditos da conta. Na primeira vez nenhum modelo vem escolhido; depois,
o último escolhido é lembrado.

Durante a geração, o painel mostra "Gerando imagem…" com os segundos decorridos,
e **Cancelar** interrompe o pedido. Fechar o painel (Esc ou clique fora) não
interrompe a geração: o botão da barra continua em "Gerando imagem…" e, se a
geração falhar com o painel fechado, ganha um ícone de alerta. Ao
terminar, a imagem entra no canvas como bloco temporário, com **Remover
temporário**. Os erros aparecem com mensagens fixas: chave ausente ou recusada,
falta de créditos (o OpenRouter exige saldo mínimo na conta para gerar imagem:
US$ 1,00 em 09/10/2026), limite de gasto da própria chave esgotado (com um Openia
mais novo que a 0.2.1), limite de requisições, modelo indisponível, provedor do
modelo fora do ar, rede, tempo esgotado ou catálogo indisponível (com **Tentar de novo**). É preciso ter o
Openia 0.2.0 ou mais novo instalado, com a chave configurada, e rede para o
catálogo. Com um Openia anterior (sem `openia image`), o painel diz isso e
oferece **Atualizar o Openia**, que instala a versão fixada no catálogo de CLIs
depois de uma confirmação. O contrato com o Openia está em
[`docs/projeto/OPENIA-IMAGEM-CONTRATO.md`](docs/projeto/OPENIA-IMAGEM-CONTRATO.md).

## n8n como adição opcional

O Felixo instala e gerencia a instância **oficial** do [n8n](https://n8n.io)
pelo Docker, ou conecta a um n8n que a pessoa já tem (n8n Cloud ou servidor
próprio, por URL). Nada do n8n vai no instalador do Felixo; a imagem é baixada
só depois da confirmação, em **Configurações → Integrações → Workflows do n8n**.

- **Pré-requisito:** Docker Desktop (o Felixo detecta e orienta, não instala).
- **Instância local:** imagem `docker.io/n8nio/n8n:2.49.9` (versão fixada; o banco
  do n8n só migra para frente), contêiner `felixo-n8n`, volume `felixo-n8n-data`,
  porta só em `127.0.0.1:5678`, `--restart unless-stopped` e telemetria desligada.
  Fica ligada com o app fechado. Os nós Code rodam num runner à parte
  (`docker.io/n8nio/runners`, mesma versão, contêiner `felixo-n8n-runners`, rede
  `felixo-n8n-net`, sem porta no computador), longe das credenciais do n8n; uma
  instalação de antes disso tem o botão **Separar os nós Code**, que recria o
  contêiner e mantém o volume.
- **Desligar e remover:** pela tela; sem o Felixo, `docker stop felixo-n8n` e
  `docker update --restart no felixo-n8n`. Desinstalar mantém o volume; apagar os
  dados pede confirmação.
- **Editor:** abre num bloco Página Web, no perfil `n8n`.
- **Execuções no canvas:** o bloco **Execuções do n8n** lista as 30 mais recentes
  (workflow, estado, início, duração e erro censurado), abre cada uma no editor e
  repete ou para com confirmação. Precisa de uma chave de API do n8n, colada nas
  Configurações e guardada cifrada no processo principal.
- **Agentes do canvas (MCP):** o token do MCP do n8n, colado uma vez, entra no
  registro de MCP do app (cifrado) com dois cadastros: **n8n (ler e executar)**,
  sem as ferramentas que criam, mudam ou apagam (lidas do `tools/list` da própria
  instância), e **n8n (também criar e editar)**, que só existe com os nós Code à
  parte. Claude, Codex e Gemini recebem o escolhido no agente ou no preset, com a
  trava aplicada pela CLI (`--disallowedTools`, `disabled_tools`, `excludeTools`).
  Junto vêm as skills oficiais do n8n (`n8n-io/skills` 1.3.0, commit fixado,
  conferidas arquivo a arquivo), só para os agentes com o n8n. O plugin oficial não
  é instalado: ele traria um MCP próprio, sem a trava, e hooks.
- **Licença:** o n8n usa a Sustainable Use License (uso pessoal ou interno).

Código em [`app/electron/services/n8n/`](app/electron/services/n8n/); uso no
[Guia do Usuário](docs/guias/GUIA-USUARIO.md#workflows-do-n8n).

## Como distribuir

Build local:

```bash
cd app
npm run dist
```

O workflow `.github/workflows/release.yml` publica instaladores para Linux,
Windows e macOS depois que o CI do commit em `main` passa (também pode ser
acionado manualmente para um SHA já validado). O app empacotado verifica
atualizações no início e periodicamente; quando encontra uma versão nova
publicada no GitHub Releases, baixa automaticamente e instala ao fechar.

O workflow também valida cada instalador na própria matriz do Linux, Windows e
macOS: abre o app empacotado, cria um PTY real, usa o npm-runtime que foi
embarcado para instalar e atualizar uma CLI de teste e registra o resultado em
`release-smoke-<plataforma>.json` junto dos artefatos da release. Esse JSON
também registra a quantidade/bytes do npm-runtime e os tempos de startup,
primeira instalação e atualização; o benchmark `npm run
benchmark:npm-runtime:check` compara a árvore anterior e a política atual em
cada SO antes do empacotamento. O inventário `package-inventory-<plataforma>.json`
é anexado à execução e à release para permitir conferir o conteúdo distribuído.

Observações importantes:

- Usuários precisam ter as CLIs `codex`, `claude` e/ou `gemini` instaladas e autenticadas no próprio sistema; para usar o launcher Openia, precisam também de Python 3 e pip.
- Se a CLI não estiver no `PATH`, defina `FELIXO_CLI_PATHS` com os diretórios extras onde os comandos estão instalados.
- No Linux, prefira o AppImage para auto-update dentro do app; pacote `.deb` é útil para instalação tradicional, mas não segue o mesmo fluxo de atualização automática.
- **macOS: assinatura ad-hoc, sem certificado da Apple e sem notarização.** O pacote sai selado (o smoke da release reprova se não sair), mas o Gatekeeper ainda bloqueia a primeira abertura de cada download; o usuário libera em **Ajustes do Sistema > Privacidade e Segurança > Abrir Mesmo Assim**. As atualizações feitas pelo app não pedem isso de novo, mas o chaveiro pede a senha na primeira abertura de cada versão. Acabar com o bloqueio exige uma conta do Apple Developer Program (US$ 99/ano) e os secrets de assinatura no workflow de release ([guia](docs/guias/GUIA-ASSINATURA-DE-RELEASE.md)).
- **macOS 13 (Ventura) ou mais novo.** O Electron 44 em diante não abre no macOS 12 (Monterey); o app empacotado declara esse mínimo no `Info.plist` (`minimumSystemVersion`), então o macOS 12 recusa a abertura com um aviso claro.
- No Windows, o SmartScreen pode alertar enquanto não houver assinatura, mas o app abre após confirmar.

Detalhes de instalação por sistema operacional: [Guia do Usuário](./docs/guias/GUIA-USUARIO.md#2-instalação-por-sistema-operacional).

---

## Validação

Aplicação:

```bash
cd app
npm run typecheck
npm test
npm run test:native
npm run test:frontend
npm run test:canvas-context
npm run lint
npm run build
```

`npm run test:canvas-context` inclui a matriz ponta a ponta do contexto. Ela
repete por padrão 50 vezes os fluxos de reidratação após restart, troca de
agente no mesmo node, reabertura de terminal, dois terminais simultâneos,
confiança de pasta do Claude e relançamento do Codex após auto-update. Para uma
execução curta de diagnóstico, defina `FELIXO_CONTEXT_MATRIX_RUNS=1`; para
guardar a evidência em um caminho específico, use
`FELIXO_CONTEXT_MATRIX_REPORT=build/context-matrix.json`. Cada artefato deixa
os estados `written`, `path-typed` e `read` no JSONL diário do QA em
`logs/qa/qa-AAAA-MM-DD.jsonl`; uma leitura ausente ou erro registra `failed` e
faz a matriz falhar.

`npm run check:hardware` (depois de `npx vite build`) confere no app real a
escolha de placa de vídeo e a sugestão do Modo Performance: abre o app com um
perfil temporário, escolhe a placa pela tela, reabre e lê a GPU em uso pelo CDP
(`SystemInfo.getInfo`); também simula um início que travou, uma GPU que sobe
desligada, o ambiente do `prime-run` e um relançamento que não voltou. Passe
`--expect-integrada=0x8086 --expect-dedicada=0x10de` (vendorIds da máquina) para
exigir a GPU certa em cada cenário; sem eles, só relata. Com
`--app-image=<arquivo.AppImage>` os cenários rodam no pacote AppImage em vez de
`electron .`, e `--app-image-arg=--appimage-extract-and-run` roda o pacote sem
FUSE (extraído).

`npm run typecheck` usa o cache incremental do `tsc -b` (TypeScript 7) sem
relaxar a verificação. Para uma auditoria limpa dos dois projetos TypeScript,
use `npm run typecheck:full`; para comparar cinco execuções frias e cinco
incrementais, use `npm run benchmark:typecheck:check`. O `npm run lint` continua
lendo os `.ts` com a API do TypeScript 6 (ver
[TypeScript 7 lado a lado com a API do 6](#typescript-7-lado-a-lado-com-a-api-do-6)).

O instalador leva um `npm-runtime` próprio para instalar CLIs sem Node/npm
externo. A política de empacotamento remove apenas documentação e artefatos de
desenvolvimento comprovadamente não runtime; compare-a com a política anterior
e valide instalação/atualização offline nos três SOs com
`npm run benchmark:npm-runtime:check` dentro de `app/`. O smoke do release
também registra o tamanho do runtime e os tempos do npm no artefato real.

Ao abrir o app, a preparação automática das CLIs começa alguns segundos depois.
A cada rodada o npm-runtime consulta os canais publicados de cada CLI no registry
(`latest` e os de pré-lançamento, como `next`, `preview` e `alpha`) e leva para a
versão mais nova entre eles a cópia que o app mantém no prefixo gerenciado e, quando
existir, a instalação feita pelo npm global do sistema. Instalação nativa, Homebrew,
pnpm ou Volta não são alteradas. Uma CLI aberta (por um agente ou por outro programa,
como a extensão do Claude no navegador) é atualizada assim mesmo: o npm troca o
pacote e o processo aberto segue na versão antiga até ser reiniciado. Se o npm
encontrar arquivos travados, ou se o registry estiver indisponível, a rodada fica
agendada para uma nova tentativa em 5 minutos. Uma consulta ao registry que não
responde em 30 segundos é refeita na hora, com 90 segundos, antes de o registry
contar como indisponível. O que mudou de versão aparece num
aviso curto. A cópia do app usa a última versão/hash revisados no manifesto do
release; a instalação global do sistema não é atualizada com esse fallback, mas
um shim ausente de um pacote global já existente pode ser reparado na própria
versão instalada. A instalação ainda confere o
`dist.integrity` da versão exata antes de extrair o pacote. Em automações isoladas,
use `FELIXO_AUTO_INSTALL_CLIS=0` para desativar essa rodada.

Para avaliar uma substituição sem mudar o produto, use
`npm run benchmark:package-managers -- --check` em `app/`. A bancada mede o
npm-runtime, pnpm, Yarn Classic, Yarn moderno e Corepack em prefixos
descartáveis, com bootstrap e fixtures locais. Ela não roda em PR: o workflow
`.github/workflows/nightly.yml` roda a comparação completa nos quatro SOs
todo dia e publica um JSON por SO.
O resultado Linux de 03/09/2026 manteve o npm como recomendação: pnpm foi
funcional, mas maior e mais lento; Yarn Classic preservou global install com
layout próprio; Yarn moderno não ofereceu o global install exigido; e Corepack
adicionou bootstrap/cache. Nenhuma migração deve ocorrer sem repetir o smoke
com CLIs reais, scripts nativos, cache offline e os três sistemas.

### Auditoria de dependências e SBOM

O CI audita as dependências do app e do launcher e gera o SBOM; a árvore de produção precisa estar sem vulnerabilidades. Detalhes e como repetir localmente no [guia de auditoria](./docs/guias/GUIA-DEPENDENCIAS-E-SBOM.md).

### Estrutura do launcher

O `start_app.py` na raiz é a porta de entrada (exigida pelo padrão de qualidade) e apenas chama o pacote `felixo_launcher/`, onde cada módulo tem uma responsabilidade:

| Módulo | Responsabilidade |
|---|---|
| `paths` | Caminhos do repositório e configurações compartilhadas |
| `config` | Arquivo local de configuração escrito pelo menu |
| `node` | Encontrar Node.js/npm e montar o ambiente dele |
| `commands` | Resolver e executar comandos filhos |
| `process` | Parar o app e limpar processos de execuções anteriores |
| `node_deps` | Manter `app/node_modules` em dia com o `package.json` |
| `python_deps` | Instalar as dependências Python do próprio launcher |
| `git` | Atualizar o checkout com as regras de update da branch atual/explicita |
| `runner` | Preparo de ambiente e o caminho sem menu (flags) |
| `menu` | O menu interativo — interface principal do launcher |

Cada módulo tem seu arquivo de teste correspondente em `tests/`.

---

## Roadmap

Ver [ROADMAP.md](./docs/projeto/ROADMAP.md) para fases, checklists, metas e backlog completo.

---

## Licença e contribuições

Distribuído sob a licença MIT; o texto completo está em [LICENSE](./LICENSE).

Contribuições são bem-vindas. Comece pelo [CONTRIBUTING.md](./CONTRIBUTING.md): como rodar, como testar e as regras de commit. Falhas de segurança não vão em issue pública: veja o [SECURITY.md](./SECURITY.md). O fluxo de branches e commits (direto na `main` por padrão, branch só nas exceções) está na [política de branch do Guia para Desenvolvedores](./docs/guias/GUIA-DESENVOLVEDOR.md#política-de-branch), e o [Roadmap](./docs/projeto/ROADMAP.md) lista a direção do projeto e as ideias abertas para quem quiser ajudar. Ao participar, siga o [Código de Conduta](./CODE_OF_CONDUCT.md).

### Sobre

Felixo AI Core é parte do ecossistema FelixoVerse.

### Autor

Criado e mantido por Felipe Martin ([@Felipe-Alcantara](https://github.com/Felipe-Alcantara)).

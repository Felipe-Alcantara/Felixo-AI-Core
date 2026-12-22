# Módulos de agente

Status: **formato v1 implementado** (seção 3): validação, exportação e importação de `.fxmodule` com confirmação (`app/src/features/canvas/services/agent-module.ts`), e o time do módulo abre pela lista de instalados ("Abrir time"). Os pilotos A e B estão publicados em `docs/modulos/`. A assinatura do catálogo é conferida na importação (seção 6). O resto é proposta: piloto C, `template` aplicado ao canvas, limite de `writesTo` e a tela e a publicação do catálogo. As decisões de produto foram tomadas em 25/11/2026 (seção 7).
Base medida: `main` em `34ffba5c`, em 25/11/2026.

Legenda, usada em todo o texto:

- **[CÓDIGO]**: existe no repositório. O caminho e a linha foram lidos nesta revisão.
- **[PLANEJADO]**: aparece só em tarefas do Notion. Nenhum código o executa.
- **[PROPOSTA]**: desenho novo deste documento, sem evidência no código.

## 1. O que é um módulo

Um módulo de agente é um pacote de dados que monta, para uma área, o que um agente precisa: os **presets** (CLI, modelo, contexto), os **prompts** do catálogo (o que pedir), as **skills** (como fazer), os **servidores MCP** exigidos (o que pode tocar), um **time** opcional e um **template de canvas** (onde o resultado aparece). Ao instalar, a pessoa vê o que o módulo pede e confirma.

Na v1, um módulo não:

- traz código executável (script, binário ou comando de shell);
- cria tipo de agente novo: usa as CLIs que o app já abre (`claude`, `codex`, `gemini`, `antigravity`). `openia` é launcher e fica de fora (`app/src/features/canvas/services/agent-preset.ts:31`);
- guarda segredo nem caminho de máquina: credencial é declarada pelo nome e pedida à pessoa;
- liga o modo Yolo.

"Módulo" aqui é unidade de produto. Não confundir com os módulos de código de `app/src` e `app/electron`.

O app já tem dois formatos de troca com o mesmo padrão (JSON com `format` e `version`): `felixo-agent-preset` v1 e `felixo-canvas` v1. O módulo seria o terceiro, no mesmo padrão.

## 2. O que já existe

### 2.1 Peças

Caminhos relativos a `app/`, exceto onde indicado.

| Peça | Onde | Estado | Papel num módulo |
| --- | --- | --- | --- |
| Preset de agente, formato `felixo-agent-preset` v1 | `src/features/canvas/services/agent-preset.ts:20-22` (formato), `:70` (validação), `:128` (saída), `:145` (entrada) | [CÓDIGO] | quem é o agente: CLI, modelo, esforço, fast, yolo, contexto, skills, cor |
| Presets salvos pela pessoa | `electron/services/storage/agent-presets-repository.cjs`; tela `src/features/canvas/components/tools/AgentPresetsPanel.tsx`; nome `.fxpreset` em `src/features/canvas/services/agent-preset-editor.ts:66` | [CÓDIGO] | editar, duplicar e trocar arquivo |
| Presets nativos (4) | `src/features/canvas/services/agent-preset.ts` (`NATIVE_PRESETS`): Tasks do Notion (codex), Escritor de tasks (claude), Revisor de PR (claude), Depurador (claude) | [CÓDIGO] | agentes prontos; não se editam, duplica-se |
| Time de 4 papéis | `src/features/canvas/services/agent-team-template.ts` (`TEAM_ROLES`, `buildTeamLaunch`; o time de módulo sai de `buildModuleTeamLaunch`); acionado em `src/features/canvas/components/TerminalMenu.tsx` (`openTeam`) | [CÓDIGO]; o padrão do menu é fixo no código, o de módulo vem do arquivo | template de time. Os papéis são genéricos (entregável, critério de aceite), não de programação |
| Revisão produtor × checador | `electron/cli/review-command.cjs` (`felixo revisao enviar, pendentes, ler, aprovar, recusar`); `electron/services/agent-review-store.cjs`; painel `src/features/canvas/components/AgentReviewsPanel.tsx` | [CÓDIGO] | o resultado só sai depois da aprovação do checador; o terminal que enviou não aprova nem recusa a própria revisão; depois de 3 recusas seguidas, a pessoa libera uma nova rodada no canvas |
| Catálogo de prompts (21) | `src/features/shared/data/automations.ts:6` | [CÓDIGO] | o que pedir. 12 são de código e 9 são gerais (pelos títulos, contagem feita aqui) |
| Escopos de prompt (7) | `electron/services/storage/automation-scopes.json`: chat, code, docs, git, notion, planning, security | [CÓDIGO] | categoria. Escopo novo exige migração do SQLite (o próprio arquivo avisa) |
| Prompt em Markdown | `src/features/canvas/services/prompt-markdown.ts:1-12` (cabeçalho YAML e corpo) | [CÓDIGO], sem número de versão | troca de prompt entre máquinas |
| Skills embutidas (24) | `resources/skills/<nome>/SKILL.md`, com `name` e `description` no frontmatter; copiadas no pacote por `package.json:98` | [CÓDIGO] | como fazer. 11 são de desenvolvimento e 13 são de canvas, Notion ou rotina (contagem por nome, feita aqui) |
| Skills da comunidade (8) | `electron/services/skills/skills-catalog.cjs:173-237`, referenciadas pela URL de origem | [CÓDIGO] | não são baixadas; o agente lê a URL quando precisa |
| Skills da pessoa | `electron/services/skills/skills-catalog.cjs:298` (`listAvailableSkills`, origem `user`) | [CÓDIGO] | painel de Skills |
| Registro de MCP ("instalar uma vez") | `electron/services/mcp/mcp-registry.cjs` (segredos cifrados por `safeStorage`); `mcp-injection.cjs` (entrega no spawn: argumentos no Claude e no Codex; no Gemini, pasta própria de `gemini-home.cjs`, e `session/new` no ACP); ligados em `electron/main.cjs:1074-1075` | [CÓDIGO], sem tela | um módulo pode exigir servidores pelo `id`. Não há canal IPC nem tela para instalar |
| MCPs nas CLIs, importação e login | `mcp/cli-sync.cjs` e `cli-configs.cjs` (grava no login do sistema só o que é do app; só no app instalado ou com `FELIXO_MCP_CLI_HOME`); `mcp-import.cjs` (lê CLIs e contas); `mcp-codex-login.cjs` (`codex mcp login`) | segredos em texto nos arquivos das CLIs | decisões de 30/11/2026 |
| CLI `felixo` do agente | `electron/cli/felixo.cjs:111-168` (grupos `browser`, `context`, `canvas`, `perguntar`, `revisao`, `fetch-all`, `devtools`) | [CÓDIGO] | o agente pede para ler e escrever no canvas; cada pedido (`felixo.cjs:425`, `:455`, `:471`) aparece para a pessoa aprovar em `AgentCanvasWriteRequestsPanel.tsx` |
| Canvas portátil `felixo-canvas` v1 | `electron/services/canvas-transfer.cjs:12-13` (formato), `:23` (cria), `:35` (lê) | [CÓDIGO] | base do template de canvas |
| Geração de imagem (Openia e OpenRouter) | `electron/services/openia-image-service.cjs:39` (catálogo público de modelos), `:77` (mensagem de saldo), `:175` (serviço); botão `src/features/canvas/components/GenerateImageButton.tsx` | [CÓDIGO], paga | criativo. `README.md:373-374` diz que a conta precisa de saldo mínimo de US$ 1,00 (medido em 09/10/2026) |
| Ditado | `electron/services/speech/speech-transcription.cjs:49-53` (servidor local ou chave da nuvem) | [CÓDIGO] | entrada por voz |
| Notion no canvas | `electron/services/notion-service.cjs`, `notion-client.cjs`, `notion-ipc-handlers.cjs`; painéis `NotionTasksPanel.tsx` e `NotionRepoBoard.tsx`. A CLI `notion-tasks` é externa ao repositório | [CÓDIGO] | produtividade; o token fica no cofre e só vai ao terminal do agente |
| Página Web no canvas | `src/features/canvas/components/WebpageNode.tsx`; `felixo browser` em `electron/cli/felixo.cjs` | [CÓDIGO] | onde o resultado aparece |
| Orquestrador | `electron/services/orchestration/` (runner e presets de prompt); `electron/services/orchestrator/delegation-policy.cjs` | [CÓDIGO] | coordena sub-agentes. `orchestrator-prompt-presets.json` tem 12 blocos; `gitDiscipline` e `codeQualityStandard` só valem ao delegar código |
| Terminal comum | `src/features/canvas/components/AgentConfigFields.tsx:100` ("Nenhum (shell)") | [CÓDIGO] | base de módulo de configuração de sistemas, sem allowlist de comandos |

### 2.2 O que não existe no código

Só existe como tarefa no Notion ou como ideia:

- integração com n8n (nenhuma menção em `app/`);
- agente de pergunta rápida. O `felixo perguntar` é outra coisa: o agente faz uma pergunta com opções no canvas (`electron/cli/felixo.cjs:371-376`);
- presets Narrador, Diretor de live, Estúdio de imagem e vídeo, Social media e Apresentação a partir de fontes de fatos;
- integrações com Higgsfield, Zernio, OBS, yutu, Shopify e Excel MCP. A busca por esses nomes em `app/` achou só `src/features/canvas/services/excalidraw-embeds.ts:24`, uma lista de domínios para embed, sem integração.

## 3. Contrato `felixo-module` v1 [CÓDIGO]

Arquivo JSON com `format: "felixo-module"` e `version: 1`. Importar recusa versão maior que a do app, como `parsePresetFile` (`agent-preset.ts:161-166`). As chaves são em inglês, como nos outros formatos; os textos são em português.

| Campo | Obrigatório | Regra | Base no código |
| --- | --- | --- | --- |
| `format`, `version` | sim | `"felixo-module"` e `1` | mesmo padrão de `felixo-agent-preset` (`agent-preset.ts:116-121`) |
| `id` | sim | slug `^[a-z0-9][a-z0-9-]{0,39}$` | mesmo padrão do registro MCP (`mcp-registry.cjs:8`) |
| `name`, `description` | sim | até 60 e 160 caracteres | `PRESET_NAME_MAX` (`agent-preset.ts:24`) e `normalizePreset` |
| `areas` | sim | ids da seção 4: `programacao`, `produtividade`, `criativo`, `social`, `sistemas`, `escritorio`, `video`, `audio-live` | [PROPOSTA] |
| `moduleVersion`, `minAppVersion` | sim | semver do módulo; versão mínima do app (hoje `0.1.0`, `package.json:5`) | [PROPOSTA] |
| `author`, `license` | sim | nome de exibição; identificador SPDX | `LICENSE` é MIT; decisão de licença (seção 7) |
| `publisher`, `signature` | só no catálogo | opcionais em módulo local e obrigatórios em módulo do catálogo. `publisher` identifica quem publicou; `signature` assina o arquivo e é conferida antes de instalar. Formato: `ed25519:<id da chave>:<base64>` (seção 6) | [CÓDIGO] `agent-module-signature.ts` |
| `presets` | sim (um ou mais) | presets no formato portátil: sem `id`, `cwd` e `native`; cada um com `role` (`agente`, `coordenador`, `produtor` ou `checador`) | a saída já omite `id`, `cwd` e `native` (`agent-preset.ts:128-130`) |
| `team` | não | `links`: pares de índices em `presets` que dizem quem entrega a quem; o time são os presets citados neles | generaliza `handsOffTo` (`agent-team-template.ts:19`, `:79-81`) |
| `prompts` | não | lista de ids do catálogo (`default-…`) | o texto já está no app; v1 não aceita prompt novo |
| `skills` | não | os ids vêm dentro de `presets[].skillIds`, só do catálogo do app | `skillIds` (`agent-preset.ts:52`) |
| `mcpServers` | não | lista de `{ "id", "required" }` apontando para o registro | `mcp-registry.cjs`; sem instalação automática na v1 |
| `requirements` | sim | `clis`, `tools`, `accounts`, `keys` (só nome e finalidade), `systems` | nome de segredo validado por `SECRET_NAME_PATTERN` (`mcp-registry.cjs:9`) |
| `cost` | sim | `text` e `paidServices`, mostrados antes de instalar; o app não mede na v1 | [PROPOSTA]; o Openia já consulta o preço do modelo (`openia-image-service.cjs:88`) |
| `permissions` | sim | `writesTo` (ex.: `canvas`, `notion`), `folders` (sempre escolhidas pela pessoa), `yolo` (sempre `false`) | `yolo` existe no preset (`agent-preset.ts:48`); no módulo fica proibido |
| `template` | não | um `felixo-canvas` v1 completo | validado por `canvas-transfer.cjs:35` |

### Exemplo

Módulo que monta uma peça que já existe (piloto A, seção 5):

```json
{
  "format": "felixo-module",
  "version": 1,
  "id": "anotacoes-para-tarefas",
  "name": "Anotações viram tarefas (Notion)",
  "description": "Transforma anotações cruas em tarefas do Notion, conferindo o database antes de escrever.",
  "areas": ["produtividade"],
  "moduleVersion": "1.0.0",
  "minAppVersion": "0.1.0",
  "author": "Felixo AI Core",
  "license": "MIT",
  "presets": [
    {
      "role": "agente",
      "name": "Tasks do Notion",
      "description": "Trabalha uma task do Notion seguindo o fluxo completo.",
      "icon": "📋",
      "color": "sky",
      "agentId": "codex",
      "model": "",
      "effort": "",
      "fast": false,
      "yolo": false,
      "contextPrompt": "Você é o agente de tasks do Notion deste canvas. Leia o que o link é antes de escrever…",
      "skillIds": ["builtin-notion-operacoes", "builtin-notion-anotacoes-para-tarefas", "builtin-memoria-viva-ia-md"]
    }
  ],
  "prompts": ["default-notion-intake", "default-notion-safe-ops"],
  "mcpServers": [],
  "requirements": {
    "clis": ["codex"],
    "tools": ["notion-tasks"],
    "accounts": ["Notion conectado no app"],
    "keys": [],
    "systems": ["windows", "linux", "macos"]
  },
  "cost": { "text": "Sem custo próprio; usa a cota da conta da CLI escolhida.", "paidServices": [] },
  "permissions": { "writesTo": ["notion"], "folders": [], "yolo": false }
}
```

O exemplo é um módulo local, por isso não tem `publisher` nem `signature`. O arquivo publicado do piloto A, com os dois presets, é `docs/modulos/anotacoes-para-tarefas.fxmodule`.

Sistemas, conferidos em 22/12/2026: a CLI `notion-tasks` é externa ao repositório (pacote `notion-automacoes`, Python 3.10 ou mais novo, instalado pelo pipx). A suíte dela passa em Windows, Linux e macOS na CI do `Felixo-Notion-MCP` (commit `d26b8098`). O arquivo foi importado e instalado pela tela no app publicado, em perfil limpo, nos três sistemas (22/12/2026, máquinas do GitHub).

### Regras de validação [CÓDIGO]

1. `format` e `version`: formato diferente ou versão maior é recusado (base: `parsePresetFile`).
2. Cada preset: `agentId` precisa ser CLI que não é launcher (`agent-preset.ts:79-80`). Modelo e esforço inválidos viram padrão (`:82-85`), como hoje.
3. `yolo` é `false` em todo preset do módulo. Regra nova.
4. `skillIds` e `prompts` só aceitam ids do catálogo do app. Id desconhecido recusa a instalação e lista o que faltou (`findMissingSkillIds`, `agent-preset-editor.ts:45`).
5. Limites do preset valem: contexto de 20 000 caracteres e 30 skills (`agent-preset.ts:25-26`).
6. `team.links` só com índices válidos em `presets`.
7. Nenhum campo aceita caminho absoluto, `cwd` ou valor de segredo. A saída já deixa `cwd` de fora (`agent-preset.ts:128-130`); o resto é regra nova.
8. Antes de instalar, tela com requisitos, custo, permissões, skills e servidores MCP. Confirmação explícita.
9. Arquivo com `signature` só é instalado se disser o `publisher`, a chave for uma das que o app conhece (`CATALOG_KEYS`) e a assinatura conferir com o conteúdo; senão é recusado com o motivo. Sem `signature` é módulo local: `publisher` não é conferido e a tela diz isso. Como apagar a `signature` transforma o arquivo em local, a tela do catálogo, quando existir, precisa exigir a assinatura.

O que a implementação fixou onde o contrato não dizia:

- `permissions.folders` e `presets[].pedePastas` só dizem o acesso (`leitura` ou `escrita`); a pasta quem escolhe é a pessoa, no preset.
- `license`: os identificadores SPDX mais comuns e `LicenseRef-`.
- `presets`: até 20. `team.links` liga dois presets diferentes.
- `minAppVersion` acima da versão do app recusa a instalação.
- Campo desconhecido é ignorado, mas também passa pela regra 7.
- O módulo instalado fica no `localStorage`; reinstalar o mesmo `id` cria presets novos e troca o registro.

## 4. Áreas-alvo

Ids usados em `areas`. As três primeiras áreas são Programação, Produtividade e Criativo (seção 7). A ordem da última coluna é recomendação: a decisão escolheu as áreas, não a ordem.

| Área (id) | Já existe (código) | Falta | Bloqueio | Ordem |
| --- | --- | --- | --- | --- |
| Programação (`programacao`) | presets Revisor de PR, Depurador e Par de programação no VS Code; time de 4 papéis; 12 prompts de código; 11 skills de desenvolvimento | empacotar; não exige código novo | nenhum | 1 (prova do contrato) |
| Produtividade (`produtividade`) | preset Tasks do Notion; 2 skills de Notion; 3 prompts de Notion; painéis de Notion no canvas; módulo do piloto A | nada no piloto A (conferido em 22/12/2026, ficha A) | a CLI `notion-tasks` é externa e vai como requisito | 2 (prova fora de código) |
| Criativo (`criativo`) | geração de imagem pelo Openia e OpenRouter; botão no canvas; Página Web; preset Assistente 3D e Blender pelo catálogo de MCPs | módulo do piloto B (preset e texto de estilo inicial); conferir com uma conta com saldo; edição e variações | custo por imagem; saldo mínimo na conta | 3 |
| Social media (`social`) | nada no código; escrita no canvas e Página Web | integração com redes (Zernio, planejada) e calendário | termos de cada rede; contas da pessoa; publicar sem confirmação | depois |
| Configuração de sistemas (`sistemas`) | terminal comum ("Nenhum (shell)") | `terminal.run_allowlisted` (planejado) e receitas com desfazer | sem allowlist, o módulo daria terminal livre | depois da allowlist |
| Escritório (`escritorio`) | registro de MCP no backend | tela para instalar o servidor e escolher a pasta; Excel MCP e Word/PowerPoint (planejados) | não existe tela de MCP | depois da tela |
| Vídeo (`video`) | Remotion pelo catálogo, sem MCP (projeto, prévia e preset Vídeo com código) | Higgsfield (planejado); tocar o MP4 no bloco de arquivo | custo por crédito; licença do Remotion para empresas (relatado na task) | depois |
| Áudio e live (`audio-live`) | preset Diretor de live; OBS pelo catálogo de MCPs | preset Narrador (só tarefa); integração yutu; empacotar | credenciais de terceiros; MCP com segredo | depois |

## 5. Fichas dos três pilotos [PROPOSTA]

Os pilotos A e B estão empacotados. C é só ficha.

**A. Anotações viram tarefas (Notion), área `produtividade`**

- Presets: Escritor de tasks (`native:escritor-tasks`) escreve as tarefas; Tasks do Notion (`native:tasks-notion`) as executa.
- Prompts: `default-notion-safe-ops`, `default-notion-crosslink` (o `default-notion-intake` só aponta para a skill de anotações e fica fora do Escritor).
- Skills: `builtin-notion-anotacoes-para-tarefas`, `builtin-notion-operacoes`, `builtin-destilar-anotacoes` no Escritor; `builtin-notion-operacoes`, `builtin-memoria-viva-ia-md` no Tasks do Notion.
- Requisitos e custo: CLI `notion-tasks` e conexão Notion do app; o custo é a cota da CLI.
- Pronto: `docs/modulos/anotacoes-para-tarefas.fxmodule` (baixar e usar Importar na tela de presets). Nenhum preset novo: o arquivo copia os dois nativos, e por isso os instalados ganham "(cópia)" no nome. Um teste (`agent-module.test.ts`) acusa se um nativo mudar e o arquivo ficar para trás.
- Conferido em 22/12/2026, na v0.1.702 com conta real, database de teste e Claude Haiku: a cópia instalada de "Escritor de tasks" rodou `notion-tasks --json schema` antes de gravar, criou as 2 tarefas com `importar-tarefas` e relatou título, id e etapa. Nessa versão o agente perguntou antes de começar; a entrega do primeiro pedido foi corrigida depois (`context-file-delivery.ts`). O "Tasks do Notion" (Codex) só foi aberto sem conta.
- Critério de aceite: num perfil limpo, instalar o arquivo, abrir o preset e colar anotações. O agente confere o database antes de escrever, como manda `default-notion-safe-ops`.

**B. Imagem para redes sociais, área `criativo`**

- Presets: um, "Imagem para redes sociais", com a CLI `claude` e o estilo inicial no `contextPrompt`. Existe só dentro do módulo, não como preset nativo. O agente escreve a descrição e não gera: a instrução proíbe `openia image` e outro comando que gaste crédito.
- Prompts: nenhum do catálogo serve; o texto de estilo fica no `contextPrompt`.
- Skills: `builtin-escrever-em-elementos-do-canvas`, `builtin-abrir-paginas-no-navegador`.
- Requisitos e custo: Openia 0.2.0 ou mais novo e conta OpenRouter com saldo. O custo por imagem vem do preço do modelo; quando o preço não vem, o Openia avisa (`openia-image-service.cjs:88`).
- Pronto: `docs/modulos/imagem-para-redes-sociais.fxmodule` (baixar e usar Importar na tela de presets). Nenhum código novo no app.
- Falta conferir: uma geração com conta real, e a pessoa responsável ajustar o texto de estilo. O módulo não foi instalado em Linux nem em macOS.
- Critério de aceite: sem saldo, aparece a mensagem de saldo (`openia-image-service.cjs:77`); com saldo, a imagem chega ao canvas pelo botão existente.

**C. Programação em time, área `programacao`**

- Presets: Revisor de PR, Depurador e os quatro papéis do time (`role`: `coordenador`, `produtor`, `produtor`, `checador`).
- `team.links`: `[[0,1],[0,2],[1,3],[2,3]]`, iguais às do time do menu; por isso os quatro papéis vêm primeiro em `presets`.
- Prompts: `default-plan-feature`, `default-code-review`.
- Skills: `builtin-revisar-pull-request`, `builtin-depurar-causa-raiz`, `builtin-escrever-testes-que-valem`.
- Requisitos e custo: CLI (padrão `claude`) e uma pasta de repositório local; o custo é a conta da CLI.
- Código pronto: "Abrir time" abre o `team` do módulo (um preset por papel); o time do menu não mudou. Falta escrever o `.fxmodule`. O app não acrescenta instrução de papel: o uso de `felixo revisao` vai no `contextPrompt` de cada preset.
- Critério de aceite: instalar, abrir o time (4 terminais e 4 ligações) e fechar um ciclo de `felixo revisao` com uma recusa e uma aprovação.

O terceiro candidato da task de origem, configuração de sistemas, não entra: depende de `terminal.run_allowlisted`, que está só planejado.

## 6. Distribuição, confiança e segurança [PROPOSTA]

- **Distribuição:** o módulo local é um arquivo `.fxmodule`, importado pela tela de presets, no mesmo modelo do `.fxpreset`. Módulos de terceiros são publicados num catálogo público, com moderação (seção 7). O catálogo vem depois do formato.
- **Requisitos do catálogo:**
  - revisão: nenhum módulo é publicado sem moderação humana;
  - assinatura: o módulo publicado é assinado, e o app a confere antes de instalar. Mudar o arquivo depois de publicado invalida a assinatura;
  - permissões declaradas: CLIs, contas, chaves pelo nome, servidores MCP, pastas, o que escreve e o custo, mostrados antes de instalar;
  - licença declarada: identificador SPDX;
  - por consequência: publicador identificado, retirada de módulo com motivo registrado e o app aplicando o que foi declarado, não só mostrando.
- **Assinatura [CÓDIGO]:** Ed25519 (existe no Node e no Electron, sem dependência nova e sem parâmetro para errar). A chave é de quem mantém o catálogo, não do publicador: assinar quer dizer "passou pela revisão", e o `publisher` vai dentro do que é assinado. Assina-se o JSON inteiro menos `signature`, com as chaves dos objetos em ordem, então reindentar não invalida e mudar qualquer valor invalida.
  - Guarda: a chave privada fica num arquivo cifrado com senha, fora do repositório. O script recusa criá-la dentro dele e nunca escreve por cima.
  - Criar e assinar, com a senha em `FELIXO_CATALOGO_SENHA`, a partir de `app/`: `node scripts/modulo-assinar.cjs chave <chave.pem>` e `node scripts/modulo-assinar.cjs assinar <chave.pem> <modulo.fxmodule>`. Só assina o que o app aceitaria instalar e que diz o `publisher`.
  - Troca: o id da chave vai na assinatura. Acrescente a chave nova em `CATALOG_KEYS`, assine de novo e tire a antiga numa versão seguinte. Chave vazada: tirar já; o que foi assinado com ela deixa de instalar.
  - Hoje `CATALOG_KEYS` está vazia: nenhum arquivo assinado instala até quem mantém o projeto criar a chave.
- **Fluxo de publicação [PROPOSTA], a confirmar por quem mantém o projeto:**
  - envio: pull request com o `.fxmodule`;
  - revisão: quem mantém o projeto, sem prazo prometido;
  - critérios: ler toda instrução e endereço citado; nada que peça para esconder ações, ignorar regras ou mandar dados para fora; requisitos, permissões e custo batem com o que o texto manda fazer; publicador identificável; licença SPDX;
  - aprovação: assinar com o script e juntar o pull request;
  - retirada: tirar do catálogo com o motivo no commit. Cópia já baixada continua conferindo: invalidar um módulo só pede uma lista de retirados, ainda não desenhada.
- **Confiança:** módulo não executa código. O risco é o texto: `contextPrompt`, skills e a comunidade. As skills da comunidade não são baixadas; o agente lê a URL de origem quando precisa (`skills-catalog.cjs:1-18`). Um módulo de terceiro pode trazer instrução maliciosa para um agente com acesso a arquivos. Por isso a tela de confirmação mostra o que o módulo pede, inclusive as URLs.
- **Permissões:** `yolo` proibido. Pastas sempre escolhidas pela pessoa. `permissions.writesTo` declara o que o módulo escreve, mas o app não aplica isso hoje: é regra nova.
- **Segredos:** o módulo declara nome e finalidade. O valor fica no cofre do app (`mcp-registry.cjs`, com `safeStorage`) e nunca no arquivo.
- **Custo:** declarado antes de instalar. Quem paga é a conta de quem usa.
- **Licença e Windows:** o AI Core e os módulos curados seguem MIT (`LICENSE`). Módulo de terceiro escolhe a própria licença, não é relicenciado pelo projeto e não entra no instalador do app (este último ponto, a confirmar na frente do catálogo). A assinatura gratuita do instalador pelo SignPath exige que nenhum componente seja proprietário nem haja licença comercial dupla (`docs/guias/GUIA-ASSINATURA-DE-RELEASE.md`): conferir na release.
- **n8n:** módulo de n8n só depois da task de desenho da integração, que trata da licença Sustainable Use. O texto da licença citado na task de origem (lido em 15/10/2026) não foi reverificado aqui.
- **Conteúdo interno:** o catálogo de 95 papéis de agente, segundo a task correspondente no Notion, vem de um plano interno e não está no repositório. Módulos públicos não trazem esse material.

## 7. Decisões de 25/11/2026

### Áreas primeiras: Programação, Produtividade e Criativo

- Data: 25/11/2026.
- Motivo: o que essas áreas usam já existe no app (a imagem tem custo e exige saldo). Escritório pediria antes uma tela de instalação de MCP, e Configuração de sistemas, a allowlist de terminal, só planejada.
- Efeito: os três pilotos da seção 5 estão nessas áreas. A ordem de implementação não foi decidida.

### Terceiros: catálogo público, com moderação

- Data: 25/11/2026.
- Motivo: abrir os módulos a quem não é da equipe. A moderação, a assinatura e as permissões declaradas existem porque o texto de um módulo orienta um agente com acesso a arquivos.
- Efeito: os requisitos da seção 6. O catálogo fica fora da v1 (seção 8).

### Licença: tudo MIT; terceiros escolhem a própria

- Data: 25/11/2026.
- Motivo: é a licença que o repositório já usa (`LICENSE`) e mantém possível a assinatura gratuita do Windows pelo SignPath. O projeto não relicencia módulo de terceiro, só exige que a licença dele esteja declarada.
- Efeito: `license` é obrigatório, com identificador SPDX (seção 3).

## 8. Fora da v1

Cada corte tem a menor versão que fica:

- Parâmetros de prompt e exemplos clicáveis: fica o texto fixo no `contextPrompt`.
- Prompts novos dentro do módulo: fica só a referência ao catálogo.
- Skills embutidas no módulo: fica só a referência ao catálogo do app.
- Instalar MCP pelo módulo: fica declarar o `id` que já existe no registro.
- Código ou script: nunca entra na v1.
- Atualização automática: fica reinstalar o arquivo.
- Catálogo público: decidido (seção 7), mas vem depois do formato. A conferência de assinatura já existe (seção 6); faltam a chave, a tela, a publicação e a lista de retirados.

## 9. Tasks e docs relacionados

- Preset v2 (Notion): contrato técnico de agente que o módulo usa. Os campos de `presets` devem bater com ele.
- Entregar a instrução do preset num artefato próprio (Notion): hoje o contexto do preset vai para o fim do skills-manifest.
- Templates de canvas e catálogo de papéis (Notion, concluídos): o time de 4 papéis está no código; o catálogo não está.
- Escritor de tasks (Notion): base do piloto A.
- Instalar um MCP uma vez (Notion): dona da tela de instalação que as áreas de escritório exigem.
- n8n e Release/SignPath (Notion): licença e assinatura, citadas na seção 6.
- Catálogo público de módulos (Notion): já tem decisão (seção 7); vem depois da task do formato `felixo-module` v1.
- `docs/projeto/ROADMAP.md`, em "Ideias de longo prazo", lista "plugins e marketplace de skills". Atualizar depois, como direção, não como recurso.
- `docs/projeto/INVENTARIO-CANVAS.md` é gerado pelo código (`src/features/canvas/inventory/canvas-inventory.ts`) e não repete este inventário.

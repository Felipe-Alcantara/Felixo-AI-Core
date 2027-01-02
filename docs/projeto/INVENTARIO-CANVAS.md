# Inventário operacional do canvas

<!-- Gerado por src/features/canvas/inventory/canvas-inventory.ts. Não edite à mão: rode `npm run docs:inventario-canvas` em app/. -->

Contrato visual/E2E da superfície principal. Cada elemento diz quem é o dono, em que estado
pode estar e por quê, o que cada controle faz e como falha, onde o estado persiste, que
canais IPC usa, que testes o cobrem e quais lacunas estão abertas, cada uma com task.

## Como o contrato é conferido

`canvas-inventory.test.ts` (vitest) falha quando:

- um tipo de bloco (`CanvasNodeType`) ou uma ferramenta (`CanvasTool`) não tem entrada (o `tsc` já recusa);
- um arquivo de `src/features/canvas/components/` com controle não é dono de nenhum elemento;
- o número de controles declarados de um arquivo difere do que o código tem (`<button`, `role="button"`/`role="menuitem"`, `<FelixoSelect`, `<FelixoToggle`, `<ActivityRailButton`);
- o localizador de um controle não aparece no arquivo dono, ou falta efeito ou falha conhecida;
- um canal IPC citado não existe em `electron/preload.cjs`;
- um teste citado não existe, ou a função de smoke citada não está no script;
- uma lacuna não aponta uma task do Notion;
- este documento não bate com os dados.

Ferramenta, bloco ou botão novo: acrescente a entrada em `src/features/canvas/inventory/data/` e rode
`npm run docs:inventario-canvas` (em `app/`) para regenerar este arquivo.

**Escopo.** Tudo que o canvas renderiza. Os modais de `features/chat` ficam de fora: o chat é
legado e o canvas não os abre. "Presente no código" não é "funcionando": o efeito de cada
controle foi lido no código e, quando há teste, o teste é citado na linha. Controle sem teste
é efeito lido, não visto rodando.

## Números

- **Elementos:** 196 (13 blocos, 19 ferramentas, 164 outras superfícies)
- **Controles:** 777, dos quais 184 com teste específico
- **Elementos sem nenhum teste:** 0
- **Lacunas:** 89 (alto 2, médio 51, baixo 36), em 63 tasks

## Moldura do canvas

### Trilho de ícones da sidebar

- **ID:** `chrome-activity-rail` · **Dono:** `src/features/canvas/components/CanvasToolbar.tsx`
- **Persistência:** localStorage felixo:canvas-sidebar-collapsed (sidebar recolhida); nenhuma para a ferramenta ativa (activeTool) e o menu Ajuda
- **IPC:** nenhum
- **Depende de:** `useHelpMenu`, `useOnboardingNovelties`, `onboardingStore`, `loadOnboardingUi`, `OnboardingErrorBoundary`, `setActiveTool (CanvasView)`, `changeSidebarCollapsed (CanvasView)`
- **Sobreposição:** nav.felixo-activity-rail dentro da aside da sidebar (z-26), coluna fixa de 52 px na borda esquerda, acima da topbar e da statusbar (18). Ajuda é o sexto botão do grupo de cima (≈ 271 de ≈ 289 px na altura mínima): um botão novo acima dela recorta o alvo. O menu Ajuda abre em portal (z 1000).
- **Testes:** `scripts/canvas-smoke-moldura.cjs` → `checarTrilhoProjetosEConfiguracoes`, `scripts/canvas-smoke-moldura.cjs` → `checarDialogosRedimensionaveis`, `scripts/canvas-smoke-onboarding.cjs` → `alternarSidebar`, `scripts/canvas-smoke-onboarding.cjs` → `conferirTecladoDoMenuAjuda`, `scripts/canvas-smoke.cjs` → `checarAuditoriaDeAcessibilidade`, `scripts/canvas-smoke.cjs` → `checarLandmarksVisiveis`, `src/features/onboarding/onboarding-boundaries.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Sempre visível (52 px), expandida ou recolhida a sidebar: menu do canvas, Chat, Buscar, Projetos, Notificações e Ajuda no grupo de cima; Atalhos, Configurações e recolher/expandir no de baixo. A dica de Buscar traz Ctrl+K e a de Notificações ensina a tecla do próximo agente (Alt+N de fábrica). Com a janela baixa (altura mínima de 500 px) o trilho rola em vez de recortar os últimos ícones (overflow-y: auto, sem barra visível). |
| pending | Sino com notificationCount > 0: badge numérico e contorno pulsante (felixo-activity-rail-button-highlight); Ajuda com novidades: ponto e rótulo com a contagem (helpButtonLabel). |
| success | Botão da ferramenta aberta com is-active (Notificações, Atalhos, Ajuda e menu do canvas); aria-expanded nos que alternam. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `felixo-btn-icon felixo-activity-rail-button relative` (button) | clique | Base de todos os ícones do trilho (ActivityRailButton): aria-label e title iguais ao rótulo, aria-expanded só nos que alternam, data-notifications-trigger, data-felixo-help-trigger, data-canvas-tool-trigger e data-felixo-tour-anchor conforme as props; o clique executa o onClick de cada uso. | Sem falha própria; o resultado é o de cada uso abaixo. | — |
| `t('blocos.toolbar.abrirMenu')` (rail) | clique | toggleSidebar → changeSidebarCollapsed: abre ou recolhe a coluna da sidebar, grava felixo:canvas-sidebar-collapsed ("1"/"0") e muda o toolbarWidth do provider (painéis, topbar, statusbar e pílula de zoom acompanham). | Sem localStorage a escolha vale só nesta sessão (catch documentado). | `scripts/canvas-smoke-onboarding.cjs` → `alternarSidebar` |
| `label="Chat"` (rail) | clique | onOpenChat → App troca a tela para o chat (setScreen("chat")); o CanvasView inteiro desmonta. Na volta, a vista que a pessoa tinha ajustado (pan e zoom) é a mesma. | Ao desmontar, os saves com debounce pendentes são gravados na hora (e no pagehide); o store de terminais ainda fica órfão (ver lacunas). | `scripts/canvas-smoke-contas.cjs` → `checarCardDoOrquestrador` |
| `label={t('blocos.toolbar.buscar')}` (rail) | clique | onSelectTool("search"): abre o painel Buscar com o foco no campo, ou fecha se já estava aberto (setActiveTool alterna). | Sem falha própria; o painel tem o próprio tratamento de erro. | `scripts/canvas-smoke.cjs` → `checarFocoAoAbrirFerramenta` |
| `label={t('blocos.toolbar.projetos')}` (rail) | clique | onSelectTool("projects"): abre ou fecha o painel Projetos. | Sem falha própria; o painel tem o próprio tratamento de erro. | — |
| `highlight={notificationCount > 0}` (rail) | clique | onSelectTool("notifications"): abre ou fecha o painel Notificações; ao fechar pelo painel o foco volta a este botão (data-notifications-trigger). Mostra o badge com agentes aguardando + atualização pendente. | Sem falha própria. | `scripts/canvas-smoke.cjs` → `checarInteracoes` |
| `helpButtonLabel(help.novidades)` (rail) | clique | help.toggle: ao abrir dispensa o aviso de novidade (onboardingStore.dismissNotice) e carrega o menu Ajuda pelo chunk preguiçoso (loadOnboardingUi); fechar devolve o foco ao botão. | Falha do chunk ou do menu vira "nada na tela" (OnboardingErrorBoundary devolve null e registra no QA Logger); a próxima abertura tenta de novo. | `scripts/canvas-smoke-onboarding.cjs` → `abrirMenuAjuda` |
| `label={t('blocos.toolbar.atalhos')}` (rail) | clique | onSelectTool("shortcuts"): abre ou fecha o painel Atalhos (atalhos das ações de Organizar e de abrir Prompts, com aviso de conflito). | Sem falha própria; o painel tem o próprio tratamento de erro. | — |
| `label={t('blocos.toolbar.configuracoes')}` (rail) | clique | openSettings(): abre o diálogo Configurações por cima do app inteiro (SettingsDialogHost, montado no App); não é mais um painel do canvas e abrir ou fechar não desmonta nada. Ao fechar, o foco volta a este botão. | Sem falha própria; o diálogo carrega o conteúdo sob demanda e mostra "Carregando configurações…" até chegar. | — |
| `t('blocos.toolbar.expandir')` (rail) | clique | O mesmo toggleSidebar do menu do canvas, no grupo de baixo, com rótulo "Recolher sidebar"/"Expandir sidebar" e o ícone do painel. | Sem localStorage a escolha vale só nesta sessão. | `scripts/canvas-smoke.cjs` → `checarElementosAbertosEmViewportsCriticos` |

### Coluna da sidebar (marca, alça e rodapé)

- **ID:** `chrome-sidebar-frame` · **Dono:** `src/features/canvas/components/CanvasToolbar.tsx`
- **Persistência:** localStorage felixo:canvas-sidebar-collapsed; localStorage felixo:canvas:sidebar-width (alça de largura; Home ou duplo clique esquece); processo principal: canvas:clear apaga o canvas salvo e os .md
- **IPC:** `canvas:clear`
- **Depende de:** `useResizableSidebarWidth`, `useCanvasTransfer`, `useAppVersion`, `deveMostrarRodapeDeStatus`, `SidebarSection`
- **Sobreposição:** aside absolute (top 0, bottom 0, left 0) z-26, por cima da topbar (18, largura total) e da statusbar (18); abaixo do overlay isBusy (50), dos diálogos (60) e dos menus em portal (1000). A alça (felixo-resize-handle, z-2) ocupa 6 px na borda direita. Os popovers de Criar e Organizar são inline (rolam dentro da coluna), não flutuam.
- **Testes:** `scripts/canvas-smoke-moldura.cjs` → `checarAlcaDaSidebar`, `scripts/canvas-smoke-moldura.cjs` → `checarLimparComOverlay`, `src/features/canvas/components/focus-keyboard-a11y.test.ts`, `scripts/canvas-smoke-teclado.cjs` → `checarNomesAcessiveisDaSidebar`, `scripts/canvas-smoke.cjs` → `checarElementosAbertosEmViewportsCriticos`, `scripts/canvas-smoke.cjs` → `checarAuditoriaDeAcessibilidade`, `scripts/canvas-smoke-onboarding.cjs` → `sa2`, `src/features/canvas/components/toolbar-flyout.test.ts`, `src/features/canvas/components/toolbar-status.test.ts`, `electron/services/canvas-ipc-handlers.test.cjs`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarSidebarExpandidaEmJanelaEstreita`

| Estado | Quando |
| --- | --- |
| normal | Expandida (largura var(--felixo-sidebar-width), 240–560 px, padrão 288): marca, "Canvas / Meu canvas", seções Criar, Organizar e Ferramentas, e rodapé com versão, Limpar e status de atualização/CLIs. |
| pending | isClearing: o botão mostra "Limpando…". |
| disabled | Recolhida (sidebarCollapsed): só o trilho; o conteúdo fica aria-hidden e inert. "Limpar" desabilitado com isBusy e com o canvas travado (clearAll também recusa sozinho, e o importar idem). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `felixo-sidebar-collapse-button` (button) | clique | Botão ao lado da marca: toggleSidebar recolhe a coluna (o mesmo efeito do trilho) e grava felixo:canvas-sidebar-collapsed. (desabilitado: some com a sidebar recolhida (conteúdo inert)) | Sem localStorage a escolha vale só nesta sessão. | — |
| `onClick={onClear}` (button) | clique | Limpar: requestClear abre a confirmação (ClearCanvasDialog). Confirmada, clearAll cancela saves pendentes e chama canvas:clear (apaga nós, arestas e os .md do canvas no processo principal); depois limpa o store de terminais, fecha gaveta e ferramenta e zera nós e arestas na tela. (desabilitado: isBusy (limpando, exportando ou importando)) | Recusa do processo principal vira window.alert com a mensagem ("Não foi possível limpar o canvas."); cancelar a confirmação não muda nada. | — |

### Seção Criar da sidebar

- **ID:** `chrome-sidebar-create` · **Dono:** `src/features/canvas/components/CanvasToolbar.tsx`
- **Persistência:** canvas salvo (canvas:save via persistNode); processo principal: o .md do bloco novo (canvas-file:write)
- **IPC:** `files:pick-image`, `text-file:pick`, `canvas-file:write`, `canvas:save`
- **Depende de:** `NamedCreateButton`, `UrlCreateButton`, `useWebviewProfiles`, `explainUrlInput`, `addNode (CanvasView)`, `findFreeNodePosition`
- **Sobreposição:** Dentro da sidebar (z-26); os popovers são inline (felixo-sidebar-inline-panel) e empurram a seção para baixo em vez de cobrir o canvas. O menu de perfis (FelixoSelect) abre em portal (z 1000).
- **Testes:** `scripts/canvas-smoke-moldura.cjs` → `checarCriarBlocos`, `src/features/shared/ipc/ipc-failures-2.test.ts`, `scripts/canvas-smoke.cjs` → `checarInteracoes`, `src/features/canvas/services/url-utils.test.ts`, `src/features/canvas/services/node-geometry.test.ts`, `electron/services/file-attachments-ipc-handlers.test.cjs`, `electron/services/canvas-files-ipc-handlers.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Seção "Criar" aberta: Agente (TerminalMenu, que também cria o Agente na nuvem), Novo bloco, Abrir imagem, Gerar imagem, Grupo, Página Web e Janela de outro programa; cada botão com nome abre um popover inline. |
| error | Página Web com endereço recusado: "Endereço não aceito: <motivo>." ou "Informe o endereço do site." (role="alert", campo com aria-invalid). |
| disabled | Sidebar recolhida: a seção fica inert. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `t('blocos.toolbar.abrirImagemDica')` (button) | clique | onOpenImage → pickAndOpenImageFile: seletor nativo (files:pick-image); a imagem escolhida vira um bloco de arquivo de imagem (fileKind "image"), selecionado e centralizado na área útil, e é salvo (canvas:save). | imagem não suportada, maior que 25 MB ou IPC caído aparece na barra de status (reportActionFailure "abrir-imagem"); cancelar o seletor não faz nada. | — |
| `data-felixo-tour-anchor={tourAnchor}` (button) | clique | Gatilho de NamedCreateButton (usado por "Novo bloco" e "Grupo"): abre ou fecha o popover com o campo de nome (aria-expanded); Esc ou clique fora fecha e devolve o foco ao gatilho. | Sem falha própria. Clique fora puxa o foco de volta ao botão mesmo quando a pessoa clicou em outro lugar (ver lacuna). | — |
| `onCreate(name.trim() \|\| undefined)` (button) | clique | Criar (ou Enter no campo): "Novo bloco" chama addFileNode (cria nome-<timestamp>.md por canvas-file:write e um bloco de arquivo); "Grupo" chama addNode("group") com o nome ou "Grupo". O bloco nasce numa posição livre da área visível, entra no fim do dock (orderIndex) e é salvo por canvas:save. | Se a criação do .md (canvas-file:write) falhar, o bloco não nasce e a barra de status mostra a falha; falha do canvas:save aparece na barra de status e no console. | — |
| `{secondaryLabel}` (button) | clique | "Abrir arquivo existente…" (só em Novo bloco): fecha o popover e chama pickAndOpenTextFile (text-file:pick); o arquivo escolhido vira um bloco de arquivo apontando para ele. (desabilitado: só existe no popover de "Novo bloco") | falha do seletor ou IPC caído aparece na barra de status (reportActionFailure "abrir-arquivo"). | — |
| `buttonLabel={t('blocos.toolbar.paginaWeb')}` (button) | clique | Gatilho de UrlCreateButton: abre ou fecha o popover com endereço, nome e perfil; Esc ou clique fora fecha e devolve o foco. | Sem falha própria. | `scripts/canvas-smoke.cjs` → `checarInteracoes` |
| `menuLabel={t('blocos.toolbar.perfilNavegador')}` (select) | clique | Escolhe o perfil do navegador interno do bloco novo ("Perfil: Padrão" = sem perfil); vai como profileId no data do bloco. (desabilitado: some quando useWebviewProfiles não devolve perfis) | Sem falha própria; sem perfis cadastrados o seletor nem aparece. | — |
| `onCreate(result.url, name.trim() \|\| undefined, profileId \|\| undefined)` (button) | clique | Criar (ou Enter) da Página Web: explainUrlInput valida; aceito, addNode("webpage", { url, label?, profileId? }) cria e salva o bloco, limpa os campos e fecha. | Endereço recusado mostra o motivo (role="alert") e devolve o foco ao campo; o popover continua aberto. | `scripts/canvas-smoke.cjs` → `checarInteracoes` |
| `t('blocos.toolbar.janelaDeProgramaDica')` (button) | clique | onDockWindow: abre a gaveta em tela cheia com um painel vazio novo, ao lado dos que já estão nela. Ali, "Encaixar janela" (ou "Mostrar janela ao vivo", onde não dá para encaixar) lista os programas abertos; nada é listado nem capturado antes disso. | Com a gaveta no limite de painéis, o novo ocupa o lugar de um vazio ou do usado há mais tempo, que segue rodando. | `src/features/canvas/components/TerminalDrawer.test.tsx` |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Fechar os popovers por clique fora devolve o foco ao gatilho mesmo quando a pessoa clicou em outro controle. | baixo | `3ea91f95-497e-81d9-a3d8-ed3971b18a24` |

### Reabrir arquivo do canvas (popover Novo bloco)

- **ID:** `chrome-reopen-canvas-files` · **Dono:** `src/features/canvas/components/ReopenCanvasFiles.tsx`
- **Persistência:** canvas salvo (canvas:save via persistNode); o .md não é alterado
- **IPC:** `canvas-file:list`, `canvas:save`
- **Depende de:** `NamedCreateButton`, `resultadoDeIpc`, `addNode (CanvasView)`
- **Sobreposição:** Dentro do popover inline de "Novo bloco" (z-26); a lista rola a partir de 12 rem de altura.
- **Testes:** `src/features/canvas/components/ReopenCanvasFiles.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | No fim do popover de "Novo bloco": o botão "Reabrir arquivo do canvas…". Aberto, lista os .md do app que nenhum bloco usa, do mais novo ao mais antigo, com o nome e a data de criação. |
| loading | "Procurando arquivos…" (role="status"). |
| empty | "Nenhum arquivo sem bloco." (role="status"). |
| error | canvas-file:list recusado ou sem resposta: a mensagem do main aparece no popover (role="alert"). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `t('blocos.reabrir.dica')` (button) | clique | "Reabrir arquivo do canvas…": abre ou fecha a lista (aria-expanded); cada abertura relê a pasta por canvas-file:list e tira os arquivos que têm bloco. | Falha da listagem aparece no lugar da lista, com o popover aberto. | — |
| `onReopen(file.fileName, file.blockLabel)` (button) | clique | Cria um bloco de arquivo apontando para o .md escolhido (addNode("file")), fecha o popover e devolve o foco ao gatilho; o bloco lê o texto que já estava no disco. | Se o arquivo sumiu entre a listagem e o clique, o bloco nasce vazio (leitura de .md ausente devolve texto vazio). | — |

### Seção Organizar da sidebar

- **ID:** `chrome-sidebar-organize` · **Dono:** `src/features/canvas/components/CanvasToolbar.tsx`
- **Persistência:** canvas salvo (posições via canvas:save); nenhuma para o modo seleção/mover
- **IPC:** `canvas:save`
- **Depende de:** `OrganizeButton`, `arrangeNodesAsMatrix`, `fitCanvasViewSafely (CanvasView)`, `fitBoundsSafely (CanvasView)`, `usePerformanceMode`
- **Sobreposição:** Dentro da sidebar (z-26); o grupo de modos é inline (felixo-sidebar-inline-panel) e não cobre o canvas. Organizar continua ativo com o canvas travado (a trava só desliga arrastar, conectar e selecionar).
- **Testes:** `scripts/canvas-smoke-moldura.cjs` → `checarOrganizarEEnquadrar`, `src/features/canvas/services/canvas-matrix-layout.test.ts`, `src/features/canvas/services/canvas-interaction-geometry.test.ts`, `scripts/canvas-smoke-onboarding.cjs` → `conferirTeclasDoCanvasSobAPergunta`, `scripts/canvas-smoke.cjs` → `checarDimensoesDeAcessibilidadeAdicionais`

| Estado | Quando |
| --- | --- |
| normal | Organizar (botão dividido com setinha), Selecionar/Mover e Enquadrar lado a lado; quando não cabem (fonte maior), cada um ocupa a própria linha. |
| pending | Matriz animando: os blocos movidos levam AGENT_MATRIX_MOVING_CLASS até o fim da animação (sem animação no Modo Performance ou com reduced motion). |
| disabled | arrangeableCount < 2: as duas metades de Organizar ficam desabilitadas ("Adicione pelo menos dois blocos para organizá-los"). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `blocos.toolbar.modoSelecaoDica` (button) | clique | onToggleMode alterna canvasMode entre "select" (arrastar no fundo desenha caixa de seleção) e "pan" (arrastar move a tela, cursor de mão); o rótulo vira "Selecionar"/"Mover". Mesmo efeito da tecla Q com foco no canvas. A dica cita Q e, no modo seleção, Shift+clique. | Sem falha própria; o modo não persiste entre sessões. | — |
| `onClick={onFitView}` (button) | clique | Enquadrar: fitCanvasViewSafely(240) calcula o viewport que cabe todos os blocos na área útil (desconta topbar, statusbar, sidebar, painel e inspector) e anima até ele (sem animação no Modo Performance ou com reduced-motion). | Sem instância do React Flow não faz nada; sem área útil cai no fitView padrão e desloca para a área útil depois. | — |
| `t('blocos.toolbar.organizarMinimo')` (button) | clique | Corpo de Organizar: organize("single") arruma os blocos numa matriz na ordem do dock (arrangeNodesAsMatrix), salva as posições que mudaram (canvas:save) e enquadra a matriz (fitBoundsSafely). (desabilitado: menos de dois blocos organizáveis) | Nada muda quando os blocos já estão nas posições da matriz. | — |
| `aria-controls="canvas-organize-modes"` (button) | clique | Setinha "Modos de organização": abre ou fecha o grupo inline com os três modos e foca o primeiro; Esc ou clique fora fecha e devolve o foco ao corpo. (desabilitado: menos de dois blocos organizáveis) | Sem falha própria. | — |
| `t('blocos.toolbar.matrizUnica')` (button) | clique | organize("single"): o mesmo do corpo do botão; fecha o grupo e devolve o foco. | Nada muda quando já está organizado. | — |
| `t('blocos.toolbar.porRepositorio')` (button) | clique | organize("by-repository"): uma faixa por pasta de trabalho, blocos sem pasta por último; salva e enquadra. | Nada muda quando já está organizado. | — |
| `t('blocos.toolbar.porPasta')` (button) | clique | organize("by-repository-row"): uma linha lado a lado por pasta de trabalho; salva e enquadra. | Nada muda quando já está organizado. | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Fechar o grupo de modos por clique fora devolve o foco ao botão mesmo quando a pessoa clicou em outro controle. | baixo | `3ea91f95-497e-81d9-a3d8-ed3971b18a24` |

### Gerar imagem (Openia)

- **ID:** `chrome-generate-image` · **Dono:** `src/features/canvas/components/GenerateImageButton.tsx`
- **Persistência:** localStorage felixo:openia-image-model (último modelo); localStorage felixo:cost-consent (modelos com "não perguntar de novo" para o custo); sessionStorage felixo:openia-image-pending (pedido em andamento, reconsultado por openia:image-status ao recarregar); processo principal: arquivo da imagem gerada (openia-image-service) e o bloco salvo pelo canvas
- **IPC:** `openia:image-models`, `openia:image-pricing`, `openia:generate-image`, `openia:cancel-image`, `openia:image-status`, `canvas:image-generated`, `cli:install-official`
- **Depende de:** `useOpeniaImageGeneration`, `openiaImageStore`, `FelixoSelect`, `addImageNodeFromArtifact (CanvasView)`, `updateOpenia (openia-update)`
- **Sobreposição:** Popover inline dentro da sidebar (z-26), não flutua sobre o canvas; o menu de modelos (FelixoSelect) abre em portal (z 1000). O Esc que fecha o menu de modelos não fecha o popover junto (defaultPrevented).
- **Testes:** `src/features/shared/ipc/ipc-failures-2.test.ts`, `src/features/canvas/services/openia-image-store.test.ts`, `src/features/canvas/services/openia-update.test.ts`, `electron/services/openia-image-service.test.cjs`, `scripts/canvas-smoke-imagem.cjs` → `checarPopoverGerarImagem`, `electron/core/devtools-fake-openia-guard.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Botão "Gerar imagem" na seção Criar; aberto, popover com descrição (até 4.000 caracteres), modelo, preço do modelo (describeImagePricing: por imagem, com a faixa por resolução, ou por milhão de tokens de imagem; data-image-pricing diz se está carregando, pronto ou indisponível) e Gerar/Cancelar. Sem "não perguntar de novo" para o modelo, Gerar troca os botões pela confirmação do custo (Confirmar e gerar/Voltar). |
| loading | Catálogo carregando (models.status === "loading", seletor com loading). |
| empty | Catálogo sem modelo de imagem: "Nenhum modelo de imagem no catálogo" e seletor desabilitado. |
| error | Catálogo indisponível (mensagem + "Tentar de novo"), descrição vazia/longa ou sem modelo (role="alert" no campo), falha da geração (mensagem do serviço; falta de créditos tem mensagem própria, insufficient_credits, que fala do saldo mínimo para imagem) e, com o popover fechado, ícone de alerta no gatilho. Openia antigo (openia_outdated): a mensagem vem com "Atualizar o Openia". |
| pending | generation.status === "pending": gatilho com "Gerando imagem…" e spinner, linha de estado com segundos; "Cancelando…" depois de cancelar. Sobrevive a fechar o popover e a recarregar (sessionStorage). |
| success | "Imagem adicionada ao canvas." (ou "N imagens…"); a imagem chega pelo evento canvas:image-generated e o CanvasView cria o bloco. |
| disabled | Seletor de modelo sem opções; Gerar com aria-disabled durante a geração; Cancelar com aria-disabled sem geração ou já cancelando. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `t('blocos.imagem.gerarDica')` (button) | clique | toggle: abre o popover e pede o catálogo (loadModels → openia:image-models, uma vez; o serviço guarda 10 min); fechar (também Esc e clique fora) esquece o desfecho mostrado (acknowledge) e devolve o foco; uma geração em andamento continua. | Catálogo que falha vira estado de erro no popover; sem a ponte, "A integração do Openia não está disponível nesta versão do Felixo." | — |
| `menuLabel={t('blocos.imagem.modelos')}` (select) | clique | Escolhe o modelo (setModel) e grava felixo:openia-image-model; com mais de 8 modelos o menu tem busca. (desabilitado: catálogo sem opções (carregando, erro ou vazio)) | Modelo lembrado que saiu do catálogo é descartado ao carregar (a pessoa escolhe outro). | — |
| `t('blocos.imagem.recarregarCatalogo')` (button) | clique | "Tentar de novo": loadModels({ force: true }) consulta openia:image-models de novo. (desabilitado: só aparece com o catálogo em erro) | Nova falha mantém o estado de erro com a mensagem do serviço. | — |
| `onClick={pending ? undefined : () => submit()}` (button) | clique | Gerar (ou Ctrl/Cmd+Enter): valida descrição e modelo; sem "não perguntar de novo" lembrado para o modelo (felixo:cost-consent), mostra a confirmação do custo e não pede nada ao Openia; com ele, grava o pedido em sessionStorage felixo:openia-image-pending e chama openia:generate-image; o processo principal grava a imagem e emite canvas:image-generated, que vira bloco de imagem selecionado e centralizado. (desabilitado: aria-disabled durante a geração) | Descrição vazia ou longa e modelo ausente viram role="alert" com foco no campo; pedido já em andamento: "Já há uma imagem sendo gerada. Aguarde ou cancele."; falha do serviço vira o estado de erro com a mensagem. | — |
| `Confirmar e gerar` (button) | clique | generate({ confirmed: true, remember }): gera com o custo confirmado; com "Não perguntar de novo para este modelo" marcado, grava o modelo em felixo:cost-consent e as próximas gerações dele não perguntam. (desabilitado: só aparece na confirmação do custo) | As mesmas do Gerar; o preço que não veio aparece como "O OpenRouter não informou o preço deste modelo agora." e a confirmação continua valendo. | — |
| `onClick={() => setConfirmingCost(false)}` (button) | clique | Voltar: fecha a confirmação sem gerar e devolve Gerar/Cancelar. (desabilitado: só aparece na confirmação do custo) | Nenhuma. | — |
| `onClick={image.forgetCostChoice}` (button) | clique | "Voltar a perguntar": tira o modelo de felixo:cost-consent; o próximo Gerar dele pede confirmação de novo. (desabilitado: só aparece com "não perguntar de novo" lembrado para o modelo) | Sem armazenamento, a escolha não fica lembrada e a confirmação volta sempre (o lado seguro). | — |
| `t('blocos.imagem.interromper')` (button) | clique | Cancelar: marca cancelling e chama openia:cancel-image; o desfecho "A geração de imagem foi cancelada." chega pela resposta do pedido. (desabilitado: aria-disabled sem geração em andamento ou já cancelando) | falha de openia:cancel-image volta o botão de "Cancelando…" e avisa na barra de status que a imagem pode sair mesmo assim. | — |
| `t('blocos.imagem.atualizarOpenia')` (button) | clique | Só com a geração em erro openia_outdated (ou depois de uma atualização que falhou): mostra o aviso de que a instalação executa código do GitHub do Openia e os botões de confirmação. (desabilitado: só aparece com a geração em openia_outdated ou com a atualização em "failed") | Nenhuma: só troca o estado local do popover. | — |
| `t('blocos.imagem.confirmarAtualizacao')` (button) | clique | updateOpenia → cli:install-official { id: "openia", confirmed: true } (pip --user no commit fixado no catálogo, com a repetição do PEP 668); "Atualizando o Openia…" e depois "Openia atualizado. Clique em Gerar de novo." (desabilitado: só aparece depois de "Atualizar o Openia") | Falha volta como alerta com a mensagem do processo principal (ou "Não foi possível atualizar o Openia.") e "Atualizar o Openia" de novo; fora do app desktop: "A atualização automática só existe no app desktop." | — |
| `t('blocos.agoraNao')` (button) | clique | Desiste da atualização: volta ao estado inicial e some (a oferta reaparece enquanto a geração estiver em openia_outdated). (desabilitado: só aparece depois de "Atualizar o Openia") | Nenhuma. | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Fechar o popover por clique fora devolve o foco ao gatilho mesmo quando a pessoa clicou em outro controle. | baixo | `3ea91f95-497e-81d9-a3d8-ed3971b18a24` |

### Barra superior

- **ID:** `chrome-topbar` · **Dono:** `src/features/canvas/components/CanvasTopbar.tsx`
- **Persistência:** nenhuma
- **IPC:** nenhum
- **Depende de:** `setActiveTool (CanvasView)`
- **Sobreposição:** header absolute top 0, largura total (left/right 0 !important), z-18 e overflow: hidden (index.css:3216): fica sob a sidebar (26) à esquerda e recorta tudo que tentar sair dela para baixo (ver o aviso do ditado). pointer-events só nos filhos. Grade de três colunas: marca (15,75 rem, com o divisor), busca (centralizada, até min(36vw, 42rem)) e botões; sem espaço (gaveta do terminal aberta) a busca encolhe e sai do centro em vez de entrar na marca ou nos botões. A marca e a busca não se tocam em 1280, 1440, 1600 e 1920 px (checarTopoLegivelEmLarguras: o nome termina em ~111 px e a busca começa em 410 a 624 px); a sobreposição vista na captura da sessão F, de um viewport emulado de 1600×1100 sobre uma janela de 1280×800, não reproduziu em medição.
- **Testes:** `scripts/canvas-smoke-moldura.cjs` → `checarCampoDeComandoDaTopbar`, `scripts/canvas-smoke-moldura.cjs` → `checarTopoLegivelEmLarguras`, `scripts/canvas-smoke.cjs` → `checarLandmarksVisiveis`, `scripts/canvas-smoke.cjs` → `checarOclusaoDoFixture`, `scripts/canvas-smoke.cjs` → `checarMatrizVisual`, `scripts/canvas-smoke-onboarding.cjs` → `sa3`

| Estado | Quando |
| --- | --- |
| normal | Faixa de 3rem com a marca, o campo "Buscar blocos no canvas…" centralizado, com a tecla à vista (Ctrl+K, ⌘K no macOS), e, à direita, os botões Telas, Perguntar, ditado e Tela cheia. Na tela cheia do app ela some e volta com o ponteiro no alto da janela (ver chrome-tela-cheia). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `blocos.topo.buscarDica` (button) | clique | onOpenSearch → setActiveTool("search"): abre o painel Buscar (não alterna: com o painel aberto ou recolhido, expande e devolve o foco ao campo). Mesmo efeito de Ctrl/Cmd+K. Só busca blocos: não executa comandos. | Sem falha própria. | — |

### Tela cheia do app

- **ID:** `chrome-tela-cheia` · **Dono:** `src/features/shared/tela-cheia/TelaCheia.tsx`
- **Persistência:** processo principal: window.main.state (isFullScreen, volta na abertura seguinte)
- **IPC:** `window-full-screen:get`, `window-full-screen:toggle`, `window-full-screen:changed`
- **Depende de:** `useTelaCheia`
- **Sobreposição:** Botão dentro da barra superior. A faixa de 3 px no alto e o "Sair da tela cheia" (4,5 rem do alto, centralizado) são fixed, z 80, acima da gaveta em tela cheia (35) e dos avisos. Em tela cheia a barra superior sobe para z 34 e volta por cima da sidebar e dos painéis.
- **Testes:** `src/features/shared/tela-cheia/TelaCheia.test.tsx`, `electron/windows/full-screen.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Botão de ícone no fim da barra superior do canvas. Em tela cheia (janela sem barra de tarefas, título nem menu) a barra superior some; "Sair da tela cheia", com a tecla, aparece por 4 s ao entrar e sempre que o ponteiro encosta no alto da janela, também no modo texto e no chat. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={nome}` (button) | clique | window-full-screen:toggle: põe ou tira a janela principal da tela cheia. Mesmo efeito de F11 (⌃⌘F no macOS) e de Exibir > Tela cheia; o F11 vale também com o foco no terminal. | Sem falha própria. | `src/features/shared/tela-cheia/TelaCheia.test.tsx` |
| `felixo-anim-backdrop-in pointer-events-auto` (button) | clique | window-full-screen:toggle: volta à janela de antes, com a barra de menu. O Esc não sai: é do terminal e dos diálogos. (desabilitado: só existe em tela cheia, com o ponteiro no alto da janela ou nos 4 s da entrada) | Sem falha própria. | `src/features/shared/tela-cheia/TelaCheia.test.tsx` |

### Pergunta rápida (Perguntar)

- **ID:** `chrome-quick-question` · **Dono:** `src/features/canvas/components/QuickQuestionButton.tsx`
- **Persistência:** localStorage felixo:quick-question (CLI, modelo, esforço, atalho); localStorage felixo:quick-question-recent (até 10 conversas, respostas cortadas em 20 000 caracteres); localStorage felixo:quick-question-account; processo principal: pasta userData/pergunta-rapida (cwd da CLI)
- **IPC:** `cli:send`, `cli:stop`, `cli:reset-thread`, `quick-question:folder`, `quick-question:get-pending`, `cli-accounts:list`, `agent-presets:list`
- **Depende de:** `useQuickQuestion`, `useQuickQuestionSettings`, `useChatAccount`, `useAgentPresets`, `addNode (CanvasView)`, `setPresetOpenRequest (CanvasView)`
- **Sobreposição:** O botão fica na barra superior (z-18, overflow hidden); o painel vai por portal para o body (fixed, z-50, ancorado embaixo do botão, alinhado à direita, max-h 70vh) para a barra não recortá-lo, e cobre o canto superior direito do canvas enquanto aberto.
- **Testes:** `src/features/canvas/services/quick-question.test.ts`, `electron/core/quick-question.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Botão "Perguntar" na barra superior, à esquerda do ditado. Abre (clique, atalho Mod+Shift+Space das Configurações ou o app chamado com --pergunta) um painel com módulo, conta, a linha "CLI · modelo · esforço · acesso total", a conversa, a pergunta e as ações. |
| empty | Sem turnos: as Recentes (até 10) aparecem para reabrir; sem módulo, "Nenhum módulo de pergunta rápida disponível." |
| error | Falha da CLI (evento error ou cli:send sem ok) em vermelho role=alert; aviso de conta (account.notice) abaixo. |
| pending | Respondendo (status "running"): o gatilho mostra spinner, a resposta chega por streaming ("Pensando…" antes do primeiro pedaço) e "Perguntar" vira "Parar". |
| success | Resposta completa vira um turno; a conversa entra nas Recentes (felixo:quick-question-recent). "Conversa copiada." e "Nota criada no canvas." confirmam as ações. |
| disabled | Copiar, Salvar como nota e Continuar como agente ficam aria-disabled sem turnos; Continuar e Nova também durante a resposta. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `data-quick-question-trigger` (button) | clique | Abre ou fecha o painel; aberto, o foco vai para a pergunta. Esc e clique fora fecham. | Sem falha própria. | — |
| `aria-label={t('blocos.pergunta.modulo')}` (select) | clique | Troca o módulo (o nativo Pergunta rápida ou um preset da pessoa com execution.mode quick-question) e começa conversa nova. | Sem falha própria. | — |
| `aria-label={t('blocos.pergunta.conta')}` (select) | clique | Login do sistema, cadeia automática ou conta fixa do provedor da CLI; lembrada em felixo:quick-question-account, separada da do chat. (desabilitado: só aparece quando a CLI tem provedor de contas) | Conta indisponível volta como aviso da CLI (account.notice). | — |
| `onClick={chat.stop}` (button) | clique | Parar: cli:stop da sessão desta conversa. (desabilitado: só aparece respondendo) | Sem falha própria. | — |
| `onClick={() => void submit()}` (button) | clique ou Enter na pergunta (Shift+Enter quebra linha) | cli:send com threadId próprio (quick-question-<id>), cwd = pasta de rascunho (quick-question:folder) e a conta escolhida; o primeiro pedido de cada processo leva o papel do módulo. | cli:send sem ok ou evento de erro mostram a mensagem e mantêm a pergunta no campo. | — |
| `<ClipboardCopy` (button) | clique | Copiar: a conversa em Markdown para a área de transferência. (desabilitado: sem turnos) | "Não consegui copiar." | — |
| `<StickyNote` (button) | clique | Salvar como nota: cria uma nota no canvas com a conversa em Markdown. (desabilitado: sem turnos) | Sem falha própria. | — |
| `<Terminal size` (button) | clique | Continuar como agente: abre o formulário do Agente (launch false) com o módulo sem o modo pergunta rápida, a CLI e o modelo que responderam e a conversa no contexto; a pasta fica para a pessoa escolher. (desabilitado: sem turnos ou respondendo) | Sem falha própria; o formulário mostra os próprios erros. | — |
| `title={t('blocos.pergunta.novaDica')}` (button) | clique | Nova: cli:reset-thread encerra o processo desta conversa e limpa a tela. (desabilitado: respondendo) | Sem falha própria. | — |
| `chat.reopen(item)` (button) | clique | Reabre uma Recente: os turnos voltam à tela e a próxima pergunta abre processo novo levando o que já foi dito. (desabilitado: só aparece sem conversa na tela) | Sem falha própria. | — |

### Canvas em várias telas (botão Telas)

- **ID:** `chrome-canvas-screens` · **Dono:** `src/features/canvas/components/CanvasScreensButton.tsx`
- **Persistência:** localStorage felixo.canvas.superficies-destacadas (telas abertas); localStorage felixo.canvas.telas (vista e monitor de cada tela); localStorage felixo.canvas.telas.continuo (modo contínuo); processo principal: window.aux.<id>.state (posição e tamanho da janela)
- **IPC:** `screens:list`, `aux-window:place`, `screens:layout`, `screens:layout-changed`
- **Depende de:** `canvas-screens (planScreenTargets, rememberedScreenFor)`, `superficies (destacarSuperficie, devolverSuperficie)`, `CanvasScreens`
- **Sobreposição:** O botão fica na barra superior (z-18, overflow hidden), ao lado de Perguntar; o painel vai por portal para o body (fixed, z-50, ancorado embaixo do botão, alinhado à direita, max-h 70vh).
- **Testes:** `src/features/canvas/services/canvas-screens.test.ts`, `src/features/canvas/services/canvas-continuous.test.ts`, `electron/windows/screens.test.cjs`, `electron/windows/aux-windows.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Botão "Telas" na barra superior (com "· N" quando há telas extras). Abre um painel com um monitor por linha: nome, tamanho, orientação e escala, e "Abrir aqui" ou "Fechar tela". |
| loading | "Lendo os monitores…" enquanto o processo principal lista os monitores (screens:list). |
| empty | Sem monitores na lista o painel só mostra o aviso. |
| error | "Não consegui listar os monitores." sem resposta do processo principal; "Limite de telas atingido" com 6 janelas. |
| denied | No Wayland o app não escolhe o monitor: o painel mostra o motivo e a pessoa arrasta a janela uma vez. "Modo contínuo" aparece desligado, com o motivo (o app não sabe onde fica cada monitor). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `data-canvas-screens-trigger` (button) | clique | Abre ou fecha o painel; a cada abertura relê os monitores. Esc e clique fora fecham. | Sem falha própria. | — |
| `onClick={() => abrirEm(target.display)}` (button) | clique | Abre uma janela com o mesmo canvas, maximizada na área útil daquele monitor (aux-window:place). O monitor que já teve uma tela reabre com a vista (x, y, zoom) que ela tinha. | Wayland: a janela abre onde o sistema quiser. Janela recusada: o conteúdo não destaca e a barra de status avisa. | — |
| `t('blocos.telas.fechar')` (button) | clique | Fecha a janela daquela tela; os blocos continuam no canvas, nas mesmas coordenadas, e a vista fica lembrada. (desabilitado: só aparece no monitor que já tem tela aberta) | Sem falha própria. | — |
| `onChange={setContinuousEnabled}` (toggle) | clique | Liga o modo contínuo: as janelas do canvas viram um plano só, preso à posição de cada uma na área de trabalho (screens:layout). Pan e zoom numa vale em todas, um bloco arrastado para fora de uma aparece na vizinha, a borda deixa de rolar a vista e "Enquadrar todos" usa a união das telas. (desabilitado: Wayland) | Sem outra tela aberta não muda nada. Com a barra de uma janela entre dois monitores (um sobre o outro), "Enquadrar todos" usa o maior deles. | — |

### Tela extra do canvas (janela por monitor)

- **ID:** `chrome-canvas-screen-window` · **Dono:** `src/features/canvas/components/CanvasScreens.tsx`
- **Persistência:** localStorage felixo.canvas.telas (x, y e zoom de cada tela; no modo contínuo a vista vem da principal e não é gravada); canvas salvo (posição dos blocos movidos); processo principal: window.aux.<id>.state (maximizada ou tela cheia)
- **IPC:** `canvas:save`, `aux-window:full-screen`
- **Depende de:** `CanvasView (blocos, ligações, tratadores e renderNodeMenu)`, `NodeColorMenu`, `SuperficieDestacavel`, `canvas-screens (registerViewCenter, saveScreenView)`
- **Sobreposição:** A barra mora no canto superior esquerdo da janela da tela, abaixo da barra de janela destacada; a Página Web aparece como moldura "aberta na janela principal", porque a parte viva só existe numa janela.
- **Testes:** `src/features/canvas/components/CanvasScreens.test.tsx`, `src/features/canvas/services/canvas-screens.test.ts`, `src/features/canvas/services/canvas-continuous.test.ts`, `src/features/canvas/services/canvas-screens-shortcut.test.ts`, `electron/windows/screens.test.cjs`, `electron/windows/aux-windows.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Janela própria com um segundo React Flow sobre os mesmos blocos, a própria vista e a própria seleção (Delete/Backspace aqui apaga só o selecionado nesta tela); barra "Vista desta tela" no canto superior esquerdo e a barra de janela destacada (por cima, voltar). O clique direito num bloco abre aqui, no ponto do clique, o mesmo menu da principal (menu-cor-da-moldura). |
| empty | Sem a janela aberta nada é montado: o canvas só nasce depois que o documento da janela existe. |
| disabled | Com o canvas travado os blocos não arrastam nem conectam, como na principal. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={t('blocos.telas.diminuirDesta')}` (button) | clique | Diminui o zoom só desta tela; a vista é gravada ao fim do movimento. | Sem falha própria. | — |
| `aria-label={t('blocos.telas.aumentarDesta')}` (button) | clique | Aumenta o zoom só desta tela; a vista é gravada ao fim do movimento. | Sem falha própria. | — |
| `title={t('blocos.telas.enquadrarTodos')}` (button) | clique | Enquadra todos os blocos do canvas na vista desta tela; no modo contínuo, na união de todas as telas. | Sem blocos não há o que enquadrar. | — |
| `title={t('blocos.telas.levar')}` (button) | clique | Leva os blocos selecionados nesta tela (fora de grupo) para o centro da vista da janela seguinte; a posição é gravada como a de um arrasto. | Sem outra tela, ou sem seleção, a barra de status avisa. | — |
| `title={t('blocos.telas.soEsta')}` (button) | clique | Tela cheia só desta janela, sem mexer nas outras (aux-window:full-screen): no macOS a tela cheia simples, sem criar Space; no Linux a do sistema; no Windows o botão é Maximizar/Restaurar, sem tela cheia exclusiva. O rótulo vira "Sair da tela cheia" (ou "Restaurar") e acompanha a janela quando ela muda de tamanho. | Janela já fechada: o botão não muda de estado. | — |

### Ditado por voz

- **ID:** `chrome-dictation` · **Dono:** `src/features/canvas/components/DictationButton.tsx`
- **Persistência:** localStorage felixo:dictation-shortcut (atalho); localStorage felixo:cost-consent (endereço e modelo com "não perguntar de novo" para o custo); processo principal: configuração e chave cifrada do ditado (speech-settings-store)
- **IPC:** `speech:get-config`, `speech:microphone-status`, `speech:request-microphone`, `speech:transcribe`, `pty:write`
- **Depende de:** `useDictation`, `useDictationShortcut`, `createVoiceRecorder`, `useTerminalSessions (typeText)`
- **Sobreposição:** Dentro da barra superior (z-18, overflow hidden). O balão usa z-50, mas o z vale só dentro da barra e a área dele fica fora do recorte (some). Se o recorte sair, o balão (w-72, à direita) cai sobre o inspector "Elementos" (z-20, fora do contexto da barra) e ficaria por baixo dele.
- **Testes:** `scripts/canvas-smoke-moldura.cjs` → `checarBotaoDeDitado`, `src/features/canvas/components/DictationButton.test.tsx`, `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/canvas/services/dictation.test.ts`, `src/features/canvas/services/voice-recorder.test.ts`, `electron/services/speech/speech-ipc-handlers.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Microfone na barra superior: "Ditar por voz (<atalho>)", atalho padrão Mod+Shift+M. Pela nuvem, sem "não perguntar de novo" para o endereço e o modelo, o primeiro toque abre o balão de custo (state.phase === "confirming", role="alertdialog") com o destino, o preço por minuto (tabela da OpenAI com a data da conferência, describeDictationCost) e o teto de uma gravação, antes de abrir o microfone; o servidor local não pergunta. |
| loading | Transcrevendo (state.phase === "transcribing"): spinner e botão desabilitado. |
| error | state.phase === "error": ícone de microfone cortado e mensagem (falha da gravação ou da transcrição, texto sem nada digitável). |
| pending | Gravando (state.phase === "recording"): fundo vermelho, ponto pulsando, cronômetro e "Descartar gravação"; para sozinho em 90 s. |
| success | Aviso depois da entrega (notice), por exemplo "Nenhum terminal aberto: copiei o texto ditado. Cole onde quiser." |
| disabled | Durante a transcrição o botão principal fica desabilitado. |
| denied | Sem chave de transcrição ("Cadastre a chave da API de transcrição em Configurações → Voz."), microfone bloqueado pelo sistema (describeMicrophoneStatus) ou fora do aplicativo. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `data-dictation-state={state.phase}` (button) | clique | toggle: parado ou com erro, confere a configuração (speech:get-config) e o microfone (speech:microphone-status, speech:request-microphone) e começa a gravar; gravando, para, transcreve no processo principal (speech:transcribe) e entrega o texto sem Enter: digita na gaveta aberta (pty:write via typeText) ou, sem gaveta, copia para a área de transferência. Clicar no microfone ou em descartar não fecha a gaveta nem tira o foco do terminal. (desabilitado: transcrevendo) | Cada recusa vira state.phase "error" com a mensagem; a entrega que falha no terminal diz "O texto foi copiado." sem copiar (ver lacuna). | — |
| `t('blocos.ditado.descartar')` (button) | clique | cancel: para o gravador sem transcrever (recorder.cancel) e volta ao estado parado. (desabilitado: só aparece gravando) | Sem falha própria. | — |
| `onClick={dismiss}` (button) | clique | Fechar do aviso: dispatch "dismiss" e limpa o notice; o balão some. (desabilitado: só aparece com erro ou aviso) | Sem falha própria. | — |
| `t('blocos.cancelar')` (button) | clique | Cancelar, no balão de custo (também Esc, clique fora ou sair da janela): dispatch "dismiss" e volta ao repouso sem abrir o microfone nem mandar nada. (desabilitado: só aparece no balão de custo) | Sem falha própria. | — |
| `confirmCost(rememberCost)` (button) | clique | Gravar, no balão de custo: com "Não perguntar de novo para este endereço e modelo" marcado, grava o destino em felixo:cost-consent; depois segue o begin (microfone e gravação) sem perguntar de novo. (desabilitado: só aparece no balão de custo) | As mesmas recusas do toggle (microfone bloqueado vira "error"); clique repetido não abre o microfone duas vezes (pendingCostKeyRef). | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| O clique no botão é exercitado (checarBotaoDeDitado: o estado muda na tela); gravar, transcrever, descartar e o atalho global dependem de microfone e de transcrição, que o smoke não tem. Há roteiros de ponta a ponta fora da CI, com microfone virtual e servidor local (scripts/validar-ditado-{linux,windows,macos}.cjs), rodados sob demanda. | baixo | `3ec91f95-497e-818f-b9f2-f9710605c303` |

### Barra de status

- **ID:** `chrome-statusbar` · **Dono:** `src/features/canvas/components/CanvasStatusBar.tsx`
- **Persistência:** nenhuma (só exibe o estado do canvas)
- **IPC:** `canvas:delete`, `canvas:delete-edge`
- **Depende de:** `summarizeCanvasSelection`, `removeSelection (CanvasView)`
- **Sobreposição:** footer absolute bottom 0, left var(--felixo-sidebar-width) (62 px recolhida), right 0, z-18, pointer-events só no botão, overflow hidden e container felixo-statusbar (cortes por largura em index.css). O inspector termina no topo dela (não há sobreposição); fica sob sidebar (26); a pílula de zoom fica logo acima (margem statusbar + 0,5rem).
- **Testes:** `scripts/canvas-smoke-moldura.cjs` → `checarRemoverDaBarraDeStatus`, `src/features/canvas/components/CanvasStatusBar.test.ts`, `src/features/canvas/services/canvas-selection.test.ts`, `scripts/canvas-smoke.cjs` → `checarMontagem`, `scripts/canvas-smoke.cjs` → `checarMatrizVisual`, `scripts/canvas-smoke.cjs` → `checarBarraComGaveta`

| Estado | Quando |
| --- | --- |
| normal | "Canvas pronto", "N blocos" e "N conexões"; com seleção, a frase da seleção e o botão Remover. Com pouca largura (gaveta do terminal aberta) o texto sai por cortes de container query e o botão fica, no fim só com o ícone. |
| loading | hydrated && edgesHydrated falso: "Carregando canvas…". |
| disabled | Canvas travado (removeDisabled = canvasLocked): Remover desabilitado com "Destrave o canvas para remover". |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-keyshortcuts="Delete Backspace"` (button) | clique | Remover: removeSelection chama deleteElements do React Flow com os blocos e conexões selecionados (o mesmo caminho da tecla Delete): onNodesChange apaga o bloco (canvas:delete, sessão do terminal liberada) e onEdgesChange apaga as conexões (canvas:delete-edge). (desabilitado: canvas travado; some sem seleção) | Sem seleção não faz nada; falha de canvas:delete ou canvas:delete-edge é engolida (best effort) e o item volta no próximo carregamento. | `src/features/canvas/components/CanvasStatusBar.test.ts` |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Abaixo de ~740 px de janela com a gaveta aberta, ou com a gaveta maximizada, a área do canvas some e a barra fica sob a sidebar (a sobreposição de 320 px já conhecida). | baixo | `3ed91f95-497e-8114-a246-f72c73ae50c4` |

### Pílula de zoom

- **ID:** `chrome-zoom-pill` · **Dono:** `src/features/canvas/components/CanvasZoomPill.tsx`
- **Persistência:** nenhuma (zoom, pan e trava vivem só na sessão)
- **IPC:** nenhum
- **Depende de:** `useReactFlow`, `Panel (@xyflow/react)`, `handleCanvasMove (CanvasView)`
- **Sobreposição:** Panel do React Flow (bottom-left), margem esquerda var(--felixo-sidebar-width) + 10 px (a variável já cai para 62 px recolhida) e inferior statusbar + 6 px. Mora dentro do wrapper do React Flow, que tem z-index 0: fica abaixo de toda a moldura (statusbar 18, dock e painéis 20/30, sidebar 26).
- **Testes:** `scripts/canvas-smoke-moldura.cjs` → `checarPilulaDeZoom`, `src/features/canvas/components/CanvasZoomPill.test.tsx`, `src/features/canvas/components/canvas-layout-warning-z.test.ts`, `scripts/canvas-smoke.cjs` → `checarZoomVisual`, `scripts/canvas-smoke.cjs` → `checarElementosAbertosEmViewportsCriticos`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarPainelDeFerramentaSobPilulaDeZoom`

| Estado | Quando |
| --- | --- |
| normal | Pílula "− N% +" no canto inferior esquerdo com Enquadrar e o cadeado; o número vem do onMove do React Flow (zoomPercent). |
| disabled | Canvas travado (locked): cadeado fechado com is-active e aria-pressed; arrastar, conectar e selecionar ficam desligados. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `t('blocos.zoom.reduzir')` (button) | clique | zoomOut do React Flow em 180 ms (0 no Modo Performance ou com reduced-motion); o número da pílula cai (até o mínimo 5%). | Sem falha própria; no mínimo não muda. | `scripts/canvas-smoke.cjs` → `checarZoomVisual` |
| `t('blocos.zoom.aumentar')` (button) | clique | zoomIn do React Flow em 180 ms (0 no Modo Performance ou com reduced-motion); o número da pílula sobe. | Sem falha própria; no máximo não muda. | — |
| `t('blocos.zoom.enquadrar')` (button) | clique | fitCanvasViewSafely(240), o mesmo Enquadrar da sidebar: enquadra todos os blocos dentro da área útil (sem sidebar, painéis e inspector); sem animação no Modo Performance ou com reduced-motion. | Sem instância do React Flow não faz nada (herdado de fitCanvasViewSafely). | `scripts/canvas-smoke.cjs` → `checarZoomVisual` |
| `t('blocos.zoom.travar')` (button) | clique | onLockedChange(!locked) → setCanvasLocked: desliga nodesDraggable, nodesConnectable, elementsSelectable e a seleção por arrasto; o Remover da statusbar fica desabilitado. | A trava não persiste. Com ela ligada o onBeforeDelete do canvas recusa toda remoção (Delete/Backspace, Remover da barra, X do bloco e do grupo). | — |

### Área do canvas (React Flow)

- **ID:** `chrome-canvas-area` · **Dono:** `src/features/canvas/components/CanvasView.tsx`
- **Persistência:** canvas salvo (posição e tamanho ao soltar, canvas:save com debounce de 400 ms; conexões por canvas:save-edge e canvas:delete-edge na hora); nenhuma em disco para viewport (pan e zoom), modo seleção/mover e trava; a vista que a pessoa ajustou fica na memória e volta depois da ida ao Chat
- **IPC:** `canvas:save`, `canvas:delete`, `canvas:list-edges`, `canvas:save-edge`, `canvas:delete-edge`, `canvas:image-generated`, `files:remove-generated-image`
- **Depende de:** `ReactFlow (@xyflow/react)`, `useCanvasPersistence`, `useCanvasSurfaces`, `useCanvasTransfer`, `useTerminalSessions`, `usePerformanceMode`, `getCanvasSafeArea`, `planAutoFit (viewport-auto-fit)`, `releaseRemovedCanvasNodes`
- **Sobreposição:** Região relativa (flex-1, role="region" "Área de trabalho do canvas") que contém sidebar (26), topbar e statusbar (18), dock e painéis (20/30), aviso de layout (10) e overlay isBusy (50). O wrapper do React Flow tem z-index 0: blocos, pílula de zoom e Mini Map ficam abaixo de toda a moldura, e um bloco sob ela recebe o clique da moldura. A área útil (getCanvasSafeArea) desconta topbar, statusbar, sidebar, painel e inspector; a gaveta é irmã flex fora do container. Clique direito num bloco abre o NodeColorMenu (z 50) no ponto do clique; clique no fundo fecha.
- **Testes:** `scripts/canvas-smoke-moldura.cjs` → `checarAtalhosDoCanvas`, `scripts/canvas-smoke-vista.cjs` → `checarVisaoDaPessoa`, `scripts/canvas-smoke.cjs` → `checarMontagem`, `scripts/canvas-smoke.cjs` → `checarNavegacaoPorTab`, `scripts/canvas-smoke.cjs` → `checarOclusaoDoFixture`, `scripts/canvas-smoke.cjs` → `checarInteracoes`, `scripts/canvas-smoke.cjs` → `checarReloadSemDuplicacao`, `scripts/canvas-smoke.cjs` → `checarViewportMinimo`, `scripts/canvas-smoke.cjs` → `checarElementosAbertosEmViewportsCriticos`, `scripts/canvas-smoke-onboarding.cjs` → `conferirTeclasDoCanvasSobAPergunta`, `scripts/canvas-smoke-onboarding.cjs` → `sa3`, `src/features/canvas/services/canvas-interaction-geometry.test.ts`, `src/features/canvas/services/viewport-auto-fit.test.ts`, `src/features/canvas/services/canvas-selection.test.ts`, `src/features/canvas/services/canvas-node-removal.test.ts`, `src/features/canvas/services/canvas-removal-guard.test.ts`, `src/features/canvas/services/keyboard-focus.test.ts`, `src/features/canvas/components/modal-dialogs-keys.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Blocos e conexões renderizados (só os visíveis, salvo com a gaveta aberta), modo seleção: arrastar no fundo desenha caixa de seleção parcial, Shift soma, botão do meio ou direito move a tela. No Modo Performance, o céu animado, a grade pontilhada e o minimapa são removidos como decoração; o grafo e as interações permanecem. |
| loading | hydrated falso: nós ainda não carregados (data-felixo-hydrated="false"); o primeiro enquadramento espera hydrated e flowReady. |
| empty | nodes.length === 0: só o fundo, a grade e a atmosfera plena (atmosfera 1); o inspector mostra "Canvas livre". |
| pending | isBusy (limpar, exportar ou importar): overlay de espera por cima da região. |
| disabled | canvasLocked: nodesDraggable, nodesConnectable, elementsSelectable e selectionOnDrag desligados. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| Delete, Backspace, Q e Shift+clique são exercitados (checarAtalhosDoCanvas); soltar um bloco num grupo (arrasto de um bloco para dentro dele) segue sem teste de interface: o encaixe só tem teste unitário. | médio | `3ec91f95-497e-818f-b9f2-f9710605c303` |
| O CanvasView e o minimapa ainda re-renderizam a cada quadro de arrasto: ~35–45 ms por commit com 300 blocos no build de desenvolvimento (os blocos parados não re-renderizam mais desde 11/11/2026). | médio | `41591f95-497e-8166-84cb-cf8af3736c2b` |
| Centralizar um bloco com zoom que caiba na área livre em telas pequenas (focusNode usa zoom fixo 1,2). | médio | `3ea91f95-497e-819a-bdd9-fbc178f27b3e` |

### Mini Map

- **ID:** `chrome-minimap` · **Dono:** `src/features/canvas/components/CanvasView.tsx`
- **Persistência:** nenhuma
- **IPC:** nenhum
- **Depende de:** `MiniMap (@xyflow/react)`, `useCanvasSurfaces (minimap)`, `shouldReduceMotion`, `useReducedMotionPreference`, `miniMapNode (CanvasView)`
- **Sobreposição:** Panel do React Flow (bottom-right, 46 px do fundo), margem direita 18rem + 10 px para não ficar sob o inspector (1rem com o puck, via :has()), opacidade 0,9 até hover/foco. Dentro do wrapper do React Flow (z 0): o dock (20) cobre o mapa se a margem falhar; o mapa cobre blocos no canto inferior direito.
- **Testes:** `scripts/canvas-smoke-moldura.cjs` → `checarMiniMap`, `src/features/canvas/services/canvas-surfaces.test.ts`, `scripts/canvas-connection-performance.cjs`, `scripts/ui-render-performance.cjs`, `scripts/canvas-smoke.cjs` → `checarOclusaoDoFixture`, `scripts/canvas-smoke.cjs` → `checarMatrizVisual`

| Estado | Quando |
| --- | --- |
| normal | miniMap && !reduceMotion: mapa no canto inferior direito (200×150, encolhe até 96×72 com a área livre), arrastável e com zoom; terminais com o nome escrito. |
| empty | Some quando a área livre não comporta 96 px (miniMapSize devolve null). |
| disabled | Modo Performance ou reduced motion do sistema ligado: não é renderizado. |

Sem controle próprio: as ações vêm de outros elementos.

### Inspector "Elementos"

- **ID:** `chrome-elements-inspector` · **Dono:** `src/features/canvas/components/tools/TerminalsPanel.tsx`
- **Persistência:** localStorage felixo:elements-dock-collapsed (recolhido); localStorage felixo-ai-core.elements-center-on-click (Centralizar ao clicar); canvas salvo (ordem do dock em data.orderIndex, via reorderNodes → canvas:save); nenhuma para modo de envio em massa e rascunhos
- **IPC:** `pty:write`, `canvas:save`
- **Depende de:** `useCanvasSurfaces (reportInspectorWidth)`, `useTerminalSessions`, `useSessionSnapshot`, `terminals-panel-groups`, `terminals-panel-reorder`, `terminals-panel-navigation`, `terminals-panel-drafts`, `terminals-panel-collapse`
- **Sobreposição:** Wrapper data-terminals-dock absolute (topo na altura da topbar, 64 px; fundo na da statusbar + 6 px; right-0) z-20, pointer-events-none; o inspector (18rem menos 10 px de folga, da altura do conteúdo) e o puck (bottom-2.5 right-3, o mesmo lugar de antes na tela; bottom-16, acima da pílula de zoom, quando a faixa de canvas fica menor que ZOOM_PILL_RESERVE + PUCK_RESERVE) religam os cliques. Abaixo da topbar (começa em 64 px) e até o topo da statusbar, que passa por baixo dele de ponta a ponta (right: 0); topbar e Mini Map reservam 18rem (1rem com o puck) via :has(). Publica a largura em reportInspectorWidth, que encolhe painel e gaveta. A pilha de avisos (z 50) passa por cima: com o puck ela sobe acima dele (8,75rem; 12,5rem com o Mini Map); com o inspector aberto cobre o fim da lista até a pessoa responder ou fechar o aviso.
- **Testes:** `scripts/canvas-smoke-moldura.cjs` → `checarInspectorElementos`, `scripts/canvas-smoke-moldura.cjs` → `checarArrastarNaListaElementos`, `scripts/canvas-smoke-gaveta.cjs` → `arrastarDaLista`, `src/features/shared/ipc/ipc-failures-2.test.ts`, `scripts/canvas-smoke.cjs` → `checarDockRecolhidaSemBloqueio`, `scripts/canvas-smoke-onboarding.cjs` → `recolherInspector`, `scripts/canvas-smoke-links.cjs` → `focar`, `scripts/canvas-smoke-prompts.cjs` → `abrirTerminal`, `scripts/canvas-smoke.cjs` → `checarOclusaoDoFixture`, `src/features/canvas/components/tools/TerminalsPanel.test.tsx`, `src/features/canvas/hooks/useFocusAfterLayout.test.ts`, `src/features/canvas/services/center-on-click-preference.test.ts`, `src/features/canvas/components/tools/terminals-panel-collapse.test.ts`, `src/features/canvas/components/tools/terminals-panel-drafts.test.ts`, `src/features/canvas/components/tools/terminals-panel-groups.test.ts`, `src/features/canvas/components/tools/terminals-panel-navigation.test.ts`, `src/features/canvas/components/tools/terminals-panel-reorder.test.ts`, `src/features/canvas/services/canvas-surfaces.test.ts`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarElementosSobOAvisoDeHardware`

| Estado | Quando |
| --- | --- |
| normal | Expandido (288 px, INSPECTOR_WIDTH) na direita: todos os blocos agrupados por pasta de trabalho e numerados (#N) na ordem do dock; a linha de agente traz a janela da conta e o consumo da sessão (AgentUsageBadge; no Claude com o Zapier do catálogo, também "Zapier: N ações") sob o título e, abaixo, o motivo do bloqueio e o assunto da conversa numa linha que trunca (data-terminal-subject); recolhido, vira um puck com a contagem no canto (escolha lembrada). |
| loading | Terminal trabalhando: spinner na linha. |
| empty | Sem blocos: "Canvas livre — Crie um agente, arquivo ou grupo para começar a organizar seu fluxo." |
| error | Terminal com activity "error": ponto vermelho na linha. |
| pending | Modo de envio em massa com rascunhos ("Enviar para todos (N)") ou com a mesma mensagem para os marcados ("Enviar para N selecionados", confirmação acima de 5, resultado por linha). |
| disabled | "Enviar para todos" sem rascunho e o envio de uma linha com campo vazio ficam desabilitados. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Abrir Elementos em janela"` (button) | clique | Leva a lista Elementos para uma janela própria | Janela recusada pelo sistema: o conteúdo volta e a barra de status avisa | — |
| `aria-label="Abrir elementos"` (button) | clique | Puck: toggleCollapsed expande o inspector, grava felixo:elements-dock-collapsed = "0" e publica INSPECTOR_WIDTH (reportInspectorWidth); topbar e Mini Map voltam a reservar 18rem (a statusbar não: ela vai até a borda direita nos dois estados). (desabilitado: só visível e focável com o inspector recolhido) | Sem localStorage a escolha vale só nesta sessão. | `scripts/canvas-smoke-onboarding.cjs` → `recolherInspector` |
| `aria-label="Recolher elementos"` (button) | clique | Cabeçalho "Elementos": recolhe para o puck, grava felixo:elements-dock-collapsed = "1" e publica largura 0; painel, gaveta e Mini Map ganham o espaço. As linhas saem do DOM 260 ms depois (fim da dobra) e voltam na hora ao abrir. | Sem localStorage a escolha vale só nesta sessão. | `scripts/canvas-smoke-onboarding.cjs` → `recolherInspector` |
| `aria-label="Centralizar ao clicar"` (button) | clique | Interruptor (aria-pressed) do que o clique numa linha faz com a vista: ligado, o bloco vai para o centro da área livre; desligado (padrão), só é selecionado. Vale no clique seguinte e grava felixo-ai-core.elements-center-on-click. | Sem localStorage a escolha vale só nesta sessão. | `scripts/canvas-smoke-links.cjs` → `elementosCentraliza` |
| `Alternar modo de enviar mensagens em massa` (button) | clique | Liga ou desliga o modo de envio em massa (campo de mensagem sob cada terminal); ligar com o inspector recolhido também o expande. | Sem falha própria; o modo e os rascunhos não persistem. | — |
| `onClick={sendAllDrafts}` (button) | clique | Enviar para todos: para cada rascunho não vazio, store.sendText com Enter (prompt manual) no PTY do terminal (pty:write) e limpa o rascunho. (desabilitado: nenhum rascunho pendente) | só apaga o rascunho se o terminal recebeu; senão o rascunho fica e a barra de status avisa. | — |
| `selecionar pasta` (button) | clique | No cabeçalho de cada pasta (modo em massa): marca os terminais da pasta, exceto os que esperam aprovação ou saíram; com todos já marcados, desmarca. | Sem falha própria. | — |
| `Selecionar todos` (button) | clique | Marca todos os terminais, exceto os que esperam aprovação ou saíram; com todos já marcados, desmarca. | Sem falha própria. | — |
| `onClick={requestBroadcast}` (button) | clique | Com o campo "Mesma mensagem para os selecionados" e a caixa de seleção de cada terminal (quem espera aprovação nasce desmarcado e a linha avisa que a mensagem viraria resposta à pergunta dele; só recebe se marcado de propósito), envia a mesma mensagem aos marcados, um por vez (store.sendText com Enter, sem rajada de IPC); cada linha mostra enviando, entregue ou falhou. Com mais de 5 destinatários abre antes a confirmação com a lista, o provedor de cada um e a contagem por provedor. (desabilitado: nenhum marcado, campo vazio ou envio em andamento) | Entrega que falha mantém o texto no campo, marca a linha como falhou, avisa na barra de status e deixa só os que falharam selecionados para reenviar. | `scripts/canvas-smoke-gaveta.cjs` → `mesmaMensagem` |
| `Confirmar e enviar` (button) | clique | Confirma o envio em massa acima de 5 destinatários e dispara o envio em sequência. | Cancelar fecha a confirmação sem enviar nada. | — |
| `Cancelar` (button) | clique | Fecha a confirmação do envio em massa sem enviar nada. | Sem falha própria. | — |
| `onSelect(event.ctrlKey \|\| event.metaKey)` (button) | clique | Linha do bloco: marca a linha ativa, selectNode seleciona o bloco sem mover nem dar zoom no canvas (a vista organizada fica como está; com "Centralizar ao clicar" ligado, useFocusAfterLayout espera a gaveta abrir e chama focusNode) e, se for terminal, openTerminal abre a gaveta (Ctrl/Cmd+clique abre ao lado dos agentes já abertos) e marca as notificações dele como lidas. Shift+↑/↓ faz o mesmo de qualquer lugar; Alt+↑/↓ e a alça trocam a linha de lugar dentro da pasta; além dela, ou com um bloco só na pasta, levam a pasta inteira (orderIndex salvo). Segurar no nome e arrastar para a gaveta abre o bloco nela (na borda de um painel divide; no meio ocupa); com a gaveta fechada, soltar no canvas a abre. Desligado, quem leva a vista até o bloco é a Busca. | Com "Centralizar ao clicar" desligado, bloco fora da vista fica selecionado sem aparecer na tela; a Busca (Ctrl/Cmd+K) centraliza. | `scripts/canvas-smoke-links.cjs` → `focar` |
| `Enviar mensagem para` (button) | clique | Envio de uma linha (ou Enter no campo): store.sendText com Enter só para aquele terminal e limpa o rascunho. (desabilitado: campo vazio; só existe no modo de envio em massa) | só apaga o rascunho se o terminal recebeu; senão o rascunho fica e a barra de status avisa. | — |

### Camada de atmosfera do canvas

- **ID:** `chrome-ambient-layer` · **Dono:** `src/features/canvas/components/CanvasAmbientLayer.tsx`
- **Persistência:** nenhuma
- **IPC:** nenhum
- **Depende de:** `usePerformanceMode`, `useReducedMotionPreference`, `shouldReduceMotion`, `canvas-starfield`
- **Sobreposição:** absolute inset-0 z-0, pointer-events none e aria-hidden: fica por baixo de tudo na região do canvas e não intercepta clique.
- **Testes:** `src/features/canvas/components/canvas-starfield.test.ts`, `scripts/ui-render-performance.cjs`

| Estado | Quando |
| --- | --- |
| normal | Fundo preto com campo de estrelas em camadas (folha de estilo estática gerada uma vez). |
| empty | Canvas vazio: atmosfera plena (--felixo-atmosphere 1); com blocos ela recua (0,75 / 0,5 / 0,3) e a classe is-dense entra. |
| disabled | Modo Performance ou reduced motion do sistema: o campo de estrelas não é montado; só o fundo preto. |

Sem controle próprio: as ações vêm de outros elementos.

### Coordenação de largura das superfícies

- **ID:** `chrome-surfaces-provider` · **Dono:** `src/features/canvas/components/CanvasSurfacesProvider.tsx`
- **Persistência:** nenhuma (estado de React; as larguras escolhidas persistem em cada superfície)
- **IPC:** `qa-logger:log`
- **Depende de:** `CanvasSurfacesContext`, `splitHorizontalSpace`, `detectLiveLayoutClamp`, `createLayoutLoopDetector`, `freeCanvasArea`, `miniMapSize`, `dockReservedBottom`
- **Sobreposição:** Sem superfície própria; distribui o espaço entre painel, gaveta e inspector (MIN_CANVAS_STRIP 160 px). O CanvasPanel limita sua largura visual à viewport quando os mínimos não cabem.
- **Testes:** `src/features/canvas/services/canvas-surfaces.test.ts`, `src/features/canvas/services/layout-invariants.test.ts`, `src/features/canvas/services/layout-loop-detector.test.ts`, `scripts/canvas-smoke.cjs` → `checarPainelNosDoisEixos`, `scripts/canvas-smoke.cjs` → `checarElementosAbertosEmViewportsCriticos`

| Estado | Quando |
| --- | --- |
| normal | Painel, gaveta e inspector publicam a largura desejada (reportPanelWidth, reportDrawerWidth, reportInspectorWidth) e o provider divide o espaço numa passada só (splitHorizontalSpace), com a sidebar como toolbarWidth. Quando os pisos não cabem, resolveAutoCollapse leva a sidebar ao trilho ou Elementos ao puck (sem painel nem gaveta, o piso é a pílula de zoom: sidebar + 224 + 288 px, para a lista não cobrir o Enquadrar); o que a pessoa abre à mão fica, e tudo volta quando cabe. Publica também área livre, reserva do dock e tamanho do Mini Map. |
| error | Clamp ao vivo (detectLiveLayoutClamp): a primeira entrada em cada regra vira log warn "canvas:layout-clamp" no QA Logger; largura de painel, gaveta, inspector ou janela (e topo do dock) invertendo de sentido 20 vezes em 1 s vira log warn "canvas:layout-loop", no máximo um a cada 10 s por fonte, sem mexer na largura. Falha ao gravar o log é engolida de propósito. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| O resize da janela vira um setState por evento, sem coalescer em quadro com as outras medições de superfície. | baixo | `3e691f95-497e-8116-8cbd-fad2823ce1da` |

### Aviso de pouco espaço

- **ID:** `chrome-layout-warning` · **Dono:** `src/features/canvas/components/CanvasView.tsx`
- **Persistência:** nenhuma
- **IPC:** nenhum
- **Depende de:** `canvasSurfaceLayoutWarning`, `useCanvasSurfaces`
- **Sobreposição:** pointer-events-none, absolute, 16 px abaixo da topbar, z-40, largura até a área livre − 32. Acima dos painéis (20/30), da sidebar (26) e da topbar (18); o card do tutorial desvia dele ([data-canvas-layout-warning]).
- **Testes:** `src/features/canvas/components/canvas-layout-warning-z.test.ts`, `scripts/canvas-smoke-moldura.cjs` → `checarLimparComOverlay`, `src/features/canvas/services/canvas-surfaces.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Oculto: nenhum painel ou gaveta expandido, ou espaço suficiente para todos os mínimos. |
| error | canvasSurfaceLayoutWarning devolve texto: "Pouco espaço horizontal: recolha o painel ou o terminal…" ou "Pouco espaço vertical: role o conteúdo do painel…" (role="status", aria-live polite). |

Sem controle próprio: as ações vêm de outros elementos.

### Overlay de operação em andamento

- **ID:** `chrome-busy-overlay` · **Dono:** `src/features/canvas/components/CanvasView.tsx`
- **Persistência:** nenhuma
- **IPC:** nenhum
- **Depende de:** `useCanvasTransfer`
- **Sobreposição:** z-50 dentro da região do canvas: cobre sidebar (26), topbar e statusbar (18), dock e painéis (20/30); não cobre a gaveta do terminal (irmã fora do container) nem diálogos (60).
- **Testes:** `scripts/canvas-smoke-sobreposicoes.cjs` → `checarTecladoDuranteOperacaoEmAndamento`

| Estado | Quando |
| --- | --- |
| normal | Ausente. |
| pending | isBusy (isClearing ou isTransferring): div absolute inset-0 z-50 com cursor de espera e aria-hidden por cima da região do canvas. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| A gaveta do terminal é irmã do container e fica fora do overlay: nela ponteiro e teclado seguem valendo durante limpar ou importar. No canvas, Ctrl/Cmd+K, Q e Delete/Backspace esperam a operação (checarTecladoDuranteOperacaoEmAndamento). | baixo | `3ec91f95-497e-8112-82f9-fd1b86e3ec7d` |

### Persistência do canvas

- **ID:** `chrome-canvas-persistence` · **Dono:** `src/features/canvas/hooks/useCanvasPersistence.ts`
- **Persistência:** processo principal: SQLite do canvas (canvas-repository), nós por canvas:save/canvas:delete e conexões por canvas:save-edge/canvas:delete-edge
- **IPC:** `canvas:list`, `canvas:save`, `canvas:delete`, `canvas:agent-node-updated`, `canvas:list-edges`, `canvas:save-edge`, `canvas:delete-edge`
- **Depende de:** `canvas-storage`, `sortByOrderIndex`, `withOrderIndex`, `toPersistedNode`, `toFlowNode`
- **Sobreposição:** Sem superfície própria; o estado aparece na barra de status ("Carregando canvas…"/"Canvas pronto") e em data-felixo-hydrated na raiz do canvas.
- **Testes:** `src/features/canvas/hooks/useCanvasPersistence.test.ts`, `src/features/canvas/services/canvas-storage.test.ts`, `src/features/canvas/services/debounced-save-queue.test.ts`, `electron/services/canvas-ipc-handlers.test.cjs`, `scripts/canvas-smoke.cjs` → `checarInteracoes`, `scripts/canvas-smoke.cjs` → `checarReloadSemDuplicacao`

| Estado | Quando |
| --- | --- |
| normal | Carregado: nós ordenados por data.orderIndex (a ordem carregada é carimbada e regravada uma vez); cada mudança de posição, tamanho ou dados salva com debounce de 400 ms por nó (ao desmontar ou no pagehide o pendente é gravado na hora; save ou delete que falha aparece na barra de status até a próxima gravação daquele bloco dar certo); escrita confirmada de agente (canvas:agent-node-updated) cancela o save pendente daquele nó. |
| loading | Antes de canvas:list responder: hydrated falso, nós vazios. |
| empty | canvas:list devolve lista vazia. Falha de leitura (ok:false ou exceção) é outro caso: a barra de status mostra o aviso e o histórico de notificações não é podado contra a lista vazia. |

Sem controle próprio: as ações vêm de outros elementos.

### Atalhos para pular entre agentes e lista de atalhos

- **ID:** `chrome-terminal-shortcuts` · **Dono:** `src/features/canvas/components/TerminalShortcutsLayer.tsx`
- **Persistência:** nenhuma
- **IPC:** nenhum
- **Depende de:** `useTerminalShortcuts`, `canvas-shortcuts (shortcutActionFromEvent, nextPendingNode, resolveNumberBuffer)`, `openTerminal`, `useCanvasNotifications`, `useAgentShortcuts`, `useSidebarShortcuts`, `useQuickQuestionSettings`
- **Sobreposição:** Selos de número: z-50 fixo sobre a janela, sem eventos de ponteiro. Aviso: z-50, 3rem acima da base, centralizado. Folha: z-60 modal, acima da gaveta e dos painéis.
- **Testes:** `src/features/canvas/services/canvas-shortcuts.test.ts`, `src/features/canvas/components/TerminalShortcutsLayer.test.tsx`, `scripts/canvas-smoke-atalhos.cjs` → `checarAtalhosDosAgentes`

| Estado | Quando |
| --- | --- |
| normal | Sem nada na tela. Com as teclas de fábrica (a pessoa troca as três de agente em Configurações → Atalhos, e a troca vale na hora), Alt+1..9 abre o agente #N, Alt+N abre o próximo que precisa de você (falhou, depois espera resposta, depois terminou; o mais antigo primeiro) e ? abre a folha "Atalhos do teclado" (também pelo item de mesmo nome no menu Ajuda), com as teclas do SO: todos os atalhos do app (CANVAS_SHORTCUTS; os "Atalhos fixos" e o aviso de conflito leem a mesma lista), com as teclas de agente em uso, e, no fim, o ditado, a pergunta rápida e os atalhos do canvas que a pessoa definiu. |
| empty | Alt+N sem notificação não lida mostra "Ninguém esperando você" (role="status") por 2,5 s. |
| pending | Alt+Q mostra por 2 s o número grande sobre cada cartão de terminal visível (data-terminal-numbers, aria-hidden); um dígito (dois, a partir de 10 agentes) nesse intervalo abre o agente, Esc dispensa. |
| disabled | Durante limpar/importar (isBusy) os atalhos esperam; com um diálogo modal aberto só o ? age (alterna a folha). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Fechar"` (button) | clique | Fechar a folha de atalhos (também Esc, clique fora ou ? de novo); o foco volta a quem o tinha. (desabilitado: só aparece com a folha aberta) | Sem falha própria. | — |

### Indicador da instalação das CLIs no rodapé da sidebar

- **ID:** `cli-setup-indicador` · **Dono:** `src/features/setup/CliSetupNotice.tsx`
- **Persistência:** processo principal: estado das tentativas de instalação (arquivo de estado do cli-auto-install em userData)
- **IPC:** `clis:get-setup-status`, `clis:setup-status`, `clis:retry-setup`
- **Depende de:** `useCliSetupStatus`, `presentCliSetupStatus`, `deveMostrarRodapeDeStatus (CanvasToolbar)`
- **Sobreposição:** No rodapé da sidebar (z 26), coluna de 288 px; o rótulo é truncado e não cobre o canvas.
- **Testes:** `src/features/setup/cli-setup-presentation.test.ts`, `src/features/canvas/components/toolbar-status.test.ts`, `electron/services/cli-auto-install.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Estado "idle" ou "disabled" (app do código-fonte): nenhum indicador. |
| loading | Estado "checking": "Verificando CLIs…" com o ícone girando, como rótulo (não é botão). |
| error | Estado "error": vira botão com AlertTriangle, a descrição no title e "Clique para tentar instalar de novo." |
| pending | Estado "installing": rótulo com o andamento da fila, como rótulo (não é botão). |
| success | Estado "done": CheckCircle2 e o resumo; o detalhe fica no title. |
| disabled | Sidebar recolhida: o rodapé fica aria-hidden e inert. O rodapé de status só é desenhado com a versão do app ou o indicador de atualização visível (deveMostrarRodapeDeStatus), por decisão registrada em toolbar-status.ts. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Clique para tentar instalar de novo.` (button) | clique | retry() → window.felixo.cliSetup.retry() → clis:retry-setup: o processo principal roda run("manual") e o novo status chega por clis:setup-status (indicador e aviso passam a "installing"). (desabilitado: só é botão no estado "error" (canRetry)) | com a instalação automática desligada o main devolve { ok: false } e a nova tentativa mostra "não começou" no aviso; rejeição vira a mesma mensagem. | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Nenhum smoke mostra o indicador: fora do app empacotado a instalação automática é "disabled" e tudo fica oculto. | médio | `3e691f95-497e-81c8-ba05-c3074dc036f0` |

### Indicador de atualização, Verificar atualizações e versão no rodapé da sidebar

- **ID:** `atualizacao-indicador` · **Dono:** `src/features/updates/UpdateNotice.tsx`
- **Persistência:** nenhuma no renderer; o download fica com o electron-updater no processo principal
- **IPC:** `updates:get-status`, `updates:status`, `updates:check`, `updates:install`, `app:get-version`
- **Depende de:** `useUpdateStatus (CanvasView)`, `useAppVersion (CanvasToolbar)`, `presentUpdateStatus`, `deveMostrarRodapeDeStatus`
- **Sobreposição:** No rodapé da sidebar (z 26), coluna de 288 px; rótulo truncado, nada sobre o canvas. O aviso flutuante de atualização foi para as notificações do canvas (CanvasView).
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/updates/update-presentation.test.ts`, `src/features/canvas/components/toolbar-status.test.ts`, `src/features/updates/UpdateNotice.test.ts`, `electron/services/auto-updater.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Estado "idle": só a versão (AppVersionBadge) e o botão "Verificar atualizações" (canCheck). |
| loading | Estado "checking": "Verificando…" como rótulo, sem ação. |
| empty | Sem versão (fora do Electron ou IPC sem resposta) e sem indicador: o rodapé de status não é desenhado. |
| error | Estado "error": vira botão "Falha ao atualizar" com a mensagem no title e "Clique para verificar de novo." |
| pending | Estados "available"/"downloading": "Versão X baixando" ou "Baixando n%" com o ícone girando, sem ação. |
| success | Estado "downloaded": vira botão "Versão X pronta" (title "Reiniciar agora para aplicar a atualização"). |
| disabled | Estado "disabled" (app do código-fonte): nada. Sidebar recolhida: rodapé aria-hidden e inert. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={action.onClick}` (button) | clique | "downloaded": onInstall → updates.install() → updates:install → autoUpdater.quitAndInstall(false, true): o app fecha e reabre na versão nova. "error": onRetry → updates.check() → updates:check → status "checking" por updates:status. (desabilitado: só é botão com canInstall ou canRetry) | instalar a atualização recusada ({ ok: false }) ou rejeitada aparece na barra de status; a verificação também avisa quando falha. | — |
| `Verificar atualizações` (button) | clique | onCheck → updates.check() → updates:check → autoUpdater.checkForUpdates; o evento checking-for-update emite status por updates:status e o botão some (canCheck falso). (desabilitado: só no estado "idle" (canCheck)) | Falha da verificação vira status "error" emitido por updates:status (indicador "Falha ao atualizar"); fora do app empacotado o main responde "disabled" e tudo some. | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Limite, sem check de smoke: o ciclo verificar → baixar → reiniciar não roda em instância de teste. O auto-updater.cjs recusa app não empacotado, porta de automação e perfil isolado (blockedReason), porque a instância de teste baixaria o instalador para a pasta do app em uso e o instalaria por cima ao fechar; um feed local exigiria um app empacotado e instalado sem essas travas. O indicador, os botões e o serviço (electron e electron-updater falsos, com as recusas) têm teste; o ciclo real só se confere atualizando um app instalado de uma release para a seguinte. | baixo | `42291f95-497e-8199-99e2-e7703485d803` |

## Blocos

### Bloco Terminal (cartão recolhido do agente)

- **ID:** `bloco-terminal` · **Dono:** `src/features/canvas/components/TerminalNode.tsx`
- **Persistência:** canvas salvo (canvas_nodes.data_json: label, command, args, cwd, accountId/accountMode, agentSession, resumeFailure, lastPromptInsertion só com metadata, sessionStartedAt, chainSuccessorNodeId, frameColor); processo principal: PTY vivo no pty-process-manager (sobrevive a reload da interface e à ida ao chat); memória do renderer: resumeChoice no terminalRunRegistry (TRANSIENT_DATA_KEYS, nunca vai ao disco)
- **IPC:** `pty:spawn`, `pty:kill`, `pty:write`, `pty:data`, `pty:exit`, `pty:session`, `account-chain:get-state`, `account-chain:changed`, `account-chain:decline`, `account-chain:resolve-ambiguous`, `account-chain:request-switch`, `account-chain:release-cooldown`, `canvas:save`, `canvas:delete`, `cloud-session:open`
- **Depende de:** `useTerminalSessions`, `useSessionSnapshot`, `useSessionMetadata`, `usePerformanceMode`, `useReactFlow`, `useCliAccountLabel`, `useAccountChain`, `useAccountChainActions (AccountChainActionsContext)`, `visibleTerminalResumeBanner (terminal-resume-banner)`, `buildTerminalChainBanners (account-chain-view)`, `relaunchTerminal / handleResumeAction (CanvasView)`
- **Sobreposição:** Bloco do React Flow, sem z próprio: fica abaixo de toda superfície fixa (topbar e statusbar 18, dock e painéis 20/30, sidebar 26, menus 50+). O cartão é overflow-hidden, então nada que nasce dentro dele passa das bordas. Faixas de retomada e da cadeia vivem dentro do cartão (nodrag nowheel nopan). A gaveta do terminal (coluna à direita) e a dock de terminais recolhidos cobrem o bloco quando ele cai embaixo delas.
- **Testes:** `scripts/canvas-smoke-sobreposicoes.cjs` → `checarTerminalMinimoComRetomada`, `src/features/canvas/services/terminal-resume-banner.test.ts`, `src/features/canvas/services/account-chain-view.test.ts`, `src/features/canvas/services/terminal-run-registry.test.ts`, `src/features/canvas/services/repository-grouping.test.ts`, `src/features/canvas/terminal/terminal-session-store.test.ts`, `src/features/canvas/terminal/terminal-scrollback.test.ts`, `src/features/canvas/terminal/prompt-origins-e2e.test.ts`, `scripts/canvas-smoke.cjs` → `prepararFixture`, `scripts/canvas-smoke.cjs` → `checarReloadSemDuplicacao`, `scripts/canvas-smoke.cjs` → `checarInteracoes`, `scripts/canvas-smoke.cjs` → `checarVariosAgentes`, `scripts/canvas-smoke-contas.cjs` → `abrirBlocoDaCadeia`, `scripts/canvas-smoke-dialogos.cjs` → `checarLimiteAmbiguo`, `scripts/canvas-smoke-prompts.cjs` → `esperarCartao`, `scripts/canvas-smoke.cjs` → `checarBotoesDoTerminal`

| Estado | Quando |
| --- | --- |
| normal | Processo de pé: selo "trabalhando" (spinner) ou "aguardando" (ponto), contexto (#índice, repositório, modelo, selo da conta), último prompt (data-felixo-last-prompt) e as últimas linhas da saída na prévia — com a Leitura ligada no bloco (readingMode), a prévia é o fim da última fala desenhado como texto com estilo (TerminalReadingPreview, data-felixo-reading-preview), sem link nem botão dentro do botão do cartão. |
| loading | activity "starting" (selo "iniciando…") enquanto o PTY sobe ou enquanto initialTextReady é falso (arestas e arquivos do canvas ainda resolvendo, versão da CLI chegando); antes da primeira linha a prévia diz o que o spawn faz (describeTerminalResumeStart). |
| empty | Sem nenhuma linha de saída: "Sem saída ainda…". |
| error | activity "error" (selo "erro"), activity "exited" com código ≠ 0, ou snapshot.message em vermelho na prévia; erro de uma ação da cadeia em role="alert". |
| pending | activity "waiting_approval" (selo "aguardando aprovação"; com o motivo anunciado pela CLI, "aguardando resposta" para pergunta e "precisa de login"), ou retomada pendente sem processo: selo "aguardando escolha" + faixa de retomada (data-terminal-resume-banner) e a prévia "Nada foi iniciado: escolha acima como abrir a conversa.". |
| success | activity "exited" com código 0: selo "encerrado (0)", a prévia guarda as últimas linhas. |
| denied | A CLI recusou a retomada (resumeFailure: conversa inexistente ou login) e a faixa oferece "Tentar retomar de novo"; ou a cadeia detectou limite de conta e a faixa oferece "Ver opções". |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Abrir no navegador a sessão do Remote Control"` (button) | clique | Abre no navegador o link que a CLI anunciou na tela (cloudSession.open; o main só aceita claude.ai/code/session_*). Fica na linha "Remote Control ligado" (data-terminal-remote-control), que aparece com o processo vivo quando o bloco subiu com --remote-control ou a CLI anunciou o link, e some quando ela diz que a conexão caiu ou foi recusada. | Recusa ou falha ao abrir aparece na própria linha em role="alert". Sem o link reconhecido na tela o botão não aparece. | — |
| `'Abrir terminal em janela'` (button) | clique | Abre o painel do agente na gaveta e leva o xterm vivo para uma janela própria; já em janela, o botão a traz para a frente e o cartão mostra o selo "em janela" | Janela recusada pelo sistema: o conteúdo volta e a barra de status avisa | — |
| `aria-label="Reiniciar terminal"` (button) | clique | Com retomada pendente não derruba nada: revela a faixa de retomada (mesmo guardada com o agente de pé) e foca o primeiro botão dela. Senão pede window.confirm se o processo está vivo e chama onRestart → relaunchTerminal: store.restart mata e sobe o PTY (pty:kill + pty:spawn) pelo plano de retomada e grava sessionStartedAt no bloco. Enquanto a versão da CLI não chega e o plano de retomada depende dela (Gemini), o botão não pergunta nem reinicia: mostra o motivo (coberto por TerminalNode.restart.test.tsx). (desabilitado: aria-disabled, com "Conferindo a versão da CLI. Tente em instantes." na dica, enquanto a versão da CLI não chega e o relançamento seria segurado) | Cancelar o confirm não faz nada. Falha do spawn aparece no cartão (selo "erro", snapshot.message). | `scripts/canvas-smoke.cjs` → `checarBotoesDoTerminal` |
| `aria-label="Ver detalhes do terminal"` (button) | clique | onDetails → setDetailsTerminalId: abre o painel de detalhes (TerminalDetailsPanel) deste bloco. | Sem falha própria (estado local do canvas). | `scripts/canvas-smoke.cjs` → `checarBotoesDoTerminal` |
| `aria-label="Abrir ao lado"` (button) | clique | onExpand com sideBySide → openTerminal: o agente entra na gaveta dividindo o painel em foco, sem trocar quem já está lá (até 8 painéis; no teto, sai o painel sem foco usado há mais tempo). Com a gaveta fechada, abre só ele; se já está na gaveta, recebe o foco. É o mesmo que o Ctrl/Cmd+clique no Expandir. | Sem falha própria: o PTY segue no store com ou sem a gaveta. | `src/features/canvas/components/TerminalNode.test.tsx` |
| `aria-label="Expandir terminal"` (button) | clique | onExpand → openTerminal: abre a gaveta TerminalDrawer com o xterm vivo deste bloco e foca o terminal (troca o painel em foco); com Ctrl/Cmd+clique abre ao lado dos agentes já na gaveta (até 4 painéis); ao fechar a gaveta o foco volta a este botão (data-terminal-expand-trigger). | Sem falha própria: o PTY segue no store com ou sem a gaveta. | `scripts/canvas-smoke.cjs` → `checarInteracoes` |
| `onClick={() => runResumeAction(action.id)}` (button) | clique | Botões da faixa de retomada ("Escolher outra conversa…" (abre a lista, não relança), "Escolher na lista (/resume)", "Abrir conversa nova", "Tentar retomar de novo", "Dispensar aviso"). Os que relançam pedem confirm com processo vivo; onResumeAction → handleResumeAction grava resumeChoice (transitória, só no registro da execução) ou limpa resumeFailure (persistida) e relança pelo mesmo plano do Reiniciar. "Dispensar aviso" só limpa a falha, o agente de pé continua. (desabilitado: Só existe com a faixa de retomada visível.) | Cancelar o confirm não faz nada. Se a CLI recusar de novo, onResumeFailure grava a falha e a faixa volta com o motivo. | — |
| `chainActions.onBannerAction({` (button) | clique | Ações das faixas da cadeia de contas (BANNER_ACTION_LABELS, via useAccountContinuation.onBannerAction): "Ver opções" abre o diálogo de troca de conta; "Não era limite" recusa a proposta ou solta a espera (account-chain:decline / release-cooldown); "Sim, tratar como limite" e "Ignorar" resolvem a detecção ambígua (account-chain:resolve-ambiguous); "Trocar de conta", na faixa do mesmo limite depois de "Agora não", pede a proposta (account-chain:request-switch, vale uma vez por aviso) e abre o diálogo dela; "Dispensar" tira a faixa e avisa o main (account-chain:dismiss-detection), que não a devolve depois de um reload; "Refazer login neste terminal" abre a gaveta; "Passar responsabilidade…" abre o Handoff; "Ir para o bloco novo" foca o sucessor; na pergunta "Pode usar o uso extra?" (espera de uso extra vencida), "Sim, pode usar" tira a conta da espera (release-cooldown com manual) e "Agora não" esconde a pergunta nesta janela, sem liberar. (desabilitado: Só existe com AccountChainActionsContext e uma faixa com ações.) | A mensagem de erro da ação aparece no cartão em role="alert" (chainActions.errorFor). Sem o contexto da cadeia os botões não aparecem. | `scripts/canvas-smoke-contas.cjs` → `confirmarTroca` |
| `aria-label={`Abrir ${nodeData.label \|\| provider.label}`}` (button) | clique | A prévia inteira é um botão: onExpand abre a gaveta do terminal, como o Expandir (Ctrl/Cmd+clique abre ao lado). Mostra selo de atividade, último prompt, aviso de contexto (data-felixo-context-warning), aviso de scrollback cortado e as últimas linhas. | Sem falha própria. Faixas do cartão que não cabem rolam dentro dele e a prévia encolhe; no bloco baixo a faixa de retomada vira uma linha para ela sobrar. | `scripts/canvas-smoke.cjs` → `checarBotoesDoTerminal` |
| `title="Abrir a gaveta com as opções da retomada"` (button) | clique | Ver opções: no bloco com menos de 240 px de altura a faixa de retomada vira título e este botão, que chama onExpand e abre a gaveta, onde a faixa espelhada tem todas as ações. (desabilitado: some sem retomada pendente e no bloco com 240 px ou mais, que mostra as ações no próprio cartão) | Sem falha própria. | `src/features/canvas/components/TerminalNode.faixas.test.tsx` |

| Lacuna | Risco | Task |
| --- | --- | --- |
| A faixa "Possível limite… Tratar como limite?" não nasce no app: a vigia do terminal só casa frases da CLI, e nenhuma delas é ambígua (403 e "forbidden" só valem na saída do orquestrador e do chat, que não cria faixa). O smoke entrega a detecção pela porta da vigia e prova os botões e a volta depois do reload. | médio | `42291f95-497e-81b6-b811-f52c43831eb6` |
| A faixa de retomada (data-terminal-resume-banner) e os botões dela só têm teste da lógica (terminal-resume-banner.test.ts); nenhum smoke clica neles. | médio | `3eb91f95-497e-811b-8eb0-e620c6f37e21` |
| O relançamento automático do Codex não respeita a escolha feita na faixa de retomada. | médio | `3eb91f95-497e-8178-bc58-cd545a4f4cc8` |
| Selo "trabalhando" grudado com o terminal parado (ActivityBadge lê snapshot.activity). | médio | `3d791f95-497e-8190-84e0-df5328591a14` |

### Bloco Nota (markdown)

- **ID:** `bloco-nota` · **Dono:** `src/features/canvas/components/NoteNode.tsx`
- **Persistência:** canvas salvo (canvas_nodes.data_json: text, label, color, frameColor); modo visualizar: nenhuma
- **IPC:** `canvas:save`, `canvas:delete`, `canvas:agent-node-updated`
- **Depende de:** `useReactFlow`, `resolveNoteTheme / NOTE_COLORS (note-colors)`, `DeferredMarkdownContent`, `onDataChange (updateNodeData, CanvasView)`, `onNodeUpdated (useCanvasPersistence) para a escrita aprovada de um agente`
- **Sobreposição:** Bloco do React Flow, sem z próprio: fica abaixo de toda superfície fixa (topbar e statusbar 18, dock e painéis 20/30, sidebar 26, menus 50+). O cartão é overflow-hidden, então nada que nasce dentro dele passa das bordas. Um handle de entrada à esquerda e um de saída à direita, sem id. As bolinhas de cor dividem o cabeçalho com o título editável: num bloco estreito (mín. 180) o título encolhe.
- **Testes:** `scripts/canvas-smoke.cjs` → `prepararFixture`, `scripts/canvas-smoke.cjs` → `checarReloadSemDuplicacao`, `scripts/canvas-smoke.cjs` → `checarInteracoes`, `scripts/canvas-smoke-links.cjs` → `mostrarNotaRenderizada`, `scripts/canvas-smoke-links.cjs` → `markdownComMouse`, `scripts/canvas-smoke.cjs` → `checarCorDaNota`, `scripts/canvas-smoke-paineis.cjs` → `checarPedidosDeEscrita`, `electron/services/canvas-agent-write.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Textarea de markdown na cor da nota (âmbar por padrão); cada tecla grava data.text. |
| loading | Na visualização, o renderizador de markdown carrega sob demanda (DeferredMarkdownContent, Suspense). |
| empty | Na visualização, texto vazio mostra "Nota vazia.". |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={t('blocos.desenho.cor'` (button) | clique | Cada bolinha (amber, emerald, sky, rose, zinc) grava data.color via onDataChange → updateNodeData → canvas:save; o tema do cartão, do cabeçalho e do texto muda na hora. | Falha de canvas:save só vai ao console ("[canvas] Falha ao salvar o nó"): a cor some no próximo início. | `scripts/canvas-smoke.cjs` → `checarCorDaNota` |
| `onClick={() => setPreview((current) => !current)}` (button) | clique | Alterna edição ↔ visualização (aria-label "Visualizar nota" / "Editar nota"); na visualização o markdown é renderizado e os links abrem o menu de destino de link. | Sem falha própria (estado local, não persiste: a nota reabre em edição). | `scripts/canvas-smoke-links.cjs` → `mostrarNotaRenderizada` |

### Bloco Grupo (moldura)

- **ID:** `bloco-grupo` · **Dono:** `src/features/canvas/components/GroupNode.tsx`
- **Persistência:** canvas salvo (canvas_nodes: label, posição, tamanho; os filhos guardam parent_id)
- **IPC:** `canvas:save`, `canvas:delete`, `canvas:delete-edge`, `pty:kill`, `files:remove-generated-image`
- **Depende de:** `useReactFlow`, `NODE_DRAG_HANDLE_CLASS (NodeHeader)`, `onDataChange (updateNodeData, CanvasView)`
- **Sobreposição:** Grupos renderizam antes dos outros blocos (orderedNodes) e ficam por baixo deles; sem z próprio. O smoke confere que o grupo do fixture não fica sob topbar, sidebar, statusbar, inspector e minimapa (checarOclusaoDoFixture).
- **Testes:** `scripts/canvas-smoke.cjs` → `prepararFixture`, `scripts/canvas-smoke.cjs` → `checarReloadSemDuplicacao`, `scripts/canvas-smoke.cjs` → `checarInteracoes`, `scripts/canvas-smoke.cjs` → `checarOclusaoDoFixture`, `scripts/canvas-smoke.cjs` → `checarZoomVisual`, `scripts/canvas-smoke.cjs` → `checarRenomearERemoverGrupo`, `src/features/canvas/services/canvas-removal-guard.test.ts`, `electron/services/storage/canvas-repository.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Moldura tracejada com o título editável (padrão "Grupo") na barra de arrasto; o resto é área livre para soltar blocos. |
| empty | Grupo sem filhos: só a moldura. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `'blocos.grupo.remover'` (button) | clique | deleteElements do grupo, que antes passa pelo onBeforeDelete do canvas (canvas-removal-guard): com a trava ligada o botão fica desabilitado; grupo com filhos pede confirmação dizendo quantos blocos saem junto. Confirmado, o React Flow leva junto todos os filhos (parentId) e as arestas deles; onNodesChange encerra o PTY dos terminais filhos (store.remove), apaga arquivos temporários (files:remove-generated-image) e chama canvas:delete de cada um. (desabilitado: canvas travado (title "Destrave o canvas para remover").) | Grupo vazio sai sem confirmação; não há desfazer. Falha de canvas:delete aparece na barra de status (o bloco pode reaparecer no próximo início). | `scripts/canvas-smoke.cjs` → `checarRenomearERemoverGrupo` |

### Bloco Arquivo (.md do app, arquivo externo ou imagem)

- **ID:** `bloco-arquivo` · **Dono:** `src/features/canvas/components/FileNode.tsx`
- **Persistência:** canvas salvo (canvas_nodes.data_json: fileName ou filePath, fileLabel, fileKind, image, mode, label, frameColor); disco: .md da pasta do app (canvas-file:write) ou o arquivo externo autorizado (text-file:write); SQLite canvas_edges para os agentes ligados; edição, zoom e menu de agentes: nenhuma
- **IPC:** `canvas-file:read`, `canvas-file:write`, `canvas-file:resolve`, `canvas-file:watch`, `canvas-file:unwatch`, `canvas-file:changed`, `text-file:read`, `text-file:media-url`, `text-file:open-in-system`, `text-file:write`, `text-file:watch`, `text-file:unwatch`, `text-file:changed`, `files:read-image-attachment`, `files:open-image`, `files:save-image-copy`, `files:duplicate-image`, `files:pick-image`, `files:remove-generated-image`, `canvas:save`, `canvas:delete`, `canvas:save-edge`, `canvas:delete-edge`, `pty:write`
- **Depende de:** `useFileNodeDocument`, `useReactFlow`, `isSafeImagePreviewMimeType / resolvePreviewKind (file-node-preview)`, `DeferredMarkdownContent`, `createCanvasConnectionIndex (connectedAgents / availableAgents)`, `requestRepoDiagnosis / announceFileNodeToTerminalNode (file-terminal-links)`, `duplicateImageNode, repairImageNode, removeTemporaryImageNode, linkAgentToFile, unlinkAgentFromFile (CanvasView)`
- **Sobreposição:** Bloco do React Flow, sem z próprio: fica abaixo de toda superfície fixa (topbar e statusbar 18, dock e painéis 20/30, sidebar 26, menus 50+). O cartão é overflow-hidden, então nada que nasce dentro dele passa das bordas. Quatro pares de handles (source + target sobrepostos em cada lado). O menu "Ligar agente" é z-10 dentro do próprio cartão (não usa portal, ao contrário do menu de perfil da Página Web): em bloco baixo, a altura dele é limitada ao espaço até o topo do cartão e a lista rola.
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/canvas/components/focus-keyboard-a11y.test.ts`, `src/features/canvas/components/file-node-preview.test.ts`, `src/features/canvas/services/file-node-write.test.ts`, `src/features/canvas/services/canvas-connection-index.test.ts`, `src/features/canvas/terminal/prompt-origins-e2e.test.ts`, `electron/services/canvas-files-ipc-handlers.test.cjs`, `electron/services/text-file-access.test.cjs`, `electron/services/file-attachments-ipc-handlers.test.cjs`, `scripts/canvas-smoke.cjs` → `prepararFixture`, `scripts/canvas-smoke.cjs` → `checarReloadSemDuplicacao`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarMenuLigarAgenteDentroDoCartao`, `scripts/canvas-smoke.cjs` → `checarControlesDoArquivo`, `scripts/canvas-smoke-imagem.cjs` → `checarControlesDoBlocoDeImagem`

| Estado | Quando |
| --- | --- |
| normal | Conteúdo do arquivo: markdown renderizado (.md) ou texto puro em <pre>; edição na textarea grava no disco 300 ms depois da última tecla. Imagem: preview com zoom, metadados e ações. |
| loading | Imagem: "Carregando preview…" enquanto files:read-image-attachment responde. |
| empty | Arquivo vazio: "Arquivo vazio. Clique no lápis para editar."; sem agente: "Nenhum agente ligado ainda."; menu sem terminais: "Nenhum agente disponível. Crie um terminal primeiro.". |
| error | Arquivo externo ilegível: faixa vermelha com document.error. Imagem: "A referência da imagem não está disponível neste canvas.", "Preview de imagem indisponível nesta janela.", "O arquivo não é uma imagem válida ou está corrompido." e "Referência local indisponível — selecione reparar.". Áudio/vídeo: "Este formato não toca aqui. Abra o arquivo no sistema." e "Só o som toca aqui. Para ver a imagem, abra o arquivo no sistema.". |
| pending | "Solicitando…" (diagnóstico), "Duplicando…" e "Reparando…" com o botão desabilitado. |
| success | Feedback em texto: "Diagnóstico solicitado ao terminal conectado.", "Imagem aberta no sistema.", "Arquivo aberto no sistema.", "Cópia salva.", "Imagem duplicada no canvas.", "Referência da imagem reparada."; ✓ no Copiar caminho por 1,5 s. |
| disabled | Zoom sem preview ou no limite; ações da imagem sem caminho; diagnóstico enquanto solicita. |
| denied | Formato sem preview seguro (isSafeImagePreviewMimeType recusa: "use abrir ou salvar uma cópia"); diagnóstico sem terminal ligado: "Ligue este arquivo a um terminal com agente primeiro.". |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void openMediaInSystem()}` (button) | clique | "Abrir no sistema" do áudio/vídeo: text-file:open-in-system com o caminho do bloco; feedback "Arquivo aberto no sistema." ou a mensagem do processo principal. (desabilitado: Só aparece em bloco de áudio/vídeo.) | Caminho sem autorização, tipo que não é mídia ou sistema sem aplicativo para o formato: a mensagem aparece ao lado do botão. | `src/features/canvas/components/FileNode.midia.test.tsx` |
| `aria-label={t('blocos.arquivo.copiarCaminho')}` (button) | clique | Copia o caminho absoluto do arquivo (canvas-file:resolve ou filePath) com navigator.clipboard e mostra ✓ por 1,5 s. | sem caminho não faz nada; sem navigator.clipboard ou com recusa não mostra ✓: a mensagem aparece no bloco. | `scripts/canvas-smoke.cjs` → `checarControlesDoArquivo` |
| `onClick={() => setEditing((value) => !value)}` (button) | clique | Alterna edição ↔ visualização ("Editar" / "Visualizar como markdown" / "Visualizar texto"); editando, cada tecla chama useFileNodeDocument.save, que grava no disco (canvas-file:write ou text-file:write) 300 ms depois e na saída do bloco, conferindo o resultado. (desabilitado: Some em bloco de imagem.) | Gravação recusada (ok:false ou exceção): faixa vermelha role="alert" no bloco e aviso na barra de status até a próxima gravação dar certo; falha ao ler o .md do app também aparece na faixa. | `scripts/canvas-smoke.cjs` → `checarControlesDoArquivo` |
| `onClick={() => setMode('scratchpad')}` (button) | clique | Grava data.mode = "scratchpad" (onDataChange → canvas:save), limpa o feedback de diagnóstico e esconde "Gerar diagnóstico". (desabilitado: Some em arquivo externo e em imagem.) | Falha de canvas:save só vai ao console. | `scripts/canvas-smoke.cjs` → `checarControlesDoArquivo` |
| `onClick={() => setMode('plan')}` (button) | clique | Grava data.mode = "plan" e mostra o botão "Gerar diagnóstico". (desabilitado: Some em arquivo externo e em imagem.) | Falha de canvas:save só vai ao console. | `scripts/canvas-smoke.cjs` → `checarControlesDoArquivo` |
| `onClick={() => void generateDiagnosis()}` (button) | clique | requestRepoDiagnosis: acha o primeiro terminal ligado, resolve o caminho do .md (canvas-file:resolve) e digita no agente o prompt de diagnóstico com Enter (pty:write); mostra o feedback do status (ok, no-terminal, no-file, resolve-failed). (desabilitado: Enquanto solicita; só existe no modo Plano.) | try/finally sem catch: rejeição do resolve vira unhandledrejection e nenhum feedback aparece. "ok" sai sem esperar a entrega ao PTY. | `scripts/canvas-smoke.cjs` → `checarControlesDoArquivo` |
| `title={t('blocos.arquivo.escolherDeNovo')}` (button) | clique | "Reparar referência": abre o seletor de imagem (files:pick-image) e grava filePath, fileLabel, fileKind e image (local-image, não temporária) no bloco; o preview recarrega. (desabilitado: Enquanto repara; só aparece quando não há preview.) | Cancelar ou falha: "A imagem não foi reparada." (repairImageNode devolve false; o IPC tem .catch). | `scripts/canvas-smoke-imagem.cjs` → `checarControlesDoBlocoDeImagem` |
| `aria-label={t('blocos.zoom.reduzirImagem')}` (button) | clique | Zoom do preview −25% (mínimo 50%), estado local; atalho "-" com o preview focado. (desabilitado: Sem preview ou em 50%.) | Sem falha própria. | `scripts/canvas-smoke-imagem.cjs` → `checarControlesDoBlocoDeImagem` |
| `aria-label={t('blocos.zoom.aumentar')}` (button) | clique | Zoom do preview +25% (máximo 300%), estado local; atalhos "+"/"=". (desabilitado: Sem preview ou em 300%.) | Sem falha própria. | `scripts/canvas-smoke-imagem.cjs` → `checarControlesDoBlocoDeImagem` |
| `aria-label={t('blocos.arquivo.redefinirZoom')}` (button) | clique | Volta o zoom do preview a 100%; atalho "0". (desabilitado: Sem preview ou já em 100%.) | Sem falha própria. | `scripts/canvas-smoke-imagem.cjs` → `checarControlesDoBlocoDeImagem` |
| `title={t('blocos.arquivo.abrirImagemPadrao')}` (button) | clique | "Abrir no sistema": files:open-image com o caminho absoluto; feedback "Imagem aberta no sistema." ou a mensagem do processo principal. (desabilitado: Sem caminho.) | Sem a API não faz nada; rejeição do IPC não é tratada (unhandledrejection, sem feedback). | `scripts/canvas-smoke-imagem.cjs` → `checarControlesDoBlocoDeImagem` |
| `title={t('blocos.arquivo.salvarCopiaDica')}` (button) | clique | "Salvar cópia": files:save-image-copy abre o diálogo de salvar; feedback "Cópia salva." ou a mensagem de erro; cancelar não mostra nada. (desabilitado: Sem caminho.) | Sem a API não faz nada; rejeição do IPC não é tratada. | `scripts/canvas-smoke-imagem.cjs` → `checarControlesDoBlocoDeImagem` |
| `title={t('blocos.arquivo.duplicarDica')}` (button) | clique | "Duplicar": files:duplicate-image copia o arquivo e cria um bloco de imagem novo 32 px à direita deste; feedback "Imagem duplicada no canvas.". (desabilitado: Sem caminho ou duplicando.) | "Não foi possível duplicar a imagem." (duplicateImageNode tem .catch e devolve false). | `scripts/canvas-smoke-imagem.cjs` → `checarControlesDoBlocoDeImagem` |
| `title={t('blocos.arquivo.removerTempDica')}` (button) | clique | "Remover temporário": files:remove-generated-image apaga o arquivo do disco e, se der certo, tira o bloco, as arestas dele (canvas:delete-edge) e o registro (canvas:delete). Sem confirmação; com o canvas travado recusa (lockedRef, fora do onBeforeDelete). (desabilitado: Sem caminho; só aparece em imagem temporária e em áudio ou vídeo gerado por agente (o erro fica abaixo do player).) | "Não foi possível remover o arquivo temporário." quando o processo principal recusa; rejeição fora do .catch interno não tem tratamento. | `scripts/canvas-smoke-imagem.cjs` → `checarControlesDoBlocoDeImagem` |
| `blocos.arquivo.desligarNome` (button) | clique | Um por agente ligado: unlinkAgentFromFile remove todas as arestas entre o arquivo e o terminal (estado e canvas:delete-edge); o agente some de "Agentes ligados". O agente não é avisado. (desabilitado: Some sem onUnlinkAgent; fica invisível (opacity-0) até o hover, inclusive com foco de teclado.) | Falha de canvas:delete-edge aparece na barra de status (a aresta pode voltar no próximo início). | `scripts/canvas-smoke.cjs` → `checarControlesDoArquivo` |
| `title={t('blocos.arquivo.ligarDica')}` (button) | clique | "Ligar agente": abre/fecha o menu com os terminais ainda não ligados; clique fora fecha. (desabilitado: Some sem onLinkAgent e em imagem.) | Sem falha própria. O menu abre para cima dentro do cartão overflow-hidden e pode ser cortado num bloco baixo. | `scripts/canvas-smoke.cjs` → `checarControlesDoArquivo` |
| `onClick={() => onLink(agent.id)}` (button) | clique | Um por terminal disponível: linkAgentToFile cria a aresta (canvas:save-edge) se faltar e digita no agente o aviso do arquivo com Enter (announceFileNodeToTerminalNode → pty:write); fecha o menu. | Falha de canvas:save-edge aparece na barra de status; arquivo externo (sem fileName) ou resolve falho não avisam o agente e nada diz isso. | `scripts/canvas-smoke.cjs` → `checarControlesDoArquivo` |

### Bloco Página Web (webview)

- **ID:** `bloco-pagina-web` · **Dono:** `src/features/canvas/components/WebpageNode.tsx`
- **Persistência:** canvas salvo (canvas_nodes.data_json: url persistível, label, profileId, frameColor); processo principal: cookies e logins na partição do perfil (persist:…); histórico de navegação: só na sessão do webview, nunca serializado
- **IPC:** `canvas:save`, `canvas:delete`, `external-links:open-failed`, `webview-permissions:pending`, `webview-permissions:respond`, `webview-popups:blocked`, `agent-webpage-act:list-sessions`, `agent-webpage-act:sessions`, `agent-webpage-act:end-session`
- **Depende de:** `useReactFlow`, `useWebviewSitePermissions / describeSitePermissionRequest (webview-site-permissions)`, `partitionForWebviewProfile (webview-profile)`, `explainUrlInput / persistableNavigationUrl (url-utils)`, `resolveGuestSrc / shouldCreateGuest / staleGuests (webview-mount)`, `webviewLinkMenu (webview-context-menu)`, `openLinkChooser / runLinkChoice`, `WebviewProfileMenu`, `WebpageScriptsStrip`
- **Sobreposição:** Bloco do React Flow, sem z próprio: fica abaixo de toda superfície fixa (topbar e statusbar 18, dock e painéis 20/30, sidebar 26, menus 50+). O cartão é overflow-hidden, então nada que nasce dentro dele passa das bordas. O <webview> composita por cima do DOM do cartão e engole o mousedown nas bordas: um véu (pointer-events-auto) só liga durante o resize. Cliques dentro do guest não chegam ao document, então menus que fecham por mousedown fora (perfil) ficam abertos.
- **Testes:** `src/features/canvas/components/block-load-failures.test.ts`, `src/features/canvas/services/webview-site-permissions.test.ts`, `src/features/canvas/services/url-utils.test.ts`, `src/features/canvas/services/webview-mount.test.ts`, `src/features/canvas/services/webview-context-menu.test.ts`, `electron/services/webview-lifecycle.test.cjs`, `electron/services/webview-profile-partition.test.cjs`, `scripts/canvas-smoke-links.cjs` → `paginaWebBarraEBotao`, `scripts/canvas-smoke-links.cjs` → `paginaWebMenuDeLink`, `scripts/canvas-smoke.cjs` → `checarVoltarEAvancarNaPaginaWeb`, `scripts/canvas-smoke.cjs` → `prepararFixture`, `scripts/canvas-smoke.cjs` → `checarReloadSemDuplicacao`, `src/features/canvas/services/webpage-label.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Webview na URL gravada (ou google.com), barra de endereço com a URL atual, título da página como rótulo enquanto a pessoa não renomeia. |
| loading | Antes do dom-ready o guest está em branco e Voltar/Avançar ficam desabilitados; não há indicador de carregamento. |
| error | did-fail-load (exceto -3, ABORTED): faixa vermelha com a descrição do erro. |
| pending | Sessão curta de agente ativa (role="status"): faixa "Um agente pode clicar e digitar aqui por m:ss" com Encerrar agora; some sozinha no prazo. Pedido de permissão do site (ou de um popup que a página abriu) sem decisão lembrada: faixa role="region" "Pedido de permissão do site" com o site e o que ele quer, Permitir e Negar; sem foco automático; "(mais N na fila)" quando há outros pedidos do bloco. |
| disabled | Voltar/Avançar sem histórico (canGoBack/canGoForward falsos). |
| denied | Endereço recusado pela política de URL (explainUrlInput): faixa role="alert" "Endereço não aberto: …", aria-invalid na barra e o foco fica nela. Popup negado por passar do limite (no máximo 2 janelas da página ao mesmo tempo, contando as que um popup abre): faixa role="status" "Esta página tentou abrir mais de 2 janelas ao mesmo tempo, e a extra não abriu…" até fechar o aviso ou navegar. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={t('blocos.pagina.fecharAvisoJanelas')}` (button) | clique | Fecha a faixa do limite de popups (webview-popups:blocked). A janela extra já foi negada pelo main; fechar uma das janelas da página libera a vaga. | Sem falha própria; navegar o bloco também fecha o aviso. | — |
| `onClick={() => void respondPermission(permissionRequest.id, true)}` (button) | clique | Permitir: webview-permissions:respond com allow=true; o main grava "granted" para cada permissão do pedido (perfil + origem), responde ao site e resolve os outros pedidos do mesmo site e perfil. | Pedido que já sumiu (a página navegou ou o bloco fechou) devolve "Pedido de permissão não encontrado." e a faixa some pelo aviso de pendentes. | — |
| `onClick={() => void respondPermission(permissionRequest.id, false)}` (button) | clique | Negar: webview-permissions:respond com allow=false; o main grava "denied" (lembrado até revogar) e responde ao site; sem resposta nenhuma o site também fica sem a permissão. | Mesmo caso do Permitir: pedido que sumiu não grava nada. | — |
| `onClick={actSession.end}` (button) | clique | Encerrar agora: agent-webpage-act:end-session apaga a sessão curta do bloco no main; o agente volta a precisar do cartão para clicar e digitar. | Sem sessão (já acabou) não faz nada; a faixa some pelo aviso de sessões. | — |
| `aria-label={t('blocos.voltar')}` (button) | clique | webview.goBack(); did-navigate atualiza a barra, o histórico e grava a URL persistível (data.url). (desabilitado: Sem histórico para trás.) | Sem try: antes do dom-ready do guest (ex.: logo após trocar de perfil, com canGoBack ainda do guest antigo) o Electron lança síncrono. | `scripts/canvas-smoke.cjs` → `checarVoltarEAvancarNaPaginaWeb` |
| `aria-label={t('blocos.pagina.avancar')}` (button) | clique | webview.goForward(); mesma atualização da barra e da URL gravada. (desabilitado: Sem histórico para frente.) | Mesmo risco do Voltar: lança antes do dom-ready. | `scripts/canvas-smoke.cjs` → `checarVoltarEAvancarNaPaginaWeb` |
| `aria-label={t('blocos.pagina.recarregar')}` (button) | clique | webview.reload(); a navegação troca o texto da barra pela URL real e apaga o aviso de endereço recusado. | Sem try e sempre habilitado: clicado antes do dom-ready (página inicial carregando, guest recriado pela troca de perfil) lança síncrono. | `scripts/canvas-smoke-links.cjs` → `paginaWebBarraEBotao` |
| `aria-label={t('blocos.pagina.abrirNavegador')}` (button) | clique | runLinkChoice("abrir-no-navegador") com a URL atual do guest (ou a última boa): window.open → o processo principal entrega ao navegador do sistema sob a política única de URL. | Recusa ou falha do sistema volta por external-links:open-failed e o LinkChooserHost avisa; URL fora da política não faz nada. | `scripts/canvas-smoke-links.cjs` → `paginaWebBarraEBotao` |

### Bloco Execuções do n8n (contêiner)

- **ID:** `bloco-execucoes-n8n` · **Dono:** `src/features/canvas/components/N8nExecutionsNode.tsx`
- **Persistência:** canvas salvo (canvas_nodes: posição, tamanho, label, workflowId e falhasVistasAte); um por canvas: a ferramenta foca o existente
- **IPC:** `canvas:save`, `canvas:delete`
- **Depende de:** `useReactFlow`, `React.lazy(N8nExecutionsPanel)`, `openSingletonNode (CanvasView)`
- **Sobreposição:** Bloco do React Flow, sem z próprio: fica abaixo de toda superfície fixa (topbar e statusbar 18, dock e painéis 20/30, sidebar 26, menus 50+). O cartão é overflow-hidden, então nada que nasce dentro dele passa das bordas. Padrão 720×480, mínimo 460×300. O FelixoSelect abre em portal, acima de tudo.
- **Testes:** `src/features/canvas/components/tools/N8nExecutionsPanel.test.tsx`, `scripts/canvas-smoke.cjs` → `prepararFixture`, `scripts/canvas-smoke.cjs` → `checarReloadSemDuplicacao`, `scripts/canvas-smoke.cjs` → `checarAuditoriaDeAcessibilidade`

| Estado | Quando |
| --- | --- |
| normal | Cabeçalho "Execuções do n8n" e o N8nExecutionsPanel rolando por dentro (nodrag nowheel nopan). Com falha nova, borda vermelha e a contagem no título. |
| loading | Suspense do painel lazy: "Carregando…". |

Sem controle próprio: as ações vêm de outros elementos.

### Bloco Celular (conversa começada no app do Claude)

- **ID:** `bloco-sessao-do-celular` · **Dono:** `src/features/canvas/components/PhoneSessionNode.tsx`
- **Persistência:** canvas salvo (canvas_nodes tipo phone-session: label e phoneSessionId); a conversa fica no arquivo do Claude (projects/<pasta>/<id>/remote-control/<id>.jsonl); processo principal: settings do SQLite app.phoneSessionsKnown (quais conversas já viraram bloco: a fechada não volta)
- **IPC:** `phone-sessions:list`, `phone-sessions:placed`, `phone-sessions:conversation`, `canvas:save`, `canvas:delete`
- **Depende de:** `useReactFlow`, `useStickToBottom`, `usePhoneSessionNodes (CanvasView)`, `phone-sessions-service.cjs`
- **Sobreposição:** Bloco do React Flow, sem z próprio: fica abaixo de toda superfície fixa (topbar e statusbar 18, dock e painéis 20/30, sidebar 26, menus 50+). O cartão é overflow-hidden, então nada que nasce dentro dele passa das bordas. Padrão 460×520, mínimo 300×240. Nasce no lugar livre mais perto da vista, sem mudar a seleção nem a câmera.
- **Testes:** `src/features/canvas/components/PhoneSessionNode.test.tsx`, `src/features/canvas/hooks/usePhoneSessionNodes.test.tsx`, `electron/services/phone-sessions/phone-sessions-service.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Mensagens dos dois lados e uma linha por ferramenta ("Leu auth/login.ts"), só leitura. No rodapé, o estado (Trabalhando, Esperando você no celular, Parado, Encerrado) e se o Claude age com acesso total ou pergunta no celular. |
| loading | "Carregando a conversa…" até a primeira leitura do arquivo do Claude. |
| empty | Conversa sem mensagem não vira bloco; bloco importado de outro computador diz que a conversa não está neste. |
| error | role="alert": "Não consegui ler esta conversa. Ela continua normal no celular." |

Sem controle próprio: as ações vêm de outros elementos.

### Bloco Tarefas Notion (contêiner)

- **ID:** `bloco-tarefas-notion` · **Dono:** `src/features/canvas/components/NotionTasksNode.tsx`
- **Persistência:** canvas salvo (canvas_nodes: posição, tamanho, label "Tarefas Notion"); um por canvas: a ferramenta foca o existente
- **IPC:** `canvas:save`, `canvas:delete`
- **Depende de:** `useReactFlow`, `React.lazy(NotionTasksPanel)`, `openSingletonNode (CanvasView)`
- **Sobreposição:** Bloco do React Flow, sem z próprio: fica abaixo de toda superfície fixa (topbar e statusbar 18, dock e painéis 20/30, sidebar 26, menus 50+). O cartão é overflow-hidden, então nada que nasce dentro dele passa das bordas. Bloco grande (padrão 1040×680, mínimo 480×320). Os FelixoSelect do painel abrem em portal z 1000, acima de tudo; o seletor de colunas é absolute z-10 dentro do overflow-auto do bloco.
- **Testes:** `src/features/canvas/components/block-load-failures.test.ts`, `scripts/canvas-smoke.cjs` → `prepararFixture`, `scripts/canvas-smoke.cjs` → `checarReloadSemDuplicacao`, `scripts/canvas-smoke.cjs` → `checarAuditoriaDeAcessibilidade`

| Estado | Quando |
| --- | --- |
| normal | Cabeçalho fixo "Tarefas Notion" e o NotionTasksPanel rolando por dentro (nodrag nowheel nopan). |
| loading | Suspense do painel lazy: "Carregando tarefas do Notion…". |

Sem controle próprio: as ações vêm de outros elementos.

### Bloco Agente na nuvem (cartão de sessão)

- **ID:** `bloco-agente-nuvem` · **Dono:** `src/features/canvas/components/CloudSessionNode.tsx`
- **Persistência:** canvas salvo (canvas_nodes tipo cloud-session: campos cloudTask, cloudCwd, cloudAccountId, cloudStatus, cloudSession, cloudFollowUps, cloudError e label); cloudProjects é injetado a cada render e nunca é gravado; um nó salvo como "launching" reabre como "failed (interrupted)"
- **IPC:** `cloud-session:launch`, `cloud-session:follow-up`, `cloud-session:open`, `cli-accounts:list`, `canvas:save`, `canvas:delete`
- **Depende de:** `useReactFlow`, `cloud-session-state.ts`, `window.felixo.cloudSession`, `addCloudSessionNode e openCloudTerminal (CanvasView)`
- **Sobreposição:** Bloco do React Flow, sem z próprio: fica abaixo de toda superfície fixa (topbar e statusbar 18, dock e painéis 20/30, sidebar 26, menus 50+). O cartão é overflow-hidden, então nada que nasce dentro dele passa das bordas. Bloco médio (padrão 460×560, mínimo 340×320). A confirmação é inline dentro do próprio cartão (sem modal e sem window.confirm), então nada cobre o canvas.
- **Testes:** `src/features/canvas/services/cloud-session-state.test.ts`, `src/features/canvas/hooks/useCanvasPersistence.test.ts`, `electron/services/cloud-session/cloud-session-service.test.cjs`, `electron/services/cloud-session-ipc-handlers.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Rascunho: tarefa, projeto, conta e o botão "Disparar na nuvem". Criada: título, ID, ações e follow-up. O foco entra na tarefa de um cartão novo, na confirmação ao abri-la e no resultado ao terminar o disparo. |
| loading | status "launching": "Criando a sessão na nuvem…" (até 60 s); o formulário some e nada é clicável até o fim. |
| empty | Rascunho sem tarefa ou sem pasta: "Disparar na nuvem" desabilitado. |
| error | status "failed": faixa role="alert" com a mensagem em português do código de erro; erros de follow-up e de abrir o link aparecem numa linha abaixo. |
| pending | Confirmação inline antes de disparar, de tentar de novo depois de erro incerto e de criar nova sessão. |
| success | status "created": título, ID copiável, data de criação e a conta usada. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `title="Escolher pasta"` (button) | clique | Abre o seletor nativo de pasta (files.pickContext) e grava a escolhida em cloudCwd. (desabilitado: Some depois que a sessão é criada.) | Cancelar o seletor não muda nada; sem a ponte files o botão não faz nada. | — |
| `Abrir Claude nesta pasta` (button) | clique | Só no erro "trust-required": abre um terminal comum do Claude na pasta, para a pessoa confiar nela uma vez. (desabilitado: Só aparece no erro trust-required.) | Sem falha própria; o terminal nasce pelo mesmo caminho dos demais. | — |
| `'Criar novo rascunho' : 'Confirmar e disparar'` (button) | clique | Confirmar e disparar chama cloudSession.launch (cria a sessão paga); Criar novo rascunho limpa sessão e follow-ups e volta ao rascunho. (desabilitado: Só existe com a confirmação aberta.) | Falha do launch vira status "failed" com o código do erro; nada é reenviado sozinho. | — |
| `onClick={closeConfirmation}` (button) | clique | Cancelar (ou Esc): fecha a confirmação sem chamar o processo principal e devolve o foco ao botão que a abriu. (desabilitado: Só existe com a confirmação aberta.) | Sem falha própria. | — |
| `'Tentar de novo' : 'Disparar na nuvem'` (button) | clique | Rascunho: abre a confirmação. Depois de erro que prova que nada foi criado (trust, login, limite, entrada inválida): dispara de novo direto; nos demais abre a confirmação com aviso de sessão possivelmente criada. (desabilitado: Sem tarefa ou sem pasta; some enquanto dispara e depois de criada.) | Um disparo duplicado do mesmo cartão devolve "busy" (trava por nó no processo principal). | — |
| `title="Copiar ID"` (button) | clique | Copia o ID da sessão para a área de transferência. (desabilitado: Só existe depois de criada.) | Sem permissão de área de transferência: mostra "Não foi possível copiar o ID". | — |
| `onClick={() => void openSession()}` (button) | clique | Abre o link da sessão no navegador padrão (cloudSession.open; o main só aceita claude.ai/code/session_*). (desabilitado: Só existe depois de criada.) | Link fora do padrão ou navegador indisponível: mostra a mensagem do processo principal. | — |
| `Trazer para cá` (button) | clique | Cria um terminal do Claude com --teleport <id> na mesma pasta e conta, sem texto inicial. Continua a conversa localmente. (desabilitado: Só existe depois de criada.) | Sem sessão local equivalente o CLI mostra o próprio erro no terminal; o cartão não é alterado. | — |
| `onClick={() => setConfirming('new-session')}` (button) | clique | Abre a confirmação para voltar ao rascunho; a sessão atual continua existindo em claude.ai/code. (desabilitado: Só existe depois de criada.) | Sem falha própria. | — |
| `onClick={() => void sendFollowUp()}` (button) | clique | Envia a mensagem à sessão (claude -p … --cloud <id>, sem TTY) e registra o resultado na lista de mensagens enviadas. (desabilitado: Texto vazio ou envio em andamento.) | Falha mostra a mensagem e mantém o texto digitado; a trava por nó impede dois envios ao mesmo tempo. | — |

### Bloco Claude por chave de API (conversa)

- **ID:** `bloco-claude-api` · **Dono:** `src/features/canvas/components/ClaudeApiNode.tsx`
- **Persistência:** canvas salvo (canvas_nodes tipo claude-api, migração 020: apiAccountId, apiAccountLabel, apiCwd, apiModel, apiEffort, apiYolo, apiInitialText, apiContextSent, apiConversation com mensagens, id da sessão do Claude e gasto); Reabrir o app retoma a conversa com --resume no mesmo perfil da conta; exportar o canvas leva só nome e escolhas de modelo; Mensagem com imagem guarda só miniaturas de até 160 px (JPEG, até 10, cada uma até 40 mil caracteres) em apiConversation; a imagem inteira fica no histórico do Claude Code, e o /resume mostra quantas havia
- **IPC:** `claude-api:start`, `claude-api:send`, `claude-api:respond-permission`, `claude-api:interrupt`, `claude-api:stop`, `claude-api:event`, `canvas:save`, `canvas:delete`
- **Depende de:** `claude-api-conversation-store.ts (eventos fora do React)`, `window.felixo.claudeApi`, `addClaudeApiNode (CanvasView)`
- **Sobreposição:** Bloco do React Flow, sem z próprio: fica abaixo de toda superfície fixa (topbar e statusbar 18, dock e painéis 20/30, sidebar 26, menus 50+). O cartão é overflow-hidden, então nada que nasce dentro dele passa das bordas. Bloco grande (padrão 560×640, mínimo 360×340). Pedidos de permissão aparecem dentro da própria conversa, sem modal.
- **Testes:** `src/features/canvas/services/claude-api-conversation.test.ts`, `src/features/canvas/services/claude-api-images.test.ts`, `electron/services/claude-api/claude-api-images.test.cjs`, `electron/services/claude-api/claude-api-sessions.test.cjs`, `electron/services/claude-api/claude-api-session-manager.test.cjs`, `scripts/canvas-smoke-imagem.cjs` → `checarImagemNoClaudePorChave`, `electron/services/storage/canvas-repository.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Barra com conta, projeto, modelo, esforço, Yolo/pede permissão e gasto em US$; lista da conversa (mensagens, ferramentas recolhíveis, avisos) e o campo de mensagem. Imagens coladas ou soltas aparecem como miniaturas acima do campo ("Imagens que vão com a mensagem"), com "Lendo imagem…" enquanto são preparadas; a mensagem enviada mostra as miniaturas. |
| loading | Turno em andamento: "Trabalhando…" ou o texto chegando com cursor; o botão Enviar vira Parar. |
| empty | Conversa vazia: explica que é o Claude Code sem a tela do terminal e se pede permissão ou não. Com contexto do canvas, a primeira mensagem sai sozinha ao criar. |
| error | Aviso role="alert" na conversa: chave recusada, sem saldo, limite, processo que caiu ou CLI ausente, com o que fazer. No campo, role="alert" diz a imagem que não abriu ou o que passou do limite de 10. |
| pending | Pedido de permissão (sem Yolo): cartão com a ferramenta, o que ela vai fazer e Permitir/Negar. |
| success | Resposta do Claude em Markdown; cada ferramenta mostra o resultado ao expandir. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Mensagem para o Claude"` (role) | clique | Enter envia (claude-api:start + claude-api:send, com images em base64 quando há imagem); Shift+Enter quebra linha. Ctrl+V com imagem e soltar arquivo de imagem no campo anexam (claude-api-images.ts: até 10, PNG/JPEG/GIF/WebP como estão; o resto vira PNG; acima de 5 MB ou 8000 px é reduzido). (desabilitado: Sem efeito enquanto um turno está em andamento ou uma imagem ainda está sendo lida.) | Falha ao abrir ou enviar vira aviso na conversa; o texto já saiu do campo. Imagem que não abre ou passa do limite vira aviso no campo; /model e /resume com imagem avisam que ela não foi junto. | — |
| `aria-label={`Remover imagem` (button) | clique | Tira a imagem da mensagem antes de enviar e limpa o aviso do campo. (desabilitado: Só existe com imagem anexada.) | Nenhuma conhecida: é só estado local, nada foi enviado ainda. | — |
| `title="Interromper"` (button) | clique | Parar: manda o pedido de interrupção (claude-api:interrupt); o turno termina com "Interrompido.". (desabilitado: Só aparece com turno em andamento.) | Sem processo vivo não faz nada. | — |
| `Permitir` (button) | clique | Responde ao pedido de permissão com allow e a entrada original (claude-api:respond-permission). (desabilitado: Só existe com pedido de permissão aberto.) | Pedido que já não está aberto vira aviso na conversa. | — |
| `Negar` (button) | clique | Responde deny; a ferramenta aparece riscada como "negado" e o Claude segue sem ela. (desabilitado: Só existe com pedido de permissão aberto.) | Pedido que já não está aberto vira aviso na conversa. | — |
| `Entendi, continuar` (button) | clique | Marca o aviso deste bloco como lido: ele some e o campo de mensagem volta a ficar pronto (se a conta e o projeto estiverem definidos). Com "Não perguntar de novo para esta conta" marcado, grava a conta no registro de consentimento (felixo:cost-consent) e o aviso não volta em nenhum bloco dessa conta. A caixa muda só o que este botão grava. (desabilitado: Só existe enquanto o aviso é devido: conta escolhida, sem confirmação neste bloco e sem "Não perguntar de novo" gravado.) | Sem armazenamento local, ou com o registro ilegível, a escolha de não perguntar não fica gravada e nada aparece na tela: o aviso volta em outro bloco da conta e, depois de reabrir o app, no próprio bloco. | — |

### Bloco Desenho leve (SVG)

- **ID:** `bloco-desenho` · **Dono:** `src/features/canvas/components/DrawingNode.tsx`
- **Persistência:** canvas salvo (canvas_nodes.data_json: strokes em JSON, label, frameColor); cor e espessura da caneta: nenhuma
- **IPC:** `canvas:save`, `canvas:delete`
- **Depende de:** `useReactFlow`, `onDataChange (updateNodeData, CanvasView)`
- **Sobreposição:** Bloco do React Flow, sem z próprio: fica abaixo de toda superfície fixa (topbar e statusbar 18, dock e painéis 20/30, sidebar 26, menus 50+). O cartão é overflow-hidden, então nada que nasce dentro dele passa das bordas. O SVG ocupa o corpo (nodrag nowheel nopan, touch-none); cinco cores + três espessuras + dois botões dividem o cabeçalho com o título num bloco de mínimo 220 px.
- **Testes:** `scripts/canvas-smoke.cjs` → `prepararFixture`, `scripts/canvas-smoke.cjs` → `checarReloadSemDuplicacao`, `scripts/canvas-smoke.cjs` → `checarInteracoes`, `scripts/canvas-smoke.cjs` → `checarDesenhoLeve`

| Estado | Quando |
| --- | --- |
| normal | Traços SVG; o traço em andamento aparece num path de prévia (data-preview) e vira traço gravado ao soltar. |
| empty | Sem traços: Desfazer e Limpar desabilitados. |
| error | data.strokes inválido vira desenho vazio sem aviso (parseStrokes devolve []) e o próximo traço sobrescreve o dado. |
| disabled | Desfazer e Limpar sem traços. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={t('blocos.desenho.cor'` (button) | clique | Uma bolinha por cor (5): troca a cor do próximo traço. Estado local, volta ao branco ao remontar. | Sem falha própria. | `scripts/canvas-smoke.cjs` → `checarDesenhoLeve` |
| `blocos.desenho.espessura` (button) | clique | Uma por espessura (2, 4, 8 px): troca a espessura do próximo traço. Estado local. | Sem falha própria. | `scripts/canvas-smoke.cjs` → `checarDesenhoLeve` |
| `aria-label={t('blocos.desenho.desfazerTraco')}` (button) | clique | Remove o último traço e grava data.strokes (onDataChange → canvas:save). (desabilitado: Sem traços.) | falha de canvas:save só no console. | `scripts/canvas-smoke.cjs` → `checarDesenhoLeve` |
| `aria-label={t('blocos.desenho.limpar')}` (button) | clique | Apaga todos os traços e grava strokes vazio. Sem confirmação e sem como desfazer. (desabilitado: Sem traços.) | falha de canvas:save só no console. | `scripts/canvas-smoke.cjs` → `checarDesenhoLeve` |

### Bloco Desenho Excalidraw

- **ID:** `bloco-excalidraw` · **Dono:** `src/features/canvas/components/ExcalidrawDrawingNode.tsx`
- **Persistência:** canvas salvo (canvas_nodes.data_json: scene em JSON com elements e viewBackgroundColor, label, frameColor), só quando a cena muda de fato (sceneToPersist)
- **IPC:** `canvas:save`, `canvas:delete`
- **Depende de:** `useReactFlow`, `React.lazy(ExcalidrawCanvas)`, `onDataChange (updateNodeData, CanvasView)`, `onLeaveDataChange (persistNodeDataOnLeave, useCanvasPersistence)`
- **Sobreposição:** Bloco do React Flow, sem z próprio: fica abaixo de toda superfície fixa (topbar e statusbar 18, dock e painéis 20/30, sidebar 26, menus 50+). O cartão é overflow-hidden, então nada que nasce dentro dele passa das bordas. Os menus e diálogos internos do Excalidraw ficam presos ao cartão: o mínimo de 460×340 comporta a barra de ferramentas e o menu "More tools"; bloco gravado menor abre nesse mínimo.
- **Testes:** `src/features/canvas/components/focus-keyboard-a11y.test.ts`, `src/features/canvas/components/block-load-failures.test.ts`, `scripts/canvas-smoke.cjs` → `prepararFixture`, `scripts/canvas-smoke.cjs` → `checarReloadSemDuplicacao`, `scripts/canvas-smoke.cjs` → `checarInteracoes`, `scripts/canvas-smoke.cjs` → `checarDesenhoExcalidraw`, `src/features/canvas/components/excalidraw-scene.test.ts`, `src/features/canvas/components/ExcalidrawDrawingNode.saida.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Excalidraw completo com a cena gravada; cada mudança agenda a gravação da cena 600 ms depois, e fechar o bloco, ir para o Chat, recarregar ou fechar o app antes disso entrega a cena pendente na hora. Post do X, link.excalidraw.com/l/ e endereço antigo do val.town não se desenham dentro do app: o quadro vira um cartão com "Abrir no navegador". |
| loading | Suspense do módulo lazy (~47 MB descompactado): spinner "Carregando Excalidraw…". |
| empty | Cena sem elementos: grava scene vazio e reabre em branco (#ffffff). |
| error | data.scene inválido ou sem "elements" vira cena vazia sem aviso (parseScene devolve null). Falha do chunk ou erro de render do Excalidraw fica dentro do bloco (BlockErrorBoundary: "Não foi possível carregar o Excalidraw." e Tentar de novo); o resto do canvas segue. |

Sem controle próprio: as ações vêm de outros elementos.

### Bloco Diagrama (arquitetura desenhada a partir de texto)

- **ID:** `bloco-diagrama` · **Dono:** `src/features/canvas/components/DiagramNode.tsx`
- **Persistência:** canvas salvo (canvas_nodes.data_json: text, filePath, fileLabel, fileName, label, frameColor); a exportação leva o texto e deixa o arquivo ligado para trás; pasta canvas-files do app: diagrama-<id do bloco>.md, criado ao pedir a um agente; memória do renderer: o último desenho certo de cada bloco (useDiagrama), até fechar o app
- **IPC:** `canvas:save`, `canvas:delete`, `text-file:pick`, `text-file:read`, `text-file:write`, `text-file:watch`, `canvas-file:read`, `canvas-file:write`, `canvas-file:resolve`, `canvas-file:watch`, `pty:write`
- **Depende de:** `useDiagrama (worker com os leitores e o ELK)`, `useFileNodeDocument`, `BlocoDestacavel`, `sendPromptToAgent (CanvasView)`, `onDataChange (updateNodeData, CanvasView)`
- **Sobreposição:** Bloco do React Flow, sem z próprio: fica abaixo de toda superfície fixa (topbar e statusbar 18, dock e painéis 20/30, sidebar 26, menus 50+). O cartão é overflow-hidden, então nada que nasce dentro dele passa das bordas. Padrão 760×560, mínimo 360×280. O menu do agente é absolute z-10 dentro do corpo e rola por dentro num bloco baixo.
- **Testes:** `src/features/canvas/components/DiagramNode.test.tsx`, `src/features/canvas/diagrama/processar.test.ts`, `src/features/canvas/diagrama/layout.test.ts`, `src/features/canvas/diagrama/leitores/leitores.test.ts`, `electron/services/canvas-transfer.test.cjs`, `electron/services/storage/canvas-repository.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | O texto (DSL, ASCII ou JSON) vira o desenho com posição automática; o texto abre ao lado (embaixo, em bloco estreito) e o desenho se refaz 250 ms depois da última tecla. Ligado a um arquivo, acompanha cada gravação e guarda a última cópia em data.text. |
| loading | "Desenhando…" só no primeiro desenho do bloco; depois, o desenho anterior fica na tela enquanto o novo é calculado no worker. |
| empty | Sem texto: explica o que o bloco faz e oferece Pedir a um agente, Abrir arquivo e Escrever. |
| error | Texto com erro: a linha e o conserto no editor, e o último desenho certo com a faixa "Erro na linha N". Mais de 200 mil letras, 300 caixas ou 600 ligações, ou 20 s de cálculo: aviso com o limite. Arquivo ilegível: o motivo em role="alert", a última cópia desenhada e o editor só leitura. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `'blocos.diagrama.fecharTexto'` (button) | clique | Abre ou fecha o texto ao lado do desenho (estado local, não persiste). | Sem falha própria. | — |
| `aria-label={t('blocos.diagrama.ligar')}` (button) | clique | text-file:pick: o arquivo escolhido vira a fonte do desenho (data.filePath) e passa a ser observado. | Falha do seletor aparece numa faixa do bloco; cancelar não muda nada. Arquivo fora dos projetos registrados precisa ser escolhido de novo ao reabrir o app. | — |
| `title={t('blocos.diagrama.pedirDica')}` (button) | clique | Abre o menu com os terminais do canvas e Copiar o pedido; fecha com Esc ou clique fora. | Sem agente aberto, o menu diz isso e deixa só a cópia. | — |
| `aria-label={t('blocos.diagrama.soltar')}` (button) | clique | Desliga o bloco do arquivo e fica com o texto atual em data.text. (desabilitado: Só existe com um arquivo ligado.) | Sem falha própria; a gravação do bloco é a do canvas. | — |
| `onClick={() => void pedir(agente)}` (button) | clique | Cria o arquivo do bloco se ele não tiver um (canvas-file:write) e envia ao terminal, com Enter, o pedido com o caminho e o guia do formato. | Arquivo que não pôde ser criado ou texto que não chegou ao PTY aparecem numa faixa do bloco. | — |
| `onClick={() => void pedir()}` (button) | clique | Cria o arquivo do bloco se preciso e copia o mesmo pedido para a área de transferência. | Cópia recusada aparece numa faixa do bloco, sem dizer que copiou. | — |
| `blocos.diagrama.erroLinha` (button) | clique | Abre o texto, com a linha do erro marcada. | Sem falha própria. | — |
| `onClick={() => setMenuAberto(true)}` (button) | clique | Bloco vazio: o mesmo menu Pedir a um agente do cabeçalho. | A mesma do cabeçalho. | — |
| `<FolderOpen size={13} aria-hidden /> {t('blocos.diagrama.abrirArquivo')}` (button) | clique | Bloco vazio: o mesmo que Ligar a um arquivo. | A mesma do cabeçalho. | — |
| `<Code2 size={13} aria-hidden /> {t('blocos.diagrama.escrever')}` (button) | clique | Bloco vazio: começa com um exemplo pequeno e abre o texto. | Sem falha própria; a gravação do bloco é a do canvas. | — |
| `<Code2 size={13} aria-hidden /> {t('blocos.diagrama.abrirTexto')}` (button) | clique | Texto que já abriu com erro, sem desenho: mostra o texto e a lista de erros. | Sem falha própria. | — |

### Bloco que está em outra janela

- **ID:** `bloco-em-outra-janela` · **Dono:** `src/features/canvas/components/BlocoDestacavel.tsx`
- **Persistência:** localStorage felixo.canvas.superficies-destacadas; processo principal: settings window.aux.<id>.state
- **IPC:** `aux-window:focus`, `aux-window:set-on-top`, `aux-window:capabilities`, `aux-window:show-main`, `aux-window:dock-hint`
- **Depende de:** `SuperficieDestacavel`, `superficies`, `multijanela`, `BarraDestacada`
- **Sobreposição:** Ocupa o miolo do cartão; o cabeçalho vai junto para a janela, então o marcador também serve de alça de arrasto
- **Testes:** `src/features/shared/janelas/superficies.test.tsx`, `electron/windows/aux-windows.test.cjs`, `src/features/shared/janelas/AlvoDeEncaixe.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | No cartão do bloco destacado: "Este bloco está em outra janela", "Ver a janela" e "Trazer de volta"; o conteúdo vivo está na janela própria, com a barra "Voltar ao canvas" e "Manter por cima"; no Windows, arrastar a janela destacada mostra um alvo no alto da principal (AlvoDeEncaixe) e soltar ali devolve o conteúdo, como o X |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `t('blocos.destacado.verJanela')` (button) | clique | Traz a janela do bloco para a frente (aux-window:focus) | sem falha própria | — |
| `t('blocos.destacado.trazer')` (button) | clique | Devolve o conteúdo ao cartão e fecha a janela; a Página Web pergunta antes, porque recarrega | sem falha própria | — |

### Cabeçalho do bloco (arrasto, nome e remover)

- **ID:** `cabecalho-do-bloco` · **Dono:** `src/features/canvas/components/NodeHeader.tsx`
- **Persistência:** canvas salvo (data.label a cada tecla; posição gravada 400 ms depois do arrasto)
- **IPC:** `canvas:save`, `canvas:delete`, `canvas:delete-edge`, `pty:kill`, `pty:write`, `files:remove-generated-image`
- **Depende de:** `NODE_DRAG_HANDLE_CLASS (dragHandle do React Flow)`, `onTitleChange / onTitleCommit / onRemove de cada bloco`, `releaseRemovedCanvasNodes (canvas-node-removal)`
- **Sobreposição:** Dentro do cartão de cada bloco, sem z próprio. A área de ações é nodrag; o nome é um input nodrag. Pode ficar sob a dock de terminais e sob a sidebar/rail quando o bloco encosta nelas.
- **Testes:** `scripts/canvas-smoke.cjs` → `checarInteracoes`, `scripts/canvas-smoke.cjs` → `checarNomeERemoverNoCabecalho`, `src/features/canvas/services/canvas-node-removal.test.ts`, `src/features/canvas/services/canvas-removal-guard.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Barra de arrasto (canvas-node-drag) com grip, ícone, nome editável ("Nome do bloco") ou título fixo, ações do bloco e o X. |
| empty | Nome vazio mostra o placeholder do tipo (Terminal, Nota, Desenho, Página Web…). |
| disabled | Canvas travado: o grip não arrasta (nodesDraggable falso) e o X fica desabilitado, com "Destrave o canvas para remover". |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={t('blocos.cabecalho.abrirJanela')}` (button) | clique | Leva o miolo do bloco (nota, arquivo ou Página Web) para uma janela própria; só aparece nesses blocos | Janela recusada pelo sistema: o conteúdo volta e a barra de status avisa | — |
| `'blocos.cabecalho.removerNo'` (button) | clique | onRemove do bloco: deleteElements → onNodesChange tira o bloco e as arestas dele, chama canvas:delete e canvas:delete-edge e apaga o arquivo temporário do disco; o PTY do terminal é encerrado nesse onNodesChange, depois do onBeforeDelete: com a trava ligada nada sai, e terminal com processo vivo ou arquivo temporário pede confirmação. (desabilitado: canvas travado (title "Destrave o canvas para remover"); some quando o bloco não passa onRemove.) | Bloco comum sai sem confirmação e não há desfazer; falha de canvas:delete ou canvas:delete-edge aparece na barra de status (o bloco pode voltar no próximo início). | `scripts/canvas-smoke.cjs` → `checarNomeERemoverNoCabecalho` |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Renomear um terminal (onTitleCommit) digita no agente "A partir de agora, seu nome neste canvas é …" já submetido com Enter. | baixo | `3eb91f95-497e-8126-8750-d9834c65f306` |
| A dock de terminais recolhidos intercepta cliques em grip, nome e X dos blocos embaixo dela em telas < 768 px, mesmo vazia. | médio | `3e691f95-497e-810e-a39b-f26d90a38c8e` |

### Abrir no VS Code (cartão do agente, bloco de arquivo e painel Projetos)

- **ID:** `abrir-no-vs-code` · **Dono:** `src/features/canvas/components/OpenInVsCodeButton.tsx`
- **Persistência:** nenhuma
- **IPC:** `text-file:open-in-vscode`, `text-file:ide-window`
- **Depende de:** `electron/services/vscode-bridge.cjs`, `text-file-access.authorize`, `NoticeStackItem`
- **Sobreposição:** O botão é nodrag, dentro do cabeçalho; o aviso de falha sai na pilha única de baixo (felixo-notice-stack).
- **Testes:** `src/features/canvas/components/OpenInVsCodeButton.test.tsx`, `electron/services/vscode-bridge.test.cjs`, `electron/services/text-file-ipc-handlers.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Botão de ícone na linha de contexto do cartão do agente com pasta, ao lado do repositório (abre a pasta), no cabeçalho do bloco de arquivo de texto de fora do app (abre o arquivo na linha do cursor) e nas linhas do painel Projetos. No agente que abriu com a ponte (--ide), o cartão mostra também o selo "VS Code aberto" ou "VS Code fechado" (data-terminal-vscode), conferido ao montar e quando a janela do app volta ao foco. |
| error | VS Code não instalado, caminho fora dos projetos registrados ou falha ao iniciar o editor: aviso role="alert" na pilha de baixo, por 8 s. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `<SquareCode size={size} />` (button) | clique | text-file:open-in-vscode: o main autoriza o caminho como no bloco de arquivo, acha o VS Code pelo caminho de instalação (nunca o code do PATH) e o abre com --reuse-window --goto <arquivo>:<linha>, ou com a pasta. | Sem VS Code, fora dos projetos ou sem conseguir iniciar o editor: o aviso diz o motivo e nada é aberto. | `src/features/canvas/components/OpenInVsCodeButton.test.tsx` |

### Superfície Excalidraw (wrapper do editor)

- **ID:** `excalidraw-canvas` · **Dono:** `src/features/canvas/components/ExcalidrawCanvas.tsx`
- **Persistência:** nenhuma própria: o ExcalidrawDrawingNode grava data.scene
- **IPC:** nenhum
- **Depende de:** `@excalidraw/excalidraw (lazy)`, `onSceneChange (ExcalidrawDrawingNode)`
- **Sobreposição:** Dentro do bloco Excalidraw (nodrag nowheel nopan, h-full); os menus do editor ficam presos ao cartão, e o mínimo do bloco (460×340) é o que faz o menu "More tools" caber.
- **Testes:** `scripts/canvas-smoke-sobreposicoes.cjs` → `checarPopoverDoExcalidrawEmBlocoPequeno`, `scripts/renderer-csp.test.cjs`, `scripts/excalidraw-embeds.test.cjs`, `electron/services/embed-frame-headers.test.cjs`, `src/features/canvas/components/ExcalidrawCanvas.test.tsx`, `src/features/canvas/services/excalidraw-embeds.test.ts`, `scripts/excalidraw-fonts.test.cjs`, `scripts/excalidraw-texts.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Editor Excalidraw com a cena inicial; cada onChange entrega elements + viewBackgroundColor ao bloco. |
| empty | Cena inicial nula: elementos vazios e fundo #ffffff. |
| denied | Link fora dos 14 domínios do Excalidraw (ou http) é recusado pelo validateEmbeddable (isExcalidrawEmbedLink); o link recusado mostra aviso em português (trocado no build por scripts/excalidraw-texts.cjs); o link aceito vira frame limitado pelo frame-src da CSP. Reddit e Gist montam em IsolatedEmbedFrame (sandbox sem allow-same-origin); post do X, link.excalidraw.com/l/ e endereço antigo do val.town viram cartão com "Abrir no navegador" (ficariam em branco). |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| O export embute a face inteira da fonte: o worker de subset quebra no build (document is not defined) e, na thread principal, a CSP recusa o WASM do subset (script-src eval, "Skipped glyph subsetting"). | baixo | `41a91f95-497e-8182-b7f6-eeaf764195c5` |

### Desenho do bloco Diagrama (SVG)

- **ID:** `diagrama-desenho` · **Dono:** `src/features/canvas/components/diagrama/DiagramaDesenho.tsx`
- **Persistência:** nenhuma: zoom e destaque são locais
- **IPC:** nenhum
- **Depende de:** `posições do layout (diagrama/layout.ts, ELK)`, `FRAME_COLOR_SWATCHES (frame-colors)`
- **Sobreposição:** Dentro do bloco Diagrama. Inteiro, a roda e o arrasto passam ao canvas; maior que o bloco, vira nodrag nowheel nopan com o bloco selecionado ou na mesa, com o zoom escolhido ou em janela própria. Num bloco estreito a legenda esconde os itens que não cabem.
- **Testes:** `src/features/canvas/components/diagrama/DiagramaDesenho.test.tsx`, `src/features/canvas/components/DiagramNode.test.tsx`, `src/features/canvas/diagrama/layout.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Grupos, caixas, setas e rótulos num SVG. Cabe inteiro no bloco quando o nome das caixas fica com 11 px ou mais; senão, nasce ampliado até esse tamanho, a partir do começo do fluxo. Título e contagem em cima, zoom e legenda dos tipos embaixo. Com uma caixa clicada, as setas que não passam por ela ficam apagadas; clicar de novo desfaz. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-pressed={foco === no.id}` (button) | clique | Destaca as ligações da caixa (estado local). | Sem falha própria. | — |
| `aria-label={t('blocos.diagrama.diminuirRotulo')}` (button) | clique | Divide o zoom do desenho por 1,5, até o desenho inteiro. A partir daqui o zoom é o escolhido e não segue mais o tamanho do bloco. (desabilitado: Desenho inteiro.) | Sem falha própria. | — |
| `aria-label={t('blocos.diagrama.aumentarRotulo')}` (button) | clique | Multiplica o zoom por 1,5 (até 6×) mantendo o centro; a partir daqui a roda e o arrasto andam no desenho, não no canvas. (desabilitado: Zoom máximo.) | Sem falha própria. | — |
| `aria-label={t('blocos.diagrama.inteiro')}` (button) | clique | Volta ao desenho inteiro no bloco. (desabilitado: Desenho inteiro.) | Sem falha própria. | — |

### Texto do bloco Diagrama

- **ID:** `diagrama-editor` · **Dono:** `src/features/canvas/components/diagrama/DiagramaEditor.tsx`
- **Persistência:** nenhuma própria: o DiagramNode grava data.text e o arquivo ligado
- **IPC:** nenhum
- **Depende de:** `erros dos leitores (diagrama/leitores)`
- **Sobreposição:** Dentro do bloco Diagrama (nodrag nowheel nopan): ao lado do desenho, ou embaixo dele em bloco com menos de 576 px.
- **Testes:** `src/features/canvas/components/DiagramNode.test.tsx`, `src/features/canvas/diagrama/leitores/leitores.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Texto com as linhas numeradas e "Tudo certo" embaixo. |
| error | Um item por erro (até 50), com a linha e o conserto; o número da linha fica marcado. |
| disabled | Só leitura quando o arquivo ligado não pôde ser lido. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `title={erro.linha ? t('blocos.diagrama.irLinha') : undefined}` (button) | clique | Leva o cursor à linha do erro e a seleciona. | Erro do texto inteiro (linha 0) não move o cursor. | — |

### Aviso de falha de carregamento do bloco (Tarefas Notion e Excalidraw)

- **ID:** `bloco-erro-de-carregamento` · **Dono:** `src/features/canvas/components/BlockErrorBoundary.tsx`
- **Persistência:** nenhuma
- **IPC:** nenhum
- **Depende de:** `lazyRecarregavel (lazy-recarregavel.ts)`, `React error boundary (getDerivedStateFromError)`
- **Sobreposição:** Ocupa o corpo do bloco (h-full, nodrag nowheel nopan); o cabeçalho com remover e o redimensionar seguem fora do aviso.
- **Testes:** `src/features/canvas/components/block-load-failures.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Sem falha, entrega o conteúdo do bloco sem desenhar nada próprio. |
| error | O chunk preguiçoso falhou ao baixar ou o render lançou: o bloco mostra "Não foi possível carregar <o bloco>." e "O resto do canvas segue funcionando.", com o botão Tentar de novo. O console recebe só o nome do bloco e o tipo do erro. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={this.tentarDeNovo}` (button) | clique | Renova o React.lazy do bloco (lazyRecarregavel: o lazy guarda a rejeição para sempre, então o mesmo componente lançaria de novo), limpa o erro e renderiza o filho outra vez, que importa o chunk de novo. | Se o chunk continua indisponível o aviso volta; nada derruba o canvas. | `src/features/canvas/components/block-load-failures.test.ts` |

### Selo de MCP do bloco do agente

- **ID:** `terminal-selo-mcp` · **Dono:** `src/features/canvas/components/McpSaudeBadge.tsx`
- **Persistência:** nenhuma
- **IPC:** `mcp:health`, `mcp:health-changed`
- **Depende de:** `useMcpSaude`, `mcp-saude`, `settings-events`
- **Sobreposição:** Na linha de contexto do bloco, sem camada própria
- **Testes:** `src/features/canvas/services/mcp-saude.test.ts`

| Estado | Quando |
| --- | --- |
| normal | "MCP 3/4" sob o título do bloco: dos MCPs do cadastro que o agente recebe, quantos estão prontos. No Claude e no Codex vale o estado da conta do bloco, depois da consulta. |
| empty | Sem selo em terminal comum, sem MCP entregue ou sem nenhum testado. |
| error | "! MCP 3/4" em vermelho com algum em falha, ou em amarelo pedindo login. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `data-terminal-mcp={resumo.nivel}` (button) | clique | Abre Configurações em Integrações; a dica e o nome acessível listam cada MCP com o estado e o motivo. | Sem falha própria. | `src/features/canvas/services/mcp-saude.test.ts` |

### Selo do Storybook no bloco do agente

- **ID:** `terminal-selo-storybook` · **Dono:** `src/features/canvas/components/StorybookBadge.tsx`
- **Persistência:** nenhuma
- **IPC:** `mcp:storybook`
- **Depende de:** `run-file-command`
- **Sobreposição:** Na linha de contexto do bloco, sem camada própria
- **Testes:** `src/features/canvas/components/StorybookBadge.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | "Storybook fechado" (projeto com o addon), "! Storybook: porta ocupada" (outro projeto ou programa na porta) ou "Ligar Storybook" (projeto sem o addon). Conferido a cada 10 segundos. |
| empty | Sem selo em terminal comum, fora de projeto com Storybook ou com o Storybook dele no ar. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `data-terminal-storybook={situacao.estado}` (button) | clique | Pergunta antes e abre um terminal comum com "npm run storybook" ou "npx storybook add @storybook/addon-mcp" na pasta do projeto. | O erro do comando fica no terminal aberto. | `src/features/canvas/components/StorybookBadge.test.tsx` |

### Faixa da worktree (agente isolado)

- **ID:** `terminal-faixa-da-worktree` · **Dono:** `src/features/canvas/components/TerminalWorktreeStrip.tsx`
- **Persistência:** canvas salvo (data.worktree: repositório, pasta, branch e origem); worktreeRemoved é lido do disco e nunca gravado
- **IPC:** `git:worktree-status`, `git:worktree-diff`, `git:worktree-merge`, `git:worktree-remove`, `pty:kill`
- **Depende de:** `git-worktree-service (processo principal)`, `GitDiffView`
- **Sobreposição:** Uma linha dentro do cartão do terminal (overflow-hidden); o diálogo é um <dialog> modal na camada de topo do navegador, acima de tudo.
- **Testes:** `src/features/canvas/components/TerminalWorktreeStrip.test.tsx`, `electron/services/git-worktree-service.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Só no bloco isolado numa worktree (data.worktree com a mesma pasta do cwd): branch, "N por commitar · M commits à frente" ou "sem mudança" (relido a cada 10 s com a janela visível e quando a atividade do agente muda) e os três botões. |
| loading | "lendo…" até a primeira resposta; bloco restaurado só sobe depois de saber se a pasta existe. |
| empty | "sem mudança". |
| error | Recusa ou falha do git na própria faixa em role="alert" (ex.: a branch de origem andou e pede merge no terminal). |
| success | "Juntado em <branch>." em role="status". |
| disabled | Botões desabilitados enquanto uma ação roda; com a pasta removida, a faixa diz "worktree removida" e os botões somem (a faixa de retomada oferece voltar ao repositório). |
| denied | Descartar pede confirmação; com alteração por commitar ou commit que só existe na branch, pede outra; com terminal aberto na pasta, o processo principal recusa até ele ser encerrado. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Ver diferenças da worktree"` (button) | clique | git:worktree-diff: abre um diálogo modal com o diff da worktree desde o ponto em que saiu da branch de origem (commits e alterações) e a lista de arquivos novos. | Falha do git aparece na faixa; diff maior que 300 mil caracteres é cortado com aviso. | — |
| `onClick={merge}` (button) | clique | Confirma e chama git:worktree-merge: git merge --ff-only na pasta que está com a branch de origem. | Sem commit novo, origem que andou ou nenhuma pasta na branch de origem: recusa com o motivo, sem mexer em nada. | `src/features/canvas/components/TerminalWorktreeStrip.test.tsx` |
| `aria-label="Descartar worktree"` (button) | clique | Confirma e chama git:worktree-remove: apaga a pasta e a branch felixo/…; sujo ou com commit só ali pede outra confirmação; com o terminal deste bloco aberto, oferece encerrar (pty:kill) antes. | Outro terminal aberto na pasta: recusa. Falha do git aparece na faixa. | `src/features/canvas/components/TerminalWorktreeStrip.test.tsx` |
| `onClick={() => setDiff(null)}` (button) | clique | Fechar: fecha o diálogo de diferenças (Esc também). | Sem falha própria. | — |

### Faixa de scripts do bloco Página Web

- **ID:** `faixa-scripts-da-pagina-web` · **Dono:** `src/features/canvas/components/WebpageScriptsStrip.tsx`
- **Persistência:** nenhuma: o processo principal lembra só o documento atual de cada bloco
- **IPC:** `userscripts:ran-in`, `userscripts:ran`
- **Depende de:** `openSettings (settings-events)`
- **Sobreposição:** Faixa dentro do cartão do bloco, entre a barra de endereço e a página; empurra o webview.
- **Testes:** `src/features/canvas/components/WebpageScriptsStrip.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | role="status": "N scripts nesta página: nomes" (cortado, inteiro no title), com "(não rodou)" no que falhou ao injetar. |
| empty | Sem script na página atual a faixa não existe. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={t('blocos.scripts.gerenciarRotulo')}` (button) | clique | Abre Configurações no tópico Navegador, na seção Scripts de usuário. | sem falha própria | — |

## Arestas e grupos

### Conexões entre blocos (arestas)

- **ID:** `arestas-conexoes` · **Dono:** `src/features/canvas/services/edge-handle-routing.ts`
- **Persistência:** SQLite canvas_edges (id, source, target) via canvas:save-edge e canvas:delete-edge; handles: nenhuma (recalculados a cada render)
- **IPC:** `canvas:list-edges`, `canvas:save-edge`, `canvas:delete-edge`
- **Depende de:** `useEdgesState`, `edgeHandlesBetween / nearestSides (node-geometry)`, `onConnect / onEdgesChange / edgesWithHandles (CanvasView)`, `saveCanvasEdge / deleteCanvasEdge (canvas-storage)`
- **Sobreposição:** SVG de arestas do React Flow, abaixo dos blocos; sem z próprio. Terminal e arquivo têm source e target sobrepostos em cada lado; os outros blocos, um handle de entrada à esquerda e um de saída à direita.
- **Testes:** `src/features/canvas/services/edge-handle-routing.test.ts`, `src/features/canvas/services/canvas-selection.test.ts`, `src/features/canvas/services/canvas-storage.test.ts`, `electron/services/storage/canvas-repository.test.cjs`, `electron/services/canvas-ipc-handlers.test.cjs`, `scripts/canvas-smoke.cjs` → `checarInteracoes`, `scripts/canvas-smoke.cjs` → `checarRemoverAresta`, `scripts/canvas-smoke.cjs` → `prepararFixture`, `scripts/canvas-smoke.cjs` → `checarReloadSemDuplicacao`

| Estado | Quando |
| --- | --- |
| normal | Aresta desenhada pelos handles dos lados que se encaram (edgeHandlesBetween + nearestSides), recalculada a cada render; blocos sem handle lateral usam o handle único (null). |
| error | Aresta com ponta inexistente volta sem handles e o React Flow não a desenha; pedir handle com id a bloco que não tem faria a aresta sumir da tela (por isso SIDE_HANDLE_NODE_TYPES). |
| pending | Antes de canvas:list-edges responder (edgesHydrated falso) os terminais seguram o texto inicial. |
| success | Classe felixo-edge-route-active por 900 ms depois de uma entrega real ao PTY pela conexão (só nas criadas por arrasto: onConnect → markRouteDelivered). |
| disabled | Canvas travado: nodesConnectable falso, arrastar de um handle não conecta. |

Sem controle próprio: as ações vêm de outros elementos.

### Ligação arquivo ↔ terminal (contexto do agente)

- **ID:** `ligacao-arquivo-terminal` · **Dono:** `src/features/canvas/services/canvas-connection-index.ts`
- **Persistência:** derivada das arestas (canvas_edges); nada próprio
- **IPC:** `canvas-file:resolve`, `pty:write`
- **Depende de:** `createCanvasConnectionIndex`, `announceFileToTerminal / announceFileNodeToTerminalNode / requestRepoDiagnosis (file-terminal-links)`, `announceAgentCollaboration`, `isTerminalInitialTextReady`
- **Sobreposição:** Sem superfície própria: aparece como aresta (ver Conexões entre blocos) e como a lista "Agentes ligados" do bloco Arquivo.
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/canvas/services/canvas-connection-index.test.ts`, `src/features/canvas/services/canvas-connection-performance.test.ts`, `src/features/canvas/services/agent-collaboration-links.test.ts`, `src/features/canvas/terminal/prompt-origins-e2e.test.ts`, `src/features/canvas/terminal/canvas-context-e2e.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Aresta entre arquivo e terminal em qualquer direção: o terminal entra em "Agentes ligados" do arquivo e o .md da pasta do app entra no texto inicial do agente (getConnectedCanvasFileNames). |
| empty | Arquivo sem terminal: "Nenhum agente ligado ainda." e o diagnóstico devolve no-terminal. |
| pending | Terminal com arquivos ligados espera canvas-file:resolve de todos (isTerminalInitialTextReady) antes do primeiro spawn. |
| success | Ao ligar (arrasto ou "Ligar agente"), o agente recebe o aviso do arquivo digitado com Enter (announceFileToTerminal / announceFileNodeToTerminalNode); terminal ↔ terminal declara colaboração recíproca. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| O aviso de ligação de .md sai submetido (autoSubmit: true), enquanto os painéis de prompt só digitam. | baixo | `3eb91f95-497e-8126-8750-d9834c65f306` |

### Grupo: blocos filhos e encaixe

- **ID:** `grupo-blocos-filhos` · **Dono:** `src/features/canvas/components/CanvasView.tsx`
- **Persistência:** SQLite canvas_nodes.parent_id do filho (toPersistedNode grava, toFlowNode restaura com extent "parent")
- **IPC:** `canvas:save`, `canvas:delete`
- **Depende de:** `onNodeDragStop (CanvasView)`, `isInside (node-geometry)`, `ungroupNode (CanvasView) / detachFromGroup (node-geometry)`, `orderedNodes (grupos antes dos filhos)`, `toPersistedNode / toFlowNode (useCanvasPersistence)`, `getElementsToRemove do @xyflow/system (remoção em cascata)`
- **Sobreposição:** Grupos renderizam primeiro e ficam sob os filhos. Só a ponta superior esquerda conta no encaixe: um bloco maior que o grupo vira filho e fica preso aos limites dele.
- **Testes:** `electron/services/storage/canvas-repository.test.cjs`, `src/features/canvas/services/node-geometry.test.ts`, `scripts/canvas-smoke.cjs` → `checarOclusaoDoFixture`, `scripts/canvas-smoke.cjs` → `checarEncaixeNoGrupo`, `scripts/canvas-smoke.cjs` → `checarTirarDoGrupo`

| Estado | Quando |
| --- | --- |
| normal | Bloco solto cuja ponta superior esquerda cai dentro de um grupo ao fim do arrasto vira filho (parentId + extent "parent", posição relativa) e passa a se mover com o grupo. |
| empty | Grupo sem filhos. |
| disabled | Arrastar não tira o filho do grupo (extent "parent" e onNodeDragStop ignora quem tem parentId): a saída é "Tirar do grupo" no menu de clique direito do bloco, que o mantém no mesmo ponto da tela; grupo não entra em outro grupo; canvas travado não arrasta nem tira do grupo. |

Sem controle próprio: as ações vêm de outros elementos.

## Terminal e processo

### Gaveta do terminal

- **ID:** `terminal-drawer` · **Dono:** `src/features/canvas/components/TerminalDrawer.tsx`
- **Persistência:** localStorage felixo:terminal-drawer-pinned; localStorage felixo:terminal-drawer-collapsed; localStorage felixo:terminal-drawer-width (gravado ao soltar o arrasto, setas ou Home); processo principal: PTY vivo (fechar ou recolher não encerra); canvas salvo (dados do nó): resumeChoice, resumeFailure e sessionStartedAt gravados pelas ações; canvas salvo (dados do nó): readingMode, gravado pelas abas Terminal \| Leitura; processo principal: arquivo em disco da saída do PTY (userData/pty-output, 14 dias), lido pelo Histórico arquivado
- **IPC:** `pty:spawn`, `pty:kill`, `pty:resize`, `pty:archive-read`
- **Depende de:** `TerminalSessionProvider`, `useTerminalSessions`, `useSessionSnapshot`, `useCanvasSurfaces`, `useExitAnimation`, `terminal-drawer-pin`, `attachTerminalFitLifecycle`, `visibleTerminalResumeBanner`, `resolveOpenEditorFile`, `CanvasView.relaunchTerminal`, `CanvasView.handleResumeAction`, `TerminalArchivePanel (lazy)`
- **Sobreposição:** Coluna encostada à direita, relative z-20 (focus-within z-30), altura total; a largura (mínimo 440, recolhida 44) é negociada com o painel e o inspector por splitHorizontalSpace, então empurra o canvas em vez de cobri-lo (maximizada ou em tela cheia, z 35, cobre; o painel de ferramenta sobe para z 36, por cima dela). Fica abaixo do cartão de pedido de página e dos toasts (z 50) e dos modais (z 60); clicar numa camada flutuante (data-felixo-floating-layer) não conta como clique fora.
- **Testes:** `src/features/canvas/components/terminal-drawer-pin.test.ts`, `src/features/canvas/components/terminal-drawer-panes.test.ts`, `src/features/canvas/components/terminal-fit-lifecycle.test.ts`, `src/features/canvas/components/terminal-open-file.test.ts`, `src/features/canvas/services/canvas-surfaces.test.ts`, `src/features/shared/focus/floating-layer.test.ts`, `scripts/canvas-smoke.cjs` → `checarInteracoes`, `scripts/canvas-smoke.cjs` → `checarElementosAbertosEmViewportsCriticos`, `scripts/canvas-smoke-prompts.cjs` → `criarSessaoDePrompts`, `scripts/canvas-smoke-links.cjs` → `criarSessaoDeLinks`, `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia`, `scripts/canvas-smoke-gaveta.cjs` → `criarSessaoDaGaveta`, `src/features/canvas/components/TerminalDrawer.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | É a mesa de trabalho. De 1 a 8 painéis (MAX_DRAWER_PANES): o xterm vivo de um agente (attach + fit por contêiner, PTY de pé), outro bloco do canvas ou um painel vazio (ver mesa-painel), arranjados num mosaico (terminal-mosaic.ts, modelo i3/bspwm): uma árvore de divisões cujas folhas são os painéis, desenhada em porcentagem e cobrindo a área inteira sem célula vazia. Entre dois painéis, uma divisória role="separator" ("Redimensionar entre X e Y") arrasta a proporção (rascunho local, gravado ao soltar), aceita setas (5%, Shift 15%) e Home, e dois cliques dividem ao meio; nenhum painel fica abaixo de MOSAIC_MIN_PANE (240×120), contando as divisões de dentro de cada lado (quando a área já não comporta todos, o piso vale por lado). Arrastar o cabeçalho de um painel até a borda de outro (faixa de 25%) divide aquele painel e põe o arrastado naquele lado (moveMosaicPane, ação move, o arrastado fica em foco); a gaveta desenha a metade de destino (data-felixo-pane-drop, "Dividir: à esquerda" etc.). Nos 16 px junto à borda da própria gaveta, o arrastado ganha uma coluna ou linha de fora a fora (move sem destino) e a prévia mostra o retângulo exato ("Gaveta inteira: embaixo" etc.). No meio, troca os dois ("Trocar de lugar"); empilhados ou com zoom, só a troca. Com 2 ou mais, a gaveta ganha uma barra própria (contagem de agentes, Maximizar, menu "⋯" com os arranjos colunas, linhas e grade, Fechar) e o painel em foco leva destaque e recebe o teclado, Prompts, Skills e ditado. Se algum painel ficaria abaixo de 240 px de largura, empilham e a barra avisa "empilhados: maximize para lado a lado". Cada cabeçalho mostra o nome, o estado do agente (ponto colorido e nome por extenso, que diz o motivo do bloqueio; "copiado" por 1,5 s depois de copiar), o assunto da conversa na sobra (trunca) e no máximo quatro controles: dividir, Maximizar (só no painel único), o menu "⋯" (HeaderMenu, grupos Janela, Sessão e Visualização) e Fechar; a mais, só o que pede atenção: Trazer o terminal de volta e Voltar do zoom. Abaixo de 22rem o nome do estado fica só na dica e no leitor de tela, e o ponto continua. Os atalhos e gestos ficam à vista nos menus "⋯" (no do painel: links, Ctrl/⌘+A, Shift+Enter, Ctrl/⌘+C e Ctrl/⌘+V; no da gaveta dividida: arrastar o cabeçalho e Alt+Shift+setas) e nas dicas do Fechar (Esc) e das bordas de redimensionar (setas e Home). |
| loading | Sem snapshot ou com activity "starting": "iniciando…" no cabeçalho e ponto amarelo no trilho recolhido. |
| empty | Passar responsabilidade sem histórico ("Este terminal ainda não tem histórico para transferir.") ou prévia sem nano/vim ("Não achei nenhum arquivo aberto com nano/vim neste terminal.") em faixa vermelha. |
| error | snapshot.message (spawn recusado, "encerrou sem produzir saída", ponte PTY ausente) em faixa vermelha; contextWarning e aviso de scrollback em faixa amarela (inclusive o corte da retomada: o reanexo trouxe só a cauda do replay e o começo está no Histórico arquivado). |
| pending | Retomada pendente sem processo (awaitingResumeChoice): rótulo "aguardando escolha" e a faixa de retomada com as saídas. |
| disabled | Recolhida (trilho de 44 px, COLLAPSED_WIDTH): só Expandir e Fechar; o xterm fica invisível e aria-hidden, o PTY continua rodando. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `label="Recolher terminal"` (menu) | menu "⋯", grupo Janela | Recolhe a gaveta para o trilho de 44 px, grava localStorage felixo:terminal-drawer-collapsed ("1"/"0") e sai do maximizado; o foco vai ao botão Expandir do trilho. | Sem falha própria: o PTY não é tocado. setItem sem try/catch: storage bloqueado lançaria dentro do updater do estado. | — |
| `aria-label="Expandir terminal"` (button) | clique; só com a gaveta recolhida | Volta à largura de antes, grava localStorage felixo:terminal-drawer-collapsed="0", refaz o fit (pty:resize) e devolve o foco ao xterm. | Sem falha própria: o PTY não é tocado. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `id="painel"` (menu) | clique no "⋯" do cabeçalho do painel | Abre o menu com os grupos Janela, Sessão e Visualização. Opção ligada leva ✓ (menuitemcheckbox); a que não vale fica aria-disabled com o motivo escrito ("Já está em outra janela"). No pé, a dica de Ctrl/⌘+clique nos links. (desabilitado: some com a gaveta recolhida) | Sem falha própria. Esc e clique fora fecham só o menu, nunca a gaveta. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `id="gaveta"` (menu) | clique no "⋯" da barra da gaveta; só com 2 ou mais painéis | Abre o menu com os grupos Divisão dos painéis (colunas, linhas, grade; menuitemradio) e Janela (Tela cheia, Fixar, Recolher). (desabilitado: some com a gaveta recolhida) | Sem falha própria. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `data-felixo-drawer-layout` (menu) | menu "⋯" da barra, grupo Divisão dos painéis; só com 2 ou mais painéis | Arranjo pronto (colunas, linhas ou grade) via onLayoutChange → set-layout: refaz a árvore do mosaico com os mesmos agentes (presetMosaic). A grade usa ⌈√n⌉ colunas e a última linha estica os que sobram (3 agentes: dois em cima, um embaixo na largura toda). Repetir o mesmo arranjo desfaz o que foi arrastado. Não é persistido. | Sem falha própria: só muda a árvore; cada painel refaz o fit e o PTY é redimensionado. | `src/features/canvas/components/terminal-drawer-panes.test.ts` |
| `label="Tela cheia"` (menu) | menu "⋯" da barra da gaveta (2 ou mais painéis) ou do painel único, grupo Visualização | Tela cheia: a gaveta vira fixa cobrindo a janela inteira do app (felixo-terminal-drawer--fullscreen), com o mosaico ocupando tudo. Esc fora do terminal sai da tela cheia (o segundo Esc fecha a gaveta). Ligada, o Maximizar dá lugar a "Sair da tela cheia". A largura reportada às outras superfícies não muda. Fica em z 35: painel de ferramenta (z 36), aprovações, avisos e diálogos abrem por cima. | Sem falha própria; não é persistido (reabrir a gaveta volta ao tamanho normal). | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `aria-label="Sair da tela cheia"` (button) | clique; só em tela cheia, no lugar do Maximizar | Volta a gaveta ao tamanho de antes. | Sem falha própria. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `label="Zoom do painel"` (menu) | menu "⋯" do painel, grupo Visualização, ou a tecla de zoom do painel (Alt+Shift+Z de fábrica, trocável em Configurações → Atalhos); só com 2 ou mais painéis | Zoom do painel: o painel em foco ocupa a gaveta inteira e os outros desmontam a tela (o agente segue vivo e o PTY não é redimensionado). | Sem falha própria. Abrir outro agente durante o zoom leva o zoom para o painel que ficou em foco. | `src/features/canvas/components/terminal-drawer-panes.test.ts` |
| `aria-label="Voltar do zoom do painel"` (button) | clique ou a tecla de zoom do painel (Alt+Shift+Z de fábrica); só com o zoom ligado | Restaura o mesmo arranjo do mosaico. | Sem falha própria. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `label="Abrir em outra janela"` (menu) | menu "⋯" do painel, grupo Janela, ou Ctrl/⌘+Shift+O | Abrir o terminal em outra janela: abre a janela auxiliar felixo-aux-t-<sessão> (mesmo renderer) e move o xterm vivo para ela com store.moveTo, sem reiniciar (PID, histórico e digitação seguem). O painel mostra "Este terminal está em outra janela" com o botão "Trazer de volta". Fechar a janela pelo X também devolve o xterm ao painel (pagehide). A janela vive enquanto o agente vive, não enquanto o painel: fechar a gaveta, o zoom de outro painel ou trocar o agente do painel só a deixam sem casa (soltar), e o painel que volta a mostrar o agente a adota (janelaDoTerminal); sem painel, o X ou o Voltar tiram o xterm da janela (store.release). Bloco apagado fecha a janela antes de encerrar a sessão (fecharJanelaDoTerminal). Reiniciar com a janela aberta reencaixa o xterm novo nela, com ou sem painel (subscribeAll). A barra da janela comum (Voltar ao canvas, Manter por cima, aviso de pergunta) é uma raiz React própria da janela. A janela é lembrada: ao fechar e abrir o app (ou recarregar a interface) a gaveta reabre o painel e a janela volta na posição salva, quando o terminal existir. O menu de um link abre na própria janela. (desabilitado: aria-disabled com o motivo quando o terminal já está numa janela) | Janela negada pelo sistema: o terminal fica no painel e a barra de status mostra "Não foi possível abrir a janela do terminal." | `src/features/canvas/components/terminal-detach.test.ts` |
| `label="Picture-in-picture"` (menu) | menu "⋯" do painel, grupo Janela | Abre o terminal numa janela felixo-aux-pip-<sessão>: pequena (520×320, no canto inferior direito na primeira vez), sempre no topo (em todas as áreas de trabalho; no Wayland o sistema não deixa, e o painel mostra o motivo) e visível mesmo com o app na bandeja. Enquanto houver PiP, a principal não é estrangulada em segundo plano (setBackgroundThrottling(false)), porque é ela quem desenha o xterm. Volta igual à janela comum. (desabilitado: aria-disabled com o motivo quando o terminal já está numa janela) | Janela negada pelo sistema: o terminal fica no painel e a barra de status mostra "Não foi possível abrir o picture-in-picture." | `src/features/canvas/components/terminal-detach.test.ts` |
| `aria-label="Trazer o terminal de volta"` (button) | clique no cabeçalho; só com o terminal numa janela própria ou em picture-in-picture | Move o xterm de volta para este painel (store.moveTo) e fecha a janela. | Sem falha própria. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `Trazer de volta` (button) | clique; só com o terminal numa janela própria ou em picture-in-picture | Move o xterm de volta para este painel (store.moveTo) e fecha a janela. Fica no aviso que cobre o encaixe vazio do painel. | Sem falha própria. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `aria-label="Fechar painel"` (button) | clique; só com 2 ou mais painéis | Tira só este painel do arranjo (close-pane): o foco vai ao painel usado mais recentemente. Nunca encerra o agente: o PTY segue e o cartão continua com a prévia. | Sem falha própria. | `src/features/canvas/components/terminal-drawer-panes.test.ts` |
| `Maximizar terminal` (button) | clique | Pede a largura innerWidth − 120 ao coordenador (splitHorizontalSpace decide a final) e marca aria-pressed; tira o recolhido e grava felixo:terminal-drawer-collapsed="0". O maximizado não é persistido. (desabilitado: some com a gaveta recolhida; em tela cheia dá lugar a Sair da tela cheia) | Sem falha própria; a largura final pode sair menor que a pedida quando o painel da esquerda ocupa espaço. | — |
| `label="Reiniciar terminal"` (menu) | menu "⋯" do cabeçalho, grupo Sessão | Com retomada pendente não sobe nada: revela a faixa para o processo atual e foca o primeiro botão dela. Sem pendência, pede window.confirm se o processo está vivo e chama relaunchTerminal do CanvasView (resolveTerminalRelaunch → store.restart → pty:kill + pty:spawn, generation + 1, sessionStartedAt gravado no nó). O contexto de abertura é digitado de novo, sem Enter, também na conversa retomada (menos quando só vai o /resume). (desabilitado: some com a gaveta recolhida; indisponível, com o motivo escrito, enquanto a versão da CLI não chega e o relançamento seria segurado) | Cancelar o confirm não faz nada. Spawn recusado vira activity "error" com a mensagem na faixa vermelha. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `label="Copiar seleção ou tela"` (menu) | menu "⋯" do cabeçalho, grupo Sessão | store.copy(sessionId): copia a seleção do xterm ou, sem seleção, a tela visível, e mostra "copiado" no lugar do estado por 1,5 s. (desabilitado: some com a gaveta recolhida) | Recusa da área de transferência: a barra de status mostra o motivo, sem "copiado" e sem limpar a seleção. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `aria-description={restartUnavailable}` (button) | clique em "Reiniciar" na faixa "Este terminal encerrou.", que aparece no painel com o processo encerrado ou que não subiu, fora do trilho recolhido e sem faixa de retomada | O mesmo caminho do "Reiniciar terminal" do menu, sem confirm (não há processo vivo), e o foco volta ao terminal novo (ou à aba Leitura). O painel não fecha sozinho: o texto final fica à vista. | Spawn recusado vira activity "error" com a mensagem na faixa vermelha, e o aviso continua. Indisponível (aria-disabled, com o motivo na dica) enquanto a versão da CLI não chega. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `label="Histórico arquivado"` (menu) | menu "⋯" do cabeçalho, grupo Sessão | Abre e fecha, por cima do xterm, o Histórico arquivado deste bloco (TerminalArchivePanel, carregado sob demanda): a saída inteira do PTY lida do arquivo em disco (pty:archive-read). O xterm vivo fica por baixo, inert e aria-hidden, do mesmo tamanho; aria-checked marca aberto, e trocar de bloco na gaveta fecha. (desabilitado: some com a gaveta recolhida) | Sem falha própria: erro de leitura aparece no painel. Não toca o processo. | — |
| `label="Ver arquivo renderizado"` (menu) | menu "⋯" do cabeçalho, grupo Visualização | resolveOpenEditorFile acha o arquivo aberto com nano/vim (opções de lançamento ou histórico do shell via getShellHistory) e chama openTextFileNode: cria ou reaproveita o bloco arquivo em visualização ao lado. (desabilitado: some recolhida ou sem onOpenFilePreview) | Sem arquivo detectado: faixa vermelha "Não achei nenhum arquivo aberto com nano/vim neste terminal.". | — |
| `label="Buscar no terminal"` (menu) | menu "⋯" do cabeçalho, grupo Sessão, ou Ctrl+Shift+F (⌘F no macOS) no painel | Abre a barra de busca sobre o xterm deste painel (TerminalSearchBar), tirando a Leitura e o Histórico da frente; a tecla do atalho não chega à CLI. (desabilitado: o terminal está em outra janela; some com a gaveta recolhida) | Sem sessão neste bloco, não faz nada. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `data-canvas-handoff-trigger` (menu) | menu "⋯" do cabeçalho, grupo Sessão | Lê o buffer ativo do xterm (getTranscript: { text, screenOnly }) e abre o HandoffDialog com ele (openHandoffDialog no CanvasView). Com o terminal na tela alternativa (Claude Code), o diálogo lê a conversa do arquivo da sessão (getHandoffTranscript → pty:read-conversation) e a leva no lugar da tela; sem arquivo legível vai só a tela, e o diálogo, o prompt do agente e a troca de conta dizem isso (SCREEN_ONLY_NOTICE). Ao fechar o diálogo, o foco volta ao "⋯" do painel. (desabilitado: some recolhida ou sem onPassResponsibility) | Histórico vazio: faixa vermelha "Este terminal ainda não tem histórico para transferir." e nenhum diálogo. Com o Claude na tela alternativa só a tela vai, e o diálogo avisa. | `scripts/canvas-smoke.cjs` → `checarElementosAbertosEmViewportsCriticos` |
| `label="Fixar terminal"` (menu) | menu "⋯" do cabeçalho, grupo Janela | Alterna fixada e grava localStorage felixo:terminal-drawer-pinned; fixada, o mousedown fora não fecha a gaveta (shouldCloseOnOutsideClick). (desabilitado: some com a gaveta recolhida) | Sem falha própria; desafixada, clicar na sidebar ou num painel fecha a gaveta. | `scripts/canvas-smoke-prompts.cjs` → `criarSessaoDePrompts` |
| `aria-label="Fechar terminal"` (button) | clique, Esc fora do xterm ou mousedown fora da gaveta não fixada e com um painel só (exceto camada flutuante); com 2 ou mais painéis, maximizada ou em tela cheia o clique fora não fecha | Animação de saída (DRAWER_EXIT_MS) e closeExpandedTerminal: a gaveta (todos os painéis) desmonta, reporta largura 0 e o foco volta ao gatilho do bloco; o PTY segue vivo. | Sem falha própria: fechar nunca encerra o processo. | `scripts/canvas-smoke.cjs` → `checarInteracoes` |
| `data-felixo-terminal-tab` (button) | clique, ou seta esquerda/direita na lista de abas | Abas Terminal \| Leitura (WAI-ARIA tabs): grava readingMode no nó (updateNodeData, persistido no canvas) e leva o foco junto — ao xterm no Terminal, ao painel na Leitura. Na Leitura o xterm fica por baixo, do mesmo tamanho, inert e aria-hidden; o PTY não é redimensionado. (desabilitado: some recolhida) | Sem falha própria: trocar de aba não toca o processo. Só aparece com onReadingModeChange e um perfil de leitura. | `scripts/canvas-smoke-leitura.cjs` → `copiarEAbas` |
| `runResumeAction(action.id)` (button) | clique | Botão repetido da faixa (Escolher outra conversa…, Escolher na lista (/resume), Abrir conversa nova, Tentar retomar de novo, Dispensar aviso): handleResumeAction grava terminalResumeActionPatch no nó (resumeChoice ou limpa resumeFailure), espelha a escolha no sessionStorage felixo:canvas-terminal-run e relança por relaunchTerminal; "Dispensar aviso" só limpa a falha; "Escolher outra conversa…" só abre a lista (ResumeSessionPicker) abaixo da faixa, sem relançar. (desabilitado: some recolhida ou sem faixa visível) | As ações que relançam pedem o mesmo confirm do Reiniciar com processo vivo; cancelar não grava nada. | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Reiniciar e os botões da faixa de retomada na gaveta não têm teste de clique; o store falso do smoke A não reproduz a faixa. | médio | `3eb91f95-497e-811b-8eb0-e620c6f37e21` |
| Desafixada, clicar num painel da sidebar (Prompts, Skills) fecha a gaveta antes de o texto chegar ao terminal. | médio | `3eb91f95-497e-814a-8b2c-e471e09f6ff3` |
| Com a gaveta aberta, a barra de status encolhe até 160 px e quebra. | médio | `3e791f95-497e-81bd-8e8c-de6f9e16cec5` |

### Painel da mesa (bloco ou vazio)

- **ID:** `mesa-painel` · **Dono:** `src/features/canvas/components/MesaPane.tsx`
- **Persistência:** felixo.canvas.mosaico (o arranjo, com os blocos e os vazios)
- **IPC:** nenhum
- **Depende de:** `TerminalDrawer`, `BlocoNaMesa`, `HeaderMenu`
- **Sobreposição:** Dentro da gaveta. A Página Web na camada do topo fica acima de tudo o que não estiver nela: some (visibility) quando um menu, diálogo ou aviso cruza o painel, e durante o arrasto de um painel.
- **Testes:** `src/features/canvas/components/BlocoNaMesa.test.tsx`, `src/features/canvas/components/TerminalDrawer.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Folha do mosaico que não é terminal: um bloco do canvas (nota, arquivo, Página Web, tarefas do Notion e os demais, menos grupo) ou um painel vazio. O bloco continua montado no canvas e só o conteúdo muda de lugar (BlocoNaMesa.tsx): não perde estado, e o cartão diz "Na mesa". A Página Web não se move no DOM; sobe para a camada do topo, ancorada no painel. O "+" de dividir, que o painel do agente também usa, mora neste arquivo. |
| empty | Painel vazio: "Painel vazio" no meio, com o "+" que põe um bloco ali e, em tela cheia, "Encaixar janela" no Windows e no macOS (ver mesa-janela-encaixada) ou "Mostrar janela ao vivo" onde não dá para encaixar (ver mesa-janela-ao-vivo). Bloco excluído deixa o painel no lugar, vazio. |
| disabled | Página Web escondida enquanto há menu, diálogo ou aviso por cima dela: o painel diz o motivo. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `'Abrir outro bloco ao lado deste'` (menu) | clique no "+" do cabeçalho do painel; no painel vazio, no "+" do meio ("Pôr um bloco neste painel") | Abre a lista dos blocos do canvas que ainda não estão na mesa (grupos "Agentes" e "Outros blocos", em ordem alfabética), sem os grupos do canvas, os escondidos e os que estão em janela própria. Sem nenhum, explica que todos já estão aqui. | Sem falha própria. Esc e clique fora fecham o menu, e o foco volta para onde estava. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `data-felixo-add-beside-option` (menu) | clique ou Enter num bloco do menu do "+" | Põe o bloco no mosaico dividindo ao meio o painel de onde o menu saiu (open com sideBySide e beside); no painel vazio, ocupa o lugar dele (open com replace). O novo recebe o foco. No teto de 8, sai um painel vazio ou, sem nenhum, o sem foco usado há mais tempo. | Sem falha própria: o bloco e o PTY continuam os mesmos. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `data-felixo-add-empty-option` (menu) | menu do "+" de dividir, grupo Espaço | Divide o painel com um painel vazio. (desabilitado: aria-disabled com "A mesa já tem 8 painéis" no teto) | Sem falha própria. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `aria-label="Voltar do zoom do painel"` (button) | clique; só com zoom | Volta ao arranjo (toggle-zoom). | Sem falha própria. | `src/features/canvas/components/terminal-drawer-panes.test.ts` |
| `label="Mais opções do painel"` (menu) | clique no "⋯" do cabeçalho do painel de bloco ou vazio | Abre o menu com o zoom do painel; no painel único, fixar, recolher e tela cheia. | Sem falha própria. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `label="Zoom do painel"` (menu) | menu "⋯" do painel ou a tecla de zoom do painel; só com 2 ou mais painéis | O painel em foco ocupa a gaveta inteira; o conteúdo dos outros espera escondido, sem remontar. | Sem falha própria. | `src/features/canvas/components/terminal-drawer-panes.test.ts` |
| `aria-label="Soltar janela"` (button) | clique; só no painel com janela de outro programa encaixada | Devolve a janela ao lugar e tamanho de antes (window-dock:sync sem ela); o painel continua, vazio. Fechar o painel, pôr um bloco nele, fechar a gaveta ou fechar o Felixo também soltam. | Sem falha própria: janela já fechada só sai do painel. | `src/features/canvas/components/JanelaNaMesa.test.tsx` |
| `aria-label="Parar imagem ao vivo"` (button) | clique; só no painel que mostra a janela de outro programa ao vivo | Para a captura (o indicador de compartilhamento do sistema some); o painel continua, vazio. | Sem falha própria. | `src/features/canvas/components/useImagemAoVivo.test.tsx` |
| `aria-label="Fechar painel"` (button) | clique; só com 2 ou mais painéis | Tira o painel do arranjo (close-pane): o vizinho fica com o espaço, o bloco volta ao cartão no canvas, sem ser apagado. | Sem falha própria. | `src/features/canvas/components/TerminalDrawer.test.tsx` |

### Janela de outro programa encaixada na mesa

- **ID:** `mesa-janela-encaixada` · **Dono:** `src/features/canvas/components/JanelaNaMesa.tsx`
- **Persistência:** nenhuma: o identificador da janela não sobrevive a reabrir o app, e o painel volta vazio
- **IPC:** `window-dock:availability`, `window-dock:list`, `window-dock:sync`, `window-dock:event`, `window-dock:gnome-extension`
- **Depende de:** `MesaPane`, `HeaderMenu`, `useAgentShortcuts`, `window-dock-service (processo principal)`
- **Sobreposição:** A janela é de outro processo e fica por cima do painel; nada do Felixo é desenhado sobre ela, por isso ela minimiza quando algo precisa aparecer ali.
- **Testes:** `src/features/canvas/components/JanelaNaMesa.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | No Windows, no macOS e no Linux (X11, sway, Hyprland, KDE e GNOME com a extensão), com a mesa em tela cheia. No painel vazio, "Encaixar janela" abre a lista das janelas redimensionáveis de outros programas, agrupadas por programa. Encaixada, o cabeçalho leva o título da janela e "Soltar janela"; a janela continua sendo do programa dela e o processo principal a mantém sobre o corpo do painel (services/window-dock/), logo acima do Felixo. "Maior que o painel" no cabeçalho quando o programa não aceita aquele tamanho. Menu, diálogo, arrasto de painel, saída da tela cheia, zoom em outro painel, Felixo minimizado ou na bandeja minimizam a janela, que volta sozinha; aviso de baixo vai para um canto livre ou, sem canto, sai pelo sistema. |
| loading | "Procurando janelas…" enquanto o ajudante de janelas lista. |
| empty | "Nenhuma janela redimensionável aberta." |
| error | Janela recusada (fechada ou de administrador): o motivo fica no painel vazio. Falha ao listar: "Não foi possível listar as janelas abertas.". Programa fechado: o painel volta vazio. Atalho de voltar ocupado: o painel diz qual e manda trocar em Configurações. No macOS com o Felixo na tela cheia do sistema, a lista diz para sair dela. No Linux sem como encaixar (ambiente sem adaptador, X11 sem EWMH ou sem python3, GNOME sem a extensão ligada), o painel diz por quê e oferece a imagem ao vivo. |
| disabled | Na gaveta lateral, só a frase "Em tela cheia dá para encaixar aqui a janela de outro programa." (no Linux, "encaixar ou ver ao vivo, aqui,"). No macOS sem a permissão de Acessibilidade, "Encaixar janela" explica e pede, e "Mostrar janela ao vivo" aparece ao lado; se ela já esteve liberada, o painel diz que foi desligada e como reativar. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `id="encaixar"` (menu) | clique em "Encaixar janela" no meio do painel vazio; só em tela cheia | Abre a lista das janelas abertas (window-dock:list). O Felixo, as que não redimensionam e as já encaixadas ficam de fora. | Sem o ajudante de janelas, o menu diz que não deu para listar. Esc e clique fora fecham. | `src/features/canvas/components/JanelaNaMesa.test.tsx` |
| `window.felixo?.windowDock?.requestPermission()` (button) | clique em "Encaixar janela" no macOS sem a permissão de Acessibilidade | Pede a permissão (o diálogo do sistema aparece uma vez por execução) e explica para que ela serve; liberada, o botão vira o menu de janelas. | Negada: a explicação e "Abrir Ajustes do Sistema" ficam no painel; nada é pedido sozinho. | `src/features/canvas/components/JanelaNaMesa.test.tsx` |
| `window.felixo?.windowDock?.openPermission()` (button) | clique em "Abrir Ajustes do Sistema", junto da explicação da permissão | Abre Privacidade e Segurança › Acessibilidade; ao voltar para o Felixo, o painel confere a permissão de novo. | Sem falha própria: o texto diz o caminho. | `src/features/canvas/components/JanelaNaMesa.test.tsx` |
| `gnomeExtension(instalar ?` (button) | clique em "Instalar extensão do GNOME" ou "Remover extensão do GNOME" no painel vazio; só no GNOME com Wayland sem o encaixe liberado | O processo principal pede confirmação e instala (ou remove) a extensão do Felixo (window-dock:gnome-extension); vale depois de sair da sessão e entrar de novo. | Cancelado: nada muda. Falha do gsettings: o motivo fica no painel. | `src/features/canvas/components/JanelaNaMesa.test.tsx` |
| `label="Remover extensão"` (menu) | clique no fim do menu "Encaixar janela", no GNOME com a extensão ligada | Com confirmação, desliga e apaga a extensão; as janelas encaixadas voltam ao lugar. | Cancelado: nada muda. | `src/features/canvas/components/JanelaNaMesa.test.tsx` |
| `key={janela.id}` (menu) | clique ou Enter numa janela da lista | Encaixa a janela neste painel (window-dock:sync) e registra o atalho de voltar (Mod+Alt+Shift+M, trocável em Configurações). (desabilitado: aria-disabled com "Aberta como administrador" quando o Windows não deixa mexer nela) | Janela fechada no meio do caminho: o painel continua vazio e diz o motivo. | `src/features/canvas/components/JanelaNaMesa.test.tsx` |
| `onClick={agendarEnvio}` (button) | clique no corpo do painel encaixado; serve quando a janela foi minimizada pela barra de título dela | Manda o estado de novo (window-dock:sync): a janela volta para o painel. | Sem falha própria. | `src/features/canvas/components/JanelaNaMesa.test.tsx` |

### Imagem ao vivo da janela de outro programa na mesa

- **ID:** `mesa-janela-ao-vivo` · **Dono:** `src/features/canvas/components/JanelaNaMesa.tsx`
- **Persistência:** nenhuma: a captura não é gravada e o painel volta vazio
- **IPC:** `window-dock:availability`, `window-dock:live-sources`, `window-dock:live-choose`, `window-dock:live-raise`
- **Depende de:** `MesaPane`, `HeaderMenu`, `useImagemAoVivo`, `window-live (processo principal)`
- **Sobreposição:** Dentro do painel, como qualquer conteúdo da gaveta: menus e diálogos passam por cima.
- **Testes:** `src/features/canvas/components/useImagemAoVivo.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Onde o encaixe responde "não disponível" (Linux sem adaptador ou sem a extensão do GNOME, e macOS sem a permissão de Acessibilidade), com a mesa em tela cheia. No painel vazio, "Mostrar janela ao vivo" abre a lista das outras janelas; no Wayland é um botão, e quem pergunta qual janela é o sistema. A imagem preenche o painel mantendo a proporção, sem som, a até 15 quadros por segundo; o cabeçalho leva o título e "Parar imagem ao vivo". A captura só começa por clique e para ao fechar ou recolher o painel, pôr um bloco, sair da tela cheia, zoom em outro painel ou Felixo escondido. Nada é gravado. |
| loading | "Procurando janelas…" enquanto o sistema lista. |
| empty | "Nenhuma outra janela aberta." |
| error | Captura que não começa (seletor cancelado, janela fechada): o motivo fica no painel vazio. No macOS sem Gravação de Tela, a lista diz onde liberar. Janela fechada: o painel volta vazio. Onde não dá para trazer a janela para a frente, o painel diz como chegar nela. |
| disabled | Na gaveta lateral, só a frase "Em tela cheia dá para ver aqui, ao vivo, a janela de outro programa.". |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `id="ao-vivo"` (menu) | clique em "Mostrar janela ao vivo" no meio do painel vazio; só em tela cheia e onde não há encaixe | Abre a lista das outras janelas (window-dock:live-sources); escolher uma começa a captura (window-dock:live-choose). | Falha ao listar ou permissão faltando: o menu diz. Esc e clique fora fecham. | `src/features/canvas/components/useImagemAoVivo.test.tsx` |
| `onClick={() => void aoVivo.mostrar()}` (button) | clique; só onde o seletor é do sistema (Wayland) | Abre o seletor de janela do sistema e mostra a escolhida no painel. | Seletor cancelado: o painel continua vazio e diz que a imagem não começou. | `src/features/canvas/components/useImagemAoVivo.test.tsx` |
| `aria-label={`Trazer a janela ${imagem.titulo} para a frente`}` (button) | clique ou Enter na imagem | Traz a janela de verdade para a frente (window-dock:live-raise): no X11 com wmctrl ou xdotool, no macOS abrindo o app dono dela. | No Wayland, ou sem a ferramenta, o painel diz como chegar na janela. | `src/features/canvas/components/useImagemAoVivo.test.tsx` |

### Menu do cabeçalho do terminal

- **ID:** `terminal-header-menu` · **Dono:** `src/features/canvas/components/TerminalHeaderMenu.tsx`
- **Persistência:** nenhuma
- **IPC:** nenhum
- **Depende de:** `TerminalDrawer`, `useDismissOnOutside`, `proximoItemDoMenu`
- **Sobreposição:** Portal no body, fixed, z 70: acima da gaveta em tela cheia e dos modais (60). Contido na janela, com rolagem própria. Camada flutuante (data-felixo-floating-layer): clicar nele não fecha a gaveta, e as teclas não chegam ao canvas.
- **Testes:** `src/features/canvas/components/TerminalDrawer.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Botão do cabeçalho ("⋯" ou "+") que abre um menu em portal: grupos com nome, itens com ícone, atalho e ✓ no que está ligado. O foco entra na primeira opção; setas, Home e End andam; Tab fecha. Abre para baixo, e para cima quando não cabe. |
| disabled | Opção que não vale agora: aria-disabled, com o motivo escrito embaixo do nome; continua no percurso das setas. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `data-felixo-header-menu={id}` (button) | clique | Abre ou fecha o menu. O clique do mouse não tira o foco do terminal; ao fechar, o foco volta para onde estava. | Sem falha própria. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `className="felixo-header-menu-item"` (button) | clique, Enter ou Espaço | Executa a opção e fecha o menu. O efeito de cada uma está no elemento que a declara (Gaveta do terminal). (desabilitado: unavailable: não age e mostra o motivo) | Sem falha própria. | `src/features/canvas/components/TerminalDrawer.test.tsx` |

### Histórico arquivado do terminal

- **ID:** `terminal-archive` · **Dono:** `src/features/canvas/components/TerminalArchivePanel.tsx`
- **Persistência:** processo principal: arquivo em disco userData/pty-output (segmentos de 8 MB, 64 MB por sessão, 1 GB no total, 14 dias sem escrita), saída crua; nenhuma para a janela: relida a cada abertura
- **IPC:** `pty:archive-read`, `pty:read-conversation`
- **Depende de:** `terminal-output-archive (páginas e janela)`, `claude-conversation-transcript (processo principal)`, `pty-session-id (canvas:<id>)`, `TerminalDrawer (abre e fecha)`
- **Sobreposição:** Absoluto (inset-0, z-10) dentro da área do terminal na gaveta, por cima do xterm, da barra de rolagem do agente e da Leitura; o xterm vivo fica por baixo, inert e do mesmo tamanho (a CLI não redesenha).
- **Testes:** `src/features/canvas/terminal/terminal-output-archive.test.ts`, `electron/services/pty-output-archive.test.cjs`, `electron/services/pty-ipc-handlers.test.cjs`, `src/features/canvas/components/TerminalArchivePanel.test.tsx`, `scripts/canvas-smoke-dialogos.cjs` → `checarHistoricoArquivado`

| Estado | Quando |
| --- | --- |
| normal | Painel por cima do xterm na gaveta: a cauda (256 KB) do arquivo em disco da saída do PTY num xterm só de leitura, com "Mostrando X de Y guardados". Cada processo novo do bloco começa com a marca "── [Felixo] novo processo em … ──". No Claude, o painel abre na conversa atual lida do arquivo da sessão (texto puro, rolado para o fim), porque em tela cheia a saída crua só mostra a última tela. |
| loading | Antes da primeira página: "Lendo o Histórico arquivado…"; durante Carregar mais, o botão diz "Carregando…". |
| empty | Bloco sem saída gravada: "Nada arquivado ainda para este terminal." |
| error | Arquivo indisponível ou leitura recusada: a mensagem do main em faixa vermelha (role=alert); a janela já lida continua na tela. |
| disabled | Carregar mais desabilitado no começo do arquivo ("desde o começo") ou quando o trecho mais antigo já saiu (14 dias sem escrita, teto de 64 MB por sessão ou de 1 GB no total). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Carregar mais` (button) | clique | Pede ao main (pty:archive-read) a página de 256 KB que termina no começo da janela e a põe na frente; acima de 2 MB as páginas mais novas saem da janela. O xterm de leitura é reescrito inteiro e rola para o topo, onde chegou o trecho novo. (desabilitado: sem saída guardada antes da janela, ou enquanto carrega) | Erro do main em faixa vermelha; a janela não muda. | — |
| `Ver saída do terminal` (button) | clique | Só no Claude com conversa lida (pty:read-conversation): troca entre a conversa e a saída crua no xterm; na saída, o rótulo vira "Ver conversa". | Sem falha própria: sem conversa legível o botão não aparece e o painel fica na saída do terminal. | — |
| `Voltar ao terminal` (button) | clique | Fecha o painel e devolve o foco ao xterm vivo. | Sem falha própria. | — |

### Barra de rolagem do Claude Code e do Codex

- **ID:** `terminal-agent-scrollbar` · **Dono:** `src/features/canvas/terminal/terminal-agent-scrollbar.ts`
- **Persistência:** nenhuma (o estado vem da tela da CLI e do arquivo da sessão do Claude, só lido)
- **IPC:** `pty:write`, `pty:read-conversation`
- **Depende de:** `terminal-agent-scrollbar`, `TerminalSessionStore.bindScrollbar`, `FitAddon (reserva os 14 px)`
- **Sobreposição:** Absoluta na borda direita do elemento do xterm (z-12); enquanto está à vista, a barra nativa do xterm é escondida. A Leitura, absoluta por cima do terminal, a cobre quando está à frente.
- **Testes:** `src/features/canvas/terminal/terminal-agent-scrollbar.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Faixa de 14 px na borda direita do xterm (o espaço que o encaixe já reserva para a barra nativa), com o Claude ou o Codex vivo na tela alternativa. Vive no elemento do xterm: aparece na gaveta, na janela solta e no picture-in-picture. data-position diz o que a tela permite saber: end (puxador embaixo), middle (no ponto estimado pelo arquivo da sessão do Claude, com a dica "Cerca de N% da conversa"; sem arquivo ou sem trecho, e no Codex, no centro, com a dica de que o ponto exato não é informado), start (em cima) e all (a conversa inteira cabe na tela; o puxador ocupa a trilha). |
| error | Sem falha própria: se a CLI mudar as teclas, o gesto não faz nada e não avisa. Com o mouse da CLI desligado, só as pontas e a trilha rolam. |
| success | Gestos (elemento criado pelo store, fora do JSX). Arrastar o puxador: um evento da roda do mouse (SGR 64/65) por pixel, pelo input do xterm; encostar em cima manda Ctrl+Home e embaixo, Ctrl+End; ao soltar, o puxador volta para onde a tela diz que a conversa está. Clicar na trilha: PageUp ou PageDown (meia página) na direção do ponteiro; segurar repete até o puxador chegar nele. O gesto não vira clique na CLI nem seleção, o foco volta ao terminal, e a roda sobre a barra segue para a CLI. |
| disabled | Oculta fora da tela alternativa (modo clássico do Claude, onde vale a barra do xterm), com o processo encerrado e inexistente em outra CLI. Com a aba Leitura à frente fica coberta por ela. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| O gesto com as CLIs de verdade (Claude Code 2.1.354 e Codex 0.180.0-alpha.19) foi medido no app isolado, na gaveta e na janela solta; nenhum teste do repositório abre as CLIs, então uma frase nova no aviso de "ir ao fim" deixa a barra parada em "fim" sem ninguém avisar. | médio | `3db91f95-497e-8136-b7b0-cef894567cda` |

### Busca no terminal

- **ID:** `terminal-search` · **Dono:** `src/features/canvas/components/TerminalSearchBar.tsx`
- **Persistência:** nenhuma: termo e opções somem ao fechar
- **IPC:** nenhum
- **Depende de:** `terminal-search (busca no buffer do xterm)`, `terminal-session-store.getSearch`, `TerminalDrawer (abre e fecha)`
- **Sobreposição:** Absoluta dentro do corpo do painel (z-10), sob a barra de rolagem do app (z-12).
- **Testes:** `src/features/canvas/terminal/terminal-search.test.ts`, `src/features/canvas/components/TerminalDrawer.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Barra por cima do xterm, no canto superior direito do painel: campo, contador "3 de 17", maiúsculas, palavra inteira, expressão regular, anterior, próxima e fechar. Digitar destaca as ocorrências (até 1.000, as mais recentes) e rola até a atual; Enter é a próxima, Shift+Enter a anterior, Esc fecha e devolve o foco ao terminal. Não muda o tamanho do xterm. |
| empty | "Nada encontrado"; campo vazio, sem contador. |
| error | Expressão regular que não compila: "Expressão inválida". |
| disabled | Some (sem perder o termo) com a Leitura, o Histórico arquivado ou a gaveta recolhida na frente. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-pressed={Boolean(options[key])}` (button) | clique | Liga e desliga Diferenciar maiúsculas, Palavra inteira ou Expressão regular (um botão por opção, o mesmo código) e refaz a busca. | Sem falha própria. | `src/features/canvas/components/TerminalDrawer.test.tsx` |
| `aria-label="Ocorrência anterior"` (button) | clique ou Shift+Enter no campo | Seleciona e rola até a ocorrência anterior; do começo, dá a volta. | Sem ocorrência, não faz nada. Na tela alternativa só a tela é procurada, sem destaque nas demais. | `src/features/canvas/terminal/terminal-search.test.ts` |
| `aria-label="Próxima ocorrência"` (button) | clique ou Enter no campo | Seleciona e rola até a ocorrência seguinte; do fim, dá a volta. | Sem ocorrência, não faz nada. | `src/features/canvas/terminal/terminal-search.test.ts` |
| `aria-label="Fechar busca"` (button) | clique ou Esc na barra | Tira os destaques e a seleção (com ela de pé o Ctrl+C copiaria) e devolve o foco ao terminal; a gaveta continua aberta. | Sem falha própria. | `src/features/canvas/components/TerminalDrawer.test.tsx` |

### Leitura do terminal

- **ID:** `terminal-reading` · **Dono:** `src/features/canvas/components/TerminalReadingPanel.tsx`
- **Persistência:** canvas salvo (dados do nó): readingMode; nenhuma para o conteúdo: relido da tela a cada abertura
- **IPC:** nenhum
- **Depende de:** `useTerminalReading`, `terminal-session-store.getReadingSource`, `terminal-session-store.subscribeOutput`, `terminal/reading (reading-lines, reading-blocks, reading-markdown, reading-profiles)`, `DeferredMarkdownContent`, `TerminalCopyButton`
- **Sobreposição:** Absoluta por cima do xterm, dentro da gaveta (inset-0, fundo opaco): não muda o tamanho do terminal nem cria camada própria acima da gaveta.
- **Testes:** `src/features/canvas/terminal/reading/terminal-reading.fixtures.test.ts`, `src/features/canvas/terminal/reading/terminal-reading.stream.test.ts`, `src/features/canvas/terminal/reading/reading-markdown.test.ts`, `scripts/canvas-smoke-leitura.cjs` → `claudeNaLeitura`, `scripts/canvas-smoke-leitura.cjs` → `codexERolagem`, `scripts/canvas-smoke-leitura.cjs` → `temaTamanhoEMovimento`

| Estado | Quando |
| --- | --- |
| normal | Aba Leitura da gaveta: a conversa da tela em falas (Você, Agente, Aviso da CLI, Saída), cada uma com o Markdown reconstruído da tela do xterm (título, listas, código, tabela, citação, link). Relida no máximo a cada 250 ms durante o stream; acompanha o fim só se a pessoa já estava no fim. |
| loading | Runtime do terminal ainda carregando: getReadingSource devolve undefined e o painel fica vazio até o primeiro aviso de saída. |
| empty | Sem fala reconhecida (CLI abrindo, só logotipo): "Nada para ler ainda." |
| error | Fala cuja estrutura não confere com a tela (ou que lança erro): sai como texto puro, com "mostrado como texto: a formatação não conferiu". |
| disabled | CLI sem perfil gravado (Antigravity, OpenCode, Hermes, Openia, shell): a saída aparece como veio, num bloco de texto, com o aviso de que não há leitura formatada. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| A Antigravity (agy) não tem perfil: só responde com login real no cofre do sistema, que não dá para simular com servidor falso; aparece como texto puro até haver uma gravação com a conta. | médio | `41c91f95-497e-81c9-bb3a-da2b0c144512` |
| Palavra partida pela largura da CLI vira espaço; código sem cor sai como parágrafo; versão nova das CLIs pode desenhar diferente sem teste que avise. | baixo | `3ec91f95-497e-8122-a08b-d26d4991acca` |

### Botão Copiar do terminal

- **ID:** `terminal-copy-button` · **Dono:** `src/features/canvas/components/TerminalCopyButton.tsx`
- **Persistência:** nenhuma
- **IPC:** nenhum
- **Depende de:** `useTerminalSessions`, `terminal-session-store.copy`
- **Sobreposição:** Mora no cabeçalho do cartão (nodrag) e na aba Leitura; herda a camada de quem o contém, sem risco próprio.
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Ícone de copiar no cartão do bloco e na aba Leitura (na gaveta, copiar é uma opção do menu "⋯"). |
| empty | Sem seleção e sem texto visível (ou sessão inexistente): store.copy devolve "" e nada muda. |
| success | Havia texto: ícone vira ✓ por 1,5 s. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `label = 'Copiar do terminal'` (button) | clique | store.copy(sessionId): copia a seleção do xterm ou, sem seleção, a tela visível (readViewport) com navigator.clipboard.writeText e mostra ✓. | a recusa do clipboard mostra o ícone de alerta com o motivo, sem ✓ e sem limpar a seleção. | — |

### Detalhes do terminal: horário marcado do agente

- **ID:** `terminal-details-agendamento` · **Dono:** `src/features/canvas/components/AgentScheduleDetails.tsx`
- **Persistência:** settings agentSchedules (main), por id do bloco
- **IPC:** `agent-schedule:list`, `agent-schedule:save`, `agent-schedule:remove`
- **Depende de:** `agent-schedule`, `TerminalDetailsPanel`
- **Sobreposição:** Dentro do painel Detalhes do terminal; rola com ele.
- **Testes:** `src/features/canvas/components/AgentScheduleDetails.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Só em bloco de agente: horários, fuso, dias da semana, pedido fixo e Salvar horários. |
| empty | Sem agendamento: campos vazios, fuso do sistema, todos os dias, sem Remover e sem registro. |
| error | Main recusou (horário, fuso, dia ou pedido inválido) ou está fora: mensagem em role="alert". |
| success | "Horários salvos." ou "Agendamento removido."; com cliques anteriores, os 5 últimos em "Últimas execuções". |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Salvar horários` (button) | clique | agent-schedule:save grava horários, fuso, dias e pedido do bloco; troca o texto de um aviso que já esperava o clique. | A mensagem do main aparece em role="alert" e nada é gravado. | — |
| `Remover horários` (button) | clique | agent-schedule:remove apaga o agendamento, o registro e o aviso em espera do bloco. (desabilitado: some sem agendamento salvo) | A mensagem do main aparece em role="alert". | — |

### Detalhes do terminal

- **ID:** `terminal-details-panel` · **Dono:** `src/features/canvas/components/TerminalDetailsPanel.tsx`
- **Persistência:** canvas salvo (dados do nó): agentSession, resumeFailure, accountMode e responsible (campo "Responsável", editável aqui; vale a partir do próximo reinício do bloco); sessionStorage felixo:canvas-terminal-run (conversas esquecidas); processo principal: modo da sessão na cadeia de contas
- **IPC:** `account-chain:set-session-mode`, `pty:cli-versions`
- **Depende de:** `CanvasPanel`, `useSessionMetadata`, `useAccountChain`, `useCliAccountLabel`, `changeSessionAccountMode`, `explainAgentResume`, `AccountSwitchHistory`, `CanvasView.forgetAgentSession`, `terminal-run-registry`
- **Sobreposição:** CanvasPanel absolute top-16 z-20 (focus-within z-30), à direita da sidebar, no mesmo lugar do painel de ferramenta: abrir uma ferramenta fecha os detalhes; abrir os detalhes com uma ferramenta já aberta os deixa por cima dela, que continua montada. Com a ferramenta em janela própria, os dois ficam à vista.
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/canvas/services/account-chain-client.test.ts`, `src/features/canvas/services/account-chain-view.test.ts`, `src/features/canvas/terminal/session-metadata.test.ts`, `src/features/canvas/services/agent-session.test.ts`, `src/features/canvas/services/terminal-run-registry.test.ts`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarDetalhesDoTerminalComFerramenta`, `src/features/canvas/components/TerminalDetailsPanel.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Painel com pasta, estado, idade e início da sessão PTY, IDs do elemento e da sessão, agente, conversa associada, plano de retomada (explainAgentResume), capacidade da CLI, conversa anterior, última inserção, conta, modo e trocas do bloco. |
| empty | Sem metadados (sessão não iniciada): "sessão não iniciada" e "não informado"; sem conversa: "sem conversa associada: ao reabrir, a CLI mostra a lista (/resume)". |
| error | Main recusou ou está fora: mensagem em role="alert" abaixo do modo. |
| pending | busy durante a troca de modo da conta: o botão de modo fica aria-disabled (continua focável, o clique é ignorado). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Esquecer associação da conversa` (button) | clique | Depois de window.confirm, forgetAgentSession limpa agentSession e resumeFailure do nó (canvas salvo) e registra o ID esquecido em felixo:canvas-terminal-run, para o reanexo do mesmo PTY não regravá-lo; o terminal atual não é encerrado. (desabilitado: some sem conversa associada) | Cancelar o confirm não faz nada. | — |
| `Copiar ${label}` (button) | clique | Botão repetido em cada detalhe copiável (pasta, ID do elemento, ID da sessão PTY, ID da conversa): navigator.clipboard.writeText do valor. (desabilitado: some quando o detalhe não tem valor copiável) | a recusa do clipboard mostra o ícone de alerta com o motivo; o ✓ só aparece depois de copiar. | — |
| `Fixar nesta conta` (button) | clique | Um botão só, que troca de texto (o foco fica nele na troca; se ele some, vai para o texto do modo). "Fixar nesta conta": changeSessionAccountMode(pinned) → account-chain:set-session-mode; grava accountMode "pinned" no nó mesmo com o main fora (ficar fixo nunca troca nada). "Voltar para a cadeia": changeSessionAccountMode(chain); só grava accountMode "chain" no nó se o main aceitar. Vale para as próximas detecções e o próximo spawn, nunca toca o processo vivo. (desabilitado: aria-disabled com busy; "Fixar" só com conta própria em modo cadeia, "Voltar" só com conta própria, modo fixo e cadeia ligada) | Recusa ou main fora: mensagem em role="alert"; ao fixar, o modo fixo é gravado assim mesmo; ao voltar, nada é gravado. | `scripts/canvas-smoke-contas.cjs` → `checarFocoDoModoNoDetalhe` |

### Menu Agente (novo terminal)

- **ID:** `terminal-menu` · **Dono:** `src/features/canvas/components/TerminalMenu.tsx`
- **Persistência:** localStorage felixo:last-agent-launch-preferences; fila: só em memória (estado do menu, some ao desmontar)
- **IPC:** `account-chain:preview-launch`, `account-chain:discard-preview`, `account-chain:confirm`, `cli-accounts:list`, `pty:spawn`
- **Depende de:** `useAgentConfig`, `AgentConfigFields`, `isFelixoPopoverTarget`, `CanvasToolbar (onAdd, onAddMany, onAddFolder)`
- **Sobreposição:** Dentro da sidebar (z 26); o flyout é inline (empurra a seção Criar, não flutua). Os menus do FelixoSelect abrem em portal z 1000.
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/canvas/services/agent-launch-preferences.test.ts`, `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia`, `scripts/canvas-smoke-onboarding.cjs` → `criarCenariosDoTutorial`, `src/features/canvas/components/TerminalMenu.test.tsx`, `scripts/canvas-smoke-dialogos.cjs` → `checarDescarteDasPrevias`

| Estado | Quando |
| --- | --- |
| normal | Pílula "Agente \| seta" na seção Criar da sidebar; flyout fechado. |
| empty | Fila vazia: a seção Fila some. |
| error | prepareForLaunch recusou: o flyout reabre e o erro aparece nos campos. |
| pending | launching (preparo da conta, da cadeia ou do Openia): Agente, Abrir agente e + desabilitados. |
| disabled | accountSelectionIssue: Abrir agente e + desabilitados, com o motivo no title. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `ref={triggerRef}` (button) | clique | Metade "Agente": prepareForLaunch → buildOptions → savePreferences (localStorage felixo:last-agent-launch-preferences) → onAdd cria o bloco terminal, que sobe o PTY, e um quadro depois abre o terminal na gaveta com o foco nele (addTerminalNode → openTerminal); limpa o nome e fecha o flyout. Fechar a gaveta devolve o foco ao cartão novo. (desabilitado: launching) | Configuração inválida reabre o flyout com o erro. Exceção do prepareForLaunch (IPC rejeitado) não é capturada: try/finally sem catch. | `scripts/canvas-smoke-onboarding.cjs` → `criarCenariosDoTutorial` |
| `onClick={toggleSettings}` (button) | clique | Abre ou fecha o flyout inline (role="group" "Configurar novo agente") com os campos do agente; Esc dentro dele e clique fora (exceto popover do FelixoSelect) fecham e devolvem o foco à pílula. | Sem falha própria. | `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia` |
| `Abrir agente` (button) | clique | Mesmo caminho da metade "Agente" (openTerminal) com o flyout aberto: cria o bloco e sobe o PTY com a conta, o modelo e o projeto escolhidos. Com "Agente na nuvem" no seletor o botão vira "Abrir agente na nuvem" e cria o cartão em rascunho (onAddCloud → addCloudSessionNode) com a tarefa, a pasta e a conta escolhidas, sem gravar a nuvem como último agente; nada é disparado, a sessão só nasce da confirmação do cartão. (desabilitado: launching ou accountSelectionIssue) | Configuração inválida mantém o flyout com o erro; exceção do preparo sem catch. | `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia` |
| `aria-label="Adicionar à fila de terminais"` (button) | clique | queueCurrent: prepareForLaunch({ confirmChain: false }) e savePreferences, depois empilha buildOptions na fila local do menu e limpa o nome. Com "Automática (cadeia)", o item guarda a proposta da prévia (vale 30 min) sem confirmar, a fila mostra "Automática (cadeia): A cadeia vai usar: …" e uma prévia nova é pedida para o próximo item (a do item fica com ele, não é descartada). (desabilitado: launching ou accountSelectionIssue) | Configuração inválida não enfileira (erro nos campos). Com "Automática (cadeia)" ainda sem conta mostrada, não enfileira ("A cadeia ainda está escolhendo a conta."). | `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia` |
| `Abrir como time (4 agentes)` (button) | clique | openTeam: prepareForLaunch, buildOptions e savePreferences, depois onAddTeam(buildTeamLaunch) cria 4 terminais (Coordenador, Produtor 1, Produtor 2, Checador) com a CLI, o modelo, a pasta e a conta escolhidos e um contexto por papel, e liga por arestas gravadas o coordenador aos produtores e os produtores ao checador. Cria também o bloco de arquivo "Plano do time" (.md em canvas-files, com o esqueleto do plano) ligado aos quatro. O contexto de cada agente nomeia com quem está ligado e cita o caminho do plano; entra sem Enter, então nada roda sozinho. Se o plano não puder ser gravado, o time abre sem o bloco e a falha aparece na barra de status. Os contextos de Produtor e Checador ensinam o pareamento por felixo revisao (enviar, aprovar, recusar): o resultado fica retido até a aprovação; a recusa grava o motivo em recusas.md; 3 recusas seguidas do mesmo arquivo param o laço e chamam a pessoa. Fecha o flyout. (desabilitado: launching, accountSelectionIssue ou conta "Automática (cadeia)" (o ticket é de uso único)) | Configuração inválida mantém o flyout com o erro. Não aparece com agente na nuvem ou conta por chave de API. | `src/features/canvas/services/agent-team-template.test.ts` |
| `aria-label="Esvaziar fila de terminais"` (button) | clique | Esvazia a fila de uma vez, sem confirmação; as propostas dos itens "Automática (cadeia)" são descartadas no main (account-chain:discard-preview). (desabilitado: some com a fila vazia) | Sem falha própria. | — |
| `t('agentes.menu.removerFila'` (button) | clique | Botão repetido em cada item: tira aquele item da fila; se for "Automática (cadeia)", a proposta dele é descartada no main (account-chain:discard-preview). | Sem falha própria. | `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia` |
| `t(queue.length === 1 ? 'agentes.menu.iniciar.um' : 'agentes.menu.iniciar.varios'` (button) | clique | startLaunchQueue: o clique confirma cada item "Automática (cadeia)" na conta mostrada (ticket novo, de 2 min, gerado na hora) e onAddMany com os que abriram: o canvas acha posições livres para todos (findFreeNodePositions) e cria os blocos de uma vez; com a fila vazia, fecha o flyout. (desabilitado: launching; some com a fila vazia) | Item da cadeia cuja conta deixou de ser apta (ou cuja proposta passou de 30 min) não abre noutra conta: fica na fila com "Não abriu: <motivo>" e a conta nova sugerida, e os outros abrem. Conta fixa removida ainda falha só no spawn do bloco. | `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia` |

### Isolar numa worktree (menu Agente)

- **ID:** `agent-config-worktree` · **Dono:** `src/features/canvas/components/WorktreeFields.tsx`
- **Persistência:** nenhuma: vale enquanto o menu está montado
- **IPC:** `git:worktree-inspect`, `git:worktree-create`
- **Depende de:** `useWorktreeChoice`, `git-worktree-service (processo principal)`
- **Sobreposição:** Dentro do flyout inline da sidebar; o menu do FelixoSelect abre em portal.
- **Testes:** `electron/services/git-worktree-service.test.cjs`, `src/features/canvas/services/worktree.test.ts`

| Estado | Quando |
| --- | --- |
| normal | No menu Agente, depois do Projeto, quando a pasta é um repositório git e o agente não é lançador: caixa "Isolar numa worktree"; marcada, nome da branch, base e o caminho que será criado. |
| empty | Fora de um repositório git (ou antes da resposta) nada aparece. |
| error | Falha ao criar aparece na barra de status e o bloco não nasce. |
| pending | Caminho acima de 200 caracteres no Windows: aviso em role="alert"; a partir de 260 a criação é recusada. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Base da worktree"` (select) | clique | Escolhe de onde a branch felixo/… nasce: HEAD atual ou branch padrão. Só lista o que o repositório tem. | Sem branch atual e sem padrão, a criação recusa com o motivo. | — |

### Campos de configuração do agente

- **ID:** `agent-config-fields` · **Dono:** `src/features/canvas/components/AgentConfigFields.tsx`
- **Persistência:** localStorage felixo:last-agent-launch-preferences; processo principal: perfis de conta (cli-accounts) e chave do OpenRouter cifrada; processo principal: cache de modelos das CLIs (agent-models)
- **IPC:** `cli-accounts:list`, `cli-accounts:create`, `cli-accounts:remove`, `cli-accounts:set-secret`, `cli-accounts:claude-remote-control`, `openia:list-interfaces`, `openia:list-models`, `openia:key-status`, `openia:set-key`, `agent-models:get`, `agent-models:refresh`, `agent-models:get-account`, `agent-models:refresh-account`, `account-chain:preview-launch`, `projects:pick-folder`, `projects:detect-repos`
- **Depende de:** `useAgentConfig`, `useAgentModelCatalog`, `useAgentPresets`, `useAccountChain`, `FelixoSelect`, `AgentPresetFields`, `agent-launch-preferences`, `useCanvasProjects`
- **Sobreposição:** Sem camada própria: vive no flyout do menu Agente (sidebar, z 26) e dentro do HandoffDialog (z 60). Os menus do FelixoSelect abrem em portal z 1000, acima de qualquer modal.
- **Testes:** `src/features/shared/ipc/ipc-failures-2.test.ts`, `src/features/canvas/services/agent-launch-preferences.test.ts`, `src/features/canvas/services/agent-account-selection.test.ts`, `src/features/canvas/services/account-removal.test.ts`, `src/features/canvas/services/agent-model-overlay.test.ts`, `src/features/canvas/services/agent-launch-options.test.ts`, `src/features/canvas/services/openia-launch-config.test.ts`, `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia`, `src/features/canvas/components/AgentConfigFields.test.tsx`, `src/features/canvas/components/AgentConfigFields.cadeia.test.tsx`, `scripts/canvas-smoke-dialogos.cjs` → `checarDescarteDasPrevias`

| Estado | Quando |
| --- | --- |
| normal | Nome, responsável (opcional; vai para o registro de sessões e o resumo do dia), preset, agente, conta, modelo, esforço, yolo, fast, arquivo de planejamento e projeto; com o Openia, interface, modelo e chave. No Claude, "Acompanhar pelo celular (Remote Control)" some para conta por chave de API, ANTHROPIC_BASE_URL próprio ou provedor de nuvem (cli-accounts:claude-remote-control). |
| loading | openiaLoading: selects do Openia com "Carregando interfaces…"; refreshing: ícone de atualizar girando. |
| empty | Openia sem interfaces: "Openia não disponível"; sem contas: só Login do sistema e Nova conta… (no Claude e no Gemini, também as opções de conta por chave) |
| error | accountSelectionIssue em role="alert" (lista ilegível, conta salva ausente), openiaError, chainLaunchError, erroRemocao e erro do cadastro em vermelho. |
| pending | "A cadeia está escolhendo a conta…" (aria-busy) até a prévia; "Salvando…", "Criando…" e "Removendo…" nos botões. |
| disabled | Interface e Modelo do Openia sem dados; Salvar sem rascunho de chave; Criar conta sem nome ou com lista ilegível. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Agente"` (select) | clique | changeAgent: troca a CLI e zera conta, modelo, esforço, fast e preset de outra CLI; lista as contas do novo provedor (cli-accounts:list) e volta à conta lembrada desse provedor (accountByProvider). | Lista de contas ilegível vira accountSelectionIssue e bloqueia a abertura. | `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia` |
| `aria-label="Interface Openia"` (select) | clique | Escolhe a interface do Openia (openiaInterfaceKey) usada no lançamento. (desabilitado: openiaLoading ou sem interfaces) | Sem interfaces: opção desabilitada "Openia não disponível" e openiaError. | — |
| `aria-label="Modelo Openia"` (select) | clique | Escolhe o modelo do OpenRouter (ou o padrão da interface) aplicado antes da interface abrir; o menu sempre tem busca, vem do mais novo ao mais antigo e mostra "sai em DD/MM" no modelo que vai sair (também abaixo do select, quando é o escolhido). Openia sem datas: agrupado por empresa. (desabilitado: openiaLoading ou sem modelos) | Modelo que sumiu da lista volta ao padrão no preparo. | — |
| `aria-label="Modelo"` (select) | clique | changeModel: grava o modelo e limpa esforço e fast que o modelo novo não aceita; o menu sempre tem busca. As opções são a lista da conta escolhida (agent-models:get-account/refresh-account; login do sistema = catálogo global), com o apelido e a versão real ("opus · Opus 5.5", "Padrão · Opus 5.5"); o modelo escolhido fora da lista aparece como "Fora da lista desta conta". No OpenCode e no Hermes, que escolhem o modelo por dentro, o seletor e o botão de atualizar dão lugar a uma nota sobre o agente. | Sem lista descoberta, cai na fixa. Modelo que a conta não oferece: o preparo para antes de abrir e pergunta (modelOffer). | — |
| `onClick={config.acceptModelOffer}` (button) | clique | "Usar Y": troca o modelo pelo sucessor que a CLI indicou, pelo da mesma família ou pelo Padrão; com um preset (não nativo) ativo, grava a troca no preset agora, depois do sim. (desabilitado: só aparece com modelOffer) | Falha ao gravar o preset fica no erro do useAgentPresets; o formulário já está com o modelo novo. | — |
| `onClick={config.keepModel}` (button) | clique | "Manter X": abre com o modelo escolhido nesta conta sem perguntar de novo (a CLI decide). (desabilitado: só aparece com modelOffer) | Sem falha própria; se a conta não tiver o modelo, a CLI falha na primeira mensagem. | — |
| `aria-label="Esforço de raciocínio"` (select) | clique | Grava o nível de esforço passado à CLI; o menu tem busca. (desabilitado: some quando o modelo não tem níveis) | Sem falha própria. | — |
| `aria-label="Projeto"` (select) | clique | Escolhe o projeto (cwd do terminal); "Adicionar pasta…" chama onAddFolder (projects:pick-folder + projects:detect-repos) e seleciona o primeiro projeto criado. | Cancelar o seletor deixa "Local (sem projeto)"; rejeição de onAddFolder sem tratamento. | — |
| `aria-label="Conta"` (select) | clique | setAccountId (Login do sistema, Automática (cadeia), perfil local, conta por chave) ou "Nova conta…" abre o cadastro inline; "Nova conta por chave de API…" (Claude e Gemini) e "Nova conta por chave do Vertex AI…" (Gemini) abrem o mesmo cadastro com o campo de senha da chave. A escolha fica lembrada por provedor (accountByProvider em felixo:last-agent-launch-preferences, migrado da conta única antiga). | Conta que não pode abrir marca o campo como inválido e mostra o motivo em role="alert". | `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia` |
| `aria-label="Conta do GitHub"` (select) | clique | githubSessionChoice: "Padrão (conta: login)" segue a conta padrão das Configurações, uma conta logada fixa o terminal nela e "Login do sistema" não injeta nada. Vai com o terminal até o PTY (GH_CONFIG_DIR, autor do git e credential.helper só no processo). | Conta que saiu ou foi removida bloqueia "Abrir agente" com o motivo (accountSelectionIssue github-blocked); nunca cai em outra conta. | — |
| `aria-label="Atualizar configuração do Openia"` (button) | clique | refreshOpenia: openia:list-interfaces, openia:list-models (refresh), cli-accounts:list e openia:key-status. (desabilitado: openiaLoading) | Falha vira openiaError em texto vermelho. | — |
| `onClick={() => void config.saveOpeniaKey()}` (button) | clique | saveOpeniaKey: com conta escolhida, cli-accounts:set-secret (cifrada no perfil); no login do sistema, openia:set-key. Limpa o rascunho, marca a chave como configurada e recarrega interfaces e modelos (refresh). (desabilitado: openiaSaving ou rascunho vazio) | Recusa ou exceção: openiaError com a mensagem. | — |
| `aria-label="Atualizar lista de modelos"` (button) | clique | Catálogo de modelos: agent-models:refresh consulta as CLIs (uma rodada por vez) e junta o resultado ao cache por agente; a linha sob o seletor diz se a lista é da CLI, do cache ou a fixa, e por quê. (desabilitado: refreshing) | Falha da rodada: refreshError aparece sob o seletor; falha de um agente mantém a lista dele no cache. | — |
| `aria-label="Selecionar arquivo de planejamento"` (button) | clique | Abre o input de arquivo oculto; o caminho vem de getFilePath (webUtils) e vai para o campo. | Sem caminho, cai no nome do arquivo, que não é caminho absoluto. | — |
| `Remover a conta "${contaAtual.label}"` (button) | clique | removeAccount: cli-accounts:remove sem confirmação devolve os terminais vivos; window.confirm nomeia cada um; confirmado, cli-accounts:remove { confirmed: true } apaga o perfil e o login. (desabilitado: removendo; some sem conta escolhida) | Falha em role="alert"; exceção vira "Não foi possível remover a conta.". | — |
| `Tentar de novo` (button) | clique | retryAccountList: cli-accounts:list do provedor atual de novo. (desabilitado: só aparece com a lista ilegível) | Lista ainda ilegível mantém o aviso. | — |
| `Recalcular` (button) | clique | refreshChainPreview: novo account-chain:preview-launch para "Automática (cadeia)" (cada prévia cria uma proposta launch no main; a anterior, que sai da tela, é apagada por account-chain:discard-preview). (desabilitado: só com "Automática (cadeia)" sem problema de conta) | Prévia não pronta deixa "A cadeia está escolhendo a conta…". | — |
| `onClick={() => void criar()}` (button) | clique | criar: cli-accounts:create (no Openia também cli-accounts:set-secret, desfeito com remove se a chave falhar), recarrega a lista e seleciona a conta nova. (desabilitado: nome vazio, salvando ou lista ilegível) | Recusa: erro em texto. IPC rejeitado: "Criando…" fica preso (try sem catch). | — |
| `Cancelar` (button) | clique | Fecha o cadastro de conta e limpa o erro. | Sem falha própria. | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Cada prévia de "Automática (cadeia)" (inclusive Recalcular) cria uma proposta e uma checagem de login no main. | médio | `3e991f95-497e-81b4-ac92-d7db960c9ae0` |

### Preset de agente no configurador

- **ID:** `agent-preset-fields` · **Dono:** `src/features/canvas/components/AgentPresetFields.tsx`
- **Persistência:** processo principal: SQLite (agent-presets); preset ativo e contexto editado: só em memória
- **IPC:** `agent-presets:list`, `agent-presets:save`, `agent-presets:delete`
- **Depende de:** `useAgentConfig`, `useAgentPresets`, `FelixoSelect`, `agent-preset`
- **Sobreposição:** Sem camada própria: dentro dos campos do agente (sidebar ou HandoffDialog); o select abre em portal z 1000.
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/canvas/services/agent-preset.test.ts`, `src/features/canvas/components/AgentPresetFields.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Select com os presets nativos e os salvos; detalhes recolhidos com contexto inicial e "salvar como preset". |
| empty | Sem presets salvos: só os nativos e "Nenhum (configurar à mão)". |
| error | error do useAgentPresets (salvar ou excluir recusado) em vermelho. |
| pending | "Salvando…" no botão enquanto salva. |
| disabled | Salvar como preset sem nome, sem agente ou com o Openia (launcher). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Preset de agente"` (select) | clique | applyPreset: preenche agente, modelo, esforço, fast, yolo, projeto (pelo cwd) e contexto inicial; "Nenhum" volta ao manual. | Sem falha própria; preset de outra CLI troca o agente e zera a conta escolhida. | — |
| `Salvar como preset` (button) | clique | saveAsPreset → agent-presets:save; o evento felixo:agent-presets-changed atualiza as outras instâncias e o preset salvo vira o ativo. (desabilitado: nome vazio, saving, sem agente ou com o Openia) | Recusa: error em vermelho. IPC rejeitado: try/finally sem catch, sem aviso. | — |
| `Duplicar` (button) | clique | duplicate(active) → agent-presets:save com nome numerado; a cópia não vira a ativa. (desabilitado: some sem preset ativo) | Recusa: error em vermelho. | — |
| `Excluir` (button) | clique | remove(active.id) → agent-presets:delete sem confirmação; deu certo, o formulário volta ao manual. (desabilitado: some sem preset ativo ou com preset nativo) | Recusa: error em vermelho. | — |

### Pastas que o agente pode usar (Claude, Codex e Gemini)

- **ID:** `agent-folders-field` · **Dono:** `src/features/canvas/components/AgentFoldersField.tsx`
- **Persistência:** não é lembrado entre aberturas; só o preset guarda (campo pastas) e a exportação leva apenas o modo de cada uma
- **IPC:** `fetch-all:pick-roots`
- **Depende de:** `useAgentConfig`, `agent-folders`, `agent-folder-args`
- **Sobreposição:** Sem camada própria: dentro dos campos do agente (sidebar ou HandoffDialog) e da edição do preset (Presets de agente).
- **Testes:** `src/features/canvas/services/agent-folders.test.ts`, `electron/services/agent-folder-args.test.cjs`, `src/features/canvas/components/AgentConfigFields.test.tsx`, `src/features/canvas/components/tools/AgentPresetsPanel.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Lista de pastas, cada uma com um select "Só ler" ou "Ler e alterar"; padrão é lista vazia (nenhum acesso extra). Claude: --add-dir, e "Só ler" soma --disallowedTools Edit. Codex: --add-dir só em "Ler e alterar" (o sandbox já lê fora do projeto). Gemini: --include-directories nos dois modos, com aviso de que "Só ler" não é imposto. O contexto inicial lista as pastas. |
| empty | Sem pastas: só o botão Adicionar pasta. |
| error | Pasta recusada (raiz, sistema, rede, relativa; no Gemini, vírgula no nome) ou seletor indisponível: texto em vermelho. Pasta que sumiu ou virou atalho para rede ou sistema não é liberada ao abrir, com aviso no terminal. |
| pending | Sem estado de espera próprio. |
| disabled | Sem estado desabilitado; com yolo ligado aparece o aviso de que a lista não protege nada. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Adicionar pasta` (button) | clique | fetch-all:pick-roots com título próprio abre o seletor nativo (não concede acesso de projeto); cada pasta válida entra como "Só ler". | Pasta inválida ou seletor falhando mostra a mensagem; nada é adicionado. | — |
| `aria-label={`Remover ${folder.path}`}` (button) | clique | Tira a pasta da lista do próximo lançamento. | Sem falha própria. | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| No Gemini o "Só ler" não é imposto. | baixo | `3fa91f95-497e-8168-bbea-d083896f534a` |

### Pedido de agente para abrir página

- **ID:** `agent-browser-request-card` · **Dono:** `src/features/canvas/components/AgentBrowserRequestCard.tsx`
- **Persistência:** processo principal: fila de pedidos de agente (pasta agent-requests)
- **IPC:** `agent-browser:list-requests`, `agent-browser:decide`, `agent-browser:requests`, `agent-browser:open-webpage`
- **Depende de:** `agent-browser-request`, `describeLinkDestination`, `floating-layer`, `window.felixo.canvas`
- **Sobreposição:** fixed inset-x-0 top-4 z-50, centralizado (max-w-md), pointer-events só no cartão; acima da topbar (18), da gaveta (20/30) e dos painéis, abaixo dos modais (60). data-felixo-floating-layer: clicar nele não fecha a gaveta. Não rouba o foco.
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarPedidoDeNavegadorDoAgente`, `src/features/canvas/components/agent-browser-request.test.ts`, `electron/services/agent-browser-ipc-handlers.test.cjs`, `src/features/shared/focus/floating-layer.test.ts`, `scripts/canvas-smoke-links.cjs` → `criarSessaoDeLinks`, `src/features/canvas/components/AgentBrowserRequestCard.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Pedido mais antigo com origem, host e endereço inteiro (caixa com rolagem), sugestão do agente destacada e "+N na fila". Montado no App: aparece no canvas e no chat. |
| empty | Sem pedido pendente: não renderiza. |
| error | Decisão recusada: role="alert" preso ao pedido que falhou. |
| pending | busy ou nos 600 ms depois de trocar de pedido (BROWSER_REQUEST_ARM_MS): botões desabilitados. |
| denied | Endereço recusado pela política (describeLinkDestination): "Endereço recusado: …" e só Recusar. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Abrir no navegador` (button) | clique | agent-browser:decide (externo): o main abre o endereço no navegador do sistema, se o pedido gravado ainda for o mostrado. (desabilitado: busy, janela de 600 ms ou endereço recusado) | Recusa ou pedido mudado: role="alert"; o segundo clique de um duplo clique é ignorado. | — |
| `Abrir como Página Web` (button) | clique | agent-browser:decide (embutido): o main emite agent-browser:open-webpage e o canvas cria o bloco Página Web; o pedido fica "aceito" com o modo escolhido. Na tela do chat (onOpenCanvas) o mesmo botão vira "Ir para o canvas": só troca de tela, sem decidir; o pedido espera lá. (desabilitado: busy, janela de 600 ms ou endereço recusado) | Recusa: role="alert". | `scripts/canvas-smoke-links.cjs` → `criarSessaoDeLinks` |
| `onClick={onChoose([request], null)}` (button) | clique | Recusar: agent-browser:decide (null) marca o pedido como recusado e o cartão passa ao próximo. (desabilitado: busy ou janela de 600 ms) | Recusa: role="alert"; duplo clique decide só o pedido visto. | `scripts/canvas-smoke-links.cjs` → `criarSessaoDeLinks` |
| `Recusar todos` (button) | clique | Recusa todos os pedidos em série (um agent-browser:decide por pedido). (desabilitado: busy, janela de 600 ms; só com fila) | Para no primeiro que falhar e mostra o erro dele. | — |

### Pedido de agente para olhar uma Página Web

- **ID:** `agent-webpage-inspect-card` · **Dono:** `src/features/canvas/components/AgentWebpageInspectCard.tsx`
- **Persistência:** processo principal: fila de pedidos de agente (pasta agent-requests); capturas em agent-captures por 24 h
- **IPC:** `agent-webpage:list-requests`, `agent-webpage:decide`, `agent-webpage:requests`
- **Depende de:** `agent-browser-request`, `webpage-guest-registry`, `floating-layer`, `window.felixo.canvas`
- **Sobreposição:** fixed inset-x-0 bottom-4 z-50, centralizado (max-w-md), pointer-events só no cartão; embaixo para não cobrir o cartão de abertura (top-4). data-felixo-floating-layer. Não rouba o foco.
- **Testes:** `electron/services/agent-webpage-inspect-ipc-handlers.test.cjs`, `src/features/canvas/services/webpage-guest-registry.test.ts`, `src/features/canvas/components/AgentWebpageCards.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Pedido mais antigo com origem, endereço da página (sem query nem hash; acompanha a navegação e o bloco abrindo ou fechando), perfil do bloco, o que o agente recebe e "+N na fila". Montado no App. |
| empty | Sem pedido pendente: não renderiza. |
| error | Decisão recusada ou webContents que não é webview da janela: role="alert" preso ao pedido que falhou. |
| pending | busy ou nos 600 ms depois de trocar de pedido (BROWSER_REQUEST_ARM_MS): botões desabilitados. |
| denied | Bloco que não está aberto no canvas (sem guest no registro): só Recusar. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={onClick(true)}` (button) | clique | Permitir: agent-webpage:decide (aprovar) com o webContentsId do bloco; o main confere que é um webview da janela e grava a captura ou o DOM no pedido, uma vez. (desabilitado: busy ou janela de 600 ms; some quando o bloco não está aberto) | Recusa, pedido mudado ou guest inválido: role="alert"; o segundo clique de um duplo clique é ignorado. | — |
| `onClick={onClick(false)}` (button) | clique | Recusar: agent-webpage:decide (aprovar false) marca o pedido como recusado pela pessoa. (desabilitado: busy ou janela de 600 ms) | Recusa: role="alert". | — |

### Pedido de agente para clicar e digitar numa Página Web

- **ID:** `agent-webpage-act-card` · **Dono:** `src/features/canvas/components/AgentWebpageActCard.tsx`
- **Persistência:** processo principal: fila de pedidos (pasta agent-requests; o texto digitado é apagado no desfecho); a sessão curta só na memória do app
- **IPC:** `agent-webpage-act:list-requests`, `agent-webpage-act:decide`, `agent-webpage-act:requests`
- **Depende de:** `agent-browser-request`, `webpage-guest-registry`, `floating-layer`, `window.felixo.canvas`
- **Sobreposição:** fixed inset-x-0 bottom-28 z-50, centralizado (max-w-md), pointer-events só no cartão; acima do cartão de olhar (bottom-4). data-felixo-floating-layer. Não rouba o foco.
- **Testes:** `electron/services/agent-webpage-act-ipc-handlers.test.cjs`, `src/features/canvas/components/AgentWebpageCards.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Pedido mais antigo com origem, endereço da página (sem query nem hash; acompanha a navegação e o bloco abrindo ou fechando), perfil do bloco, o que o agente quer (clicar em x,y ou digitar N caracteres, nunca o texto) e "+N na fila". Montado no App. |
| empty | Sem pedido que precise da pessoa: não renderiza. Dentro da sessão curta o main atende sozinho e o cartão não aparece. |
| error | Decisão recusada, confirmação faltando ou webContents que não é webview da janela: role="alert" preso ao pedido. |
| pending | busy ou nos 600 ms depois de trocar de pedido ou de estado do campo: botões desabilitados. |
| denied | Bloco que não está aberto no canvas: só Recusar. Campo de senha, de pagamento ou quadro interno: o cartão pede "Confirmar neste campo" a cada digitação, mesmo na sessão. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={onClick(true)}` (button) | clique | Permitir por 5 min (ou Confirmar neste campo): agent-webpage-act:decide abre a sessão curta do bloco e atende o pedido; num campo sensível só digita com confirmarCampo. (desabilitado: busy ou janela de 600 ms; some quando o bloco não está aberto) | Recusa, pedido mudado, confirmação faltando ou guest inválido: role="alert"; o segundo clique de um duplo clique é ignorado. | — |
| `onClick={onClick(false)}` (button) | clique | Recusar: agent-webpage-act:decide (aprovar false) marca o pedido como recusado pela pessoa e não abre sessão. (desabilitado: busy ou janela de 600 ms) | Recusa: role="alert". | — |

### Faixa de retomada do terminal

- **ID:** `terminal-resume-banner` · **Dono:** `src/features/canvas/services/terminal-resume-banner.ts`
- **Persistência:** canvas salvo (dados do nó): agentSession, resumeFailure e previousAgentSession; sessionStorage felixo:canvas-terminal-run (resumeChoice desta execução, não vai ao disco)
- **IPC:** `pty:cli-versions`, `pty:list-sessions`, `pty:session`, `pty:spawn`
- **Depende de:** `explainAgentResume`, `describeAgentResumeForPerson`, `chosenSessionPatch`, `CanvasView.handleChooseResumeSession`, `resolveTerminalRelaunch`, `CanvasView.handleResumeAction`, `CanvasView.relaunchTerminal`, `terminal-run-registry`, `TerminalNode e TerminalDrawer (renderizam os botões)`
- **Sobreposição:** Sem camada própria: faixa amarela no cartão do bloco e abaixo do cabeçalho da gaveta, no fluxo do conteúdo; quem a anuncia ao leitor de tela é a região viva invisível do cartão.
- **Testes:** `src/features/canvas/services/terminal-resume-banner.test.ts`, `src/features/canvas/components/TerminalNode.faixas.test.tsx`, `src/features/canvas/services/agent-session.test.ts`, `src/features/canvas/services/agent-resume-capability.test.ts`, `src/features/canvas/services/agent-cli-versions.test.ts`, `src/features/canvas/services/terminal-run-registry.test.ts`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarTerminalMinimoComRetomada`

| Estado | Quando |
| --- | --- |
| normal | Sem faixa: plano exato, lista automática sem conversa associada, conversa nova ou escolha já feita (buildTerminalResumeBanner devolve null). |
| empty | Registro de conversa ilegível: a faixa sai sem o alvo (agente · pasta · quando · conta). |
| error | A CLI recusou a conversa (expired ou auth): failure, aparece mesmo com o agente de pé; ganha Tentar retomar de novo quando a falha é o único obstáculo e Dispensar aviso com o processo vivo. |
| pending | Plano "pending" (pasta, conta ou agente divergente; CLI sem retomada por ID, como o Gemini anterior à 0.57) com bloco sem processo, processo encerrado ou Reiniciar revelado: "aguardando escolha" e Escolher outra conversa… (só com CLI que retoma pelo ID e bloco com pasta), Escolher na lista (/resume) ou Abrir conversa nova. No cartão com menos de 240 px de altura a faixa é uma linha (título e Ver opções, que abre a gaveta com as ações) e o selo "aguardando escolha" sai da prévia. |
| success | Escolha gravada: a faixa some e o bloco (re)sobe com /resume, conversa nova ou a retomada exata. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| Nenhum smoke mostra a faixa nem clica nos botões dela (cartão ou gaveta); o store falso não a reproduz. | médio | `3eb91f95-497e-811b-8eb0-e620c6f37e21` |
| O relançamento automático do Codex (auto-update) não respeita a escolha feita na faixa. | médio | `3eb91f95-497e-8178-bc58-cd545a4f4cc8` |

### Lista de conversas da faixa de retomada

- **ID:** `terminal-resume-picker` · **Dono:** `src/features/canvas/components/ResumeSessionPicker.tsx`
- **Persistência:** canvas salvo (dados do nó): agentSession, cwd e previousAgentSession gravados pela conversa escolhida; a lista em si não é guardada: lida do disco a cada abertura e descartada ao fechar
- **IPC:** `pty:list-sessions`
- **Depende de:** `listAgentSessions (agent-session-discovery.cjs, os mesmos leitores e a mesma regra de pasta da descoberta)`, `PtyProcessManager.listAgentSessions (ambiente da conta do bloco)`, `loadAgentSessionList`, `chosenSessionPatch`, `CanvasView.handleChooseResumeSession`
- **Sobreposição:** Sem camada própria: abre dentro da faixa de retomada, no fluxo do conteúdo do cartão ou da gaveta.
- **Testes:** `src/features/canvas/services/terminal-resume-banner.test.ts`, `src/features/canvas/services/agent-session-list.test.ts`, `electron/services/agent-session-discovery.test.cjs`, `electron/services/pty-ipc-handlers.test.cjs`, `scripts/canvas-smoke-conversas.cjs` → `checarListaDeConversas`

| Estado | Quando |
| --- | --- |
| normal | Aberta por "Escolher outra conversa…": grupo "Nesta pasta" (as conversas que a retomada exata aceita) e "Em outras pastas da conta" (a pasta aparece depois da data), até 8 por grupo, da mais recente para a mais antiga. Cada linha tem data, pasta e um nome curto (título da CLI ou começo da primeira mensagem, até 60 letras; o nome inteiro sai no tooltip); nenhum ID. Conversa sem mensagem nem resposta não entra. |
| loading | "Procurando conversas…" enquanto o processo principal lê o disco (pty:list-sessions). |
| empty | "Nenhuma outra conversa encontrada nesta conta." (a conta é a do bloco: o perfil dela, ou o login do sistema). |
| error | "Não foi possível listar as conversas agora." (sem ponte, conta inválida ou erro de leitura); as outras saídas da faixa seguem valendo. |
| success | Conversa escolhida: vira a associada ao bloco (a anterior fica em previousAgentSession), o bloco passa à pasta dela e sobe retomando pelo ID. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => choose(session)}` (button) | clique | Escolhe a conversa: de outra pasta pede confirm ("O bloco passa a abrir nessa pasta"); com processo vivo pede o confirm do Reiniciar; depois onChooseResumeSession → handleChooseResumeSession grava chosenSessionPatch (agentSession, cwd, previousAgentSession; limpa resumeFailure e resumeChoice) e relança por relaunchTerminal. | Cancelar qualquer confirm não grava nada. Se a CLI recusar a conversa, onResumeFailure grava a falha e a faixa volta com o motivo. | — |
| `Fechar lista` (button) | clique | Fecha a lista sem gravar nada, devolve o foco a quem a abriu; a faixa e o bloco seguem como estavam. | Sem falha própria. | — |

### Ciclo do processo PTY no renderer

- **ID:** `terminal-pty-session` · **Dono:** `src/features/canvas/terminal/terminal-session-store.ts`
- **Persistência:** processo principal: PTY vivo, reanexado por canvas:<id> (reuseExisting) depois de recarregar ou voltar do chat; ao ir ao Chat, o provider chama detachAll (xterms, timers e rotas da ponte soltos, sem pty:kill); memória do renderer: xterm e scrollback (o main reemite o buffer de replay no reanexo; result.replayTruncated avisa quando o replay cortou o começo); processo principal: arquivo em disco da saída inteira (pty-output-archive.cjs, 14 dias)
- **IPC:** `pty:spawn`, `pty:write`, `pty:resize`, `pty:kill`, `pty:data`, `pty:flow`, `pty:exit`, `pty:session`, `context-file:write`, `context-file:path-typed`, `context-file:release`, `files:save-attachment`, `files:save-clipboard-image`
- **Depende de:** `TerminalSessionProvider`, `pty-event-router`, `resume-outcome-detector`, `terminal-input`, `terminal-screen-state`, `terminal-scrollback`, `context-file-delivery`, `xterm (FitAddon, WebLinksAddon)`
- **Sobreposição:** Não renderiza superfície própria: o elemento xterm é anexado ao cartão ou à gaveta (attach limpa o container antes, para não empilhar terminais).
- **Testes:** `src/features/canvas/terminal/terminal-session-store.test.ts`, `src/features/canvas/terminal/terminal-flow-control.test.ts`, `electron/services/pty-data-batcher.test.cjs`, `src/features/canvas/terminal/terminal-session-store.test.ts`, `src/features/canvas/terminal/terminal-url-regex.test.ts`, `src/features/canvas/terminal/pty-event-router.test.ts`, `src/features/canvas/terminal/terminal-output-coalescing.test.ts`, `src/features/canvas/terminal/terminal-screen-state.test.ts`, `src/features/canvas/terminal/terminal-scrollback.test.ts`, `src/features/canvas/terminal/canvas-context-e2e.test.ts`, `electron/services/pty-ipc-handlers.test.cjs`, `electron/services/pty-process-manager.test.cjs`, `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia`

| Estado | Quando |
| --- | --- |
| normal | working (tela mudando além do spinner) ou idle (1,5 s sem mudança significativa e sem banner de ocupado): PTY canvas:<id> de pé. |
| loading | starting: xterm criado e pty:spawn pedido, até a primeira saída ou o retorno do spawn. |
| error | Spawn recusado (result.ok false) com a mensagem do main; saída sem saída em menos de 5 s: "O comando … encerrou sem produzir saída."; sem ponte: "Bridge PTY indisponível."; pedaço que o xterm recusou (acima de 50 MB pendentes): aviso com os caracteres descartados, que estão no Histórico arquivado, e o fim do processo segue normal. |
| pending | waiting_approval: tela parada que parece aprovação (looksLikeApprovalPrompt). |
| success | exited com código 0; reanexo (result.reused) não reenvia o texto inicial nem vigia retomada. |
| denied | Conta de outra sessão viva (PTY_SESSION_ACCOUNT_MISMATCH), conta inexistente ou ticket da cadeia recusado: spawn recusado com código. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| Falha do pty:write do texto inicial é engolida (.catch vazio). | médio | `3d791f95-497e-81cd-b05c-c9d6370c81a3` |
| O erro de spawn só diz para verificar instalação e autenticação; o diagnóstico da CLI não aparece na interface. | baixo | `3e291f95-497e-8109-8851-e4ff2193c4db` |
| O scrollback do xterm encolhe o histórico; não há arquivo em disco nem "carregar mais". | baixo | `3e991f95-497e-810b-9f94-ed5201606718` |
| Limitação aceita (decisão do Felipe, 17/11/2026): quem usa só o teclado não abre um link do terminal. O menu de destino só abre com o mouse: Ctrl/Cmd+clique sobre o link (linkEvents.activate, terminal-session-store.ts:765-776) ou clique direito e tecla de menu, que só agem com um link sob o ponteiro (hoveredLink, terminal-session-store.ts:779-781 e 1283-1292). O handler de teclas do xterm (:1052) não abre link. | médio | `41b91f95-497e-81c9-b12f-edb0b8ed0b2d` |

### Provedor e carregamento do runtime de terminal

- **ID:** `terminal-session-runtime` · **Dono:** `src/features/canvas/terminal/TerminalSessionProvider.tsx`
- **Persistência:** nenhuma (o store vive enquanto o CanvasView estiver montado)
- **IPC:** nenhum
- **Depende de:** `TerminalSessionContext`, `DeferredTerminalSessionStore`, `MockTerminalSessionStore`, `useTerminalSessions`
- **Sobreposição:** Não renderiza superfície: só fornece o contexto do store aos blocos, à gaveta e aos painéis.
- **Testes:** `src/features/canvas/terminal/deferred-terminal-session-store.test.ts`, `src/features/canvas/terminal/deferred-terminal-session-store.test.ts`, `scripts/canvas-smoke.cjs` → `checarReloadSemDuplicacao`

| Estado | Quando |
| --- | --- |
| normal | Um store para o canvas inteiro: DeferredTerminalSessionStore importa terminal-session-store na primeira chamada; com window.felixo.devtools.mockPty, MockTerminalSessionStore (smoke da sessão A). |
| loading | Import do runtime em andamento: snapshots vazios e ensure/restart enfileirados na mesma promessa. |
| error | Import falhou: só console.error; o bloco fica sem sessão e sem mensagem. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| O store falso do smoke A diverge do real (sem faixa, sem retomada). | médio | `3eb91f95-497e-811b-8eb0-e620c6f37e21` |

### Vigia da retomada recusada

- **ID:** `terminal-resume-watch` · **Dono:** `src/features/canvas/terminal/resume-outcome-detector.ts`
- **Persistência:** canvas salvo (dados do nó): resumeFailure, via onResumeFailure
- **IPC:** `pty:data`, `pty:exit`
- **Depende de:** `terminal-session-store (watchResumeOutcome, watchResumeExit)`, `resumeFailurePatch`, `CanvasView.handleResumeFailure`
- **Sobreposição:** Não renderiza superfície: o desfecho aparece pela faixa de retomada.
- **Testes:** `src/features/canvas/terminal/resume-outcome-detector.test.ts`, `src/features/canvas/terminal/terminal-session-store.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Spawn sem argumentos de retomada, ou reanexo a PTY vivo: sem vigia. |
| error | Frase de recusa com o ID tentado na linha (expired) ou de login (auth); no Gemini só com o código de saída medido: onResumeFailure grava resumeFailure no nó. |
| pending | Vigiando a saída do spawn de retomada por até 30 s (RESUME_FAILURE_WINDOW_MS) ou até a primeira tecla da pessoa. |
| success | A janela passa sem frase de recusa: a retomada vale. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| A tela de login do Codex e o onboarding do Claude não são reconhecidos como recusa. | médio | `3eb91f95-497e-817d-baf1-fbf8f400f399` |
| As frases de retomada recusada ainda não vêm do vocabulário de falhas extraído das CLIs. | baixo | `3eb91f95-497e-8175-ac71-d0cf6e878ecd` |
| Sem E2E com a CLI real nos três sistemas (só o detector puro e o store com PTY falso). | médio | `3eb91f95-497e-813b-9b1e-e0710ab60372` |

### Envio de texto ao terminal (Enter)

- **ID:** `terminal-submission` · **Dono:** `src/features/canvas/terminal/terminal-input.ts`
- **Persistência:** nenhuma
- **IPC:** `pty:write`, `context-file:write`
- **Depende de:** `terminal-session-store (sendText, scheduleInitialText)`, `terminal-submission`, `prompt-insertion`
- **Sobreposição:** Não renderiza superfície.
- **Testes:** `src/features/canvas/terminal/terminal-input.test.ts`, `src/features/canvas/terminal/terminal-submission.test.ts`, `src/features/canvas/terminal/prompt-origins-e2e.test.ts`, `scripts/canvas-smoke-prompts.cjs` → `criarSessaoDePrompts`

| Estado | Quando |
| --- | --- |
| normal | Prompt com quebra final pede execução: texto e "\r" vão separados ao PTY (splitTerminalSubmission), com uma volta de render entre eles. |
| pending | Sem quebra final é rascunho: o texto fica digitado na entrada da CLI e quem envia é a pessoa (painéis de prompts e skills). |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| Falta conferir no app empacotado que Inserir/combinar entrega exatamente um Enter na PTY. | médio | `3d791f95-497e-81bf-a6c7-efef573d87ae` |
| Os avisos automáticos (ligar .md, colaboração, renomear) ainda enviam com Enter. | baixo | `3eb91f95-497e-8126-8750-d9834c65f306` |

### Registro de terminais desta execução

- **ID:** `terminal-run-registry` · **Dono:** `src/features/canvas/services/terminal-run-registry.ts`
- **Persistência:** sessionStorage felixo:canvas-terminal-run (cai para memória se falhar)
- **IPC:** nenhum
- **Depende de:** `window.sessionStorage`, `CanvasView (captureRestored, applyChoices, recordNodePatch, forgetAgentSessions, acceptAgentSession, markStarted)`
- **Sobreposição:** Não renderiza superfície.
- **Testes:** `src/features/canvas/services/terminal-run-registry.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Guarda os blocos iniciados, os restaurados do disco, a escolha transitória da faixa e as conversas esquecidas desta execução da janela. |
| empty | Storage ausente ou conteúdo ilegível: começa vazio, nunca lança. |
| error | sessionStorage bloqueado ou cheio: segue só em memória (sobrevive à ida ao chat, não ao recarregamento). |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| Nenhum smoke recarrega a interface com um agente restaurado e retomada pendente para provar o "holdable" e a escolha reaplicada. | baixo | `3eb91f95-497e-811b-8eb0-e620c6f37e21` |

### Status do terminal e notificação

- **ID:** `terminal-status-notification` · **Dono:** `src/features/canvas/terminal/notification-category.ts`
- **Persistência:** localStorage felixo:notification-history; localStorage felixo:notification-preferences
- **IPC:** nenhum
- **Depende de:** `useSessionSnapshots`, `session-notifications (getActionRequiredNodeIds)`, `canvas-notifications`, `notification-history-storage`, `notification-preferences`, `CanvasView (histórico e borda)`, `NotificationsPanel`
- **Sobreposição:** Sem superfície própria: a borda é classe no wrapper do nó (felixo-notify-<categoria>) e a lista mora no painel de notificações.
- **Testes:** `src/features/shared/ipc/ipc-failures-2.test.ts`, `src/features/canvas/terminal/notification-category.test.ts`, `src/features/canvas/terminal/session-notifications.test.ts`, `src/features/canvas/terminal/canvas-notifications.test.ts`, `src/features/canvas/services/notification-history-storage.test.ts`, `src/features/canvas/services/notification-preferences.test.ts`, `scripts/canvas-smoke-moldura.cjs` → `checarBordaDeNotificacao`

| Estado | Quando |
| --- | --- |
| normal | snapshot → categoria: idle e exited 0 = "Terminou"; exited diferente de 0 e error = "Falhou"; o resto = "Precisa de resposta"; a cor vem do token --felixo-notify-<categoria>. |
| empty | Sem notificação não lida no nó: sem borda; abrir o terminal marca as dele como lidas. |
| error | exited com código diferente de 0: categoria "Falhou" e borda correspondente. |
| pending | Um terminal passa a idle, exited ou waiting_approval (isActionRequired): entra uma notificação não lida, com som se ligado, e a borda da categoria no nó. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| Badge "trabalhando" grudado com o terminal parado. | médio | `3d791f95-497e-8190-84e0-df5328591a14` |

## Ferramentas e painéis

### Busca de blocos (Pesquisar)

- **ID:** `tool-search` · **Dono:** `src/features/canvas/components/tools/SearchPanel.tsx`
- **Persistência:** nenhuma para o termo (useSearchQuery é useState: fechar o painel apaga a busca); localStorage felixo:canvas-panel-width:search e felixo:canvas-panel-height:search (moldura)
- **IPC:** nenhum
- **Depende de:** `useSearchQuery`, `useSearchInputFocus`, `CanvasPanel`, `focusNode (CanvasView)`
- **Sobreposição:** CanvasPanel absolute z-20 (z-30 com foco dentro), top-16, left = 1rem + largura viva da sidebar; abaixo da sidebar (26, salvo quando a gaveta aperta e o painel avança sobre ela, até o trilho, em z-30), dos toasts/overlay isBusy (50), dos diálogos (60) e do FelixoSelect (1000); mesmo z da lista Elementos (z-20, direita). Porte sm; a largura visual é limitada à viewport em telas estreitas.
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarBuscaDeBlocos`, `src/features/canvas/components/tools/SearchPanel.test.tsx`, `scripts/canvas-smoke.cjs` → `checarFocoAoAbrirFerramenta`, `scripts/canvas-smoke.cjs` → `checarPainelNosDoisEixos`, `scripts/canvas-smoke.cjs` → `checarElementosAbertosEmViewportsCriticos`, `scripts/canvas-smoke-onboarding.cjs` → `sb6`

| Estado | Quando |
| --- | --- |
| normal | aberta pelo botão Buscar do rail, pelo campo da barra superior ou por Ctrl/Cmd+K; o campo recebe o foco (useSearchInputFocus), também quando o pedido chega com o painel já aberto ou recolhido (expande e seleciona o termo), e a lista mostra os blocos cujo label, nome de arquivo, texto ou comando contém o termo, com um trecho do texto encontrado |
| empty | termo preenchido sem correspondência: "Nenhum bloco encontrado."; campo vazio: lista vazia, sem aviso |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => onFocusNode(hit.id)}` (button) | clique | focusNode do CanvasView: centraliza o bloco na área livre com zoom 1,2 e marca só ele como selecionado; o painel continua aberto | bloco removido entre a busca e o clique: focusNode não acha o nó e não faz nada (sem aviso) | — |

### Projetos (lista)

- **ID:** `tool-projects` · **Dono:** `src/features/canvas/components/tools/ProjectsPanel.tsx`
- **Persistência:** processo principal: lista de projetos (projects:save / projects:delete), a mesma do menu de terminais; pastas abertas para navegar ficam só na memória do processo principal (até fechar o app ou limpar o canvas); localStorage felixo:canvas-panel-width:projects e felixo:canvas-panel-height:projects
- **IPC:** `projects:list`, `projects:pick-folder`, `projects:pick-browse-folder`, `projects:detect-repos`, `projects:save`, `projects:delete`
- **Depende de:** `useCanvasProjects (removeProjectFolder, reloadProjects)`, `sortProjectsByName`, `FolderBrowser`, `CanvasPanel`
- **Sobreposição:** CanvasPanel absolute z-20 (z-30 com foco dentro), top-16, left = 1rem + largura viva da sidebar; abaixo da sidebar (26, salvo quando a gaveta aperta e o painel avança sobre ela, até o trilho, em z-30), dos toasts/overlay isBusy (50), dos diálogos (60) e do FelixoSelect (1000); mesmo z da lista Elementos (z-20, direita). Porte md; lista e navegador dividem a mesma moldura (trocar de vista não reanima nem refaz o foco)
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarProjetos`, `scripts/canvas-smoke-paineis.cjs` → `checarNotas`, `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/canvas/components/tools/projects-panel-order.test.ts`, `src/features/canvas/hooks/useCanvasProjects.test.ts`, `electron/services/projects-ipc-handlers.test.cjs`, `electron/services/projects-path-security.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | lista de projetos registrados em ordem alfabética (sortProjectsByName) e, abaixo, as pastas abertas para navegar nesta execução; abrir qualquer uma troca a lista pelo navegador de arquivos na mesma moldura (panelId project-browser); no alto, também "Clonar repositório" (tool-clone-repository) |
| loading | Adicionar pasta mostra "Adicionando…" enquanto busy |
| empty | sem projetos: "Nenhum projeto ainda."; sem pasta aberta, a seção "Pastas abertas" não aparece |
| error | falha ao adicionar, remover ou abrir pasta aparece na barra de status |
| pending | remoção em dois toques: a linha vira "Tirar <nome> da lista?" com Remover e Cancelar (pendingRemovalId) |
| disabled | Adicionar pasta desabilitado enquanto busy |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void addProject()}` (button) | clique | projects:pick-folder abre o seletor do sistema; projects:detect-repos registra a pasta (ou cada repositório filho de primeiro nível) com projects:save, pulando caminhos já registrados; relê a lista (projects:list) e avisa o canvas (onProjectsChanged → menu de terminais) (desabilitado: busy (adição em andamento)) | cancelar o seletor não faz nada; falha de projects:save ou rejeição de IPC aparece na barra de status | — |
| `onClick={() => void openFolder()}` (button) | clique | projects:pick-browse-folder abre o seletor do sistema e abre a pasta no navegador de arquivos, sem cadastrá-la como projeto | cancelar o seletor não faz nada; recusa (raiz do disco) ou rejeição aparece na barra de status | — |
| `onClick={() => void removeProject(project.id)}` (button) | clique | onRemoveFolder → useCanvasProjects.removeProjectFolder: tira o projeto da lista (projects:delete; nada sai do disco), relê a lista e avisa o canvas | remoção que falha avisa na barra de status em vez de a releitura mostrar o projeto de volta sem mensagem | — |
| `onClick={() => setPendingRemovalId(null)}` (button) | clique | desiste da remoção: a linha volta ao normal (pendingRemovalId = null) | sem falha própria (estado local) | — |
| `onClick={() => browse(project.path, project.name)}` (button) | clique | abre o navegador de arquivos na raiz do projeto | a falha ao listar aparece dentro do navegador | — |
| `onClick={() => setPendingRemovalId(project.id)}` (button) | clique | pede confirmação na própria linha (pendingRemovalId = id), sem window.confirm (desabilitado: transparente até hover/foco (invisível em toque)) | sem falha própria (estado local) | — |
| `onClick={() => browse(folder)}` (button) | clique | reabre no navegador de arquivos uma pasta já escolhida no seletor nesta execução | pasta que sumiu do disco: a falha ao listar aparece dentro do navegador | — |

### Notas (blocos do canvas e notas salvas)

- **ID:** `tool-notes` · **Dono:** `src/features/canvas/components/tools/NotesPanel.tsx`
- **Persistência:** processo principal: notas salvas (notes:save / notes:delete), as mesmas do chat; canvas salvo: blocos nota, desenho, Excalidraw e diagrama criados pelos botões Novo; localStorage felixo:canvas-panel-width:notes e felixo:canvas-panel-height:notes
- **IPC:** `notes:list`, `notes:save`, `notes:delete`
- **Depende de:** `CanvasPanel`, `addNode (CanvasView)`, `focusNode (CanvasView)`
- **Sobreposição:** CanvasPanel absolute z-20 (z-30 com foco dentro), top-16, left = 1rem + largura viva da sidebar; abaixo da sidebar (26, salvo quando a gaveta aperta e o painel avança sobre ela, até o trilho, em z-30), dos toasts/overlay isBusy (50), dos diálogos (60) e do FelixoSelect (1000); mesmo z da lista Elementos (z-20, direita). Porte sm; o conteúdo rola por dentro (overflow-auto)
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/canvas/services/debounced-save-queue.test.ts`

| Estado | Quando |
| --- | --- |
| normal | quatro listas dos blocos do canvas (nota, desenho, Excalidraw, diagrama) com botão de criar, e as notas salvas compartilhadas com o chat, editáveis no lugar |
| empty | cada lista tem seu aviso: "Nenhum bloco de nota no canvas.", "Nenhum bloco de desenho no canvas.", "Nenhum bloco Excalidraw no canvas.", "Nenhum bloco de diagrama no canvas.", "Nenhuma nota salva ainda." — este também quando notes:list falha (erro mascarado) |
| pending | edição de título ou conteúdo de nota salva espera 500 ms (SAVE_DEBOUNCE_MS) antes do notes:save; fechar o painel ou o app (pagehide) grava o pendente na hora |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={onAddNote}` (button) | clique | cria um bloco de nota vazio no canvas (addNode note), o mesmo fluxo do botão da barra; o bloco entra na lista de cima | sem falha própria no painel; a gravação do bloco é a do canvas | — |
| `title="Centralizar esta nota no canvas"` (button) | clique | focusNode: centraliza o bloco de nota com zoom 1,2 e seleciona só ele | bloco removido entre o render e o clique: nada acontece | — |
| `onClick={onAddDrawing}` (button) | clique | cria um bloco de desenho leve vazio no canvas (addNode drawing) | sem falha própria no painel; a gravação do bloco é a do canvas | — |
| `<Pencil size={16}` (button) | clique | focusNode: centraliza o bloco de desenho leve e seleciona só ele | bloco removido entre o render e o clique: nada acontece | — |
| `onClick={onAddExcalidrawDrawing}` (button) | clique | cria um bloco Excalidraw vazio no canvas (addNode excalidrawDrawing); o Excalidraw carrega sob demanda dentro do bloco | falha do chunk do Excalidraw aparece no bloco, não no painel | — |
| `<PenTool size={16}` (button) | clique | focusNode: centraliza o bloco Excalidraw e seleciona só ele | bloco removido entre o render e o clique: nada acontece | — |
| `onClick={onAddDiagram}` (button) | clique | cria um bloco Diagrama vazio no canvas (addNode diagram) | sem falha própria no painel; a gravação do bloco é a do canvas | — |
| `<Network size={16}` (button) | clique | focusNode: centraliza o bloco Diagrama e seleciona só ele | bloco removido entre o render e o clique: nada acontece | — |
| `onClick={() => void addSavedNote()}` (button) | clique | grava "Nova nota" com notes:save e só então a acrescenta à lista de notas salvas | falha de notes:save aparece no painel e a nota só entra na lista se foi gravada | — |
| `aria-label="Remover nota"` (button) | clique | cancela o salvamento pendente da nota, chama notes:delete e tira a nota da lista, sem confirmação | falha de notes:delete aparece no painel e a nota continua na lista | — |

### Modelos configurados

- **ID:** `tool-models` · **Dono:** `src/features/canvas/components/tools/ModelsPanel.tsx`
- **Persistência:** processo principal: modelos (models:delete), os mesmos do chat; localStorage felixo:canvas-panel-width:models e felixo:canvas-panel-height:models
- **IPC:** `models:list`, `models:delete`
- **Depende de:** `CanvasPanel`
- **Sobreposição:** CanvasPanel absolute z-20 (z-30 com foco dentro), top-16, left = 1rem + largura viva da sidebar; abaixo da sidebar (26, salvo quando a gaveta aperta e o painel avança sobre ela, até o trilho, em z-30), dos toasts/overlay isBusy (50), dos diálogos (60) e do FelixoSelect (1000); mesmo z da lista Elementos (z-20, direita). Porte sm
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarModelos`, `src/features/shared/ipc/ipc-failures.test.ts`

| Estado | Quando |
| --- | --- |
| normal | lista dos modelos configurados (nome, CLI e comando), só leitura e remover; criar continua no fluxo do chat |
| empty | "Nenhum modelo configurado." — também enquanto models:list não respondeu e quando falhou (não há estado de carregando nem de erro) |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void removeModel(model.id)}` (button) | clique | models:delete sem confirmação e relê a lista (models:list): o modelo some | falha ao remover ou ao recarregar a lista aparece no painel | — |

### Prompts (catálogo de automações)

- **ID:** `tool-prompts` · **Dono:** `src/features/canvas/components/tools/PromptsPanel.tsx`
- **Persistência:** processo principal: prompts personalizados e edições de preset (automations:save / automations:delete); arquivos .md que a pessoa exporta ficam onde ela escolher; importar grava pelos mesmos automations:save; canvas salvo: lastPromptInsertion do bloco de terminal (nome e origem, sem o corpo); arquivo temporário de contexto em <userData>/context-deliveries (context-file:write); localStorage felixo:canvas-panel-width:prompts e felixo:canvas-panel-height:prompts; localStorage felixo-ai-core.prompts-selected (prompts marcados); nenhuma para filtro e rascunho
- **IPC:** `automations:list`, `automations:save`, `automations:delete`, `context-file:write`, `pty:write`, `files:save-text`, `files:save-text-folder`
- **Depende de:** `CanvasPanel`, `insertPrompt (CanvasView)`, `terminal-session-store.sendText`, `prompt-overrides`, `prompt-composition`, `prompt-delivery-feedback`, `custom-automation-creation`, `prompt-markdown`, `PromptImportPreview`, `PromptGeneratorForm`, `defaultAutomations`, `FelixoSelect`
- **Sobreposição:** CanvasPanel absolute z-20 (z-30 com foco dentro), top-16, left = 1rem + largura viva da sidebar; abaixo da sidebar (26, salvo quando a gaveta aperta e o painel avança sobre ela, até o trilho, em z-30), dos toasts/overlay isBusy (50), dos diálogos (60) e do FelixoSelect (1000); mesmo z da lista Elementos (z-20, direita). Porte xl (o mais largo); disputa largura com a gaveta fixada; em janela pequena a lista Elementos vai para o puck
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarPromptEditadoNaLinha`, `scripts/canvas-smoke-paineis.cjs` → `checarPrompts`, `scripts/canvas-smoke-paineis.cjs` → `checarPromptsEmMarkdown`, `src/features/canvas/components/tools/PromptsPanel.test.tsx`, `src/features/shared/ipc/ipc-failures.test.ts`, `scripts/canvas-smoke-prompts.cjs` → `catalogo`, `scripts/canvas-smoke-prompts.cjs` → `combinacao`, `scripts/canvas-smoke-prompts.cjs` → `fallback`, `scripts/canvas-smoke-prompts.cjs` → `semTerminalAberto`, `src/features/canvas/terminal/prompt-origins-e2e.test.ts`, `src/features/canvas/services/prompt-composition.test.ts`, `src/features/canvas/services/prompt-delivery-feedback.test.ts`, `src/features/canvas/services/prompt-overrides.test.ts`, `src/features/canvas/services/custom-automation-creation.test.ts`, `src/features/canvas/services/prompt-markdown.test.ts`, `electron/services/file-export-ipc-handlers.test.cjs`, `src/features/shared/data/automations.test.ts`, `src/features/shared/types/prompt-insertion.test.ts`

| Estado | Quando |
| --- | --- |
| normal | catálogo agrupado por escopo (presets do app + personalizados) com filtro por texto; marcar vários monta uma única tarefa; presets só se editam pelo detalhe (Ver) |
| empty | filtro sem correspondência: os grupos somem sem aviso; sem seleção: "Nenhum prompt selecionado." |
| error | failed: "O terminal não confirmou o recebimento. Tente novamente." e o botão vira "Tentar de novo" até nova tentativa; gravação falha: "Não foi possível salvar este prompt. Tente novamente." por 2,5 s; lista que não carrega: aviso de que os prompts continuam guardados; rascunho recusado: mensagem do createCustomAutomation abaixo dele |
| pending | Inserir/Enviar conjunto aguardando a confirmação real do PTY: "Enviando…" e o botão travado (pendingId); rascunho sendo criado: "Criando…" |
| success | retorno role=status com data-felixo-delivery-feedback: sent "Digitado no terminal aberto. Revise e aperte Enter para enviar.", sent-inline (fallback sem arquivo de contexto, com aviso no bloco), copied "Sem terminal aberto — copiado para a área de transferência."; some em 2,5 s |
| disabled | Novo prompt com rascunho aberto; Enviar conjunto sem seleção ou enviando; Inserir enquanto aquele prompt envia; Criar prompt enquanto cria |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={startCustomAutomation}` (button) | clique | abre o rascunho local "Novo prompt" (escopo chat) acima da lista; nada é gravado ainda (desabilitado: já há um rascunho aberto (sem estilo visual de desabilitado)) | sem falha própria (estado local) | — |
| `onClick={() => openGenerator(null)}` (button) | clique | abre o gerador de prompts (PromptGeneratorForm) acima da lista: objetivo, contexto, formato de saída e, recolhidos, restrições e critério de aceite viram um prompt por modelo (montarPrompt), sem IA e sem rede, numa prévia editável; fecha o rascunho de Novo prompt | sem falha própria (estado local) | — |
| `onClick={() => openGenerator(prompt)}` (button) | clique | reabre o gerador com os campos de origem gravados no prompt (generator_fields); salvar atualiza esse mesmo prompt (desabilitado: só aparece em prompt personalizado que nasceu no gerador) | sem falha própria (estado local) | — |
| `aria-label="Cancelar novo prompt"` (button) | clique | descarta o rascunho sem gravar | sem falha própria (estado local) | — |
| `value={draft.scope}` (select) | clique | muda o escopo do rascunho (updateDraft); só vale ao criar | sem falha própria (estado local) | — |
| `onClick={() => void createDraftAutomation()}` (button) | clique | createCustomAutomation recusa texto vazio ("Preencha o texto do prompt para criá-lo."); senão automations:save e, com ok, o prompt entra na lista e o rascunho fecha (desabilitado: criação em andamento (isCreatingDraft)) | IPC recusado ou rejeitado: "Não foi possível criar este prompt. Tente novamente." abaixo do rascunho, que continua aberto | — |
| `onClick={() => setSelectedIds(new Set())}` (button) | clique | Desmarcar todos: esvazia a seleção, que fica gravada (localStorage) e volta igual ao reabrir o painel ou o app (desabilitado: some sem nenhum prompt marcado) | sem armazenamento, a seleção vale só até fechar o painel | `src/features/canvas/components/tools/PromptsPanel.test.tsx` |
| `onClick={() => void insertSelected()}` (button) | clique | composeSelectedPromptInsertion junta os marcados na ordem do catálogo e insertPrompt digita no terminal expandido, sem Enter, pelo arquivo de contexto (context-file:write) + pty:write; o cartão do bloco mostra os nomes combinados; sem terminal expandido, copia (desabilitado: nenhum prompt marcado ou envio em andamento) | PTY sem confirmação: "Tentar de novo" + aviso em vermelho; sem terminal aberto, clipboard que rejeita ou não existe vira o aviso em vermelho ('failed') | `scripts/canvas-smoke-prompts.cjs` → `combinacao` |
| `onClick={() => setDetailId(prompt.id)}` (button) | clique | troca a lista pelo detalhe do preset (PromptDetailPanel, panelId prompt-detail) na mesma moldura (desabilitado: só aparece em presets) | sem falha própria (estado local) | — |
| `onClick={() => void exportPrompts()}` (button) | clique | salva como .md (cabeçalho YAML com id, name, scope, description, updatedAt, origem e, nos prompts do gerador, gerador com os campos de origem + o texto intacto) os prompts marcados, ou o catálogo inteiro se nenhum estiver marcado: um prompt abre "Salvar como" (files:save-text); vários pedem uma pasta (files:save-text-folder) e nunca sobrescrevem arquivo existente | recusa ou erro do processo principal: a mensagem aparece em vermelho (role=status) acima da lista; cancelar o diálogo não mostra nada | — |
| `data-felixo-prompt-insert` (button) | clique | digita o prompt no terminal expandido sem Enter (autoSubmit false): grava o arquivo de contexto (context-file:write) e escreve a referência no PTY (pty:write); o cartão do bloco mostra o nome (data-felixo-last-prompt) e o canvas grava só a metadata (lastPromptInsertion); sem terminal expandido, copia o texto (desabilitado: aquele prompt está enviando) | PTY sem confirmação: "Tentar de novo" com aviso em vermelho; pasta de contexto indisponível: entrega inline (sent-inline) com aviso no bloco; clipboard que rejeita ou não existe vira o aviso em vermelho (nunca "copiado" sem copiar) | `scripts/canvas-smoke-prompts.cjs` → `catalogo` |
| `aria-label="Remover prompt"` (button) | clique | cancela o salvamento pendente, chama automations:delete e tira o prompt da lista, sem confirmação (desabilitado: só aparece em prompts personalizados) | falha ao apagar a automação avisa na barra de status e ela continua na lista | — |
| `value={prompt.scope}` (select) | clique | muda o escopo de um prompt personalizado; grava com debounce de 500 ms (automations:save) e o prompt muda de grupo | "Não foi possível salvar este prompt. Tente novamente." por 2,5 s no item; fechar antes de 500 ms grava o pendente na hora | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| com a gaveta aberta, clicar na sidebar a fecha (o smoke precisa fixá-la) | médio | `3eb91f95-497e-814a-8b2c-e471e09f6ff3` |
| o retorno failed ("Tentar de novo") nunca é exercitado: o smoke cobre sent, sent-inline e copied | médio | `3d791f95-497e-81cd-b05c-c9d6370c81a3` |
| Inserir e Enviar conjunto só foram clicados com a CLI roteirizada do smoke, não no app empacotado com CLI real | médio | `3d791f95-497e-81bf-a6c7-efef573d87ae` |

### Skills (biblioteca e skills próprias)

- **ID:** `tool-skills` · **Dono:** `src/features/canvas/components/tools/SkillsPanel.tsx`
- **Persistência:** processo principal: skills próprias (canvas:set-skills) e configuração da biblioteca — terceiros e ocultas (canvas:set-skills-settings); canvas salvo: lastPromptInsertion do bloco de terminal ao ativar; memória do CanvasView: availableSkillsRef (lista que o próximo agente recebe); localStorage felixo:canvas-panel-width:skills e felixo:canvas-panel-height:skills
- **IPC:** `canvas:get-skills`, `canvas:set-skills`, `canvas:list-available-skills`, `canvas:set-skills-settings`, `context-file:write`, `pty:write`
- **Depende de:** `CanvasPanel`, `activateSkill (CanvasView)`, `skills-panel-catalog (readSkillsCatalog, hideSkillId, restoreSkillId)`, `describeSkillActivationFeedback`, `terminal-session-store.sendText`
- **Sobreposição:** CanvasPanel absolute z-20 (z-30 com foco dentro), top-16, left = 1rem + largura viva da sidebar; abaixo da sidebar (26, salvo quando a gaveta aperta e o painel avança sobre ela, até o trilho, em z-30), dos toasts/overlay isBusy (50), dos diálogos (60) e do FelixoSelect (1000); mesmo z da lista Elementos (z-20, direita). Porte sm; a lista do sistema tem max-h-40 com rolagem interna e respiro para o anel de foco
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarSkills`, `src/features/shared/ipc/ipc-failures.test.ts`, `scripts/canvas-smoke-prompts.cjs` → `skill`, `scripts/canvas-smoke-prompts.cjs` → `gravado`, `src/features/canvas/components/tools/skills-panel-catalog.test.ts`, `electron/services/canvas-ipc-handlers.test.cjs`, `src/features/canvas/services/prompt-delivery-feedback.test.ts`, `src/features/canvas/terminal/prompt-origins-e2e.test.ts`

| Estado | Quando |
| --- | --- |
| normal | seção "Skills do sistema" (biblioteca do app + terceiros, a lista que todo agente novo recebe) com Ativar, ocultar, checkbox "Usar skills de terceiros" e a lista de ocultas recolhível; abaixo, as skills próprias da pessoa |
| empty | sem skills próprias: "Nenhuma skill sua ainda — …"; sem ocultas: "Nenhuma skill oculta. …" |
| error | Ativar sem confirmação do PTY: "O terminal não confirmou o recebimento. Tente novamente." até nova tentativa; canvas:set-skills-settings recusado: role=alert com a mensagem (erroSistema) |
| success | Ativar: retorno role=status "Digitada no terminal aberto. Revise e aperte Enter para enviar." ou "Sem terminal aberto — copiada para a área de transferência." por 2,5 s |
| disabled | Salvar sem nome ou sem caminho |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={startNew}` (button) | clique | abre o formulário (nome, caminho, descrição) com foco no nome | sem falha própria (estado local) | — |
| `onClick={() => void saveDraft()}` (button) | clique | nova: acrescenta a skill; edição: substitui; grava a lista com canvas:set-skills, relê o catálogo (canvas:list-available-skills) e avisa o CanvasView (onCatalogChange → availableSkillsRef) para o próximo agente já nascer com ela (desabilitado: nome ou caminho vazio) | a lista local só muda depois de canvas:set-skills gravar; falha restaura a lista e avisa na barra de status | — |
| `Cancelar` (button) | clique | fecha o formulário e descarta o rascunho | sem falha própria (estado local) | — |
| `data-felixo-skill-activate` (button) | clique | buildSkillActivationPrompt: digita no terminal expandido, sem Enter, a instrução de ler o arquivo da skill (context-file:write + pty:write); o cartão do bloco mostra o nome e o canvas grava lastPromptInsertion com source skill; sem terminal, copia | PTY sem confirmação: aviso em vermelho até nova tentativa; rejeição e clipboard recusado viram o aviso em vermelho; sem estado "enviando" nem trava de duplo clique | `scripts/canvas-smoke-prompts.cjs` → `skill` |
| `data-skill-action="ocultar"` (button) | clique | leva o foco ao mesmo botão da linha vizinha (ou a "Ocultas"), grava hiddenBuiltinIds com canvas:set-skills-settings e relê o catálogo: a skill sai da lista dos agentes novos | recusa: role=alert com a mensagem (ou "Não foi possível salvar a configuração das skills.") e o catálogo relido mostra o que está gravado | — |
| `aria-controls={listaOcultasId}` (button) | clique | abre/fecha a lista de skills ocultas (aria-expanded) | sem falha própria (estado local) | — |
| `data-skill-action="restaurar"` (button) | clique | tira o id de hiddenBuiltinIds (canvas:set-skills-settings) e relê o catálogo: a skill volta à lista dos agentes | recusa: role=alert com a mensagem e o catálogo relido | — |
| `title="Ativar: enviar ao terminal aberto (ou copiar)"` (button) | clique | mesma ativação da biblioteca para uma skill própria: digita a instrução no terminal expandido sem Enter, ou copia | PTY sem confirmação: aviso em vermelho na linha; rejeição do clipboard vira o aviso em vermelho; sem trava de duplo clique | — |
| `onClick={() => startEdit(skill)}` (button) | clique | abre o formulário preenchido com a skill (editingId) | sem falha própria (estado local) | — |
| `onClick={() => void removeSkill(skill.id)}` (button) | clique | tira a skill da lista e grava com canvas:set-skills, sem confirmação; relê o catálogo | falha de canvas:set-skills restaura a lista e avisa na barra de status | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| mesma disputa do Prompts: com a gaveta aberta e sem fixá-la, clicar na sidebar fecha a gaveta | médio | `3eb91f95-497e-814a-8b2c-e471e09f6ff3` |

### Source Control (Git)

- **ID:** `tool-git` · **Dono:** `src/features/canvas/components/tools/GitPanel.tsx`
- **Persistência:** repositório git no disco: init, commit, branch e remoto (fetch/pull/push); localStorage felixo:git:repos: último repositório e as até 8 pastas abertas; nenhuma para aba, arquivos desmarcados, filtro e explorador (fechar o painel zera); sem chave de largura/altura: a variante workspace não tem alças
- **IPC:** `projects:list`, `projects:pick-folder`, `git:resolve-folder`, `git:init`, `git:get-summary`, `git:list-files`, `git:list-branches`, `git:switch-branch`, `git:create-branch`, `git:get-log`, `git:get-file-diff`, `git:read-file`, `git:discard-file`, `git:fetch`, `git:pull`, `git:push`, `git:commit`
- **Depende de:** `CanvasPanel (variant workspace)`, `useCanvasSurfaces (reportPanelWidth)`, `parseStatusEntries`, `repo-tree (buildRepoTree, dirsWithChanges, ancestorPaths)`, `GitRepoBar`, `GitExplorer`, `GitChangesList`, `GitHistory`, `GitCommitView`, `GitDiffView`
- **Sobreposição:** variante workspace: absolute z-20 (z-30 com foco), top-4, left = 1rem + sidebar, right = inspector + 16 px, altura toda (maxHeight); reporta a largura ao coordenador (reportPanelWidth) e deixa a faixa mínima de canvas (MIN_CANVAS_STRIP 160 px); com a gaveta aberta divide a largura com ela (piso de 260 px) e, sem largura para sidebar + painel + gaveta, avança sobre a sidebar até o trilho; recolhido vira coluna de 44 px
- **Testes:** `src/features/canvas/components/tools/GitPanel.test.tsx`, `scripts/canvas-smoke-paineis.cjs` → `checarSourceControl`, `src/features/shared/ipc/ipc-failures.test.ts`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarGitEAvisoDeClisComGavetaAberta`, `src/features/canvas/components/tools/CanvasPanel.test.tsx`, `src/features/canvas/components/tools/git-status.test.ts`, `src/features/canvas/components/tools/repo-tree.test.ts`, `src/features/canvas/components/tools/git-diff.test.ts`, `electron/services/git-service.test.cjs`, `electron/services/git-ipc-handlers.test.cjs`, `electron/services/git-secret-redaction.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | variante workspace, no desenho do GitHub Desktop: cabeçalho (GitRepoBar); à esquerda as abas Alterações (arquivos marcáveis, título, descrição, "Commit em <branch>") e Histórico; à direita o diff do arquivo ou o commit escolhido; explorador do repositório opcional, fechado de início. Lembra o último repositório aberto e relê quando a janela volta a ter foco |
| loading | Atualizar gira (felixo-spin) enquanto busy; explorador "Lendo o repositório…", histórico "Lendo o histórico…", leitor "Lendo diferenças…" (só ao abrir outro arquivo, não ao reler o mesmo) |
| empty | sem repositório: "Escolha um projeto ou abra uma pasta para ver o Git dela."; pasta sem git: aviso e "Criar repositório (git init)"; repositório limpo: "Sem alterações pendentes." |
| error | git:get-summary ou ação recusada: texto em vermelho (role="alert") com a mensagem do git, já sem segredo, ou o fallback; a tela é relida depois da recusa |
| success | saída de fetch/pull/push/commit/troca de branch aparece como aviso (felixo-scm-notice) quando não há erro |
| disabled | Commit travado enquanto busy, sem título, sem arquivo marcado ou com conflito de merge; demais ações travadas enquanto busy |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void initRepo()}` (button) | clique | window.confirm e git:init na pasta escolhida (só pasta do seletor ou de projeto cadastrado, e fora de outro repositório); depois abre o repositório (desabilitado: só em pasta sem git; travado enquanto busy) | cancelar não faz nada; recusa: mensagem do git ou "Falha ao criar o repositório." em vermelho | — |
| `onClick={() => setView('changes')}` (button) | clique | coluna da esquerda mostra os arquivos alterados e a caixa do commit; a direita, o diff do arquivo | sem falha própria (estado local) | — |
| `onClick={() => setView('history')}` (button) | clique | coluna da esquerda mostra o histórico (GitHistory); a direita, o commit escolhido (GitCommitView), o mais novo de início | sem falha própria (estado local) | — |
| `type="submit" disabled={busy \|\| Boolean(blocked)}` (button) | clique | git:commit só com os arquivos marcados, o título aparado e a descrição; relê status, árvore, histórico e branches e limpa os campos (desabilitado: busy, título vazio, nenhum arquivo marcado ou conflito de merge) | recusa (conflito, lista que mudou, hook): mensagem em vermelho, a tela é relida e o texto digitado fica para tentar de novo | — |

### Fetch All

- **ID:** `tool-fetch-all` · **Dono:** `src/features/canvas/components/tools/FetchAllPanel.tsx`
- **Persistência:** processo principal: userData/config/fetch-all-settings.json (raízes da varredura e pastas ignoradas); processo principal: plano vivo em memória e cache da última varredura completa (usado pela Rápida); reabrir o painel retoma por fetch-all:get-state; processo principal: relatório de cada execução em userData/reports; processo principal: pedidos de agentes em userData/agent-requests; nenhuma: a confirmação do escopo amplo é estado do componente
- **IPC:** `fetch-all:get-state`, `fetch-all:get-settings`, `fetch-all:save-settings`, `fetch-all:pick-roots`, `fetch-all:get-scope`, `fetch-all:scan`, `fetch-all:execute`, `fetch-all:cancel`, `fetch-all:ignore-path`, `fetch-all:unignore-path`, `fetch-all:progress`, `fetch-all:list-requests`, `fetch-all:resolve-request`, `fetch-all:agent-requests`
- **Depende de:** `window.felixo.fetchAll`, `CanvasPanel`, `FetchAllScanRoots`, `fetch-all-plan (buildPlanSections, planHasSafeActions, summarizeResults)`, `fetch-all-agent-requests (pickPendingRequest, applyAgentRequestResult)`, `fetch-all-roots (addPickedRoots, removeScanRoot)`
- **Sobreposição:** CanvasPanel: absolute z-20 (z-30 com foco dentro; z 36 com a gaveta maximizada ou em tela cheia), top-16, à direita da barra lateral e deslocado quando o menu de ferramentas abre (toolsMenuOpen); largura limitada a viewport − barra − inspector Elementos (288 px) e altura a viewport − 112. Os menus do FelixoSelect abrem em portal z-1000 por cima; toasts (z 50) e AgentQuestionDialog/HandoffDialog (z 60) cobrem o painel. Em janela <768 px o painel passa da viewport (PANEL_MIN_WIDTH 260, task 3e691f95-497e-815c-a129-f4d2d6405cbc). Tamanho md; a lista de discos (max-h-20), as seções (max-h-40) e os resultados rolam por dentro
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarEscopoAmploDoFetchAll`, `scripts/canvas-smoke-paineis.cjs` → `checarFetchAllPedidosPushECommit`, `scripts/canvas-smoke-paineis.cjs` → `checarFetchAll`, `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/canvas/components/tools/fetch-all-plan.test.ts`, `src/features/canvas/components/tools/fetch-all-agent-requests.test.ts`, `src/features/canvas/components/tools/fetch-all-roots.test.ts`, `electron/services/fetch-all-ipc-handlers.test.cjs`, `electron/services/fetch-all-service.test.cjs`, `electron/services/fetch-all/agent-requests.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Cartão "Escopo da varredura" com raízes, motivo e custo esperado, e os botões Varredura completa/Rápida; com plano, as contagens de pull/push/pendências e uma seção por grupo de repositórios |
| loading | scopeLoading mostra "Calculando o escopo disponível…"; busy mostra a faixa com spinner, describeProgress (ou "Preparando…") e o botão de cancelar |
| empty | Sem raiz: "nenhuma raiz — a varredura está bloqueada"; sem disco: "Nenhum disco local foi detectado."; sem pasta ignorada, a lista explica o ícone de ignorar |
| error | `error` preenchido (falha de get-scope, scan, execute, ignore-path, save-settings ou resolve-request) vira faixa vermelha acima do plano |
| pending | Pedido de agente pendente (cartão âmbar "Nada foi executado — depende de você"); escopo amplo esperando confirmação (requiresConfirmation sem confirmedScopeKey); execução esperando "Confirmar execução" |
| success | results preenchido mostra summarizeResults, o caminho do relatório e só as ações que falharam; "Escopo amplo confirmado nesta sessão" depois de confirmar |
| disabled | Botões de varrer desabilitados com SCAN_BLOCKED_HINT quando !scanAllowed; "Executar plano" desabilitado sem ação segura; tudo que escreve fica desabilitado durante busy |
| denied | Recusar o pedido do agente resolve o pedido como recusado (aceito: false) e ele sai da fila |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Aplicar o plano revisado` (button) | clique | fetch-all:resolve-request com aceito: true: o main executa o plano que está na tela (com commit se o pedido trouxe comCommit), revalidando cada repositório antes da escrita; dando certo, o pedido sai da fila como aceito, aparecem resultados e relatório e o plano some (desabilitado: só aparece com pedido pendente, plano na tela e nada rodando (agentRequestAction = aplicar)) | Execução que falha mantém o pedido pendente e mostra a mensagem em vermelho (applyAgentRequestResult); pedido que já não está pendente volta "Esse pedido não está mais pendente." | — |
| `Varrer para revisar` (button) | clique | Mesma varredura completa (fetch-all:scan sem cache) para gerar o plano que o pedido do agente vai aplicar; nada é escrito (desabilitado: busy ou !scanAllowed; ocupa o lugar de "Aplicar" enquanto não há plano) | Falha da varredura vira faixa vermelha; sem escopo liberado o botão fica desabilitado com SCAN_BLOCKED_HINT | — |
| `Recusar` (button) | clique | fetch-all:resolve-request com aceito: false: o pedido fica gravado como recusado em userData/agent-requests e o cartão some (listRequests recarrega) (desabilitado: busy) | Pedido que já não está pendente volta ok sem mudar nada; falha do IPC aparece em vermelho | — |
| `Confirmar escopo amplo e habilitar varredura` (button) | clique | Guarda o scopeKey exibido em confirmedScopeKey: os botões de varrer habilitam e a próxima fetch-all:scan vai com confirmUnconfiguredScope e scopeKey (desabilitado: busy ou nenhum disco disponível; só aparece com requiresConfirmation) | Se os discos mudarem, o main devolve needsScopeConfirmation (ou outro scopeKey) e a confirmação é zerada; a confirmação é estado do componente e some ao fechar o painel | — |
| `Varredura completa` (button) | clique | fetch-all:scan sem cache: percorre o escopo exibido, faz fetch em cada repositório (só mexe em .git) e mostra o plano com o modo da varredura; o progresso chega por fetch-all:progress (desabilitado: busy ou !scanAllowed) | "Já existe uma passada em andamento." ou a mensagem do main em vermelho; cancelada, volta cancelled e o plano fica vazio | — |
| `Rápida` (button) | clique | fetch-all:scan com useCache: reaproveita a lista de repositórios da última varredura completa (não acha repositório novo) e refaz o plano (desabilitado: busy ou !scanAllowed) | Mesmas falhas da varredura completa, em vermelho | — |
| `Cancelar a passada` (button) | clique | fetch-all:cancel aborta a passada: a varredura para na próxima pasta; na execução a ação git em curso termina e nenhuma outra começa (desabilitado: só aparece durante busy) | Retorno ignorado (void); sem passada ativa o main devolve cancelled: false e nada muda | — |
| `Ignorar esta pasta nas próximas varreduras` (button) | clique | fetch-all:ignore-path grava a pasta em ignoredPaths (fetch-all-settings.json) e o main devolve o plano já sem ela (desabilitado: busy; o ícone só aparece no hover da linha (opacity-0)) | "Falha ao ignorar a pasta." (ou a mensagem do main) em vermelho | — |
| `Confirmar execução` (button) | clique | fetch-all:execute com o autoCommit da caixa: pull --ff-only e push só nos repositórios seguros (e commit automático dos candidatos, se marcado); mostra resultados e relatório e descarta o plano executado (desabilitado: busy) | "Já existe uma passada em andamento.", "Faça uma varredura antes de executar." ou falha do git em vermelho; ações que falharam aparecem listadas | — |
| `onClick={() => setConfirmingExecute(false)}` (button) | clique | Botão "Cancelar" da confirmação: volta ao "Executar plano" sem chamar o main | sem falha própria | — |
| `Executar plano` (button) | clique | Primeiro passo da execução: troca o botão pelo par "Confirmar execução"/"Cancelar" (confirmingExecute) (desabilitado: busy ou planHasSafeActions falso) | sem falha própria; sem ação segura o botão fica desabilitado com o title "O plano não tem nenhuma ação segura" | — |
| `Pastas ignoradas (` (button) | clique | Abre e fecha a lista de settings.ignoredPaths, com a contagem no rótulo | sem falha própria; se get-settings falhou, mostra 0 e a lista vazia (ver lacuna) | — |
| `Voltar a varrer esta pasta` (button) | clique | fetch-all:unignore-path tira a pasta de ignoredPaths e a lista se atualiza com as configurações devolvidas | com ok: false ou rejeição a mensagem aparece no painel. | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Varrer uma raiz configurada, ignorar uma pasta, executar com confirmação (pull --ff-only conferido no git) e voltar a varrer são exercitados (checarFetchAll); pedido de agente (recusar e aplicar o plano revisado), push, commit automático e remover/adicionar raiz são exercitados (checarFetchAllPedidosPushECommit) e a confirmação do escopo amplo também (checarEscopoAmploDoFetchAll); a varredura de todos os discos não roda no teste porque varreria a máquina de quem o executa | médio | `3ec91f95-497e-81ca-8319-ee657b0b6492` |
| Pedido de agente que chega com o painel fechado não acende nada no canvas: só FetchAllPanel escuta fetch-all:agent-requests, e a pessoa só vê o pedido se abrir a ferramenta | médio | `3eb91f95-497e-81b8-a70f-dfce2a446a3e` |

### Limites e uso

- **ID:** `tool-agent-usage` · **Dono:** `src/features/canvas/components/tools/AgentUsagePanel.tsx`
- **Persistência:** processo principal: SQLite agent_usage_accounts (uma linha por login) e agent_usage_samples (amostras de uso; até 200 amostras por conta e sempre a última com métrica, podadas a cada gravação e no boot); ~/.claude/settings.json: statusLine do app ao ligar a coleta, com backup da anterior; script e captura em userData/claude-statusline (captura por terminal em sessions/<id>.json, apagada quando o terminal fecha); nenhuma preferência salva: timer, andamento e backoff vivem em memória no processo principal; aba e busca são estado do componente (a busca volta vazia ao reabrir)
- **IPC:** `agent-usage:list`, `agent-usage:refresh`, `agent-usage:refresh-account`, `agent-usage:reconnect`, `agent-usage:progress`, `agent-usage:remove-account`, `agent-usage:consume-reset-credit`, `agent-usage:claude-cost-history`, `agent-usage:usage-stats`, `agent-usage:changed`, `agent-usage:account-changed`, `agent-usage:sessions`, `agent-usage:session-changed`, `agent-usage:scheduler-state`
- **Depende de:** `window.felixo.agentUsage`, `CanvasPanel`, `rovingIndex`, `UsageLimits`, `openSettings`, `agent-usage-refresh-scheduler.cjs`, `agent-usage-accounts.cjs`, `AccountSwitchHistory`
- **Sobreposição:** CanvasPanel: absolute z-20 (z-30 com foco dentro; z 36 com a gaveta maximizada ou em tela cheia), top-16, à direita da barra lateral e deslocado quando o menu de ferramentas abre (toolsMenuOpen); largura limitada a viewport − barra − inspector Elementos (288 px) e altura a viewport − 112. Os menus do FelixoSelect abrem em portal z-1000 por cima; toasts (z 50) e AgentQuestionDialog/HandoffDialog (z 60) cobrem o painel. Em janela <768 px o painel passa da viewport (PANEL_MIN_WIDTH 260, task 3e691f95-497e-815c-a129-f4d2d6405cbc). Tamanho lg (o mais largo desta parte); o window.confirm do Remover é diálogo nativo, fora da escala de z
- **Testes:** `electron/services/agent-usage-ipc-handlers.test.cjs`, `scripts/canvas-smoke-paineis.cjs` → `checarLimitesEUso`, `scripts/canvas-smoke-paineis.cjs` → `checarFiltroDasContas`, `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/shared/agent-usage/agent-usage.test.ts`, `electron/services/agent-usage-accounts.test.cjs`, `electron/services/storage/backward-compatibility.test.cjs`, `electron/services/agent-usage-ipc-handlers.test.cjs`, `electron/services/agent-usage-service.test.cjs`, `electron/services/agent-usage-availability.test.cjs`, `electron/services/agent-usage-refresh-account.test.cjs`, `electron/services/agent-usage-refresh-scheduler.test.cjs`, `src/features/shared/agent-usage/useAgentUsageRefreshScheduler.test.ts`, `electron/services/claude-statusline-service.test.cjs`, `electron/services/codex-status-query.test.cjs`, `electron/services/codex-status-screen.test.cjs`, `scripts/canvas-smoke-contas.cjs` → `abrirLimitesEUso`

| Estado | Quando |
| --- | --- |
| normal | Moldura da tela de limites no canvas: um trilho de abas (Uso agora, Trocas, Custo, Preços, Resumo e Estatísticas) e o atalho para as contas nas Configurações. A aba "Uso agora" é a tela comum UsageLimits, a mesma do diálogo do Chat (ver "Limites de uso das contas"). |
| loading | cada aba mostra a própria carga |
| empty | cada aba diz o que falta |
| error | cada aba mostra a própria falha |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `role="tab"` (button) | clique ou setas/Home/End no tablist (rovingIndex) | Troca a aba entre Uso agora, Trocas, Custo, Preços, Resumo e Estatísticas (só a aba ativa monta) | sem falha própria | `scripts/canvas-smoke-contas.cjs` → `irParaAba` |
| `onClick={manageAccounts}` (button) | clique | openSettings('contas-e-limites'): abre as Configurações no tópico Contas e limites, por cima do painel; nomes, chaves, remoção e a cadeia de troca só existem lá | só dispara um evento do renderer; não há chamada que falhe | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Atualizar, Recomeçar e a conta criada, renomeada e removida nas Configurações são exercitados (checarLimitesEUso); a busca e "Atualizar a conta", com seis contas locais (checarFiltroDasContas); o saldo do Openia, com um OpenRouter falso (medirSaldo). Ligar e desligar a coleta têm teste do handler (agent-usage-ipc-handlers.test.cjs), mas o clique não: ele escreve na status line do Claude do usuário. | médio | `3ec91f95-497e-81ca-8319-ee657b0b6492` |
| A rodada de todas as contas usa o app-server do Codex e o get_usage do Claude, quatro por vez (9 a 15 s com 9 ou 10 logins reais no Windows, 22/12/2026); a tela do /status do Codex (um PTY por conta) só é lida no "Atualizar a conta", que leva 5 a 18 s no Codex e 3 a 6 s no Claude. macOS e Linux não foram cronometrados. | médio | `3fa91f95-497e-81fc-b87c-e65a5bdce2a5` |

### Orquestrador

- **ID:** `tool-orchestrator` · **Dono:** `src/features/canvas/components/tools/OrchestratorPanel.tsx`
- **Persistência:** processo principal: orchestrator-settings.json na pasta config do userData; localStorage felixo-ai-core.orchestrator-settings (legado: reserva quando o IPC falha; migrado e apagado quando o IPC responde); nenhuma: a execução ao vivo vem de cli:terminal-output e vive só enquanto o painel está montado
- **IPC:** `settings:load-orchestrator`, `settings:save-orchestrator`, `models:list`, `cli:terminal-output`
- **Depende de:** `useOrchestrationDashboard`, `loadOrchestratorSettings`, `saveOrchestratorSettings`, `normalizeOrchestratorSettings`, `window.felixo.models`, `FelixoSelect`, `CanvasPanel`
- **Sobreposição:** CanvasPanel: absolute z-20 (z-30 com foco dentro; z 36 com a gaveta maximizada ou em tela cheia), top-16, à direita da barra lateral e deslocado quando o menu de ferramentas abre (toolsMenuOpen); largura limitada a viewport − barra − inspector Elementos (288 px) e altura a viewport − 112. Os menus do FelixoSelect abrem em portal z-1000 por cima; toasts (z 50) e AgentQuestionDialog/HandoffDialog (z 60) cobrem o painel. Em janela <768 px o painel passa da viewport (PANEL_MIN_WIDTH 260, task 3e691f95-497e-815c-a129-f4d2d6405cbc). Tamanho md; a lista de modelos e as duas áreas de texto crescem o painel até o teto e rolam por dentro
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarOrquestradorModoBloqueioETextos`, `scripts/canvas-smoke-paineis.cjs` → `checarOrquestrador`, `electron/services/orchestrator-settings-store.test.cjs`, `src/features/shared/orchestrator/orchestrator-settings-storage.test.ts`, `electron/services/cli-request-policy.test.cjs`, `electron/services/orchestration/orchestration-store.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Selo com o modo de permissão ativo dos agentes sem terminal ("Acesso total", "Editar no projeto", "Só leitura", "Confirma, menos o Claude" ou "Pede confirmação"), execução ao vivo (runs, agentes por run com status e fallbacks, modelos que bateram limite) e o formulário: modo, cinco limites por execução, acesso dos agentes, confirmação de ações sensíveis, modelos preferidos/bloqueados, contexto fixo e memórias globais |
| loading | Até loadOrchestratorSettings resolver, "Carregando configurações…" ocupa o lugar do formulário |
| empty | "Nenhuma orquestração ativa…" sem runs nem modelos limitados; "Nenhum modelo configurado para orquestração." sem modelo com cliType conhecido |
| error | Agente com status error ganha selo vermelho "erro"; modelo que bateu limite aparece em faixa âmbar com o reset previsto |
| success | "Salvo" com ícone de check por 2 s depois de salvar |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void save()}` (button) | clique | saveOrchestratorSettings normaliza o rascunho e grava por settings:save-orchestrator (orchestrator-settings.json); o processo principal aplica agentes por rodada, rodadas, total e minutos em cada execução (cli-request-policy/orchestration-store); mostra "Salvo" por 2 s | IPC que falha cai no localStorage legado e mostra "Salvo" do mesmo jeito; 0 ou decimal nos limites inteiros vira o padrão e a tela passa a mostrar o valor gravado; se o localStorage também lançar, a promessa rejeita sem aviso | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| A execução ao vivo no topo só mostra orquestrações disparadas pela tela de chat; o lote do canvas tem a própria lista de progresso (seção "Lote de tasks"), e os dois ainda não aparecem juntos | baixo | `3eb91f95-497e-8131-9977-f8d21c950c68` |

### QA Logger

- **ID:** `tool-qa-logger` · **Dono:** `src/features/canvas/components/tools/QaLoggerPanel.tsx`
- **Persistência:** processo principal: buffer de 400 entradas, hidratado do log em disco (qa-log-disk-store) no boot; processo principal: relatórios problema-<data>.json em userData/reports
- **IPC:** `qa-logger:get`, `qa-logger:clear`, `qa-logger:entry`, `qa-logger:cleared`, `qa-logger:build-report`
- **Depende de:** `window.felixo.qaLogger`, `CanvasPanel`
- **Sobreposição:** CanvasPanel: absolute z-20 (z-30 com foco dentro; z 36 com a gaveta maximizada ou em tela cheia), top-16, à direita da barra lateral e deslocado quando o menu de ferramentas abre (toolsMenuOpen); largura limitada a viewport − barra − inspector Elementos (288 px) e altura a viewport − 112. Os menus do FelixoSelect abrem em portal z-1000 por cima; toasts (z 50) e AgentQuestionDialog/HandoffDialog (z 60) cobrem o painel. Em janela <768 px o painel passa da viewport (PANEL_MIN_WIDTH 260, task 3e691f95-497e-815c-a129-f4d2d6405cbc). Tamanho lg; a lista cresce até 400 entradas e rola dentro do painel (scrollIntoView no fim)
- **Testes:** `electron/services/qa-logger-ipc.test.cjs`, `scripts/canvas-smoke-paineis.cjs` → `checarQaLogger`, `src/features/shared/ipc/ipc-failures-2.test.ts`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarQaLoggerEmJanelaPequena`, `electron/services/qa-logger.test.cjs`, `electron/services/qa-report-builder.test.cjs`, `electron/services/qa-log-disk-store.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Contador de entradas e a lista (até 400) com hora, nível colorido, escopo, mensagem, sessão abreviada e detalhes; rola até o fim a cada entrada nova |
| loading | "Gerando…" enquanto qa-logger:build-report não volta |
| empty | "Aguardando eventos do backend." sem entradas |
| error | "Não foi possível gerar o relatório: <mensagem>" em faixa âmbar (ok falso ou exceção do IPC) |
| success | "Relatório salvo em <caminho>. Anexe este arquivo na task." |
| disabled | "Reportar problema" desabilitado durante a geração |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Reportar problema` (button) | clique | qa-logger:build-report monta versão, SO, arquitetura, as últimas entradas e a detecção das CLIs, grava problema-<data>.json em userData/reports e mostra o caminho (desabilitado: reportState building) | ok falso vira o genérico "Não foi possível gerar o relatório." (a mensagem do main não é usada); exceção (ex.: pasta sem permissão) mostra a mensagem do erro | — |
| `Limpar` (button) | clique | qa-logger:clear esvazia o buffer do processo principal e o evento qa-logger:cleared zera a lista | Retorno ignorado; o log em disco não é apagado, e as entradas voltam no próximo boot (ver lacuna) | — |

### Pedidos de escrita

- **ID:** `tool-agent-canvas-write` · **Dono:** `src/features/canvas/components/tools/AgentCanvasWriteRequestsPanel.tsx`
- **Persistência:** processo principal: fila em userData/agent-requests, um arquivo por pedido com pedidoEm, resolvidoEm, estado e resultado (é também a auditoria); canvas salvo: a nota alvo é regravada pelo canvasRepository ao aceitar
- **IPC:** `canvas:list-write-requests`, `canvas:resolve-write-request`, `canvas:report-send-delivery`, `canvas:agent-write-requests`, `canvas:agent-node-updated`
- **Depende de:** `window.felixo.canvas (listWriteRequests, resolveWriteRequest, reportSendDelivery, onWriteRequests)`, `canvas-write-agent-requests (pickPendingWriteRequest, applyWriteRequestResult, deliverAgentSend, sendBlocker)`, `terminal-session-store (pasteText, sendText, atividade do destino)`, `CanvasPanel`, `nodes do CanvasView (rótulo da nota alvo e dos blocos do envio)`
- **Sobreposição:** CanvasPanel: absolute z-20 (z-30 com foco dentro; z 36 com a gaveta maximizada ou em tela cheia), top-16, à direita da barra lateral e deslocado quando o menu de ferramentas abre (toolsMenuOpen); largura limitada a viewport − barra − inspector Elementos (288 px) e altura a viewport − 112. Os menus do FelixoSelect abrem em portal z-1000 por cima; toasts (z 50) e AgentQuestionDialog/HandoffDialog (z 60) cobrem o painel. Em janela <768 px o painel passa da viewport (PANEL_MIN_WIDTH 260, task 3e691f95-497e-815c-a129-f4d2d6405cbc). Tamanho md; a prévia do conteúdo tem max-h-40 e rola por dentro
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarPedidosDeEscrita`, `src/features/canvas/components/tools/canvas-write-agent-requests.test.ts`, `electron/services/agent-canvas-write-ipc-handlers.test.cjs`, `electron/services/fetch-all/agent-requests.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Cartão do pedido pendente mais antigo. Escrita: frase com o rótulo da nota alvo e a origem, hora do pedido e prévia do conteúdo truncada. Envio a terminal: quem pede, o destino, se vai Enter e o texto inteiro, com rolagem. Os mesmos pedidos aparecem no painel de aprovações, que avisa com este fechado e atende sozinho o que a pessoa liberou |
| loading | busy: "Aplicando…" (escrita) ou "Enviando…" (envio) no botão de aceitar |
| empty | "Nenhum pedido de escrita esperando." com a dica felixo canvas escrever e felixo canvas enviar |
| error | Faixa vermelha com a mensagem: falha do IPC, nota alvo apagada ou de outro tipo (prepararEscrita), "Não foi possível escrever." ou o motivo de o texto não ter chegado ao terminal |
| pending | Pedido com estado pendente: nada é escrito nem digitado até um clique; a fila anda por ordem de chegada |
| success | "Escrita aplicada." quando o main grava a nota, ou "Texto enviado." quando o terminal recebeu, e não há outro pedido na fila |
| disabled | Os dois botões ficam desabilitados durante busy; "Aceitar e enviar" também enquanto o terminal de destino não está rodando ou espera uma resposta de permissão, com a frase do motivo |
| denied | Recusar resolve como recusado; nota alvo que não aceita escrita e envio cortado pelas travas (limite por par, laço, destino que não é terminal) são recusados pelo main, com o motivo |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Aceitar e escrever` (button) | clique | Escrita ("Aceitar e escrever"): canvas:resolve-write-request com aceito: true: o main relê o canvas, prepara a escrita na nota alvo, grava pelo canvasRepository, resolve o pedido como aceito e empurra canvas:agent-node-updated para o bloco vivo mudar na tela. Envio ("Aceitar e enviar"): o main marca o envio como aceito (uma vez só) e o renderer cola o texto no terminal de destino (store.pasteText: entre marcas de colagem e um único Enter; acima de 2000 caracteres, artefato de contexto), marca a última inserção como "Enviado pelo agente X" e informa a entrega por canvas:report-send-delivery (desabilitado: busy; no envio, também com o destino parado, subindo ou esperando permissão) | Nota alvo sumida ou de outro tipo, ou envio cortado pelas travas: pedido resolvido como recusado e a mensagem em vermelho; texto que não chegou ao terminal: mensagem em vermelho e o pedido vira recusado pelo app; pedido que já não está pendente mostra "Não foi possível escrever." (a frase "Esse pedido não está mais pendente." do main se perde) | — |
| `Recusar` (button) | clique | canvas:resolve-write-request com aceito: false: o arquivo do pedido em userData/agent-requests fica como recusado e a fila recarrega (desabilitado: busy) | Falha do IPC aparece em vermelho; pedido já resolvido volta ok sem mudança | — |

### Plugins das CLIs

- **ID:** `tool-cli-plugins` · **Dono:** `src/features/canvas/components/tools/CliPluginsPanel.tsx`
- **Persistência:** pastas da própria CLI na conta escolhida (CLAUDE_CONFIG_DIR, CODEX_HOME, HOME do Gemini): o app não guarda lista nem cache; estado da tela (aba, busca, confirmação) só em memória
- **IPC:** `cli-accounts:list`, `cli-plugins:list`, `cli-plugins:install`, `cli-plugins:remove`, `cli-plugins:set-enabled`, `cli-plugins:update`, `cli-plugins:add-marketplace`, `cli-plugins:remove-marketplace`
- **Depende de:** `cli-plugins-view (filterPlugins, describeConfirmation, canChangeEntry, marketplaceOrigin)`, `FelixoSelect`, `CanvasPanel`
- **Sobreposição:** CanvasPanel: absolute z-20 (z-30 com foco dentro; z 36 com a gaveta maximizada ou em tela cheia), top-16, à direita da barra lateral e deslocado quando o menu de ferramentas abre (toolsMenuOpen); largura limitada a viewport − barra − inspector Elementos (288 px) e altura a viewport − 112. Os menus do FelixoSelect abrem em portal z-1000 por cima; toasts (z 50) e AgentQuestionDialog/HandoffDialog (z 60) cobrem o painel. Em janela <768 px o painel passa da viewport (PANEL_MIN_WIDTH 260, task 3e691f95-497e-815c-a129-f4d2d6405cbc). Tamanho md; a lista rola por dentro e mostra no máximo 100 linhas (a busca afunila); a confirmação é um cartão dentro do painel, não um diálogo nativo
- **Testes:** `src/features/canvas/services/cli-plugins-view.test.ts`, `electron/services/cli-plugins-service.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Seletores de agente (Claude Code, Codex, Gemini CLI) e de conta, abas Instalados, Disponíveis e Marketplaces (as duas últimas só onde a CLI tem catálogo: o Gemini só tem Instalados), busca nos disponíveis e uma linha por plugin com versão, marketplace, origem e as ações que aquela CLI oferece. A aba Marketplaces tem o campo de origem, o botão "Adicionar marketplace" e um "Remover" por marketplace |
| loading | "Consultando a CLI da conta…" na primeira leitura; o ícone de atualizar gira enquanto qualquer leitura roda |
| empty | "Nada instalado nesta conta."; "Nenhum plugin disponível com esse filtro…"; "Nenhum marketplace configurado nesta conta." |
| error | Faixa vermelha com a mensagem da CLI quando ela falha, não responde ou responde num formato desconhecido (a lista nunca vira vazia por engano); faixa de resultado vermelha quando a alteração falha |
| pending | Cartão âmbar de confirmação (role=alertdialog) com título, conta, origem e o aviso de que plugin executa código de terceiros; nada muda até Confirmar |
| success | Faixa verde com a mensagem da própria CLI depois de instalar, ligar, desligar, atualizar ou remover ("Marketplace adicionado." ao adicionar); a lista é relida |
| disabled | Ações ficam desabilitadas durante uma alteração ou com a confirmação aberta; plugin de escopo project/local não tem ações (só o escopo user é alterado); Codex não liga, não desliga e não atualiza; "Instalar por endereço" exige URL https; "Adicionar marketplace" exige dono/repositório ou URL https |
| denied | Cancelar a confirmação descarta o pedido sem chamar a CLI |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `id="cli-plugins-provider"` (select) | clique | Troca o agente: relê a lista da CLI dele, zera a conta (Login do sistema), a aba e a confirmação aberta | CLI ausente ou sem o subcomando de plugins: faixa vermelha com a mensagem da CLI | — |
| `id="cli-plugins-account"` (select) | clique | Escolhe a conta (pasta de login da CLI); a lista e todas as alterações passam a valer só para ela. Contas do Claude por chave de API não aparecem | Conta removida entre a escolha e a leitura: faixa vermelha "A conta selecionada não existe mais." | — |
| `role="tab"` (role) | clique | Alterna Instalados, Disponíveis e Marketplaces; Disponíveis pede à CLI o catálogo dos marketplaces da conta | Sem rede o catálogo pode falhar: faixa vermelha com a mensagem da CLI | — |
| `Atualizar a lista de plugins` (button) | clique | Relê a lista da CLI da conta (desabilitado: durante a leitura ou uma alteração) | Mesmas falhas da leitura (faixa vermelha) | — |
| `void confirm()` (button) | clique | Envia a alteração com confirmed: true (cli-plugins:install, remove, set-enabled, update, add-marketplace ou remove-marketplace); o main roda o comando da CLI no ambiente da conta, sem -y, no escopo user, e a lista é relida (desabilitado: durante a alteração) | A CLI recusa (plugin que exige confirmar comando do marketplace, id inexistente, rede): faixa vermelha com a mensagem dela; alteração simultânea na mesma conta: "Já há uma alteração de plugin em andamento nesta conta." | — |
| `onClick={() => setPending(null)}` (button) | clique | Cancela a confirmação sem chamar a CLI (desabilitado: durante a alteração) | sem falha própria | — |
| `Instalar por endereço` (button) | clique | Gemini: abre a confirmação para instalar a extensão do repositório https digitado (desabilitado: endereço vazio ou fora de https://, ou durante uma alteração) | Endereço que não é https: o botão fica desabilitado; o main também recusa o que não for https sem usuário e senha | — |
| `Adicionar marketplace` (button) | clique | Abre a confirmação, com a conta e a origem, para adicionar o marketplace digitado (dono/repositório ou URL https); Enter no campo faz o mesmo (desabilitado: origem não aceita, durante uma alteração ou com outra confirmação aberta) | Caminho local ou endereço sem https: botão desabilitado, e o main recusa de novo; repositório inexistente ou sem acesso: faixa vermelha com a mensagem da CLI | — |
| `Remover o marketplace` (button) | clique | Abre a confirmação para remover o marketplace da conta, avisando que o Claude Code desinstala os plugins dele e o Codex não os apaga (desabilitado: durante uma alteração ou com outra confirmação aberta) | A CLI recusa (marketplace embutido ou declarado em outro escopo): faixa vermelha com a mensagem dela | — |
| `ask({ action, target: entry.name` (button) | clique | Abre a confirmação da ação da linha (Instalar, Ligar, Desligar, Atualizar ou Remover); nada roda antes de Confirmar (desabilitado: durante uma alteração ou com outra confirmação aberta; não aparece em plugin fora do escopo user) | sem falha própria (a falha vem no Confirmar) | — |

### Celular Android

- **ID:** `tool-android-device` · **Dono:** `src/features/canvas/components/tools/AndroidDevicePanel.tsx`
- **Persistência:** PNG em userData/generated-images, apagado quando o bloco temporário é removido; nada sobre os aparelhos é guardado
- **IPC:** `android:status`, `android:mirror`, `android:screenshot`
- **Depende de:** `android-device-service (adb e scrcpy instalados pela pessoa)`, `addImageNodeFromArtifact (CanvasView)`, `CanvasPanel`
- **Sobreposição:** CanvasPanel: absolute z-20 (z-30 com foco dentro; z 36 com a gaveta maximizada ou em tela cheia), top-16, à direita da barra lateral e deslocado quando o menu de ferramentas abre (toolsMenuOpen); largura limitada a viewport − barra − inspector Elementos (288 px) e altura a viewport − 112. Os menus do FelixoSelect abrem em portal z-1000 por cima; toasts (z 50) e AgentQuestionDialog/HandoffDialog (z 60) cobrem o painel. Em janela <768 px o painel passa da viewport (PANEL_MIN_WIDTH 260, task 3e691f95-497e-815c-a129-f4d2d6405cbc). Tamanho sm; a lista rola por dentro. O espelhamento é uma janela do scrcpy, fora do app
- **Testes:** `src/features/canvas/components/tools/AndroidDevicePanel.test.tsx`, `electron/services/android-device-service.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Botão Atualizar e um cartão por aparelho do adb, com modelo, serial, estado (Pronto, Não autorizado, Desconectado, Sem permissão, Indisponível) e, no aparelho pronto, Espelhar tela e Capturar tela |
| loading | "Procurando aparelhos…" na primeira leitura; nas seguintes a lista anterior fica e o ícone de atualizar gira |
| empty | "Nenhum aparelho encontrado" com o passo a passo da depuração USB |
| error | Faixa vermelha quando o adb falha na leitura (role=alert) ou quando espelhar/capturar falha (role=status) |
| success | Faixa verde: espelhamento aberto em outra janela, já aberto, encerrado, ou captura adicionada ao canvas (bloco de imagem temporário) |
| disabled | Atualizar e as ações ficam desabilitados durante uma leitura ou ação; Espelhar tela sem o scrcpy. Sem adb ou scrcpy aparece "Falta instalar" com os comandos do sistema |
| denied | Aparelho que não está pronto não tem ações, só a instrução do estado dele |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Atualizar` (button) | clique | android:status: procura adb e scrcpy e relê a lista de aparelhos (desabilitado: leitura ou ação em andamento) | adb que falha ou não responde em 20 s vira faixa vermelha com a mensagem | — |
| `Espelhar a tela de` (button) | clique | android:mirror: abre a janela do scrcpy para o serial; uma por aparelho (desabilitado: ação em andamento ou scrcpy não encontrado; só existe em aparelho pronto) | Aparelho que saiu ou perdeu a autorização, ou scrcpy que fecha com erro: faixa vermelha com o motivo | — |
| `Capturar a tela de` (button) | clique | android:screenshot: adb exec-out screencap, grava o PNG nas imagens geradas do app e cria o bloco de imagem no canvas (desabilitado: ação em andamento; só existe em aparelho pronto) | Falha do adb, resposta sem PNG ou falha ao gravar: faixa vermelha e nenhum bloco | — |

### Presets de agente

- **ID:** `tool-agent-presets` · **Dono:** `src/features/canvas/components/tools/AgentPresetsPanel.tsx`
- **Persistência:** processo principal: SQLite agent_presets (presets da pessoa; excluir marca archived_at); nativos: NATIVE_PRESETS no código, nunca gravados; arquivo .fxpreset onde a pessoa escolher, ao exportar
- **IPC:** `agent-presets:list`, `agent-presets:save`, `agent-presets:delete`, `files:save-text`, `canvas:list-available-skills`, `automations:list`, `app:get-version`
- **Depende de:** `useAgentPresets`, `agent-preset-editor (checkPresetDraft, changePresetAgent, togglePresetSkill)`, `agent-launch-options (getEffortLevels, supportsFastMode)`, `preset-launch (findLocalPrompts, findMissingPromptIds)`, `AgentFoldersField (pastas do preset; fora dos presets de pergunta rápida)`, `serializePreset`, `FelixoSelect`, `CanvasPanel`
- **Sobreposição:** CanvasPanel: absolute z-20 (z-30 com foco dentro; z 36 com a gaveta maximizada ou em tela cheia), top-16, à direita da barra lateral e deslocado quando o menu de ferramentas abre (toolsMenuOpen); largura limitada a viewport − barra − inspector Elementos (288 px) e altura a viewport − 112. Os menus do FelixoSelect abrem em portal z-1000 por cima; toasts (z 50) e AgentQuestionDialog/HandoffDialog (z 60) cobrem o painel. Em janela <768 px o painel passa da viewport (PANEL_MIN_WIDTH 260, task 3e691f95-497e-815c-a129-f4d2d6405cbc). Tamanho md; a lista de skills tem max-h-44 e rola por dentro; o window.confirm do Excluir e o diálogo de salvar são nativos
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarPresetsEditarExportarImportar`, `scripts/canvas-smoke-paineis.cjs` → `checarPresetsDeAgente`, `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/canvas/components/focus-keyboard-a11y.test.ts`, `scripts/canvas-smoke-teclado.cjs` → `checarFocoAoFecharPresetsDeAgente`, `src/features/canvas/services/agent-preset.test.ts`, `src/features/canvas/services/agent-preset-editor.test.ts`, `src/features/canvas/services/preset-launch.test.ts`, `src/features/canvas/components/tools/AgentPresetsPanel.test.tsx`, `electron/services/storage/agent-presets-repository.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Lista dos presets nativos (marcados "nativo") e dos da pessoa, com agente, modelo, fast e número de skills, e as ações Editar/Duplicar/Exportar/Excluir |
| empty | "Nenhuma skill disponível no catálogo." no formulário; skill do preset que sumiu do catálogo aparece em aviso âmbar |
| error | Faixa vermelha (role=status): validação de checkPresetDraft, arquivo grande/ilegível/inválido na importação, falha de salvar/excluir/exportar ou o erro do hook useAgentPresets |
| pending | Rascunho aberto: formulário com nome, ícone, descrição, cor, agente, modelo, esforço, fast, yolo, pasta, contexto e skills até Salvar ou Cancelar |
| success | Faixa verde: preset salvo, exportado, importado ou excluído |
| disabled | Preset nativo não tem Editar nem Excluir (só duplica); Esforço só aparece quando o modelo tem níveis; Modo fast só quando agente e modelo suportam |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Sem cor` (button) | clique | Tira a cor da moldura do rascunho (aria-checked no radiogroup) | sem falha própria | — |
| `aria-label={FRAME_COLOR_LABELS[color]}` (button) | clique | Escolhe a cor da moldura dos blocos abertos com o preset (uma amostra por FRAME_COLORS) | sem falha própria | — |
| `Agente do preset` (select) | clique | changePresetAgent troca o agente e ajusta modelo, esforço e fast ao que ele suporta; só agentes nativos (sem launcher) entram na lista | sem falha própria | — |
| `Modelo do preset` (select) | clique | changePresetModel troca o modelo ("Padrão da CLI" = vazio) e revalida esforço e fast; o menu tem busca | sem falha própria | — |
| `Esforço do preset` (select) | clique | Grava o nível de raciocínio no rascunho ("Padrão" = vazio); o menu tem busca (desabilitado: some quando getEffortLevels não devolve níveis para o modelo) | sem falha própria | — |
| `onClick={() => void handleSave()}` (button) | clique | Salvar: checkPresetDraft valida, useAgentPresets.save grava por agent-presets:save (SQLite), atualiza a lista, avisa as outras instâncias por felixo:agent-presets-changed, fecha o formulário e mostra o aviso verde | Validação mostra a mensagem de checkPresetDraft; falha do main mostra a mensagem do hook (ou "Não foi possível salvar o preset.") | — |
| `onClick={() => setDraft(null)}` (button) | clique | Cancelar: fecha o formulário e descarta o rascunho | sem falha própria | — |
| `<Play size={11} aria-hidden /> Abrir agente` (button) | clique | Pede ao canvas para abrir o preset: o configurador do botão "Agente" aplica a receita e inicia; preset com campos v2 passa pelo diálogo de abertura | Falha de preparo (conta, chave) aparece pelo aviso de ação do canvas; entradas e ferramentas ausentes aparecem no diálogo de abertura | — |
| `Novo preset` (button) | clique | Abre o formulário com blankPreset e um id novo | sem falha própria | — |
| `<Upload size={12} aria-hidden /> Importar` (button) | abre o seletor de arquivo do input escondido (.fxpreset/.fxmodule/json) | Lê o arquivo (até 256 KB). Módulo (format felixo-module) abre a confirmação de tool-agent-modules sem gravar nada; senão parsePresetFile valida formato e versão, dá id novo, descarta Yolo, sessão do GitHub, pasta e pastas liberadas do arquivo, numera o nome se já existir e salva como preset da pessoa; se o arquivo pedia Yolo, o aviso verde diz que veio desligado; se o preset usa pastas (pedePastas), abre a edição dele e o aviso pede que a pessoa escolha as pastas; se cita prompt que não está neste computador, diz quantos faltam e como pedir os .md | "O arquivo é grande demais…", "Não foi possível ler o arquivo selecionado.", a mensagem de parsePresetFile ou "Não foi possível salvar o preset importado." em vermelho | — |
| `Editar` (button) | clique | Abre o formulário com o preset da pessoa (desabilitado: não aparece em preset nativo) | sem falha própria | — |
| `Duplicar` (button) | clique | Salva uma cópia com id novo e nome numerado (duplicatePresetName); vale também para nativos | Falha do main aparece pelo erro do hook; o sucesso não mostra aviso, só a linha nova | — |
| `Exportar` (button) | clique | files:save-text abre o diálogo de salvar com presetFileName e grava serializePreset (sem a pasta padrão nem os caminhos das pastas liberadas) num .fxpreset; o aviso verde lista os prompts próprios ou de fábrica editados que o preset cita e que não vão no arquivo (findLocalPrompts) | Mensagem do main ou "Não foi possível salvar o arquivo." em vermelho; cancelar o diálogo não mostra nada; exceção vira a mensagem do erro | — |
| `Excluir` (button) | clique e confirmação em window.confirm | agent-presets:delete arquiva o preset (archived_at), tira da lista, fecha o formulário se era ele e mostra o aviso verde (desabilitado: não aparece em preset nativo) | Falha do main aparece pelo erro do hook; cancelar o confirm não chama nada | — |

### Atalhos

- **ID:** `tool-shortcuts` · **Dono:** `src/features/canvas/components/tools/ShortcutsEditor.tsx`
- **Persistência:** localStorage felixo:sidebar-shortcuts (ação → atalho); localStorage felixo:agent-shortcuts (jump, next-pending, show-numbers, drawer-focus, drawer-zoom, mesa-voltar → atalho)
- **IPC:** nenhum
- **Depende de:** `sidebar-shortcuts (shortcutConflicts, sidebarActionFromEvent)`, `dictation (shortcutFromEvent, formatShortcut)`, `canvas-shortcuts (physicalShortcutFromEvent)`, `useAgentShortcuts`, `useMatrixArrange`
- **Sobreposição:** CanvasPanel: absolute z-20 (z-30 com foco dentro; z 36 com a gaveta maximizada ou em tela cheia), top-16, à direita da barra lateral e deslocado quando o menu de ferramentas abre (toolsMenuOpen); largura limitada a viewport − barra − inspector Elementos (288 px) e altura a viewport − 112. Os menus do FelixoSelect abrem em portal z-1000 por cima; toasts (z 50) e AgentQuestionDialog/HandoffDialog (z 60) cobrem o painel. Em janela <768 px o painel passa da viewport (PANEL_MIN_WIDTH 260, task 3e691f95-497e-815c-a129-f4d2d6405cbc). Tamanho pequeno (sm)
- **Testes:** `src/features/canvas/services/sidebar-shortcuts.test.ts`, `src/features/canvas/components/TerminalShortcutsLayer.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Aberto pelo ícone de teclado do trilho fixo (acima de Configurações): uma linha por ação de Organizar (Matriz única, Uma matriz por repositório, Uma linha por pasta, Selecionar / Mover, Enquadrar) e uma para Abrir Prompts, com o atalho atual ou "Definir atalho"; depois as três de pular entre agentes (Abrir o agente #N, mostrado como Alt+1…9; Próximo agente que precisa de você; Mostrar o número dos agentes), as duas dos painéis da gaveta (Foco entre painéis, mostrado como Alt+Shift+setas; Ampliar o painel), o Ditado e a Pergunta rápida, que sempre têm tecla |
| empty | Sem atalho definido nenhuma ação tem tecla; o canvas não escuta nada |
| error | Combinação sem Ctrl/Cmd ou Alt é recusada com aviso. Conflito não bloqueia: aparece em âmbar "Conflito com o sistema" (Windows, macOS ou Linux, e AltGr no Windows) ou "Conflito no app" (atalho fixo, Perguntar, Ditado ou outra ação do painel) |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-pressed={capturing === row.id}` (button) | clique liga a captura; a próxima combinação vira o atalho; Esc ou perder o foco cancela | Grava o atalho da ação (localStorage felixo:sidebar-shortcuts); no canvas, a combinação executa a ação fora de campos de texto e do terminal; a de abrir Prompts vale também dentro do terminal (CanvasView) | Sem Ctrl/Cmd ou Alt: recusado com aviso; em "Abrir o agente #N", tecla que não é número de 1 a 9 também, e em "Foco entre painéis da gaveta", tecla que não é seta. Conflito: gravado com aviso | — |
| `Remover` (button) | clique | Tira o atalho da ação (desabilitado: só aparece com atalho definido) | sem falha própria | — |
| `Restaurar padrão` (button) | clique | volta o atalho de agente, do ditado ou da pergunta rápida ao padrão | sem localStorage a escolha vale só até fechar o app | — |

### Notificações

- **ID:** `tool-notifications` · **Dono:** `src/features/canvas/components/NotificationsPanel.tsx`
- **Persistência:** localStorage felixo:notification-history (até 200 itens; poda de 7 dias e de blocos que sumiram); localStorage felixo:notification-preferences (volume, com 0 = mudo, último volume e aviso do sistema); nenhuma para filtro, busca e "Depois" da atualização (estado de React)
- **IPC:** `updates:install`, `desktop-attention:notify`, `desktop-attention:set-unread`, `desktop-attention:open`, `n8n:watch-failures`, `n8n:failures`, `dominios:conferir`, `dominios:visto`
- **Depende de:** `CanvasPanel`, `desktop-attention (planDesktopAttention)`, `useUpdateStatus`, `useAccountContinuation`, `acknowledgeNodeNotifications (CanvasView)`, `canvas-notifications`, `notification-history-storage`, `notification-preferences`, `notification-category`, `useN8nFailureNotices`
- **Sobreposição:** CanvasPanel absolute z-20 (z-30 com foco dentro), top-16, left = sidebar + 1rem; a lista rola por dentro (max-h 38vh). Fica abaixo da sidebar (26) e acima de topbar e statusbar (18) e do aviso de layout (z-10, no mesmo canto: cobre o aviso). Disputa largura com gaveta e inspector por reportPanelWidth (splitHorizontalSpace). Marcar e remover do item só aparecem no hover ou com foco (opacity-0).
- **Testes:** `src/features/canvas/hooks/useN8nFailureNotices.test.tsx`, `scripts/canvas-smoke-moldura.cjs` → `checarPainelDeNotificacoes`, `scripts/canvas-smoke-moldura.cjs` → `checarBordaDeNotificacao`, `src/features/shared/ipc/ipc-failures-2.test.ts`, `scripts/canvas-smoke.cjs` → `checarInteracoes`, `scripts/canvas-smoke-contas.cjs` → `checarPropostaENotificacao`, `scripts/canvas-smoke-contas.cjs` → `checarRedeSemItem`, `src/features/canvas/terminal/canvas-notifications.test.ts`, `src/features/canvas/terminal/notification-category.test.ts`, `src/features/canvas/services/notification-history-storage.test.ts`, `src/features/canvas/services/notification-preferences.test.ts`, `src/features/canvas/services/desktop-attention.test.ts`, `electron/services/desktop-attention.test.cjs`, `src/features/canvas/components/notification-time.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Painel aberto pelo sino do trilho (activeTool === "notifications"), dentro do CanvasPanel, no filtro "Não lidas": agentes que pediram atenção, do mais novo para o mais antigo. Só entram notificações de blocos de terminal que ainda existem no canvas. Falhas novas do n8n (com o bloco "Execuções do n8n" no canvas) viram um item fixo no topo; cada domínio de "Meus domínios" a 60, 30 ou 7 dias do vencimento (ou vencido) também, com o link do Registro.br. |
| loading | Atualização baixando: item fixo no topo com barra de progresso (presentation.progress !== null e !presentation.canInstall). |
| empty | Nada a mostrar e sem atualização nem proposta: "Nenhum agente aguardando ação." (Não lidas), "Nenhuma notificação encontrada." (com busca) ou "Nenhuma notificação nos últimos 7 dias." (Histórico). |
| pending | Proposta de troca de conta pendente (chainItems): item fixo "A cadeia tem uma proposta de troca" com [Ver opções]; nada troca sem o clique. |
| success | Atualização baixada (presentation.canInstall): o item mostra "Reiniciar agora" e "Depois". |
| disabled | "Marcar todas como lidas" fica desabilitado com 0 não lidas; "Testar som" fica desabilitado no mudo (volume 0). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={`Já vi o aviso de ${aviso.dominio}`}` (button) | clique | dominios:visto guarda o marco visto (60, 30, 7 ou vencido): o item some e sai do badge até o marco seguinte. (desabilitado: só existe com domínio perto de vencer) | sem aviso de falha; o item continua no painel. | — |
| `Marcar todas como lidas` (button) | clique | onMarkAllRead: reconhece cada bloco com notificação não lida (acknowledgeNodeNotifications) e marca todas como lidas (markAllCanvasNotificationsRead). O badge do sino cai para 0 (ou 1, se houver atualização) e o histórico é gravado em felixo:notification-history. (desabilitado: nenhuma notificação não lida (unreadCount === 0)) | Sem falha própria: estado local e localStorage best effort (escrita recusada é ignorada). | — |
| `Mutar notificações` (button) | clique | Alterna entre mudo (volume 0) e o último volume diferente de zero (toggleNotificationMuted), grava felixo:notification-preferences e liga ou desliga o som que toca quando um agente novo pede ação; aria-pressed indica mudo e o rótulo vira "Ativar som das notificações". | se o Chromium bloquear o áudio, a barra de status avisa "O som da notificação foi bloqueado pelo sistema" (reportActionFailure); sem localStorage a escolha vale só nesta sessão. | — |
| `Som e avisos nas Configurações` (button) | clique | openSettings('notificacoes'): abre as Configurações no tópico Notificações (volume, testar som e aviso do sistema) | só dispara um evento do renderer; não há chamada que falhe | — |
| `Limpar busca` (button) | clique | Zera o campo "Buscar notificações" (setQuery); a lista volta ao filtro atual sem busca. (desabilitado: some com o campo de busca vazio) | Sem falha própria (estado local). | — |
| `Limpar notificações lidas` (button) | clique | onClearRead: remove do histórico todas as notificações lidas (clearReadCanvasNotifications) e grava felixo:notification-history, sem pedir confirmação. (desabilitado: só aparece no filtro Histórico com pelo menos uma lida) | Sem falha própria; não há desfazer. | — |
| `onExpandNode(node.id)` (button) | clique | Item do agente: focusNode centraliza o bloco na área útil (zoom 1,2) e o seleciona, openTerminal abre a gaveta do terminal e marca as notificações daquele bloco como lidas, e o painel fecha. | Bloco removido não aparece (a lista filtra terminais vivos). Bloco dentro de grupo é centralizado no lugar errado (ver lacuna de foco no elemento da área do canvas). | — |
| `title="Marcar como lida"` (button) | clique | onMarkRead: reconhece o bloco e marca só aquela notificação como lida (markCanvasNotificationRead); ela sai de "Não lidas" e do badge. (desabilitado: some quando a notificação já está lida; só aparece no hover ou com foco no item) | Sem falha própria. | — |
| `title="Remover notificação"` (button) | clique | onRemove: se a notificação ainda não foi lida, reconhece o bloco; depois tira o item do histórico (removeCanvasNotification). (desabilitado: só aparece no hover ou com foco no item) | Sem falha própria; não há desfazer. | — |
| `Reiniciar agora` (button) | clique | updates.install → IPC updates:install → autoUpdater.quitAndInstall: o app fecha e instala a versão já baixada. (desabilitado: só existe com atualização baixada) | Resposta ignorada (void): se o processo principal recusar ("Nenhuma atualização baixada para instalar.") nada aparece. O botão só existe com canInstall (estado downloaded), o que estreita o caso. | — |
| `Depois` (button) | clique | updates.dismiss: guarda em memória a chave da notícia; o item some do painel e deixa de contar no badge do sino. (desabilitado: só existe com atualização baixada) | Sem falha própria; a notícia volta ao recarregar (não persiste). | — |
| `Dispensar aviso de atualização` (button) | clique | X do item de atualização: o mesmo updates.dismiss de "Depois" (item some e sai do badge). | Sem falha própria; a notícia volta ao recarregar (não persiste). | — |
| `Ver opções` (button) | clique | accountContinuation.openProposal(firstProposalId, botão): abre o diálogo "Trocar de conta?" (AccountSwitchDialog) para aquela proposta, com o botão como gatilho de retorno do foco. | O desfecho (aceitar, recusar, proposta já vencida) é do diálogo; sem onViewChainOptions o botão não é renderizado. | — |
| `Ver execuções` (button) | clique | Item das falhas do n8n: centraliza o bloco "Execuções do n8n" e fecha o painel. | Sem falha própria; o item só existe com o bloco no canvas. | — |
| `Marcar como vistas` (button) | clique | Grava falhasVistasAte no bloco do n8n (a mesma marca do "Marcar como vistas" do bloco): o item some e sai do badge. | Sem falha própria. | — |
| `aria-pressed={active}` (button) | clique | FilterTab (as duas abas "Não lidas" e "Histórico"): troca o filtro (setFilter) e marca a aba ativa com aria-pressed; o número entre parênteses vem do histórico. | Sem falha própria; o filtro volta para "Não lidas" quando o painel reabre. | — |

### Tarefas Notion (ferramenta e conteúdo do bloco)

- **ID:** `ferramenta-tarefas-notion` · **Dono:** `src/features/canvas/components/tools/NotionTasksPanel.tsx`
- **Persistência:** processo principal: notion-connections.json (rótulo e perfil; token cifrado com safeStorage); processo principal: SQLite notion_task_cache (snapshot por conexão e database); memória do app, por bloco (panel-memory.ts): lista, busca, aba, tarefa aberta, rolagem e edição em andamento, para voltar à vista sem recarregar; some ao fechar o app; localStorage felixo:notion-task-views:<conexão>:<database>; localStorage felixo:notion-task-sort:<conexão>:<database>; localStorage felixo:notion-table-columns:<conexão>:<database>; localStorage felixo:notion-repo-board:<conexão>:<database> (coluna de agrupamento, ligação de detalhes, etiquetas, "mostrar sem tarefas" e se o Painel era a aba aberta); localStorage felixo:notion-task-scope:<conexão>:<database> (repositório e etapa escolhidos); canvas salvo: data.notionConnectionId, data.notionDataSourceId e data.notionAutoSync (cada bloco reabre na sua conexão, database e sincronização automática); nenhuma para visualização ativa (fora o Painel)
- **IPC:** `notion:connections:list`, `notion:connections:save`, `notion:connections:remove`, `notion:connections:test`, `notion:databases:list`, `notion:tasks:list`, `notion:tasks:cached`, `notion:tasks:content`, `notion:tasks:create`, `notion:tasks:update`, `notion:tasks:archive`, `files:save-text`, `files:save-xlsx`
- **Depende de:** `window.felixo.notion`, `window.felixo.files (saveTextFile, saveXlsxFile)`, `notion-table-export / electron/core/xlsx-writer`, `FelixoSelect`, `createRefreshCoordinator / targetChanged (notion-refresh-coordinator)`, `nextAutoSyncDelayMs (notion-sync-backoff)`, `decideSyncStatusAfterNetwork (notion-sync-status)`, `notion-task-views / notion-task-scope / notion-task-sort / notion-table-columns / notion-table-view`, `notion-repo-board / useNotionDetailsSource / NotionRepoBoard`, `DeferredMarkdownContent`
- **Sobreposição:** Mora dentro do bloco Tarefas Notion (overflow-auto). FelixoSelect em portal z 1000 fica acima de tudo, inclusive de diálogos; o seletor de colunas (absolute z-10) é cortado pela rolagem do bloco e só aparece rolando. Colunas sticky (z-10) ficam sob o seletor.
- **Testes:** `src/features/shared/ipc/ipc-failures-2.test.ts`, `src/features/canvas/components/NotionTasksNode.volta.test.tsx`, `scripts/canvas-smoke-notion.cjs` → `sairDaVistaEVoltar`, `src/features/canvas/components/tools/NotionTasksPanel.batch.test.tsx`, `src/features/canvas/components/tools/NotionTasksPanel.export.test.tsx`, `src/features/canvas/services/notion-table-export.test.ts`, `electron/core/xlsx-writer.test.cjs`, `electron/services/file-export-ipc-handlers.test.cjs`, `src/features/canvas/services/notion-refresh-coordinator.test.ts`, `src/features/canvas/services/notion-sync-backoff.test.ts`, `src/features/canvas/services/notion-sync-status.test.ts`, `src/features/canvas/services/notion-table-columns.test.ts`, `src/features/canvas/services/notion-table-view.test.ts`, `src/features/canvas/services/notion-task-scope.test.ts`, `src/features/canvas/services/notion-task-sort.test.ts`, `src/features/canvas/services/notion-task-views.test.ts`, `src/features/canvas/services/notion-tasks-selection.test.ts`, `src/features/canvas/components/NotionTasksNode.sincronizacao.test.tsx`, `src/features/canvas/services/notion-repo-board.test.ts`, `electron/services/notion-ipc-handlers.test.cjs`, `electron/services/notion-service.test.cjs`, `electron/services/notion-connection-store.test.cjs`, `electron/services/notion-client.test.cjs`, `electron/services/storage/notion-cache-repository.test.cjs`, `scripts/canvas-smoke.cjs` → `checarAuditoriaDeAcessibilidade`

| Estado | Quando |
| --- | --- |
| normal | Tabela da database inteira com a visualização ativa, o resumo "Faltam <n> de <total>" com a barra do que está pronto, ordenação por coluna, colunas extras e, no cabeçalho, "Sincronizado <data>"; sincronização automática a cada 1 min (10 min acima de 2.000 linhas; backoff até 15 min a cada falha). Uma linha sem quebra com as abas Painel, Abertas, Concluídas e Todas (com a contagem) e a lista "Visões salvas" e uma linha de filtros (busca, etapa, repositório). Repositório, etapa e busca filtram na tela, sem novo pedido ao Notion. A etapa tem a cor do Notion. A aba Painel troca a tabela pela grade de cartões (NotionRepoBoard); clicar num cartão volta à tabela com aquele repositório escolhido no seletor. No bloco do canvas, cada linha tem uma caixa "Selecionar … para o lote" (até 20 marcadas, zeradas ao trocar de database); com alguma marcada, a faixa "N tasks selecionadas" com "Limpar seleção" e "Abrir lote" aparece acima da tabela. |
| loading | Primeira visita a uma database sem snapshot local: a tabela mostra "Carregando as tarefas do Notion…" até notion:tasks:list; "Revalidando com o Notion…" durante a sincronização; "Carregando conteúdo da página…" no detalhe. |
| empty | Sem conexão ou database: "Sua lista do Notion aparece aqui" + "Configurar agora"; "Nenhuma tarefa encontrada."; "Adicione uma conexão para começar…"; "Esta database não tem outras propriedades.". |
| error | role="alert" com a mensagem do processo principal (guard devolve ok:false), "A ponte do Notion não está disponível nesta versão do app."; rede fora: "Snapshot local desatualizado" / "Dados locais"; erro do conteúdo da página com "Tentar novamente". |
| pending | busyTaskId desabilita os botões da linha durante concluir/arquivar; syncing desabilita "Sincronizar tarefas". |
| success | Aviso no rodapé do bloco (role="status", some em 6 s, não empurra a tabela): "Conexão Notion guardada…", "Conexão validada para …", "Tarefa criada no Notion.", "Tarefa atualizada no Notion.", "Tarefa enviada para a lixeira do Notion.", "Link copiado". |
| disabled | busy desabilita Nova tarefa, Testar, Editar, Remover, Buscar e Guardar; Testar sem token; Guardar conexão com armazenamento seguro indisponível. |
| denied | Conflito de versão (expectedUpdatedAt): "Esta tarefa foi alterada no Notion. Revise antes de salvar de novo." e a lista recarrega; armazenamento seguro indisponível (secureStorage.reason). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => onSort(column)}` (button) | clique | Cabeçalho ordenável (Tarefa/Nome, Estado, Prioridade, Prazo e colunas extras): alterna crescente → decrescente → sem ordem e grava em localStorage felixo:notion-task-sort:<conexão>:<database>. | localStorage indisponível: ordena na sessão e não lembra (try/catch em notion-task-sort). | — |
| `aria-label="Database Notion"` (select) | clique | Troca a database: volta à primeira visualização, mostra o snapshot local (notion:tasks:cached) e revalida com notion:tasks:list; respostas da database anterior são descartadas (notion-refresh-coordinator). (desabilitado: Só aparece com databases listadas.) | Erro da rede em role="alert". A escolha fica no data do bloco (notionDataSourceId); database que sumiu da lista volta para a primeira (notion-tasks-selection). | — |
| `onClick={() => setShowWorkspaceSettings((value) => !value)}` (button) | clique | "Configurar": abre/fecha a seção de conexão e database (aria-expanded). | Sem falha própria. | — |
| `onClick={() => onWriteTasks({ connectionId, dataSourceId })}` (button) | clique | "Escrever tarefas": abre o formulário do Agente com o preset Escritor de tasks e este database já escolhido na abertura (buildTaskWriterPreset); modelo e esforço ficam para a pessoa. (desabilitado: só aparece com conexão e database, no bloco do canvas.) | Sem falha própria; CLI ausente ou conexão sem token aparecem no diálogo de abertura do preset. | — |
| `onClick={() => void openSelectedBatch()}` (button) | clique | "Abrir lote": lê o corpo de cada task marcada (notion:tasks:content, uma por vez) e abre um lote do Orquestrador, com um terminal por task como no "Enviar para agente" (preset Tasks do Notion, conexão do app, pasta do repositório da task e conta lembrada do Codex), pelos mesmos tetos e com o progresso na seção "Lote de tasks". (desabilitado: só aparece com linha marcada, no bloco do canvas; desabilitado enquanto abre.) | CLI notion-tasks ausente ou antiga oferece instalar como no "Enviar para agente"; recusa, instalação que falha, teto esgotado ou Somente leitura mostram o motivo em role="alert" e mantêm a seleção; exceção do IPC vira "Não foi possível abrir o lote." | — |
| `onClick={() => setBatchState({ key: dataSourceId, ids: [] })}` (button) | clique | "Limpar seleção": desmarca as linhas escolhidas para o lote. (desabilitado: enquanto o lote está abrindo.) | Sem falha própria. | — |
| `onClick={startCreatingTask}` (button) | clique | "Nova tarefa": abre o formulário vazio de tarefa. (desabilitado: busy; só aparece com conexão e database.) | Sem falha própria. | — |
| `onClick={() => (showConnectionForm ? setShowConnectionForm(false) : openConnectionForm())}` (button) | clique | "Adicionar"/"Fechar": abre o formulário vazio de uma conexão nova (nome, perfil, token), sem mexer nas já gravadas. | Sem falha própria. | — |
| `aria-label="Conexão Notion"` (select) | clique | Troca a conexão: tira na hora as databases, as tarefas e o aviso da anterior, recarrega as databases (notion:databases:list) e as tarefas; resposta atrasada da anterior é descartada. O formulário de edição fecha. (desabilitado: Só aparece com conexões cadastradas.) | Erro em role="alert". A escolha fica no data do bloco (notionConnectionId); conexão removida volta para a primeira (notion-tasks-selection). | — |
| `aria-label="Testar conexão"` (button) | clique | notion:connections:test; "Conexão validada para <identidade>." e a lista de conexões recarrega. (desabilitado: busy ou conexão sem token.) | role="alert" com "A conexão não respondeu." ou a mensagem do processo principal. | — |
| `aria-label="Editar conexão"` (button) | clique | Abre o formulário com o nome e o perfil da conexão escolhida; "Guardar conexão" atualiza essa conexão (token vazio mantém o atual). (desabilitado: busy.) | Sem falha própria. | — |
| `aria-label="Remover conexão"` (button) | clique | Pede confirm e chama notion:connections:remove (token cifrado apagado); limpa databases e tarefas e avisa que o cache local fica sem credencial. (desabilitado: busy.) | role="alert" "Não foi possível remover a conexão."; cancelar o confirm não faz nada. | — |
| `<RefreshCw size={13} /> Buscar` (button) | clique | "Buscar": mesma listagem de databases com o texto do filtro (Enter no campo faz o mesmo). (desabilitado: busy.) | role="alert" com a mensagem do processo principal. | — |
| `<Save size={13} /> Guardar conexão` (button) | clique | notion:connections:save: cria a conexão nova ou atualiza a que se está editando (token vazio mantém o atual); limpa o campo do token, fecha o formulário, recarrega as conexões e seleciona a gravada. (desabilitado: busy ou armazenamento seguro indisponível (secureStorage.ok === false).) | role="alert" "Não foi possível guardar a conexão.". | — |
| `<Settings2 size={13} /> Configurar agora` (button) | clique | No estado vazio, abre a seção de configuração. | Sem falha própria. | — |
| `aria-label="Sincronizar tarefas"` (button) | clique | loadTasks manual: fecha o detalhe aberto, mostra o snapshot local e revalida a database inteira com notion:tasks:list (fila única com o auto-sync). (desabilitado: busy ou sincronizando.) | role="alert" com a mensagem; com rede fora exibe o snapshot e "Exibindo o último snapshot salvo; a rede está indisponível.". | — |
| `aria-pressed={autoSyncEnabled}` (button) | clique | Liga/desliga a sincronização automática silenciosa (1 min; 10 min acima de 2.000 linhas; backoff até 15 min). | Sem falha própria; a escolha fica no data do bloco (notionAutoSync) e bloco sem o campo abre ligado. | — |
| `aria-label="Repositório das tarefas"` (select) | clique | Escolhe de qual repositório (valor da coluna de agrupamento do Painel) vêm as tarefas em todas as abas, com a contagem da aba ativa; "Todos os repositórios" tira o filtro. Grava em felixo:notion-task-scope:<conexão>:<database>. (desabilitado: Só na tabela (some no Painel) e só com uma coluna agrupável na database.) | localStorage indisponível: filtra na sessão e não lembra. Repositório gravado de outra coluna de agrupamento é ignorado (effectiveRepoFilter). | — |
| `aria-label="Etapa das tarefas"` (select) | clique | Escolhe o valor da coluna de estado (ex.: Urgente, Delegar), na ordem do Notion e com a contagem da aba ativa; "Todas as etapas" tira o filtro. Grava em felixo:notion-task-scope:<conexão>:<database>. (desabilitado: Só na tabela e só se alguma tarefa tiver estado.) | localStorage indisponível: filtra na sessão e não lembra. | — |
| `aria-label="Escolher colunas da tabela"` (button) | clique | Abre/fecha o seletor de colunas; cada caixa grava em localStorage felixo:notion-table-columns:<conexão>:<database>. | Sem falha própria; localStorage indisponível só deixa de lembrar. | — |
| `title="Um cartão por repositório (ou por valor de uma coluna), com o placar das tarefas"` (button) | clique | Aba Painel (role="tab"): troca a tabela pelos cartões da database já carregada, lê a database de detalhes e grava open=true em felixo:notion-repo-board:<conexão>:<database>. | Sem falha própria; localStorage indisponível só deixa de reabrir no Painel. | — |
| ``${tabClass(isActive)} shrink-0`` (button) | clique | Abas fixas (role="tab") Para fazer, Concluídas e Todas, com a contagem do recorte (repositório, etapa, busca e visão salva): filtram a tabela na tela, sem novo pedido ao Notion e sem sair da visão salva aberta; sair do Painel grava open=false em felixo:notion-repo-board:<conexão>:<database>. | Sem falha própria; a visualização ativa que não é o Painel não persiste. | — |
| `aria-label="Visões salvas"` (select) | clique | Lista (com busca acima de 8) das visualizações próprias: escolher uma filtra a tabela por estado e propriedade e o placar das abas passa a contar só ela; "Todas as tarefas" sai dela. Ao lado aparecem editar e excluir. (desabilitado: Só aparece com visualizações próprias salvas.) | Sem falha própria. | — |
| `aria-label={`Editar visualização ${activeCustomView.name}`}` (button) | clique | Abre o editor preenchido com a visualização própria. (desabilitado: Só com uma visualização própria escolhida.) | Sem falha própria. | — |
| `aria-label={`Excluir visualização ${activeCustomView.name}`}` (button) | clique | Pede confirm e tira a visualização de felixo:notion-task-views:<conexão>:<database>; se era a ativa, volta à primeira. (desabilitado: Só com uma visualização própria escolhida.) | Cancelar o confirm não faz nada. | — |
| `aria-label="Fechar aviso"` (button) | clique | Fecha o aviso de sucesso do rodapé do bloco (role="status"), que também some sozinho em 6 s. (desabilitado: Só aparece com um aviso na tela.) | Sem falha própria. | — |
| `onClick={clearFilters}` (button) | clique | "Limpar filtros", na tabela vazia: tira repositório, etapa e busca. (desabilitado: Só aparece sem linhas e com algum filtro ligado.) | Sem falha própria. | — |
| `aria-label="Criar nova visualização"` (button) | clique | "Nova visualização": abre o editor vazio. | Sem falha própria. | — |
| `onClick={createRepoViews}` (button) | clique | "Uma por repositório" (o nome segue a coluna do Painel): pede confirm e cria uma visualização para cada repositório da lista do seletor, só com o filtro dele (estado "Só abertas", ou "Todos" a partir da aba "Todas"), gravadas em felixo:notion-task-views:<conexão>:<database>. O item "Sem Repositório" da lista, quando existe, vira também a aba das tarefas sem repositório (filtro "sem valor"). Quem já tem a sua aba (um filtro só, com aquele valor) não é repetido; repetir a ação não cria nada e avisa. (desabilitado: Só aparece se a coluna do Painel for de escolha (select, multi-select ou status) e houver repositório na lista.) | Cancelar o confirm não faz nada; sem repositório novo mostra "Já existe uma visualização para cada repositório da lista."; localStorage indisponível só deixa de guardar. | — |
| `aria-label="Fechar editor de visualização"` (button) | clique | Fecha o editor de visualização e descarta o rascunho. | Sem falha própria. | — |
| `aria-label="Estado incluído na visualização"` (select) | clique | Escolhe Todos/Só para fazer/Só concluídas no rascunho da visualização. | Sem falha própria. | — |
| `aria-label="Propriedade para filtrar"` (select) | clique | Escolhe a propriedade (select, multi-select, status) do filtro e zera os valores marcados. (desabilitado: Só aparece se a database tiver propriedades filtráveis.) | Sem falha própria. | — |
| `onClick={() => toggleViewDraftValue(choice.value)}` (button) | clique | Um por valor da propriedade, mais "Sem <propriedade>" (select e multi-select): marca/desmarca o valor no rascunho do filtro. "Sem <propriedade>" pega as tarefas com a propriedade vazia. | Sem falha própria. | — |
| `onClick={cancelViewBuilder}>Cancelar` (button) | clique | Cancela o editor de visualização. | Sem falha própria. | — |
| `{editingViewId ? 'Salvar alterações' : 'Criar visualização'}` (button) | clique | Submit: grava a visualização em felixo:notion-task-views:<conexão>:<database> e a ativa. | Nome vazio não envia (required); localStorage indisponível perde a visualização ao remontar. | — |
| `aria-label="Fechar editor" title="Fechar editor"` (button) | clique | Fecha o formulário de tarefa e descarta o rascunho. | Sem falha própria. | — |
| `aria-label="Estado da tarefa"` (select) | clique | Escolhe o estado da tarefa no rascunho (opções lidas do schema; vazio = automático). | Sem falha própria. | — |
| `onClick={cancelTaskComposer}>Cancelar` (button) | clique | Cancela o formulário de tarefa. | Sem falha própria. | — |
| `{editingId ? 'Salvar alterações' : 'Criar tarefa'}` (button) | clique | Submit: notion:tasks:create, ou notion:tasks:update com expectedUpdatedAt; fecha o formulário, avisa e troca só a linha gravada. (desabilitado: busy.) | role="alert" "Não foi possível salvar a tarefa."; conflito recusa a escrita, avisa e mostra a versão atual; título vazio não envia. | — |
| `onClick={() => void toggleTask(task)}` (button) | clique | Um por linha ("Concluir …"/"Reabrir …"): notion:tasks:update com completed invertido e expectedUpdatedAt; troca só a linha. (desabilitado: Enquanto a própria linha está ocupada; só no modo tarefa (hasTaskRoles).) | role="alert" "Não foi possível alterar o estado da tarefa."; conflito avisa e mostra a versão atual. | — |
| `onClick={() => toggleTaskDetails(task)}` (button) | clique | Um por linha: expande/recolhe o detalhe (propriedades fora das colunas + conteúdo da página por notion:tasks:content, uma vez por tarefa). | Erro do conteúdo mostra a mensagem com "Tentar novamente"; o texto da tarefa fica como fallback. | — |
| `aria-label={`Enviar ${task.title} para um agente`}` (button) | clique | Um por linha, só quando o bloco recebe onSendToAgent: confere a CLI notion-tasks (notion:cli:status); ausente ou anterior à 0.5.0, pergunta (window.confirm) e instala com o pipx (notion:cli:install) antes de seguir, lê o corpo (notion:tasks:content) e abre um terminal do preset "Tasks do Notion" com a task no contexto inicial (arquivo) e a conexão do app, na conta do Codex lembrada no launcher (a cadeia automática abre no Login do sistema, com aviso) e na pasta do projeto com o nome do valor da coluna "Repositório" (projects:list; sem projeto com esse nome, avisa e abre sem pasta); o main põe o token da conexão em NOTION_TOKEN só no ambiente desse terminal (cofre safeStorage). (desabilitado: Enquanto a linha está ocupada.) | role="alert": quem recusa a instalação vê "A CLI notion-tasks não está instalada neste computador. Instale com "pipx install notion-automacoes" e envie de novo."; instalação que falha mostra o motivo (sem pipx, erro do pipx ou versão antiga ainda na frente do PATH); com perfil ativo numa CLI que ainda não respeita NOTION_SEM_PERFIL, o aviso diz que ele vence a conexão do app. | — |
| `aria-label={`Editar ${task.title}`}` (button) | clique | Um por linha: abre o formulário preenchido e guarda o updatedAt para a checagem de conflito. (desabilitado: Enquanto a linha está ocupada.) | Sem falha própria. | — |
| `aria-label={`Excluir ${task.title}`}` (button) | clique | Um por linha: pede confirm e manda a tarefa para a lixeira do Notion (notion:tasks:archive); tira a linha. (desabilitado: Enquanto a linha está ocupada.) | role="alert" "Não foi possível arquivar a tarefa."; cancelar o confirm não faz nada. | — |
| `onClick={() => void loadTaskContent(task)}>Tentar novamente` (button) | clique | No detalhe com erro: refaz notion:tasks:content. (desabilitado: Só aparece com erro no conteúdo.) | Mantém o erro com a nova mensagem. | — |
| `onClick={() => void copyTaskLink(task)}` (button) | clique | "Copiar link": copia a URL da página com navigator.clipboard e mostra "Link copiado" por 1,5 s. (desabilitado: Só aparece em tarefa com URL.) | role="alert" "Não foi possível copiar o link automaticamente. Copie manualmente: <url>". | — |
| `t('notion.linhas.mais', { total: ROW_PAGE_SIZE })` (button) | clique | Monta mais 200 linhas no DOM (nextRowLimit); reinicia ao trocar de database. (desabilitado: Só aparece com mais linhas que o limite montado.) | Sem falha própria. | — |
| `aria-label="Exportar"` (button) | clique | Abre o menu CSV, Markdown e Excel (setas, Home/End, Esc e clique fora, como o seletor de colunas). (desabilitado: Sem linha no recorte da tela; não existe na aba Painel.) | Sem falha própria. | `src/features/canvas/components/tools/NotionTasksPanel.export.test.tsx` |
| `onExport(format.value)` (button) | clique | Exporta a visão ativa com etapa, repositório, busca e ordem (todas as linhas, não só as montadas) e as colunas da tela: CSV e Markdown por files:save-text, Excel por files:save-xlsx; nome sugerido "<visão ou database> <data>". Avisa quantas linhas saíram, se a lista veio incompleta e quantas células o Excel cortou. | role="alert" com o motivo da gravação, ou "Não foi possível exportar a tabela."; cancelar o diálogo não é erro. | `src/features/canvas/components/tools/NotionTasksPanel.export.test.tsx` |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Nenhum dos 40 controles é clicado por teste (o smoke só vê o estado vazio, sem conexão); conexão real, sincronização e a matriz multi-SO não foram validadas no canvas. | médio | `3d591f95-497e-810c-9f26-ff8a3e6e53ce` |
| Copiar link nunca foi validado no app real. | baixo | `3d691f95-497e-8105-b007-f7767fe10405` |
| Isolamento entre conexões e DevTools do app empacotado só por checklist manual. | baixo | `3d791f95-497e-8139-8417-f90dd73f2777` |

### Execuções do n8n (ferramenta e conteúdo do bloco)

- **ID:** `ferramenta-execucoes-n8n` · **Dono:** `src/features/canvas/components/tools/N8nExecutionsPanel.tsx`
- **Persistência:** data do bloco: workflowId e falhasVistasAte; a chave fica cifrada no main
- **IPC:** `n8n:executions`, `n8n:execution-retry`, `n8n:execution-stop`, `n8n:open-editor`, `n8n:start`
- **Depende de:** `window.felixo.n8n`, `FelixoSelect`, `openSettings`, `webviewProfilesStore`
- **Sobreposição:** Vive dentro do bloco, rolando com o conteúdo.
- **Testes:** `src/features/canvas/components/tools/N8nExecutionsPanel.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Até 30 execuções, da mais recente para a mais antiga: estado, workflow, início, duração e erro resumido; atualiza a cada 15 s com o bloco na tela e o app visível. |
| loading | "Lendo as execuções…". |
| empty | "Nenhuma execução ainda." |
| error | Aviso com a mensagem do main, mantendo a última lista. |
| pending | ocupado desabilita Ligar, Verificar de novo e Confirmar. |
| success | Aviso "Execução repetida." ou "Pedido de parada enviado.". |
| denied | Sem chave ou chave recusada: explica onde criar a chave. n8n fora do ar: diz o estado e para de consultar as execuções. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `openSettings('integracoes', 'n8n')` (button) | clique | "Abrir Configurações": abre Integrações → Workflows do n8n. | Sem falha própria. | — |
| `n8n.start()` (button) | clique | "Ligar": liga o contêiner do n8n e relê o bloco. | Docker fora do ar ou porta ocupada: a mensagem do main aparece no bloco. | — |
| `Verificar de novo` (button) | clique | Relê o estado sem esperar o recuo. | Sem falha própria. | — |
| `Abrir editor do n8n` (button) | clique | Abre o editor no bloco Página Web do perfil n8n, para criar a chave. | Mensagem do main no bloco. | — |
| `aria-label="Filtrar por workflow"` (select) | clique | Filtra a lista por workflow; a escolha fica no data do bloco (workflowId). | Workflow apagado: a lista vem vazia. | — |
| `Atualizar` (button) | clique | Consulta as execuções na hora. | Aviso com a mensagem do main; a última lista continua na tela. | — |
| `dataDaFalha(novas)` (button) | clique | "Marcar como vistas": grava o início da falha mais recente e tira o destaque. | Sem falha própria. | — |
| `title="Abrir no editor do n8n"` (button) | clique | A linha abre a execução no editor, no bloco Página Web do n8n (reaproveitado). | Mensagem do main no bloco. | — |
| `n8n.stopExecution : n8n.retryExecution` (button) | clique | "Confirmar": repete a execução que falhou ou para a que está em curso, pela API. | Erro fixo do cliente (chave recusada, não encontrada, sem resposta). | — |
| `onClick={() => setConfirmar(null)}` (button) | clique | "Cancelar": desiste de repetir ou parar. | Sem falha própria. | — |
| `onClick={() => setConfirmar(execucao.id)}` (button) | clique | "Repetir"/"Parar": pede a confirmação na própria linha. | Sem falha própria. | — |

### Painel de repositórios (aba Painel do bloco Tarefas Notion)

- **ID:** `painel-repositorios-notion` · **Dono:** `src/features/canvas/components/tools/NotionRepoBoard.tsx`
- **Persistência:** localStorage felixo:notion-repo-board:<conexão>:<database>; processo principal: SQLite notion_task_cache (snapshot da database de detalhes)
- **IPC:** `notion:tasks:list`, `notion:tasks:cached`, `projects:list`, `projects:open-folder`
- **Depende de:** `NotionTasksPanel (tarefas, schema e preferências)`, `useNotionDetailsSource`, `buildRepoCards / filterRepoCards / markLocalFolders (notion-repo-board)`, `FelixoSelect`
- **Sobreposição:** Mora dentro do bloco Tarefas Notion (overflow-auto), no lugar da tabela. Os FelixoSelect da configuração abrem em portal z 1000; a grade quebra em colunas de no mínimo 13rem.
- **Testes:** `src/features/canvas/services/notion-repo-board.test.ts`, `src/features/canvas/components/tools/NotionRepoBoard.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Grade de cartões, um por valor da coluna de agrupamento: nome, barra e "<n>% · <abertas> para fazer · <total> no total", etiquetas e link da database de detalhes; "Sem <coluna>" no fim. |
| loading | "Carregando o placar…" enquanto a lista na tela não é a database inteira (estado "all", sem busca no Notion); "· lendo os detalhes…" até a database de detalhes chegar. |
| empty | "Esta database não tem coluna de escolha, status ou ligação para virar cartão."; "Nenhuma tarefa nesta database."; "Nenhum cartão com esse nome." (busca). |
| error | "· detalhes indisponíveis: <mensagem>" (database de detalhes sem acesso ou rede fora); com snapshot local, "(usando o snapshot local)". O placar continua. |
| disabled | "Ligação com a database de detalhes" travada quando o agrupamento já é uma ligação; "Mostrar repositórios sem tarefas" sem database de detalhes. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Configurar painel"` (button) | clique | Abre/fecha a configuração do Painel (aria-expanded). | Sem falha própria. | — |
| `aria-label="Agrupar cartões por"` (select) | clique | Escolhe a coluna (escolha, múltipla escolha, status ou ligação) que vira cartão e grava em felixo:notion-repo-board:<conexão>:<database>. (desabilitado: Database sem coluna agrupável.) | localStorage indisponível: volta ao automático ao remontar. | — |
| `aria-label="Ligação com a database de detalhes"` (select) | clique | Escolhe a ligação cuja database dá link, etiquetas e arquivado ("Nenhuma" desliga); a database é lida por notion:tasks:cached + notion:tasks:list. (desabilitado: Agrupando por ligação (os detalhes vêm da própria ligação).) | Database sem acesso pela integração: aviso "detalhes indisponíveis" e cartões só com o placar. | — |
| `aria-label={`Abrir as tarefas de ${card.label}`}` (button) | clique | Um por cartão com tarefas: volta à visualização "Todas" com o filtro temporário "<coluna>: <valor>" (o cartão "Sem <coluna>" traz as tarefas sem valor). (desabilitado: Cartão sem tarefas (repositório só da database de detalhes) não é botão.) | Sem falha própria. | — |
| `aria-label={`Abrir a pasta local de ${card.label}`}` (button) | clique | "Abrir pasta", só nos cartões com pasta local: abre a pasta do projeto no gerenciador de arquivos do sistema (projects:open-folder, que só aceita a raiz de um projeto registrado). | Pasta apagada, movida ou fora da lista de projetos, ou sistema sem gerenciador de arquivos: aviso no topo do bloco (role=alert). | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Fora "Abrir pasta", os controles do Painel não são clicados por teste automático (o smoke só vê o bloco sem conexão); a tela foi conferida com dados de fixture fora do app, não no app real com conexão Notion. | médio | `3f291f95-497e-81fe-8670-fe2fc871318d` |

### Busca do canvas: na saída dos terminais

- **ID:** `terminal-output-hits` · **Dono:** `src/features/canvas/components/tools/TerminalOutputHits.tsx`
- **Persistência:** nenhuma: trechos não vão para disco nem log
- **IPC:** nenhum
- **Depende de:** `SearchPanel`, `terminal-search`, `terminal-session-store.getSearch`, `CanvasView.openTerminal`
- **Sobreposição:** Dentro do painel Pesquisar, sem camada própria.
- **Testes:** `src/features/canvas/components/tools/SearchPanel.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Seção do painel Pesquisar, abaixo dos blocos: com 3 letras ou mais, por agente "#N · nome · pasta", o total de ocorrências e os 3 trechos mais recentes. Procura no que o xterm de cada sessão guarda, um terminal por vez, 250 ms depois de parar de digitar. |
| loading | "Procurando…" |
| empty | "Nada na saída dos terminais."; com menos de 3 letras ou sem terminal, a seção não aparece. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={`Abrir ${agent}: ${snippet}`}` (button) | clique | Abre o agente na gaveta, com a barra de busca preenchida e a ocorrência clicada selecionada. | Saída nova depois da busca pode mudar a linha: abre na ocorrência mais perto. Terminal em outra janela: abre o painel, sem a barra. | `src/features/canvas/components/tools/SearchPanel.test.tsx` |

### Navegador de arquivos (árvore, lista e grade)

- **ID:** `tool-project-files` · **Dono:** `src/features/canvas/components/tools/FolderBrowser.tsx`
- **Persistência:** localStorage felixo:file-browser (vista, ordem, ocultos); canvas salvo: blocos de terminal ou de arquivo criados pelo navegador; localStorage felixo:canvas-panel-width:project-browser e felixo:canvas-panel-height:project-browser; nenhuma para a pasta navegada (reabrir o painel volta à lista)
- **IPC:** `projects:list-directory`, `projects:thumbnail`, `text-file:open-in-project`, `text-file:resolve-editor`
- **Depende de:** `folder-view (buildRows, visibleRange)`, `buildRunCommand`, `canRunProjectFile`, `resolveProjectFileClick`, `runFileInTerminal / openTextFileNode (CanvasView)`, `OpenInVsCodeButton`
- **Sobreposição:** CanvasPanel absolute z-20 (z-30 com foco dentro), top-16, left = 1rem + largura viva da sidebar; abaixo da sidebar (26, salvo quando a gaveta aperta e o painel avança sobre ela, até o trilho, em z-30), dos toasts/overlay isBusy (50), dos diálogos (60) e do FelixoSelect (1000); mesmo z da lista Elementos (z-20, direita). Porte lg; o caminho e a barra de ações ficam presos no alto e embaixo da moldura
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarProjetos`, `src/features/canvas/components/tools/FolderBrowser.test.tsx`, `src/features/canvas/components/tools/folder-view.test.ts`, `src/features/canvas/services/project-file-action.test.ts`, `src/features/canvas/services/run-file-command.test.ts`, `src/features/canvas/components/terminal-open-file.test.ts`, `electron/services/projects-ipc-handlers.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | caminho clicável, troca de visualização (árvore, lista com tamanho/data/tipo, grade com miniatura), ordem, ocultos, filtro e a barra de ações do item escolhido; só o que está à vista é desenhado |
| loading | "Carregando…" com spinner na pasta atual ou, na árvore, dentro da pasta aberta |
| empty | "Pasta vazia.", "Nenhum item com esse nome." ou "Esta pasta só tem itens ocultos." |
| error | projects:list-directory com ok=false: mensagem no lugar da lista; text-file:open-in-project recusado ou sem editor de terminal: mensagem na barra de ações |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Voltar para a pasta anterior"` (button) | clique | sobe um nível; na raiz volta à lista de projetos | a falha ao listar aparece no lugar da lista | — |
| `onClick={() => navigate(segments.slice(0, index).join('/'))}` (button) | clique | trecho do caminho: vai direto para aquela pasta | a falha ao listar aparece no lugar da lista | — |
| `onClick={() => changePrefs({ view })}` (button) | clique | escolhe árvore, lista ou grade de ícones; a escolha fica lembrada | sem armazenamento, vale só até fechar o painel | — |
| `onClick={() => changePrefs({ descending: !prefs.descending })}` (button) | clique | inverte a ordem (o campo "Ordenar por" escolhe nome, data, tamanho ou tipo; pastas sempre primeiro) | sem falha própria (estado local) | — |
| `onClick={() => changePrefs({ showHidden: !prefs.showHidden })}` (button) | clique | mostra ou esconde os ocultos (nome com ponto no início, node_modules, thumbs.db, desktop.ini) | sem falha própria (estado local) | — |
| `changePrefs(prefs.sortKey === key ?` (button) | clique | cabeçalho de coluna da lista: ordena por ela; tocar de novo inverte (desabilitado: só existe na lista; colunas somem em painel estreito) | sem falha própria (estado local) | — |
| `role={tree ? 'treeitem' : undefined}` (button) | clique | linha da árvore ou da lista: um clique entra na pasta (na árvore, abre ou fecha) ou escolhe o arquivo; duplo clique roda o binário ou abre o texto no editor de terminal | sem editor: mensagem na barra de ações | — |
| `<Thumbnail rootPath={root.path} entry={entry} />` (button) | clique | item da grade: mesmo clique e duplo clique da linha; imagem pede miniatura (projects:thumbnail) | sem miniatura fica o ícone | — |
| `onClick={() => navigate(selected.relativePath)}` (button) | clique | "Entrar": abre a pasta escolhida na árvore (desabilitado: só com uma pasta escolhida (árvore)) | a falha ao listar aparece no lugar da lista | — |
| `onClick={() => void editInTerminal(selected)}` (button) | clique | pede o editor (text-file:resolve-editor) e abre um terminal com ele e o arquivo, fechando o painel (desabilitado: só com arquivo de texto escolhido) | sem editor: "Nenhum editor de terminal disponível." (ou a mensagem do processo principal) | — |
| `onClick={() => run(selected)}` (button) | clique | cria um bloco de terminal cujo processo é o arquivo (buildRunCommand), rótulo "<arquivo> · <pasta>", cwd = pasta do arquivo, e fecha o painel (desabilitado: só com arquivo que canRunProjectFile aceita) | sem falha própria no painel: erro ao iniciar aparece no bloco de terminal criado | — |
| `onClick={() => void openInCanvas(selected.entry)}` (button) | clique | text-file:open-in-project autoriza o arquivo (projeto ou pasta aberta); com ok, cria um bloco de arquivo no canvas e fecha o painel (desabilitado: só com arquivo escolhido) | recusa: mensagem do processo principal ou "Não foi possível abrir o arquivo." | — |

### Prompts — prévia da importação de .md

- **ID:** `tool-prompts-import` · **Dono:** `src/features/canvas/components/tools/PromptImportPreview.tsx`
- **Persistência:** processo principal: automations:save (o mesmo dos prompts personalizados); nenhuma para a prévia e as ações escolhidas
- **IPC:** `automations:save`
- **Depende de:** `prompt-markdown`, `FelixoSelect`, `PromptsPanel`
- **Sobreposição:** Dentro do painel Prompts (porte xl), acima da lista
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarPromptsEmMarkdown`, `src/features/canvas/services/prompt-markdown.test.ts`

| Estado | Quando |
| --- | --- |
| normal | aparece no topo do painel Prompts depois de "Importar .md" (arquivos, o seletor aceita vários) ou "Importar pasta" (todos os .md da pasta, o resto é ignorado): uma linha por arquivo com nome, tópico, situação (novo, já existe com mudanças, já existe igual, não pode ser importado) e a ação; nada é gravado antes de confirmar |
| empty | sem .md na escolha, mais de 200 arquivos ou todos acima de 1 MB: a prévia nem abre e um aviso em vermelho aparece no painel |
| error | arquivo inválido (tópico inexistente, corpo vazio, cabeçalho aberto, id repetido na mesma importação) fica na prévia com o motivo e só pode ser pulado; falha ao gravar: "N importados; M não puderam ser salvos." |
| pending | confirmação gravando um a um (automations:save): "Importando…" e os botões travados |
| success | aviso no painel: "N prompts importados."; os prompts entram ou se atualizam na lista |
| disabled | Importar com nada a gravar (tudo em Pular); os dois botões enquanto importa |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={`O que fazer com` (select) | clique | escolhe a ação do arquivo: novo cria ou pula; já existe com mudanças sobrescreve (mantém o id, então o histórico de inserções não perde a referência), mantém os dois (cria outro id, nome com "(importado)") ou pula; igual pula por padrão (desabilitado: só aparece em arquivo válido) | sem falha própria (estado local) | — |
| `onClick={onCancel}` (button) | clique | fecha a prévia sem gravar nada (desabilitado: importação em andamento) | sem falha própria (estado local) | — |
| `data-felixo-prompt-import-confirm` (button) | clique | grava cada arquivo não pulado por automations:save (id do arquivo mantido ao criar e ao sobrescrever; sem id, gera um) e atualiza a lista (desabilitado: nada a gravar (tudo em Pular) ou importando) | IPC recusado ou rejeitado em um arquivo: os demais seguem e o aviso conta quantos falharam | — |

### Prompts — gerador de prompts

- **ID:** `tool-prompts-generator` · **Dono:** `src/features/canvas/components/tools/PromptGeneratorForm.tsx`
- **Persistência:** processo principal: automations:save, com os campos de origem na coluna generator_fields (migração 027); nada é gravado antes de "Salvar no catálogo"
- **IPC:** `automations:save`
- **Depende de:** `prompt-generator`, `prompt-delivery-feedback`, `custom-automation-creation`, `FelixoSelect`, `PromptsPanel`, `i18n (useI18n)`
- **Sobreposição:** Dentro do painel Prompts (porte xl), acima da lista
- **Testes:** `src/features/canvas/components/tools/PromptGeneratorForm.test.tsx`, `src/features/canvas/services/prompt-generator.test.ts`

| Estado | Quando |
| --- | --- |
| normal | aparece no topo do painel Prompts ao clicar em "Gerar prompt" (ou "Editar no gerador" num prompt salvo por ele): objetivo (obrigatório), contexto e formato de saída, e recolhidos restrições e critério de aceite; a prévia (montarPrompt) acompanha os campos e é editável; a tela diz que monta tudo neste computador, sem IA e sem rede |
| empty | sem objetivo: a prévia fica vazia ("Preencha o objetivo para ver o prompt.") e as três ações travadas |
| error | clipboard recusado, terminal que não confirma ou gravação recusada: aviso em vermelho no próprio gerador, que continua aberto com o texto |
| pending | envio: "Enviando…" no botão; gravação: "Salvando…"; os dois travam as ações enquanto durar |
| success | aviso role=status: "Prompt copiado para a área de transferência.", o aviso de entrega do catálogo (digitado no terminal ou copiado quando não há terminal) ou "Prompt salvo no catálogo." |
| disabled | Copiar e Enviar sem texto na prévia; Salvar sem objetivo; Enviar e Salvar enquanto um deles roda |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={onClose}` (button) | clique | fecha o gerador sem gravar nada; os campos digitados se perdem | sem falha própria (estado local) | — |
| `onClick={() => setEditedText(null)}` (button) | clique | descarta o texto editado à mão na prévia e volta a montá-lo a partir dos campos (desabilitado: só aparece depois de editar a prévia) | sem falha própria (estado local) | — |
| `onChange={(value) => setScope(value as AutomationScope)}` (select) | clique | escolhe o tópico com que o prompt será salvo no catálogo; não muda o texto | sem falha própria (estado local) | — |
| `onClick={() => void copy()}` (button) | clique | navigator.clipboard.writeText com o texto exato da prévia (desabilitado: prévia vazia (sem objetivo)) | clipboard recusado: "Não foi possível copiar. Selecione o texto da prévia e copie à mão." | — |
| `onClick={() => void send()}` (button) | clique | onInsertPrompt com a inserção de origem "generator" e autoSubmit=false: o mesmo envio do catálogo (digita no terminal expandido, sem Enter; sem terminal, copia e avisa); o texto não vai para log nem telemetria (desabilitado: prévia vazia ou envio/gravação em andamento) | mesmos avisos do Inserir (describeSingleInsertFeedback), em vermelho quando o terminal não confirma | — |
| `onClick={() => void save()}` (button) | clique | createCustomAutomation grava o prompt personalizado (nome sugerido pela primeira linha do objetivo, tópico escolhido) junto com os campos de origem (coluna generator_fields); salvar de novo atualiza o mesmo prompt; "Editar no gerador" na lista reabre com os campos (desabilitado: sem objetivo ou envio/gravação em andamento) | IPC recusado: "Não foi possível criar este prompt. Tente novamente." no próprio gerador | — |

### Hospedeiro dos painéis de ferramenta

- **ID:** `tool-panel-host` · **Dono:** `src/features/canvas/components/CanvasToolPanels.tsx`
- **Persistência:** nenhuma: activeTool vive em useState do CanvasView (o reload fecha qualquer painel)
- **IPC:** nenhum
- **Depende de:** `CanvasView (activeTool, setActiveTool, openTool, toolOpenRequest)`, `canvas-tool-loaders (Lazy*)`, `TOOL_LABELS`, `CanvasPanel`
- **Sobreposição:** sem superfície própria além dos fallbacks, que usam a moldura CanvasPanel (porte sm, z-20/z-30). Fechar devolve o foco no próximo quadro: Busca → [data-canvas-tool-trigger="search"]; demais → menu de ferramentas ou botão do rail que não esteja aria-hidden/inert. Trocar de ferramenta desmonta o painel anterior na hora, sem animação de saída
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarCarregamentoDosPaineis`, `src/features/canvas/components/focus-keyboard-a11y.test.ts`, `scripts/canvas-smoke-teclado.cjs` → `checarFocoAoFecharPresetsDeAgente`, `scripts/canvas-smoke.cjs` → `checarFocoAoAbrirFerramenta`, `scripts/canvas-smoke-prompts.cjs` → `abrirPainel`, `src/features/onboarding/onboarding-catalog.test.ts`

| Estado | Quando |
| --- | --- |
| normal | activeTool escolhe o painel lazy no switch (Notificações e Tarefas Notion moram fora); null não renderiza nada |
| loading | chunk do painel baixando: o Suspense mostra um CanvasPanel "Carregando <ferramenta>…" (role=status, panelId loading-<ferramenta>) |
| error | import do chunk ou render do painel lançou: ToolPanelErrorBoundary mostra "Não foi possível carregar este painel." (role=alert, panelId error-<ferramenta>); trocar de ferramenta zera o erro |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => window.location.reload()}` (button) | clique | Recarregar app: window.location.reload() recarrega o renderer inteiro, e o canvas é relido do processo principal | se o chunk continua faltando (instalação corrompida), o mesmo erro volta ao reabrir a ferramenta; o React.lazy guarda a falha até o reload | — |

### Moldura comum dos painéis (CanvasPanel)

- **ID:** `tool-panel-frame` · **Dono:** `src/features/canvas/components/tools/CanvasPanel.tsx`
- **Persistência:** localStorage felixo:canvas-panel-width:<panelId> (só depois de arrastar ou usar as setas; Home apaga); localStorage felixo:canvas-panel-height:<panelId>; nenhuma para recolhido
- **IPC:** nenhum
- **Depende de:** `useExitAnimation`, `usePanelOpenRequest (PanelOpenRequestContext, provido pelo CanvasToolPanels)`, `useResizablePanelWidth`, `useResizablePanelHeight`, `useCanvasSurfaces (occupancy, reportPanelWidth, viewport)`, `getPanelMaxHeight`
- **Sobreposição:** absolute z-20, z-30 com foco dentro (focus-within); top-16 (workspace: top-4), left = 1rem + largura viva da sidebar; maxWidth = viewport − sidebar − inspector − 32 px. Abaixo da sidebar (26), do overlay isBusy/toasts (50), dos diálogos (60) e do FelixoSelect (1000); mesmo z da lista Elementos
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarMolduraDosPaineis`, `scripts/canvas-smoke-paineis.cjs` → `checarLarguraPorVistaDoPainel`, `scripts/canvas-smoke.cjs` → `checarPainelNosDoisEixos`, `scripts/canvas-smoke.cjs` → `checarFocoAoAbrirFerramenta`, `scripts/canvas-smoke.cjs` → `checarReaberturaDuranteSaidaDoPainel`, `scripts/canvas-smoke.cjs` → `checarElementosAbertosEmViewportsCriticos`, `scripts/canvas-smoke-onboarding.cjs` → `sb6`, `src/features/canvas/services/panel-sizing.test.ts`, `src/features/canvas/services/canvas-surfaces.test.ts`, `src/features/canvas/hooks/exit-animation-controller.test.ts`

| Estado | Quando |
| --- | --- |
| normal | region rotulada pelo título; entra com felixo-anim-panel-in e se foca se o foco não estiver dentro; largura = occupancy.panel (decidida pelo coordenador), altura do conteúdo até getPanelMaxHeight (janela − 152, piso 240). Recolhido: coluna de 44 px com a inicial do título, conteúdo hidden e sem alças. Alças role=separator (não contadas): largura com arrasto, setas ±24 (Shift ±80), Home/duplo clique = padrão; altura com ↑↓ e Home = altura do conteúdo |
| pending | fechando: felixo-anim-panel-out por 160 ms (PANEL_EXIT_MS) antes do onClose; um pedido de abrir a mesma ferramenta nesse intervalo (Ctrl+K, o campo de pesquisa da topbar, a aba Cadeia de Limites e uso) cancela o fechamento e o painel fica aberto |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={`Abrir painel ${title} em janela`}` (button) | clique | Leva o painel para uma janela própria sem fechá-lo; outra ferramenta pode abrir no canvas ao mesmo tempo | Janela recusada pelo sistema: o conteúdo volta e a barra de status avisa | — |
| `onClick={() => setCollapsed((current) => !current)}` (button) | clique | alterna collapsed: recolhido vira coluna de 44 px (COLLAPSED_SURFACE_WIDTH), esconde conteúdo e alças e reporta 44 px ao coordenador, devolvendo largura ao canvas | sem falha própria; o estado não persiste (reabrir volta expandido) | — |
| `onClick={requestClose}` (button) | clique | requestClose(): consulta confirmClose (o detalhe de prompt com rascunho pergunta) e, se seguir, toca a animação de saída (160 ms) e chama onClose — o hospedeiro limpa activeTool e devolve o foco ao gatilho; Esc dentro do painel faz o mesmo quando ninguém deu preventDefault (o FelixoSelect aberto dá) | sem falha própria; edições com debounce pendente em Notas e Prompts são gravadas ao desmontar, e Esc ou Fechar com rascunho não salvo no detalhe de prompt pedem confirmação | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| só o painel Buscar tem evidência visual nos viewports críticos; os outros painéis (portes md/xl e workspace) nunca foram medidos | médio | `3ce91f95-497e-81c9-8c3b-def9ed09d58c` |

### Menu de ferramentas da sidebar

- **ID:** `tool-menu` · **Dono:** `src/features/canvas/components/tools/CanvasToolsMenu.tsx`
- **Persistência:** nenhuma para o menu (seção Ferramentas sem storageKey: volta recolhida a cada sessão); arquivo .fxcanvas escolhido pela pessoa (exportar); canvas salvo substituído (importar)
- **IPC:** `canvas:export`, `canvas:validate-import`, `canvas:import`, `files:save-text`, `file:get-pending`
- **Depende de:** `preloadCanvasTool`, `CanvasToolbar (SidebarSection Ferramentas, importInputRef)`, `useCanvasTransfer (exportAll, importFile, arquivo aberto pelo sistema, isBusy)`
- **Sobreposição:** dentro da sidebar (z-26), na seção recolhível "Ferramentas"; com a sidebar recolhida (trilho de 52 px) o menu não aparece. Não cobre nada: os painéis que abre nascem à direita da sidebar
- **Testes:** `src/features/canvas/hooks/useCanvasTransfer.test.tsx`, `scripts/canvas-smoke-prompts.cjs` → `abrirPainel`, `scripts/canvas-smoke-contas.cjs` → `abrirLimitesEUso`, `scripts/canvas-smoke-paineis.cjs` → `checarExportarEImportarCanvas`, `electron/core/devtools-save-file-guard.test.cjs`, `electron/services/canvas-transfer.test.cjs`, `src/features/onboarding/onboarding-catalog.test.ts`

| Estado | Quando |
| --- | --- |
| normal | seção "Ferramentas" da sidebar (nasce recolhida, sem lembrar) com os grupos Workspace (Projetos, Notas, Modelos, Prompts, Skills, Source Control), Operação (Fetch All, Tarefas Notion, Limites e uso, Orquestrador, QA Logger, Pedidos de escrita, Presets de agente) e Transferência; a ferramenta ativa ganha is-active |
| disabled | Exportar e Importar canvas desabilitados enquanto isBusy (limpando ou transferindo) |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => onSelect(tool)}` (button) | clique | hover/foco pré-carrega o chunk daquela ferramenta (preloadCanvasTool); o clique alterna activeTool no CanvasView (a mesma ferramenta fecha); Tarefas Notion e Execuções do n8n não abrem painel: criam/focam o bloco (NotionTasksNode, N8nExecutionsNode) | falha no pré-carregamento é engolida de propósito; a falha real aparece no painel de erro do hospedeiro ao abrir | `scripts/canvas-smoke-prompts.cjs` → `abrirPainel` |
| `onClick={run}` (button) | clique | Exportar: canvas:export monta o pacote e files:save-text abre o "Salvar como" de um .fxcanvas; Exportar com a saída dos terminais: o mesmo, levando a cauda (até 1 MB por terminal, 8 MB no total) do arquivo em disco de cada bloco, crua, que a importação devolve ao arquivo do bloco; Importar: abre o seletor (input escondido na barra), valida tamanho (60 MB) e conteúdo (canvas:validate-import), pede confirmação e substitui o canvas (canvas:import), fechando qualquer ferramenta. O mesmo import roda sem clique quando o sistema manda o app abrir um .fxcanvas (duplo clique ou Abrir com): file:get-pending entrega o conteúdo depois de o canvas carregar, e a confirmação mostra o nome do arquivo (desabilitado: isBusy) | erros viram window.alert com a mensagem ("Não foi possível exportar o canvas.", "Arquivo .fxcanvas inválido." …); cancelar o salvar ou o confirm não faz nada; importação falha regrava os blocos atuais | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Exportar canvas (arquivo gravado com os blocos) e Importar canvas (confirmação aceita, canvas devolvido ao exportado) são exercitados (checarExportarEImportarCanvas); "Exportar com a saída dos terminais" e a recusa da confirmação também; só o canvas travado segue sem teste de interface | médio | `3ec91f95-497e-81ca-8319-ee657b0b6492` |

### Detalhe de preset de prompt

- **ID:** `tool-prompt-detail` · **Dono:** `src/features/canvas/components/tools/PromptDetailPanel.tsx`
- **Persistência:** processo principal: override do preset (automations:save / automations:delete); nenhuma para o rascunho (Esc, Fechar e Voltar perguntam antes de descartá-lo); localStorage felixo:canvas-panel-width:prompt-detail e felixo:canvas-panel-height:prompt-detail (gravados ao redimensionar, mas a moldura não os relê ao entrar no detalhe)
- **IPC:** `automations:save`, `automations:delete`, `context-file:write`, `pty:write`
- **Depende de:** `PromptsPanel (editPreset, removeCustomAutomation, insertPrompt)`, `FelixoSelect`, `prompt-overrides`
- **Sobreposição:** dentro da moldura do PromptsPanel (porte xl, z-20/z-30); rodapé de ações colado à borda inferior (-mb-3); a textarea (min-h-80) rola dentro do painel
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarDetalheDoPrompt`, `src/features/shared/ipc/ipc-failures-2.test.ts`, `src/features/canvas/services/prompt-overrides.test.ts`

| Estado | Quando |
| --- | --- |
| normal | campos Nome, Descrição, Escopo e Prompt completo do preset como rascunho local, sem autosave, dentro da moldura do PromptsPanel (panelId prompt-detail) |
| pending | rascunho diferente do salvo (isDirty): faixa com Cancelar e Salvar, e Inserir travado |
| success | "Salvo" no lugar de Inserir por 1,5 s depois de Salvar (não aparece na primeira gravação de um preset; ver lacuna) |
| disabled | Restaurar padrão sem edição salva (canResetToPreset falso); Inserir com rascunho pendente |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Voltar à lista` (button) | clique | com rascunho pendente pede window.confirm("Descartar as edições não salvas deste prompt?"); confirmado ou sem rascunho, volta à lista (detailId = null) | cancelar o confirm mantém o detalhe | — |
| `value={scope}` (select) | clique | muda o escopo no rascunho local; só grava em Salvar | sem falha própria (estado local) | — |
| `onClick={cancelDraft}` (button) | clique | volta todos os campos ao texto salvo, sem gravar (desabilitado: só aparece com rascunho pendente) | sem falha própria (estado local) | — |
| `onClick={() => void saveDraft()}` (button) | clique | onSave → editPreset: grava o rascunho inteiro como override do preset (upsertPresetOverride) com debounce de 500 ms (automations:save); o item ganha o selo "editado" (desabilitado: só aparece com rascunho pendente) | falha de gravação vira aviso no item da lista, invisível no detalhe e apagado em 2,5 s; fechar o painel antes de 500 ms grava o pendente na hora | — |
| `onClick={onReset}` (button) | clique | Restaurar padrão: apaga o override (automations:delete) e o texto padrão do preset volta, sem confirmação (desabilitado: sem edição salva) | falha ao restaurar o padrão avisa na barra de status e o override continua | — |
| `onClick={onInsert}` (button) | clique | insertPrompt do PromptsPanel: digita o prompt no terminal expandido sem Enter, ou copia (desabilitado: rascunho pendente) | nenhum retorno no detalhe: Enviando, Feito e Tentar de novo só aparecem na lista; sem trava contra duplo clique | — |

### Cabeçalho do Source Control

- **ID:** `tool-git-repo-bar` · **Dono:** `src/features/canvas/components/tools/GitRepoBar.tsx`
- **Persistência:** nenhuma (o GitPanel guarda o último repositório)
- **IPC:** `git:switch-branch`, `git:create-branch`, `git:fetch`, `git:pull`, `git:push`, `projects:pick-folder`
- **Depende de:** `GitPanel (openFolder, runAction, sync)`, `FelixoSelect`
- **Sobreposição:** topo do Source Control; quebra em linhas quando o painel estreita; sem camada própria
- **Testes:** `src/features/canvas/components/tools/GitPanel.test.tsx`, `scripts/canvas-smoke-paineis.cjs` → `checarSourceControl`

| Estado | Quando |
| --- | --- |
| normal | repositório atual (projetos cadastrados e pastas abertas) com "Abrir pasta" e "Clonar repositório" (tool-clone-repository); branch atual com "Nova branch"; botão do remoto que muda com o estado (Publicar branch, Puxar, Enviar ou Buscar, com ↑ à frente e ↓ atrás), Buscar e Atualizar |
| empty | sem repositório: só o seletor, "Abrir pasta" e "Clonar repositório" |
| disabled | remoto, branch e atualizar travados enquanto busy; Publicar branch sem remoto origin ou com HEAD solto |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={onToggleExplorer}` (button) | clique | mostra/esconde a coluna do explorador (desabilitado: só aparece com um repositório carregado) | sem falha própria (estado local, não persiste) | — |
| `aria-label={t('git.repositorio')}` (select) | clique | git:resolve-folder e abre o repositório: resumo, árvore, branches e histórico, com o primeiro arquivo alterado já no diff | pasta sem git oferece o git init; recusa vira mensagem em vermelho | — |
| `onClick={onOpenFolder}` (button) | clique | seletor nativo de pasta (projects:pick-folder); subpasta de um repositório abre a raiz dele e avisa | cancelar não faz nada; pasta sem git oferece o git init | — |
| `aria-label="Branch"` (select) | clique | git:switch-branch para a branch escolhida (ignora a atual) e relê a tela (desabilitado: busy) | recusa (ex.: alterações que impedem a troca): mensagem do git em vermelho | — |
| `onClick={() => setNewBranch(newBranch === null ? '' : null)}` (button) | clique | abre/fecha o campo do nome da branch nova (desabilitado: busy) | sem falha própria (estado local) | — |
| `onClick={() => onSync(sync.kind)}` (button) | clique | git:push (publica com upstream em origin quando falta; sem force), git:pull (só avanço rápido) ou git:fetch --prune, conforme o estado, e relê a tela (desabilitado: busy, ou Publicar branch sem origin) | recusa: mensagem do git sem segredo, ou o fallback, em vermelho | — |
| `onClick={() => onSync('fetch')}` (button) | clique | git:fetch quando o botão principal é outro (é a saída de um envio recusado) (desabilitado: busy; só aparece com remoto origin) | recusa: mensagem do git ou "Falha ao buscar (fetch)." em vermelho | — |
| `onClick={onRefresh}` (button) | clique | relê resumo, árvore, branches, histórico e o arquivo aberto (desabilitado: busy) | leitura recusada vira mensagem em vermelho | — |
| `type="submit" disabled={busy \|\| !newBranch.trim()}` (button) | clique | git:create-branch (switch -c a partir da atual, levando o que não foi commitado) e fecha o campo (desabilitado: busy ou nome vazio) | recusa (nome inválido ou repetido): mensagem em vermelho e o nome digitado fica | — |
| `onClick={() => setNewBranch(null)}` (button) | clique | fecha o campo sem criar | sem falha própria (estado local) | — |

### Arquivos alterados (Source Control)

- **ID:** `tool-git-changes` · **Dono:** `src/features/canvas/components/tools/GitChangesList.tsx`
- **Persistência:** nenhuma (marcações valem até trocar de repositório ou fechar o painel)
- **IPC:** `git:discard-file`, `git:get-file-diff`
- **Depende de:** `GitPanel (excluded, openFromList, discard)`, `git-status (splitPath, statusDescriptor, isConflict)`
- **Sobreposição:** coluna da esquerda, aba Alterações; rola por dentro, acima da caixa do commit
- **Testes:** `src/features/canvas/components/tools/GitPanel.test.tsx`, `scripts/canvas-smoke-paineis.cjs` → `checarSourceControl`, `src/features/canvas/components/tools/git-status.test.ts`

| Estado | Quando |
| --- | --- |
| normal | contador, caixa "marcar todos" e uma linha por arquivo (caixa de incluir no commit, nome, pasta, descartar, letra de status comparada ao último commit) |
| empty | sem alterações a lista não é montada: o GitPanel mostra "Sem alterações pendentes." |
| disabled | caixas e descartar travados enquanto busy; em merge as caixas ficam travadas; arquivo em conflito não pode ser marcado |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => onOpen(entry)}` (button) | clique | abre o diff do arquivo contra o último commit (git:get-file-diff) e revela as pastas dele no explorador | diff recusado: mensagem em vermelho e o leitor diz "Não foi possível ler as diferenças deste arquivo." | — |
| `onClick={() => onDiscard(entry)}` (button) | clique | window.confirm (arquivo novo: "Mover o arquivo novo … para a lixeira"; demais: "Descartar as alterações de … e voltar ao último commit?") e git:discard-file; renomeação devolve o nome antigo; relê status e árvore (desabilitado: busy) | cancelar não faz nada; recusa vira mensagem em vermelho | — |

### Explorador do repositório (Source Control)

- **ID:** `tool-git-explorer` · **Dono:** `src/features/canvas/components/tools/GitExplorer.tsx`
- **Persistência:** nenhuma: filtro, pastas abertas e "só o que mudou" vivem no estado do GitPanel
- **IPC:** `git:list-files`, `git:read-file`, `git:get-file-diff`
- **Depende de:** `GitPanel (expanded, query, changedOnly, openPath)`, `repo-tree (filterRepoTree)`, `statusDescriptor`
- **Sobreposição:** primeira coluna do Source Control, opcional e fechada de início (botão no cabeçalho); sem camada própria
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarSourceControl`, `scripts/canvas-smoke-paineis.cjs` → `checarSourceControl`, `src/features/canvas/components/focus-keyboard-a11y.test.ts`, `src/features/canvas/components/tools/repo-tree.test.ts`, `src/features/canvas/components/tools/git-status.test.ts`

| Estado | Quando |
| --- | --- |
| normal | árvore do que o git enxerga (sem ignorados), pastas com contador de alterados; filtro por texto e "só o que mudou" abrem a árvore inteira; repositório grande avisa que mostra só os primeiros arquivos |
| loading | "Lendo o repositório…" enquanto git:list-files responde |
| empty | "Nada alterado por aqui." (só alterados) ou "Nenhum arquivo corresponde ao filtro." — este também quando git:list-files falha |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => onChangedOnlyChange(!changedOnly)}` (button) | clique | alterna mostrar só arquivos alterados (aria-pressed); com filtro ativo todas as pastas abrem | sem falha própria (estado do GitPanel, não persiste) | — |
| `onClick={() => onToggleDir(node.path)}` (button) | clique | abre/fecha a pasta (toggleDir em expanded) | sem falha própria (estado local) | — |
| `onClick={() => onOpenFile(node.path)}` (button) | clique | openPath: arquivo alterado abre o diff contra o último commit; arquivo limpo abre o conteúdo (git:read-file) | leitura recusada: mensagem em vermelho e "Não foi possível ler este arquivo."; acima de 1 MB: "Arquivo grande demais para abrir aqui"; binário: aviso de binário | — |

### Histórico (Source Control)

- **ID:** `tool-git-history` · **Dono:** `src/features/canvas/components/tools/GitHistory.tsx`
- **Persistência:** nenhuma (relido a cada abertura e ação via git:get-log)
- **IPC:** `git:get-log`
- **Depende de:** `GitPanel (commits, commitHash, historyLoading, ahead, historyReadAt)`, `formatRelativeTime`
- **Sobreposição:** coluna da esquerda, aba Histórico; sem camada própria
- **Testes:** `src/features/canvas/components/tools/GitPanel.test.tsx`, `src/features/shared/ipc/ipc-failures.test.ts`, `electron/services/git-service.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | uma linha clicável por commit (assunto, autor, há quanto tempo); os não enviados vêm marcados e o escolhido fica destacado |
| loading | "Lendo o histórico…" |
| empty | "Nenhum commit ainda." |
| error | git:get-log recusado: mensagem em vermelho no painel |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => onSelect(commit)}` (button) | clique | mostra o commit ao lado (GitCommitView) | sem falha própria (estado local) | — |

### Commit escolhido (Source Control)

- **ID:** `tool-git-commit-view` · **Dono:** `src/features/canvas/components/tools/GitCommitView.tsx`
- **Persistência:** nenhuma
- **IPC:** `git:get-commit`, `git:get-commit-diff`
- **Depende de:** `GitPanel (shownCommit)`, `GitDiffView`, `git-status (badgeForCode)`
- **Sobreposição:** coluna da direita na aba Histórico; rola por dentro; sem camada própria
- **Testes:** `src/features/canvas/components/tools/GitPanel.test.tsx`, `scripts/canvas-smoke-paineis.cjs` → `checarSourceControl`, `electron/services/git-service.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | título, descrição, autor, hash e data; a lista de arquivos do commit e o diff do escolhido (o primeiro de início) |
| loading | "Lendo o commit…" e "Lendo diferenças…" |
| error | git:get-commit ou git:get-commit-diff recusado: mensagem em vermelho; diff grande demais tem aviso próprio |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => setOpened(file)}` (button) | clique | git:get-commit-diff do arquivo (o commit de merge compara com o primeiro pai) | recusa: mensagem em vermelho e "Não foi possível ler as diferenças deste arquivo." | — |

### Leitor de diff e conteúdo (Source Control)

- **ID:** `tool-git-diff-view` · **Dono:** `src/features/canvas/components/tools/GitDiffView.tsx`
- **Persistência:** nenhuma
- **IPC:** `git:get-file-diff`, `git:get-commit-diff`, `git:read-file`
- **Depende de:** `GitPanel (selected, diff, fileContent, readerLoading)`, `GitCommitView`, `parseDiff (git-diff)`
- **Sobreposição:** coluna da direita do Source Control (embaixo quando estreito); rola por dentro (felixo-scm-diff-body); sem camada própria
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarDiffGrandeDoGit`, `scripts/canvas-smoke-paineis.cjs` → `checarSourceControl`, `src/features/canvas/components/tools/git-diff.test.ts`

| Estado | Quando |
| --- | --- |
| normal | cabeçalho com caminho e lado (alterações, arquivo novo, sem alterações + tamanho, ou o hash do commit) e tabela com números de linha (antiga e nova no diff, com + e −; uma coluna no conteúdo) |
| loading | "Lendo diferenças…" ou "Lendo o arquivo…" |
| empty | sem arquivo: "Escolha um arquivo para ver o que mudou."; diff vazio: "Sem diferenças de texto para mostrar — pode ser arquivo binário ou apenas mudança de permissão." |
| error | "Não foi possível ler as diferenças deste arquivo." (diff null) ou "Não foi possível ler este arquivo."; binário e arquivo acima de 1 MB têm aviso próprio |

Sem controle próprio: as ações vêm de outros elementos.

### Carregamento sob demanda dos painéis

- **ID:** `tool-lazy-chunks` · **Dono:** `src/features/canvas/components/canvas-tool-imports.ts`
- **Persistência:** nenhuma (cache de módulos do renderer até o reload)
- **IPC:** nenhum
- **Depende de:** `React.lazy (canvas-tool-loaders.tsx)`, `preloadCanvasTool (canvas-tool-preloaders.ts)`, `CanvasToolPanels (Suspense e ToolPanelErrorBoundary)`
- **Sobreposição:** sem superfície própria: os estados aparecem na moldura CanvasPanel do hospedeiro
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarCarregamentoDosPaineis`, `scripts/bundle-load-benchmark.cjs` → `readFetchAllChunkMarks`, `scripts/bundle-load-benchmark.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | cada painel é um chunk próprio (import dinâmico, React.lazy em canvas-tool-loaders.tsx); ao carregar, markToolLoaded grava a ferramenta em globalThis.__felixoLoadedCanvasTools, no data-felixo-loaded-canvas-tools do <html> e na marca felixo:chunk:<ferramenta>:loaded |
| loading | chunk baixando: o Suspense do hospedeiro mostra "Carregando <ferramenta>…" |
| error | import rejeitado: o ToolPanelErrorBoundary mostra "Não foi possível carregar este painel."; o pré-carregamento por hover/foco (canvas-tool-preloaders.ts) engole a falha de propósito |

Sem controle próprio: as ações vêm de outros elementos.

### Instruções aos agentes (Configurações, tópico Agentes)

- **ID:** `settings-instrucoes-agentes` · **Dono:** `src/features/settings/InstrucoesAgentes.tsx`
- **Persistência:** processo principal: settings do SQLite canvas.file-link-prompt e canvas.file-bootstrap-prompt; processo principal: settings do SQLite canvas.quality-standard-prompt, canvas.quality-standard-enabled e os do Workflow e do complemento do Notion
- **IPC:** `canvas:get-file-link-prompt`, `canvas:set-file-link-prompt`, `canvas:get-file-bootstrap-prompt`, `canvas:set-file-bootstrap-prompt`, `canvas:get-quality-standard`, `canvas:set-quality-standard`, `system-design:get-config`
- **Depende de:** `resolvePromptToSave`, `subscribeSystemDesignConfig`, `announceSettingsPromptSaved`, `buildDefaultQualityStandardPrompt`, `window.felixo.canvas`, `window.felixo.systemDesign`, `FelixoToggle`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), tópico Agentes, sem camada própria
- **Testes:** `electron/services/canvas-ipc-handlers.test.cjs`, `src/features/settings/InstrucoesAgentes.test.tsx`, `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/canvas/services/quality-standard-prompt.test.ts`, `src/features/canvas/services/quality-standard-source.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Padrão de qualidade (liga/desliga e texto) com o Workflow como subopção dele (e o complemento do Notion junto), e, nas opções avançadas, as instruções de arquivo ligado a terminal e de bootstrap; os textos têm Salvar e Padrão e, com edição não salva, um aviso role=status "Edição não salva: clique em Salvar para valer." |
| error | role="alert" em vermelho com a recusa (texto vazio, faltando {{path}}/{{agent}}, { ok: false } ou rejeição do IPC); a chave volta ao valor anterior e o texto digitado fica como está |
| success | "Salvo" por 1,5 s (useSavedFlash) depois de salvar uma instrução ou o padrão de qualidade; as chaves não têm "Salvo": gravam ao mudar |
| disabled | Texto do padrão de qualidade e a subopção Workflow desabilitados com o lembrete desligado; o complemento do Notion também com o Workflow desligado |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `resultadoDeIpc(() => persist(resolved.stored)` (button) | clique | Salvar de cada instrução de arquivo: recusa texto vazio ou sem {{path}}/{{agent}} e grava null quando o texto é igual ao padrão (segue o padrão do app) em canvas:set-file-link-prompt ou canvas:set-file-bootstrap-prompt, avisa o canvas sem recarregar (evento felixo:configuracoes-prompt-salvo) e mostra "Salvo" | Com { ok: false } ou rejeição do IPC o botão não vira "Salvo": a mensagem aparece em vermelho e a instrução anterior continua valendo. | — |
| `void save(defaultValue)` (button) | clique | Padrão: volta o texto da instrução a DEFAULT_FILE_LINK_PROMPT/DEFAULT_FILE_BOOTSTRAP_PROMPT e já grava null (apaga a personalização, sem precisar de Salvar) | Com { ok: false } ou rejeição do IPC a mensagem aparece em vermelho e a instrução personalizada anterior continua valendo. | — |
| `label={t('config.qualidade.titulo')}` (toggle) | clique | Liga/desliga o lembrete e grava na hora (canvas:set-quality-standard com enabled), avisando o canvas pelo evento felixo:configuracoes-prompt-salvo com o texto já gravado, não o rascunho; habilita/desabilita o texto e a subopção Workflow | Com { ok: false } ou rejeição do IPC o interruptor volta e a mensagem aparece em vermelho | — |
| `setQualityStandard?.({ prompt: toStore })` (button) | clique | Salvar do padrão de qualidade: canvas:set-quality-standard com o texto personalizado (vazio = segue o padrão da fonte de System Design), avisa o canvas (evento felixo:configuracoes-prompt-salvo) e mostra "Salvo" | Com { ok: false } ou rejeição do IPC o botão não vira "Salvo": a mensagem aparece em vermelho e o padrão anterior continua valendo. | — |
| `void save(null)` (button) | clique | Padrão: descarta a personalização, volta ao texto da fonte atual (buildDefaultQualityStandardPrompt) e já grava vazio, sem precisar de Salvar | Com { ok: false } ou rejeição do IPC a mensagem aparece em vermelho e o texto personalizado anterior continua valendo | — |
| `label={t('config.workflow.titulo')}` (toggle) | clique | Subopção do padrão de qualidade: liga/desliga o WORKFLOW 3.0 no contexto inicial dos agentes novos (nasce desligado) e grava na hora, pela mesma regra do liga/desliga pai (canvas:set-quality-standard com workflowEnabled), avisando o canvas (evento felixo:configuracoes-prompt-salvo); o texto vai como arquivo de leitura próprio (desabilitado: padrão de qualidade desligado) | Com { ok: false } ou rejeição do IPC o interruptor volta e a mensagem aparece em vermelho | — |
| `label={t('config.notion.titulo')}` (toggle) | clique | Liga/desliga o complemento do Notion do WORKFLOW 3.0 nos agentes novos (nasce desligado) e grava na hora (canvas:set-quality-standard com workflowNotionEnabled), avisando o canvas (evento felixo:configuracoes-prompt-salvo); o texto vai como arquivo de leitura próprio (desabilitado: padrão de qualidade ou Workflow desligado) | Com { ok: false } ou rejeição do IPC o interruptor volta e a mensagem aparece em vermelho | — |

### Mostrar opções avançadas (Configurações, todos os tópicos)

- **ID:** `settings-opcoes-avancadas` · **Dono:** `src/features/settings/topicos/comum.tsx`
- **Persistência:** nenhuma (aberto/fechado só no estado do componente; volta fechado ao reabrir o diálogo)
- **IPC:** nenhum
- **Depende de:** `SettingsSection`, `WhenAppliesBadge`
- **Sobreposição:** Dentro do diálogo Configurações (z-60); sem camada própria
- **Testes:** `src/features/settings/topicos/topicos.test.tsx`, `src/features/settings/topicos/Desempenho.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Botão "Mostrar opções avançadas" (aria-expanded=false) com as entradas avancada: true do tópico escondidas, mas montadas |
| success | Aberto: o botão vira "Ocultar opções avançadas" e o bloco aparece |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `data-settings-advanced-toggle` (button) | clique | Mostra ou esconde o bloco das opções avançadas do tópico; nada é gravado e um texto em edição não se perde ao recolher. A busca do diálogo abre o bloco sozinha quando leva a uma seção que está dentro dele | sem falha própria | — |

### Módulos de agente (dentro de Presets de agente)

- **ID:** `tool-agent-modules` · **Dono:** `src/features/canvas/components/tools/AgentModules.tsx`
- **Persistência:** renderer: localStorage felixo.agent-modules (o arquivo de cada módulo instalado); os presets instalados são presets da pessoa (SQLite agent_presets); arquivo .fxmodule onde a pessoa escolher, ao exportar
- **IPC:** `canvas:list-available-skills`, `files:save-text`, `mcp:list`
- **Depende de:** `agent-module (parseModuleFile, serializeModule)`, `agent-module-signature (checkModuleSignature)`, `useInstalledModules`, `useAgentPresets.installModule`, `useMcpServers`, `agent-team-template (buildModuleTeamLaunch)`
- **Sobreposição:** CanvasPanel: absolute z-20 (z-30 com foco dentro; z 36 com a gaveta maximizada ou em tela cheia), top-16, à direita da barra lateral e deslocado quando o menu de ferramentas abre (toolsMenuOpen); largura limitada a viewport − barra − inspector Elementos (288 px) e altura a viewport − 112. Os menus do FelixoSelect abrem em portal z-1000 por cima; toasts (z 50) e AgentQuestionDialog/HandoffDialog (z 60) cobrem o painel. Em janela <768 px o painel passa da viewport (PANEL_MIN_WIDTH 260, task 3e691f95-497e-815c-a129-f4d2d6405cbc). Ocupa o corpo do painel de Presets de agente, que rola por inteiro
- **Testes:** `src/features/canvas/services/agent-module.test.ts`, `src/features/canvas/services/agent-module-signature.test.ts`, `src/features/canvas/services/agent-team-template.test.ts`, `src/features/canvas/components/tools/AgentPresetsPanel.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Abaixo da lista de presets, "Módulos instalados" com versão, autor e número de presets; some sem nenhum |
| error | Arquivo recusado (versão, skill desconhecida, Yolo, caminho, segredo, assinatura que não confere): faixa vermelha do painel com o motivo, sem confirmação e sem gravar |
| pending | Depois de Importar um .fxmodule válido, a confirmação toma o lugar da lista, com o foco no nome: custo, requisitos, permissões, presets com a instrução, skills, MCPs, prompts, time e endereços citados |
| success | Faixa verde: módulo instalado, exportado ou tirado da lista; no time, os terminais nascem no canvas, ligados e com o plano |
| disabled | Instalar módulo e Cancelar ficam desabilitados enquanto os presets são gravados |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `<PackagePlus size={13} aria-hidden /> Instalar módulo` (button) | clique | Grava um preset novo para cada preset do módulo (nunca sobrescreve; Yolo desligado e sem pasta) e guarda o arquivo no registro de módulos instalados (desabilitado: instalação em andamento) | Se um preset não salvar, os já criados são desfeitos e a faixa vermelha avisa; se só o registro falhar, avisa que não dá para exportar depois | — |
| `onClick={onCancel}` (button) | clique | Fecha a confirmação sem gravar nada (desabilitado: instalação em andamento) | sem falha própria | — |
| `<Users size={11} aria-hidden /> Abrir time` (button) | clique | Só em módulo com team.links: buildModuleTeamLaunch cria um terminal por preset ligado (CLI, modelo, contexto, skills, MCPs e cor do próprio preset, Yolo desligado), na pasta, na conta de cada CLI e na sessão do GitHub do último agente aberto; openAgentTeam liga-os entre si e ao bloco "Plano do time" | Conta lembrada "Automática (cadeia)": faixa vermelha e nada abre; preset com entradas ou ferramentas exigidas passa antes pelo diálogo de abertura, e cancelar um deixa os outros sem ligação | — |
| `<Download size={11} aria-hidden /> Exportar módulo` (button) | clique | files:save-text grava serializeModule num .fxmodule, igual ao que foi instalado (o assinado sai como o arquivo original) | Mensagem do main ou "Não foi possível salvar o arquivo." em vermelho; cancelar o diálogo não mostra nada | — |
| `<Trash2 size={11} aria-hidden /> Tirar da lista` (button) | clique e confirmação em window.confirm | Apaga o registro do módulo; os presets dele ficam | "Não foi possível tirar o módulo da lista." em vermelho; cancelar o confirm não faz nada | — |

### Presets de agente: abertura

- **ID:** `tool-agent-presets-opening` · **Dono:** `src/features/canvas/components/tools/PresetV2Editor.tsx`
- **Persistência:** junto do preset, ao Salvar no formulário
- **IPC:** `agent-tools:list`, `mcp:list`
- **Depende de:** `agent-preset-v2`, `preset-launch (findMissingPromptIds)`, `claude-ask-risky-rules`, `claude-statusline-service (systemRecipesOnly)`, `FelixoSelect`
- **Sobreposição:** Dentro do painel Presets de agente; as listas têm max-h-40 e rolam por dentro
- **Testes:** `src/features/canvas/services/agent-preset-v2.test.ts`, `src/features/canvas/services/agent-preset-editor.test.ts`, `electron/services/pty-process-manager.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Seção recolhível no formulário do preset (aberta quando há campo v2): prompts do catálogo, entradas, ferramentas exigidas, limite de subagentes, padrão de qualidade, skills, permissões mínimas e, em preset do Claude, "Parar nas ações de risco" (desligado por padrão): o Claude pergunta no terminal antes de enviar ou publicar, mandar mensagem, apagar, gastar ou mudar DNS, mesmo com acesso total; vale ao reiniciar, retomar e passar o trabalho. Em cópia de preset que já limita o agente ao app (Ajustes do PC), aparece marcada "Mexer no computador só pelo app": no Claude, o que muda algo passa só por `felixo sistema`; desmarcar tira a trava |
| empty | "Carregando o catálogo…" enquanto os prompts não chegam |
| error | Prompt que falta neste computador ou ferramenta que não existe mais aparece marcado e identificado; entrada pela metade é recusada ao Salvar; com "Parar nas ações de risco", o terminal que não consegue ligar as regras (outra CLI, --settings no comando, arquivo não gravado) não abre e mostra o motivo, e a pergunta rápida recusa o preset |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={`Remover entrada ${index + 1}`}` (button) | clique | Tira a entrada do rascunho | sem falha própria | — |
| `aria-label={`Tipo da entrada ${index + 1}`}` (select) | clique | Troca o tipo da entrada e limpa o valor inicial | sem falha própria | — |
| `Adicionar entrada` (button) | clique | Acrescenta uma entrada de texto longo ao rascunho (desabilitado: some ao chegar em 12 entradas) | sem falha própria | — |

### Orquestrador: lote de tasks

- **ID:** `tool-orchestration-batch` · **Dono:** `src/features/canvas/components/tools/OrchestrationBatchSection.tsx`
- **Persistência:** canvas salvo: data.orchestration do grupo (createdAt, pasta, autoOpen, motivo da fila parada e, por task, id, título, contexto da que espera, terminal, estado, worked, manual, nota, aberta pela fila), regravado a cada mudança de estado; processo principal: agentes abertos por pedido ou lote (id do bloco, hora e custo que o Claude informou) na chave orchestrator.launches da tabela settings; "Agentes no total" e o teto de custo somam a janela de "Minutos de execução"
- **IPC:** `canvas:plan-agent-launch`
- **Depende de:** `orchestration-batch (parseBatchText, deriveTaskState, listOrchestrationBatches, summarizeOrchestration)`, `orchestrated-agents (buildOrchestratedAgentOptions)`, `useOrchestrationQueue (estado das tasks e fila, por useSessionSnapshotsSelector)`, `window.felixo.canvas.planAgentLaunch`, `OrchestratorPanel`, `CanvasView (addOrchestrationGroup, openWaitingTasks, patchOrchestrationTask)`
- **Sobreposição:** CanvasPanel: absolute z-20 (z-30 com foco dentro; z 36 com a gaveta maximizada ou em tela cheia), top-16, à direita da barra lateral e deslocado quando o menu de ferramentas abre (toolsMenuOpen); largura limitada a viewport − barra − inspector Elementos (288 px) e altura a viewport − 112. Os menus do FelixoSelect abrem em portal z-1000 por cima; toasts (z 50) e AgentQuestionDialog/HandoffDialog (z 60) cobrem o painel. Em janela <768 px o painel passa da viewport (PANEL_MIN_WIDTH 260, task 3e691f95-497e-815c-a129-f4d2d6405cbc). Seção dentro do painel Orquestrador (tamanho md); a lista de lotes cresce o painel até o teto e rola por dentro
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarLoteDoOrquestrador`, `src/features/canvas/services/orchestration-batch.test.ts`, `src/features/canvas/services/orchestrated-agents.test.ts`, `src/features/canvas/hooks/useOrchestrationQueue.test.tsx`, `electron/services/agent-launch-ipc-handlers.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Seção "Lote de tasks" no alto do painel Orquestrador: campo de tasks (uma por linha, "título :: contexto" opcional), campo de pasta do projeto, "Abrir agentes" e, abaixo, um bloco por lote (do mais novo ao mais antigo) com o nome do grupo, o resumo ("N de M concluídas · rodando · falharam · esperando") e uma linha por task com o estado (Esperando, Rodando, Concluída, Falhou) (o lote aberto no bloco Tarefas Notion aparece aqui também) e, na que a fila abriu, "abriu por vaga"; lote com task esperando ganha o interruptor "Abrir e começar as que esperam quando houver vaga" |
| empty | Sem lote ainda: só o formulário e a dica; sem task escrita, "Abrir agentes" fica aria-disabled |
| error | Faixa âmbar em role="status": lote vazio, teto de agentes esgotado, Somente leitura, ou falha do IPC; no lote, "Parou de abrir sozinho." com o motivo (teto do total ou Somente leitura) |
| pending | "Abrindo…" no botão enquanto o main planeja a abertura e o canvas cria o grupo; um segundo clique é ignorado |
| success | "N agentes abertos." (e "M tasks ficaram esperando: <teto atingido>" quando o teto cortou o lote) em role="status" |
| disabled | "Ir ao terminal" fica aria-disabled quando o terminal da task foi fechado |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void start()}` (button) | clique | onStartBatch lê o texto (parseBatchText, até 20 tasks), pede ao main canvas:plan-agent-launch { count } (tetos "Agentes por rodada" e "Agentes no total" somados no mesmo contador do pedido de um coordenador; "Somente leitura" não abre nada) e o CanvasView cria um GRUPO com um terminal por task dentro dele (buildOrchestratedAgentOptions: CLI, modelo, esforço, modo e conta do último lançamento do launcher Agente; pasta digitada), gravando o lote e o progresso no data do grupo; as tasks acima do teto ficam esperando (desabilitado: texto vazio ou busy (aria-disabled)) | Sem task escrita nada acontece; teto esgotado ou Somente leitura mostram o motivo e não abrem nada; exceção do IPC vira "Não foi possível abrir os agentes." | `electron/services/agent-launch-ipc-handlers.test.cjs` |
| `onClick={() => onFocusNode(batch.groupId)}` (button) | clique | Centraliza o canvas no grupo do lote e o seleciona (focusNode do CanvasView) | Grupo apagado do canvas: focusNode não acha o bloco e não faz nada | — |
| `onChange={(autoOpen) => onSetAutoOpen(batch.groupId, autoOpen)}` (toggle) | clique | Grava autoOpen no lote. Ligado, useOrchestrationQueue (montado no CanvasView, com o painel aberto ou não) espera 10 s depois de mudar a ocupação e pede canvas:plan-agent-launch { count, ocupadas }: o que couber nasce no mesmo grupo, já com o pedido enviado. Ocupa vaga de "Agentes por rodada" todo terminal que não concluiu, inclusive o que falhou; teto do total, teto de custo ou "Somente leitura" desligam o interruptor e mostram o motivo | Falha do IPC: nada abre e o interruptor segue ligado; a próxima mudança de ocupação tenta de novo | `src/features/canvas/hooks/useOrchestrationQueue.test.tsx` |
| `Pedir as que esperam de novo` (button) | clique | Preenche o campo de tasks com título e contexto das que esperam, para a pessoa enviar de novo; não abre nada sozinho. As vindas do bloco Tarefas Notion ficam de fora (só a fila as abre) e, se forem as únicas, o botão não aparece | Sem falha própria (estado local); substitui o que estava escrito no campo | — |
| `onClick={() => onFocus(task.terminalId as string)}` (button) | clique | Centraliza o canvas no terminal da task e o seleciona (desabilitado: terminal da task já não existe no canvas (aria-disabled)) | Terminal fechado: o botão fica aria-disabled e o clique não encontra o bloco | — |
| `{task.manual && task.state === 'done' ? 'Reabrir' : 'Marcar concluída'}` (button) | clique | Grava no grupo a task como concluída à mão (manual: true, vale mais que a atividade do terminal) ou a reabre (volta a seguir a atividade); sobrevive a fechar o painel e reiniciar o app | Grupo apagado entre o render e o clique: o patch não acha o grupo e não grava nada | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Os agentes da primeira abertura ficam com o contexto digitado, esperando o Enter da pessoa; só os que a fila abre já saem com o pedido enviado | médio | `41c91f95-497e-81c1-b8b1-da9cf0c46fcb` |
| O lote só vem de texto digitado: a seleção no bloco Tarefas Notion (com a CLI do Notion pronta em cada terminal) ainda não existe | baixo | `41c91f95-497e-81b8-b6ad-e08e93b6e7eb` |
| "Concluída" de um agente de CLI é inferência (voltou a esperar depois de trabalhar, ou saiu com código 0): não há sinal do próprio agente de que a task acabou; o botão "Marcar concluída" cobre o desencontro | médio | `41c91f95-497e-81c1-b8b1-da9cf0c46fcb` |
| O teto de custo só soma o que o Claude Code informa (Codex e Gemini ficam sem teto, e o painel de aprovações avisa) e é conferido ao abrir mais: agente já aberto não é interrompido | baixo | `41c91f95-497e-81de-8abd-db0dae1455d6` |
| Sem teste de interface do smoke (clicar em "Abrir agentes" e conferir grupo, terminais e progresso) e sem E2E no app empacotado | médio | `41c91f95-497e-819e-960e-da118f40bc49` |

### Raízes da varredura (Fetch All)

- **ID:** `fetch-all-scan-roots` · **Dono:** `src/features/canvas/components/tools/FetchAllScanRoots.tsx`
- **Persistência:** processo principal: scanRoots em userData/config/fetch-all-settings.json
- **IPC:** `fetch-all:pick-roots`, `fetch-all:save-settings`, `fetch-all:get-scope`
- **Depende de:** `scanRootName`, `FetchAllPanel (editScanRoots, addPickedRoots, removeScanRoot)`
- **Sobreposição:** Dentro do cartão de escopo do Fetch All (camada do CanvasPanel); a lista de raízes tem max-h-24 e rola por dentro; o seletor de pastas é diálogo nativo do sistema
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarFetchAllPedidosPushECommit`, `src/features/canvas/components/tools/FetchAllScanRoots.test.ts`, `src/features/canvas/components/tools/fetch-all-roots.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Título "Raízes configuradas (N)" e uma linha por raiz, com o nome da pasta à frente e o caminho cortado pelo fim |
| loading | saving (seletor aberto ou gravação em curso): o botão mostra "Salvando…" |
| empty | "Nenhuma pasta escolhida." explica que, sem raiz, a varredura volta a pedir o escopo amplo |
| disabled | disabled quando há passada (busy), edição em curso ou as configurações não foram lidas |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Deixar de varrer esta pasta` (button) | clique | removeScanRoot tira a raiz; o FetchAllPanel regrava a configuração inteira por fetch-all:save-settings (mantendo as ignoradas) e recalcula o escopo por fetch-all:get-scope (desabilitado: disabled) | "Falha ao salvar as pastas da varredura." (ou a mensagem do main) na faixa de erro do painel | — |
| `Adicionar pasta` (button) | clique | fetch-all:pick-roots abre o seletor nativo de várias pastas; addPickedRoots junta sem repetir, grava por fetch-all:save-settings e recalcula o escopo — com uma raiz a confirmação do escopo amplo deixa de ser pedida (desabilitado: disabled) | Cancelar o seletor não muda nada; erro do seletor ou da gravação aparece na faixa de erro do painel | — |

### Cadeia de contas (Configurações → Contas e limites)

- **ID:** `agent-usage-cadeia` · **Dono:** `src/features/canvas/components/tools/AccountChainSection.tsx`
- **Persistência:** processo principal: SQLite account_chain_settings e account_chain_members (liga/desliga, estratégia, ordem, cobrança e multiplicador declarados), com revisão otimista; nenhuma: rascunho do multiplicador e texto do aria-live
- **IPC:** `account-chain:get-state`, `account-chain:update-settings`, `account-chain:update-members`, `account-chain:check-login`, `account-chain:release-cooldown`, `account-chain:changed`, `account-chain:proposal`, `account-chain:detection`
- **Depende de:** `useAccountChain`, `useClockTick`, `getSharedAccountChainStore`, `account-chain-view (moveChainMember, rowMoveDelta, parseMultiplierInput, summarizeChain)`, `focusWasLost`, `FelixoToggle`, `FelixoSelect`
- **Sobreposição:** Dentro do painel Limites e uso (CanvasPanel z-20/30, tamanho lg); os FelixoSelect de estratégia e cobrança abrem em portal z-1000; Alt+↑/↓ só é tratado quando o alvo é a própria linha, sem disputar teclas com os campos
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarCadeiaDeContas`, `src/features/shared/ipc/ipc-failures-2.test.ts`, `src/features/canvas/services/account-chain-view.test.ts`, `src/features/canvas/services/account-chain-client.test.ts`, `electron/services/account-chain-ipc-handlers.test.cjs`, `electron/services/accounts/account-chain-service.test.cjs`, `electron/services/storage/account-chain-repository.test.cjs`, `scripts/canvas-smoke-contas.cjs` → `ligarEOrdenarCadeia`, `scripts/canvas-smoke-contas.cjs` → `checarNomesAcessiveis`

| Estado | Quando |
| --- | --- |
| normal | Interruptor da cadeia com o resumo (summarizeChain), estratégia com descrição, a troca antecipada (Trocar antes do limite + Limiar de uso) e a lista ordenada: posição, provider, apta/fora agora, motivo, cobrança, multiplicador, login, espera e capacidade; mover anuncia a posição nova por aria-live e o foco segue a linha |
| loading | snapshot.status loading: "Carregando a cadeia de contas…" |
| empty | "Nenhuma conta com login próprio. Crie contas no campo Conta ao abrir um agente." |
| error | snapshot.status error: mensagem role=alert no lugar da aba; mudança recusada ou conflito de revisão aparecem em aviso âmbar (snapshot.message); multiplicador inválido marca aria-invalid e mostra a regra |
| pending | busy: uma ação por vez — enquanto updateSettings/updateMembers/checkLogin/releaseCooldown não volta, todos os controles ficam desabilitados |
| disabled | Sem ponte (fora do app) mostra CHAIN_UNAVAILABLE_MESSAGE; Estratégia desabilitada com a cadeia desligada; conta travada não entra na cadeia; ↑ na primeira e ↓ na última desabilitados |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `label="Cadeia de contas"` (toggle) | clique | account-chain:update-settings com enabled e a revisão atual; o main devolve o estado novo (desligada: nenhum bloco troca de conta; ligada: só propõe e toda troca pede confirmação) (desabilitado: busy) | Conflito de revisão recarrega o estado e mostra o aviso de conflito; recusa do main aparece em âmbar; main fora do ar mostra MAIN_UNREACHABLE_MESSAGE | `scripts/canvas-smoke-contas.cjs` → `ligarEOrdenarCadeia` |
| `Estratégia da cadeia` (select) | clique | account-chain:update-settings com a estratégia escolhida em STRATEGY_OPTIONS; a descrição embaixo acompanha (desabilitado: busy ou cadeia desligada) | Conflito ou recusa do main em aviso âmbar | — |
| `label="Trocar antes do limite"` (toggle) | clique | account-chain:update-settings com proactiveEnabled (desligada por padrão). Ligada: com a medição atual de uma conta acima do limiar (campo "Limiar de uso", 50 a 99, padrão 90, salvo ao sair do campo), a cadeia propõe a troca antes da falha nos blocos em "Automática (cadeia)", uma vez por janela, e a conta acima do limiar fica por último como destino (desabilitado: busy ou cadeia desligada (o limiar também com a troca antecipada desligada)) | Conflito ou recusa do main em aviso âmbar; limiar fora de 50 a 99 volta ao valor gravado | — |
| `para cima` (button) | clique, ou Alt+↑ com a linha focada | moveChainMember regrava a lista inteira por account-chain:update-members; aceito pelo main, o aria-live anuncia a posição nova e o foco segue a linha (desabilitado: busy ou primeira posição) | Recusa ou conflito: a ordem não muda e o aviso aparece em âmbar | — |
| `para baixo` (button) | clique, ou Alt+↓ com a linha focada | Mesmo caminho do ↑, uma posição para baixo, gravado por account-chain:update-members (desabilitado: busy ou última posição) | Recusa ou conflito: a ordem não muda e o aviso aparece em âmbar | — |
| `Cobrança declarada de` (select) | clique | patchMember grava billingDeclared (Não declarada/Assinatura/Cobrança por uso) por account-chain:update-members; o texto ao lado compara com a cobrança detectada (desabilitado: busy) | Recusa ou conflito em aviso âmbar | — |
| `Conferir agora` (button) | clique | account-chain:check-login da conta no main e recarrega o estado; a linha Login mostra o resultado novo (desabilitado: busy; some em conta travada) | o { ok: false, message } de checkLogin vai para snapshot.message e aparece na seção da cadeia. | — |
| `Conferir login` (button) | clique | Na linha Espera, com a espera de limite vencida pelo prazo (needsCheck, cooldownAction = check-login): a mesma checagem do Conferir agora; um login OK posterior ao fim da espera tira a conta dela (regra 5 da política) (desabilitado: busy; some em conta travada e fora da espera vencida) | a falha aparece na seção da cadeia (mesmo caminho do Conferir agora). | — |
| `Sim, pode usar` (button) | clique | Na linha Espera, com a espera de uso extra vencida (cooldownAction = allow-extra-usage, texto "pode usar o uso extra?"): account-chain:release-cooldown com manual tira a conta da espera; conferir o login não a solta (desabilitado: busy; só com espera de uso extra vencida) | a recusa do main aparece na seção da cadeia (mesmo caminho do Conferir agora). | — |
| `Não era limite` (button) | clique | account-chain:release-cooldown com not-a-limit solta a espera classificada como limite e recarrega o estado (desabilitado: busy; só com espera de classe limit ainda correndo (vencida pelo prazo, dá lugar a Conferir login: ali o main devolvia released false e o clique não tinha efeito)) | a recusa do main aparece na seção da cadeia (mesmo caminho do Conferir agora). | — |
| `Já recarreguei` (button) | clique | account-chain:release-cooldown com recharged solta a espera de cobrança e recarrega o estado (desabilitado: busy; só com espera de classe billing) | a recusa do main aparece na seção da cadeia; o requiresCheck devolvido segue tratado pelo chamador. | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Ligar a cadeia, Estratégia, botões ↑/↓, Cobrança declarada, multiplicador e Conferir agora são exercitados (checarCadeiaDeContas); Não era limite e Já recarreguei seguem sem teste de interface (precisam de um cooldown de conta real) | baixo | `3ec91f95-497e-81ca-8319-ee657b0b6492` |

### Registro de trocas de conta (aba Trocas)

- **ID:** `agent-usage-trocas` · **Dono:** `src/features/canvas/components/tools/AccountSwitchHistory.tsx`
- **Persistência:** processo principal: SQLite account_switch_events (o registro é do main; a aba só lê)
- **IPC:** `account-chain:history`
- **Depende de:** `getAccountChainBridge`, `toHistoryRow`, `useClockTick`, `AgentUsagePanel (onFocusNode, existingNodeIds)`, `TerminalDetailsPanel (sessionFilter, compact)`
- **Sobreposição:** Dentro do painel Limites e uso (z-20/30) ou do painel de detalhes do terminal; sem camada própria
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarCadeiaDeContas`, `src/features/canvas/services/account-chain-view.test.ts`, `scripts/canvas-smoke-contas.cjs` → `checarAbaTrocas`

| Estado | Quando |
| --- | --- |
| normal | Lista "Registro de trocas de conta" com hora absoluta e relativa (<time dateTime>), estado, rota origem → destino, tipo e motivo; no painel de detalhes do terminal aparece compacta e filtrada pela sessão |
| loading | "Carregando o registro…" até a primeira resposta; o ícone do Atualizar gira |
| empty | "Nenhuma troca registrada." (ou "Nenhuma troca registrada para este bloco." com sessionFilter) |
| error | Mensagem role=alert: recusa do main, "Não foi possível falar com o processo principal." ou CHAIN_UNAVAILABLE_MESSAGE sem ponte |
| disabled | Atualizar desabilitado durante loading; "Ir para o bloco" some quando o bloco já não existe ou não há onFocusNode |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Atualizar` (button) | clique | account-chain:history com limite 50 e redesenha a lista (desabilitado: loading; não existe no modo compacto) | Recusa ou exceção viram a mensagem role=alert; a lista anterior continua na tela | — |
| `Ir para o bloco` (button) | clique | onFocusNode centraliza e seleciona no canvas o bloco da troca; só foca, não abre nada. O nome acessível é o row.focusLabel ("Ir para o bloco: origem para destino, hora"), único por linha | sem falha própria; bloco fechado não oferece o botão | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Atualizar é exercitado (checarCadeiaDeContas); "Ir para o bloco" segue sem teste (recordManual exige um terminal vivo registrado na cadeia); a variante compacta do painel de detalhes do terminal não é exercitada | baixo | `3ec91f95-497e-81ca-8319-ee657b0b6492` |

### Custo equivalente do Claude e do Codex (aba Custo)

- **ID:** `agent-usage-custo` · **Dono:** `src/features/canvas/components/tools/ClaudeCostTab.tsx`
- **Persistência:** nenhuma: lê as conversas locais do Claude e do Codex a cada abertura; preço de userData/claude-pricing.json (arquivo do usuário, com fonte e data) ou, sem ele, da tabela de preços (online ou embutida)
- **IPC:** `agent-usage:claude-cost-history`
- **Depende de:** `window.felixo.agentUsage.claudeCostHistory`, `groupClaudeCost`, `formatCostUsd`, `AgentUsagePanel`, `createAiPricingCatalog`
- **Sobreposição:** Dentro do painel Limites e uso (z-20/30); sem camada própria
- **Testes:** `src/features/shared/agent-usage/claude-cost.test.ts`, `electron/services/claude-usage-history.test.cjs`, `electron/services/codex-usage-history.test.cjs`, `electron/services/agent-usage-ipc-handlers.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Tabela Item / Respostas / Tokens / Custo equivalente agrupada por projeto, modelo ou dia, com a origem (Claude ou Codex) em cada linha, o total e a origem e data dos preços; custo parcial leva "(parcial)" |
| loading | O ícone do Atualizar gira; a tabela anterior continua na tela |
| empty | "Nenhuma conversa do Claude ou do Codex no período." |
| error | Mensagem role=alert: falha do main, "Disponível só no app instalado." sem ponte ou aviso de leitura truncada |
| disabled | Atualizar desabilitado durante a leitura |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `dias` (button) | clique | Muda o período lido (aria-pressed) e relê as conversas | sem falha própria; o erro da leitura aparece como mensagem | — |
| `label: 'custo.porProjeto'` (button) | clique | Troca o agrupamento da tabela (aria-pressed), sem nova leitura | sem falha própria | — |
| `Atualizar` (button) | clique | agent-usage:claude-cost-history com o período e redesenha a tabela (desabilitado: leitura em andamento) | Recusa ou exceção viram mensagem role=alert | — |

### Estatísticas de uso por modelo e sessão (aba Estatísticas)

- **ID:** `agent-usage-estatisticas` · **Dono:** `src/features/canvas/components/tools/UsageStatsTab.tsx`
- **Persistência:** userData/usage-stats.json (processo principal): tokens e tempo por sessão, dia e modelo, mais o nome da pasta do projeto; também atualizado 5 minutos depois de abrir o app e a cada 6 horas. O arquivo corrompido é copiado para usage-stats.json.corrompido-<hora> antes de ser refeito
- **IPC:** `agent-usage:usage-stats`
- **Depende de:** `window.felixo.agentUsage.usageStats`, `summarizeUsage`, `formatDuration`, `AgentUsagePanel`, `usage-stats.cjs`
- **Sobreposição:** Dentro do painel Limites e uso (z-20/30); sem camada própria
- **Testes:** `src/features/canvas/components/tools/UsageStatsTab.test.tsx`, `src/features/shared/agent-usage/usage-stats.test.ts`, `electron/services/usage-stats.test.cjs`, `electron/services/agent-usage-ipc-handlers.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Visão geral (tokens, tempo trabalhando, sessões, dias ativos, sequências, maior sessão e modelo favorito), mapa de atividade por dia em CSS, tabela de modelos do mais usado ao menos com porcentagem, as 15 sessões mais recentes e a explicação do que o tempo e os tokens somam |
| loading | "Lendo as conversas…" na primeira leitura; depois o ícone do Atualizar gira e os números anteriores continuam na tela |
| empty | "Nenhum uso do Claude ou do Codex registrado no período." |
| error | Mensagem role=alert: falha do main, "Disponível só no app instalado." sem ponte, registro corrompido recuperado ou registro que não pôde ser gravado |
| disabled | Atualizar desabilitado durante a leitura |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `label: 'estat.tudo'` (button) | clique | Recorta tudo, 30 ou 7 dias (aria-pressed), sem nova leitura | sem falha própria | — |
| `Atualizar` (button) | clique | agent-usage:usage-stats: relê as conversas, soma ao registro e redesenha (desabilitado: leitura em andamento) | Recusa ou exceção viram mensagem role=alert | — |

### Preços de modelos e assinaturas (aba Preços)

- **ID:** `agent-usage-precos` · **Dono:** `src/features/canvas/components/tools/AiPricingTab.tsx`
- **Persistência:** cache em memória do processo principal por 1 hora; última cotação ao vivo em userData/ai-pricing-rate.json; tabela embutida (com cotação de reserva) em electron/services/ai-pricing.json
- **IPC:** `agent-usage:ai-pricing`, `agent-usage:claude-cost-history`
- **Depende de:** `window.felixo.agentUsage.aiPricing`, `createAiPricingCatalog`, `parseOpenRouterModels`, `compareWithSubscriptions`, `filterPricing`, `formatUsdBrl`, `FelixoSelect`, `AgentUsagePanel`
- **Sobreposição:** Dentro do painel Limites e uso (z-20/30); sem camada própria
- **Testes:** `src/features/shared/agent-usage/ai-pricing.test.ts`, `electron/services/ai-pricing.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Origem e data da tabela, cotação do dólar e do yuan (ao vivo, última salva ou reserva, com data) e origem dos modelos do OpenRouter; "Assinatura ou API?" com o custo do uso do Claude em 30 dias contra cada plano do Claude e, recolhidos, os planos de código de outros fornecedores; busca, região (EUA, China, agregadores) e fornecedor filtram assinaturas e modelos, agrupados por fornecedor em blocos recolhíveis; preço em US$ e R$, e em ¥ quando o oficial é em yuan |
| loading | O ícone do Atualizar gira; "Somando o seu uso do Claude…" até a soma chegar |
| empty | "Sem tabela de preços." se a tabela online e a embutida falharem; preço ausente aparece como "sem preço", nunca zero |
| error | Mensagem role=alert (falha do main ou "Disponível só no app instalado."); sem cotação ao vivo usa a última salva ou a de reserva da tabela, e diz qual; tabela online ou API do OpenRouter inválida ou fora do ar cai na embutida e diz o motivo; filtro sem resultado mostra "Nenhum plano/modelo com esse filtro." |
| disabled | Atualizar desabilitado durante a busca |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Atualizar` (button) | clique | agent-usage:ai-pricing com force: baixa de novo a tabela, a cotação e a lista do OpenRouter, ignorando o cache de 1 hora | Rede fora: fica a tabela embutida, a lista embutida do OpenRouter e a última cotação salva (ou a de reserva) | — |
| `Região` (select) | clique | Filtra assinaturas e modelos por região (EUA, China, agregadores e ferramentas) e limpa o fornecedor escolhido | Região sem item: "Nenhum plano/modelo com esse filtro." | — |
| `Fornecedor` (select) | clique | Filtra por um fornecedor (com busca na lista); os blocos de modelos abrem sozinhos | Fornecedor sem modelo: "Nenhum modelo com esse filtro." | — |
| `Limpar filtro` (button) | clique | Zera busca, região e fornecedor; só aparece com filtro ativo (desabilitado: busca em andamento) | Nenhuma conhecida | — |

### Resumo por pessoa, exportação do registro e relatório da sessão (aba Resumo)

- **ID:** `resumo-diario-agentes` · **Dono:** `src/features/canvas/components/tools/AgentDailySummary.tsx`
- **Persistência:** processo principal: SQLite agent_sessions (colunas responsible, migração 026, e result, migração 031, preenchida ao fim da sessão com o assunto do último commit feito na pasta); a aba só lê; os únicos arquivos gravados são o da exportação e o do relatório, onde a pessoa escolher
- **IPC:** `agent-session-log:daily-summary`, `agent-session-log:export`, `agent-session-log:report`, `files:save-text`
- **Depende de:** `window.felixo.agentSessionLog.dailySummary`, `window.felixo.agentSessionLog.export`, `window.felixo.agentSessionLog.report`, `window.felixo.files.saveTextFile`, `copiarTexto`, `FelixoSelect`, `agent-session-log-repository.cjs (summarizeSessions, sessionReport)`, `agent-daily-summary.ts (localPeriodBounds, periodLabel, exportFileName, formatActiveTime, personAlerts)`, `AgentUsagePanel (aba Resumo)`
- **Sobreposição:** Dentro do painel Limites e uso (z-20/30); sem camada própria
- **Testes:** `src/features/canvas/components/tools/AgentDailySummary.test.tsx`, `src/features/canvas/services/agent-daily-summary.test.ts`, `electron/services/storage/agent-session-log-repository.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Seletores de período (dia, semana de segunda a domingo, mês, ano ou De / até; padrão dia) e data (padrão hoje; no De / até, as duas), o total do período e, por pessoa responsável, sessões, interações, tempo ativo, o que cada agente/modelo fez (com as 5 últimas entregas, que são assuntos de commit, e quantas sessões ficaram "sem resultado registrado") e uma linha "Atenção" (abertas, interrompidas pelo fechamento do app, sem interação); quem não tem responsável fica no fim como "Sem responsável"; no fim, formato (CSV ou JSON), "Exportar registro" e "Gerar relatório" (texto com horas ativas, pausas de mais de 30 min e tempo por frente, com Copiar e Salvar); trocar o período descarta o relatório gerado |
| loading | "Carregando o resumo…" até a primeira resposta; o ícone do Atualizar gira |
| empty | "Nenhuma sessão de agente registrada neste período."; a linha do total some |
| error | Mensagem role=alert: data inválida, "Este resumo só funciona no app desktop.", recusa do main ou "Não foi possível falar com o processo principal."; a falha da exportação aparece ao lado do botão, e o sucesso como "Registro exportado." (role=status) |
| disabled | Atualizar desabilitado durante loading; Exportar registro, durante a exportação |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Período` (select) | clique | Dia, Semana, Mês ou Ano em torno da data escolhida, ou De / até (mostra a segunda data); relê o resumo e vale também para a exportação e o relatório | Mesma do Atualizar | `src/features/canvas/components/tools/AgentDailySummary.test.tsx` |
| `Formato` (select) | clique | Escolhe CSV (uma linha por sessão) ou JSON (sessões e totais) para a exportação | sem falha própria | `src/features/canvas/components/tools/AgentDailySummary.test.tsx` |
| `Exportar registro` (button) | clique | agent-session-log:export do período e formato escolhidos e files:save-text com o nome sugerido registro-de-sessoes-<datas> (desabilitado: durante a exportação) | Recusa, erro de gravação ou exceção viram role=alert; recusa do main não abre o diálogo; cancelar o diálogo não mostra nada | `src/features/canvas/components/tools/AgentDailySummary.test.tsx` |
| `Atualizar` (button) | clique | agent-session-log:daily-summary com os limites do período local escolhido; abrir a aba e trocar o período ou a data fazem a mesma leitura (desabilitado: loading) | Recusa ou exceção viram a mensagem role=alert; o resumo anterior continua na tela | — |
| `Gerar relatório` (button) | clique | agent-session-log:report do período escolhido, com o fuso do sistema; mostra o texto na própria aba (desabilitado: enquanto o relatório é gerado) | Recusa ou exceção viram role=alert ao lado do botão | `src/features/canvas/components/tools/AgentDailySummary.test.tsx` |
| `Copiar relatório` (button) | clique | Copia o texto do relatório para a área de transferência (copiarTexto); só existe com relatório gerado | Área de transferência recusada ou ausente vira role=alert | `src/features/canvas/components/tools/AgentDailySummary.test.tsx` |
| `Salvar relatório` (button) | clique | files:save-text com o nome sugerido relatorio-da-sessao-<datas>.md; só existe com relatório gerado | Erro de gravação ou exceção viram role=alert; cancelar o diálogo não mostra nada | `src/features/canvas/components/tools/AgentDailySummary.test.tsx` |

| Lacuna | Risco | Task |
| --- | --- | --- |
| O resultado é o assunto do último commit feito na pasta, então agentes na mesma pasta podem repetir a frase; problemas de conteúdo e aprovações pendentes não aparecem no resumo; o botão Atualizar não é clicado em teste, o diálogo de salvar é simulado e a aba não foi aberta no app | médio | `41c91f95-497e-81f9-9edf-eb89e07ee070` |

### Pergunta rápida (Configurações)

- **ID:** `settings-pergunta-rapida` · **Dono:** `src/features/canvas/components/tools/QuickQuestionSettingsSection.tsx`
- **Persistência:** localStorage felixo:quick-question; localStorage felixo:quick-question-account
- **IPC:** nenhum
- **Depende de:** `useQuickQuestionSettings`, `useChatAccount`, `getAgent`, `getEffortLevels`, `shortcutFromEvent`
- **Sobreposição:** Dentro do diálogo Configurações (z-60), tópico Agentes; sem camada própria. Modelo e esforço ficam atrás de "Mostrar opções avançadas"
- **Testes:** `src/features/canvas/services/quick-question.test.ts`

| Estado | Quando |
| --- | --- |
| normal | CLI (Claude, Codex ou Gemini), conta da CLI (Login do sistema, Automática pela cadeia ou uma conta fixa), o atalho dentro do app (padrão Mod+Shift+Space) e a dica do atalho do sistema com --pergunta (o caminho no Wayland); modelo e esforço do módulo nativo estão nas opções avançadas do tópico Agentes (QuickQuestionModelFields, no mesmo arquivo) |
| error | Atalho sem Ctrl/Cmd ou Alt: a regra em vermelho, e a captura continua |
| pending | capturing: o botão do atalho mostra "Pressione as teclas… (Esc cancela)" e escuta o teclado da janela em fase de captura |
| disabled | Esforço some quando a CLI escolhida não tem esforço (Gemini) |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="CLI da pergunta rápida"` (select) | clique | Grava a CLI em felixo:quick-question e limpa modelo e esforço, que dependem dela | Sem localStorage a escolha só vale até recarregar | — |
| `aria-label="Conta da pergunta rápida"` (select) | clique | Grava a conta em felixo:quick-question-account (a mesma escolha que o Perguntar da barra de cima mostra: useChatAccount avisa as duas telas por evento) e a pergunta passa a rodar nela | Sem localStorage a escolha só vale até fechar o app; conta removida ou de outra CLI vale como Login do sistema | — |
| `aria-label="Modelo da pergunta rápida"` (select) | clique | Grava o modelo (vazio = padrão da CLI) e limpa o esforço | Sem localStorage a escolha só vale até recarregar | — |
| `aria-label="Esforço da pergunta rápida"` (select) | clique | Grava o esforço (vazio = padrão da CLI); vai como reasoningEffort no cli:send (desabilitado: some sem níveis de esforço para a CLI e o modelo) | Esforço fora da lista conhecida não é enviado | — |
| `Mudar em Atalhos` (button) | clique | openSettings('atalhos'): vai ao editor único de atalhos, onde esta combinação é trocada | só dispara um evento do renderer; não há chamada que falhe | — |

### Ditado por voz (Configurações)

- **ID:** `settings-ditado` · **Dono:** `src/features/canvas/components/tools/DictationSettingsSection.tsx`
- **Persistência:** localStorage felixo:dictation-shortcut; localStorage felixo:cost-consent (endereço e modelo com "não perguntar de novo" para o custo); processo principal: userData/config/speech-config.json (endereço, modelo, idioma); processo principal: userData/config/speech-key.bin, cifrado com safeStorage
- **IPC:** `speech:get-config`, `speech:save-config`, `speech:set-key`, `speech:clear-key`, `speech:microphone-status`, `speech:request-microphone`
- **Depende de:** `useDictationShortcut`, `window.felixo.speech`, `dictation (shortcutFromEvent, describeMicrophoneStatus, isLoopbackEndpoint)`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60); a captura do atalho escuta keydown da janela inteira em fase de captura e para no blur, para não roubar teclas de menus do mesmo painel
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarMotorEChaveDoDitado`, `scripts/canvas-smoke-paineis.cjs` → `checarRolagemEDitado`, `src/features/shared/ipc/ipc-failures-2.test.ts`, `src/features/canvas/services/dictation.test.ts`, `src/features/canvas/components/tools/DictationSettingsSection.test.tsx`, `electron/services/speech/speech-ipc-handlers.test.cjs`, `electron/services/speech/speech-settings-store.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Motor (nuvem ou servidor local, deduzido do endereço), chave (só na nuvem), custo (só na nuvem: describeDictationCost e se o ditado pede confirmação antes de gravar), atalho e estado do microfone; endereço, modelo (padrão gpt-transcribe; no endereço da OpenAI, um modelo que ela vai desligar volta como gpt-transcribe, lido ou salvo) e idioma (seletor com "Automático") atrás de "Mostrar opções avançadas", com um Salvar só |
| error | Mensagem vermelha role=status: atalho sem Ctrl/Cmd ou Alt, falha ao salvar a configuração, ao trocar o motor ou ao guardar a chave |
| pending | capturing: o botão do atalho mostra "Pressione as teclas… (Esc cancela)" e escuta o teclado da janela em fase de captura |
| success | Mensagem verde: "Configuração salva.", "Chave guardada com criptografia do sistema.", "Chave removida." ou "Motor salvo." ao trocar o motor |
| disabled | Sem window.felixo.speech: "O ditado por voz só está disponível no aplicativo."; Guardar desabilitado sem chave digitada |
| denied | Microfone denied/restricted: describeMicrophoneStatus diz que o acesso está bloqueado e onde liberar no sistema |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void saveKey()}` (button) | clique | Guardar: speech:set-key cifra a chave com safeStorage no main (speech-key.bin), limpa o campo e marca keyConfigured (desabilitado: campo de chave vazio; some no motor local) | Mensagem do main ou "Não foi possível guardar a chave." em vermelho | — |
| `onClick={() => void clearKey()}` (button) | clique | Remover: speech:clear-key apaga a chave guardada e mostra "Chave removida." (desabilitado: só aparece com chave configurada e motor na nuvem) | o handler do main devolve { ok: false, message } se apagar a chave falhar, e a tela mostra a mensagem em vez de "Chave removida." | — |
| `aria-label="Idioma do ditado"` (select) | clique | Escolhe o idioma da transcrição no rascunho: "Automático" (vazio, a API detecta pela fala), os comuns e o salvo, se for outro; grava só com o Salvar das opções avançadas (desabilitado: configuração ainda não lida (get-config falhou)) | Sem falha própria; idioma recusado pelo main aparece no Salvar | — |
| `Salvar endereço, modelo e idioma` (button) | clique | speech:save-config grava baseUrl, model e language em speech-config.json e a tela recebe a configuração normalizada | Mensagem do main ou "Não foi possível salvar." em vermelho; com config nula (get-config falhou) o clique não faz nada | — |
| `onClick={forgetCost}` (button) | clique | "Voltar a perguntar": tira o endereço e o modelo de felixo:cost-consent; a próxima gravação pela nuvem pede confirmação do custo de novo (desabilitado: só aparece na nuvem com "não perguntar de novo" lembrado para o endereço e o modelo) | Sem armazenamento, a escolha não fica lembrada e a confirmação volta sempre (o lado seguro) | — |
| `Mudar em Atalhos` (button) | clique | openSettings('atalhos'): vai ao editor único de atalhos, onde esta combinação é trocada | só dispara um evento do renderer; não há chamada que falhe | — |
| `Verificar/permitir microfone` (button) | clique | speech:request-microphone pede a permissão pelo main no macOS (askForMediaAccess) e mostra o estado que ficou; no Windows e no Linux só informa | Resposta sem ok é ignorada; recusa aparece como estado denied com a dica do sistema | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Modelo digitado e idioma escolhido no seletor, salvos e gravados no main, são exercitados (checarRolagemEDitado); motor (local/nuvem, gravado ao trocar) e guardar/remover chave são exercitados (checarMotorEChaveDoDitado; sem cofre do sistema o check aceita o aviso); atalho, microfone e gravação seguem sem teste de interface na CI (o botão do microfone abre o pedido de permissão do sistema no macOS). O caminho com servidor local é conferido de ponta a ponta, sob demanda, com faster-whisper e microfone virtual (scripts/validar-ditado-linux.cjs e, no app empacotado do Mac, com o diálogo de permissão, scripts/validar-ditado-macos.cjs) | baixo | `3ec91f95-497e-81ca-8319-ee657b0b6492` |

### Agentes nascem com acesso total (Configurações)

- **ID:** `settings-agentes-acesso-total` · **Dono:** `src/features/canvas/components/tools/AgentsFullAccessSection.tsx`
- **Persistência:** localStorage felixo:agents-full-access-default (on/off; sem valor, migra de felixo:last-agent-launch-preferences e grava)
- **IPC:** `phone-sessions:configure`
- **Depende de:** `loadAgentsFullAccess`, `changeAgentsFullAccess`, `FelixoToggle`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), tópico Agentes, sem camada própria
- **Testes:** `src/features/canvas/services/agents-full-access-preference.test.ts`, `src/features/canvas/components/tools/AgentsFullAccessSection.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Interruptor com a explicação; o valor inicial vem da última escolha de yolo que o app lembrava (migração na primeira leitura) |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `label="Agentes nascem com acesso total"` (toggle) | clique | changeAgentsFullAccess grava on/off e vale também para as sessões do celular (com conversa aberta nelas, desligar abre a pergunta nativa antes); é o valor inicial da caixa de acesso total (yolo) nos blocos de agente novos (useAgentConfig) e da caixa "Yolo no bloco novo" da troca de conta (AccountSwitchDialog); em cada abertura a pessoa ainda pode mudar; blocos já abertos não mudam | Sem localStorage a escolha vale só até fechar o app (erro engolido de propósito) | — |

### Sessões do celular (Configurações, tópico Agentes)

- **ID:** `settings-sessoes-do-celular` · **Dono:** `src/features/settings/PhoneSessionsSection.tsx`
- **Persistência:** processo principal: settings do SQLite app.phoneSessions (ligada, conta, pastas, acesso total) e app.phoneServers (PIDs, para encerrar o que sobrar de uma queda); userData/phone-sessions: o gancho, os eventos ainda não lidos e o --settings de cada servidor
- **IPC:** `phone-sessions:status`, `phone-sessions:configure`, `phone-sessions:pick-folder`, `phone-sessions:retry`, `cli-accounts:list`
- **Depende de:** `window.felixo.phoneSessions`, `SettingsHeader`, `FelixoToggle`, `resultadoDeIpc`, `loadAgentsFullAccess`, `requestTerminalOnCanvas`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), tópico Agentes, sem camada própria
- **Testes:** `src/features/settings/PhoneSessionsSection.test.tsx`, `electron/services/phone-sessions/phone-sessions-service.test.cjs`, `electron/services/phone-sessions/phone-server.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Desligada por padrão, só com a explicação. Ligada: conta do Claude, pastas no ar (projetos que cobrem, estado, memória medida e conversas abertas), pastas sugeridas, em qual modo o Claude do celular age e o aviso da bateria. |
| error | role=alert: Claude Code antigo ou ausente, pasta que não abre (com o motivo) e mudança recusada. |
| pending | Pasta "Abrindo…"; com a mudança em andamento, os controles ficam travados. Com conversa do celular aberta, desligar, tirar a pasta ou trocar a conta abre a pergunta nativa "Voltar / Mudar e encerrar". |
| disabled | Sem a ponte do app, ou antes de o processo principal responder, a chave fica desabilitada. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `label={title}` (toggle) | clique | phoneSessions.configure: ligar sobe um `claude remote-control` por pasta, segura a suspensão do computador e leva o acesso total de agora; desligar encerra todos. (desabilitado: Mudança em andamento, sem a ponte ou antes da primeira resposta.) | Falha mostra o motivo e a chave fica como estava; "Voltar" na pergunta também não muda nada. | — |
| `onClick={() => answerInTerminal(folder)}` (button) | clique | Responder no terminal: fecha as Configurações e abre no canvas um terminal com o mesmo `claude remote-control`, para a pessoa confiar na pasta ou ligar o Remote Control. O app tenta de novo a cada 15 s por 10 min; quando a pasta entra no ar, encerra e remove esse terminal. (desabilitado: Só aparece quando o Claude faz uma dessas duas perguntas.) | No Chat, o terminal espera o canvas ser aberto. | — |
| `onClick={() => void bridge?.retry(folder.path)}` (button) | clique | Tentar de novo: sobe o servidor da pasta na hora, sem esperar a próxima tentativa. (desabilitado: Só aparece com a pasta fora do ar.) | Se cair de novo, a pasta volta a mostrar o motivo. | — |
| `onClick={() => configure({ removeFolder: folder.path })}` (button) | clique | Remover: encerra o servidor da pasta e a tira da lista. (desabilitado: Mudança em andamento.) | Falha mostra o motivo e a pasta continua. | — |
| `onClick={() => configure({ addFolder: folder.path })}` (button) | clique | Adicionar: põe no ar a pasta sugerida (a que agrupa vários projetos vem antes de um projeto só). (desabilitado: Mudança em andamento.) | Pasta que sumiu é recusada com o motivo. | — |
| `onClick={() => void run(() => bridge?.pickFolder())}` (button) | clique | Escolher pasta…: abre o seletor nativo e põe a escolhida no ar. (desabilitado: Mudança em andamento.) | Pasta pessoal é recusada (o Claude não guarda a confiança nela); cancelar não muda nada. | — |

### O que os agentes fazem sem perguntar (Configurações)

- **ID:** `settings-agentes-sem-perguntar` · **Dono:** `src/features/canvas/components/tools/AgentPermissionsSection.tsx`
- **Persistência:** processo principal: config/agent-permissions.bin, cifrado pelo sistema (editar o arquivo só faz voltar a perguntar tudo)
- **IPC:** `agent-permissions:list`, `agent-permissions:set`, `agent-permissions:changed`
- **Depende de:** `window.felixo.agentPermissions`, `agent-permissions (agentActionLabel, agentKindName, setAgentPermission)`, `SettingsHeader`, `FelixoToggle`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), tópico Agentes, sem camada própria
- **Testes:** `src/features/canvas/components/tools/AgentPermissionsSection.test.tsx`, `electron/services/agent-permissions.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Uma linha recolhida por tipo de agente (Claude, Codex, Gemini, Antigravity, OpenCode, Hermes, Openia e Outros terminais) com "Pergunta sempre", "Liberado: N" ou "Tudo liberado"; aberta, "Liberar tudo", uma chave por tipo de pedido e as contas do GitHub liberadas pelo cartão. Embaixo, o que sempre pergunta |
| loading | Chaveiro do sistema pedindo a senha: as linhas dizem "Pergunta sempre" e um aviso explica que as escolhas guardadas ainda não foram lidas; com a resposta a lista se atualiza sozinha |
| empty | Sem a ponte do app: só o título, a explicação e o erro |
| error | role="alert" com o motivo quando o main não lê ou não grava; a chave fica como estava |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `t('semPerguntar.voltarTudo')` (button) | clique | Voltar a perguntar tudo: agent-permissions:set com liberar=false para cada agente que tem algo liberado; só aparece quando há o que desfazer | Recusa do main aparece em vermelho | — |
| `label={t('semPerguntar.liberarTudoDe', { agente: nome })}` (toggle) | clique | Liberar tudo daquele agente grava a lista inteira de ações (não um curinga: ação nova numa versão futura volta a perguntar); desligar volta à escolha de antes (ações e contas do GitHub), ou tira tudo se a pessoa mexeu numa chave depois de liberar | Recusa do main aparece em vermelho e a chave não muda | — |
| `label={`${nome}: ${agentActionLabel(acao)}`}` (toggle) | clique | Libera ou volta a perguntar um tipo de pedido; vale na hora, inclusive para o pedido que já estava esperando | Recusa do main aparece em vermelho e a chave não muda | — |

### Usar outro repositório ou branch como fonte do System Design (Configurações)

- **ID:** `settings-system-design-outra-fonte` · **Dono:** `src/features/shared/system-design/GuideInputForm.tsx`
- **Persistência:** processo principal: settings do SQLite system-design.config
- **IPC:** `system-design:save-config`, `system-design:sync`
- **Depende de:** `useSystemDesignSettings`, `window.felixo.systemDesign`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), tópico Agentes, sem camada própria
- **Testes:** `src/features/shared/system-design/SystemDesignSettingsSection.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Configurações → Agentes → System Design: a linha "Usar outro repositório ou branch", recolhida, abre os campos URL do repositório e Branch (nasce main) e o botão Adicionar guia. O mesmo formulário aparece em Por projeto, no cartão de um projeto |
| loading | Salvando: campos e botão desabilitados |
| error | A recusa do processo principal (URL ou branch inválida) aparece em vermelho (role="alert") e o texto digitado fica |
| disabled | Antes de a configuração carregar e durante uma sincronização |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `disabled={disabled \|\| busy \|\| !repoUrl.trim()}` (button) | clique | Adicionar guia: soma a URL e a branch à lista (system-design:save-config com guides) e sincroniza. Para usar só a fonte nova, a pessoa tira as outras na lixeira de cada guia; "Voltar ao padrão do app" desfaz a escolha (desabilitado: URL vazia, salvando ou sincronizando) | Com a recusa, nada é gravado e a mensagem aparece em vermelho; falha de acesso na sincronização mantém o último conteúdo do guia | — |

### Contas das CLIs (Configurações)

- **ID:** `settings-contas-das-clis` · **Dono:** `src/features/canvas/components/tools/CliAccountsSection.tsx`
- **Persistência:** registro de contas e cofre de chaves no userData (cli-account-store.cjs)
- **IPC:** `cli-accounts:list`, `cli-accounts:rename`, `cli-accounts:set-secret`, `cli-accounts:remove`
- **Depende de:** `removeAccountWithConfirmation`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), tópico Contas e limites, sem camada própria
- **Testes:** `src/features/canvas/components/tools/CliAccountsSection.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Lista das contas de Claude, Codex, Gemini e Openia, com Renomear, Trocar chave (só quem guarda chave) e Remover; as do GitHub ficam no tópico GitHub |
| loading | "Carregando contas…" |
| empty | "Nenhuma conta cadastrada." |
| error | a mensagem do main aparece em role=alert, na lista ou na linha da conta |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Renomear` (button) | clique | abre o campo de nome; Salvar chama cli-accounts:rename, que recusa nome vazio ou repetido no mesmo provedor | o motivo aparece na linha e o texto digitado continua no campo | — |
| `Trocar chave` (button) | clique | abre um campo de senha; Salvar chama cli-accounts:set-secret | o motivo aparece na linha | — |
| `Remover` (button) | clique | cli-accounts:remove em dois passos: lista os terminais vivos na conta, pergunta (window.confirm) e só então apaga | o motivo aparece na linha e nada é apagado | — |
| `Salvar` (button) | clique | grava o nome ou a chave do campo aberto (Enter também) (desabilitado: busy ou campo vazio) | o motivo aparece na linha e o campo continua aberto | — |
| `Cancelar` (button) | clique | fecha o campo sem gravar (desabilitado: busy) | só estado local; não há chamada que falhe | — |

### Coletar também de terminais fora do app (Configurações)

- **ID:** `settings-coleta-de-limites` · **Dono:** `src/features/canvas/components/tools/ClaudeUsageCollectionSection.tsx`
- **Persistência:** ~/.claude/settings.json: statusLine do app ao ligar a coleta, com backup da anterior
- **IPC:** `agent-usage:claude-statusline-status`, `agent-usage:enable-claude-statusline`, `agent-usage:disable-claude-statusline`
- **Depende de:** `resultadoDeIpc`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), tópico Contas e limites, sem camada própria
- **Testes:** `src/features/canvas/components/tools/ClaudeUsageCollectionSection.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Botão Ligar coleta ou Desligar coleta; atrás de "Mostrar opções avançadas" |
| error | a mensagem do main aparece em role=alert e o estado anterior é mantido |
| disabled | sem ~/.claude/settings.json legível, ou com uma statusLine da pessoa, só há a explicação |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Ligar coleta` (button) | clique | agent-usage:enable-claude-statusline (ou disable, quando já instalada): grava ou remove a statusLine do app em ~/.claude/settings.json, com backup da anterior (desabilitado: busy) | a mensagem de falha do main aparece na seção, e o estado anterior é mantido | — |

### Avisos de custo desligados (Configurações)

- **ID:** `settings-avisos-de-custo` · **Dono:** `src/features/canvas/components/tools/CostConsentsSection.tsx`
- **Persistência:** localStorage felixo:cost-consent
- **IPC:** `cli-accounts:list`
- **Depende de:** `costConsent`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), tópico Privacidade e segurança, sem camada própria
- **Testes:** `src/features/canvas/components/tools/CostConsentsSection.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Uma linha por escolha "não perguntar de novo" (imagem, ditado e Claude API), com Voltar a perguntar |
| empty | "Nenhum. O app pergunta antes de todo gasto…" |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Voltar a perguntar` (button) | clique | costConsent.forget: tira a escolha de felixo:cost-consent; o próximo gasto daquele destino pede confirmação | Sem localStorage nada fica lembrado, e o app já pergunta sempre | — |

### Som e avisos do sistema (Configurações)

- **ID:** `settings-notificacoes` · **Dono:** `src/features/canvas/components/tools/NotificationSettingsSection.tsx`
- **Persistência:** localStorage felixo:notification-preferences (volume, com 0 = mudo, último volume e aviso do sistema, com o tempo mínimo de Terminou)
- **IPC:** nenhum
- **Depende de:** `updateNotificationPreferences`, `FelixoToggle`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), tópico Notificações, sem camada própria
- **Testes:** `src/features/canvas/components/tools/NotificationSettingsSection.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Volume (0 = Mudo) com Testar som; interruptor do aviso do sistema e, ligado, um por categoria; com Terminou ligado, o campo de tempo mínimo de trabalho em segundos |
| error | "O som foi bloqueado pelo sistema…" em role=alert |
| disabled | Testar som desabilitado no mudo; sem a ponte do desktop, o aviso do sistema vira uma frase |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Testar som` (button) | clique | toca sounds/notification.mp3 no volume atual (desabilitado: volume 0) | bloqueio do sistema vira mensagem na seção | — |
| `Avisar pelo sistema com o app fora de foco` (toggle) | clique | updateNotificationPreferences: grava e avisa o canvas; padrão desligado | Sem localStorage a escolha vale só até fechar o app | — |
| `Avisar o sistema: ` (toggle) | clique | uma caixa por categoria (Precisa de resposta, Falhou, Terminou); só com o aviso ligado | Sem localStorage a escolha vale só até fechar o app | — |

### Campos do orquestrador (Configurações e painel do canvas)

- **ID:** `settings-orquestrador` · **Dono:** `src/features/canvas/components/tools/OrchestratorSettingsFields.tsx`
- **Persistência:** configuração do orquestrador (orchestrator-settings-storage.ts)
- **IPC:** nenhum
- **Depende de:** `publishOrchestratorSettings`, `FelixoSelect`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), tópico Orquestrador, e dentro do painel Orquestrador do canvas
- **Testes:** `src/features/canvas/components/tools/OrchestratorSettingsFields.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Modo, workflow padrão, limites por execução, acesso dos agentes, confirmação em ações sensíveis, modelos preferidos e bloqueados, contexto fixo e memórias; nas Configurações grava a cada mudança, no painel espera o Salvar. Caixa "Pedir confirmação também no Claude": aparece com a confirmação em ações sensíveis ligada; marcada, o Claude do chat e do orquestrador abre em --permission-mode default com --permission-prompt-tool stdio e cada pedido vira o card Permitir?; o que a configuração do próprio Claude já libera não gera pedido; sem resposta em 10 min a permissão é negada. |
| loading | "Carregando configurações…" |
| empty | "Nenhum modelo configurado para orquestração." |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Modo do orquestrador` (select) | clique | escolhe o modo; nas Configurações grava na hora (publishOrchestratorSettings, que avisa o Chat) | sem a ponte do app, grava no localStorage | — |
| `aria-label="Acesso dos agentes"` (select) | clique | Acesso total (padrão), Editar no projeto ou Só leitura para o Chat e os sub-agentes que ele abre (accessLevel no cli:send); o mesmo seletor fica no compositor do Chat. Em Editar no projeto o que sair da pasta de trabalho pede o sim (Claude acceptEdits, Codex workspace-write, Gemini sem --yolo); em Só leitura o pedido é negado sozinho. | sem a ponte do app, grava no localStorage | — |

### Modo clássico do terminal do Claude Code (Configurações)

- **ID:** `settings-rolagem-claude` · **Dono:** `src/features/canvas/components/tools/ClaudeTerminalScrollSection.tsx`
- **Persistência:** localStorage felixo-ai-core.claude-terminal-scroll.v2 (on/off; o valor da chave sem .v2, de antes de 23/10/2026, é ignorado)
- **IPC:** nenhum
- **Depende de:** `loadClaudeTerminalScroll`, `saveClaudeTerminalScroll`, `shouldUseClassicScreen`, `FelixoToggle`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), tópico Terminal do Claude, sem camada própria
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarRolagemEDitado`, `src/features/canvas/services/terminal-scroll-preference.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Interruptor desligado por padrão, com a explicação da tela alternativa do Claude Code |
| success | "Ativado — vale para os próximos terminais do Claude Code, onde o mouse não age dentro da interface." com o interruptor ligado |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `label="Modo clássico (barra de rolagem e histórico, sem mouse na interface do Claude)"` (toggle) | clique | saveClaudeTerminalScroll grava on/off; ligado, os próximos terminais do Claude nascem com CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1 (shouldUseClassicScreen), guardam a conversa no histórico do xterm e perdem o mouse dentro da interface do Claude (a tela clássica não liga o mouse tracking); desligado, o padrão, o Claude usa a tela cheia, com mouse, e o terminal mostra a barra de rolagem do app (terminal-agent-scrollbar); os já abertos não mudam | Sem localStorage a escolha vale só até fechar o app (erro engolido de propósito) | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Medido em 23/10/2026 com o Claude Code 2.1.309 que a tela clássica não liga o mouse tracking e a padrão liga (?1049 e ?1000/1002/1003/1006); o interruptor e a preferência gravada são exercitados (checarRolagemEDitado); o redesenho e os menus do modo clássico numa janela do app não foram conferidos, e nenhum teste abre um Claude depois de ligar | baixo | `3ec91f95-497e-81ca-8319-ee657b0b6492` |

### Configurações do Claude Code nos terminais (Configurações)

- **ID:** `settings-config-claude` · **Dono:** `src/features/canvas/components/tools/ClaudeConfigDefaultsSection.tsx`
- **Persistência:** userData/claude-terminal-defaults/terminal-defaults.json (padrão global e exceções por conta; opção ausente = padrão do Claude); userData/claude-statusline/session-settings*.json (o --settings de cada terminal)
- **IPC:** `claude-terminal-defaults:get`, `claude-terminal-defaults:set`, `cli-accounts:list`
- **Depende de:** `claudeTerminalDefaults`, `claude-config-catalog`, `claude-terminal-defaults-view`, `FelixoSelect`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), tópico Terminal do Claude, sem camada própria; os seletores abrem popover próprio do FelixoSelect
- **Testes:** `electron/services/claude-terminal-defaults.test.cjs`, `electron/services/claude-terminal-defaults-ipc-handlers.test.cjs`, `electron/services/pty-ipc-handlers.test.cjs`, `electron/services/pty-process-manager.test.cjs`, `src/features/canvas/services/claude-terminal-defaults-view.test.ts`, `src/features/canvas/components/tools/ClaudeConfigDefaultsSection.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Seletor de escopo (padrão do app ou exceção de uma conta do Claude) e uma linha por opção da aba Config do /status, com a origem do valor ("Padrão do app", "Exceção desta conta" ou "Padrão do Claude") e o padrão do próprio Claude; as linhas vêm agrupadas em Aparência, Conversa, Notificações e IDE (claude-terminal-defaults-view: groupClaudeOptions), com um campo de busca por rótulo ou grupo (sem acento nem caixa) e a mensagem "Nenhuma opção encontrada" quando nada casa; o tema se chama "Tema do Claude"; as opções do .claude.json sem flag nem variável na CLI não aparecem (a antiga lista "Só leitura" foi retirada); o Remote Control não está aqui (é do bloco do agente) e o modo fast continua porque o bloco só o oferece ao Codex |
| empty | Sem nenhuma escolha salva, todas as linhas mostram "Padrão do Claude" e os terminais abrem como sempre |
| error | role="alert" com a recusa do processo principal (opção desconhecida, valor que o app não consegue aplicar, falha ao gravar o arquivo do app) |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Escopo do padrão: app inteiro ou exceção de uma conta"` (select) | clique | Troca entre o padrão do app (todas as contas) e a exceção de uma conta do Claude; só muda o que as linhas mostram e gravam | sem falha própria; sem contas cadastradas só existe o padrão do app | — |
| `aria-label={option.label}` (select) | clique | claude-terminal-defaults:set grava a opção no escopo escolhido (valor, "Padrão do Claude" ou "Seguir o padrão do app"); os terminais NOVOS do Claude levam o valor em --settings (chaves do settings.json), em flag (--chrome/--no-chrome) ou em variável (CLAUDE_CODE_AUTO_CONNECT_IDE, CLAUDE_CODE_IDE_SKIP_AUTO_INSTALL) da CLI; o settings.json e o .claude.json da pessoa nunca são lidos nem gravados. "Claude in Chrome ligado por padrão" nasce ligado no app (terminais novos abrem com --chrome; a conta pode desligar com --no-chrome, e "Seguir o padrão do app" no global volta a ligado). Modo fast (fastMode, só no Opus): mostra o aviso de crédito de uso pago e, a cada terminal Claude novo que o padrão mandar ligar, o processo principal abre um diálogo (pty-ipc-handlers.cjs, confirmFastMode); sem "Ligar o modo fast" o terminal abre sem ele, e com "sim" o fastMode entra no mesmo --settings que leva a status line da captura de uso | recusa do main aparece em role="alert" e a linha volta ao valor salvo; terminais já abertos não mudam; terminal aberto com --settings próprio ignora o padrão do app | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| A lista de opções vem da referência de configurações do Claude Code 2.1.327 e não foi capturada da aba Config de um Claude real (a captura exigiria ler o ~/.claude da pessoa); uma versão nova pode ter opção a mais. O catálogo está em electron/services/claude-config-catalog.cjs. Nada foi conferido num terminal real aberto pelo app | médio | `3eb91f95-497e-812e-8dd4-d146f3a07485` |

### Permissões dos sites (Configurações)

- **ID:** `settings-permissoes-dos-sites` · **Dono:** `src/features/canvas/components/tools/WebviewSitePermissionsSection.tsx`
- **Persistência:** processo principal: SQLite webview_site_permissions (perfil, origem, permissão, decisão, data)
- **IPC:** `webview-permissions:list`, `webview-permissions:revoke`, `webview-permissions:changed`
- **Depende de:** `useWebviewSitePermissions`, `useWebviewProfiles`, `groupSitePermissions / displayOrigin (webview-site-permissions)`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), sem camada própria
- **Testes:** `src/features/canvas/services/webview-site-permissions.test.ts`, `electron/services/webview-site-permissions.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Explica que um site num bloco Página Web só usa microfone, câmera, localização, notificações, clipboard ou tela cheia depois de "Permitir" na faixa do bloco; lista cada site com o perfil e cada permissão "Permitido" ou "Negado". |
| empty | "Nenhuma permissão respondida ainda." |
| error | role="alert" com a mensagem da recusa ao revogar. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={`Revogar: ${displayOrigin(site.origin)} ${item.label}`}` (button) | clique | Uma por permissão respondida: webview-permissions:revoke daquela permissão do site no perfil; o site volta a perguntar. | role="alert" com a mensagem; a lista se atualiza pelo aviso webview-permissions:changed. | — |

### Scripts de usuário (Configurações)

- **ID:** `settings-scripts-de-usuario` · **Dono:** `src/features/canvas/components/tools/UserScriptsSection.tsx`
- **Persistência:** processo principal: userscripts.json na pasta de configuração (código, ativo, valores de GM_setValue)
- **IPC:** `userscripts:list`, `userscripts:set-active`, `userscripts:remove`
- **Depende de:** `FelixoToggle`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), sem camada própria
- **Testes:** `src/features/canvas/components/tools/UserScriptsSection.test.tsx`, `electron/services/agent-userscripts.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Um item por script instalado: nome, interruptor, "Roda em", mundo, momento, data de instalação, Ver código e Remover. |
| empty | "Nenhum script instalado." |
| error | role="alert" com a recusa do processo principal ou "Não foi possível falar com o app.". |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `label={`Ligar o script ${script.nome}`}` (toggle) | clique | userscripts:set-active: liga ou desliga o script; vale nas páginas que carregarem depois. | Script que sumiu (removido pela CLI) devolve "Script não encontrado." no alerta. | — |
| `t(aberto ? 'scripts.ocultarDe' : 'scripts.verDe', { nome: script.nome })` (button) | clique | Mostra ou esconde o código instalado, abaixo do item (um por vez). | sem falha própria | — |
| `aria-label={`Remover o script ${script.nome}`}` (button) | clique | Depois do window.confirm, userscripts:remove apaga o script e os valores que ele guardou. | Script que já sumiu devolve "Script não encontrado." no alerta. | — |

### Catálogo de MCPs (Configurações)

- **ID:** `settings-catalogo-de-mcps` · **Dono:** `src/features/canvas/components/tools/McpCatalogSection.tsx`
- **Persistência:** processo principal: userData/mcp/servidores/<id>/<versão>, userData/mcp/dados/<id>/<instalação> (login cifrado da Microsoft), userData/mcp/ferramentas (uv, Pythons e cache), registro e cofre
- **IPC:** `mcp-catalog:list`, `mcp-catalog:prepare`, `mcp-catalog:pick-folder`, `mcp-catalog:login`, `mcp-catalog:cancel-login`, `mcp-catalog:code`, `mcp-catalog:test`, `mcp-catalog:finish`, `mcp-catalog:discard`, `mcp-catalog:uninstall`, `mcp-catalog:log`, `mcp-catalog:updates`, `notion:connections:list`
- **Depende de:** `useMcpCatalog`, `mcp-catalog`, `McpRegistrySearch`, `MeusDominios`, `GmailEnvio`, `ClaudeConector`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpCatalogSection.test.tsx`, `electron/services/mcp/mcp-catalog.test.cjs`, `electron/services/mcp/mcp-health.test.cjs`, `electron/services/mcp/notion-mcp.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Lista o catálogo curado por área, com "oficial" ou "comunidade" e "instalado"; abrir uma entrada mostra origem, acessos, o agente que ainda não consegue entrar (quando há), riscos, ferramentas que agem fora (e, no item com lista fechada, o que o agente recebe e o que pede o sim da pessoa) e pré-requisitos, depois segredos ou passos de login, teste e conclusão. Entrada presa a um projeto (Supabase) pede o link antes do teste e tem a caixa de deixar o Claude alterar, desligada por padrão, com o aviso ao lado. No OBS curado, a caixa "Usar a senha que o OBS criou" (desligada por padrão) faz o teste e a conclusão lerem a senha e a porta no config.json do obs-websocket, no processo principal, e some com o campo de senha. Entrada com mais de um endereço (Firecrawl) mostra antes "Como usar", em botões de opção (sem conta, com a minha conta, com chave): a escolha muda o endereço, o login e os segredos; a primeira vem marcada. Itens avançados (controle da tela, REA e YouTube) só entram na lista com a caixa "Mostrar itens avançados" marcada ou depois de instalados; o controle da tela diz na confiança que agente em yolo não o recebe. No Notion com chave e no Felixo Notion MCP, a lista "Chave que os agentes vão usar" reaproveita uma conexão do bloco Tarefas (só o id vai ao processo principal) e a caixa que permite escrever libera o teste; o Felixo Notion MCP pede também o link do database de tarefas (opcional) e, pronto, diz como pedir o conjunto completo; com o conector do claude.ai na conta, o cartão avisa que ali não liga um segundo. A entrada que pede aceite das regras as lista antes das caixas, exige marcá-las e não oferece "Entregar a todo agente". |
| empty | "O catálogo está vazio." |
| error | role="alert" com a recusa do processo principal; teste reprovado aparece como "O teste falhou". |
| pending | "Instalando…" com a última linha do instalador, "Testando…" ou "Concluindo…". |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Voltar ao catálogo` (button) | clique | Só no cartão de uma entrada sem instalação (por exemplo, Filesystem aberto pela busca do registro): volta à lista. | Nenhuma: só troca a tela. | — |
| `aria-label={`Ver e instalar ${felixo.nome}`}` (button) | clique | Abre a tela de confiança da entrada; desligado quando a entrada não roda neste sistema. | sem falha própria | — |
| `requestCanvasTool(felixo.funcao?.abre as CanvasTool)` (button) | clique | Item nativo do catálogo: abre a ferramenta do canvas que ele indica, sem instalar nada. | sem falha própria; função desconhecida não ganha botão e o validador recusa a entrada. | — |
| `aria-label={`Desinstalar ${felixo.nome}`}` (button) | clique | Depois da confirmação, mcp-catalog:uninstall apaga cadastro, segredos e arquivos e mostra o que revogar fora do app. | role="status" com a recusa; arquivos em uso saem na próxima abertura do app. | — |
| `onClick={() => openSettings('github')}` (button) | clique | Só no GitHub (autorização conta-github): leva ao tópico GitHub das Configurações, onde a conta é conectada; a instalação não pede nem aceita token colado. | sem falha própria | — |
| `onClick={() => void install()}` (button) | clique | Só liga depois de "Li os riscos" (em MCP que exige o Google Chrome, só com ele instalado; e do aceite das regras, quando a entrada pede); mcp-catalog:prepare baixa e instala os arquivos, sem cadastrar nada, e recusa sem o aceite da versão atual. | volta à tela de confiança com role="alert"; a pasta preparada é apagada. | — |
| `onClick={() => void pickFolder()}` (button) | clique | Só em entrada que pede pasta (Excel): mcp-catalog:pick-folder abre o seletor do sistema no processo principal, que guarda o caminho; "Testar" fica desligado sem pasta. A caixa "Só analisar" acrescenta a trava de só leitura e pede um teste novo. | role="alert" para pasta de rede, disco inteiro ou pasta que não abre; fechar o seletor mantém a escolha anterior. | — |
| `onClick={() => void test()}` (button) | clique | mcp-catalog:test fala MCP com o que foi instalado, usando os segredos digitados, a pasta escolhida, a conta conectada e o link do projeto (desligado enquanto a entrada pede pasta, conta ou link e não há); no Chrome DevTools abre uma página local e mostra a captura. | mostra o motivo; permite corrigir e testar de novo. | — |
| `onClick={() => void finish()}` (button) | clique | Só depois do teste: mcp-catalog:finish guarda no registro e no cofre; com falha o rótulo vira "Cadastrar mesmo com a falha". | role="alert" e nada é cadastrado. | — |
| `onClick={onClose}` (button) | clique | Cancela (ou volta, depois de pronto): sem conclusão, mcp-catalog:discard interrompe o instalador e apaga o preparado. | sem falha própria | — |

### Conexão do OBS MCP (Configurações)

- **ID:** `settings-obs-conexao` · **Dono:** `src/features/canvas/components/tools/ObsConexao.tsx`
- **Persistência:** processo principal: registro de MCP (servers.json) e cofre, cadastro obs
- **IPC:** `obs-mcp:check`
- **Depende de:** `McpCatalogSection`
- **Sobreposição:** Dentro do item do OBS no catálogo de MCPs, sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpCatalogSection.test.tsx`, `electron/services/mcp/obs-mcp.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Só no OBS Studio instalado pelo catálogo: os botões "Testar conexão" e "Ler a senha do OBS de novo". |
| empty | Sem o OBS instalado o bloco não aparece. |
| error | role="status" em tom de aviso com a causa: OBS fechado, servidor WebSocket desligado ou senha recusada. |
| pending | Os dois botões desligados enquanto obs-mcp:check responde (no máximo 5 s). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void conferir(false)}` (button) | clique | obs-mcp:check fala com o obs-websocket usando a senha do cofre e diz a versão e o número de cenas. | mostra a causa em português. | — |
| `onClick={() => void conferir(true)}` (button) | clique | Lê a senha e a porta atuais no config.json do obs-websocket, guarda no cofre e testa. | mostra a causa; sem senha legível nada é gravado. | — |

### Projeto de vídeo do Remotion (Configurações)

- **ID:** `settings-remotion-projeto` · **Dono:** `src/features/canvas/components/tools/RemotionProjeto.tsx`
- **Persistência:** processo principal: userData/mcp/remotion.json (pasta do projeto) e o atalho npx em userData/clis/runtime-bin
- **IPC:** `remotion:estado`, `remotion:criar`, `remotion:cancelar`, `remotion:abrir-studio`, `remotion:parar-studio`, `remotion:abrir-pasta`
- **Depende de:** `McpCatalogSection`
- **Sobreposição:** Dentro do item do Remotion no catálogo de MCPs, sem camada própria
- **Testes:** `src/features/canvas/components/tools/RemotionProjeto.test.tsx`, `electron/services/mcp/remotion-projeto.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | No item Remotion do catálogo: sem projeto, a pergunta da licença e "Escolher pasta e criar projeto"; com projeto, a pasta, "Abrir prévia no canvas", "Abrir a pasta do vídeo" e, com o Studio no ar, "Fechar a prévia". |
| empty | No Windows ARM só o aviso de que o Remotion não renderiza ali. |
| error | role="status" em tom de aviso com a causa: pasta com outros arquivos, internet, navegador ou render de teste. |
| pending | Barra de progresso com a última linha do npm ou do Remotion e "Cancelar"; "Abrindo a prévia…" enquanto o Studio sobe. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void criar()}` (button) | clique | remotion:criar pergunta a pasta no seletor do sistema e cria o projeto com versões fixas, baixa o navegador e testa 1 segundo de vídeo. | mostra a causa em português; o que já foi baixado fica e repetir continua. | — |
| `onClick={() => void abrirPrevia()}` (button) | clique | remotion:abrir-studio sobe o Studio preso em 127.0.0.1 e abre um bloco Página Web; remover o bloco encerra o processo. | "A prévia não abriu." com a última linha do Studio. | — |
| `window.felixo?.remotion?.abrirPasta()` (button) | clique | remotion:abrir-pasta abre a pasta out/ no gerenciador de arquivos. | mostra a causa. | — |
| `onClick={() => void fecharPrevia()}` (button) | clique | remotion:parar-studio encerra a árvore de processos do Studio. | mostra a causa. | — |
| `window.felixo?.remotion?.cancelar()` (button) | clique | remotion:cancelar encerra o npm ou o Remotion em andamento. | sem falha própria | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| O caminho inteiro (npm, navegador, render e Studio de verdade com o Node do app) ainda não foi provado num computador sem Node. | alto | `3fa91f95-497e-81bd-957e-cc5e13348432` |

### Add-on e conexão do Blender MCP (Configurações)

- **ID:** `settings-blender-conexao` · **Dono:** `src/features/canvas/components/tools/BlenderConexao.tsx`
- **Persistência:** preferências e pasta de add-ons do Blender (fora do app)
- **IPC:** `blender-mcp:addon`, `blender-mcp:check`
- **Depende de:** `McpCatalogSection`
- **Sobreposição:** Dentro do item do Blender no catálogo de MCPs, sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpCatalogSection.test.tsx`, `electron/services/mcp/blender-mcp.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Só nos MCPs do Blender instalados pelo catálogo: os botões "Instalar o add-on no Blender" e "Testar conexão". |
| empty | Sem um MCP do Blender instalado o bloco não aparece. |
| error | role="status" em tom de aviso com a causa: Blender não encontrado, versão antiga, add-on recusado ou sem resposta. |
| pending | Os dois botões desligados enquanto o pedido roda; instalar o add-on mostra "Instalando no Blender…". |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void pedir('addon')}` (button) | clique | blender-mcp:addon acha o Blender, instala e liga o add-on rodando o próprio Blender em segundo plano. | mostra a causa em português. | — |
| `onClick={() => void pedir('teste')}` (button) | clique | blender-mcp:check pergunta a versão ao add-on em 127.0.0.1 e a mostra. | diz para instalar o add-on e abrir o Blender. | — |

### Login e conexão do YouTube MCP (Configurações)

- **ID:** `settings-youtube-conexao` · **Dono:** `src/features/canvas/components/tools/YoutubeConexao.tsx`
- **Persistência:** processo principal: cofre (cliente OAuth e token do login)
- **IPC:** `youtube-mcp:login`, `youtube-mcp:check`, `youtube-mcp:cancel`
- **Depende de:** `McpCatalogSection`
- **Sobreposição:** Dentro do item do YouTube no catálogo de MCPs, sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpCatalogSection.test.tsx`, `electron/services/mcp/youtube-mcp.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Só no YouTube instalado pelo catálogo: o passo a passo do projeto Google (recolhido, com os links do console) e os botões "Entrar com o Google", "Usar outro client_secret.json" e "Testar conexão". |
| empty | Sem o YouTube instalado o bloco não aparece. |
| error | role="status" em tom de aviso com a causa: arquivo errado, login cancelado ou vencido, API desligada, cota do dia ou conta sem canal. |
| pending | Os botões desligados; durante o login aparece "Cancelar login" e o aviso para terminar no navegador. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void pedir('login')}` (button) | clique | youtube-mcp:login abre o seletor do client_secret.json (na primeira vez), o navegador no login do Google, guarda cliente e token no cofre e mostra o nome do canal. | mostra a causa em português. | — |
| `onClick={() => void pedir('login', true)}` (button) | clique | O mesmo login, pedindo de novo o client_secret.json. | mostra a causa; o login guardado continua. | — |
| `onClick={() => void pedir('teste')}` (button) | clique | youtube-mcp:check renova o login guardado e diz "Conectado ao canal <nome>". | diz o que falta (entrar, ligar a API ou esperar a cota). | — |
| `onClick={() => void window.felixo?.youtubeMcp?.cancel()}` (button) | clique | youtube-mcp:cancel encerra a espera pelo navegador. | sem falha própria; o login segue esperando até o prazo de 5 minutos. | — |

### Login por código de um MCP (Configurações)

- **ID:** `settings-mcp-conta-login` · **Dono:** `src/features/canvas/components/tools/McpContaLogin.tsx`
- **Persistência:** processo principal: userData/mcp/dados/microsoft-365 (acesso cifrado) e a chave no chaveiro do sistema
- **IPC:** `mcp-catalog:login`, `mcp-catalog:cancel-login`, `mcp-catalog:code`
- **Depende de:** `McpCatalogSection`
- **Sobreposição:** Dentro da instalação no catálogo de MCPs, sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpCatalogSection.test.tsx`, `electron/services/mcp/ms365-login.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Só na instalação de entrada com autorização "codigo" (Microsoft 365): passos, tipo de conta (Pessoal ou Trabalho ou escola) e o botão "Entrar na conta"; depois, "Conectado como …". |
| empty | Nas outras entradas o bloco não aparece. |
| error | role="alert" com a causa: código vencido, acesso recusado, aprovação do administrador, sem internet ou login cancelado. |
| pending | Mostra o endereço da Microsoft e o código para digitar, com "Cancelar login"; o tipo de conta fica travado. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void entrar()}` (button) | clique | mcp-catalog:login roda o servidor preparado com --login no processo principal; o código chega por mcp-catalog:code. | mostra a causa e permite entrar de novo; "Testar" segue desligado. | — |
| `onClick={() => void window.felixo?.mcpCatalog?.cancelLogin(id)}` (button) | clique | mcp-catalog:cancel-login encerra o processo do login; nenhum acesso é guardado. | sem falha própria | — |

### Google Drive e Agenda nos agentes (Configurações)

- **ID:** `settings-claude-conector` · **Dono:** `src/features/canvas/components/tools/ClaudeConector.tsx`
- **Persistência:** sem estado próprio: lê o .claude.json e o cache de login de cada conta do Claude
- **IPC:** `google:contas-conectadas`
- **Depende de:** `McpCatalogSection`
- **Sobreposição:** Bloco dentro do catálogo de MCPs, no diálogo Configurações (z-60), sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpCatalogSection.test.tsx`, `electron/services/claude-google-connectors.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Nos cartões "Google Drive" e "Google Agenda" do catálogo: em quais contas do Claude o conector já está ligado e o link para ligar no claude.ai. |
| empty | Sem conta ligada, diz que o conector ainda não aparece em nenhuma. |
| error | Leitura que falha deixa só o link, sem afirmar que falta conectar. |
| pending | Até a leitura das contas chegar, só o link aparece. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| Drive e Agenda no Codex e no Gemini: o app não conecta; falta o login com cliente OAuth próprio nos servidores oficiais do Google. | médio | `3fa91f95-497e-8126-bc7f-f3ccee646ffa` |

### Gmail nos agentes (Configurações)

- **ID:** `settings-gmail-envio` · **Dono:** `src/features/canvas/components/tools/GmailEnvio.tsx`
- **Persistência:** processo principal: SQLite, app.gmailComEnvio
- **IPC:** `gmail:get-com-envio`, `gmail:set-com-envio`
- **Depende de:** `McpCatalogSection`
- **Sobreposição:** Bloco dentro do catálogo de MCPs, no diálogo Configurações (z-60), sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpCatalogSection.test.tsx`, `electron/services/claude-google-connectors.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | No cartão "Gmail" do catálogo: link para ligar o conector no claude.ai e o interruptor "Permitir que os agentes enviem e-mail, sempre perguntando antes", desligado por padrão, com o texto do que os agentes podem fazer em cada posição. |
| empty | Até a opção ser lida, só o link aparece. |
| error | role="alert" quando a opção não pôde ser salva. |
| pending | Interruptor desabilitado enquanto gmail:set-com-envio responde. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `label={t('gmail.permitir')}` (toggle) | clique | Desligado (padrão): os terminais Claude abertos pelo app recebem as regras que tiram enviar, responder e encaminhar do conector Gmail. Ligado: essas ferramentas passam a perguntar antes. Rascunhar, rotular e apagar perguntam nos dois; sem tela, nada que escreva é entregue. | role="alert"; a opção não muda. | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Gmail no Gemini (extensão Workspace) e no Codex: o app não conecta nem trava essas rotas; só o conector do claude.ai no Claude. | médio | `3fa91f95-497e-81c7-b322-c403b8f317db` |

### Escrita do GitHub MCP (Configurações)

- **ID:** `settings-github-mcp-escrita` · **Dono:** `src/features/canvas/components/tools/GithubMcpEscrita.tsx`
- **Persistência:** processo principal: registro de MCP (servers.json) e cofre, cadastro github-edicao
- **IPC:** `github-mcp:status`, `github-mcp:write`
- **Depende de:** `McpCatalogSection`
- **Sobreposição:** Bloco dentro do catálogo de MCPs, no diálogo Configurações (z-60), sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpCatalogSection.test.tsx`, `electron/services/mcp/github-mcp.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Só aparece com o GitHub MCP conectado (instalado e com o acesso da conta): interruptor "Também permitir que os agentes criem e comentem issues e pull requests", desligado por padrão, com o texto do que ela libera e do que nunca chega ao agente. |
| empty | Sem o GitHub MCP conectado o bloco não aparece. |
| error | role="alert" com a recusa (por exemplo, GitHub ainda não conectado). |
| pending | Interruptor desabilitado enquanto github-mcp:write responde. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `label={t(ROTULO)}` (toggle) | clique | Liga ou desliga o cadastro "GitHub (também criar issues e PRs)", ao lado do "GitHub" só leitura: sem --read-only, com apagar e criar repositório fora da sessão. Mesclar e enviar arquivos só existem atrás de uma confirmação no app, pedida a cada chamada (a mesma pergunta do felixo perguntar). O agente só o recebe se a pessoa o escolher ao abrir o terminal ou no preset. | role="alert"; o cadastro não muda. | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Escolher quais repositórios o agente enxerga depende de um GitHub App "Felixo AI Core" registrado pelo dono. | médio | `3fa91f95-497e-8180-8cf2-ff91cae92ab5` |

### Meus domínios .br (Configurações)

- **ID:** `settings-meus-dominios` · **Dono:** `src/features/canvas/components/tools/MeusDominios.tsx`
- **Persistência:** processo principal: userData/config/meus-dominios.json
- **IPC:** `dominios:conferir`, `dominios:adicionar`, `dominios:remover`
- **Depende de:** `McpCatalogSection`
- **Sobreposição:** Bloco dentro do catálogo de MCPs, no diálogo Configurações (z-60), sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpCatalogSection.test.tsx`, `electron/services/domains/meus-dominios.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Dentro do cartão "Domínios .br (Registro.br)" do catálogo: cada domínio com a data de vencimento e onde está o DNS, o campo para acompanhar outro e o link do Registro.br. |
| empty | Sem domínio nenhum: só o texto de explicação, o campo e o link. |
| error | role="alert" com a recusa (nome inválido, não registrado, repetido, teto de 20, sem internet). |
| pending | "Acompanhar" vira "Consultando…" e os botões ficam desabilitados enquanto o Registro.br responde. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={`Parar de acompanhar ${item.dominio}`}` (button) | clique | dominios:remover tira o domínio da lista guardada e o aviso dele sai do sino. Não muda nada no Registro.br. | role="alert"; a lista não muda. | — |
| `type="submit"` (button) | clique | "Acompanhar" (ou Enter no campo): dominios:adicionar valida o nome, consulta o RDAP do Registro.br e guarda o domínio com a data de vencimento. (desabilitado: campo vazio ou consulta em andamento) | role="alert" com o motivo; o texto digitado fica no campo. | — |

### Busca no registro oficial de MCPs (Configurações)

- **ID:** `settings-busca-no-registro-de-mcps` · **Dono:** `src/features/canvas/components/tools/McpRegistrySearch.tsx`
- **Persistência:** nada é gravado pela busca; o que for instalado segue o registro de MCPs com origem registro:<nome>
- **IPC:** `mcp-catalog:search`, `mcp-catalog:draft`
- **Depende de:** `mcp-catalog`
- **Sobreposição:** Dentro da seção do catálogo, sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpCatalogSection.test.tsx`, `electron/services/mcp/mcp-official-registry.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Campo de busca com o aviso de que ninguém confere o registro; resultados com nome, versão e data; quem tem versão curada abre a curada, e serviço que o catálogo não oferece mostra o motivo no lugar do botão. |
| empty | "Nada com esse nome. O registro só compara o nome do servidor." |
| error | role="alert" com a falta de rede, a resposta do registro ou o motivo de o servidor não poder ser instalado. |
| pending | "Consultando o registro…" |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `<button type="submit"` (button) | clique | mcp-catalog:search com parte do nome; só a resposta do último pedido vale. | role="alert" com o motivo. | — |
| `onClick={() => (result.curadoComo ? onOpenCurated(result.curadoComo) : open(result))}` (button) | clique | Abre a entrada curada ou pede o rascunho (mcp-catalog:draft), que leva à tela de confiança marcada como não curado. | role="alert": formato inválido, versão não fixa, variável reservada ou tipo que o app não instala. | — |
| `onClick={() => search(next)}` (button) | clique | Acrescenta a próxima página de resultados. | role="alert" com o motivo. | — |

### MCPs dos agentes (Configurações)

- **ID:** `settings-mcps-dos-agentes` · **Dono:** `src/features/canvas/components/tools/McpServersSection.tsx`
- **Persistência:** processo principal: userData/mcp/servers.json (definições) e userData/mcp/secrets.bin (safeStorage)
- **IPC:** `mcp:list`, `mcp:save`, `mcp:remove`, `mcp:health-accounts`
- **Depende de:** `useMcpServers`, `mcp-servers`, `FelixoSelect`, `McpImportList`, `McpCodexLogin`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpServersSection.test.tsx`, `electron/services/mcp/cli-sync.test.cjs`, `src/features/canvas/services/mcp-servers.test.ts`, `electron/services/mcp/mcp-ipc-handlers.test.cjs`, `electron/services/mcp/mcp-registry.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Explica que o MCP cadastrado chega ao Claude, ao Codex e ao Gemini e é gravado na configuração das CLIs do login do sistema (senhas em texto); lista cada um com o comando ou endereço, "em todo agente", os segredos sem valor e o estado por CLI. A escolha por agente fica no configurador e no painel de presets (McpPicker, caixas de marcar) e vale para as contas do app. |
| empty | "Nenhum MCP cadastrado." |
| error | role="alert" com a recusa do formulário ou do processo principal (identificador repetido, chaveiro indisponível). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={`Editar o MCP ${server.nome}`}` (button) | clique | Abre o formulário preenchido; os valores secretos não voltam, o campo vazio mantém o guardado. | sem falha própria | — |
| `aria-label={`Remover o MCP ${server.nome}`}` (button) | clique | Depois da confirmação, mcp:remove apaga a definição e os segredos do cofre; terminais já abertos não mudam. | role="alert" com a mensagem do processo principal. | — |
| `Cadastrar MCP` (button) | clique | Abre o formulário vazio. | sem falha própria | — |
| `Ver o estado em cada conta (Claude e Codex)` (button) | clique | mcp:health-accounts pergunta a cada conta do Claude (claude mcp get, um MCP de endereço por vez) e do Codex (app-server), e cada linha passa a dizer como o MCP está em cada uma (pronto, precisa de login, com falha). (desabilitado: enquanto consulta; só aparece com algum MCP cadastrado) | role="alert" com a mensagem; a conta que não respondeu aparece como "sem resposta". | — |
| `aria-label="Como o agente fala com o MCP"` (select) | clique | Alterna entre programa neste computador (comando, argumentos, variáveis) e endereço http (endereço, cabeçalhos). | sem falha própria | — |
| `aria-label={`Tirar o segredo ${indice + 1}`}` (button) | clique | Tira o segredo da lista; ao salvar, o valor sai do cofre. | sem falha própria | — |
| `<Plus size={11} aria-hidden="true" /> Segredo` (button) | clique | Acrescenta uma linha de segredo: o nome da variável ou do cabeçalho e o valor mascarado, que só vai ao processo principal. | nomes repetidos ou fora do formato são recusados ao salvar; chaveiro indisponível aparece em role="alert" e nada é gravado. | — |
| `Salvar MCP` (button) | clique | Valida o formulário e chama mcp:save; fecha quando o registro aceita. | role="alert" com a mensagem e o formulário continua aberto. | — |
| `onClick={onCancel}` (button) | clique | Fecha o formulário sem gravar. | sem falha própria | — |

### Contas do GitHub (Configurações)

- **ID:** `settings-contas-do-github` · **Dono:** `src/features/canvas/components/tools/GithubSessionsSection.tsx`
- **Persistência:** processo principal: userData/config/cli-accounts.json (contas github, sem token), cli-profiles/github/<id>/hosts.yml (token, escrito pelo gh) e settings github.globalSessionId
- **IPC:** `github-sessions:list`, `github-sessions:login`, `github-sessions:login-code`, `github-sessions:cancel-login`, `github-sessions:set-global`, `github-sessions:update-commit-identity`, `github-sessions:logout`, `github-sessions:install-gh`, `github-mcp:status`
- **Depende de:** `github-sessions`, `github-login`, `GithubSession`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), sem camada própria
- **Testes:** `src/features/canvas/components/tools/GithubSessionsSection.test.tsx`, `electron/services/github-login.test.cjs`, `electron/services/github-sessions-ipc-handlers.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | No alto, o estado (conectado e com qual conta) e, no fim, o que os agentes podem fazer (ler, escrever pelo terminal e o GitHub MCP, por github-mcp:status). Lista as contas do GitHub conectadas ao mesmo tempo (avatar, login, nome), com o selo "Conta padrão" na padrão; cada conta é uma pasta do gh (GH_CONFIG_DIR) e o token nunca aparece. |
| loading | "Carregando contas…" até o primeiro github-sessions:list. |
| empty | Uma frase e o botão "Entrar no GitHub.com", como no GitHub Desktop; sem gh, "Instalar GitHub CLI" e o comando winget. |
| error | role="alert" com a recusa do processo principal (conta já conectada, login cancelado ou expirado, gh ausente). |
| pending | Diálogo "Entrar no GitHub" com o código de uso único (aria-live), "Aguardando autorização no navegador…", "Instalando…" e "Salvando…". |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Instalar GitHub CLI` (button) | clique | github-sessions:install-gh roda o winget (Windows) e redetecta o gh. | role="alert" com a mensagem e o comando para instalar à mão. | — |
| `Entrar de novo` (button) | clique | Refaz o login de uma conta que saiu. | role="alert" com a mensagem do processo principal. | — |
| `tem ? 'Adicionar outra conta' : 'Entrar no GitHub.com'` (button) | clique | github-sessions:login roda gh auth login --web em segundo plano (--insecure-storage, GIT_CONFIG_GLOBAL descartável) e abre o diálogo do código. | role="alert"; a conta pela metade é removida. | — |
| `aria-label={`Usar ${nome} como padrão`}` (button) | clique | github-sessions:set-global: a conta vira a padrão dos agentes novos, do painel de Git e do Fetch All. | role="alert" citando a conta. | — |
| `aria-label={`Mais ações de ${nome}`}` (button) | clique | Abre o menu ⋯ (setas, Esc e clique fora fecham). | sem falha própria | — |
| `Nome e e-mail dos commits` (button) | clique | Abre o formulário do autor dos commits dessa conta. | sem falha própria | — |
| `Não usar nenhuma conta por padrão` (button) | clique | github-sessions:set-global(null): a padrão volta ao Login do sistema. | role="alert" com a mensagem. | — |
| `Sair desta conta` (button) | clique | github-sessions:logout; com terminais vivos na conta, pede confirmação no cartão. | role="alert" com a mensagem. | — |
| `Sair da conta` (button) | clique | Confirma a saída: apaga a pasta da conta; o login do gh do sistema não é tocado. | role="alert" com a mensagem. | — |
| `Manter` (button) | clique | Cancela a saída (foco inicial, o padrão seguro). | sem falha própria | — |
| `Salvar` (button) | clique | github-sessions:update-commit-identity grava nome e e-mail do autor. | role="alert" (e-mail inválido, quebra de linha). | — |
| `onClick={onCancel} className={BOTAO}>Cancelar` (button) | clique | Fecha o formulário sem gravar. | sem falha própria | — |
| `Copiar código` (button) | clique | Copia o código de uso único; volta ao rótulo depois de 2,5 s. | sem falha própria | — |
| `Abrir o GitHub` (button) | clique | Abre github.com/login/device pela política de links externos do main. | sem falha própria | — |
| `ref={cancelRef}` (button) | clique | github-sessions:cancel-login mata o gh e remove a conta pela metade. | sem falha própria | — |
| `{t('github.tentarDeNovo')}` (button) | clique | Relê github-sessions:list quando a primeira leitura falhou; some quando ela dá certo. | role="alert" com a mensagem. | — |
| `onClick={() => openSettings('integracoes', 'mcp-catalogo')}` (button) | clique | Leva ao GitHub no catálogo de MCPs, onde se instala o GitHub MCP e se libera a escrita. | sem falha própria | — |

### MCPs já instalados nas CLIs (Configurações)

- **ID:** `settings-importar-mcps` · **Dono:** `src/features/canvas/components/tools/McpImportList.tsx`
- **Persistência:** processo principal: registro de MCPs e cofre; as configurações lidas não são alteradas pela importação
- **IPC:** `mcp:import-scan`, `mcp:import`
- **Depende de:** `mcp-servers`
- **Sobreposição:** Dentro da seção MCPs dos agentes, sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpServersSection.test.tsx`, `electron/services/mcp/mcp-import.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Botão de procura; cada achado mostra o destino sem chaves, em quantos e quais lugares está, o que falta preencher e se já está no app. |
| empty | "Nenhum MCP encontrado em N configurações." |
| error | role="alert" com a recusa; arquivos ilegíveis aparecem em "Não deu para ler". |
| pending | Os botões ficam desligados enquanto lê ou cadastra. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void run(search)}` (button) | clique | mcp:import-scan lê o login do sistema e as contas do app, sem alterar nada. | role="alert" com o motivo. | — |
| `aria-label={`Trazer ${item.nome}`}` (button) | clique | mcp:import cadastra o achado, com os segredos no cofre; o original não muda. | role="alert": já cadastrado, transporte SSE ou configuração que mudou desde a procura. | — |

### Login de MCP pelo Codex (Configurações)

- **ID:** `settings-login-de-mcp-pelo-codex` · **Dono:** `src/features/canvas/components/tools/McpCodexLogin.tsx`
- **Persistência:** nada no app: o token fica na pasta ou no chaveiro do Codex
- **IPC:** `mcp:codex-login`, `mcp:codex-login-cancel`, `mcp:codex-login-url`
- **Depende de:** `FelixoSelect`
- **Sobreposição:** Dentro da linha de cada MCP, sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpServersSection.test.tsx`, `electron/services/mcp/mcp-codex-login.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Em cada MCP de endereço, "Entrar pelo Codex", com a conta quando há conta criada no app. |
| error | role="alert" com o motivo informado pelo Codex ou o prazo de 5 minutos. |
| pending | Mostra o endereço de login enquanto espera o navegador e troca o botão por "Cancelar o login". |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `menuLabel="Conta do Codex"` (select) | clique | Escolhe a conta em que o token fica guardado. | sem falha própria | — |
| `aria-label={`Entrar pelo Codex em ${server.nome}`}` (button) | clique | mcp:codex-login roda codex mcp login com os mesmos -c da sessão; o app não vê o token. | role="alert" com o motivo. | — |
| `cancelCodexLogin(server.id)` (button) | clique | mcp:codex-login-cancel encerra o processo do Codex. | sem falha própria | — |

### Saúde de cada MCP (Configurações)

- **ID:** `settings-saude-dos-mcps` · **Dono:** `src/features/canvas/components/tools/McpServerSaude.tsx`
- **Persistência:** processo principal: userData/logs/mcp/<id>.log, com uma cópia anterior a partir de 5 MB
- **IPC:** `mcp:health`, `mcp:health-check`, `mcp:health-restart`, `mcp:health-log`, `mcp:health-changed`
- **Depende de:** `useMcpSaude`, `mcp-saude`
- **Sobreposição:** Dentro da linha de cada MCP, sem camada própria
- **Testes:** `src/features/canvas/components/tools/McpServersSection.test.tsx`, `electron/services/mcp/saude.test.cjs`, `electron/services/mcp/mcp-codex-status.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Em cada MCP do cadastro, "Estado: …" com o motivo: pronto, abrindo, com falha, precisa de login ou não testado. Endereço local é sondado a cada 10 s; o resto só no Testar. Depois da consulta às contas, as linhas "No Claude: <conta>: <estado>" (só MCP de endereço) e "No Codex: <conta>: <estado>". |
| error | role="alert" com a mensagem do processo principal. |
| pending | Testar e Reiniciar ficam desabilitados até a resposta. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={`Testar o MCP ${server.nome}`}` (button) | clique | mcp:health-check fala MCP com o servidor (e roda a leitura do catálogo, quando há) e atualiza o estado. (desabilitado: enquanto testa ou reinicia) | O estado passa a "com falha" com o motivo. | — |
| `aria-label={`Reiniciar o MCP ${server.nome}`}` (button) | clique | mcp:health-restart encerra a árvore do processo que o app abriu e sobe outro, zerando a espera crescente. (desabilitado: só aparece em MCP que o app mantém no ar) | role="alert"; se o programa não abre, o estado diz o motivo. | — |
| `aria-label={`Log do MCP ${server.nome}`}` (button) | clique | mcp:health-log mostra ou esconde as últimas 200 linhas do log do servidor, sem segredos. (desabilitado: só aparece em MCP que o app mantém no ar) | "Não foi possível ler o log." | — |

### Limites de uso das contas

- **ID:** `agent-usage-limites` · **Dono:** `src/features/shared/agent-usage/UsageLimits.tsx`
- **Persistência:** nada é gravado pela tela: os números moram no SQLite do processo principal; a busca volta vazia ao reabrir
- **IPC:** `agent-usage:list`, `agent-usage:refresh`, `agent-usage:reconnect`, `agent-usage:refresh-account`, `agent-usage:progress`, `agent-usage:changed`, `agent-usage:account-changed`, `agent-usage:scheduler-state`
- **Depende de:** `agentUsageLiveStore`, `describeUsageBoard`, `useAgentUsageRefreshScheduler`, `getAgentUsageLoginTerminal`, `ProviderMark`, `messages.pt-BR (limites.*)`
- **Sobreposição:** Dentro do painel Limites e uso e do diálogo do Chat, sem camada própria
- **Testes:** `src/features/shared/agent-usage/UsageLimits.test.tsx`, `src/features/shared/agent-usage/usage-view.test.ts`, `src/features/shared/agent-usage/agent-usage-live-store.test.ts`

| Estado | Quando |
| --- | --- |
| normal | A única tela de limites, no painel do canvas e no Chat, sobre uma store só (agent-usage-live-store). De cima para baixo: andamento e Atualizar; "Melhor conta agora" (a que tem mais sobra, medida há menos de 1 hora; o saldo por uso só entra sem assinatura livre) e a melhor de cada outra ferramenta; "Gastando agora"; "Precisa de você" (contas sem login ou sem chave, com o botão que resolve); e uma lista por ferramenta, da mais livre para a que acabou. Com seis contas ou mais há uma busca por nome, e-mail, plano, ferramenta ou login repetido, sem acento nem caixa. Cada conta real aparece uma vez, com barras do que sobra por janela, a hora em que renova ("renova às 18h20", "volta amanhã às 9h") e a situação escrita (Livre, Perto do limite, Acabou, Medido há 20 dias). O Gemini, que não informa limite, é uma frase no fim. "Ver detalhes" abre o resto de cada conta. |
| loading | três blocos de espera até a primeira lista; o que já está salvo sai sem esperar o `--version` das CLIs. Durante a rodada: "Atualizando 3 de 11…", barra fina, e o ícone gira só nas contas que faltam; cada número muda assim que a conta responde |
| empty | sem conta nem ferramenta: "Nenhuma ferramenta de IA encontrada neste computador."; busca sem resultado: "Nenhuma conta com …"; sem número recente o destaque diz que falta conferir, em vez de escolher por um número velho; com todas acabadas, diz qual volta primeiro |
| error | faixa âmbar com a mensagem (falha de lista, atualização, retirada ou reset), sem apagar o que está na tela; a falha de uma conta é uma linha cinza nela ("Não deu para atualizar há 2 min: …"), com o último número bom no lugar |
| success | número com mais de 1 hora perde a cor e mostra a idade; janela que renovou depois da medição mostra "já renovou" no lugar da porcentagem |
| disabled | Atualizar e Atualizar a conta usam aria-disabled durante a leitura, para não perderem o foco (o Esc continua fechando o painel) |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `store.restart()` (button) | clique | Recomeçar: agent-usage:reconnect abandona a rodada em andamento (encerra as consultas dela) e começa outra (desabilitado: só aparece durante a rodada) | mensagem na faixa âmbar | `scripts/canvas-smoke-paineis.cjs` → `checarLimitesEUso` |
| `store.refreshAll()` (button) | clique | Atualizar: agent-usage:refresh consulta todos os logins, no máximo quatro por vez, gravando e mostrando cada um assim que responde. Com a tela aberta o processo principal também atualiza sozinho (30 s, ou 5 min no Modo Performance; cada conta do Claude, no máximo a cada 5 min) (desabilitado: aria-disabled durante a rodada) | mensagem na faixa âmbar; a conta que falhou mantém o último número bom; a rodada tem teto (REFRESH_DEADLINE_MS, 90 s) | `src/features/shared/agent-usage/UsageLimits.test.tsx` |
| `onOpenLogin(terminal)` (button) | clique | Entrar / Entrar de novo: abre no canvas um terminal com `claude auth login` ou `codex login` no login daquela conta (getAgentUsageLoginTerminal). Pelo Chat, volta ao canvas e abre lá (pending-terminal). Quem entra é a pessoa (desabilitado: só Claude e Codex têm login por subcomando; nas outras o botão é "Gerenciar contas") | a recusa do processo principal (pty:spawn) aparece no próprio terminal | `src/features/shared/agent-usage/UsageLimits.test.tsx` |
| `onClick={onManageAccounts}` (button) | clique | Gerenciar contas: abre Configurações > Contas e limites (é onde se guarda a chave do Openia) | só dispara um evento do renderer; não há chamada que falhe | — |
| `data-felixo-agent-usage-refresh-account=""` (button) | clique | Atualizar a conta: agent-usage:refresh-account consulta só o login dela, com a leitura completa (no Codex, também a tela do /status) (desabilitado: aria-disabled enquanto aquela conta é lida; ausente na conta sem login neste computador) | mensagem na faixa âmbar; o último número bom fica | `scripts/canvas-smoke-paineis.cjs` → `checarFiltroDasContas` |

### Detalhes de uma conta (Limites e uso)

- **ID:** `agent-usage-detalhes-da-conta` · **Dono:** `src/features/shared/agent-usage/UsageAccountDetails.tsx`
- **Persistência:** agent_usage_accounts.archived_at ao tirar uma conta antiga da lista
- **IPC:** `agent-usage:remove-account`, `agent-usage:consume-reset-credit`
- **Depende de:** `AgentUsageResetCreditsView`, `AgentUsageStatusDetailsView`, `getAgentUsageLoginTerminal`, `agentUsageLiveStore`
- **Sobreposição:** Dentro de cada conta, sem camada própria
- **Testes:** `src/features/shared/agent-usage/UsageLimits.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Recolhido em "Ver detalhes": os logins da conta (e, com dois no app, que o número é um só), os limites de um modelo só e os créditos avulsos, os resets guardados do Codex, os dados completos da consulta fechados e a fonte com a hora da medição. |
| empty | cada bloco só aparece quando tem o que dizer; conta sem login neste computador explica por que o número não muda mais |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `store.removeAccount(account.id)` (button) | clique e confirmação em window.confirm | Tirar da lista: agent-usage:remove-account arquiva a linha antiga sem login; nenhum login muda (desabilitado: só existe para conta que não está em login nenhum deste computador) | mensagem na faixa âmbar da tela; cancelar não chama nada | `src/features/shared/agent-usage/UsageLimits.test.tsx` |
| `onOpenLogin(terminal)` (button) | clique | Entrar de novo no login da conta que saiu, mesmo com outro login dela funcionando | a recusa do processo principal (pty:spawn) aparece no próprio terminal | `src/features/shared/agent-usage/UsageLimits.test.tsx` |
| `onClick={onManageAccounts}` (button) | clique | Gerenciar contas: abre Configurações > Contas e limites, para remover o login repetido | só dispara um evento do renderer; não há chamada que falhe | — |

### Gastando agora (Limites e uso)

- **ID:** `agent-usage-quem-gasta-a-conta` · **Dono:** `src/features/shared/agent-usage/UsageSpenders.tsx`
- **Persistência:** nada é gravado: o consumo por sessão fica só em memória
- **IPC:** `agent-usage:sessions`, `agent-usage:session-changed`, `agent-usage:external-sessions`
- **Depende de:** `agentUsageLiveStore`, `findUsageAccount`, `nodeIdFromPtySessionId`
- **Sobreposição:** Dentro do painel Limites e uso, sem camada própria
- **Testes:** `src/features/shared/agent-usage/UsageLimits.test.tsx`, `src/features/shared/agent-usage/agent-usage-live-store.test.ts`, `electron/services/agent-usage-session-capture.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Um bloco só, perto do topo: cada agente do app com consumo medido, a conta que ele gasta, o contexto e os tokens ou o custo equivalente (com a idade, quando antigo). Agrupado por conta e, dentro dela, do que mais gastou para o que menos. Por último, as sessões do Claude abertas fora do app, com a marca "Externa" e a conta, sem consumo nem clique; somem quando encerram (conferidas a cada 30 s). |
| empty | o bloco não aparece quando nenhum agente tem consumo medido nem há sessão do Claude aberta fora do app |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => nodeId && onFocusNode?.(nodeId)}` (button) | clique | Foca no canvas o bloco do agente escolhido. (desabilitado: no Chat, onde não há bloco para focar) | sem falha própria | `src/features/shared/agent-usage/UsageLimits.test.tsx` |

## Modais

### Confirmação do Limpar

- **ID:** `clear-canvas-dialog` · **Dono:** `src/features/canvas/components/ClearCanvasDialog.tsx`
- **Persistência:** userData/pty-output (apagado só com a caixa marcada); a marcação não é lembrada
- **IPC:** `canvas:clear`, `pty:archive-clear`
- **Depende de:** `useCanvasTransfer`, `terminal-output-archive (clearArchivedOutput)`
- **Sobreposição:** <dialog> modal na camada de topo do navegador (max-w-md, rola por dentro); clique no fundo não fecha
- **Testes:** `src/features/canvas/components/ClearCanvasDialog.test.tsx`, `src/features/canvas/hooks/useCanvasTransfer.limpar.test.tsx`, `electron/services/pty-output-archive.test.cjs`, `scripts/canvas-smoke-moldura.cjs` → `checarLimparComOverlay`

| Estado | Quando |
| --- | --- |
| normal | <dialog> modal aberto pelo "Limpar": o que será excluído, a caixa "Apagar também o histórico salvo dos terminais" (sempre desmarcada ao abrir) e a explicação dela. O foco começa em Cancelar. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `t('blocos.cancelar')` (button) | clique ou Esc | Fecha sem mudar nada | sem falha própria | — |
| `t('blocos.limparDialogo.confirmar')` (button) | clique | clearAll: limpa o canvas e, com a caixa marcada, pede pty:archive-clear depois de encerrar os terminais, apagando o Histórico arquivado de todos eles, inclusive o de blocos já removidos | Canvas que não pôde ser limpo não apaga o histórico; histórico que não pôde ser apagado vira window.alert | — |

### Pergunta de agente (felixo perguntar)

- **ID:** `agent-question-dialog` · **Dono:** `src/features/canvas/components/AgentQuestionDialog.tsx`
- **Persistência:** processo principal: fila de pedidos de agente (pasta agent-requests, um arquivo por pedido)
- **IPC:** `canvas:list-questions`, `canvas:answer-question`, `canvas:agent-questions`
- **Depende de:** `agent-question-dialog (pickPendingQuestion, optionIndexForKey, questionKeyAction, questionFocusReturnTarget)`, `keyboard-focus (getFocusableElements, tabTrapTarget)`, `window.felixo.canvas`
- **Sobreposição:** fixed inset-0 z-65 com fundo bg-black/50, montado no App (aparece no canvas e no chat); cobre canvas, gaveta, painéis e os outros diálogos (z 60), e fica abaixo dos menus de link (z 70); o card do tutorial fica inert por baixo. Pega o foco no painel (tabIndex -1), toma-o de volta de um diálogo aberto depois, prende o Tab, é nokey e camada flutuante (clicar nele não fecha a gaveta solta). Não redimensiona (bloqueante, max-w-md).
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/canvas/components/agent-question-dialog.test.ts`, `electron/services/agent-question-ipc-handlers.test.cjs`, `scripts/canvas-smoke-onboarding.cjs` → `criarCenariosDoTutorial`, `scripts/canvas-smoke-onboarding.cjs` → `conferirPerguntaPrendeOFoco`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarPerguntaDoAgenteSobDialogos`, `src/features/canvas/components/AgentQuestionDialog.test.tsx`, `src/features/canvas/components/AccountSwitchDialog.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | A pergunta pendente mais antiga (pickPendingQuestion) com origem, texto puro e opções numeradas. |
| empty | Sem pergunta pendente: não renderiza nada. |
| error | Resposta recusada: "Não foi possível responder." (ou a mensagem do main) em vermelho. |
| pending | busy enquanto responde: opções e Dispensar com aria-disabled (continuam focáveis; answer ignora o clique). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => void answer(indice)}` (button) | clique ou tecla 1–4 (onKeyDown do contêiner; com o foco fora da pergunta, ouvinte de captura no documento) | Botão repetido por opção: canvas:answer-question { id, indice }; o main resolve o pedido com a opção do arquivo gravado e o agente bloqueado recebe a resposta; a lista é recarregada (canvas:list-questions). (desabilitado: busy) | Recusa: mensagem em vermelho. IPC rejeitado: try/finally sem catch, só o busy volta. | `scripts/canvas-smoke-onboarding.cjs` → `criarCenariosDoTutorial` |
| `Dispensar (Esc)` (button) | clique ou Esc (onKeyDown do contêiner; fecha só a pergunta, a gaveta e o tour não recebem a tecla) | answer(null): o main resolve o pedido como recusado (aceito: false) e o diálogo some. (desabilitado: busy) | Mesma da resposta: recusa em vermelho, rejeição sem tratamento. | `scripts/canvas-smoke-onboarding.cjs` → `criarCenariosDoTutorial` |

### Passar responsabilidade

- **ID:** `handoff-dialog` · **Dono:** `src/features/canvas/components/HandoffDialog.tsx`
- **Persistência:** localStorage felixo:dialog-size:handoff; localStorage felixo:last-agent-launch-preferences (só ao confirmar); canvas salvo: bloco de continuação com handoffText; processo principal: registro de trocas (record-manual)
- **IPC:** `pty:read-conversation`, `account-chain:redact-transcript`, `account-chain:record-manual`, `account-chain:confirm`, `pty:spawn`
- **Depende de:** `useAgentConfig`, `AgentConfigFields`, `useResizableDialog`, `keyboard-focus (tabTrapTarget)`, `CanvasView.passResponsibility`, `buildRedactedHandoffText`, `buildTerminalHandoffPrompt`, `getAccountChainBridge`
- **Sobreposição:** fixed inset-0 z-60 (nokey), fundo bg-black/60; prende o Tab e fica por cima do tour (verificado no smoke). Redimensionável (max-w-md, max-h 100dvh − 2rem). A pergunta de agente (z 65) abre por cima dele e fica com o teclado.
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/canvas/components/modal-dialogs-keys.test.ts`, `src/features/canvas/services/terminal-handoff.test.ts`, `src/features/canvas/services/account-continuation.test.ts`, `src/features/canvas/terminal/terminal-buffer-reader.test.ts`, `src/features/shared/dialog/dialog-sizing.test.ts`, `scripts/canvas-smoke.cjs` → `checarElementosAbertosEmViewportsCriticos`, `scripts/canvas-smoke-onboarding.cjs` → `criarCenariosDoTutorial`, `src/features/canvas/components/HandoffDialog.test.tsx`, `scripts/canvas-smoke-dialogos.cjs` → `checarPassagemPontaAPonta`

| Estado | Quando |
| --- | --- |
| normal | Campos do agente de destino (AgentConfigFields com configuração própria e temporária), aviso de que o histórico vai inteiro e, vindo de detecção, o motivo e o horário. |
| error | Erro em texto: configuração inválida, "O terminal de origem não está mais disponível." ou a mensagem da exceção. |
| pending | busy: "Passando…" e Cancelar desabilitado. |
| disabled | accountSelectionIssue: o confirmar fica desabilitado com o motivo no title. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Fechar"` (button) | clique, Esc ou mousedown no fundo | closeHandoff: fecha sem criar nada; a configuração temporária é descartada. | Sem falha própria. | — |
| `Cancelar` (button) | clique | closeHandoff: mesmo efeito do Fechar. (desabilitado: busy) | Sem falha própria. | — |
| `onClick={() => void confirmar()}` (button) | clique | prepareForLaunch → buildOptions (sufixo " · continuação" sem nome próprio) → passResponsibility redige o histórico (buildRedactedHandoffText → account-chain:redact-transcript, o mesmo redactWrappedSecrets da cadeia, sobre o readTranscript com as quebras de largura juntadas ou a conversa do arquivo da sessão; o main emenda o segredo que a própria CLI partiu em várias linhas), monta buildTerminalHandoffPrompt e cria o bloco de continuação (createContinuationNode → PTY novo com handoffText); vindo de detecção, account-chain:record-manual; savePreferences e fecha. (desabilitado: busy, accountSelectionIssue ou lendo a conversa do arquivo da sessão) | Configuração inválida, origem ausente ou falha da redação (nada é enviado): erro em texto, diálogo aberto. Falha do record-manual é engolida de propósito (.catch). | — |

### Trocar de conta?

- **ID:** `account-switch-dialog` · **Dono:** `src/features/canvas/components/AccountSwitchDialog.tsx`
- **Persistência:** processo principal: propostas, recusas, tickets e registro de trocas da cadeia de contas; canvas salvo (dados do nó): chainSuccessorNodeId, accountMode e o bloco novo com chainOrigin
- **IPC:** `pty:read-conversation`, `account-chain:redact-transcript`, `account-chain:confirm`, `account-chain:decline`, `account-chain:set-session-mode`, `account-chain:check-login`, `account-chain:get-state`, `agent-usage:refresh`, `pty:spawn`
- **Depende de:** `useAccountContinuation`, `useAccountChain`, `useClockTick`, `account-switch-dialog (buildAccountSwitchDialogModel)`, `performContinuation`, `keyboard-focus (tabTrapTarget)`
- **Sobreposição:** fixed inset-0 z-60 (nokey), max-w-lg, não redimensiona; prende o Tab e devolve o foco a quem abriu. Viewport 375×667 coberto pela sessão C (C12). A pergunta de agente (z 65) fica por cima dele e com o teclado, mesmo que a troca abra depois.
- **Testes:** `src/features/shared/ipc/ipc-failures-2.test.ts`, `src/features/canvas/components/modal-dialogs-keys.test.ts`, `src/features/canvas/services/account-switch-dialog.test.ts`, `src/features/canvas/services/account-continuation.test.ts`, `src/features/canvas/terminal/terminal-session-store.test.ts`, `src/features/canvas/terminal/terminal-screen-state.test.ts`, `electron/services/account-chain-ipc-handlers.test.cjs`, `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia`, `src/features/canvas/components/AccountSwitchDialog.test.tsx`, `scripts/canvas-smoke-dialogos.cjs` → `checarSegundoHorario`, `scripts/canvas-smoke-dialogos.cjs` → `checarCancelarContinuacao`

| Estado | Quando |
| --- | --- |
| normal | Proposta aberta por "Ver opções": conta de origem com evidência, contas de destino (foco no rádio recomendado), custo, aviso de troca de provedor e o terminal antigo. |
| loading | transcript null: "Lendo o histórico e mascarando segredos…" e confirmar desabilitado. |
| empty | model.empty: nenhuma conta apta, com os motivos e Conferir login de novo, Configurar cadeia e Fechar. |
| error | binding.error, falha da redação do histórico, selectionLost e "Esta proposta já foi decidida em outro lugar ou expirou." em role="alert". |
| pending | busy: "Abrindo…", todos os botões desabilitados e o Esc não recusa (escapeDeclines). |
| disabled | Terminal antigo ainda ativo sem a caixa de ciência marcada: confirmar desabilitado. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Agora não"` (button) | clique | onLater: account-chain:decline (later), limpa a detecção da sessão e fecha; o foco vai ao bloco de origem. (desabilitado: busy) | A mensagem de erro do decline é descartada: o diálogo fecha antes da resposta. | `src/features/canvas/components/modal-dialogs-keys.test.ts` |
| `Conferir login de novo` (button) | clique | store.checkLogin das contas excluídas (até 5) → account-chain:check-login e account-chain:get-state; o diálogo atualiza pela proposta ao vivo. (desabilitado: só no estado vazio) | a falha do Conferir agora aparece na barra de status. | — |
| `Configurar cadeia` (button) | clique | Fecha sem devolver o foco e abre Limites e uso na aba "cadeia". (desabilitado: só no estado vazio) | Sem falha própria. | — |
| `onClick={binding.onClose}` (button) | clique | Fecha sem responder (estado vazio); o foco volta a quem abriu. (desabilitado: só no estado vazio) | Sem falha própria: a proposta continua aberta. | — |
| `Medir agora` (button) | clique | agent-usage:refresh e depois account-chain:get-state: a capacidade das opções é recalculada. (desabilitado: só com a estratégia most_capacity) | Falha da medição é engolida de propósito; a lista fica com a capacidade anterior. | — |
| `Ir para o terminal antigo` (button) | clique | focusNode(sourceNodeId): centraliza o bloco de origem por baixo do modal, que continua aberto. | Sem falha própria; o efeito só aparece depois de fechar o diálogo. | — |
| `data-felixo-cancel-auto-continue` (button) | clique | Só com o Claude programado para continuar sozinho (sourceAutoResumeAt): cancelClaudeAutoContinue manda um Esc ao terminal antigo, e só se o rodapé "Continuing automatically … · Esc to cancel" está na tela; depois confere pela tela ("Automatic continue cancelled") e diz o resultado em role="status". (desabilitado: aria-disabled enquanto confere e depois de cancelar, sem rodapé ou sem sessão) | Com texto digitado na caixa o Esc não cancela: o status manda cancelar no terminal, e o botão fica para outra tentativa. Sem o rodapé (o Claude já continuou) ou sem sessão, nada é escrito. | — |
| `Fixar este bloco na conta atual` (button) | clique | onPin: account-chain:set-session-mode (pinned); persist grava accountMode "pinned" no nó; a mensagem vai para a faixa do bloco; fecha e foca o bloco. (desabilitado: busy; só com conta própria na origem (canPin)) | Recusa ou main fora: mensagem na faixa do bloco (setBannerError). | — |
| `Não era limite` (button) | clique | onNotALimit: account-chain:decline (not-a-limit), limpa a detecção e fecha. (desabilitado: busy; só com failureClass "limit") | A mensagem de erro do decline é descartada. | — |
| `onClick={binding.onLater} disabled={binding.busy} className={BOTAO_SECUNDARIO}` (button) | clique ou Esc (fora do busy) | Botão de texto "Agora não": mesmo onLater do X, sem nenhum pty:spawn. (desabilitado: busy) | A mensagem de erro do decline é descartada. | `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia` |
| `model.confirmLabel` (button) | clique | performContinuation: account-chain:confirm devolve o ticket, cria o bloco novo na conta de destino com o histórico redigido e chainTicket (pty:spawn), marca o antigo com chainSuccessorNodeId e fecha; clique duplo dá um único spawn. Em outro provedor de agente nativo, leva a caixa "Yolo no bloco novo" (começa pela preferência "Agentes nascem com acesso total", decisão D4) para o buildContinuationLaunch; no mesmo provedor os argumentos se repetem e o diálogo só diz o modo do bloco antigo; no Openia, diz que ele pergunta no próprio menu. (desabilitado: busy, proposta encerrada em outro lugar, sem destino, histórico não redigido ou ciência pendente) | Erro do main em role="alert"; SOURCE_ACTIVE passa a exigir a caixa de ciência; proposta alterada vira override. | `scripts/canvas-smoke-contas.cjs` → `criarSessaoDaCadeia` |

| Lacuna | Risco | Task |
| --- | --- | --- |
| O estado sem conta apta ("Configurar cadeia", "Conferir login de novo") só tem teste de componente, sem check de smoke: o processo principal só abre diálogo de proposta com ao menos uma conta apta (sem destino o registro vira no_candidate, que não vira faixa com "Ver opções"). "Configurar cadeia" hoje abre Configurações → Contas e limites; a aba Cadeia do painel Limites e uso não existe mais. | baixo | `42291f95-497e-81b6-b811-f52c43831eb6` |
| Não bloqueantes de acessibilidade da interface da cadeia. | baixo | `3e991f95-497e-815c-845c-da8829970c0c` |
| O aviso de continuação automática do Claude no terminal antigo não oferece cancelar. | médio | `3e991f95-497e-812d-b877-e7bb0162a60f` |

### Clonar repositório (botão e diálogo)

- **ID:** `tool-clone-repository` · **Dono:** `src/features/canvas/components/CloneRepository.tsx`
- **Persistência:** projeto registrado no banco (projects:save); localStorage felixo:git:repos
- **IPC:** `git:clone-list-github`, `git:clone-known`, `git:clone-preview`, `git:clone`, `github-sessions:list`, `projects:pick-folder`, `projects:list`, `projects:save`
- **Depende de:** `repository-opening (adoptClonedRepository)`, `useI18n`
- **Sobreposição:** diálogo modal no top layer do navegador: acima de tudo, com o resto inerte; o Esc não passa ao painel atrás
- **Testes:** `src/features/canvas/components/CloneRepository.test.tsx`, `electron/services/git-clone-ipc-handlers.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | botão "Clonar repositório" no Source Control e em Projetos; o mesmo diálogo com conta (se houver mais de uma), busca, repositórios da conta e dos projetos conhecidos, campo do endereço, pasta de destino com o caminho final, Cancelar e Clonar |
| loading | lista da conta: "Carregando os repositórios da conta…"; durante o clone: "Clonando…" com tudo travado |
| empty | busca sem resultado: "Nenhum repositório encontrado. Cole o endereço abaixo." |
| error | gh ausente ou recusa da lista em aviso; endereço, destino ocupado e falha do git em vermelho |
| disabled | Clonar sem endereço aceito ou sem pasta; durante o clone, Fechar, Cancelar, Esc e os campos |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => setOpen(true)}` (button) | clique | abre o diálogo com o foco na busca | sem falha própria (estado local) | — |
| `aria-label={t('clonar.fechar')}` (button) | clique | fecha sem clonar (desabilitado: durante o clone) | sem falha própria | — |
| `onClick={() => void pickFolder()}` (button) | clique | projects:pick-folder; git:clone-preview mostra o caminho que será criado (desabilitado: durante o clone) | destino que já existe com conteúdo: recusa em vermelho e Clonar fica travado | — |
| `className={SECONDARY}` (button) | clique | fecha sem clonar (desabilitado: durante o clone) | sem falha própria | — |
| `type="submit"` (button) | clique | git:clone na conta escolhida; depois registra o projeto (projects:save), abre o Source Control nele e fecha o diálogo (desabilitado: sem endereço aceito, sem pasta ou durante o clone) | recusa do git em vermelho, sem segredo, e o diálogo continua aberto; falha ao registrar aparece na barra de status | — |

### Configurações (diálogo: lateral de tópicos e busca)

- **ID:** `settings-dialogo` · **Dono:** `src/features/settings/SettingsDialog.tsx`
- **Persistência:** não grava nada: cada seção persiste por conta própria
- **IPC:** `app:relaunch`, `graphics:get-config`, `graphics:set-mode`, `graphics:dismiss-recommendation`
- **Depende de:** `TOPIC_VIEWS`, `searchSettings`, `listSettingsTopics`, `tabTrapTarget`
- **Sobreposição:** Diálogo modal (z-60) por cima do app inteiro, montado no App (SettingsDialogHost); o conteúdo do tópico rola por dentro; no tópico Desempenho a Renderização fica escondida, mas montada, atrás de "Mostrar opções avançadas"
- **Testes:** `electron/services/app-relaunch-ipc-handlers.test.cjs`, `scripts/canvas-smoke-paineis.cjs` → `checarTemaEPadraoDeQualidade`, `scripts/canvas-smoke-paineis.cjs` → `checarConfiguracoes`, `src/features/settings/SettingsDialog.test.tsx`, `scripts/canvas-smoke-paineis.cjs` → `checarConfiguracoesNaoRecarregam`, `src/features/settings/settings-registry.test.ts`, `src/features/shared/accessibility/reduced-motion-preference.test.ts`, `scripts/hardware-check.cjs` → `openGpuOption`, `src/features/settings/topicos/Desempenho.test.tsx`, `src/features/shared/graphics/GraphicsRecoverySection.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Lateral de tópicos (os de topicos/index.ts; sem pedido, abre no primeiro, Geral), busca no topo e o conteúdo do tópico; tópico visitado fica montado e escondido, para não perder texto em edição |
| loading | "Carregando configurações…" enquanto o tópico lazy não chega |
| empty | "Nenhuma configuração encontrada. Tente outra palavra." |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `setActiveTopic(id)` (button) | clique | mostra o tópico escolhido e limpa a busca | só estado local; não há chamada que falhe | — |
| `t('config.fechar')` (button) | clique | fecha o diálogo (Esc também) e devolve o foco a quem abriu | só estado local; não há chamada que falhe | — |
| `onPick(entry)` (button) | clique | resultado da busca: vai ao tópico, abre a aba ou o bloco avançado que esconde a seção e leva o foco até ela | seção que não aparece em 60 quadros é ignorada sem erro | — |

### Geral (Configurações)

- **ID:** `settings-geral` · **Dono:** `src/features/settings/topicos/Geral.tsx`
- **Persistência:** processo principal: settings do SQLite app.closeBehavior, app.onboardingAutoOpen, app.autoDownloadUpdates, app.continueAgentsAfterUpdate e app.cliAutoInstall; seções embutidas (Iniciar com o sistema, Idioma) persistem por conta própria (item de login do sistema; localStorage felixo-ai-core.locale)
- **IPC:** `app:get-close-behavior`, `app:set-close-behavior`, `onboarding:get-auto-open`, `onboarding:set-auto-open`, `updates:get-status`, `updates:check`, `updates:download`, `updates:set-auto-download`, `agents-after-update:get`, `agents-after-update:set`, `clis:get-auto-install`, `clis:set-auto-install`, `app:get-version`, `app:relaunch`
- **Depende de:** `window.felixo.closeBehavior`, `window.felixo.onboarding`, `window.felixo.updates`, `window.felixo.cliSetup`, `useUpdateStatus`, `useAppVersion`, `onboardingStore`, `closeSettings`, `resultadoDeIpc`, `FelixoSelect`, `FelixoToggle`, `RelaunchButton`, `AutoStartSection`, `LanguageField`
- **Sobreposição:** Tópico dentro do diálogo Configurações (z-60), sem camada própria; os seletores abrem popover próprio do FelixoSelect; o tutorial abre por cima do canvas só depois de o diálogo fechar
- **Testes:** `src/features/settings/topicos/topicos.test.tsx`, `electron/core/close-behavior.test.cjs`, `electron/windows/tray-controller.test.cjs`, `electron/services/auto-updater.test.cjs`, `electron/services/onboarding-ipc-handlers.test.cjs`, `src/features/updates/update-presentation.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Iniciar com o sistema, Ao fechar a janela, Idioma, Abrir o tutorial no primeiro uso, Redefinir tutoriais, Atualizações (versão, última verificação, estado) e Instalar e atualizar as CLIs sozinho (desligada, um aviso diz o que deixa de funcionar), cada uma com o selo "quando vale" do registro; "Mostrar opções avançadas" (botão com aria-expanded, fechado; o bloco fica montado e escondido) esconde Baixar atualizações automaticamente |
| loading | Ao fechar a janela mostra "Carregando…" e o tutorial/atualizações ficam sem a chave até o processo principal responder |
| error | role=alert com a mensagem do processo principal quando uma escolha não grava; a escolha mostrada continua a que vale |
| pending | Redefinir tutoriais mostra a confirmação na própria tela (role=group); depois de mudar o tutorial automático aparece o "Reiniciar agora" (vale na próxima abertura) |
| disabled | Verificar agora desabilitado enquanto verifica ou baixa, no app de desenvolvimento (updater desligado) e sem a ponte; Baixar atualizações automaticamente desabilitado até o primeiro status chegar |
| denied | Sem bandeja (macOS, desenvolvimento) Ao fechar a janela só explica que o X sempre encerra o app |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={t('config.fechar.titulo')}` (select) | clique | closeBehavior.set grava no processo principal (SQLite app.closeBehavior) "tray" ou "quit" ao mudar; vale já no próximo X: na bandeja o TrayController esconde a janela e os agentes seguem, em "quit" o X cai na guarda de fechamento (pergunta antes se houver terminal vivo) e o texto dela deixa de falar em bandeja | Valor desconhecido é recusado ({ ok: false }); com falha de IPC ou do banco a mensagem aparece em role=alert e a escolha mostrada não muda | — |
| `label={t('config.tutorial.titulo')}` (toggle) | clique | onboarding.setAutoOpen grava app.onboardingAutoOpen (SQLite) ao mudar; o onboarding:read passa a devolver autoOpen: false (reason "preferencia") e a store não abre o tutorial nem os avisos de novidade sozinha; vale a partir da próxima abertura do app, então aparece o "Reiniciar agora" | Não booleano é recusado; com falha a mensagem aparece em role=alert e a chave não muda | — |
| `onClick={() => setConfirming(true)}` (button) | clique | Redefinir tutoriais: abre a confirmação na própria tela, sem window.confirm | sem falha própria | — |
| `onClick={confirm}` (button) | clique | Redefinir e abrir: closeSettings() fecha o diálogo e, no quadro seguinte, onboardingStore.reset() grava REDEFINIR e abre o tutorial inicial por cima do canvas | Sem persistência (sem ponte do tutorial) o reset vale só na sessão, como na Ajuda | — |
| `onClick={cancel}` (button) | clique | Cancelar: fecha a confirmação sem redefinir nada | sem falha própria | — |
| `onClick={check}` (button) | clique | Verificar agora: updates.check → updates:check → autoUpdater.checkForUpdates; o status volta por updates:status (a linha "Última verificação" só muda quando a checagem chega ao servidor) (desabilitado: Verificando, baixando, updater desligado (app de desenvolvimento) ou sem a ponte) | Falha vira o toast de ação com a mensagem e o status "error" do updater | — |
| `onClick={() => void download()}` (button) | clique | Baixar agora: updates.download → updates:download → autoUpdater.downloadUpdate; só aparece com uma versão encontrada e "baixar automaticamente" desligado | Sem versão encontrada o processo principal recusa; com erro de rede o status vira "error" e a mensagem aparece em role=alert | — |
| `label={t('config.atualizacoes.continuar')}` (toggle) | clique | agentsAfterUpdate.set grava app.continueAgentsAfterUpdate (SQLite); ligada, a primeira abertura de uma versão nova retoma os agentes, sobe o Claude com o Remote Control e manda quem trabalhava continuar; desligada, o aviso Workflow interrompido espera o clique (desabilitado: Antes de ler a opção ou sem a ponte) | Não booleano é recusado; com falha de IPC ou do banco a mensagem aparece em role=alert e a chave não muda | `src/features/settings/topicos/topicos.test.tsx` |
| `label={t('config.atualizacoes.automatico')}` (toggle) | clique | updates.setAutoDownload grava app.autoDownloadUpdates (SQLite) e muda autoUpdater.autoDownload na hora; desligado, a versão encontrada espera o Baixar agora e o aviso manda para Configurações → Geral (desabilitado: Antes do primeiro status do updater ou sem a ponte) | Não booleano é recusado; com falha a mensagem aparece em role=alert e a chave segue o status do updater | — |
| `label={t('config.clis.titulo')}` (toggle) | clique | cliSetup.setAutoInstall grava app.cliAutoInstall (SQLite); desligada, a rodada de abertura, a nova tentativa e o reparo antes de abrir um terminal não acontecem (o que já está rodando termina; Tentar de novo e Instalar continuam); ligada, uma rodada começa na hora | Não booleano é recusado; com falha de IPC ou do banco a mensagem aparece em role=alert e a chave não muda; sem conseguir ler (ou sem a ponte) a chave não é desenhada | — |

### Aparência (Configurações)

- **ID:** `settings-aparencia` · **Dono:** `src/features/settings/topicos/Aparencia.tsx`
- **Persistência:** localStorage felixo-ai-core.estilo (colorido, preto-e-branco, discreto ou classico; ausente ou desconhecido vale colorido); localStorage felixo-ai-core.theme (fonte única: dark, light, high_contrast, system ou tema:<nome>/<autor> de um importado); processo principal: settings do SQLite app.theme (espelho para o fundo da janela; não é lido como escolha, só recupera um localStorage vazio); processo principal: settings do SQLite window.zoomLevel (zoom da janela, reaplicado a cada carga; sem gravar, vale só até fechar o app)
- **IPC:** `settings:set-theme`, `settings:get-theme`, `window-zoom:apply`
- **Depende de:** `useAppTheme`, `ThemeProvider`, `FelixoSelect`, `THEME_OPTIONS`, `EstiloField`, `escolherEstiloVisual`
- **Sobreposição:** Tópico dentro do diálogo Configurações (z-60), sem camada própria; o menu do FelixoSelect abre em portal z-1000
- **Testes:** `src/features/shared/theme/estilo-visual.test.ts`, `src/features/shared/theme/theme-storage.test.ts`, `src/features/shared/theme/ThemeProvider.test.tsx`, `src/features/settings/topicos/topicos.test.tsx`, `electron/core/window-background.test.cjs`, `electron/services/window-zoom-shortcuts.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Primeiro o Estilo (Colorido, Preto e branco, Discreto, Clássico): um cartão por estilo, com miniatura no claro ou escuro ligado agora, rádio e uma linha de resumo; escolher grava localStorage felixo-ai-core.estilo e troca o data-visual do <html> na hora, sem recarregar e sem mexer no tema. Depois o Tema: um cartão por tema (Sistema, Escuro, Claro, Alto contraste), com miniatura e rádio, e o selo "Vale agora"; em Sistema uma linha role=status diz o tema que o sistema pede agora. Escolher um tema: useAppTheme.setTheme grava localStorage felixo-ai-core.theme (a única fonte da escolha) e o ThemeProvider aplica data-theme na hora: "Sistema" resolve por prefers-color-scheme e acompanha a mudança do sistema sem recarregar; o processo principal recebe o espelho (settings:set-theme → SQLite app.theme) só para pintar o fundo da janela e devolvê-lo se o localStorage chegar vazio (settings:get-theme); o script do <head> do index.html aplica o tema salvo (inclusive "Sistema") antes do React montar. No Claro, a tela do terminal (gaveta, prévia do bloco e painel do chat) e o desenho continuam escuros por .felixo-paleta-escura. Sem localStorage a escolha vale só para a sessão (theme-storage engole o erro de propósito) e o boot segue no escuro; valor desconhecido nunca é aplicado. Os temas importados entram na mesma lista (elemento settings-temas-importados). Zoom da interface: diminuir, porcentagem atual (role=status), aumentar e voltar a 100%, com o mesmo passo e os mesmos limites do atalho; o processo principal aplica e grava, e a porcentagem acompanha também o atalho e o menu Exibir |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `openSettings('desempenho', 'modo-performance')` (button) | clique | Leva ao Modo Performance, no tópico Desempenho. | sem falha própria | — |
| `aria-label={t('aparencia.zoomDiminuir')}` (button) | clique | Diminui o zoom da janela em um passo e grava. | No limite de baixo (58%) o valor não muda | — |
| `aria-label={t('aparencia.zoomAumentar')}` (button) | clique | Aumenta o zoom da janela em um passo e grava. | No limite de cima (173%) o valor não muda | — |
| `onClick={() => apply('reset')}` (button) | clique | Volta o zoom a 100% e grava. | sem falha própria | — |

### Temas importados (Configurações → Aparência → Tema)

- **ID:** `settings-temas-importados` · **Dono:** `src/features/settings/topicos/TemasImportados.tsx`
- **Persistência:** localStorage felixo-ai-core.temas (lista dos temas importados, conferida de novo a cada abertura); localStorage felixo-ai-core.theme (tema:<nome>/<autor> quando um deles está em uso); processo principal: settings do SQLite app.customThemes (espelho da lista: pinta o fundo da janela e recupera um localStorage vazio)
- **IPC:** `settings:set-custom-themes`, `settings:get-custom-themes`, `settings:reset-theme`, `files:save-text`
- **Depende de:** `useAppTheme`, `ThemeProvider`, `temas-importados`, `tema-arquivo`, `tema-cores`
- **Sobreposição:** Dentro do tópico Aparência das Configurações (z-60), sem camada própria. Tema ilegível: o menu Exibir → "Voltar ao tema padrão" (desenhado pelo sistema) e Ctrl+Alt+Shift+T voltam ao Escuro de qualquer janela
- **Testes:** `src/features/settings/topicos/TemasImportados.test.tsx`, `src/features/shared/theme/tema-arquivo.test.ts`, `src/features/shared/theme/tema-cores.test.ts`, `src/features/shared/theme/temas-importados.test.tsx`, `src/features/canvas/terminal/terminal-tema.test.ts`, `electron/windows/default-theme.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Embaixo dos cartões de tema: "Importar tema…" (label com input file .json), "Exportar tema atual", os dois exemplos prontos (Maré e Papel) e a linha que ensina a sair de um tema ilegível, com o link do guia. Escolher um arquivo ou um exemplo abre a prévia, sem mudar nada: uma amostra do app e do terminal nas cores do tema, os pares abaixo de 4,5:1 com os nomes das chaves e o que do arquivo ficou de fora. "Usar este tema" guarda, aplica na hora (folha <style id="felixo-tema"> e data-tema-proprio no <html>, por cima dos quatro estilos) e repinta os terminais abertos e as janelas soltas. O tema importado vira um cartão na lista de temas, com o botão de remover |
| empty | Sem tema importado só os quatro do app aparecem na lista |
| error | Arquivo que passa de 16 KB, não é JSON, não é tema do Felixo, é de outra versão, está sem nome ou sem base, ou não traz cor nenhuma: role=alert com o motivo, e nada muda. Chave desconhecida e cor que não é #rrggbb são ignoradas com aviso |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `t('aparencia.temas.exportar')` (button) | clique | files:save-text grava o tema em uso como arquivo completo (<nome>.felixo-theme.json); com um tema do app, um modelo com as cores de fábrica dele | Falha ao gravar: role=alert com o motivo; cancelar o diálogo não muda nada | `src/features/settings/topicos/TemasImportados.test.tsx` |
| `EXEMPLOS.map((exemplo)` (button) | clique | Abre a prévia do exemplo, como se o arquivo tivesse sido importado | sem falha própria | `src/features/settings/topicos/TemasImportados.test.tsx` |
| `t('aparencia.temas.usar')` (button) | clique | Guarda o tema (o mesmo nome e autor é atualizado) e passa a usá-lo; o foco volta para "Importar tema…" | Com 50 temas guardados, pede para remover um | `src/features/settings/topicos/TemasImportados.test.tsx` |
| `t('aparencia.temas.cancelar')` (button) | clique | Fecha a prévia sem guardar nada | sem falha própria | `src/features/settings/topicos/TemasImportados.test.tsx` |
| `t('aparencia.temas.remover', { nome: tema.name })` (button) | clique | Pede confirmação e tira o tema da lista; se era o que estava em uso, o app volta ao Escuro | sem falha própria | `src/features/settings/topicos/TemasImportados.test.tsx` |

### Abrir preset de agente

- **ID:** `preset-launch-dialog` · **Dono:** `src/features/canvas/components/PresetLaunchDialog.tsx`
- **Persistência:** nenhuma: as respostas só vão para o agente criado
- **IPC:** `agent-tools:check`, `automations:list`, `canvas-file:resolve`
- **Depende de:** `usePresetLaunch`, `preset-launch (preparePresetLaunch)`, `FelixoSelect`, `keyboard-focus (tabTrapTarget)`
- **Sobreposição:** Modal fixed inset-0 z-60 (max-w-md, rola por dentro); clique no fundo não fecha, para não perder o texto digitado
- **Testes:** `src/features/canvas/services/preset-launch.test.ts`, `electron/core/agent-tools-catalog.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Um campo por entrada do preset (texto, linha, escolha ou bloco do canvas), com os valores iniciais; sem entradas, confere as ferramentas e fecha sozinho |
| error | role=alert: entrada obrigatória vazia, ferramenta ausente com o jeito de instalar, perfil de execução sem suporte ou catálogo de prompts ilegível; nada é criado |
| pending | "Conferindo e abrindo…" (role=status) e "Abrir agente" desabilitado |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={t('blocos.presetAbrir.fechar')}` (button) | clique ou Esc | Desiste: nenhum bloco é criado, mesmo com a conferência em andamento | sem falha própria | — |
| `options={[{ value: '', label: input.type` (select) | clique | Valor das entradas de escolha e de bloco do canvas; o bloco vira referência com o caminho do arquivo ou tipo e id | Bloco que sumiu vira entrada vazia; se for obrigatória, o diálogo pede de novo | — |
| `t('blocos.cancelar')` (button) | clique | Mesmo efeito do Fechar | sem falha própria | — |
| `'blocos.tentarDeNovo'` (button) | clique | preparePresetLaunch confere perfil, entradas e ferramentas, resolve os prompts do catálogo e devolve o que o canvas usa para criar o bloco (desabilitado: durante a conferência) | A mensagem aparece no diálogo, que continua aberto | — |

### Abrir preset: database do Notion

- **ID:** `preset-launch-notion-database` · **Dono:** `src/features/canvas/components/NotionDatabaseField.tsx`
- **Persistência:** nenhuma: a escolha vai só para o agente criado
- **IPC:** `notion:connections:list`, `notion:databases:list`
- **Depende de:** `preset-launch (encodeNotionChoice, describeNotionDatabase)`, `notion-tasks-selection (keepIfListed)`, `FelixoSelect`
- **Sobreposição:** Dentro do diálogo de abertura do preset (max-w-md)
- **Testes:** `src/features/canvas/services/preset-launch.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Duas listas, conexão do app (só com token) e database dela, como no bloco Tarefas Notion; a escolha gravada vale se ainda existe, senão a primeira |
| loading | "Carregando do Notion…" enquanto as listas não chegam |
| empty | Sem conexão com token: role=alert manda configurar no painel Tarefas Notion; conexão sem database compartilhado avisa em vermelho |
| error | Mensagem do Notion ao listar conexões ou databases |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `blocos.notion.rotuloConexao` (select) | clique | Troca a conexão e limpa o database até a lista nova chegar | Lista que falha mostra a mensagem do Notion | — |
| `blocos.notion.rotuloDatabase` (select) | clique | Escolhe o database; o agente recebe o database_id e a conexão vira NOTION_TOKEN só no terminal dele (desabilitado: sem lista de databases) | Sem database, a entrada fica vazia e a abertura pede de novo | — |

### Manter os agentes vivos quando o app atualiza ou trava (Configurações, tópico Agentes, opções avançadas)

- **ID:** `settings-agentes-sempre-vivos` · **Dono:** `src/features/settings/KeepAgentsAliveField.tsx`
- **Persistência:** processo principal: settings do SQLite app.keepAgentsAlive; a cópia em userData/pty-host
- **IPC:** `pty-host:status`, `pty-host:set-enabled`
- **Depende de:** `window.felixo.ptyHost`, `SettingsHeader`, `FelixoToggle`, `resultadoDeIpc`
- **Sobreposição:** Seção dentro do diálogo Configurações (z-60), tópico Agentes, sem camada própria
- **Testes:** `src/features/settings/KeepAgentsAliveField.test.tsx`, `electron/services/pty-host-keeper.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Chave desligada por padrão, com a explicação, o tamanho da cópia que o app faz ao ligar e o selo "Vale em terminais novos" |
| error | role=alert com o motivo (falta de espaço, arquivo bloqueado) e a chave como estava |
| pending | Enquanto copia, "Preparando…" e depois "Copiando os arquivos… N%" (role=status), com a chave travada; também na abertura do app quando a cópia é de uma versão nova |
| disabled | Sem a ponte do app, ou antes de o processo principal responder, a chave fica desabilitada |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `label={title}` (toggle) | clique | ptyHost.setEnabled grava app.keepAgentsAlive. Ligar copia o runtime e o node-pty para a pasta de dados e sobe o serviço de terminais, onde nascem os terminais abertos depois; desligar apaga a cópia (com agente ainda no serviço, quando o app sair ou na próxima abertura) (desabilitado: Copiando, sem a ponte ou antes da primeira resposta) | Falha na cópia ou ao abrir o serviço mantém a chave desligada e mostra o motivo; os terminais seguem nascendo no próprio app | — |

### Alças de redimensionar dos modais

- **ID:** `modal-alcas-redimensionar` · **Dono:** `src/features/shared/dialog/DialogResizeHandles.tsx`
- **Persistência:** localStorage felixo:dialog-size:<id> (no canvas, felixo:dialog-size:handoff)
- **IPC:** nenhum
- **Depende de:** `useResizableDialog`, `readDialogSize`, `writeDialogSize`, `clearDialogSize`, `clampDialogSize`, `resizeCentered`, `swallowNextClick`
- **Sobreposição:** absolute z 10 dentro da moldura do modal (z 60): borda direita (w-2, top-6 bottom-6), inferior (h-2, left-6 right-6) e canto (20 px). swallowNextClick engole o clique de soltar fora da moldura, que fecharia o modal.
- **Testes:** `src/features/canvas/components/block-load-failures.test.ts`, `src/features/shared/dialog/dialog-sizing.test.ts`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarAlcasDoDialogoSobBotoes`, `src/features/shared/dialog/DialogResizeHandles.test.ts`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarAlcasComMouseESetas`, `scripts/canvas-smoke-redimensionaveis.cjs` → `medirDialogosRedimensionaveis`

| Estado | Quando |
| --- | --- |
| normal | Sem ajuste salvo: nenhum estilo inline, o modal segue o tamanho da classe. No canvas, só o HandoffDialog (id "handoff") usa as alças, e o Tab passa por elas. |
| error | Valor salvo inválido ou storage que lança nos métodos: tratado como "nunca ajustado". |
| pending | Arrastando (resizing): cursor do body ew/ns/nwse-resize e user-select none; a borda acompanha o ponteiro (dx vira 2·dx). |
| success | Ajustado: tamanho fixo em felixo:dialog-size:<id>, sempre dentro de [320×240, janela − 16 px] e reajustado quando a janela encolhe. Setas mudam 24 px; Home, Enter ou duplo clique voltam ao original. |

Sem controle próprio: as ações vêm de outros elementos.

## Overlays e avisos

### Mini Map em janela própria

- **ID:** `mini-map-em-janela` · **Dono:** `src/features/canvas/components/MiniMapaDestacavel.tsx`
- **Persistência:** localStorage felixo.canvas.superficies-destacadas
- **IPC:** `aux-window:set-on-top`
- **Depende de:** `MiniMap do React Flow`, `SuperficieDestacavel`
- **Sobreposição:** Usa a mesma classe do mapa para acompanhar o recuo e sumir junto com ele
- **Testes:** `src/features/shared/janelas/superficies.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Mapa no canto do canvas com o botão de janela no alto dele; destacado, o mapa ocupa a janela e navega o canvas principal |
| empty | Sem espaço no canvas e sem janela, o mapa não é desenhado |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={t('blocos.minimapa.abrir')}` (button) | clique | Leva o Mini Map para uma janela própria | Janela recusada pelo sistema: o conteúdo volta e a barra de status avisa | — |

### Aviso de pergunta na janela do terminal

- **ID:** `aviso-de-pergunta-na-janela` · **Dono:** `src/features/canvas/components/AvisoDePergunta.tsx`
- **Persistência:** nenhuma
- **IPC:** `aux-window:show-main`
- **Depende de:** `canvas.listQuestions / onQuestions`, `same-folder`
- **Sobreposição:** Entre a barra da janela e o xterm
- **Testes:** `src/features/canvas/services/same-folder.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Faixa na janela do terminal quando há pergunta pendente vinda da pasta dele |
| empty | Sem pergunta pendente daquela pasta, nada é desenhado |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `t('blocos.pergunta.responder')` (button) | clique | Mostra e foca a janela principal, onde está o diálogo da pergunta | sem falha própria | — |

### Menu de cor da moldura (clique direito no bloco)

- **ID:** `menu-cor-da-moldura` · **Dono:** `src/features/canvas/components/NodeColorMenu.tsx`
- **Persistência:** canvas salvo (data.frameColor do bloco)
- **IPC:** `canvas:save`
- **Depende de:** `readFrameColor / FRAME_COLORS / FRAME_COLOR_SWATCHES (frame-colors)`, `renderNodeMenu e updateNodeData (CanvasView), na principal e nas telas extras (CanvasScreens)`, `frameClassName (orderedNodes)`
- **Sobreposição:** fixed z-50 (mesmo nível de toasts e overlay isBusy): acima de topbar/statusbar (18), dock e painéis (20/30) e sidebar (26); abaixo do anel e do card do tutorial (54/55), dos diálogos (60), do menu de perfil (70) e dos FelixoSelect (1000).
- **Testes:** `src/features/canvas/components/focus-keyboard-a11y.test.ts`, `scripts/canvas-smoke-teclado.cjs` → `checarTecladoDoMenuDeCor`, `src/features/canvas/components/frame-colors.test.ts`, `scripts/canvas-smoke.cjs` → `checarElementosAbertosEmViewportsCriticos`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarMenuDeCorDentroDaJanela`, `scripts/canvas-smoke.cjs` → `checarCorDaMoldura`, `scripts/canvas-smoke-moldura.cjs` → `checarBordaDeNotificacao`

| Estado | Quando |
| --- | --- |
| normal | role="menu" "Cor da moldura" aberto no ponto do clique direito (perto da borda, recua até caber na janela), com 6 cores em role="menuitemradio" e ✓ na cor ativa. |
| disabled | "Sem cor" quando o bloco não tem cor. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={onOpenWindow}` (button) | clique | Abrir em janela: terminal, nota, arquivo ou Página Web (esta pergunta antes); já aberta, traz a janela para a frente. A dica mostra Ctrl/⌘+Shift+O | Janela recusada pelo sistema: o conteúdo volta e a barra de status avisa | — |
| `t('blocos.menuBloco.abrirJanela')` (role) | clique | O mesmo item exposto como menuitem (contado à parte pelo padrão role="menuitem") | Sem falha própria além da do botão | — |
| `onClick={onMoveToScreen}` (button) | clique | Mover para a próxima tela: o bloco vai para o centro da vista da janela seguinte (principal → tela 2 → …); a posição é gravada como a de qualquer arrasto. A dica mostra Ctrl+Alt+M (⌘⌥M no macOS), que leva a seleção. (desabilitado: só aparece com outra tela do canvas aberta) | Sem outra tela aberta o item nem aparece; bloco dentro de grupo não anda sozinho (aviso na barra de status). | — |
| `t('blocos.menuBloco.moverTela')` (role) | clique | O mesmo item exposto como menuitem (contado à parte pelo padrão role="menuitem") (desabilitado: só aparece com outra tela do canvas aberta) | Sem falha própria além da do botão | — |
| `onClick={onUngroup}` (button) | clique | Tirar do grupo: o bloco perde parentId e extent e fica no mesmo ponto da tela (detachFromGroup converte a posição relativa em absoluta) → canvas:save; o terminal segue no mesmo processo. (desabilitado: só aparece em bloco de dentro de um grupo, com o canvas destravado) | Falha de canvas:save aparece na barra de status (o bloco volta ao grupo no próximo início). | `scripts/canvas-smoke.cjs` → `checarTirarDoGrupo` |
| `t('blocos.menuBloco.tirarGrupo')` (role) | clique | O mesmo item exposto como menuitem (contado à parte pelo padrão role="menuitem") (desabilitado: só aparece em bloco de dentro de um grupo, com o canvas destravado) | Sem falha própria além da do botão | `scripts/canvas-smoke.cjs` → `checarTirarDoGrupo` |
| `onClick={() => onSelect(color)}` (button) | clique | Uma por cor: updateNodeData(nodeId, { frameColor }) → canvas:save; o wrapper do bloco ganha felixo-frame felixo-frame-<cor> e a borda muda; o menu fecha. | Falha de canvas:save só no console (a cor some no próximo início). | `scripts/canvas-smoke.cjs` → `checarCorDaMoldura` |
| `onClick={() => onSelect(undefined)}` (button) | clique | "Sem cor": grava frameColor indefinido, a classe de moldura sai e o menu fecha. (desabilitado: Sem cor ativa.) | Falha de canvas:save só no console. | `scripts/canvas-smoke.cjs` → `checarCorDaMoldura` |
| `role="menuitem"` (role) | clique | O mesmo "Sem cor" exposto como item de menu (contado à parte pelo padrão role="menuitem"): mesmo efeito do botão. (desabilitado: Sem cor ativa.) | Sem falha própria além da do botão. | `scripts/canvas-smoke.cjs` → `checarCorDaMoldura` |

### Menu de perfil do navegador (Página Web)

- **ID:** `menu-perfil-do-navegador` · **Dono:** `src/features/canvas/components/WebviewProfileMenu.tsx`
- **Persistência:** processo principal: SQLite webview_profiles (id, nome, cor) e a partição persist:… de cada perfil; processo principal: SQLite webview_site_permissions (perfil, origem, permissão, decisão), apagada junto com o perfil; canvas salvo (data.profileId do bloco)
- **IPC:** `webview-profiles:list`, `webview-profiles:save`, `webview-profiles:delete`, `canvas:save`, `webview-permissions:list`, `webview-permissions:revoke`
- **Depende de:** `useWebviewProfiles (webviewProfilesStore, useSyncExternalStore)`, `useWebviewSitePermissions / groupSitePermissions (webview-site-permissions)`, `describeWebviewProfile / isCustomProfileId (webview-profile)`, `FRAME_COLOR_SWATCHES`, `createPortal`, `useDismissOnOutside`, `useStoreApi (transform do React Flow) / useSuperficie`
- **Sobreposição:** Portal fixed z-70, w-52, clampado à largura da janela (left ≥ 8): acima de menu de cor (50), anel/card do tutorial (54/55) e diálogos (60); abaixo só dos FelixoSelect (1000). Não reposiciona: fecha quando o canvas se move.
- **Testes:** `src/features/shared/ipc/ipc-failures-2.test.ts`, `src/features/canvas/services/webview-site-permissions.test.ts`, `electron/services/webview-site-permissions.test.cjs`, `src/features/canvas/services/webview-profile.test.ts`, `src/features/canvas/services/webview-profiles-store.test.ts`, `electron/services/webview-profiles-ipc-handlers.test.cjs`, `electron/services/storage/webview-profiles-repository.test.cjs`, `scripts/canvas-smoke.cjs` → `checarPerfilDoNavegador`, `scripts/canvas-smoke.cjs` → `checarRevogarPermissaoDoSite`, `electron/services/webview-profile-partition.test.cjs`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarMenuDoPerfilAcompanhaOZoom`, `src/features/canvas/components/WebviewProfileMenu.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Botão no cabeçalho com o nome (e a cor) do perfil; aberto, lista Padrão + perfis próprios com ✓ no ativo e campo "Novo perfil…". |
| loading | Perfil próprio antes da lista chegar: "Perfil…". |
| empty | Sem perfis próprios: só "Padrão". |
| error | role="alert" com o motivo (nome vazio, longo, duplicado ou "Padrão"; falha ao salvar ou excluir). |
| disabled | "Criar perfil" com o nome vazio. |
| denied | Perfil excluído ainda gravado no bloco: "Perfil removido" e o bloco fica sem sessão até escolher outro. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-haspopup="menu"` (button) | clique | Abre/fecha o menu em portal (body da janela onde o bloco está), posicionado sob o botão e contido na largura da janela; fecham Esc, clique fora (bloco do canvas incluído), sair da janela (blur) e mover o canvas (zoom, pan, enquadrar). | Sem falha própria. | `scripts/canvas-smoke.cjs` → `checarPerfilDoNavegador` |
| `onChange(item.id)` (button) | clique | Um por perfil (role="menuitemradio"): grava data.profileId no bloco (canvas:save); a partição muda e o webview é recriado na mesma página com os logins do outro perfil; o menu fecha. | Falha de canvas:save só no console; o guest recriado ainda não tem dom-ready e Voltar/Recarregar podem lançar (ver bloco Página Web). | `scripts/canvas-smoke.cjs` → `checarPerfilDoNavegador` |
| `blocos.perfil.excluirNome` (button) | clique | Um por perfil próprio: confirm e webview-profiles:delete (o processo principal apaga cookies e logins da partição e tira o perfil); some da lista em todos os blocos. (desabilitado: Não existe no Padrão.) | role="alert" com a mensagem; cancelar o confirm não faz nada; blocos que usavam o perfil passam a "Perfil removido". | `scripts/canvas-smoke.cjs` → `checarPerfilDoNavegador` |
| `aria-label={t('blocos.perfil.criar')}` (button) | clique | Valida o nome (validateWebviewProfileName), grava em webview-profiles:save, aplica o perfil novo ao bloco e fecha o menu (Enter no campo faz o mesmo). (desabilitado: Nome vazio.) | role="alert" com o motivo da recusa ou "Não foi possível criar o perfil.". | `scripts/canvas-smoke.cjs` → `checarPerfilDoNavegador` |
| `'blocos.perfil.revogar'` (button) | clique | Um por site com permissão respondida neste perfil ("Permissões dos sites neste perfil", com o que cada um pode e não pode): webview-permissions:revoke do site inteiro; o site volta a perguntar. (desabilitado: A seção só aparece com alguma permissão respondida no perfil.) | role="alert" com a mensagem da recusa; a lista se atualiza pelo aviso webview-permissions:changed. | `scripts/canvas-smoke.cjs` → `checarRevogarPermissaoDoSite` |

### Painel de revisões produtor × checador

- **ID:** `revisoes-de-agentes` · **Dono:** `src/features/canvas/components/AgentReviewsPanel.tsx`
- **Persistência:** userData/agent-reviews/<id>/review.json (main); no renderer, nada
- **IPC:** `canvas:list-reviews`, `canvas:release-review`, `canvas:agent-reviews`
- **Depende de:** `useAgentReviews`, `agent-review-store (emAberto, liberarNovaRodada)`, `ApprovalPanel (camada flutuante onde a pílula é empilhada)`, `window.felixo.canvas`
- **Sobreposição:** Empilhado acima das aprovações pendentes, na mesma camada (fixed top-14, z 40, na área livre do canvas).
- **Testes:** `src/features/canvas/components/AgentReviewsPanel.test.tsx`, `electron/services/agent-review-ipc-handlers.test.cjs`, `electron/cli/review-command.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Pílula "N revisões de agentes" (com "M esperando você" na escalada); aberta, a última revisão de cada arquivo não aprovado com nome, situação, rodada, quem produziu e o motivo. O bloco cujo nome tem "Checador" ganha a faixa com o que espera o checador e o que está parado. |
| empty | Sem revisão em aberto: não renderiza nada. Pendente, recusada e liberada saem da lista depois de 7 dias; a escalada fica até a pessoa liberar. |
| error | Liberação recusada ou IPC que falhou: mensagem em vermelho (role="alert") presa à revisão. |
| pending | Liberando: os botões "Liberar nova rodada" ficam com aria-disabled. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => setOpen((current) => !current)}` (button) | clique | Abre e recolhe a lista de revisões (aria-expanded). | sem falha própria (estado local) | — |
| `onClick={() => void release(review.id)}` (button) | clique | "Liberar nova rodada", só na revisão parada depois de 3 recusas: chama canvas:release-review { id }; o próximo envio do arquivo volta à rodada 1 e o foco volta à pílula. (desabilitado: liberando (aria-disabled)) | Revisão que já não está parada ou IPC que falhou: mensagem no item, o botão fica. | `src/features/canvas/components/AgentReviewsPanel.test.tsx` |

### Painel de aprovações pendentes

- **ID:** `approval-panel` · **Dono:** `src/features/canvas/components/ApprovalPanel.tsx`
- **Persistência:** nenhuma no renderer; os pedidos vivem no processo principal (sessões persistentes, fila de pedidos de agente e avisos do agendador, em memória) e, o bloqueio do terminal, no store de sessões
- **IPC:** `cli:provider-switch:list`, `cli:provider-switch:respond`, `canvas:list-questions`, `canvas:answer-question`, `canvas:agent-questions`, `canvas:list-agent-launches`, `canvas:decide-agent-launch`, `canvas:agent-launches`, `canvas:list-write-requests`, `canvas:resolve-write-request`, `canvas:report-send-delivery`, `canvas:agent-write-requests`, `agent-permissions:set`, `agent-requests:answered`, `canvas:list-routine-requests`, `canvas:decide-routine-request`, `canvas:routine-requests`, `approvals:window`, `agent-schedule:pending`, `agent-schedule:confirm`, `agent-schedule:dismiss`, `agent-schedule:due`
- **Depende de:** `approval-queue (buildApprovalQueue, runApprovalAction)`, `orchestrated-agents (buildOrchestratedAgentOptions)`, `useApprovalQueue`, `useProviderSwitchRequests (chat)`, `useSessionSnapshotsSelector (terminais em permissão)`, `window.felixo.cli`, `window.felixo.canvas`, `window.felixo.agentSchedule`, `window.felixo.approvalWindows`
- **Sobreposição:** fixed top-14 z-40, centralizado na área livre do canvas (passa sobre o Elementos quando não há coluna de 200 px e usa a janela toda com a gaveta maximizada; max-w-md, max-h 50vh com rolagem), montado no CanvasView; abaixo dos diálogos modais (60) e do cartão de pedido de página (50), acima do dock e dos painéis (20/30). Não é modal e não prende o foco; camada flutuante (clicar nele não fecha a gaveta do terminal).
- **Testes:** `src/features/canvas/services/approval-queue.test.ts`, `src/features/canvas/components/ApprovalPanel.test.tsx`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarPainelDeAprovacoes`, `src/features/canvas/hooks/useAutoAcceptGranted.test.ts`, `electron/services/agent-request-followup.test.cjs`, `electron/services/agent-schedule-service.test.cjs`, `electron/services/approval-window-reminder.test.cjs`, `electron/services/agent-launch-ipc-handlers.test.cjs`, `electron/services/routines-ipc-handlers.test.cjs`, `src/features/canvas/services/orchestrated-agents.test.ts`

| Estado | Quando |
| --- | --- |
| normal | No alto da área livre do canvas (pendingStackInsets): pílula "N aprovações pendentes" com o lembrete das 12h e 18h; aberta, lista do pedido mais antigo ao mais novo (buildApprovalQueue) com origem, título, detalhes, botões e o que acontece sem resposta. Junta decisões do orquestrador e das CLIs (permissão, teto de custo, troca de provedor e de conta), perguntas de agente, pedidos para criar ou remover uma rotina do sistema (felixo rotina propor/remover: o item diz o que faz, quando e até quando, com Criar ou Remover e Recusar; no aceite de abrir programa o main abre o diálogo de arquivo), ajustes do sistema propostos por um agente (felixo sistema propor/desfazer: o item diz o valor de agora e o novo, como "Tema: claro → escuro", com Aplicar ou Desfazer e Recusar), pedidos de um coordenador para abrir um agente por task (felixo canvas abrir-agentes; com "Teto de custo" ligado o item mostra o gasto informado ou avisa que aquela CLI fica sem teto, e no teto o botão vira "Abrir N agentes acima do teto"), pedidos para escrever numa nota ou digitar em outro terminal (felixo canvas escrever/enviar), permissões que a CLI anuncia no terminal (OSC 7501, state=blocked:kind=permission) e avisos do agendador de agentes. O que a pessoa já liberou para aquele tipo de agente é atendido sem virar item. |
| empty | Sem pedido pendente: não renderiza nada. |
| error | Resposta recusada (pedido que o main já não tem, CLI que parou, pergunta inválida): mensagem em vermelho (role="alert") presa ao pedido que falhou. |
| pending | busyKey enquanto responde: os botões de todos os pedidos ficam com aria-disabled (o clique é ignorado). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={onToggle}` (button) | clique; abre sozinho quando uma janela de aprovação (12h ou 18h, fuso do sistema) vence com pedido pendente (approvals:window) | Abre e recolhe a lista de pedidos (aria-expanded). | sem falha própria (estado local) | — |
| `onAct(item, action.id, reasons[item.key])` (button) | clique | Botão repetido por ação do pedido: decisão (Permitir/Negar, Continuar/Parar, Trocar/Não trocar) chama cli:provider-switch:respond { decisionId, accept } e, na recusa com o campo Motivo preenchido, reason; na permissão, quando o main oferece, "Aprovar tudo desta sessão" manda accept=true e forSession=true, e os próximos pedidos daquela sessão da CLI passam sem perguntar até ela encerrar; pergunta chama canvas:answer-question { id, indice } (índice nulo em Dispensar); pedido de agentes chama canvas:decide-agent-launch { id, aceitar } e, no aceite, o canvas abre um terminal por task que o main autorizou (buildOrchestratedAgentOptions + addTerminalNodes, com as escolhas do launcher Agente e a pasta do coordenador); permissão no terminal (Ir ao terminal) centraliza o bloco, abre a gaveta, devolve o teclado ao terminal e recolhe a lista, sem responder pela pessoa; aviso do agendador: Rodar chama agent-schedule:confirm e envia o prompt devolvido ao terminal do agente com Enter, Dispensar chama agent-schedule:dismiss; escrita ou envio chama canvas:resolve-write-request { id, aceito } e, no envio aceito, digita no destino e informa canvas:report-send-delivery (com o destino parado ou esperando permissão, diz o motivo e não aceita). "Sempre permitir (agente)", em escrita, envio, agentes e conta do GitHub, libera aquele tipo de pedido para o tipo de agente (agent-permissions:set, ou a decisão "liberar" no GitHub) e o pedido segue sozinho. O pedido sai da fila quando a fonte avisa a resolução. (desabilitado: busyKey (aria-disabled)) | Recusa do main: mensagem em vermelho no pedido; pedido que o main já não tem (DECISION_NOT_PENDING, RUN_FINISHED) é tirado da fila. Rejeição de IPC vira "Não foi possível responder.". Rodar com o terminal parado, subindo ou esperando resposta não consome o aviso e diz o motivo; texto que não chegou ao terminal depois do confirm vai para a barra de status. | `src/features/canvas/services/approval-queue.test.ts` |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Os terminais de um pedido de agentes nascem juntos (matriz livre, rótulo "Orquestração i/n" e a mesma moldura), mas não dentro de um bloco de grupo, e o progresso por task (esperando, rodando, concluída, falhou) não aparece: é a rodada 3 (bloco Orquestrador). | médio | `41c91f95-497e-8121-a191-d493fb08519b` |
| O aceite de um pedido de agentes nunca foi visto no app aberto: validado por teste do main, do serviço e da fila, sem abrir o app com um coordenador real. | médio | `41c91f95-497e-81d3-83ab-fc42cd2e80f4` |
| Recusar não leva motivo: os IPCs só carregam aceitar/recusar e o índice da opção. | baixo | `41c91f95-497e-8120-9fbf-d6db17ae781b` |
| Posição (bottom-12, z 40) e foco nunca foram vistos na tela: validado só por teste e renderização estática. | médio | `41c91f95-497e-8165-8cc0-ce2bd685c1a1` |
| Só entra a permissão que a CLI anuncia por OSC 7501 (Claude Code). Codex e Gemini são lidos pela tela, que não separa permissão de outra pergunta: ficam com o selo e a notificação, fora desta fila. | médio | `41c91f95-497e-817e-bb8c-ca6fe5e302a1` |

### Sempre permitir (cartões de pedido de agente)

- **ID:** `agent-always-allow` · **Dono:** `src/features/canvas/components/AlwaysAllowButton.tsx`
- **Persistência:** processo principal: config/agent-permissions.bin, cifrado pelo sistema
- **IPC:** `agent-permissions:set`
- **Depende de:** `agent-permissions (agentKindName, setAgentPermission)`, `isRepeatedClick`, `reportActionFailure`
- **Sobreposição:** Dentro dos cartões de pedido, sem camada própria
- **Testes:** `src/features/canvas/components/AlwaysAllowButton.test.tsx`

| Estado | Quando |
| --- | --- |
| normal | Botão "Sempre permitir (Claude)" nos cartões de abrir, olhar e agir numa página, com a dica de onde desfazer |
| empty | Não aparece quando o app não tem como provar qual agente pediu (terminal aberto antes desta versão, arquivo mexido) nem em campo de senha, de pagamento ou quadro interno |
| error | Recusa do main vai para a barra de status, e o cartão continua |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `t('semPerguntar.sempre', { agente: agentKindName(agente) })` (button) | clique | agent-permissions:set libera aquela ação para o tipo de agente; o main reenvia a fila marcada como liberada, e este pedido e os outros iguais seguem sozinhos (useAutoAcceptGranted) (desabilitado: O mesmo tempo de espera dos outros botões do cartão) | Falha na barra de status; nada é atendido | — |

### Tutorial do canvas: montagem, decisão automática e região live

- **ID:** `onboarding-montagem` · **Dono:** `src/features/onboarding/OnboardingMount.tsx`
- **Persistência:** processo principal: SQLite, tabela settings, chave onboarding.state (compare-and-set via onboarding:write); sessionStorage felixo:onboarding:sessao (tour e passo abertos, para retomar depois de um reload; apagado ao pular ou concluir); localStorage felixo:onboarding:primeiro-boot (marcador de primeiro boot; removido depois da primeira leitura ou gravação com estado); sessionStorage felixo:onboarding:falha (só na instância devtools: força falha de render)
- **IPC:** `onboarding:read`, `onboarding:write`, `qa-logger:log`
- **Depende de:** `onboardingStore (createOnboardingStoreProxy)`, `useOnboardingSnapshot`, `loadOnboardingUi`, `OnboardingErrorBoundary`, `createWindowOnboardingStore`, `getOnboardingBootSignals`
- **Sobreposição:** Logo depois da sidebar na árvore (ordem de Tab sidebar → tour → canvas), sem portal. A região live é sr-only e não ocupa espaço; o que aparece é da camada (anel z 54, card e aviso z 55).
- **Testes:** `src/features/onboarding/onboarding-store.test.ts`, `src/features/onboarding/onboarding-store-proxy.test.ts`, `src/features/onboarding/onboarding-store.property.test.ts`, `src/features/onboarding/onboarding-boundaries.test.ts`, `src/features/onboarding/onboarding-boot-signals.test.ts`, `src/features/onboarding/onboarding-state.test.ts`, `electron/services/onboarding-ipc-handlers.test.cjs`, `electron/services/storage/onboarding-state-repository.test.cjs`, `electron/services/storage/onboarding-state-multiprocess.test.cjs`, `electron/core/onboarding-automation.test.cjs`, `scripts/canvas-smoke-onboarding.cjs` → `sa0`, `scripts/canvas-smoke-onboarding.cjs` → `sa4`, `scripts/canvas-smoke-onboarding.cjs` → `sa9`, `scripts/canvas-smoke-onboarding.cjs` → `sa10`, `scripts/canvas-smoke-onboarding.cjs` → `sb1`, `scripts/canvas-smoke-onboarding.cjs` → `sb3sb4`, `scripts/canvas-smoke-onboarding.cjs` → `sb7`

| Estado | Quando |
| --- | --- |
| normal | Canvas hidratado e fase "ocioso": só a região live (sr-only, role="status") existe, com a decisão automática em data-felixo-onboarding-decisao; nada visível. |
| loading | Fase "carregando": a store chega num chunk próprio (preload na montagem) e a leitura de onboarding:read tem prazo de 4 s (ONBOARDING_READ_TIMEOUT_MS); decisão "carregando". |
| empty | Decisão "nada", "recuperado" ou "suprimido:*" (autoOpen falso na automação, tutorial já visto ou concluído): nada abre. |
| error | Fase "desativado": a camada falhou no render ou o chunk não carregou; o OnboardingErrorBoundary devolve null, a store limpa a sessão e registra no QA Logger (escopo renderer:onboarding). Uma abertura nova (outro resetKey) tenta de novo. |
| pending | Tour aberto e canvas fora da tela (chat): canvasUnmounted passa o tour a foco "manter" e para a avaliação; ao voltar, o tour reaparece no mesmo passo sem puxar o foco. |
| success | Primeiro uso reivindicado (REIVINDICAR_INICIAL aplicado): o tour inicial abre sozinho com o foco no card (decisão "aberto"); reload com sessão → decisão "retomada" no mesmo passo. |
| disabled | Persistência "sem-ponte" (dev:web, testes), "indisponivel" (leitura falhou ou passou do prazo, escrita recusada) ou "somente-leitura" (estado de versão mais nova): tudo em memória, nada gravado, sem abertura automática. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| O primeiro uso real (abertura sozinha e gravação) só roda no smoke com FELIXO_DEVTOOLS_ONBOARDING=1; no app instalado de verdade ninguém viu a decisão automática. | baixo | `3e891f95-497e-8148-b00e-f27e78767664` |

### Tutorial do canvas: anel, posicionamento e cessão a diálogo modal

- **ID:** `onboarding-anel-e-camada` · **Dono:** `src/features/onboarding/OnboardingTourLayer.tsx`
- **Persistência:** nenhuma: top/left/width/max-height e data-modo são escritos no DOM pela ref, sem estado React por quadro; sessionStorage felixo:onboarding:sessao (tour e passo abertos, para retomar depois de um reload; apagado ao pular ou concluir)
- **IPC:** `onboarding:write`
- **Depende de:** `useOnboardingSnapshot`, `useSurfacePlacement`, `useYieldToModal`, `computeCardPlacement`, `computeRingRect`, `resolveStepTarget`, `OnboardingFocusHold`
- **Sobreposição:** position: fixed fora de splitHorizontalSpace (não reserva largura). Anel em --felixo-z-onboarding-ring (54), card e aviso em --felixo-z-onboarding (55): acima dos toasts (50), abaixo dos diálogos (60), do menu de link (70) e do menu Ajuda/FelixoSelect (1000). Desvia de [data-felixo-tour-avoid] (avisos, o painel de ferramenta que não é de página inteira, Perguntar, Telas e o aviso do ditado) e [data-canvas-layout-warning]; sem lado livre, cobre o obstáculo (limitação declarada).
- **Testes:** `src/features/onboarding/onboarding-layout.test.ts`, `src/features/onboarding/OnboardingUi.test.ts`, `src/features/onboarding/onboarding-css.test.ts`, `scripts/canvas-smoke-onboarding-geometry.test.cjs`, `scripts/canvas-smoke-onboarding.cjs` → `sa3`, `scripts/canvas-smoke-onboarding.cjs` → `conferirPerguntaSobreOTour`, `scripts/canvas-smoke-onboarding.cjs` → `sa5`, `scripts/canvas-smoke-onboarding.cjs` → `sa8`, `scripts/canvas-smoke-onboarding.cjs` → `sa10`

| Estado | Quando |
| --- | --- |
| normal | Tour aberto: anel (outline de 2 px, pointer-events none) sobre o alvo do passo, contido na janela, e o card ao lado (computeCardPlacement). Alvo preferido fora de alcance: aponta a alternativa do catálogo e reconfere a cada 500 ms. |
| loading | Chunk preguiçoso da interface baixando (Suspense com fallback null): nada na tela. |
| empty | Nenhum candidato a alvo resolvido: o anel some (sem data-visivel) e o card é posicionado sem alvo. |
| error | Exceção no render (ou falhaForcada com sessionStorage felixo:onboarding:falha = render na instância devtools): o boundary derruba só o tutorial, o canvas continua hidratado. |
| pending | Um [aria-modal="true"] está aberto (conferido a cada 250 ms e a cada focusin): card ou aviso ficam inert, a posição congela (placementFrozen) e o foco espera no OnboardingFocusHold (nokey); volta ao mesmo controle quando o diálogo fecha. |

Sem controle próprio: as ações vêm de outros elementos.

| Lacuna | Risco | Task |
| --- | --- | --- |
| A cessão ao diálogo depende de sondagem (MODAL_CHECK_MS = 250 ms) e do focusin; o AgentQuestionDialog já pega o foco ao abrir (cede na hora), mas um diálogo modal que não pegue o foco só cede na próxima sondagem, e nesse intervalo só o hasOpenModal dos handlers impede o Enter de avançar o tour por baixo. | baixo | `3e891f95-497e-81b3-8857-da9125ff3f49` |

### Card do tutorial (Pular, Voltar, Próximo/Concluir)

- **ID:** `onboarding-card-tour` · **Dono:** `src/features/onboarding/OnboardingTourCard.tsx`
- **Persistência:** processo principal: SQLite, tabela settings, chave onboarding.state (compare-and-set via onboarding:write); sessionStorage felixo:onboarding:sessao (tour e passo abertos, para retomar depois de um reload; apagado ao pular ou concluir)
- **IPC:** `onboarding:write`
- **Depende de:** `describeTourCard`, `OnboardingTourLayer (TourSurface)`, `onboardingStore`
- **Sobreposição:** fixed, z 55, min(22rem, 100vw − 24px), ancorado ao lado do alvo a 10 px dele e a 12 px da borda; em viewport compacto vira folha de largura cheia. Fica inert sob diálogos (60). Desvia dos avisos de baixo, inclusive o de link (z 70), e confere a cada 500 ms se um nasceu, mudou ou saiu. Coberto pelo menu de link (70) e pelo menu Ajuda (1000).
- **Testes:** `src/features/onboarding/OnboardingUi.test.ts`, `src/features/onboarding/onboarding-store.test.ts`, `scripts/canvas-smoke-onboarding.cjs` → `sa1`, `scripts/canvas-smoke-onboarding.cjs` → `sa2`, `scripts/canvas-smoke-onboarding.cjs` → `sb2`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarCardDoTutorialComAvisoDeLink`

| Estado | Quando |
| --- | --- |
| normal | Passo n de N: título do tour, contador, título e corpo do passo e os botões Pular (Sair do tour, nos tours por assunto) … Voltar, Próximo; role="dialog" com aria-modal="false" e nokey. Com o controle numa seção fechada, o card aponta a seção e acrescenta a linha que diz o que abrir. |
| pending | Nasce invisível (CSS sem data-modo) até ser medido e posicionado no mesmo quadro. |
| success | Último passo: o botão principal vira Concluir (nextAction "concluir"); concluído, a região live anuncia "Tutorial concluído. Reabra em Ajuda." e o foco volta ao botão Ajuda. |
| disabled | Passo 1: Voltar com aria-disabled="true" e sem onClick. Com um diálogo modal por cima: o card inteiro fica inert e os três handlers saem sem efeito (hasOpenModal). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `data-felixo-onboarding-action="pular"` (button) | clique, Enter ou Espaço (Esc no card faz o mesmo) | store.skip: fecha o card na hora, apaga a sessão, anuncia "fechado" e enfileira PULAR (status pulado, passo e anchorFallbacks) para onboarding:write; o foco volta a quem o tinha na abertura ou ao botão Ajuda. (desabilitado: diálogo modal aberto (card inert)) | Escrita recusada ou estado de versão mais nova: a store degrada para "indisponivel"/"somente-leitura", segue em memória e registra warn no QA Logger; a tela fecha do mesmo jeito. | `scripts/canvas-smoke-onboarding.cjs` → `sb6` |
| `data-felixo-onboarding-action="voltar"` (button) | clique, Enter ou Espaço | store.back: volta um passo (sessionStorage felixo:onboarding:sessao regravado, nada vai ao SQLite); o anel e o card migram para o alvo do passo anterior sem remontar, com o foco no botão. (desabilitado: passo 1 (aria-disabled) ou diálogo modal aberto) | Sem falha própria: no passo 1 o botão fica aria-disabled e o clique não faz nada (o foco não se perde). | `scripts/canvas-smoke-onboarding.cjs` → `sa8` |
| `data-felixo-onboarding-action={model.nextAction}` (button) | clique, Enter ou Espaço | Próximo: store.next avança um passo (só sessionStorage). Concluir (último passo): store.complete apaga a sessão, anuncia a conclusão, enfileira CONCLUIR (status concluido, completedAt) e devolve o foco ao botão Ajuda. (desabilitado: diálogo modal aberto (card inert)) | Concluir com escrita recusada: segue concluído em memória, persistência "indisponivel" e warn no QA Logger; na próxima abertura o tutorial pode reaparecer como interrompido. | `scripts/canvas-smoke-onboarding.cjs` → `sa1` |
| `data-felixo-onboarding-perfil={opcao.id}` (button) | clique, Enter ou Espaço, na pergunta que abre o tutorial | store.answer(perfil): troca para o roteiro daquele perfil no passo 1, devolve o foco ao card e enfileira PERFIL (chave perfil do estado) para onboarding:write; reabrir pela Ajuda marca a resposta atual com aria-current. (desabilitado: diálogo modal aberto (card inert)) | Escrita recusada ou estado de versão mais nova: o roteiro escolhido vale em memória e a próxima abertura pergunta de novo. | `scripts/canvas-smoke-onboarding.cjs` → `sb1` |
| `data-felixo-onboarding-action="pular-pergunta"` (button) | clique, Enter ou Espaço, na pergunta que abre o tutorial | store.answer(null): segue no roteiro padrão, no passo 1. (desabilitado: diálogo modal aberto (card inert)) | Mesma da resposta: sem gravação, a próxima abertura pergunta de novo. | `scripts/canvas-smoke-onboarding.cjs` → `sa2` |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Leitor de tela e toque reais nunca foram usados no card: a árvore de acessibilidade é lida pelo CDP no SA4, não por NVDA/VoiceOver. | baixo | `3e891f95-497e-8148-b00e-f27e78767664` |

### Aviso de novidade do tutorial (Ver, Agora não)

- **ID:** `onboarding-aviso-novidade` · **Dono:** `src/features/onboarding/OnboardingNotice.tsx`
- **Persistência:** processo principal: SQLite, tabela settings, chave onboarding.state (compare-and-set via onboarding:write): announcedAt gravado ao anunciar (ANUNCIAR), seenAt ao abrir pelo Ver
- **IPC:** `onboarding:write`
- **Depende de:** `describeNotice`, `OnboardingTourLayer (NoticeSurface)`, `onboardingStore`
- **Sobreposição:** fixed, z 55, min(18rem, 100vw − 24px), ancorado à direita do botão Ajuda pelo mesmo cálculo do card e desviando dos mesmos obstáculos. Abrir a Ajuda dispensa o aviso, então ele não disputa lugar com o menu.
- **Testes:** `src/features/onboarding/OnboardingUi.test.ts`, `src/features/onboarding/onboarding-store.test.ts`, `scripts/canvas-smoke-onboarding.cjs` → `sb5`, `scripts/canvas-smoke-onboarding.cjs` → `sb6`

| Estado | Quando |
| --- | --- |
| normal | Fase "aviso": role="region" ancorada à direita do botão Ajuda com o título da novidade, Ver e Agora não; sem foco automático e sem timer (fica até uma ação, Esc nele ou abrir a Ajuda). |
| pending | Nasce invisível até o posicionamento; com um tour ou outro aviso na tela, a novidade espera ele fechar. |
| disabled | Diálogo modal aberto: o aviso fica inert no mesmo lugar e os handlers saem sem efeito. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `data-felixo-onboarding-action="ver"` (button) | clique | store.viewNotice → open(tourId, "novidade"): o aviso dá lugar ao mini-tour da feature com o foco no card; ABRIR enfileirado para onboarding:write. (desabilitado: diálogo modal aberto (aviso inert)) | Escrita recusada: o mini-tour abre em memória, persistência "indisponivel" e warn no QA Logger. | `scripts/canvas-smoke-onboarding.cjs` → `sb5` |
| `data-felixo-onboarding-action="agora-nao"` (button) | clique, ou Esc com o foco no aviso | store.dismissNotice: fase volta a "ocioso" sem gravar nada (o anúncio já foi gravado ao aparecer); a novidade fica "Novo" no menu Ajuda e não volta sozinha. O foco volta a quem o tinha. Se houver outra novidade ainda não anunciada, ela aparece em seguida, uma de cada vez. (desabilitado: diálogo modal aberto (aviso inert)) | Sem falha própria (estado da sessão). | `scripts/canvas-smoke-onboarding.cjs` → `sb6` |

### Menu Ajuda (tutorial, tours por assunto, novidades, Atalhos do teclado e Redefinir tutoriais)

- **ID:** `onboarding-menu-ajuda` · **Dono:** `src/features/onboarding/OnboardingHelpMenu.tsx`
- **Persistência:** processo principal: SQLite, tabela settings, chave onboarding.state (compare-and-set via onboarding:write); sessionStorage felixo:onboarding:sessao (tour e passo abertos, para retomar depois de um reload; apagado ao pular ou concluir); confirmação de redefinir: nenhuma (estado do componente)
- **IPC:** `onboarding:write`
- **Depende de:** `useOnboardingSnapshot`, `describeHelpMenu`, `helpMenuKeyAction`, `FelixoPopoverSurface`, `useHelpMenu (CanvasToolbar)`, `useTerminalShortcuts.openSheet`
- **Sobreposição:** Portal no fim do body com .felixo-popover-surface (z 1000), à direita do botão Ajuda e contido na janela (max-height = janela − 16 px). Fica acima de tudo, inclusive dos diálogos (60); Esc, Tab para fora e clique fora fecham.
- **Testes:** `src/features/canvas/components/focus-keyboard-a11y.test.ts`, `src/features/onboarding/OnboardingUi.test.ts`, `src/features/onboarding/OnboardingHelpMenu.test.ts`, `src/features/onboarding/onboarding-store.test.ts`, `scripts/canvas-smoke-onboarding.cjs` → `sa1`, `scripts/canvas-smoke-onboarding.cjs` → `conferirTecladoDoMenuAjuda`, `scripts/canvas-smoke-onboarding.cjs` → `sb8`

| Estado | Quando |
| --- | --- |
| normal | Aberto pelo botão Ajuda do rail: FelixoPopoverSurface (portal) à direita do botão, role="group", com o estado do tutorial e de cada tour por assunto (Agentes, Notas e arquivos, Organizar, Source Control, Projetos, Notion e operação, Contas, Voz e Configurações; ✓ nos concluídos) e a ação certa (Iniciar, Continuar do passo n, Recomeçar, Rever), as novidades, "Atalhos do teclado" e "Redefinir tutoriais". |
| loading | Chunk preguiçoso carregando (Suspense com fallback null) e visibility hidden até data-posicionado. |
| empty | Seção Novidades sem itens: mostra o texto ajuda.novidades.vazio. |
| error | Falha no render ou no chunk: o OnboardingErrorBoundary do CanvasToolbar (resetKey = sessão do menu) devolve null e a store desativa o tutorial na sessão. |
| pending | Confirmação de redefinir na própria tela (confirming): pergunta, Confirmar e Cancelar, com o foco em Cancelar. |
| disabled | Novidade "indisponivel" neste ambiente: item sem botão. Persistência indisponível, somente leitura ou sem ponte: nota ajuda.sem-persistencia no rodapé (as ações seguem em memória). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `data-felixo-onboarding-action={action.id}` (button) | clique | Fecha o menu (foco no botão Ajuda) e, no quadro seguinte, store.open(tourId, "ajuda", { stepId }): o card abre no passo (Continuar do passo n reabre exatamente onde parou), sessão gravada e ABRIR enfileirado para onboarding:write. Nos tours por assunto é a mesma ação (um pulado no meio também oferece Continuar do passo n); na seção Novidades, Ver abre o mini-tour. | Tour sem nenhum passo visível (capabilities indisponíveis): showTour devolve false e nada abre, sem aviso, com o menu já fechado. Escrita recusada: abre em memória e registra warn no QA Logger. | `scripts/canvas-smoke-onboarding.cjs` → `clicarAcaoDoTutorial` |
| `data-felixo-onboarding-action="atalhos"` (button) | clique | Fecha o menu (foco no botão Ajuda) e, no quadro seguinte, abre a folha "Atalhos do teclado" (a mesma da tecla ?); ao fechá-la o foco volta ao botão Ajuda. | Sem falha própria (estado local). | `src/features/onboarding/OnboardingHelpMenu.test.ts` |
| `data-felixo-onboarding-action="confirmar-redefinir"` (button) | clique | Fecha o menu e, no quadro seguinte, store.reset(): REDEFINIR grava resetAt preservando knownFeatures e o tour inicial abre no passo 1 com o foco no card. (desabilitado: só existe depois de "Redefinir tutoriais" (confirming)) | Escrita recusada: o tour abre do mesmo jeito em memória, persistência "indisponivel" e warn no QA Logger. | `scripts/canvas-smoke-onboarding.cjs` → `sb8` |
| `data-felixo-onboarding-action="cancelar-redefinir"` (button) | clique | confirming volta a falso: some a pergunta, volta "Redefinir tutoriais" e o foco vai para ele no quadro seguinte; nada gravado. (desabilitado: só existe durante a confirmação) | Sem falha própria (estado local). | — |
| `data-felixo-onboarding-action="redefinir"` (button) | clique | Pede confirmação na própria tela (nunca window.confirm): mostra a pergunta com Confirmar e Cancelar e leva o foco a Cancelar; nada gravado ainda. (desabilitado: some enquanto a confirmação está na tela) | Sem falha própria (estado local). | `scripts/canvas-smoke-onboarding.cjs` → `sb8` |

### Aviso flutuante da instalação das CLIs

- **ID:** `cli-setup-aviso` · **Dono:** `src/features/setup/CliSetupNotice.tsx`
- **Persistência:** dispensa: nenhuma (estado do hook; volta a aparecer depois de reload); processo principal: estado das tentativas de instalação (arquivo de estado do cli-auto-install em userData)
- **IPC:** `clis:get-setup-status`, `clis:setup-status`, `clis:retry-setup`, `clis:diagnose`
- **Depende de:** `useCliSetupStatus`, `useCliDiagnosis`, `presentCliSetupStatus`, `cliSetupNoticeKey`, `CliDiagnosisList`, `CliDiagnosisFooter`
- **Sobreposição:** na pilha única de avisos (.felixo-notice-stack, no body): coluna de 17.5rem, z 50, no canto direito ou à esquerda da gaveta aberta (--felixo-drawer-width; sem 16rem ali, cobre só o que falta; maximizada ou em tela cheia, volta ao canto), acima do Mini Map quando o inspector está recolhido, com rolagem se passar da janela; marcado [data-felixo-tour-avoid] (o card do tour desvia). Acima da dock, painéis e gaveta (20/30) e da sidebar (26); abaixo do anel/card (54/55), diálogos (60) e menu Ajuda (1000).
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarGitEAvisoDeClisComGavetaAberta`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarAvisosFlutuantesJuntos`, `src/features/setup/cli-setup-presentation.test.ts`, `src/features/setup/cli-diagnosis.test.ts`, `src/features/setup/setup-tailwind-classes.test.ts`, `electron/services/cli-auto-install.test.cjs`, `src/features/onboarding/onboarding-layout.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Sem notícia ("idle", "disabled", "checking") ou sem ponte window.felixo.cliSetup: nada aparece. |
| loading | Diagnóstico rodando: botão "Diagnosticando…" desabilitado; o relatório anterior continua na tela. |
| empty | Dispensado (dismissedKey igual à chave atual): some até chegar um resultado com outra chave. |
| error | Estado "error": AlertTriangle e as ações Ver diagnóstico, Tentar de novo e Depois; fica até dispensar. Se a versão anterior voltou (clis[].restored), o título diz que uma atualização não deu certo, e não que a CLI falta. |
| pending | Estado "installing": título, descrição e barra role="progressbar" com o progresso; fica até dispensar. |
| success | Estado "done": CheckCircle2 e some sozinho em 6 s (dismissedKey = noticeKey). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label="Dispensar aviso da instalação das CLIs"` (button) | clique | dismiss(): guarda a chave do aviso atual e o aviso some; volta quando o status troca de assunto (resultado novo). | Sem falha própria; dispensar o andamento também esconde o andamento de uma nova tentativa (lacuna NOVA:bug-cli-aviso-andamento-dispensado). | — |
| `onClick={diagnosis.run}` (button) | clique | useCliDiagnosis.run → requestCliDiagnosis → clis:diagnose (só leitura): a lista por CLI e o rodapé com "Copiar texto para o suporte" entram acima dos botões; o rótulo vira "Diagnosticar de novo". (desabilitado: diagnóstico rodando; some sem window.felixo.cliSetup.diagnose) | Falha ou exceção da IPC vira mensagem role="alert" no rodapé do diagnóstico; resposta de um pedido descartado é ignorada. | — |
| `onClick={onRetry}` (button) | clique | Mesmo retry() do indicador: clis:retry-setup e o aviso passa a "installing" quando o status chega por clis:setup-status. (desabilitado: só no estado "error") | { ok: false } ou rejeição mostra a mensagem no aviso (retryError). | — |
| `onClick={onDismiss}` (button) | clique | Depois: mesmo dismiss() do ×, o aviso de falha some até um resultado novo. (desabilitado: só no estado "error") | Sem falha própria (estado local). | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Aviso, retry e diagnóstico nunca vistos rodando: só aparecem no app empacotado (FELIXO_AUTO_INSTALL_CLIS ou isPackaged) e nenhum teste renderiza ou clica o aviso. | médio | `3e691f95-497e-81c8-ba05-c3074dc036f0` |

### Diagnóstico das CLIs dentro do aviso de falha

- **ID:** `cli-diagnostico` · **Dono:** `src/features/setup/CliDiagnosisView.tsx`
- **Persistência:** nenhuma
- **IPC:** nenhum
- **Depende de:** `useCliDiagnosis (CliSetupNotice)`, `describeCliDiagnosis`
- **Sobreposição:** Dentro do aviso das CLIs (z 50), acima dos botões: o aviso cresce para cima a partir do canto inferior direito.
- **Testes:** `src/features/setup/CliDiagnosisView.test.ts`, `src/features/setup/cli-diagnosis.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Não aparece enquanto o diagnóstico não foi pedido no aviso de falha das CLIs. |
| loading | "Diagnosticando as CLIs…" (role="status") até o primeiro relatório. |
| error | Mensagem do erro em role="alert". |
| success | Lista por CLI com a causa e a próxima ação (na causa path, a pasta exata e se ela está no PATH do app); "PATH que o app enxerga (N pastas)" num <details> nativo que começa fechado, com posição, pasta já minimizada (~ e <usuario>) e origem de cada pasta (describeCliPath, o mesmo PATH que createCliEnv entrega), rolável e alcançável pelo teclado; e o botão de copiar o texto de suporte. Main sem effectivePath (versão anterior) não mostra a lista. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Copiar texto para o suporte` (button) | clique | navigator.clipboard.writeText(supportText) (texto já minimizado pelo main, sem usuário, URL ou segredo); o rótulo vira "Texto copiado" por alguns segundos e a região status anuncia. (desabilitado: só existe com supportText no relatório) | Área de transferência recusada: o rótulo vira "Não foi possível copiar" (falha visível, não engolida). | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| O teste só renderiza o markup; ninguém clicou em copiar no aviso das CLIs do app real. O mesmo componente também aparece no ModelManagerModal do chat legado. | baixo | `3e291f95-497e-8109-8851-e4ff2193c4db` |

### Menu "para onde abrir este link"

- **ID:** `link-menu-destino` · **Dono:** `src/features/shared/links/LinkChooserHost.tsx`
- **Persistência:** nenhuma (pedido em memória no link-chooser-store); "Abrir como Página Web" cria um bloco que vai para o canvas salvo
- **IPC:** `external-links:open-failed`
- **Depende de:** `link-chooser-store (subscribeLinkChooser, closeLinkChooser, getWebpageOpener)`, `describeLinkDestination`, `linkChoiceEntries`, `runLinkChoice`, `placeLinkChooser`, `linkChooserKeyAction`
- **Sobreposição:** Portal no body, fixed, z 70, w-72, max-height da janela − 16 px: acima dos diálogos (60), do card do tour (55) e dos toasts (50), abaixo do menu Ajuda e FelixoSelect (1000). Camada flutuante (data-felixo-floating-layer): clicar nele não fecha a gaveta do terminal de onde o link veio.
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`, `src/features/shared/links/link-destination.test.ts`, `src/features/shared/links/link-chooser-menu.test.ts`, `src/features/shared/links/link-chooser-store.test.ts`, `src/features/shared/links/link-anchor.test.ts`, `electron/services/external-links.test.cjs`, `scripts/canvas-smoke-links.cjs` → `markdownComMouse`, `scripts/canvas-smoke-links.cjs` → `markdownRecusadoEEmail`, `scripts/canvas-smoke-links.cjs` → `terminalTexto`, `scripts/canvas-smoke-links.cjs` → `paginaWebMenuDeLink`

| Estado | Quando |
| --- | --- |
| normal | Pedido no link-chooser-store (terminal, Markdown ou Página Web): menu no ponto do link com o resumo do destino ("Leva a"/"E-mail para", URL cortada em 600 caracteres) e os itens Abrir no navegador, Abrir como Página Web e Copiar link; foco no primeiro item. Pedido vindo de uma Página Web num perfil que não é o Padrão (webpageProfileName): o item vira "Abrir como Página Web (perfil NOME)", porque o bloco novo herda a sessão do perfil. |
| pending | Medido fora da tela (visibility hidden) até placeLinkChooser devolver a posição. |
| success | Cópia feita: "Link copiado" flutuante por 1,4 s (z 70) e anúncio na região status. |
| disabled | Sem canvas montado (tela do chat): getWebpageOpener é null e "Abrir como Página Web" não aparece. |
| denied | Link recusado pela política: "Link recusado" com o motivo e só "Copiar link". |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={() => choose(entry.choice)}` (button) | clique | runLinkChoice reclassifica e executa: Abrir no navegador → window.open(url, "_blank") e o main aplica a política e entrega ao sistema; Abrir como Página Web → cria o bloco perto do bloco de origem, a câmera voa e o foco vai ao bloco; Copiar → clipboard + "Link copiado". O menu fecha e o foco volta a quem abriu. | Abertura recusada ou sem navegador: o main emite external-links:open-failed e aparece o aviso "link não abriu". Clipboard recusado na cópia mostra "Não foi possível copiar para a área de transferência." em vez de "Link copiado". | `scripts/canvas-smoke-links.cjs` → `markdownEscolhas` |
| `role="menuitem"` (role) | teclado: setas, Home e End movem o foco; Enter ou Espaço ativam o item; Esc ou Tab fecham | linkChooserKeyAction: o foco anda entre os itens (tabIndex itinerante) na hora da tecla; Esc/Tab fecham sem escolha e devolvem o foco; nenhuma tecla chega aos atalhos do canvas (stopPropagation). | Sem falha própria; Enter/Espaço repetidos de uma tecla segurada são ignorados. O menu também fecha com roda, resize, clique fora, blur da janela ou foco que sai para outro elemento. | `scripts/canvas-smoke-links.cjs` → `markdownComTeclado` |

| Lacuna | Risco | Task |
| --- | --- | --- |
| Links enviados pelos agentes ainda não abrem no app real e a causa não foi achada. | alto | `3db91f95-497e-81a7-9554-c9cffa821c63` |
| A abertura no navegador do sistema só roda no smoke com o shell falso (FELIXO_DEVTOOLS_SHELL_OPEN=falha); no app instalado do Windows e do macOS não foi conferida. | médio | `3ea91f95-497e-8117-8506-d4abe67709ff` |
| Menu nunca usado com leitor de tela e tela sensível ao toque reais (o smoke simula toque e lê a árvore pelo CDP). | baixo | `3ea91f95-497e-812b-a108-fb89c94fa528` |

### Aviso "o link não abriu"

- **ID:** `link-aviso-falha` · **Dono:** `src/features/shared/links/LinkChooserHost.tsx`
- **Persistência:** nenhuma
- **IPC:** `external-links:open-failed`
- **Depende de:** `parseLinkOpenFailure`, `describeLinkOpenFailure`, `revealHiddenUrlCharacters`
- **Sobreposição:** Na pilha única de avisos (.felixo-notice-stack, no body), o item mais perto do canto; com ele aberto a pilha sobe a z 70, acima dos diálogos. data-felixo-tour-avoid; data-felixo-floating-layer e data-felixo-focus-transient: clicar nele não é "clicar fora" da gaveta e o foco nele não substitui o anterior.
- **Testes:** `scripts/canvas-smoke-sobreposicoes.cjs` → `checarAvisosFlutuantesJuntos`, `src/features/shared/links/link-open-failure.test.ts`, `electron/services/external-links.test.cjs`, `scripts/canvas-smoke-links.cjs` → `markdownEscolhas`

| Estado | Quando |
| --- | --- |
| normal | Oculto até o main emitir external-links:open-failed. |
| error | Política recusou ou o sistema não entregou a um navegador: role="alert" na pilha de avisos, com título, detalhe e o endereço (invisíveis à mostra), sem roubar o foco e sem timer; um aviso novo substitui o anterior (key nova). |
| success | Copiado: "Link copiado" aparece acima e o aviso fecha devolvendo o foco. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `aria-label={translate('link.fecharAviso')}` (button) | clique, ou Esc com o foco no aviso | setFailure(null): o aviso some e, se o foco estava nele ou no body, volta a quem o tinha quando o aviso apareceu. | Sem falha própria (estado local). | `scripts/canvas-smoke-links.cjs` → `markdownEscolhas` |
| `onClick={copy}` (button) | clique | clipboard.writeText(notice.copyText): "Link copiado" acima do aviso, o aviso fecha e o foco volta a quem o tinha. | clipboard recusado mostra o motivo e o aviso continua aberto, sem dizer que copiou. | `scripts/canvas-smoke-links.cjs` → `markdownEscolhas` |

### Sugestão do Modo Performance por carga

- **ID:** `performance-carga-aviso` · **Dono:** `src/features/canvas/components/CanvasPerformanceSuggestion.tsx`
- **Persistência:** localStorage felixo-ai-core.performance-suggestion (marca compartilhada com o aviso de hardware); a chave antiga felixo-ai-core.performance-load-suggestion continua valendo na leitura
- **IPC:** nenhum
- **Depende de:** `classifyPerformanceScenario`, `useSessionSnapshots`, `usePerformanceMode`, `NoticeToast`
- **Sobreposição:** NoticeToast na pilha única de avisos, embaixo à direita, com data-felixo-tour-avoid.
- **Testes:** `src/features/canvas/components/CanvasPerformanceSuggestion.test.ts`, `src/features/canvas/components/CanvasPerformanceSuggestion.hardware.test.tsx`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarSugestaoPorCarga`

| Estado | Quando |
| --- | --- |
| normal | Canvas hidratado com menos de 10 sessões ativas e 300 blocos: sem aviso. |
| pending | A partir de 10 sessões ativas ou 300 blocos, sugere ligar o modo; Ligar salva e ativa, Agora não e × apenas salvam a resposta. |
| disabled | Modo ligado, canvas não hidratado, resposta já salva ou sugestão por poucas CPUs na tela (mesmo título, um aviso só): sem aviso. |

Sem controle próprio: as ações vêm de outros elementos.

### Aviso de horário marcado de um agente (Rodar ou Dispensar)

- **ID:** `agendamento-aviso` · **Dono:** `src/features/canvas/components/AgentScheduleNotice.tsx`
- **Persistência:** settings agentSchedules (main): lastCheckedAt e registro dos cliques por agente; o aviso em espera vive só na memória
- **IPC:** `agent-schedule:due`, `agent-schedule:pending`, `agent-schedule:confirm`, `agent-schedule:dismiss`, `agent-schedule:remove`
- **Depende de:** `agent-schedule (scheduleRunBlocker)`, `useTerminalSessions`, `CanvasView.openTerminal`, `NoticeToast`
- **Sobreposição:** NoticeToast fixo no canto inferior esquerdo, o mesmo lugar do workflow interrompido: montado depois dele, fica por cima e o outro aparece quando este sai.
- **Testes:** `src/features/canvas/components/AgentScheduleNotice.test.tsx`, `electron/services/agent-schedule-service.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Nenhum horário vencido: sem aviso. |
| error | Agente iniciando, encerrado ou esperando resposta: o aviso fica, com o motivo, sem confirmar. Terminal recusou o texto: Rodar de novo só reenvia. Bloco que não está mais no canvas: "Remover agendamento" no lugar de Rodar. |
| pending | "Horário marcado: <agente>" com o horário e o começo do pedido fixo, um de cada vez e com a contagem da fila; Rodar abre o terminal, confirma e envia o pedido; Dispensar e × descartam. Vencido com o app fechado diz isso e traz só o último. |
| disabled | Canvas ainda não hidratado ou com falha de carga: sem aviso (o main guarda). |

Sem controle próprio: as ações vêm de outros elementos.

### Aviso de workflow interrompido (retomar agentes depois de uma queda)

- **ID:** `workflow-interrompido-aviso` · **Dono:** `src/features/canvas/components/WorkflowRecoveryNotice.tsx`
- **Persistência:** data.workMark do bloco de terminal (SQLite do canvas); não viaja no pacote exportado; app.continueAgentsAfterUpdate, app.continueAgentsPending e app.lastVersion (SQLite, settings)
- **IPC:** `agents-after-update:get`, `agents-after-update:done`
- **Depende de:** `useWorkflowRecovery`, `workflow-recovery`, `terminalRunRegistry`, `NoticeToast`
- **Sobreposição:** NoticeToast na pilha única de avisos, embaixo à direita, junto da sugestão do Modo Performance e sem cobri-la.
- **Testes:** `src/features/canvas/services/workflow-recovery.test.ts`, `src/features/canvas/components/WorkflowRecoveryNotice.test.tsx`, `scripts/canvas-smoke-retomada.cjs` → `checarRetomadaDepoisDaQueda`

| Estado | Quando |
| --- | --- |
| normal | Nenhum agente tinha ponto de salvamento (workMark) quando o app fechou, ou voltou do chat com os processos vivos: sem aviso. |
| loading | Retomando: mostra quantos já receberam o pedido; Ocultar só esconde o andamento. Na primeira abertura depois de uma atualização (agents-after-update:get), quem trabalhava nas últimas 24 h entra direto aqui, sem clique, com o título "App atualizado: continuando os agentes". Enquanto isso (e no Retomar workflow), os blocos fora da tela são montados por 90 s para o agente subir; a continuação só é dada por feita (agents-after-update:done) depois de 90 s sem envio em andamento, então fechar antes e reabrir continua sozinho. |
| error | Agente que não ficou pronto em 90 s ou cuja entrega falhou fica de fora e o aviso volta só com ele, mantendo o ponto de salvamento. |
| pending | Agentes restaurados do disco com workMark e conversa associada: "Workflow interrompido" lista os nomes; Retomar workflow manda cada um continuar, 4 por vez, na ordem das ligações; Agora não apaga os pontos. Os sem conversa associada entram numa linha à parte, fora do Retomar, com "Ir até" o bloco; se só houver eles, o aviso não tem Retomar e o botão é Dispensar. |
| disabled | Canvas ou ligações ainda não hidratados, retomada dos restaurados ainda não capturada, ou processo principal ainda sem dizer se o app atualizou: sem aviso. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `blocos.retomada.irAte` (button) | clique | onFocusNode → focusNode: centraliza o canvas no bloco do agente sem conversa e seleciona só ele; o aviso continua. (desabilitado: só existe quando há agente interrompido sem conversa associada) | bloco já removido: nada acontece. | `src/features/canvas/components/WorkflowRecoveryNotice.test.tsx` |

### Avisos de hardware (volta da placa de vídeo e sugestão do Modo Performance)

- **ID:** `hardware-avisos` · **Dono:** `src/features/shared/hardware/HardwareNotices.tsx`
- **Persistência:** localStorage felixo-ai-core.performance-suggestion (resposta à sugestão); localStorage felixo-ai-core.performance-mode.v1 (preferência do Modo Performance); migração da chave antiga felixo-ai-core.performance-mode; processo principal: userData/gpu-preference.json (fallback reconhecido)
- **IPC:** `hardware:get-profile`, `graphics:get-config`, `graphics:gpu-preference-changed`, `graphics:acknowledge-gpu-fallback`
- **Depende de:** `useGpuStatus (gpu-status-store)`, `usePerformanceMode (PerformanceModeContext)`, `shouldSuggestPerformanceMode`, `loadSuggestionAnswered`, `saveSuggestionAnswered`, `NoticeToast`
- **Sobreposição:** Na pilha única de avisos (.felixo-notice-stack, no body), z 50; a caixa é [data-felixo-tour-avoid] e o card desvia dela. Não cobre os outros avisos, a barra de status nem o puck do Elementos; com o Elementos aberto fica sobre o fim da lista até a pessoa responder. Montado no App: vale no canvas e no chat.
- **Testes:** `src/features/shared/ipc/ipc-failures.test.ts`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarAvisosFlutuantesJuntos`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarSugestaoDoModoPerformance`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarElementosSobOAvisoDeHardware`, `src/features/shared/performance/performance-suggestion.test.ts`, `src/features/shared/graphics/gpu-status-store.test.ts`, `electron/core/hardware-profile.test.cjs`, `electron/core/gpu-preference.test.cjs`, `scripts/canvas-smoke-onboarding.cjs` → `sb1`, `src/features/shared/hardware/HardwareNotices.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Sem volta automática da placa de vídeo e sem sugestão pendente: nenhum aviso. |
| error | gpu.fallback no gpu-status-store (o main voltou a GPU para Automático): "Placa de vídeo voltou para Automático" só com Entendi e ×; tem prioridade, um aviso de cada vez. |
| pending | Perfil com poucas CPUs (shouldSuggestPerformanceMode), Modo Performance desligado e sem resposta salva: "Ligar o Modo Performance?" com Ligar, Agora não e ×. |
| success | Modo Performance ligado: <html data-performance-mode="on"> e o aviso some. |
| disabled | Instância de automação sem FELIXO_DEVTOOLS_HARDWARE_NOTICES=1 (o main não sugere), sem ponte, ou perfil ainda não lido: nada aparece. |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `onClick={onPrimary}` (button) | clique | Ligar Modo Performance: saveSuggestionAnswered (localStorage felixo-ai-core.performance-suggestion = answered) e setPerformanceMode(true); o PerformanceModeProvider grava felixo-ai-core.performance-mode.v1 = on e põe data-performance-mode="on" no <html>; o aviso some. A chave antiga felixo-ai-core.performance-mode é migrada na primeira leitura. (desabilitado: só existe na sugestão do Modo Performance (o aviso da GPU não tem ação principal)) | Sem localStorage a resposta e o modo valem só nesta sessão (catch silencioso intencional). | — |
| `{secondaryLabel}` (button) | clique | Placa de vídeo, "Entendi": acknowledgeGpuFallback → graphics:acknowledge-gpu-fallback zera o fallback em userData/gpu-preference.json e o aviso some de todas as telas (Configurações inclusive). Sugestão, "Agora não": só grava a resposta; o modo continua desligado. | se a IPC que dispensa o aviso falhar, o aviso continua e diz que volta na próxima abertura (sem unhandledrejection). | `scripts/canvas-smoke-onboarding.cjs` → `sb2` |
| `aria-label={dismissLabel}` (button) | clique | × com rótulo próprio ("Dispensar aviso da placa de vídeo" ou "Dispensar sugestão do Modo Performance"): mesmo onSecondary do botão secundário. | A mesma do botão secundário (na placa de vídeo, rejeição solta e aviso que volta). | — |

| Lacuna | Risco | Task |
| --- | --- | --- |
| A volta automática de uma placa de vídeo real nunca foi vista: o aviso é medido no app com o estado forjado no processo principal (checarAvisosFlutuantesJuntos). | baixo | `3d591f95-497e-8192-b911-cdb759933401` |

### Aviso de guia do System Design que pede login

- **ID:** `system-design-aviso-login` · **Dono:** `src/features/shared/system-design/SystemDesignLoginNotice.tsx`
- **Persistência:** nenhuma (fila do aviso só no estado do componente; guias já avisados num Set do módulo system-design-sync, por sessão)
- **IPC:** `system-design:sync`
- **Depende de:** `subscribeSystemDesignLoginNeeded (system-design-events)`, `runAutomaticSync (system-design-sync)`, `describeLoginNotice (system-design-presentation)`, `NoticeToast (placement left)`
- **Sobreposição:** NoticeToast na pilha única de avisos (NoticeStackItem → .felixo-notice-stack, no body): à direita embaixo, empilhado com os outros avisos, sem cobrir nenhum. Montado no App: vale no canvas e no chat.
- **Testes:** `scripts/canvas-smoke-paineis.cjs` → `checarAvisoDeLoginDoSystemDesign`, `src/features/shared/system-design/system-design-sync.test.ts`, `electron/services/system-design-ipc-handlers.test.cjs`, `electron/core/git-failure.test.cjs`

| Estado | Quando |
| --- | --- |
| normal | Nenhuma sincronização automática falhou por login nesta sessão: nada aparece. |
| error | A sincronização automática (a da sessão, ao montar a seção System Design, ou a de um projeto, pelo useProjectGuides) voltou com reason "login" num guia: "Um guia do System Design pede login" com o nome do guia (e o projeto, se for de projeto), "Fazer login e sincronizar", "Agora não" e ×. Um aviso por vez; o mesmo guia avisa uma vez por sessão (runAutomaticSync). |
| success | "Fazer login e sincronizar" some com o aviso e sincroniza com interactive: true; o resultado (ou o motivo, se o login não foi concluído) aparece no estado do guia em Configurações. |
| disabled | Sem ponte (fora do app desktop): runAutomaticSync não roda e nada aparece. |

Sem controle próprio: as ações vêm de outros elementos.

### Tela "A interface não conseguiu carregar"

- **ID:** `tela-recuperacao-renderer` · **Dono:** `src/RendererRecoveryBoundary.tsx`
- **Persistência:** nenhuma (o reload relê o canvas salvo pelo processo principal)
- **IPC:** `qa-logger:log`
- **Depende de:** `React error boundary (getDerivedStateFromError, componentDidCatch)`
- **Sobreposição:** Substitui a árvore inteira (h-screen w-screen, bg zinc-950): não há sobreposição; os avisos de hardware e de links somem junto com o App.
- **Testes:** `scripts/canvas-smoke-onboarding.cjs` → `sa10`, `scripts/canvas-smoke-sobreposicoes.cjs` → `checarTelaDeRecuperacao`, `src/RendererRecoveryBoundary.test.ts`

| Estado | Quando |
| --- | --- |
| normal | Sem erro: renderiza o App (canvas, avisos de hardware e menu de links) normalmente. |
| error | Exceção de render não tratada abaixo de main.tsx: tela cheia no lugar do canvas com "Recarregar interface"; a falha vai ao QA Logger (escopo renderer:recovery-boundary). |

| Controle | Gatilho | Efeito | Falha conhecida | Teste |
| --- | --- | --- | --- | --- |
| `Recarregar interface` (button) | clique | window.location.reload(): recarrega só o renderer; processo principal, PTYs e perfil continuam vivos e o canvas é relido do que o main salvou. | Se o erro se repetir no render, a mesma tela volta; não há limite de tentativas nem outro caminho na tela. | — |

## Tasks das lacunas

- `3ce91f95-497e-81c9-8c3b-def9ed09d58c` — 1 lacuna
- `3d591f95-497e-810c-9f26-ff8a3e6e53ce` — 1 lacuna
- `3d591f95-497e-8192-b911-cdb759933401` — 1 lacuna
- `3d691f95-497e-8105-b007-f7767fe10405` — 1 lacuna
- `3d791f95-497e-8139-8417-f90dd73f2777` — 1 lacuna
- `3d791f95-497e-8190-84e0-df5328591a14` — 2 lacunas
- `3d791f95-497e-81bf-a6c7-efef573d87ae` — 2 lacunas
- `3d791f95-497e-81cd-b05c-c9d6370c81a3` — 2 lacunas
- `3db91f95-497e-8136-b7b0-cef894567cda` — 1 lacuna
- `3db91f95-497e-81a7-9554-c9cffa821c63` — 1 lacuna
- `3e291f95-497e-8109-8851-e4ff2193c4db` — 2 lacunas
- `3e691f95-497e-810e-a39b-f26d90a38c8e` — 1 lacuna
- `3e691f95-497e-8116-8cbd-fad2823ce1da` — 1 lacuna
- `3e691f95-497e-81c8-ba05-c3074dc036f0` — 2 lacunas
- `3e791f95-497e-81bd-8e8c-de6f9e16cec5` — 1 lacuna
- `3e891f95-497e-8148-b00e-f27e78767664` — 2 lacunas
- `3e891f95-497e-81b3-8857-da9125ff3f49` — 1 lacuna
- `3e991f95-497e-810b-9f94-ed5201606718` — 1 lacuna
- `3e991f95-497e-812d-b877-e7bb0162a60f` — 1 lacuna
- `3e991f95-497e-815c-845c-da8829970c0c` — 1 lacuna
- `3e991f95-497e-81b4-ac92-d7db960c9ae0` — 1 lacuna
- `3ea91f95-497e-8117-8506-d4abe67709ff` — 1 lacuna
- `3ea91f95-497e-812b-a108-fb89c94fa528` — 1 lacuna
- `3ea91f95-497e-819a-bdd9-fbc178f27b3e` — 1 lacuna
- `3ea91f95-497e-81d9-a3d8-ed3971b18a24` — 3 lacunas
- `3eb91f95-497e-811b-8eb0-e620c6f37e21` — 5 lacunas
- `3eb91f95-497e-8126-8750-d9834c65f306` — 3 lacunas
- `3eb91f95-497e-812e-8dd4-d146f3a07485` — 1 lacuna
- `3eb91f95-497e-8131-9977-f8d21c950c68` — 1 lacuna
- `3eb91f95-497e-813b-9b1e-e0710ab60372` — 1 lacuna
- `3eb91f95-497e-814a-8b2c-e471e09f6ff3` — 3 lacunas
- `3eb91f95-497e-8175-ac71-d0cf6e878ecd` — 1 lacuna
- `3eb91f95-497e-8178-bc58-cd545a4f4cc8` — 2 lacunas
- `3eb91f95-497e-817d-baf1-fbf8f400f399` — 1 lacuna
- `3eb91f95-497e-81b8-a70f-dfce2a446a3e` — 1 lacuna
- `3ec91f95-497e-8112-82f9-fd1b86e3ec7d` — 1 lacuna
- `3ec91f95-497e-8122-a08b-d26d4991acca` — 1 lacuna
- `3ec91f95-497e-818f-b9f2-f9710605c303` — 2 lacunas
- `3ec91f95-497e-81ca-8319-ee657b0b6492` — 7 lacunas
- `3ed91f95-497e-8114-a246-f72c73ae50c4` — 1 lacuna
- `3f291f95-497e-81fe-8670-fe2fc871318d` — 1 lacuna
- `3fa91f95-497e-8126-bc7f-f3ccee646ffa` — 1 lacuna
- `3fa91f95-497e-8168-bbea-d083896f534a` — 1 lacuna
- `3fa91f95-497e-8180-8cf2-ff91cae92ab5` — 1 lacuna
- `3fa91f95-497e-81bd-957e-cc5e13348432` — 1 lacuna
- `3fa91f95-497e-81c7-b322-c403b8f317db` — 1 lacuna
- `3fa91f95-497e-81fc-b87c-e65a5bdce2a5` — 1 lacuna
- `41591f95-497e-8166-84cb-cf8af3736c2b` — 1 lacuna
- `41a91f95-497e-8182-b7f6-eeaf764195c5` — 1 lacuna
- `41b91f95-497e-81c9-b12f-edb0b8ed0b2d` — 1 lacuna
- `41c91f95-497e-8120-9fbf-d6db17ae781b` — 1 lacuna
- `41c91f95-497e-8121-a191-d493fb08519b` — 1 lacuna
- `41c91f95-497e-8165-8cc0-ce2bd685c1a1` — 1 lacuna
- `41c91f95-497e-817e-bb8c-ca6fe5e302a1` — 1 lacuna
- `41c91f95-497e-819e-960e-da118f40bc49` — 1 lacuna
- `41c91f95-497e-81b8-b6ad-e08e93b6e7eb` — 1 lacuna
- `41c91f95-497e-81c1-b8b1-da9cf0c46fcb` — 2 lacunas
- `41c91f95-497e-81c9-bb3a-da2b0c144512` — 1 lacuna
- `41c91f95-497e-81d3-83ab-fc42cd2e80f4` — 1 lacuna
- `41c91f95-497e-81de-8abd-db0dae1455d6` — 1 lacuna
- `41c91f95-497e-81f9-9edf-eb89e07ee070` — 1 lacuna
- `42291f95-497e-8199-99e2-e7703485d803` — 1 lacuna
- `42291f95-497e-81b6-b811-f52c43831eb6` — 2 lacunas

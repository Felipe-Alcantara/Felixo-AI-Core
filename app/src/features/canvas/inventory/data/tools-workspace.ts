import type { CanvasTool } from '../../components/tools/CanvasToolsMenu'
import type { InventoryElement } from '../canvas-inventory-types'

type WorkspaceTool = Extract<CanvasTool, 'search' | 'projects' | 'notes' | 'models' | 'prompts' | 'skills' | 'git'>

const TOOLS = 'src/features/canvas/components/tools'

const SMOKE = 'scripts/canvas-smoke.cjs'
const SMOKE_PROMPTS = 'scripts/canvas-smoke-prompts.cjs'
const SMOKE_ONBOARDING = 'scripts/canvas-smoke-onboarding.cjs'
const SMOKE_CONTAS = 'scripts/canvas-smoke-contas.cjs'

/** Prompts/Skills com a gaveta aberta sem fixá-la. */
const TASK_GAVETA_PROMPTS = '3eb91f95-497e-814a-8b2c-e471e09f6ff3'
/** Matriz visual de viewport, tema, zoom e quantidade de agentes. */
const TASK_MATRIZ_VISUAL = '3ce91f95-497e-81c9-8c3b-def9ed09d58c'
/** Prompts: pty:write falho ao entregar a referência. */
const TASK_PROMPT_PTY_FALHO = '3d791f95-497e-81cd-b05c-c9d6370c81a3'
/** Prompts: clicar Inserir/combinar de verdade no app empacotado. */
const TASK_PROMPT_EMPACOTADO = '3d791f95-497e-81bf-a6c7-efef573d87ae'

const NOVA_SMOKE = '3ec91f95-497e-81ca-8319-ee657b0b6492'

/** Sobreposição comum a todo painel flutuante comum (moldura `CanvasPanel`). */
const PANEL_OVERLAP =
  'CanvasPanel absolute z-20 (z-30 com foco dentro), top-16, left = 1rem + largura viva da sidebar; abaixo da sidebar (26, salvo quando a gaveta aperta e o painel avança sobre ela, até o trilho, em z-30), dos toasts/overlay isBusy (50), dos diálogos (60) e do FelixoSelect (1000); mesmo z da lista Elementos (z-20, direita)'

export const workspaceTools: Record<WorkspaceTool, InventoryElement> = {
  search: {
    id: 'tool-search',
    name: 'Busca de blocos (Pesquisar)',
    layer: 'panel',
    owner: `${TOOLS}/SearchPanel.tsx`,
    states: {
      normal:
        'aberta pelo botão Buscar do rail, pelo campo da barra superior ou por Ctrl/Cmd+K; o campo recebe o foco (useSearchInputFocus), também quando o pedido chega com o painel já aberto ou recolhido (expande e seleciona o termo), e a lista mostra os blocos cujo label, nome de arquivo, texto ou comando contém o termo, com um trecho do texto encontrado',
      empty:
        'termo preenchido sem correspondência: "Nenhum bloco encontrado."; campo vazio: lista vazia, sem aviso',
    },
    controls: [
      {
        locator: 'onClick={() => onFocusNode(hit.id)}',
        kind: 'button',
        effect:
          'focusNode do CanvasView: centraliza o bloco na área livre com zoom 1,2 e marca só ele como selecionado; o painel continua aberto',
        failure:
          'bloco removido entre a busca e o clique: focusNode não acha o nó e não faz nada (sem aviso)',
      },
    ],
    persistence: [
      'nenhuma para o termo (useSearchQuery é useState: fechar o painel apaga a busca)',
      'localStorage felixo:canvas-panel-width:search e felixo:canvas-panel-height:search (moldura)',
    ],
    ipc: [],
    dependsOn: ['useSearchQuery', 'useSearchInputFocus', 'CanvasPanel', 'focusNode (CanvasView)'],
    tests: [
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarBuscaDeBlocos' },
      { file: 'src/features/canvas/components/tools/SearchPanel.test.tsx' },
      { file: SMOKE, check: 'checarFocoAoAbrirFerramenta' },
      { file: SMOKE, check: 'checarPainelNosDoisEixos' },
      { file: SMOKE, check: 'checarElementosAbertosEmViewportsCriticos' },
      { file: SMOKE_ONBOARDING, check: 'sb6' },
    ],
    gaps: [
    ],
    overlap: `${PANEL_OVERLAP}. Porte sm; a largura visual é limitada à viewport em telas estreitas.`,
  },

  projects: {
    id: 'tool-projects',
    name: 'Projetos (lista)',
    layer: 'panel',
    owner: `${TOOLS}/ProjectsPanel.tsx`,
    states: {
      normal:
        'lista de projetos registrados em ordem alfabética (sortProjectsByName) e, abaixo, as pastas abertas para navegar nesta execução; abrir qualquer uma troca a lista pelo navegador de arquivos na mesma moldura (panelId project-browser); no alto, também "Clonar repositório" (tool-clone-repository)',
      loading: 'Adicionar pasta mostra "Adicionando…" enquanto busy',
      empty: 'sem projetos: "Nenhum projeto ainda."; sem pasta aberta, a seção "Pastas abertas" não aparece',
      error: 'falha ao adicionar, remover ou abrir pasta aparece na barra de status',
      pending:
        'remoção em dois toques: a linha vira "Tirar <nome> da lista?" com Remover e Cancelar (pendingRemovalId)',
      disabled: 'Adicionar pasta desabilitado enquanto busy',
    },
    controls: [
      {
        locator: 'onClick={() => void addProject()}',
        kind: 'button',
        effect:
          'projects:pick-folder abre o seletor do sistema; projects:detect-repos registra a pasta (ou cada repositório filho de primeiro nível) com projects:save, pulando caminhos já registrados; relê a lista (projects:list) e avisa o canvas (onProjectsChanged → menu de terminais)',
        failure:
          'cancelar o seletor não faz nada; falha de projects:save ou rejeição de IPC aparece na barra de status',
        disabledWhen: 'busy (adição em andamento)',
      },
      {
        locator: 'onClick={() => void openFolder()}',
        kind: 'button',
        effect:
          'projects:pick-browse-folder abre o seletor do sistema e abre a pasta no navegador de arquivos, sem cadastrá-la como projeto',
        failure: 'cancelar o seletor não faz nada; recusa (raiz do disco) ou rejeição aparece na barra de status',
      },
      {
        locator: 'onClick={() => void removeProject(project.id)}',
        kind: 'button',
        effect:
          'onRemoveFolder → useCanvasProjects.removeProjectFolder: tira o projeto da lista (projects:delete; nada sai do disco), relê a lista e avisa o canvas',
        failure:
          'remoção que falha avisa na barra de status em vez de a releitura mostrar o projeto de volta sem mensagem',
      },
      {
        locator: 'onClick={() => setPendingRemovalId(null)}',
        kind: 'button',
        effect: 'desiste da remoção: a linha volta ao normal (pendingRemovalId = null)',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'onClick={() => browse(project.path, project.name)}',
        kind: 'button',
        effect: 'abre o navegador de arquivos na raiz do projeto',
        failure: 'a falha ao listar aparece dentro do navegador',
      },
      {
        locator: 'onClick={() => setPendingRemovalId(project.id)}',
        kind: 'button',
        effect: 'pede confirmação na própria linha (pendingRemovalId = id), sem window.confirm',
        failure: 'sem falha própria (estado local)',
        disabledWhen: 'transparente até hover/foco (invisível em toque)',
      },
      {
        locator: 'onClick={() => browse(folder)}',
        kind: 'button',
        effect: 'reabre no navegador de arquivos uma pasta já escolhida no seletor nesta execução',
        failure: 'pasta que sumiu do disco: a falha ao listar aparece dentro do navegador',
      },
    ],
    persistence: [
      'processo principal: lista de projetos (projects:save / projects:delete), a mesma do menu de terminais',
      'pastas abertas para navegar ficam só na memória do processo principal (até fechar o app ou limpar o canvas)',
      'localStorage felixo:canvas-panel-width:projects e felixo:canvas-panel-height:projects',
    ],
    ipc: [
      'projects:list',
      'projects:pick-folder',
      'projects:pick-browse-folder',
      'projects:detect-repos',
      'projects:save',
      'projects:delete',
    ],
    dependsOn: [
      'useCanvasProjects (removeProjectFolder, reloadProjects)',
      'sortProjectsByName',
      'FolderBrowser',
      'CanvasPanel',
    ],
    tests: [
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarProjetos' },
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarNotas' },
      { file: 'src/features/shared/ipc/ipc-failures.test.ts' },
      { file: `${TOOLS}/projects-panel-order.test.ts` },
      { file: 'src/features/canvas/hooks/useCanvasProjects.test.ts' },
      { file: 'electron/services/projects-ipc-handlers.test.cjs' },
      { file: 'electron/services/projects-path-security.test.cjs' },
    ],
    gaps: [
    ],
    overlap: `${PANEL_OVERLAP}. Porte md; lista e navegador dividem a mesma moldura (trocar de vista não reanima nem refaz o foco)`,
  },

  notes: {
    id: 'tool-notes',
    name: 'Notas (blocos do canvas e notas salvas)',
    layer: 'panel',
    owner: `${TOOLS}/NotesPanel.tsx`,
    states: {
      normal:
        'quatro listas dos blocos do canvas (nota, desenho, Excalidraw, diagrama) com botão de criar, e as notas salvas compartilhadas com o chat, editáveis no lugar',
      empty:
        'cada lista tem seu aviso: "Nenhum bloco de nota no canvas.", "Nenhum bloco de desenho no canvas.", "Nenhum bloco Excalidraw no canvas.", "Nenhum bloco de diagrama no canvas.", "Nenhuma nota salva ainda." — este também quando notes:list falha (erro mascarado)',
      pending:
        'edição de título ou conteúdo de nota salva espera 500 ms (SAVE_DEBOUNCE_MS) antes do notes:save; fechar o painel ou o app (pagehide) grava o pendente na hora',
    },
    controls: [
      {
        locator: 'onClick={onAddNote}',
        kind: 'button',
        effect:
          'cria um bloco de nota vazio no canvas (addNode note), o mesmo fluxo do botão da barra; o bloco entra na lista de cima',
        failure: 'sem falha própria no painel; a gravação do bloco é a do canvas',
      },
      {
        locator: 'title="Centralizar esta nota no canvas"',
        kind: 'button',
        effect: 'focusNode: centraliza o bloco de nota com zoom 1,2 e seleciona só ele',
        failure: 'bloco removido entre o render e o clique: nada acontece',
      },
      {
        locator: 'onClick={onAddDrawing}',
        kind: 'button',
        effect: 'cria um bloco de desenho leve vazio no canvas (addNode drawing)',
        failure: 'sem falha própria no painel; a gravação do bloco é a do canvas',
      },
      {
        locator: '<Pencil size={16}',
        kind: 'button',
        effect: 'focusNode: centraliza o bloco de desenho leve e seleciona só ele',
        failure: 'bloco removido entre o render e o clique: nada acontece',
      },
      {
        locator: 'onClick={onAddExcalidrawDrawing}',
        kind: 'button',
        effect:
          'cria um bloco Excalidraw vazio no canvas (addNode excalidrawDrawing); o Excalidraw carrega sob demanda dentro do bloco',
        failure: 'falha do chunk do Excalidraw aparece no bloco, não no painel',
      },
      {
        locator: '<PenTool size={16}',
        kind: 'button',
        effect: 'focusNode: centraliza o bloco Excalidraw e seleciona só ele',
        failure: 'bloco removido entre o render e o clique: nada acontece',
      },
      {
        locator: 'onClick={onAddDiagram}',
        kind: 'button',
        effect: 'cria um bloco Diagrama vazio no canvas (addNode diagram)',
        failure: 'sem falha própria no painel; a gravação do bloco é a do canvas',
      },
      {
        locator: '<Network size={16}',
        kind: 'button',
        effect: 'focusNode: centraliza o bloco Diagrama e seleciona só ele',
        failure: 'bloco removido entre o render e o clique: nada acontece',
      },
      {
        locator: 'onClick={() => void addSavedNote()}',
        kind: 'button',
        effect: 'grava "Nova nota" com notes:save e só então a acrescenta à lista de notas salvas',
        failure:
          'falha de notes:save aparece no painel e a nota só entra na lista se foi gravada',
      },
      {
        locator: 'aria-label="Remover nota"',
        kind: 'button',
        effect:
          'cancela o salvamento pendente da nota, chama notes:delete e tira a nota da lista, sem confirmação',
        failure:
          'falha de notes:delete aparece no painel e a nota continua na lista',
      },
    ],
    persistence: [
      'processo principal: notas salvas (notes:save / notes:delete), as mesmas do chat',
      'canvas salvo: blocos nota, desenho, Excalidraw e diagrama criados pelos botões Novo',
      'localStorage felixo:canvas-panel-width:notes e felixo:canvas-panel-height:notes',
    ],
    ipc: ['notes:list', 'notes:save', 'notes:delete'],
    dependsOn: ['CanvasPanel', 'addNode (CanvasView)', 'focusNode (CanvasView)'],
    tests: [{ file: 'src/features/shared/ipc/ipc-failures.test.ts' }, { file: 'src/features/canvas/services/debounced-save-queue.test.ts' }],
    gaps: [
    ],
    overlap: `${PANEL_OVERLAP}. Porte sm; o conteúdo rola por dentro (overflow-auto)`,
  },

  models: {
    id: 'tool-models',
    name: 'Modelos configurados',
    layer: 'panel',
    owner: `${TOOLS}/ModelsPanel.tsx`,
    states: {
      normal:
        'lista dos modelos configurados (nome, CLI e comando), só leitura e remover; criar continua no fluxo do chat',
      empty:
        '"Nenhum modelo configurado." — também enquanto models:list não respondeu e quando falhou (não há estado de carregando nem de erro)',
    },
    controls: [
      {
        locator: 'onClick={() => void removeModel(model.id)}',
        kind: 'button',
        effect: 'models:delete sem confirmação e relê a lista (models:list): o modelo some',
        failure:
          'falha ao remover ou ao recarregar a lista aparece no painel',
      },
    ],
    persistence: [
      'processo principal: modelos (models:delete), os mesmos do chat',
      'localStorage felixo:canvas-panel-width:models e felixo:canvas-panel-height:models',
    ],
    ipc: ['models:list', 'models:delete'],
    dependsOn: ['CanvasPanel'],
    tests: [
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarModelos' },
      { file: 'src/features/shared/ipc/ipc-failures.test.ts' },
    ],
    gaps: [],
    overlap: `${PANEL_OVERLAP}. Porte sm`,
  },

  prompts: {
    id: 'tool-prompts',
    name: 'Prompts (catálogo de automações)',
    layer: 'panel',
    owner: `${TOOLS}/PromptsPanel.tsx`,
    states: {
      normal:
        'catálogo agrupado por escopo (presets do app + personalizados) com filtro por texto; marcar vários monta uma única tarefa; presets só se editam pelo detalhe (Ver)',
      empty:
        'filtro sem correspondência: os grupos somem sem aviso; sem seleção: "Nenhum prompt selecionado."',
      pending:
        'Inserir/Enviar conjunto aguardando a confirmação real do PTY: "Enviando…" e o botão travado (pendingId); rascunho sendo criado: "Criando…"',
      success:
        'retorno role=status com data-felixo-delivery-feedback: sent "Digitado no terminal aberto. Revise e aperte Enter para enviar.", sent-inline (fallback sem arquivo de contexto, com aviso no bloco), copied "Sem terminal aberto — copiado para a área de transferência."; some em 2,5 s',
      error:
        'failed: "O terminal não confirmou o recebimento. Tente novamente." e o botão vira "Tentar de novo" até nova tentativa; gravação falha: "Não foi possível salvar este prompt. Tente novamente." por 2,5 s; lista que não carrega: aviso de que os prompts continuam guardados; rascunho recusado: mensagem do createCustomAutomation abaixo dele',
      disabled:
        'Novo prompt com rascunho aberto; Enviar conjunto sem seleção ou enviando; Inserir enquanto aquele prompt envia; Criar prompt enquanto cria',
    },
    controls: [
      {
        locator: 'onClick={startCustomAutomation}',
        kind: 'button',
        effect: 'abre o rascunho local "Novo prompt" (escopo chat) acima da lista; nada é gravado ainda',
        failure: 'sem falha própria (estado local)',
        disabledWhen: 'já há um rascunho aberto (sem estilo visual de desabilitado)',
      },
      {
        locator: 'onClick={() => openGenerator(null)}',
        kind: 'button',
        effect:
          'abre o gerador de prompts (PromptGeneratorForm) acima da lista: objetivo, contexto, formato de saída e, recolhidos, restrições e critério de aceite viram um prompt por modelo (montarPrompt), sem IA e sem rede, numa prévia editável; fecha o rascunho de Novo prompt',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'onClick={() => openGenerator(prompt)}',
        kind: 'button',
        effect: 'reabre o gerador com os campos de origem gravados no prompt (generator_fields); salvar atualiza esse mesmo prompt',
        failure: 'sem falha própria (estado local)',
        disabledWhen: 'só aparece em prompt personalizado que nasceu no gerador',
      },
      {
        locator: 'aria-label="Cancelar novo prompt"',
        kind: 'button',
        effect: 'descarta o rascunho sem gravar',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'value={draft.scope}',
        kind: 'select',
        effect: 'muda o escopo do rascunho (updateDraft); só vale ao criar',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'onClick={() => void createDraftAutomation()}',
        kind: 'button',
        effect:
          'createCustomAutomation recusa texto vazio ("Preencha o texto do prompt para criá-lo."); senão automations:save e, com ok, o prompt entra na lista e o rascunho fecha',
        failure:
          'IPC recusado ou rejeitado: "Não foi possível criar este prompt. Tente novamente." abaixo do rascunho, que continua aberto',
        disabledWhen: 'criação em andamento (isCreatingDraft)',
      },
      {
        locator: 'onClick={() => setSelectedIds(new Set())}',
        kind: 'button',
        effect: 'Desmarcar todos: esvazia a seleção, que fica gravada (localStorage) e volta igual ao reabrir o painel ou o app',
        failure: 'sem armazenamento, a seleção vale só até fechar o painel',
        disabledWhen: 'some sem nenhum prompt marcado',
        test: { file: 'src/features/canvas/components/tools/PromptsPanel.test.tsx' },
      },
      {
        locator: 'onClick={() => void insertSelected()}',
        kind: 'button',
        effect:
          'composeSelectedPromptInsertion junta os marcados na ordem do catálogo e insertPrompt digita no terminal expandido, sem Enter, pelo arquivo de contexto (context-file:write) + pty:write; o cartão do bloco mostra os nomes combinados; sem terminal expandido, copia',
        failure:
          'PTY sem confirmação: "Tentar de novo" + aviso em vermelho; sem terminal aberto, clipboard que rejeita ou não existe vira o aviso em vermelho (\'failed\')',
        disabledWhen: 'nenhum prompt marcado ou envio em andamento',
        test: { file: SMOKE_PROMPTS, check: 'combinacao' },
      },
      {
        locator: 'onClick={() => setDetailId(prompt.id)}',
        kind: 'button',
        effect: 'troca a lista pelo detalhe do preset (PromptDetailPanel, panelId prompt-detail) na mesma moldura',
        failure: 'sem falha própria (estado local)',
        disabledWhen: 'só aparece em presets',
      },
      {
        locator: 'onClick={() => void exportPrompts()}',
        kind: 'button',
        effect:
          'salva como .md (cabeçalho YAML com id, name, scope, description, updatedAt, origem e, nos prompts do gerador, gerador com os campos de origem + o texto intacto) os prompts marcados, ou o catálogo inteiro se nenhum estiver marcado: um prompt abre "Salvar como" (files:save-text); vários pedem uma pasta (files:save-text-folder) e nunca sobrescrevem arquivo existente',
        failure:
          'recusa ou erro do processo principal: a mensagem aparece em vermelho (role=status) acima da lista; cancelar o diálogo não mostra nada',
      },
      {
        locator: 'data-felixo-prompt-insert',
        kind: 'button',
        effect:
          'digita o prompt no terminal expandido sem Enter (autoSubmit false): grava o arquivo de contexto (context-file:write) e escreve a referência no PTY (pty:write); o cartão do bloco mostra o nome (data-felixo-last-prompt) e o canvas grava só a metadata (lastPromptInsertion); sem terminal expandido, copia o texto',
        failure:
          'PTY sem confirmação: "Tentar de novo" com aviso em vermelho; pasta de contexto indisponível: entrega inline (sent-inline) com aviso no bloco; clipboard que rejeita ou não existe vira o aviso em vermelho (nunca "copiado" sem copiar)',
        disabledWhen: 'aquele prompt está enviando',
        test: { file: SMOKE_PROMPTS, check: 'catalogo' },
      },
      {
        locator: 'aria-label="Remover prompt"',
        kind: 'button',
        effect: 'cancela o salvamento pendente, chama automations:delete e tira o prompt da lista, sem confirmação',
        failure: 'falha ao apagar a automação avisa na barra de status e ela continua na lista',
        disabledWhen: 'só aparece em prompts personalizados',
      },
      {
        locator: 'value={prompt.scope}',
        kind: 'select',
        effect: 'muda o escopo de um prompt personalizado; grava com debounce de 500 ms (automations:save) e o prompt muda de grupo',
        failure: '"Não foi possível salvar este prompt. Tente novamente." por 2,5 s no item; fechar antes de 500 ms grava o pendente na hora',
      },
    ],
    persistence: [
      'processo principal: prompts personalizados e edições de preset (automations:save / automations:delete)',
      'arquivos .md que a pessoa exporta ficam onde ela escolher; importar grava pelos mesmos automations:save',
      'canvas salvo: lastPromptInsertion do bloco de terminal (nome e origem, sem o corpo)',
      'arquivo temporário de contexto em <userData>/context-deliveries (context-file:write)',
      'localStorage felixo:canvas-panel-width:prompts e felixo:canvas-panel-height:prompts',
      'localStorage felixo-ai-core.prompts-selected (prompts marcados); nenhuma para filtro e rascunho',
    ],
    ipc: ['automations:list', 'automations:save', 'automations:delete', 'context-file:write', 'pty:write', 'files:save-text', 'files:save-text-folder'],
    dependsOn: [
      'CanvasPanel',
      'insertPrompt (CanvasView)',
      'terminal-session-store.sendText',
      'prompt-overrides',
      'prompt-composition',
      'prompt-delivery-feedback',
      'custom-automation-creation',
      'prompt-markdown',
      'PromptImportPreview',
      'PromptGeneratorForm',
      'defaultAutomations',
      'FelixoSelect',
    ],
    tests: [
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarPromptEditadoNaLinha' },
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarPrompts' },
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarPromptsEmMarkdown' },
      { file: 'src/features/canvas/components/tools/PromptsPanel.test.tsx' },
      { file: 'src/features/shared/ipc/ipc-failures.test.ts' },
      { file: SMOKE_PROMPTS, check: 'catalogo' },
      { file: SMOKE_PROMPTS, check: 'combinacao' },
      { file: SMOKE_PROMPTS, check: 'fallback' },
      { file: SMOKE_PROMPTS, check: 'semTerminalAberto' },
      { file: 'src/features/canvas/terminal/prompt-origins-e2e.test.ts' },
      { file: 'src/features/canvas/services/prompt-composition.test.ts' },
      { file: 'src/features/canvas/services/prompt-delivery-feedback.test.ts' },
      { file: 'src/features/canvas/services/prompt-overrides.test.ts' },
      { file: 'src/features/canvas/services/custom-automation-creation.test.ts' },
      { file: 'src/features/canvas/services/prompt-markdown.test.ts' },
      { file: 'electron/services/file-export-ipc-handlers.test.cjs' },
      { file: 'src/features/shared/data/automations.test.ts' },
      { file: 'src/features/shared/types/prompt-insertion.test.ts' },
    ],
    gaps: [
      {
        what: 'com a gaveta aberta, clicar na sidebar a fecha (o smoke precisa fixá-la)',
        risk: 'médio',
        task: TASK_GAVETA_PROMPTS,
      },
      {
        what: 'o retorno failed ("Tentar de novo") nunca é exercitado: o smoke cobre sent, sent-inline e copied',
        risk: 'médio',
        task: TASK_PROMPT_PTY_FALHO,
      },
      {
        what: 'Inserir e Enviar conjunto só foram clicados com a CLI roteirizada do smoke, não no app empacotado com CLI real',
        risk: 'médio',
        task: TASK_PROMPT_EMPACOTADO,
      },
    ],
    overlap: `${PANEL_OVERLAP}. Porte xl (o mais largo); disputa largura com a gaveta fixada; em janela pequena a lista Elementos vai para o puck`,
  },

  skills: {
    id: 'tool-skills',
    name: 'Skills (biblioteca e skills próprias)',
    layer: 'panel',
    owner: `${TOOLS}/SkillsPanel.tsx`,
    states: {
      normal:
        'seção "Skills do sistema" (biblioteca do app + terceiros, a lista que todo agente novo recebe) com Ativar, ocultar, checkbox "Usar skills de terceiros" e a lista de ocultas recolhível; abaixo, as skills próprias da pessoa',
      empty:
        'sem skills próprias: "Nenhuma skill sua ainda — …"; sem ocultas: "Nenhuma skill oculta. …"',
      success:
        'Ativar: retorno role=status "Digitada no terminal aberto. Revise e aperte Enter para enviar." ou "Sem terminal aberto — copiada para a área de transferência." por 2,5 s',
      error:
        'Ativar sem confirmação do PTY: "O terminal não confirmou o recebimento. Tente novamente." até nova tentativa; canvas:set-skills-settings recusado: role=alert com a mensagem (erroSistema)',
      disabled: 'Salvar sem nome ou sem caminho',
    },
    controls: [
      {
        locator: 'onClick={startNew}',
        kind: 'button',
        effect: 'abre o formulário (nome, caminho, descrição) com foco no nome',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'onClick={() => void saveDraft()}',
        kind: 'button',
        effect:
          'nova: acrescenta a skill; edição: substitui; grava a lista com canvas:set-skills, relê o catálogo (canvas:list-available-skills) e avisa o CanvasView (onCatalogChange → availableSkillsRef) para o próximo agente já nascer com ela',
        failure:
          'a lista local só muda depois de canvas:set-skills gravar; falha restaura a lista e avisa na barra de status',
        disabledWhen: 'nome ou caminho vazio',
      },
      {
        locator: 'Cancelar',
        kind: 'button',
        effect: 'fecha o formulário e descarta o rascunho',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'data-felixo-skill-activate',
        kind: 'button',
        effect:
          'buildSkillActivationPrompt: digita no terminal expandido, sem Enter, a instrução de ler o arquivo da skill (context-file:write + pty:write); o cartão do bloco mostra o nome e o canvas grava lastPromptInsertion com source skill; sem terminal, copia',
        failure:
          'PTY sem confirmação: aviso em vermelho até nova tentativa; rejeição e clipboard recusado viram o aviso em vermelho; sem estado "enviando" nem trava de duplo clique',
        test: { file: SMOKE_PROMPTS, check: 'skill' },
      },
      {
        locator: 'data-skill-action="ocultar"',
        kind: 'button',
        effect:
          'leva o foco ao mesmo botão da linha vizinha (ou a "Ocultas"), grava hiddenBuiltinIds com canvas:set-skills-settings e relê o catálogo: a skill sai da lista dos agentes novos',
        failure:
          'recusa: role=alert com a mensagem (ou "Não foi possível salvar a configuração das skills.") e o catálogo relido mostra o que está gravado',
      },
      {
        locator: 'aria-controls={listaOcultasId}',
        kind: 'button',
        effect: 'abre/fecha a lista de skills ocultas (aria-expanded)',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'data-skill-action="restaurar"',
        kind: 'button',
        effect:
          'tira o id de hiddenBuiltinIds (canvas:set-skills-settings) e relê o catálogo: a skill volta à lista dos agentes',
        failure: 'recusa: role=alert com a mensagem e o catálogo relido',
      },
      {
        locator: 'title="Ativar: enviar ao terminal aberto (ou copiar)"',
        kind: 'button',
        effect:
          'mesma ativação da biblioteca para uma skill própria: digita a instrução no terminal expandido sem Enter, ou copia',
        failure:
          'PTY sem confirmação: aviso em vermelho na linha; rejeição do clipboard vira o aviso em vermelho; sem trava de duplo clique',
      },
      {
        locator: 'onClick={() => startEdit(skill)}',
        kind: 'button',
        effect: 'abre o formulário preenchido com a skill (editingId)',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'onClick={() => void removeSkill(skill.id)}',
        kind: 'button',
        effect: 'tira a skill da lista e grava com canvas:set-skills, sem confirmação; relê o catálogo',
        failure: 'falha de canvas:set-skills restaura a lista e avisa na barra de status',
      },
    ],
    persistence: [
      'processo principal: skills próprias (canvas:set-skills) e configuração da biblioteca — terceiros e ocultas (canvas:set-skills-settings)',
      'canvas salvo: lastPromptInsertion do bloco de terminal ao ativar',
      'memória do CanvasView: availableSkillsRef (lista que o próximo agente recebe)',
      'localStorage felixo:canvas-panel-width:skills e felixo:canvas-panel-height:skills',
    ],
    ipc: [
      'canvas:get-skills',
      'canvas:set-skills',
      'canvas:list-available-skills',
      'canvas:set-skills-settings',
      'context-file:write',
      'pty:write',
    ],
    dependsOn: [
      'CanvasPanel',
      'activateSkill (CanvasView)',
      'skills-panel-catalog (readSkillsCatalog, hideSkillId, restoreSkillId)',
      'describeSkillActivationFeedback',
      'terminal-session-store.sendText',
    ],
    tests: [
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarSkills' },
      { file: 'src/features/shared/ipc/ipc-failures.test.ts' },
      { file: SMOKE_PROMPTS, check: 'skill' },
      { file: SMOKE_PROMPTS, check: 'gravado' },
      { file: `${TOOLS}/skills-panel-catalog.test.ts` },
      { file: 'electron/services/canvas-ipc-handlers.test.cjs' },
      { file: 'src/features/canvas/services/prompt-delivery-feedback.test.ts' },
      { file: 'src/features/canvas/terminal/prompt-origins-e2e.test.ts' },
    ],
    gaps: [
      {
        what: 'mesma disputa do Prompts: com a gaveta aberta e sem fixá-la, clicar na sidebar fecha a gaveta',
        risk: 'médio',
        task: TASK_GAVETA_PROMPTS,
      },
    ],
    overlap: `${PANEL_OVERLAP}. Porte sm; a lista do sistema tem max-h-40 com rolagem interna e respiro para o anel de foco`,
  },

  git: {
    id: 'tool-git',
    name: 'Source Control (Git)',
    layer: 'panel',
    owner: `${TOOLS}/GitPanel.tsx`,
    states: {
      normal:
        'variante workspace, no desenho do GitHub Desktop: cabeçalho (GitRepoBar); à esquerda as abas Alterações (arquivos marcáveis, título, descrição, "Commit em <branch>") e Histórico; à direita o diff do arquivo ou o commit escolhido; explorador do repositório opcional, fechado de início. Lembra o último repositório aberto e relê quando a janela volta a ter foco',
      empty:
        'sem repositório: "Escolha um projeto ou abra uma pasta para ver o Git dela."; pasta sem git: aviso e "Criar repositório (git init)"; repositório limpo: "Sem alterações pendentes."',
      loading:
        'Atualizar gira (felixo-spin) enquanto busy; explorador "Lendo o repositório…", histórico "Lendo o histórico…", leitor "Lendo diferenças…" (só ao abrir outro arquivo, não ao reler o mesmo)',
      error:
        'git:get-summary ou ação recusada: texto em vermelho (role="alert") com a mensagem do git, já sem segredo, ou o fallback; a tela é relida depois da recusa',
      success: 'saída de fetch/pull/push/commit/troca de branch aparece como aviso (felixo-scm-notice) quando não há erro',
      disabled:
        'Commit travado enquanto busy, sem título, sem arquivo marcado ou com conflito de merge; demais ações travadas enquanto busy',
    },
    controls: [
      {
        locator: 'onClick={() => void initRepo()}',
        kind: 'button',
        effect: 'window.confirm e git:init na pasta escolhida (só pasta do seletor ou de projeto cadastrado, e fora de outro repositório); depois abre o repositório',
        failure: 'cancelar não faz nada; recusa: mensagem do git ou "Falha ao criar o repositório." em vermelho',
        disabledWhen: 'só em pasta sem git; travado enquanto busy',
      },
      {
        locator: 'onClick={() => setView(\'changes\')}',
        kind: 'button',
        effect: 'coluna da esquerda mostra os arquivos alterados e a caixa do commit; a direita, o diff do arquivo',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'onClick={() => setView(\'history\')}',
        kind: 'button',
        effect: 'coluna da esquerda mostra o histórico (GitHistory); a direita, o commit escolhido (GitCommitView), o mais novo de início',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'type="submit" disabled={busy || Boolean(blocked)}',
        kind: 'button',
        effect:
          'git:commit só com os arquivos marcados, o título aparado e a descrição; relê status, árvore, histórico e branches e limpa os campos',
        failure:
          'recusa (conflito, lista que mudou, hook): mensagem em vermelho, a tela é relida e o texto digitado fica para tentar de novo',
        disabledWhen: 'busy, título vazio, nenhum arquivo marcado ou conflito de merge',
      },
    ],
    persistence: [
      'repositório git no disco: init, commit, branch e remoto (fetch/pull/push)',
      'localStorage felixo:git:repos: último repositório e as até 8 pastas abertas',
      'nenhuma para aba, arquivos desmarcados, filtro e explorador (fechar o painel zera)',
      'sem chave de largura/altura: a variante workspace não tem alças',
    ],
    ipc: [
      'projects:list',
      'projects:pick-folder',
      'git:resolve-folder',
      'git:init',
      'git:get-summary',
      'git:list-files',
      'git:list-branches',
      'git:switch-branch',
      'git:create-branch',
      'git:get-log',
      'git:get-file-diff',
      'git:read-file',
      'git:discard-file',
      'git:fetch',
      'git:pull',
      'git:push',
      'git:commit',
    ],
    dependsOn: [
      'CanvasPanel (variant workspace)',
      'useCanvasSurfaces (reportPanelWidth)',
      'parseStatusEntries',
      'repo-tree (buildRepoTree, dirsWithChanges, ancestorPaths)',
      'GitRepoBar',
      'GitExplorer',
      'GitChangesList',
      'GitHistory',
      'GitCommitView',
      'GitDiffView',
    ],
    tests: [
      { file: `${TOOLS}/GitPanel.test.tsx` },
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarSourceControl' },
      { file: 'src/features/shared/ipc/ipc-failures.test.ts' },
      { file: 'scripts/canvas-smoke-sobreposicoes.cjs', check: 'checarGitEAvisoDeClisComGavetaAberta' },
      { file: `${TOOLS}/CanvasPanel.test.tsx` },
      { file: `${TOOLS}/git-status.test.ts` },
      { file: `${TOOLS}/repo-tree.test.ts` },
      { file: `${TOOLS}/git-diff.test.ts` },
      { file: 'electron/services/git-service.test.cjs' },
      { file: 'electron/services/git-ipc-handlers.test.cjs' },
      { file: 'electron/services/git-secret-redaction.test.cjs' },
    ],
    gaps: [],
    overlap:
      'variante workspace: absolute z-20 (z-30 com foco), top-4, left = 1rem + sidebar, right = inspector + 16 px, altura toda (maxHeight); reporta a largura ao coordenador (reportPanelWidth) e deixa a faixa mínima de canvas (MIN_CANVAS_STRIP 160 px); com a gaveta aberta divide a largura com ela (piso de 260 px) e, sem largura para sidebar + painel + gaveta, avança sobre a sidebar até o trilho; recolhido vira coluna de 44 px',
  },
}

export const workspaceToolSurfaces: InventoryElement[] = [
  {
    id: 'tool-project-files',
    name: 'Navegador de arquivos (árvore, lista e grade)',
    layer: 'panel',
    owner: `${TOOLS}/FolderBrowser.tsx`,
    states: {
      normal:
        'caminho clicável, troca de visualização (árvore, lista com tamanho/data/tipo, grade com miniatura), ordem, ocultos, filtro e a barra de ações do item escolhido; só o que está à vista é desenhado',
      loading: '"Carregando…" com spinner na pasta atual ou, na árvore, dentro da pasta aberta',
      empty: '"Pasta vazia.", "Nenhum item com esse nome." ou "Esta pasta só tem itens ocultos."',
      error:
        'projects:list-directory com ok=false: mensagem no lugar da lista; text-file:open-in-project recusado ou sem editor de terminal: mensagem na barra de ações',
    },
    controls: [
      {
        locator: 'aria-label="Voltar para a pasta anterior"',
        kind: 'button',
        effect: 'sobe um nível; na raiz volta à lista de projetos',
        failure: 'a falha ao listar aparece no lugar da lista',
      },
      {
        locator: "onClick={() => navigate(segments.slice(0, index).join('/'))}",
        kind: 'button',
        effect: 'trecho do caminho: vai direto para aquela pasta',
        failure: 'a falha ao listar aparece no lugar da lista',
      },
      {
        locator: 'onClick={() => changePrefs({ view })}',
        kind: 'button',
        effect: 'escolhe árvore, lista ou grade de ícones; a escolha fica lembrada',
        failure: 'sem armazenamento, vale só até fechar o painel',
      },
      {
        locator: 'onClick={() => changePrefs({ descending: !prefs.descending })}',
        kind: 'button',
        effect: 'inverte a ordem (o campo "Ordenar por" escolhe nome, data, tamanho ou tipo; pastas sempre primeiro)',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'onClick={() => changePrefs({ showHidden: !prefs.showHidden })}',
        kind: 'button',
        effect: 'mostra ou esconde os ocultos (nome com ponto no início, node_modules, thumbs.db, desktop.ini)',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'changePrefs(prefs.sortKey === key ?',
        kind: 'button',
        effect: 'cabeçalho de coluna da lista: ordena por ela; tocar de novo inverte',
        failure: 'sem falha própria (estado local)',
        disabledWhen: 'só existe na lista; colunas somem em painel estreito',
      },
      {
        locator: "role={tree ? 'treeitem' : undefined}",
        kind: 'button',
        effect:
          'linha da árvore ou da lista: um clique entra na pasta (na árvore, abre ou fecha) ou escolhe o arquivo; duplo clique roda o binário ou abre o texto no editor de terminal',
        failure: 'sem editor: mensagem na barra de ações',
      },
      {
        locator: '<Thumbnail rootPath={root.path} entry={entry} />',
        kind: 'button',
        effect: 'item da grade: mesmo clique e duplo clique da linha; imagem pede miniatura (projects:thumbnail)',
        failure: 'sem miniatura fica o ícone',
      },
      {
        locator: 'onClick={() => navigate(selected.relativePath)}',
        kind: 'button',
        effect: '"Entrar": abre a pasta escolhida na árvore',
        failure: 'a falha ao listar aparece no lugar da lista',
        disabledWhen: 'só com uma pasta escolhida (árvore)',
      },
      {
        locator: 'onClick={() => void editInTerminal(selected)}',
        kind: 'button',
        effect: 'pede o editor (text-file:resolve-editor) e abre um terminal com ele e o arquivo, fechando o painel',
        failure: 'sem editor: "Nenhum editor de terminal disponível." (ou a mensagem do processo principal)',
        disabledWhen: 'só com arquivo de texto escolhido',
      },
      {
        locator: 'onClick={() => run(selected)}',
        kind: 'button',
        effect:
          'cria um bloco de terminal cujo processo é o arquivo (buildRunCommand), rótulo "<arquivo> · <pasta>", cwd = pasta do arquivo, e fecha o painel',
        failure: 'sem falha própria no painel: erro ao iniciar aparece no bloco de terminal criado',
        disabledWhen: 'só com arquivo que canRunProjectFile aceita',
      },
      {
        locator: 'onClick={() => void openInCanvas(selected.entry)}',
        kind: 'button',
        effect:
          'text-file:open-in-project autoriza o arquivo (projeto ou pasta aberta); com ok, cria um bloco de arquivo no canvas e fecha o painel',
        failure: 'recusa: mensagem do processo principal ou "Não foi possível abrir o arquivo."',
        disabledWhen: 'só com arquivo escolhido',
      },
    ],
    persistence: [
      'localStorage felixo:file-browser (vista, ordem, ocultos)',
      'canvas salvo: blocos de terminal ou de arquivo criados pelo navegador',
      'localStorage felixo:canvas-panel-width:project-browser e felixo:canvas-panel-height:project-browser',
      'nenhuma para a pasta navegada (reabrir o painel volta à lista)',
    ],
    ipc: [
      'projects:list-directory',
      'projects:thumbnail',
      'text-file:open-in-project',
      'text-file:resolve-editor',
    ],
    dependsOn: [
      'folder-view (buildRows, visibleRange)',
      'buildRunCommand',
      'canRunProjectFile',
      'resolveProjectFileClick',
      'runFileInTerminal / openTextFileNode (CanvasView)',
      'OpenInVsCodeButton',
    ],
    tests: [
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarProjetos' },
      { file: `${TOOLS}/FolderBrowser.test.tsx` },
      { file: `${TOOLS}/folder-view.test.ts` },
      { file: 'src/features/canvas/services/project-file-action.test.ts' },
      { file: 'src/features/canvas/services/run-file-command.test.ts' },
      { file: 'src/features/canvas/components/terminal-open-file.test.ts' },
      { file: 'electron/services/projects-ipc-handlers.test.cjs' },
    ],
    gaps: [
    ],
    overlap: `${PANEL_OVERLAP}. Porte lg; o caminho e a barra de ações ficam presos no alto e embaixo da moldura`,
  },
  {
    id: 'tool-prompts-import',
    name: 'Prompts — prévia da importação de .md',
    layer: 'panel',
    owner: `${TOOLS}/PromptImportPreview.tsx`,
    states: {
      normal:
        'aparece no topo do painel Prompts depois de "Importar .md" (arquivos, o seletor aceita vários) ou "Importar pasta" (todos os .md da pasta, o resto é ignorado): uma linha por arquivo com nome, tópico, situação (novo, já existe com mudanças, já existe igual, não pode ser importado) e a ação; nada é gravado antes de confirmar',
      empty: 'sem .md na escolha, mais de 200 arquivos ou todos acima de 1 MB: a prévia nem abre e um aviso em vermelho aparece no painel',
      pending: 'confirmação gravando um a um (automations:save): "Importando…" e os botões travados',
      success: 'aviso no painel: "N prompts importados."; os prompts entram ou se atualizam na lista',
      error: 'arquivo inválido (tópico inexistente, corpo vazio, cabeçalho aberto, id repetido na mesma importação) fica na prévia com o motivo e só pode ser pulado; falha ao gravar: "N importados; M não puderam ser salvos."',
      disabled: 'Importar com nada a gravar (tudo em Pular); os dois botões enquanto importa',
    },
    controls: [
      {
        locator: 'aria-label={`O que fazer com',
        kind: 'select',
        effect:
          'escolhe a ação do arquivo: novo cria ou pula; já existe com mudanças sobrescreve (mantém o id, então o histórico de inserções não perde a referência), mantém os dois (cria outro id, nome com "(importado)") ou pula; igual pula por padrão',
        failure: 'sem falha própria (estado local)',
        disabledWhen: 'só aparece em arquivo válido',
      },
      {
        locator: 'onClick={onCancel}',
        kind: 'button',
        effect: 'fecha a prévia sem gravar nada',
        failure: 'sem falha própria (estado local)',
        disabledWhen: 'importação em andamento',
      },
      {
        locator: 'data-felixo-prompt-import-confirm',
        kind: 'button',
        effect: 'grava cada arquivo não pulado por automations:save (id do arquivo mantido ao criar e ao sobrescrever; sem id, gera um) e atualiza a lista',
        failure: 'IPC recusado ou rejeitado em um arquivo: os demais seguem e o aviso conta quantos falharam',
        disabledWhen: 'nada a gravar (tudo em Pular) ou importando',
      },
    ],
    persistence: ['processo principal: automations:save (o mesmo dos prompts personalizados)', 'nenhuma para a prévia e as ações escolhidas'],
    ipc: ['automations:save'],
    dependsOn: ['prompt-markdown', 'FelixoSelect', 'PromptsPanel'],
    tests: [
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarPromptsEmMarkdown' },
      { file: 'src/features/canvas/services/prompt-markdown.test.ts' },
    ],
    gaps: [],
    overlap: `Dentro do painel Prompts (porte xl), acima da lista`,
  },

  {
    id: 'tool-prompts-generator',
    name: 'Prompts — gerador de prompts',
    layer: 'panel',
    owner: `${TOOLS}/PromptGeneratorForm.tsx`,
    states: {
      normal:
        'aparece no topo do painel Prompts ao clicar em "Gerar prompt" (ou "Editar no gerador" num prompt salvo por ele): objetivo (obrigatório), contexto e formato de saída, e recolhidos restrições e critério de aceite; a prévia (montarPrompt) acompanha os campos e é editável; a tela diz que monta tudo neste computador, sem IA e sem rede',
      empty: 'sem objetivo: a prévia fica vazia ("Preencha o objetivo para ver o prompt.") e as três ações travadas',
      pending: 'envio: "Enviando…" no botão; gravação: "Salvando…"; os dois travam as ações enquanto durar',
      success: 'aviso role=status: "Prompt copiado para a área de transferência.", o aviso de entrega do catálogo (digitado no terminal ou copiado quando não há terminal) ou "Prompt salvo no catálogo."',
      error: 'clipboard recusado, terminal que não confirma ou gravação recusada: aviso em vermelho no próprio gerador, que continua aberto com o texto',
      disabled: 'Copiar e Enviar sem texto na prévia; Salvar sem objetivo; Enviar e Salvar enquanto um deles roda',
    },
    controls: [
      {
        locator: 'onClick={onClose}',
        kind: 'button',
        effect: 'fecha o gerador sem gravar nada; os campos digitados se perdem',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'onClick={() => setEditedText(null)}',
        kind: 'button',
        effect: 'descarta o texto editado à mão na prévia e volta a montá-lo a partir dos campos',
        failure: 'sem falha própria (estado local)',
        disabledWhen: 'só aparece depois de editar a prévia',
      },
      {
        locator: 'onChange={(value) => setScope(value as AutomationScope)}',
        kind: 'select',
        effect: 'escolhe o tópico com que o prompt será salvo no catálogo; não muda o texto',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'onClick={() => void copy()}',
        kind: 'button',
        effect: 'navigator.clipboard.writeText com o texto exato da prévia',
        failure: 'clipboard recusado: "Não foi possível copiar. Selecione o texto da prévia e copie à mão."',
        disabledWhen: 'prévia vazia (sem objetivo)',
      },
      {
        locator: 'onClick={() => void send()}',
        kind: 'button',
        effect:
          'onInsertPrompt com a inserção de origem "generator" e autoSubmit=false: o mesmo envio do catálogo (digita no terminal expandido, sem Enter; sem terminal, copia e avisa); o texto não vai para log nem telemetria',
        failure: 'mesmos avisos do Inserir (describeSingleInsertFeedback), em vermelho quando o terminal não confirma',
        disabledWhen: 'prévia vazia ou envio/gravação em andamento',
      },
      {
        locator: 'onClick={() => void save()}',
        kind: 'button',
        effect:
          'createCustomAutomation grava o prompt personalizado (nome sugerido pela primeira linha do objetivo, tópico escolhido) junto com os campos de origem (coluna generator_fields); salvar de novo atualiza o mesmo prompt; "Editar no gerador" na lista reabre com os campos',
        failure: 'IPC recusado: "Não foi possível criar este prompt. Tente novamente." no próprio gerador',
        disabledWhen: 'sem objetivo ou envio/gravação em andamento',
      },
    ],
    persistence: ['processo principal: automations:save, com os campos de origem na coluna generator_fields (migração 027); nada é gravado antes de "Salvar no catálogo"'],
    ipc: ['automations:save'],
    dependsOn: ['prompt-generator', 'prompt-delivery-feedback', 'custom-automation-creation', 'FelixoSelect', 'PromptsPanel', 'i18n (useI18n)'],
    tests: [
      { file: 'src/features/canvas/components/tools/PromptGeneratorForm.test.tsx' },
      { file: 'src/features/canvas/services/prompt-generator.test.ts' },
    ],
    gaps: [],
    overlap: 'Dentro do painel Prompts (porte xl), acima da lista',
  },

  {
    id: 'tool-panel-host',
    name: 'Hospedeiro dos painéis de ferramenta',
    layer: 'panel',
    owner: 'src/features/canvas/components/CanvasToolPanels.tsx',
    states: {
      normal:
        'activeTool escolhe o painel lazy no switch (Notificações e Tarefas Notion moram fora); null não renderiza nada',
      loading:
        'chunk do painel baixando: o Suspense mostra um CanvasPanel "Carregando <ferramenta>…" (role=status, panelId loading-<ferramenta>)',
      error:
        'import do chunk ou render do painel lançou: ToolPanelErrorBoundary mostra "Não foi possível carregar este painel." (role=alert, panelId error-<ferramenta>); trocar de ferramenta zera o erro',
    },
    controls: [
      {
        locator: 'onClick={() => window.location.reload()}',
        kind: 'button',
        effect: 'Recarregar app: window.location.reload() recarrega o renderer inteiro, e o canvas é relido do processo principal',
        failure:
          'se o chunk continua faltando (instalação corrompida), o mesmo erro volta ao reabrir a ferramenta; o React.lazy guarda a falha até o reload',
      },
    ],
    persistence: ['nenhuma: activeTool vive em useState do CanvasView (o reload fecha qualquer painel)'],
    ipc: [],
    dependsOn: [
      'CanvasView (activeTool, setActiveTool, openTool, toolOpenRequest)',
      'canvas-tool-loaders (Lazy*)',
      'TOOL_LABELS',
      'CanvasPanel',
    ],
    tests: [
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarCarregamentoDosPaineis' },
      { file: 'src/features/canvas/components/focus-keyboard-a11y.test.ts' },
      { file: 'scripts/canvas-smoke-teclado.cjs', check: 'checarFocoAoFecharPresetsDeAgente' },
      { file: SMOKE, check: 'checarFocoAoAbrirFerramenta' },
      { file: SMOKE_PROMPTS, check: 'abrirPainel' },
      { file: 'src/features/onboarding/onboarding-catalog.test.ts' },
    ],
    gaps: [
    ],
    overlap:
      'sem superfície própria além dos fallbacks, que usam a moldura CanvasPanel (porte sm, z-20/z-30). Fechar devolve o foco no próximo quadro: Busca → [data-canvas-tool-trigger="search"]; demais → menu de ferramentas ou botão do rail que não esteja aria-hidden/inert. Trocar de ferramenta desmonta o painel anterior na hora, sem animação de saída',
  },
  {
    id: 'tool-panel-frame',
    name: 'Moldura comum dos painéis (CanvasPanel)',
    layer: 'panel',
    owner: `${TOOLS}/CanvasPanel.tsx`,
    states: {
      normal:
        'region rotulada pelo título; entra com felixo-anim-panel-in e se foca se o foco não estiver dentro; largura = occupancy.panel (decidida pelo coordenador), altura do conteúdo até getPanelMaxHeight (janela − 152, piso 240). Recolhido: coluna de 44 px com a inicial do título, conteúdo hidden e sem alças. Alças role=separator (não contadas): largura com arrasto, setas ±24 (Shift ±80), Home/duplo clique = padrão; altura com ↑↓ e Home = altura do conteúdo',
      pending:
        'fechando: felixo-anim-panel-out por 160 ms (PANEL_EXIT_MS) antes do onClose; um pedido de abrir a mesma ferramenta nesse intervalo (Ctrl+K, o campo de pesquisa da topbar, a aba Cadeia de Limites e uso) cancela o fechamento e o painel fica aberto',
    },
    controls: [
      { locator: 'aria-label={`Abrir painel ${title} em janela`}', kind: 'button', effect: 'Leva o painel para uma janela própria sem fechá-lo; outra ferramenta pode abrir no canvas ao mesmo tempo', failure: 'Janela recusada pelo sistema: o conteúdo volta e a barra de status avisa' },
      {
        locator: 'onClick={() => setCollapsed((current) => !current)}',
        kind: 'button',
        effect:
          'alterna collapsed: recolhido vira coluna de 44 px (COLLAPSED_SURFACE_WIDTH), esconde conteúdo e alças e reporta 44 px ao coordenador, devolvendo largura ao canvas',
        failure: 'sem falha própria; o estado não persiste (reabrir volta expandido)',
      },
      {
        locator: 'onClick={requestClose}',
        kind: 'button',
        effect:
          'requestClose(): consulta confirmClose (o detalhe de prompt com rascunho pergunta) e, se seguir, toca a animação de saída (160 ms) e chama onClose — o hospedeiro limpa activeTool e devolve o foco ao gatilho; Esc dentro do painel faz o mesmo quando ninguém deu preventDefault (o FelixoSelect aberto dá)',
        failure:
          'sem falha própria; edições com debounce pendente em Notas e Prompts são gravadas ao desmontar, e Esc ou Fechar com rascunho não salvo no detalhe de prompt pedem confirmação',
      },
    ],
    persistence: [
      'localStorage felixo:canvas-panel-width:<panelId> (só depois de arrastar ou usar as setas; Home apaga)',
      'localStorage felixo:canvas-panel-height:<panelId>',
      'nenhuma para recolhido',
    ],
    ipc: [],
    dependsOn: [
      'useExitAnimation',
      'usePanelOpenRequest (PanelOpenRequestContext, provido pelo CanvasToolPanels)',
      'useResizablePanelWidth',
      'useResizablePanelHeight',
      'useCanvasSurfaces (occupancy, reportPanelWidth, viewport)',
      'getPanelMaxHeight',
    ],
    tests: [
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarMolduraDosPaineis' },
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarLarguraPorVistaDoPainel' },
      { file: SMOKE, check: 'checarPainelNosDoisEixos' },
      { file: SMOKE, check: 'checarFocoAoAbrirFerramenta' },
      { file: SMOKE, check: 'checarReaberturaDuranteSaidaDoPainel' },
      { file: SMOKE, check: 'checarElementosAbertosEmViewportsCriticos' },
      { file: SMOKE_ONBOARDING, check: 'sb6' },
      { file: 'src/features/canvas/services/panel-sizing.test.ts' },
      { file: 'src/features/canvas/services/canvas-surfaces.test.ts' },
      { file: 'src/features/canvas/hooks/exit-animation-controller.test.ts' },
    ],
    gaps: [
      {
        what: 'só o painel Buscar tem evidência visual nos viewports críticos; os outros painéis (portes md/xl e workspace) nunca foram medidos',
        risk: 'médio',
        task: TASK_MATRIZ_VISUAL,
      },
    ],
    overlap:
      'absolute z-20, z-30 com foco dentro (focus-within); top-16 (workspace: top-4), left = 1rem + largura viva da sidebar; maxWidth = viewport − sidebar − inspector − 32 px. Abaixo da sidebar (26), do overlay isBusy/toasts (50), dos diálogos (60) e do FelixoSelect (1000); mesmo z da lista Elementos',
  },
  {
    id: 'tool-menu',
    name: 'Menu de ferramentas da sidebar',
    layer: 'panel',
    owner: `${TOOLS}/CanvasToolsMenu.tsx`,
    states: {
      normal:
        'seção "Ferramentas" da sidebar (nasce recolhida, sem lembrar) com os grupos Workspace (Projetos, Notas, Modelos, Prompts, Skills, Source Control), Operação (Fetch All, Tarefas Notion, Limites e uso, Orquestrador, QA Logger, Pedidos de escrita, Presets de agente) e Transferência; a ferramenta ativa ganha is-active',
      disabled: 'Exportar e Importar canvas desabilitados enquanto isBusy (limpando ou transferindo)',
    },
    controls: [
      {
        locator: 'onClick={() => onSelect(tool)}',
        kind: 'button',
        effect:
          'hover/foco pré-carrega o chunk daquela ferramenta (preloadCanvasTool); o clique alterna activeTool no CanvasView (a mesma ferramenta fecha); Tarefas Notion e Execuções do n8n não abrem painel: criam/focam o bloco (NotionTasksNode, N8nExecutionsNode)',
        failure: 'falha no pré-carregamento é engolida de propósito; a falha real aparece no painel de erro do hospedeiro ao abrir',
        test: { file: SMOKE_PROMPTS, check: 'abrirPainel' },
      },
      {
        locator: 'onClick={run}',
        kind: 'button',
        effect:
          'Exportar: canvas:export monta o pacote e files:save-text abre o "Salvar como" de um .fxcanvas; Exportar com a saída dos terminais: o mesmo, levando a cauda (até 1 MB por terminal, 8 MB no total) do arquivo em disco de cada bloco, crua, que a importação devolve ao arquivo do bloco; Importar: abre o seletor (input escondido na barra), valida tamanho (60 MB) e conteúdo (canvas:validate-import), pede confirmação e substitui o canvas (canvas:import), fechando qualquer ferramenta. O mesmo import roda sem clique quando o sistema manda o app abrir um .fxcanvas (duplo clique ou Abrir com): file:get-pending entrega o conteúdo depois de o canvas carregar, e a confirmação mostra o nome do arquivo',
        failure:
          'erros viram window.alert com a mensagem ("Não foi possível exportar o canvas.", "Arquivo .fxcanvas inválido." …); cancelar o salvar ou o confirm não faz nada; importação falha regrava os blocos atuais',
        disabledWhen: 'isBusy',
      },
    ],
    persistence: [
      'nenhuma para o menu (seção Ferramentas sem storageKey: volta recolhida a cada sessão)',
      'arquivo .fxcanvas escolhido pela pessoa (exportar)',
      'canvas salvo substituído (importar)',
    ],
    ipc: ['canvas:export', 'canvas:validate-import', 'canvas:import', 'files:save-text', 'file:get-pending'],
    dependsOn: [
      'preloadCanvasTool',
      'CanvasToolbar (SidebarSection Ferramentas, importInputRef)',
      'useCanvasTransfer (exportAll, importFile, arquivo aberto pelo sistema, isBusy)',
    ],
    tests: [
      { file: 'src/features/canvas/hooks/useCanvasTransfer.test.tsx' },
      { file: SMOKE_PROMPTS, check: 'abrirPainel' },
      { file: SMOKE_CONTAS, check: 'abrirLimitesEUso' },
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarExportarEImportarCanvas' },
      { file: 'electron/core/devtools-save-file-guard.test.cjs' },
      { file: 'electron/services/canvas-transfer.test.cjs' },
      { file: 'src/features/onboarding/onboarding-catalog.test.ts' },
    ],
    gaps: [
      {
        what: 'Exportar canvas (arquivo gravado com os blocos) e Importar canvas (confirmação aceita, canvas devolvido ao exportado) são exercitados (checarExportarEImportarCanvas); "Exportar com a saída dos terminais" e a recusa da confirmação também; só o canvas travado segue sem teste de interface',
        risk: 'médio',
        task: NOVA_SMOKE,
      },
    ],
    overlap:
      'dentro da sidebar (z-26), na seção recolhível "Ferramentas"; com a sidebar recolhida (trilho de 52 px) o menu não aparece. Não cobre nada: os painéis que abre nascem à direita da sidebar',
  },
  {
    id: 'tool-prompt-detail',
    name: 'Detalhe de preset de prompt',
    layer: 'panel',
    owner: `${TOOLS}/PromptDetailPanel.tsx`,
    states: {
      normal:
        'campos Nome, Descrição, Escopo e Prompt completo do preset como rascunho local, sem autosave, dentro da moldura do PromptsPanel (panelId prompt-detail)',
      pending: 'rascunho diferente do salvo (isDirty): faixa com Cancelar e Salvar, e Inserir travado',
      success: '"Salvo" no lugar de Inserir por 1,5 s depois de Salvar (não aparece na primeira gravação de um preset; ver lacuna)',
      disabled: 'Restaurar padrão sem edição salva (canResetToPreset falso); Inserir com rascunho pendente',
    },
    controls: [
      {
        locator: 'Voltar à lista',
        kind: 'button',
        effect:
          'com rascunho pendente pede window.confirm("Descartar as edições não salvas deste prompt?"); confirmado ou sem rascunho, volta à lista (detailId = null)',
        failure: 'cancelar o confirm mantém o detalhe',
      },
      {
        locator: 'value={scope}',
        kind: 'select',
        effect: 'muda o escopo no rascunho local; só grava em Salvar',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'onClick={cancelDraft}',
        kind: 'button',
        effect: 'volta todos os campos ao texto salvo, sem gravar',
        failure: 'sem falha própria (estado local)',
        disabledWhen: 'só aparece com rascunho pendente',
      },
      {
        locator: 'onClick={() => void saveDraft()}',
        kind: 'button',
        effect:
          'onSave → editPreset: grava o rascunho inteiro como override do preset (upsertPresetOverride) com debounce de 500 ms (automations:save); o item ganha o selo "editado"',
        failure:
          'falha de gravação vira aviso no item da lista, invisível no detalhe e apagado em 2,5 s; fechar o painel antes de 500 ms grava o pendente na hora',
        disabledWhen: 'só aparece com rascunho pendente',
      },
      {
        locator: 'onClick={onReset}',
        kind: 'button',
        effect: 'Restaurar padrão: apaga o override (automations:delete) e o texto padrão do preset volta, sem confirmação',
        failure: 'falha ao restaurar o padrão avisa na barra de status e o override continua',
        disabledWhen: 'sem edição salva',
      },
      {
        locator: 'onClick={onInsert}',
        kind: 'button',
        effect: 'insertPrompt do PromptsPanel: digita o prompt no terminal expandido sem Enter, ou copia',
        failure: 'nenhum retorno no detalhe: Enviando, Feito e Tentar de novo só aparecem na lista; sem trava contra duplo clique',
        disabledWhen: 'rascunho pendente',
      },
    ],
    persistence: [
      'processo principal: override do preset (automations:save / automations:delete)',
      'nenhuma para o rascunho (Esc, Fechar e Voltar perguntam antes de descartá-lo)',
      'localStorage felixo:canvas-panel-width:prompt-detail e felixo:canvas-panel-height:prompt-detail (gravados ao redimensionar, mas a moldura não os relê ao entrar no detalhe)',
    ],
    ipc: ['automations:save', 'automations:delete', 'context-file:write', 'pty:write'],
    dependsOn: ['PromptsPanel (editPreset, removeCustomAutomation, insertPrompt)', 'FelixoSelect', 'prompt-overrides'],
    tests: [
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarDetalheDoPrompt' },
      { file: 'src/features/shared/ipc/ipc-failures-2.test.ts' },
      { file: 'src/features/canvas/services/prompt-overrides.test.ts' },
    ],
    gaps: [
    ],
    overlap:
      'dentro da moldura do PromptsPanel (porte xl, z-20/z-30); rodapé de ações colado à borda inferior (-mb-3); a textarea (min-h-80) rola dentro do painel',
  },
  {
    id: 'tool-git-repo-bar',
    name: 'Cabeçalho do Source Control',
    layer: 'panel',
    owner: `${TOOLS}/GitRepoBar.tsx`,
    states: {
      normal:
        'repositório atual (projetos cadastrados e pastas abertas) com "Abrir pasta" e "Clonar repositório" (tool-clone-repository); branch atual com "Nova branch"; botão do remoto que muda com o estado (Publicar branch, Puxar, Enviar ou Buscar, com ↑ à frente e ↓ atrás), Buscar e Atualizar',
      empty: 'sem repositório: só o seletor, "Abrir pasta" e "Clonar repositório"',
      disabled: 'remoto, branch e atualizar travados enquanto busy; Publicar branch sem remoto origin ou com HEAD solto',
    },
    controls: [
      {
        locator: 'onClick={onToggleExplorer}',
        kind: 'button',
        effect: 'mostra/esconde a coluna do explorador',
        failure: 'sem falha própria (estado local, não persiste)',
        disabledWhen: 'só aparece com um repositório carregado',
      },
      {
        locator: 'aria-label={t(\'git.repositorio\')}',
        kind: 'select',
        effect: 'git:resolve-folder e abre o repositório: resumo, árvore, branches e histórico, com o primeiro arquivo alterado já no diff',
        failure: 'pasta sem git oferece o git init; recusa vira mensagem em vermelho',
      },
      {
        locator: 'onClick={onOpenFolder}',
        kind: 'button',
        effect: 'seletor nativo de pasta (projects:pick-folder); subpasta de um repositório abre a raiz dele e avisa',
        failure: 'cancelar não faz nada; pasta sem git oferece o git init',
      },
      {
        locator: 'aria-label="Branch"',
        kind: 'select',
        effect: 'git:switch-branch para a branch escolhida (ignora a atual) e relê a tela',
        failure: 'recusa (ex.: alterações que impedem a troca): mensagem do git em vermelho',
        disabledWhen: 'busy',
      },
      {
        locator: 'onClick={() => setNewBranch(newBranch === null ? \'\' : null)}',
        kind: 'button',
        effect: 'abre/fecha o campo do nome da branch nova',
        failure: 'sem falha própria (estado local)',
        disabledWhen: 'busy',
      },
      {
        locator: 'onClick={() => onSync(sync.kind)}',
        kind: 'button',
        effect:
          'git:push (publica com upstream em origin quando falta; sem force), git:pull (só avanço rápido) ou git:fetch --prune, conforme o estado, e relê a tela',
        failure: 'recusa: mensagem do git sem segredo, ou o fallback, em vermelho',
        disabledWhen: 'busy, ou Publicar branch sem origin',
      },
      {
        locator: 'onClick={() => onSync(\'fetch\')}',
        kind: 'button',
        effect: 'git:fetch quando o botão principal é outro (é a saída de um envio recusado)',
        failure: 'recusa: mensagem do git ou "Falha ao buscar (fetch)." em vermelho',
        disabledWhen: 'busy; só aparece com remoto origin',
      },
      {
        locator: 'onClick={onRefresh}',
        kind: 'button',
        effect: 'relê resumo, árvore, branches, histórico e o arquivo aberto',
        failure: 'leitura recusada vira mensagem em vermelho',
        disabledWhen: 'busy',
      },
      {
        locator: 'type="submit" disabled={busy || !newBranch.trim()}',
        kind: 'button',
        effect: 'git:create-branch (switch -c a partir da atual, levando o que não foi commitado) e fecha o campo',
        failure: 'recusa (nome inválido ou repetido): mensagem em vermelho e o nome digitado fica',
        disabledWhen: 'busy ou nome vazio',
      },
      {
        locator: 'onClick={() => setNewBranch(null)}',
        kind: 'button',
        effect: 'fecha o campo sem criar',
        failure: 'sem falha própria (estado local)',
      },
    ],
    persistence: ['nenhuma (o GitPanel guarda o último repositório)'],
    ipc: ['git:switch-branch', 'git:create-branch', 'git:fetch', 'git:pull', 'git:push', 'projects:pick-folder'],
    dependsOn: ['GitPanel (openFolder, runAction, sync)', 'FelixoSelect'],
    tests: [{ file: `${TOOLS}/GitPanel.test.tsx` }, { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarSourceControl' }],
    gaps: [],
    overlap: 'topo do Source Control; quebra em linhas quando o painel estreita; sem camada própria',
  },
  {
    id: 'tool-clone-repository',
    name: 'Clonar repositório (botão e diálogo)',
    layer: 'modal',
    owner: 'src/features/canvas/components/CloneRepository.tsx',
    states: {
      normal:
        'botão "Clonar repositório" no Source Control e em Projetos; o mesmo diálogo com conta (se houver mais de uma), busca, repositórios da conta e dos projetos conhecidos, campo do endereço, pasta de destino com o caminho final, Cancelar e Clonar',
      loading: 'lista da conta: "Carregando os repositórios da conta…"; durante o clone: "Clonando…" com tudo travado',
      empty: 'busca sem resultado: "Nenhum repositório encontrado. Cole o endereço abaixo."',
      error: 'gh ausente ou recusa da lista em aviso; endereço, destino ocupado e falha do git em vermelho',
      disabled: 'Clonar sem endereço aceito ou sem pasta; durante o clone, Fechar, Cancelar, Esc e os campos',
    },
    controls: [
      {
        locator: 'onClick={() => setOpen(true)}',
        kind: 'button',
        effect: 'abre o diálogo com o foco na busca',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: "aria-label={t('clonar.fechar')}",
        kind: 'button',
        effect: 'fecha sem clonar',
        failure: 'sem falha própria',
        disabledWhen: 'durante o clone',
      },
      {
        locator: 'onClick={() => void pickFolder()}',
        kind: 'button',
        effect: 'projects:pick-folder; git:clone-preview mostra o caminho que será criado',
        failure: 'destino que já existe com conteúdo: recusa em vermelho e Clonar fica travado',
        disabledWhen: 'durante o clone',
      },
      {
        locator: 'className={SECONDARY}',
        kind: 'button',
        effect: 'fecha sem clonar',
        failure: 'sem falha própria',
        disabledWhen: 'durante o clone',
      },
      {
        locator: 'type="submit"',
        kind: 'button',
        effect:
          'git:clone na conta escolhida; depois registra o projeto (projects:save), abre o Source Control nele e fecha o diálogo',
        failure:
          'recusa do git em vermelho, sem segredo, e o diálogo continua aberto; falha ao registrar aparece na barra de status',
        disabledWhen: 'sem endereço aceito, sem pasta ou durante o clone',
      },
    ],
    persistence: ['projeto registrado no banco (projects:save)', 'localStorage felixo:git:repos'],
    ipc: [
      'git:clone-list-github',
      'git:clone-known',
      'git:clone-preview',
      'git:clone',
      'github-sessions:list',
      'projects:pick-folder',
      'projects:list',
      'projects:save',
    ],
    dependsOn: ['repository-opening (adoptClonedRepository)', 'useI18n'],
    tests: [
      { file: 'src/features/canvas/components/CloneRepository.test.tsx' },
      { file: 'electron/services/git-clone-ipc-handlers.test.cjs' },
    ],
    gaps: [],
    overlap: 'diálogo modal no top layer do navegador: acima de tudo, com o resto inerte; o Esc não passa ao painel atrás',
  },
  {
    id: 'tool-git-changes',
    name: 'Arquivos alterados (Source Control)',
    layer: 'panel',
    owner: `${TOOLS}/GitChangesList.tsx`,
    states: {
      normal:
        'contador, caixa "marcar todos" e uma linha por arquivo (caixa de incluir no commit, nome, pasta, descartar, letra de status comparada ao último commit)',
      empty: 'sem alterações a lista não é montada: o GitPanel mostra "Sem alterações pendentes."',
      disabled: 'caixas e descartar travados enquanto busy; em merge as caixas ficam travadas; arquivo em conflito não pode ser marcado',
    },
    controls: [
      {
        locator: 'onClick={() => onOpen(entry)}',
        kind: 'button',
        effect: 'abre o diff do arquivo contra o último commit (git:get-file-diff) e revela as pastas dele no explorador',
        failure: 'diff recusado: mensagem em vermelho e o leitor diz "Não foi possível ler as diferenças deste arquivo."',
      },
      {
        locator: 'onClick={() => onDiscard(entry)}',
        kind: 'button',
        effect:
          'window.confirm (arquivo novo: "Mover o arquivo novo … para a lixeira"; demais: "Descartar as alterações de … e voltar ao último commit?") e git:discard-file; renomeação devolve o nome antigo; relê status e árvore',
        failure: 'cancelar não faz nada; recusa vira mensagem em vermelho',
        disabledWhen: 'busy',
      },
    ],
    persistence: ['nenhuma (marcações valem até trocar de repositório ou fechar o painel)'],
    ipc: ['git:discard-file', 'git:get-file-diff'],
    dependsOn: ['GitPanel (excluded, openFromList, discard)', 'git-status (splitPath, statusDescriptor, isConflict)'],
    tests: [{ file: `${TOOLS}/GitPanel.test.tsx` }, { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarSourceControl' }, { file: `${TOOLS}/git-status.test.ts` }],
    gaps: [],
    overlap: 'coluna da esquerda, aba Alterações; rola por dentro, acima da caixa do commit',
  },
  {
    id: 'tool-git-explorer',
    name: 'Explorador do repositório (Source Control)',
    layer: 'panel',
    owner: `${TOOLS}/GitExplorer.tsx`,
    states: {
      normal:
        'árvore do que o git enxerga (sem ignorados), pastas com contador de alterados; filtro por texto e "só o que mudou" abrem a árvore inteira; repositório grande avisa que mostra só os primeiros arquivos',
      loading: '"Lendo o repositório…" enquanto git:list-files responde',
      empty:
        '"Nada alterado por aqui." (só alterados) ou "Nenhum arquivo corresponde ao filtro." — este também quando git:list-files falha',
    },
    controls: [
      {
        locator: 'onClick={() => onChangedOnlyChange(!changedOnly)}',
        kind: 'button',
        effect: 'alterna mostrar só arquivos alterados (aria-pressed); com filtro ativo todas as pastas abrem',
        failure: 'sem falha própria (estado do GitPanel, não persiste)',
      },
      {
        locator: 'onClick={() => onToggleDir(node.path)}',
        kind: 'button',
        effect: 'abre/fecha a pasta (toggleDir em expanded)',
        failure: 'sem falha própria (estado local)',
      },
      {
        locator: 'onClick={() => onOpenFile(node.path)}',
        kind: 'button',
        effect: 'openPath: arquivo alterado abre o diff contra o último commit; arquivo limpo abre o conteúdo (git:read-file)',
        failure:
          'leitura recusada: mensagem em vermelho e "Não foi possível ler este arquivo."; acima de 1 MB: "Arquivo grande demais para abrir aqui"; binário: aviso de binário',
      },
    ],
    persistence: ['nenhuma: filtro, pastas abertas e "só o que mudou" vivem no estado do GitPanel'],
    ipc: ['git:list-files', 'git:read-file', 'git:get-file-diff'],
    dependsOn: ['GitPanel (expanded, query, changedOnly, openPath)', 'repo-tree (filterRepoTree)', 'statusDescriptor'],
    tests: [
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarSourceControl' },
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarSourceControl' },
      { file: 'src/features/canvas/components/focus-keyboard-a11y.test.ts' },
      { file: `${TOOLS}/repo-tree.test.ts` },
      { file: `${TOOLS}/git-status.test.ts` },
    ],
    gaps: [
    ],
    overlap: 'primeira coluna do Source Control, opcional e fechada de início (botão no cabeçalho); sem camada própria',
  },
  {
    id: 'tool-git-history',
    name: 'Histórico (Source Control)',
    layer: 'panel',
    owner: `${TOOLS}/GitHistory.tsx`,
    states: {
      normal: 'uma linha clicável por commit (assunto, autor, há quanto tempo); os não enviados vêm marcados e o escolhido fica destacado',
      empty: '"Nenhum commit ainda."',
      loading: '"Lendo o histórico…"',
      error: 'git:get-log recusado: mensagem em vermelho no painel',
    },
    controls: [
      {
        locator: 'onClick={() => onSelect(commit)}',
        kind: 'button',
        effect: 'mostra o commit ao lado (GitCommitView)',
        failure: 'sem falha própria (estado local)',
      },
    ],
    persistence: ['nenhuma (relido a cada abertura e ação via git:get-log)'],
    ipc: ['git:get-log'],
    dependsOn: ['GitPanel (commits, commitHash, historyLoading, ahead, historyReadAt)', 'formatRelativeTime'],
    tests: [{ file: `${TOOLS}/GitPanel.test.tsx` }, { file: 'src/features/shared/ipc/ipc-failures.test.ts' }, { file: 'electron/services/git-service.test.cjs' }],
    gaps: [],
    overlap: 'coluna da esquerda, aba Histórico; sem camada própria',
  },
  {
    id: 'tool-git-commit-view',
    name: 'Commit escolhido (Source Control)',
    layer: 'panel',
    owner: `${TOOLS}/GitCommitView.tsx`,
    states: {
      normal: 'título, descrição, autor, hash e data; a lista de arquivos do commit e o diff do escolhido (o primeiro de início)',
      loading: '"Lendo o commit…" e "Lendo diferenças…"',
      error: 'git:get-commit ou git:get-commit-diff recusado: mensagem em vermelho; diff grande demais tem aviso próprio',
    },
    controls: [
      {
        locator: 'onClick={() => setOpened(file)}',
        kind: 'button',
        effect: 'git:get-commit-diff do arquivo (o commit de merge compara com o primeiro pai)',
        failure: 'recusa: mensagem em vermelho e "Não foi possível ler as diferenças deste arquivo."',
      },
    ],
    persistence: ['nenhuma'],
    ipc: ['git:get-commit', 'git:get-commit-diff'],
    dependsOn: ['GitPanel (shownCommit)', 'GitDiffView', 'git-status (badgeForCode)'],
    tests: [{ file: `${TOOLS}/GitPanel.test.tsx` }, { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarSourceControl' }, { file: 'electron/services/git-service.test.cjs' }],
    gaps: [],
    overlap: 'coluna da direita na aba Histórico; rola por dentro; sem camada própria',
  },
  {
    id: 'tool-git-diff-view',
    name: 'Leitor de diff e conteúdo (Source Control)',
    layer: 'panel',
    owner: `${TOOLS}/GitDiffView.tsx`,
    states: {
      normal:
        'cabeçalho com caminho e lado (alterações, arquivo novo, sem alterações + tamanho, ou o hash do commit) e tabela com números de linha (antiga e nova no diff, com + e −; uma coluna no conteúdo)',
      empty:
        'sem arquivo: "Escolha um arquivo para ver o que mudou."; diff vazio: "Sem diferenças de texto para mostrar — pode ser arquivo binário ou apenas mudança de permissão."',
      loading: '"Lendo diferenças…" ou "Lendo o arquivo…"',
      error:
        '"Não foi possível ler as diferenças deste arquivo." (diff null) ou "Não foi possível ler este arquivo."; binário e arquivo acima de 1 MB têm aviso próprio',
    },
    controls: [],
    persistence: ['nenhuma'],
    ipc: ['git:get-file-diff', 'git:get-commit-diff', 'git:read-file'],
    dependsOn: ['GitPanel (selected, diff, fileContent, readerLoading)', 'GitCommitView', 'parseDiff (git-diff)'],
    tests: [
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarDiffGrandeDoGit' },{ file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarSourceControl' }, { file: `${TOOLS}/git-diff.test.ts` }],
    gaps: [
    ],
    overlap: 'coluna da direita do Source Control (embaixo quando estreito); rola por dentro (felixo-scm-diff-body); sem camada própria',
  },
  {
    id: 'tool-lazy-chunks',
    name: 'Carregamento sob demanda dos painéis',
    layer: 'panel',
    owner: 'src/features/canvas/components/canvas-tool-imports.ts',
    states: {
      normal:
        'cada painel é um chunk próprio (import dinâmico, React.lazy em canvas-tool-loaders.tsx); ao carregar, markToolLoaded grava a ferramenta em globalThis.__felixoLoadedCanvasTools, no data-felixo-loaded-canvas-tools do <html> e na marca felixo:chunk:<ferramenta>:loaded',
      loading: 'chunk baixando: o Suspense do hospedeiro mostra "Carregando <ferramenta>…"',
      error:
        'import rejeitado: o ToolPanelErrorBoundary mostra "Não foi possível carregar este painel."; o pré-carregamento por hover/foco (canvas-tool-preloaders.ts) engole a falha de propósito',
    },
    controls: [],
    persistence: ['nenhuma (cache de módulos do renderer até o reload)'],
    ipc: [],
    dependsOn: [
      'React.lazy (canvas-tool-loaders.tsx)',
      'preloadCanvasTool (canvas-tool-preloaders.ts)',
      'CanvasToolPanels (Suspense e ToolPanelErrorBoundary)',
    ],
    tests: [
      { file: 'scripts/canvas-smoke-paineis.cjs', check: 'checarCarregamentoDosPaineis' },
      { file: 'scripts/bundle-load-benchmark.cjs', check: 'readFetchAllChunkMarks' },
      { file: 'scripts/bundle-load-benchmark.test.cjs' },
    ],
    gaps: [
    ],
    overlap: 'sem superfície própria: os estados aparecem na moldura CanvasPanel do hospedeiro',
  },
]

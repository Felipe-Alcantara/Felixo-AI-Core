Status: aprovado nas decisões do dono em 09/12/2026; Fases 0 a 4 feitas. O que falta está na "Situação" da seção 5.

# Configurações em janela própria: plano por fases

- **Pedido (Felipe, 09/12/2026):** as Configurações viram uma janela por cima do app, como as do app desktop do Claude, com tópicos separados na lateral. Abrir, fechar ou mudar qualquer configuração **não pode recarregar nem reiniciar o app**. Revisar tópico por tópico o que está duplicado, defasado ou confuso. A partir daqui, módulos novos que mexem com o sistema e com segredos podem nascer em Rust, sem reescrever o app.
- **Base conferida:** `main` em `91abaf5b`. Todo `arquivo:linha` é relativo a `app/` (salvo quando começa com `.github/` ou `docs/`) e vale nesse commit; os commits seguintes deslocam as linhas.
- **Como foi investigado:** quatro leitores (Haiku) leram o código em fatias, três investigadores (Sonnet) julgaram a lógica de app/sistema, de agentes/CLIs e de segurança/Rust, e um script (Sonnet) varreu `app/src` e `app/electron` arquivo por arquivo (357 arquivos com achados, 32 chaves de `localStorage`, 355 canais IPC, 25 pontos de recarga ou saída). A síntese, as decisões a pedir e este plano são do agente principal. Nada foi executado no app.
- **Marcadores:** **[I]** = inferência, não provada em execução. **[A MEDIR]** = só sai de medição no app ou na CI. Sem marcador = lido no código.

---

## 0. Como usar este plano

1. Cada **fase** diz o que depende de quê. Itens marcados **(paralelo)** podem ir para agentes diferentes ao mesmo tempo: eles tocam arquivos diferentes.
2. Cada item vira um commit pequeno na `main` (Conventional Commits em português), com o gate inteiro antes do push: `npm run build` (inclui `tsc -b`), `npm run lint`, `npx vitest run` e, quando mexer no processo principal, `npm test`. Mudou controle do canvas → `npm run docs:inventario-canvas`.
3. Branch só na Fase R (Rust): é o primeiro módulo nativo próprio e mexe no build das 3 plataformas (alto risco, contrato Etapa 8).
4. Cada item tem **critério de aceite**. Item sem teste que falhe antes e passe depois não está pronto.
5. Ao terminar um item, marque aqui (`- [x]`) no mesmo commit e registre no `IA.md`.

---

## 1. Decisões do dono (fechadas em 09/12/2026)

| # | Pergunta | Decisão | Efeito no plano |
|---|---|---|---|
| D1 | Segredos de MCP copiados em texto puro para `~/.claude.json`, `~/.codex/config.toml` e `~/.gemini/settings.json` | **Opcional, padrão "só no app".** Cada MCP ganha "Também gravar nas CLIs do sistema", desligado para MCP novo. | Substitui a decisão "Gravar sempre" de 30/11/2026 (`electron/services/mcp/cli-sync.cjs:3-6`). MCP que já existe migra com a opção **ligada**, para nada sumir de terminais fora do app; desligar remove a entrada das CLIs. Fase 4. |
| D2 | Por onde começar o Rust | **Rust direto no cofre de segredos.** | O primeiro módulo nativo é `felixo-vault` (napi-rs, processo principal), com a implementação JS atual como reserva. Fase R. |
| D3 | Modal de Configurações do Chat (`src/features/chat/components/FelixoSettingsModal.tsx`) | **Absorver e remover.** | A janela nova serve canvas e chat; as opções do orquestrador ganham tópico próprio. Fase 3. |
| D4 | "Acesso total, sem confirmações" vem marcado em toda troca de conta (`src/features/canvas/components/AccountSwitchDialog.tsx:34`, `useState(true)`) | **Preferência nas Configurações.** | Um padrão global "Agentes nascem com acesso total" vale para o bloco e para a troca de conta. Valor inicial = a última escolha já lembrada em `felixo:last-agent-launch-preferences`, para nada mudar no primeiro dia. Fase 0 (item 0.9). |

Interpretações adotadas sem reabrir decisão:

- **"Janela por cima, dentro do programa"** = diálogo modal no renderer principal, como as Configurações do app do Claude. Não é janela do Electron: o modal não precisa de preload novo, de broadcast entre janelas nem de sincronizar estado, e o formulário continua no mesmo React do canvas. Uma janela do Electron custaria preload próprio, canais novos e um "mudou" para todas as janelas (hoje os eventos `felixo:*-changed` são `window.dispatchEvent`, locais à janela).
- **"Sem recarregar"** já é verdade hoje para todas as configurações, exceto duas que exigem reabrir o app por limite do Chromium: modo gráfico e placa de vídeo. As flags de GPU são escolhidas antes do `ready` (`electron/main.cjs:413-437`). Para essas, o plano dá um botão "Reiniciar agora" explícito, nunca um reinício automático.

---

## 2. Estado atual (medido)

### 2.1 Onde as configurações estão

- **Duas telas de Configurações:** o painel do canvas (`src/features/canvas/components/tools/SettingsPanel.tsx`, 499 linhas, 12 seções) e o modal do Chat (`FelixoSettingsModal.tsx:103-312`). Repetem Tema, Modo Performance, Modo gráfico/placa e System Design; só o canvas tem Idioma e Iniciar com o sistema; só o chat tem o orquestrador e o "Workflow padrão".
- **Preferências fora das duas telas:** 22 pontos. Os principais: notificações (som, volume, avisos do sistema, em `NotificationsPanel.tsx:139-189`), cadeia de contas e coleta do rate limit (aba do painel Limites, `AccountChainSection.tsx`, `AgentUsagePanel.tsx:723`), conta da pergunta rápida (`QuickQuestionButton.tsx:163`), conta do chat (`Composer.tsx:407`), modelo de imagem (`GenerateImageButton.tsx:258`), três "não perguntar de novo" de custo (`felixo:cost-consent`), atalhos espalhados em três telas (painel Atalhos, Ditado, Perguntar) e atualizações (só no topo, `CanvasToolbar.tsx:452,475`).
- **Estado de interface que NÃO é configuração e fica onde está:** larguras e recolhimento de painéis, gaveta fixa, mosaico, modo Selecionar/Mover, telas extras, filtros do Notion, abas do Limites. São 17 pontos; não entram na janela.

### 2.2 Onde as escolhas são gravadas

| Mecanismo | Exemplos | Observação |
|---|---|---|
| `localStorage` do renderer | tema, idioma, performance, notificações, atalhos, ditado (atalho), Perguntar, rolagem do Claude | 32 chaves; nenhuma só gravada; 3 só lidas e legítimas (depuração e migração). |
| SQLite `felixo.sqlite`, tabela `settings` | textos de prompt, padrão de qualidade, Workflow, `app.theme`, System Design, conta padrão do GitHub, orquestrador | 27 migrações; `JSON.parse` sem esquema (`electron/services/storage/settings-repository.cjs:8-49`). |
| Arquivos em `userData` | `graphics-mode.json`, `gpu-preference.json`, `config/speech-config.json`, `claude-terminal-defaults/terminal-defaults.json`, `mcp/servers.json`, `config/cli-accounts.json` | Só parte grava com temporário + rename. |
| Cofres cifrados (`safeStorage`) | `cli-account-secrets.bin`, `notion-connection-secrets.bin`, `mcp/secrets.bin`, `speech-key.bin` | Quatro arquivos, quatro implementações. |
| Arquivos de terceiros | `~/.claude/settings.json` (status line), `~/.claude.json`, `~/.codex/config.toml`, `~/.gemini/settings.json` (MCP), `hosts.yml` do `gh` | Segredos de MCP e token do GitHub em texto. |

Consequência: não existe exportar, "redefinir tudo" nem uma lista única do que o app guarda.

### 2.3 Recarga e reinício

- Nenhum controle de configuração chama `location.reload`, `webContents.reload` ou `app.relaunch`.
- Pontos de recarga que existem: retry de boot (`index.html:103-106`), botão da tela de erro (`src/RendererRecoveryBoundary.tsx:58-63`), "Recarregar app" do fallback de painel (`src/features/canvas/components/CanvasToolPanels.tsx:123-129`), sonda de tela preta (`electron/windows/boot-probe.cjs:47-53`), Ctrl+R (`electron/windows/app-menu.cjs:125-138`).
- `relaunchApp` existe (`electron/core/app-relaunch.cjs:180`) e só é usado no arranque da GPU (`electron/core/gpu-launch.cjs`). Não há botão "Reiniciar para aplicar".
- O que vale só para **terminais novos** (não é recarga, mas precisa ser dito na tela): rolagem do Claude, padrões do Claude, limite de histórico do Modo Performance, MCPs, conta padrão do GitHub.

---

## 3. Arquitetura alvo

### 3.1 O diálogo

- `SettingsDialog`, montado em `src/App.tsx` (fora do `CanvasView`), para servir canvas e chat. Hoje o `App.tsx:66-70` monta uma tela por vez; o diálogo fica acima das duas.
- Lateral de tópicos (seção 3.4), campo de busca no topo, área de conteúdo à direita. Esc fecha; foco preso no diálogo e devolvido a quem abriu; não fecha ao clicar fora com edição pendente.
- Abre pelo ícone Configurações do trilho (`CanvasToolbar.tsx:317`, hoje `onSelectTool('settings')`), pelo botão do Chat (`AppSidebar.tsx:374-381`) e por `openSettings(topico, configuracao?)`. Esse atalho substitui os pontos que hoje abrem painéis: "Configurar cadeia" (`CanvasView.tsx:2488`), "Abrir painel" do catálogo (`McpCatalogSection.tsx:173`) e as mensagens que mandam a pessoa a "Configurações → X".
- Fechar o diálogo não desmonta nada do canvas; terminais, gaveta e PTYs continuam como estavam.

### 3.2 Registro de configurações (só metadados)

Um arquivo `src/features/settings/settings-registry.ts` declara cada configuração uma vez: `id`, `topico`, `rotulo`, `descricao`, `palavrasDeBusca`, `quandoVale` (`agora` | `terminais-novos` | `reabrir-app`), `avancada` e `componente`. Seções complexas (MCP, GitHub, padrões do Claude) continuam componentes próprios, registrados como uma entrada só.

Para que serve:

1. a busca do diálogo;
2. o selo "vale agora / em terminais novos / ao reabrir o app" ao lado de cada controle, sempre igual;
3. um teste que reprova configuração sem tópico, sem `quandoVale` ou sem dono, no estilo do inventário do canvas.

O registro não guarda valores nem substitui os hooks de cada configuração: cada uma continua gravando onde grava hoje, até a fase que mudar isso.

### 3.3 Regras de aplicação

- Chave, seletor e rádio gravam ao mudar. Só texto longo (prompts, padrão de qualidade, endereço do ditado) tem "Salvar", e a tela avisa quando há edição não salva.
- `quandoVale: 'reabrir-app'` mostra "Reiniciar agora", que chama `relaunchApp` por um canal IPC novo e pede confirmação se houver terminal vivo.
- Quem lê configuração com `useRef` (prompts do canvas em `src/features/canvas/hooks/useCanvasPrompts.ts:27-28,120-130`) passa a assinar o evento de mudança, em vez de depender do callback do painel.
- Valores inválidos nunca viram o padrão em silêncio: a tela mostra o erro e mantém o que a pessoa digitou.

### 3.4 Tópicos e destino de cada configuração

Legenda: **M** manter, **J** juntar, **Mv** mover para cá, **R** retirar, **S** simplificar, **A** acrescentar. "Avançado" = escondido atrás de "Mostrar opções avançadas" no tópico.

| Tópico | Configurações (origem) | Ação |
|---|---|---|
| **Geral** | Iniciar com o sistema (`shared/autostart/AutoStartSection.tsx`) | M |
| | Ao fechar a janela: bandeja ou encerrar (hoje fixo em `electron/windows/tray-controller.cjs:122-131`) | A |
| | Idioma, rotulado "parcial" até a tradução cobrir o app (`i18n/LanguageField.tsx`; só 5 arquivos usam `t()`) | Mv, S |
| | Tutorial: abrir no primeiro uso; Redefinir tutoriais (hoje só na Ajuda, `onboarding/OnboardingHelpMenu.tsx:131-139`) | Mv, A |
| | Atualizações: versão, última checagem, Verificar agora; Avançado: baixar automaticamente (hoje fixo em `electron/services/auto-updater.cjs:80-81`) | Mv, A |
| **Aparência** | Tema, com a opção nova "Sistema" (`prefers-color-scheme`); uma fonte só de verdade (hoje `localStorage` e `app.theme`, `shared/theme/ThemeProvider.tsx:17-19`) | S, A |
| **Desempenho** | Modo Performance, com lista curta de efeitos e "terminais novos" onde vale (`shared/performance/PerformanceModeSection.tsx:11-13,26-44`) | S |
| | Aviso de sugestão: um só, com uma marca de "respondido" (hoje dois, `HardwareNotices.tsx:159-172` e `CanvasPerformanceSuggestion.tsx:34`) | J |
| | Mini Map: dizer que some com o Modo Performance (`CanvasView.tsx:3112`) | S |
| | Avançado → Renderização: modo gráfico e placa de vídeo no mesmo bloco, mostrando o modo **salvo** e, se diferente, o efetivo (`GraphicsRecoverySection.tsx:40,56`; `electron/main.cjs:455,464`); "Reiniciar agora" | J, S, A |
| | Banner de recomendação de modo compatível, no topo do tópico | M |
| **Notificações** | Volume único com mudo (hoje `soundEnabled` + `volume`, bug: desmutar deixa o volume em 0, `NotificationsPanel.tsx:139-163`); botão Testar som | Mv, J, A |
| | Avisar pelo sistema fora de foco + categorias; citar o pisca na barra de tarefas/Dock | Mv |
| **Atalhos** | Organizar e Abrir Prompts (`ShortcutsPanel.tsx`), Ditado (`DictationSettingsSection.tsx:237-256`), Perguntar (`QuickQuestionSettingsSection.tsx:86-102`) numa tela só, com checagem de conflito em todos | J |
| | Lista somente leitura dos atalhos fixos (`APP_SHORTCUTS`, `services/sidebar-shortcuts.ts:103-124`) | A |
| **Voz** | Motor, chave da API, microfone, custo e "Voltar a perguntar" | M |
| | Avançado: endereço, modelo, idioma (seletor com "Automático"); um único Salvar; erro explícito em vez de trocar por padrão (`electron/services/speech/speech-settings-store.cjs:41-47`) | S |
| **Agentes** | "Agentes nascem com acesso total" (D4) | A |
| | Pergunta rápida: CLI e conta (a conta vem de `QuickQuestionButton.tsx:163`); Avançado: modelo e esforço | J, S |
| | Instruções aos agentes: padrão de qualidade com Workflow como subopção (hoje grava diferente, `SettingsPanel.tsx:354-365` x `:433-456`); Avançado: instrução de arquivo ligado e de bootstrap, com "Restaurar padrão" que apaga o texto salvo e validação de `{{path}}`/`{{agent}}` (`SettingsPanel.tsx:284-330`) | J, S |
| | System Design, com rótulo honesto ("Entregar os guias aos agentes"); hoje o toggle só é lido pelo chat (`system-design-prompt.ts:38,134`) [I: o canvas não lê] | S |
| | Orquestrador (do Chat, D3) | Mv |
| **Terminal do Claude** | Modo clássico (rolagem) renomeado: "Modo clássico (barra de rolagem e histórico, sem mouse na interface do Claude)" (`ClaudeTerminalScrollSection.tsx`) | J, S |
| | Padrões do Claude agrupados (Aparência, Conversa, Notificações, IDE) com busca; "Tema" vira "Tema do Claude"; bug do Claude in Chrome (seção 5, Fase 0) | S |
| | Lista "só leitura" de 8 opções sem efeito (`ClaudeConfigDefaultsSection.tsx:136-150`), incluindo `permissionExplainerEnabled`, ausente no Claude 2.1.340 | R |
| | "Modo fast" e "Remote Control" saem do global e ficam só no bloco do agente | Mv |
| **Contas e limites** | Contas das CLIs: listar, renomear (API nova), remover, trocar chave (hoje só dentro do menu "Agente", `AgentConfigFields.tsx:562-862`) | A |
| | Cadeia de contas (de `AccountChainSection.tsx`), com o teto de trocas por linhagem que já existe no backend (`account-chain-service.cjs:695`) | Mv, A |
| | Avançado: coleta do rate limit, renomeada "Coletar também de terminais fora do app" (`AgentUsagePanel.tsx:672-732`) | Mv |
| | O painel Limites e uso continua como relatório (Uso, Trocas, Custo, Preços) com link para cá | M |
| **Integrações** | MCP: Meus MCPs, Catálogo e Importar como abas de uma tela (`McpServersSection.tsx`, `McpCatalogSection.tsx`, `McpImportList.tsx`); "Também gravar nas CLIs do sistema" por MCP (D1) | J, A |
| | Plugins das CLIs: link para o painel | M |
| **GitHub** | Contas, conta padrão, nome e e-mail dos commits (`GithubSessionsSection.tsx`), com uma linha dizendo onde o login fica guardado | M, A |
| **Navegador** | Permissões dos sites (`WebviewSitePermissionsSection.tsx`) | M |
| **Privacidade e segurança** | Lista das escolhas "não perguntar de novo" de custo (imagem, ditado e Claude API, que hoje não tem desfazer: `ClaudeApiNode.tsx:512`), com desfazer em cada uma | A |
| | Estado do cofre: tipo de proteção (cofre do sistema, `safeStorage` ou indisponível), quantos segredos por área, nunca os valores | A |

O que fica no bloco ou no agente, fora da janela: modelo, esforço, acesso total da vez, fast, Remote Control, pastas, MCPs e conta do GitHub de cada agente; presets; plugins; atualização da lista de modelos.

---

## 4. Segurança e Rust

### 4.1 Riscos encontrados

| # | Gravidade | Risco | Onde | Fase |
|---|---|---|---|---|
| S1 | Alta | Segredos de MCP em texto nos arquivos das três CLIs | `electron/services/mcp/cli-sync.cjs:3-11`, `cli-configs.cjs:45-60` | 4 (D1) |
| S2 | Alta | Token do GitHub sem cifra: `gh auth login --insecure-storage` | `electron/services/github-login.cjs:95` | mantido por decisão (seção 7) |
| S3 | Média | Cofre ilegível tratado como vazio e regravado: um chaveiro trocado apaga os tokens das outras conexões do Notion e dos MCPs | `notion-connection-store.cjs:50-62,197`; `mcp/mcp-registry.cjs:48-56,96-120` | 0 |
| S4 | Média | Cofres e configurações gravados sem temporário + rename; queda no meio corrompe | `notion-connection-store.cjs:71-75`, `mcp-registry.cjs:80`, `speech-settings-store.cjs:105,118`, `graphics-mode.cjs:108`, `claude-statusline-service.cjs:55-62` (este é o `~/.claude/settings.json` da pessoa) | 0 e R |
| S5 | Média | "Acesso total" marcado por padrão na troca de conta | `AccountSwitchDialog.tsx:34` | 0 (D4) |
| S6 | Média | Nenhum handler IPC conferia o remetente. Resolvido: todo canal só atende a janela principal. Um XSS na própria janela principal continua com acesso aos canais (a CSP é a barreira) | `electron/services/ipc-sender-guard.cjs` | feito |
| S7 | Baixa | `cli-account-secrets.bin` sem modo 0600; sem teto de tamanho nas chaves | `cli-account-store.cjs:1052`, `speech-settings-store.cjs:110` | R |
| S8 | Baixa | Importação de MCP não reconhece `PASS`, `PWD`, `PAT`, `CREDS` como segredo e os guarda em texto no registro | `electron/services/mcp/mcp-import.cjs:17,58-62` | 0 |

S2 e S6 não se resolvem com Rust: são decisões de produto e de arquitetura.

### 4.2 O cofre em Rust (D2)

**Forma:** addon nativo napi-rs carregado só no processo principal, crate em `app/native/felixo-vault/`. Não é processo separado (respawn, protocolo e antivírus custariam mais) nem WASM no renderer (o renderer é a parte menos confiável, e a CSP atual bloqueia WASM: `scripts/renderer-csp.cjs:96`).

**API (a mesma da reserva em JS):** `has(area, nome)`, `get(area, nome)`, `set(area, nome, valor)`, `delete(area, nome)`, `list(area)` (só nomes), `status()` (backend, contagem por área) e `abiVersion()`. Áreas: `cli-accounts`, `notion`, `mcp`, `speech`.

**Por dentro:**

- Crate `keyring`: Windows Credential Manager, Keychain do macOS e Secret Service no Linux. O mesmo requisito do `safeStorage` hoje.
- Crate `zeroize`: o valor é apagado da memória do Rust depois do uso. O que volta ao JS vira string comum; o ganho real vem das operações que usam o segredo dentro do Rust, como a chamada de transcrição do ditado (fase R5, feita: só no app instalado do Windows, onde a cópia está ligada; `ARQUITETURA.md`, "Ditado por voz").
- `catch_unwind` na borda: um `panic` vira exceção JS em vez de derrubar o processo principal.
- "Ilegível" nunca é "vazio": `get` distingue ausente, ilegível e backend indisponível.

**Reserva em JS e transição:**

- `electron/services/secret-vault.cjs` é a fachada. `native-loader.cjs` tenta o addon (`try { require } catch { null }`), confere `abiVersion()` e respeita `FELIXO_DISABLE_NATIVE=1`; registra uma vez qual caminho está em uso.
- **Gravação dupla durante a transição:** todo `set` grava no `keyring` (Rust) **e** no `.bin` do `safeStorage` (JS), e a leitura prefere o Rust. Se o addon falhar ao carregar numa versão futura, a reserva lê o `.bin`, que está sempre em dia. O fim da gravação dupla está nas medições do R4, logo abaixo.
- Migração: na primeira abertura com o addon, copia `.bin` → `keyring`, confere lendo de volta e só então marca como migrado. Nunca apaga o `.bin` nesta fase.

**Riscos específicos do Rust, medidos no R4 (22/12/2026)** nos pacotes publicados, em máquinas limpas do GitHub e com chaves de mentira ([macOS e Windows](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51131382003), [Linux](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51133770418)):

- **macOS sem assinatura:** o build não assina o app; ele sai com a assinatura ad-hoc do próprio Electron, e o Keychain o reconhece só pelo `cdhash` desse binário. De 0.1.699 para 0.1.701 (mesmo Electron 45.3.3) o `cdhash` não muda e **não há pedido de senha**. De 0.1.560 (Electron 42) para 0.1.701 o `cdhash` muda e o **macOS pede a senha do Keychain**: com o diálogo aberto, a janela levou 8,1 s para montar (2,3 s na outra troca) e a chave do ditado ficou ilegível enquanto ele não era respondido. Vale para o app de hoje (`safeStorage`, item "felixo-ai-core Safe Storage") e para o addon (item "felixo-ai-core/speech").
- **Decisão do macOS:** fica na **reserva** (`safeStorage`, arquivo `.bin`), sem cópia no cofre, até o app ser assinado com identidade fixa (Developer ID). A reserva não evita o pedido, mas tem um item só no Keychain; o addon cria um item por segredo [I: um pedido por item, a cada troca do Electron].
- **Com o pacote selado (ad-hoc), o pedido vem a cada versão:** o item acima valia para o pacote sem selo. Assinado ad-hoc ou com certificado próprio, o Keychain de login pede a senha na primeira abertura de cada versão nova ([medição](https://github.com/Felipe-Alcantara/Felixo-AI-Core/actions/runs/51217815324)). Um chaveiro temporário (`security create-keychain`) não pede, então não serve para medir isto.
- **Windows:** 2560 bytes gravam e 2561 são recusados (`VAULT_LIMITE_DO_BACKEND`); a conta é em bytes UTF-8 (1280 "é" gravam, 1281 não). A fachada guarda um valor de 4096 bytes na reserva e o devolve igual. Nada a dividir.
- **Linux sem Secret Service:** **não cai na reserva**. O addon carrega, `status()` diz `disponivel: false`, e ler, gravar e apagar falham com `VAULT_INDISPONIVEL` (sem D-Bus e com D-Bus sem o serviço; com o GNOME Keyring, tudo funciona); a fachada só passa à reserva por tamanho. A reserva também não guardaria: sem chaveiro o `safeStorage` só ofusca, e o app instalado recusa a chave com "Este sistema não oferece armazenamento cifrado". **Antes de ler do cofre no Linux**, a fachada precisa tratar `VAULT_INDISPONIVEL` (vale também para quem só tem KWallet sem Secret Service [I]).
- **Tempo de abertura** (spawn até a tela montada, 12 aberturas de cada lado, intercaladas): o addon não aparece na medida.

| Sistema | Com o addon (mediana) | Sem o addon (mediana) | Carregar o `.node` |
| --- | --- | --- | --- |
| Windows | 1161 ms | 1166 ms | 2,3 ms |
| macOS arm64 | 1250 ms | 1215 ms | 1,5 ms |
| Linux x64 | 685 ms | 667 ms | 0,8 ms |

- **Fim da gravação dupla:** sem data. O `.bin` continua sendo o que o app lê, e a cópia no cofre segue só no Windows instalado. Só acaba quando a leitura passar ao cofre, o que hoje não compra nada: só se paga com o R5.
- **Build:** `node-pty` é hoje o único nativo; não há prebuild para Linux, que compila no `npm ci`. O addon novo precisa do toolchain Rust nos jobs de CI e release, `asarUnpack`, alvos Linux x64/arm64, Windows x64 e macOS arm64 [I: o `macos-latest` do GitHub é arm64; x64 exige `rustup target add`].

### 4.3 O que não vai para Rust

UI, preferências comuns, registro de configurações, esquema e migração (o `ajv` já é dependência), cola de IPC. Rust entra onde há segredo ou disco crítico: cofre, gravação atômica, e depois chamadas que usam o segredo sem devolvê-lo ao JS.

---

## 5. Fases

**Situação em 22/12/2026:** Fases 0 a 5 completas, inclusive o estado do cofre em Privacidade, as opções avançadas de Voz e a volta pelo app empacotado; do cofre, R1 a R4 (medições na seção 4.2). Fica para depois só o R5.

**Conferido em 22/12/2026 no app isolado, rodando da fonte e depois no empacotado (Windows e Linux):** os 14 tópicos nos temas escuro e claro, sem rolagem lateral, texto cortado, controle sem nome nem erro no console; mudar tema, acesso total e modo gráfico não recarregou a janela nem encerrou o terminal aberto; Tab e Shift+Tab não saíram do diálogo.

Quadro de dependências:

```
Fase 0 (correções, paralelo) ──┐
Fase R1 (pipeline Rust) ───────┼──> R2 cofre ──> R3 consumidores ──> R4 medições ──> R5 transcrição
Fase 1 (diálogo) ──> Fase 2 (tópicos, paralelo) ──> Fase 3 (Chat e limpeza) ──> Fase 5 (validação)
                            └──> Fase 4 (MCP nas CLIs, D1)
```

Sugestão de calendário (1 agente por linha da mesma fase):

- **Dia 1:** Fase 0, até 10 agentes em paralelo, e R1 numa branch.
- **Dia 2:** Fase 1.
- **Dias 3–4:** Fase 2, 6 agentes. R2 e R3 em paralelo.
- **Dia 5:** Fases 3 e 4.
- **Dia 6:** R4 e Fase 5.

### Fase 0 — Correções que não dependem da janela (paralelo)

Cada item toca arquivos próprios e pode ir para um agente diferente.

- [x] **0.1 Som das notificações.** Um estado só (`volume`, 0 = mudo), lembrar o último volume ao desmutar, botão Testar som. Arquivos: `src/features/canvas/services/notification-preferences.ts`, `NotificationsPanel.tsx`, `hooks/useCanvasNotifications.ts`. Aceite: teste de migração do formato antigo; desmutar volta ao volume anterior.
- [x] **0.2 "Restaurar padrão" de verdade nos prompts.** `PromptField` grava `null` quando o texto é o padrão e "Padrão" apaga o personalizado; valida `{{path}}`/`{{agent}}` antes de salvar; texto vazio não é aceito. Arquivos: `SettingsPanel.tsx:252-330`, `hooks/useCanvasPrompts.ts`. Aceite: teste de que um texto salvo igual ao padrão acompanha a mudança do padrão.
- [x] **0.3 Claude in Chrome: rótulo honesto.** Chave com `appDefault` mostra "Ligado (padrão do app)" e permite escolher "Desligado". Arquivos: `src/features/canvas/services/claude-terminal-defaults-view.ts:36-70`, `electron/services/claude-terminal-defaults.cjs:75,99-104`. Aceite: teste da origem exibida para cada combinação.
- [x] **0.4 Ditado sem troca silenciosa.** `normalizeConfig` devolve erro em vez de trocar endereço e idioma; idioma vazio = automático. Arquivos: `electron/services/speech/speech-settings-store.cjs:41-47`, `DictationSettingsSection.tsx:74-79`. Aceite: teste com `http://192.168.x.x` e com idioma vazio.
- [x] **0.5 Acentos nas mensagens do processo principal.** `electron/services/auto-updater.cjs:12,13,32,50,98,114,122` e `canvas-ipc-handlers.cjs:218-288` ("Nao foi possivel" → "Não foi possível"). Aceite: busca por palavras sem acento nesses arquivos vazia.
- [x] **0.6 Modo Performance honesto e aviso único.** Texto diz o que vale só em terminais novos; os dois avisos usam uma marca de "respondido" só; o tópico cita o Mini Map. Arquivos: `shared/performance/*`, `shared/hardware/HardwareNotices.tsx`, `canvas/components/CanvasPerformanceSuggestion.tsx`. Aceite: responder um aviso silencia o outro (teste).
- [x] **0.7 Cofres: ilegível não é vazio, gravação atômica.** Notion e MCP recusam gravar se o cofre não abre (como já faz `cli-account-store.cjs:931-971`); `.bin` e JSON de configuração com temporário + rename e modo 0600; teto de 4096 nas chaves. Arquivos: `notion-connection-store.cjs`, `mcp/mcp-registry.cjs`, `speech/speech-settings-store.cjs`, `cli-account-store.cjs:1052`, `core/graphics-mode.cjs`. Aceite: teste que corrompe o `.bin` e confere que os outros tokens sobrevivem a um `save`. Este item vira a reserva JS do cofre Rust.
- [x] **0.8 `~/.claude/settings.json` gravado com segurança.** `claude-statusline-service.cjs:55-62` passa a usar temporário + rename e confere se o arquivo mudou desde a leitura (padrão do `mcp/cli-sync.cjs:57-80`); apagar os `session-settings-<hash>.json` antigos. Aceite: teste de escrita concorrente simulada.
- [x] **0.9 Preferência "Agentes nascem com acesso total" (D4).** Valor gravado; o bloco e `AccountSwitchDialog.tsx:34` leem dele; valor inicial migrado da última escolha lembrada. O controle entra provisoriamente no painel atual e muda de lugar na Fase 2. Aceite: teste de que a troca de conta respeita a preferência desligada.
- [x] **0.10 Importação de MCP reconhece mais segredos.** `PARECE_SEGREDO` cobre `PASS`, `PWD`, `PAT`, `CREDS`, `AUTH`, `PRIVATE` (`electron/services/mcp/mcp-import.cjs:17`). Aceite: teste com cada nome.

### Fase 1 — Fundação da janela (1 agente, sequencial)

- [x] **1.1 `SettingsDialog` montado no `App.tsx`**, com lateral de tópicos, busca, Esc, foco preso, e `openSettings(topico, configuracao?)` exposto para canvas e chat. Por enquanto, um tópico "Todas" renderiza o `SettingsPanel` atual inteiro, para nada sumir.
- [x] **1.2 Trilho e Chat abrem o diálogo.** `CanvasToolbar.tsx:317` e `AppSidebar.tsx:374-381`; o painel lateral de Configurações deixa de ser ferramenta do canvas (inventário, `CanvasTool`, catálogo MCP `abre`, onboarding).
- [x] **1.3 Registro de configurações** (seção 3.2) e o teste de completude.
- [x] **1.4 Canal "Reiniciar agora"**: IPC `app:relaunch` que chama `relaunchApp`, com confirmação quando há terminal vivo.
- [x] **1.5 Smoke "abrir e fechar não recarrega"** em `app/scripts/canvas-smoke*.cjs`: abre o diálogo, muda tema, Modo Performance e um atalho, fecha; exige que `performance.timeOrigin` e o id do PTY de um terminal aberto não mudem. Aceite: o smoke falha se alguém colocar um `reload` no caminho.

### Fase 2 — Tópicos (paralelo depois da Fase 1)

Cada agente cria `src/features/settings/topicos/<Topico>.tsx`, move as configurações da tabela 3.4, aplica as regras de 3.3 e registra no registro. Arquivos comuns (lista de tópicos, inventário) mudam numa linha por tópico; o inventário é regenerado por último.

- [x] **2A Geral + Aparência** (inclui tema "Sistema", tutorial, atualizações, "Ao fechar a janela").
- [x] **2B Desempenho** (Renderização com modo salvo x efetivo, "Reiniciar agora").
- [x] **2C Notificações + Atalhos + Voz** (atalhos unificados com conflito cruzado).
- [x] **2D Agentes + Terminal do Claude** (acesso total, pergunta rápida, instruções, System Design, padrões do Claude agrupados, remoção da lista só leitura).
- [x] **2E Contas e limites + GitHub + Navegador** (renomear conta exige `cli-accounts:rename` no preload e na loja).
- [x] **2F Integrações + Privacidade e segurança** (abas de MCP; lista de consentimentos com desfazer; estado do cofre, lendo `status()` da fachada).

Aceite de cada tópico: tudo que a tabela 3.4 manda para ele está lá, com selo de "quando vale"; nenhuma configuração ficou em dois lugares; testes do registro e inventário verdes.

### Fase 3 — Absorver o Chat e limpar (1 agente)

- [x] **3.1 Tópico Orquestrador** com as opções de `FelixoSettingsModal.tsx:128-277` e `OrchestratorSettingsModal.tsx`, gravando ao mudar (hoje o canvas só grava com Salvar e o chat grava a cada edição).
- [x] **3.2 Remover** `FelixoSettingsModal`, o tópico "Todas" e o `SettingsPanel` antigo.
- [x] **3.3 Textos que citam a tela antiga:** `github-sessions.cjs:11`, `agent-tools-catalog.cjs:54`, `github-session-choice.ts:45,64,69`, `approval-queue.ts:148`, `AgentConfigFields.tsx:525`, `CloudSessionNode.tsx:253` ("Configurações > Uso" não existe). O marcador gravado em `~/.codex/config.toml` (`mcp/cli-configs.cjs:16,132`) continua aceito no formato antigo, para não deixar bloco órfão.
- [x] **3.4 Documentação:** `docs/guias/GUIA-USUARIO.md` (seção de Configurações reescrita por tópico), README, inventário.

### Fase 4 — MCP nas CLIs do sistema (D1, 1 agente)

- [x] **4.1 Campo `gravarNasClis` por MCP** no registro (`mcp/mcp-registry.cjs`), com migração: MCP existente = ligado; MCP novo = desligado.
- [x] **4.2 `cli-sync` só grava os ligados** e remove do arquivo da CLI a entrada que o app escreveu quando a pessoa desliga (já sabe reconhecer a própria entrada pela impressão digital, `cli-sync.cjs:8-11`).
- [x] **4.3 Texto honesto** no `McpPicker.tsx:47-49`: com o login do sistema, o Codex e o Gemini leem o que está gravado nas CLIs.
- Aceite: teste de migração; teste de que desligar remove só a entrada do app e preserva as da pessoa; atualizar o comentário de decisão em `cli-sync.cjs:3-6`.

### Fase R — Cofre em Rust (branch `feat/cofre-rust`, 1 agente por vez)

- [x] **R1 Pipeline.** Crate `app/native/felixo-vault` com `abiVersion()`; build com napi-rs nos jobs de `.github/workflows/ci.yml` e `release.yml` (Linux x64 e arm64, Windows x64, macOS arm64); `asarUnpack`; `release-smoke` carrega o addon no app instalado e confere `abiVersion()`; `native-loader.cjs` com reserva e `FELIXO_DISABLE_NATIVE`. Aceite: CI e release-smoke verdes nas 3 plataformas, e o app sobe com o addon apagado do pacote.
- [x] **R2 Cofre.** API da seção 4.2 com `keyring`, `zeroize`, `catch_unwind`; testes em Rust (`cargo test`) e testes JS da fachada com e sem addon.
- [x] **R3 Consumidores, um por commit:** ditado, Notion, MCP, contas das CLIs passam a usar `secret-vault.cjs`, com gravação dupla e migração `.bin` → `keyring` conferida. **Como ficou (decisão do dono, 10/12/2026):** a leitura continua no arquivo `.bin`; o cofre só recebe cópia (`vault-mirror.cjs`), só no app instalado do Windows. Ler do cofre, macOS e Linux ficam para depois do R4.
- [x] **R4 Medições:** Keychain em macOS sem assinatura ao atualizar; Linux sem Secret Service; tamanho máximo no Windows; tempo de abertura do app com e sem addon. Números e decisão do macOS na seção 4.2.
- [ ] **R5 (depois)** Transcrição do ditado dentro do Rust, para a chave nunca virar string JS.

Merge da branch na `main` depois de R3, com CI e release verdes; R4 e R5 na `main`. **R5 feito em 22/12/2026:** vale onde a cópia no cofre está ligada (app instalado do Windows); o JS monta o multipart, o addon põe a chave e envia. Ao guardar, a chave ainda passa uma vez pelo JS (é onde a pessoa digita). O `.bin` continua mandando, e sem cópia em dia o envio é o de antes.

### Fase 5 — Validação no app real (1 agente)

- [x] Abrir o app empacotado; percorrer todos os tópicos; mudar uma configuração de cada tipo de `quandoVale`; conferir que nenhum terminal reinicia e nada recarrega; "Reiniciar agora" do modo gráfico; teclado só (Tab, Esc). Registrar com capturas. Feito em 22/12/2026 no Windows e no Linux com `app/scripts/validar-configuracoes.cjs` (nas máquinas do GitHub; macOS não rodou). No app publicado (v0.1.701) reprovaram quatro passos, corrigidos em seguida: o Tab voltava ao começo num `<summary>`; a confirmação do reinício perdia o foco e o Esc fechava as Configurações inteiras; e "Agentes nascem com acesso total" não chegava ao formulário de agente já aberto.

---

## 6. Critérios de aceite do conjunto

1. Abrir, fechar e mudar qualquer configuração não recarrega a janela nem reinicia processos (smoke 1.5).
2. Toda configuração está em um tópico só, com rótulo, descrição e "quando vale" (teste do registro).
3. Nenhum valor inválido vira o padrão sem aviso.
4. Nenhum segredo chega ao renderer; o estado do cofre mostra só contagens.
5. Gate completo e CI/Release verdes em cada commit.

---

## 7. Fora deste plano (viram tasks próprias)

- **Token do GitHub sem `--insecure-storage`:** investigar se o `gh` com `GH_CONFIG_DIR` por conta e cofre do sistema mantém várias contas separadas. Decidido em 22/12/2026: **a opção fica.** O cofre separa contas com logins diferentes, mas guarda por host e login, não por pasta: a mesma conta no app e no `gh` da pessoa divide a entrada (o app troca o token dela e sair no app a desloga). Levar o token para o cofre do app exigiria o app ler o token e entregá-lo como `GH_TOKEN` a todo processo do terminal. A medição também mostrou que "Sair desta conta" deslogava o `gh` da pessoa mesmo com a opção, por causa do `gh auth logout`; o app deixou de rodá-lo. Sonda: `app/scripts/gh-cofre-sonda.cjs` (gh 2.88.0 no Windows; Linux e macOS pelo fluxo `gh-cofre.yml`).
- **Conferência de remetente nos handlers IPC** (S6), começando pelos que gravam segredo ou abrem processo.
- **Tradução do app inteiro** (hoje o idioma muda só 5 arquivos).
- **Zoom da interface** persistido (existe por atalho, `electron/services/window-zoom-shortcuts.cjs`, sem tela). Feito em 22/12/2026: controle em Aparência, valor gravado em `window.zoomLevel`.
- **Script de varredura de configurações** (`config-scan.cjs`, hoje no rascunho da sessão de planejamento) entrar em `app/scripts/` com teste, para medir o antes e o depois. Feito em 22/12/2026: `app/scripts/config-scan.cjs`.

---

## 8. Fontes

- Relatórios da investigação de 09/12/2026 (app e sistema, agentes e CLIs, segurança e Rust, quatro leituras de código) e a varredura `config-scan` (357 arquivos).
- Código lido: os `arquivo:linha` citados acima.
- Decisões anteriores: `IA.md` (entrada de 30/11/2026, "Gravar sempre" dos MCPs) e `docs/projeto/POLITICA-CONTAS.md`.

# Checklist de release — Felixo AI Core

Este checklist existe porque o produto é desktop e roda em três sistemas
operacionais. Teste verde num só sistema não é evidência de release: a maior
parte do que quebra aqui (PTY, spawn, PATH, symlink, permissão, empacotamento)
tem comportamento diferente em Windows, macOS e Linux.

Regra que atravessa o documento inteiro: **não marque PASS sem ter executado.**
Quando o ambiente não permitir, use `REVIEWED, NOT EXECUTED` ou
`NOT TESTED — indisponível`, dizendo o motivo. Um item honesto como
"não executado" vale mais do que um verde inventado.

## 1. Pipeline

Rode na raiz de `app/`:

| Comando | Espera-se |
| --- | --- |
| `npx tsc -b --pretty false` | sem saída, exit 0 |
| `npm run lint` | 0 erros, 0 avisos |
| `npm test` | todos passam, **0 skipped** |
| `npm run test:native` | integrações de node-pty passam |
| `npm run test:frontend` | todos passam |
| `npm run build` | exit 0 |

Sobre o `0 skipped`: um teste pulado por plataforma é cobertura que ninguém
tem. Se um skip aparecer, descubra se ele esconde uma regra sem verificação
antes de aceitar o release. Ver `electron/__fixtures__/link-fixtures.cjs`, que
existe exatamente para eliminar essa classe de skip.

## 2. Matriz de sistemas

O CI (`.github/workflows/ci.yml`, job `validate`) já roda em
`ubuntu-latest`, `windows-latest` e `macos-latest`. Antes de publicar,
confirme que os três passaram — não só o que você usa.

| Item | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Build | | | |
| Testes | | | |
| PTY / terminal real | | | |
| Descoberta de CLI | | | |
| Empacotamento | | | |

## 3. Terminal e PTY

Área crítica: é o núcleo do produto e a que mais diverge entre sistemas.
Exercite no app de verdade, não só em teste unitário.

- [ ] Abrir terminal — nasce no shell padrão certo da plataforma
- [ ] Saída — o prompt aparece
- [ ] Entrada — um comando executa (use um cuja saída **não** apareça no texto
      digitado, senão você mede eco e não execução)
- [ ] Eco de TTY — digitar sem newline devolve os caracteres
- [ ] Resize — o shell enxerga a largura nova, não só a API retornar `ok`
- [ ] Ctrl+C — interrompe processo longo e devolve o prompt
- [ ] Fechar — dispara `onExit`
- [ ] Limpeza — o PID filho some do sistema operacional (verifique pelo host)
- [ ] Múltiplos terminais — sessões isoladas, sem vazar saída entre elas
- [ ] Reabrir depois de fechar

Armadilha do ConPTY, aprendida na marra: **no Windows o filho só começa a
receber stdin depois que ele próprio escreve algo no console.** Um processo
silencioso nunca recebe o que você manda, e a sessão fica pendurada até o
timeout — sem erro, sem pista. Shells e CLIs de verdade não sofrem disso
porque imprimem prompt ou banner ao nascer; fixtures de teste silenciosas,
sim. Se escrever num filho e nada acontecer, faça-o anunciar prontidão e
espere por esse sinal antes de escrever, em vez de dormir um tempo arbitrário.

No mesmo terreno: em modo cozido o console do Windows so entrega a linha no
`\r`. Um `\n` sozinho nao termina linha nenhuma, e a carga fica presa
no buffer de edicao do console.

## 4. CLIs

Para cada uma (Claude Code, Codex, Gemini): descoberta, spawn, working
directory, environment, entrada, saída, saída de processo, limpeza.

CLI ausente da máquina **não é falha do produto** — marque
`NOT TESTED — CLI unavailable`.

No Windows, confira que a resolução acha a extensão certa (`.cmd`, `.exe`,
`.ps1`), não só o shim sem extensão.

## 5. Portabilidade

- [ ] Nenhum path absoluto novo (`C:\Users\...`, `/Users/...`, `/home/...`)
      fora de dado de teste
- [ ] Caminhos montados com `path.join` / `path.resolve`, não concatenação
- [ ] Home do usuário via `os.homedir()` — no Windows `HOME` não existe,
      só `USERPROFILE`
- [ ] Casing de import confere com o disco (Linux é case-sensitive; Windows
      perdoa e esconde o defeito até o CI)
- [ ] `process.env` preservado ao spawnar; variáveis novas entram por merge
- [ ] Nenhuma condicional de plataforma nova espalhada — centralize em
      `electron/core/platform/`

## 6. Empacotamento

- [ ] `npm run build` passa
- [ ] Config de `build` cobre win/mac/linux
- [ ] `asarUnpack` continua incluindo `node-pty` (módulo nativo não roda de
      dentro do asar)
- [ ] Ícone referenciado existe, com a grafia exata
- [ ] Versões de Electron, node-pty e `engines` inalteradas sem decisão
      explícita

## 7. Dados

- [ ] Chats, projetos, canvas, configurações de agente e estado de terminal
      abrem normalmente após a mudança
- [ ] Campo novo tem default seguro; dado antigo não vira inválido

## 8. Interface

- [ ] 1366×768, 1440×900 e 1920×1080 sem scroll horizontal e sem sobreposição
- [ ] Console sem erro nem aviso durante um fluxo real
- [ ] Selects: abre por clique, ESC fecha, teclado navega, clique fora fecha,
      só um aberto por vez, lista dentro da janela

Ao medir layout numa janela offscreen ou minimizada, **desligue transição e
animação antes de ler**: o compositor throttled devolve o valor inicial da
propriedade animada e produz falso negativo. O mesmo vale para interação:
evento sintético via `dispatchEvent` não dispara `mousedown`, então
"clique fora" e ESC parecem quebrados quando estão corretos. Use input real.

## 9. Tutorial do canvas: o que a automação NÃO cobre

O `npm run test:canvas-smoke` já cobre, via CDP e nos três sistemas do CI, o
percurso pela Ajuda, o primeiro uso real, teclado, Esc em camadas, árvore de
acessibilidade, viewport, zoom, fonte, pseudo-idioma, contraste, alvos
invisíveis, retomada, chat, restart, update, downgrade, estado corrompido e
redefinição (ver `app/scripts/canvas-smoke-onboarding.cjs`). O que segue depende
de hardware, sistema ou tecnologia assistiva real e só vale como PASS se foi
executado:

- [ ] **Leitor de tela real** (Orca no Linux, NVDA no Windows, VoiceOver no
      macOS): o card é lido como diálogo com título e texto, a troca de passo é
      anunciada, e "Tutorial concluído. Reabra em Ajuda." chega ao fim.
- [ ] **Janela visível com teclado e mouse reais**, não eventos do CDP (mesma
      armadilha da seção 8): Tab, Shift+Tab, Enter, Esc e clique fora com o tour
      aberto; o foco volta à Ajuda ao fechar.
- [ ] **Pergunta de agente real por cima do tour** (`AgentQuestionDialog`, exige uma
      CLI instalada): o diálogo fica acima e pega o foco, o Tab e o Shift+Tab ficam
      nele, as teclas 1–4 e o Esc são dele (o Esc fecha só a pergunta), o tour
      continua no mesmo passo e, ao fechar, o foco volta ao botão do tour que o tinha.
      (O SA3 do smoke prova isso com a pergunta gravada na fila do perfil isolado, não
      com uma CLI de verdade.)
- [ ] **Duplo clique num `.fxcanvas`** no Windows, no macOS e no `.deb`, com o app
      fechado e aberto: aparece a pergunta de importar com o nome do arquivo, e
      cancelar não muda o canvas.
- [ ] **Dois processos Electron no mesmo perfil** (abrir um `.fxcanvas` com o app
      aberto) no Windows e no macOS: o tutorial automático aparece uma vez só. Desde
      04/11/2026 há trava de instância única (`single-instance.cjs`): o esperado é o
      segundo processo sair na hora e o primeiro seguir com uma janela e um card.
- [ ] **macOS, janela recriada** (fechar a janela e reabrir pelo Dock, evento
      `activate`): nada reabre sozinho; um tour em andamento aparece como
      "Interrompido" na Ajuda.
- [ ] **Reinstalação real pelo NSIS** no Windows preservando a pasta de dados: o
      tutorial não reabre. Com a pasta de dados apagada à mão: abre uma vez.
      Roteiro (em `app/`), só em máquina descartável do GitHub Actions, porque apaga
      o perfil: `node scripts/tutorial-reinstalacao-nsis.cjs --base <anterior.exe>
      --novo <novo.exe> --saida <pasta>`. PASS em 22/12/2026 de v0.1.700 e de
      v0.1.425 (a primeira com o tutorial) para v0.1.701.
- [ ] **Escala de fonte do sistema** (Windows a 150%, fonte grande no macOS e no
      GNOME): nenhum texto do card cortado, rodapé com os botões sempre visível.
- [ ] **Primeiro boot do pacote numa máquina com até 4 CPUs lógicas**: o tutorial e
      a sugestão do Modo Performance aparecem juntos sem se cobrir, e os dois
      respondem a clique.
- [ ] **Custo no hardware modesto de referência**:
      `npm run benchmark:ui-render -- --gpu=integrada --onboarding` com o Modo
      Performance ligado e desligado (a bancada alterna os dois), comparado com a
      mesma execução sem `--onboarding`.
- [ ] **Tradução real**: só existe pt-BR. O pseudo-idioma `en-XA` prova que texto
      mais longo cabe, não que uma tradução está certa.

**Executado em 22/12/2026** (máquinas do GitHub com 4 CPUs lógicas, 16 GB e sem placa
de vídeo; Windows Server 2025 e Ubuntu):

- **PASS**, app publicado v0.1.699 instalado, janela visível, escala trocada no próprio
  Windows: 1920×1080 a 100%, 125% e 150%, e 1366×768 a 125% (o máximo que o Windows
  oferece nessa resolução). No primeiro boot, tutorial e sugestão do Modo Performance
  aparecem juntos sem se cobrir e respondem a clique; os 10 passos e o menu Ajuda não
  têm botão cortado.
- **FAIL corrigido** com o "Tamanho do texto" do Windows a 150% (o app amplia tudo
  junto): a janela ficava mais alta que a área útil em 1366×768 e em 1920×1080 a 150%.
  Conferido depois no código corrigido (`fitMinimumSize`, `window-state.cjs`).
- Limite conhecido: em 1366×768 a 125% **e** texto a 150% (720×335 úteis), os avisos
  rolam dentro da própria pilha e o card pode cobrir um deles.
- **PASS** no custo do tutorial aberto (`benchmark:ui-render -- --render=software`, no
  Ubuntu, com e sem `--onboarding`, duas vezes): Modo Performance desligado, 47 a 53 fps
  nos dois; ligado, 60 fps nos dois.
- **Não executado**: `--gpu=integrada` (exige Linux com GPU integrada) e zoom físico do
  monitor.

## 10. Antes de publicar

- [ ] `git status` revisado; nada de artefato solto entrando no commit
- [ ] Sem `console.log`, `debugger` ou TODO nas linhas adicionadas
- [ ] Sem segredo (`.env`, token, chave, cookie) versionado
- [ ] Relatório final diz explicitamente **READY** ou **NOT READY**, e o que
      não foi executado

## 11. Lançamento público

Acompanhado no gestor de tarefas interno.

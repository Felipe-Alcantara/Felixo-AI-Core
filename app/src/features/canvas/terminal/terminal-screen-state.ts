/**
 * Reconhecimento do que a tela de uma CLI de agente está mostrando: ocupada,
 * esperando uma decisão, pedindo confiança na pasta, pronta para receber texto.
 *
 * São heurísticas sobre texto renderizado — deliberadamente tolerantes, porque
 * cada CLI desenha do seu jeito e o formato muda entre versões. Isolado do
 * store para poder ser testado sem PTY, já que decide se um agente aparece
 * como trabalhando ou parado.
 */

/** Sequências de escape ANSI, que o texto renderizado ainda pode conter. */
// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE = /\x1b\[[0-9;?]*[ -/]*[@-~]/g

/**
 * Só as letras e os números do texto, em minúsculas.
 *
 * É assim que reconhecemos a redação de uma tela sem depender de pontuação,
 * espaçamento ou de onde o TUI quebrou a linha — os três mudam entre versões da
 * CLI e entre larguras de terminal, a frase em si muda muito menos.
 */
function compactWords(text: string): string {
  return text.replace(ANSI_ESCAPE, '').toLowerCase().replace(/[^a-z0-9]+/g, '')
}

/** Cursor de seleção ao lado de uma opção sim/não, ex.: "❯ 1. Yes". */
const APPROVAL_OPTION_LINE =
  /[❯>●]\s*\d*\.?\s*(yes|no|sim|não|allow|deny|approve|aprovar|negar)\b/i

/** Menu numerado, a forma geral que as CLIs usam para decisões. */
const NUMBERED_OPTION_LIST = /^\s*\d\.\s+\S/m

/** Frases que pedem confirmação de uma pessoa. */
const CONFIRMATION_PHRASE =
  /\b(proceed\?|continue\?|approve|aprovar|continuar\?|prosseguir\?|do you want to|would you like to|deseja)\b/i

/**
 * Faixa persistente de "ainda trabalhando", ex.: "Working (7s • esc to
 * interrupt)" ou "Meandering… (4m 5s · 14.5k tokens · thinking with high
 * effort)".
 *
 * Os dígitos são removidos por ELAPSED_TIMER antes da comparação de assinatura
 * usada para decidir ocioso vs. ocupado; sem esta checagem direta contra a
 * tela, uma CLI parada nessa faixa (só o contador correndo, sem linhas novas)
 * seria lida como "nada mudou" e apareceria como ociosa enquanto ainda trabalha.
 *
 * Não depende de uma lista de verbos: o Claude Code sorteia o verbo dessa
 * faixa ("Meandering", "Pondering", "Percolating"…, closed set que muda a
 * cada versão) e "esc to interrupt" nem sempre aparece na mesma linha
 * capturada do viewport — visto ao vivo numa sessão real, faixa sem nenhum
 * verbo da lista antiga e sem a dica de interrupção, o que fazia o agente
 * aparecer como ocioso/aprovação pendente enquanto ainda trabalhava. O que
 * não muda entre verbos é a estrutura decorativa ao lado — tempo decorrido e
 * contagem de tokens entre parênteses —, então é nela que a checagem se apoia.
 *
 * O Gemini escreve "(esc to cancel, 12s)" ao lado de um spinner; o parêntese e a
 * vírgula separam o contador do "Esc to cancel" dos diálogos, que esperam a pessoa.
 */
const BUSY_INDICATOR =
  /esc to interrupt|\(\s*esc to cancel,|\(\s*(?:\d+\s*m\s*)?\d+\s*s\s*[·•]\s*[\d.,]+\s*k?\s*tokens?\b/i

/**
 * Primeira execução do Hermes sem provedor: um Enter sobre o texto de contexto
 * responderia "não" e encerraria o programa. Só vale enquanto não respondida.
 */
const HERMES_SETUP_PROMPT = /run setup now\? \[y\/n\][ \t]*$/im

/** Remove ANSI e colapsa espaços, para comparação de texto renderizado. */
export function cleanPrompt(text: string): string {
  return text.replace(ANSI_ESCAPE, '').replace(/\s+/g, ' ').trim()
}

/** Verdadeiro enquanto a CLI mostra sua faixa de "trabalhando". */
export function isBusyScreen(viewport: string): boolean {
  return BUSY_INDICATOR.test(viewport)
}

/**
 * Detecção genérica de uma tela de decisão parada no buffer (aprovação de
 * ferramenta, confirmação de plano, pergunta de esclarecimento).
 *
 * Vale para qualquer CLI, ao contrário de `isCodexTrustPrompt`, que trata um
 * diálogo específico. Essas telas aparecem mesmo sob flags de aprovação
 * automática, já que não são checagens de permissão de ferramenta.
 *
 * A confiança na pasta do Codex entra por nome: o cursor dela é `›` e a
 * pergunta ("Trust this folder?") não está entre as frases genéricas, então a
 * heurística sozinha a lia como tela comum.
 */
export function looksLikeApprovalPrompt(text: string): boolean {
  return (
    HERMES_SETUP_PROMPT.test(text) ||
    APPROVAL_OPTION_LINE.test(text) ||
    (NUMBERED_OPTION_LIST.test(text) && CONFIRMATION_PHRASE.test(text)) ||
    isCodexTrustPrompt(text) ||
    isCodexConversationLocked(text)
  )
}

/**
 * O Codex abriu uma conversa que outro processo dele ainda segura: no lugar da entrada fica "This conversation is
 * open in another app", com `r` para tentar de novo e `f` para bifurcar. Só o fim da tela conta: o mesmo texto
 * citado na conversa fica acima da entrada.
 */
export function isCodexConversationLocked(viewport: string): boolean {
  const end = compactWords(viewport.split('\n').filter((line) => line.trim()).slice(-5).join('\n'))
  return end.includes('openinanotherapp') && end.includes('rretry')
}

/**
 * Linha de entrada de uma CLI de tela cheia: o marcador e o que já está escrito
 * depois dele. O prefixo opcional cobre a borda da caixa que essas CLIs
 * desenham em volta da entrada (`│ ❯ texto`).
 */
const CLAUDE_INPUT_LINE = /^[\s│┃|]*[❯>]\s*(.*)$/
const CODEX_INPUT_LINE = /^[\s│┃|]*›\s*(.*)$/

/** Item de menu numerado (`1. No, exit`): a tela é uma decisão, não a entrada. */
const MENU_ITEM = /^\d+[.)]\s/

/**
 * Opção de decisão sem número (`No, exit`, `Yes, I trust this folder`): mesma
 * ideia do `MENU_ITEM`, para a checagem de confiança de workspace do Claude
 * Code, que não numera as opções.
 *
 * Sem isto, essa linha selecionada passava pelo filtro do `MENU_ITEM` — que só
 * pega item numerado — e `hasClaudeInteractivePrompt` a lia como se fosse
 * texto já digitado no composer ("No, exit"), fazendo o texto de contexto ser
 * escrito na tela de decisão em vez de esperar o REPL.
 */
const UNNUMBERED_DECISION_OPTION =
  /^(?:yes|no|sim|não|allow|deny|approve|aprovar|negar)\b/i

/** Sugestão que o Claude desenha quando a entrada está vazia: `Try "..."`. */
const CLAUDE_INPUT_SUGGESTION = /^try\b[^"'“]*["'“]/i

/** Cursor de bloco desenhado ao fim do texto, que não é conteúdo digitado. */
const INPUT_CURSOR = /[█▏▎▍▌▋▊▉]+\s*$/

/** O que está escrito em cada linha de entrada visível na tela. */
function readInputLines(viewport: string, marker: RegExp): string[] {
  return viewport
    .replace(ANSI_ESCAPE, '')
    .split('\n')
    .map((line) => marker.exec(line))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => match[1].replace(INPUT_CURSOR, '').trim())
}

/**
 * O que está de pé no fim da tela: o último marcador. Os de cima são pedidos
 * antigos, que a CLI redesenha com o mesmo marcador ao retomar uma conversa —
 * e na retomada de uma conversa grande o Claude põe um menu embaixo deles.
 */
function readActiveLine(viewport: string, marker: RegExp): 'input' | 'menu' | 'none' {
  const content = readInputLines(viewport, marker).at(-1)
  if (content === undefined) return 'none'
  return MENU_ITEM.test(content) || UNNUMBERED_DECISION_OPTION.test(content) ? 'menu' : 'input'
}

/**
 * O composer do Codex já está de pé — ou seja, é ele que vai receber o que
 * escrevermos.
 *
 * A pergunta é se o composer existe, e não se ele está vazio: o Codex desenha
 * uma sugestão apagada dentro do composer vazio ("Summarize recent commits",
 * "Explain this codebase", …), sorteada de uma lista que muda entre versões.
 * Exigir a linha vazia era exigir uma tela que a CLI nunca mostra — a prontidão
 * nunca era reconhecida e o contexto só saía no fim da espera de emergência,
 * que é o "Codex demora muito pra receber os prompts".
 *
 * Item de menu, numerado ou não, não conta: a tela de confiança na pasta usa
 * o mesmo marcador (`› 1. Yes, continue`) e é uma decisão, não a entrada.
 */
export function hasCodexInteractivePrompt(viewport: string): boolean {
  return readActiveLine(viewport, CODEX_INPUT_LINE) === 'input'
}

/**
 * O composer do Codex está literalmente vazio.
 *
 * Com a sugestão apagada na tela não dá para separar, só pelo texto renderizado,
 * a dica da CLI do que alguém digitou — então a resposta é "não está vazio", e
 * quem confere a entrega deixa a linha em paz. Reescrever por cima de texto que
 * pode ser do usuário é pior do que não reescrever.
 */
export function hasEmptyCodexInput(viewport: string): boolean {
  return readInputLines(viewport, CODEX_INPUT_LINE).some((content) => content === '')
}

/**
 * A entrada do Claude Code já existe na tela — ou seja, o REPL subiu e é ele
 * que vai receber o que escrevermos.
 *
 * O equivalente do `hasCodexInteractivePrompt` para o Claude, que não tinha
 * nenhum: sem essa checagem, "processo pronto" era só "a tela está quieta", e a
 * tela fica quieta enquanto a CLI ainda está inicializando ou enquanto mostra o
 * aviso do modo yolo — daí o texto de contexto ser escrito onde ninguém lê.
 *
 * A pergunta aqui é só se o REPL está de pé, e não se a entrada está vazia:
 * quanto menos suposição sobre a redação da tela, menos chance de esperar para
 * sempre por um formato que mudou de versão. Item de menu não conta, numerado
 * (`1. No, exit`) ou não (`No, exit`, da checagem de confiança de workspace) —
 * nos dois casos a tela é um diálogo de decisão, não a entrada.
 */
export function hasClaudeInteractivePrompt(viewport: string): boolean {
  return readActiveLine(viewport, CLAUDE_INPUT_LINE) === 'input'
}

/**
 * A entrada do Claude Code está vazia: nada foi digitado nela, ou o que aparece
 * é a sugestão que a própria CLI desenha no lugar do texto.
 *
 * Serve para conferir se o texto de contexto chegou. Se a redação da sugestão
 * mudar, a resposta vira "não está vazia" — a conferência deixa de reescrever o
 * contexto, que é o comportamento antigo, em vez de reescrever em cima do que o
 * usuário digitou.
 */
export function hasEmptyClaudeInput(viewport: string): boolean {
  return readInputLines(viewport, CLAUDE_INPUT_LINE).some(
    (content) => content === '' || CLAUDE_INPUT_SUGGESTION.test(content),
  )
}

/**
 * O que a linha de entrada de uma CLI está mostrando agora.
 *
 * - `ready`: aceita texto escrito programaticamente.
 * - `visible`: está na tela, com ou sem texto nela.
 * - `empty`: está na tela e ninguém escreveu nela.
 * - `menu`: no lugar dela há um menu; texto ali se perde ou escolhe uma opção.
 *
 * São perguntas diferentes e cada uma decide uma coisa: quando escrever o texto
 * inicial, se ainda vale esperar, e se o texto chegou.
 */
export type InputLineState = {
  ready: boolean
  visible: boolean
  empty: boolean
  menu: boolean
}

/**
 * Como cada CLI desenha a própria entrada.
 *
 * Tabela em vez de encadeamento de `if` no store: é aqui que mora o
 * conhecimento sobre telas, e é aqui que uma CLI nova entra — sem espalhar
 * `command === '...'` por quem só quer saber se pode escrever.
 */
const INPUT_LINE_READERS: Record<string, (viewport: string) => InputLineState> = {
  claude: (viewport) => {
    const visible = hasClaudeInteractivePrompt(viewport)

    return {
      ready: visible,
      visible,
      empty: visible && hasEmptyClaudeInput(viewport),
      menu: readActiveLine(viewport, CLAUDE_INPUT_LINE) === 'menu',
    }
  },
  codex: (viewport) => {
    // Mesma leitura do Claude: o composer de pé é o sinal de prontidão. A
    // sugestão que o Codex desenha dentro do composer vazio não é texto de
    // ninguém, e esperar a linha vazia era esperar para sempre.
    const visible = hasCodexInteractivePrompt(viewport)

    return {
      ready: visible,
      visible,
      empty: visible && hasEmptyCodexInput(viewport),
      menu: readActiveLine(viewport, CODEX_INPUT_LINE) === 'menu',
    }
  },
}

/**
 * Lê a linha de entrada da CLI de um comando. `undefined` quando não sabemos
 * reconhecer a entrada dessa CLI — a resposta honesta é "não sei", e não "está
 * pronta", para quem chama decidir o que fazer com a dúvida.
 */
export function readInputLineState(
  command: string | undefined,
  viewport: string,
): InputLineState | undefined {
  return command ? INPUT_LINE_READERS[command]?.(viewport) : undefined
}

/**
 * Banner que o Codex mostra ao terminar de se auto-atualizar via npm
 * ("🎉Update ran successfully! Please restart Codex."). A CLI já baixou a
 * versão nova mas só a carrega num processo novo — por isso ela mesma
 * encerra em seguida (código de saída 0), esperando ser relançada.
 */
export function isCodexUpdateExitBanner(text: string): boolean {
  const compact = compactWords(text)

  return compact.includes('updateransuccessfully') && compact.includes('restartcodex')
}

/** Cabeçalho que o Codex desenha ao abrir: `>_ OpenAI Codex (v0.163.0)`. */
const CODEX_HEADER_VERSION = /OpenAI Codex \(v(\d+\.\d+\.\d+[^)\s]*)\)/

/** Primeira versão do Codex com o compositor provisório (medido nos binários: 0.155.0 não tem, 0.158.0 tem). */
const CODEX_PROVISIONAL_COMPOSER_SINCE = [0, 158, 0] as const

/** A versão do Codex escrita no cabeçalho da tela, ou `undefined` se ele não aparece. */
export function readCodexVersion(text: string): string | undefined {
  return CODEX_HEADER_VERSION.exec(text.replace(ANSI_ESCAPE, ''))?.[1]
}

/**
 * Esta versão do Codex desenha o compositor antes de terminar de abrir.
 *
 * Desde o 0.158 o Codex mostra "› Ask Codex to do anything" enquanto ainda
 * inicializa e só depois decide se precisa de uma tela protegida (confiança na
 * pasta, login, migração de modelo). Esse compositor provisório é igual ao de
 * verdade na tela. Versão que não sabemos ler conta como antiga, o
 * comportamento de antes.
 */
export function codexOpensProvisionalComposer(version: string): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version)
  if (!match) {
    return false
  }
  const parts = match.slice(1, 4).map(Number)
  for (let index = 0; index < parts.length; index += 1) {
    if (parts[index] !== CODEX_PROVISIONAL_COMPOSER_SINCE[index]) {
      return parts[index] > CODEX_PROVISIONAL_COMPOSER_SINCE[index]
    }
  }
  return true
}

/**
 * Diálogo do Codex que pergunta se a pasta é confiável.
 *
 * Desde o 0.158 a tela diz "Trust this folder? …" com a opção "1. Trust and
 * continue" (e "2. Back to Agent Command Center"); antes era "Do you trust the
 * contents of this directory?" com "Yes, continue". As duas frases da tela nova
 * são exigidas juntas: só uma delas pode aparecer numa resposta qualquer.
 */
export function isCodexTrustPrompt(text: string): boolean {
  const compact = compactWords(text)

  return (
    compact.includes('doyoutrustthecontentsofthisdirectory') ||
    (compact.includes('trust') &&
      compact.includes('untrustedcontents') &&
      compact.includes('yescontinue')) ||
    (compact.includes('trustthisfolder') && compact.includes('trustandcontinue'))
  )
}

/**
 * Aviso que o Claude Code mostra em todo processo novo aberto com
 * `--dangerously-skip-permissions`, antes de qualquer coisa:
 *
 *     WARNING: Claude Code running in Bypass Permissions mode
 *     ...
 *     ❯ 1. No, exit
 *       2. Yes, I accept
 *
 * É uma tela diferente da checagem de confiança na pasta
 * (`isClaudeTrustPrompt`) — as duas usam a mesma navegação (a seleção começa
 * em "No, exit"), mas o texto é outro, e confundir as duas foi o que fez o
 * texto de contexto ser digitado dentro do aviso errado.
 */
export function isClaudeBypassPermissionsWarning(text: string): boolean {
  const compact = compactWords(text)

  return compact.includes('bypasspermissionsmode') && compact.includes('yesiaccept')
}

/**
 * Checagem de confiança de workspace que o Claude Code mostra na primeira vez
 * que abre uma pasta nunca vista por ele, mesmo sob
 * `--dangerously-skip-permissions`:
 *
 *     Accessing workspace: <caminho>
 *     Quick safety check: Is this a project you created or one you trust?
 *     ...
 *     ❯ No, exit
 *       Yes, I trust this folder
 *
 * Medido ao vivo (`claude --dangerously-skip-permissions` numa pasta nova):
 * a flag pula a aprovação de ferramenta, não esta tela — o código antes
 * assumia o contrário, e o fallback de `scheduleInitialText` acabava
 * digitando o contexto inicial dentro deste menu em vez de esperar o REPL.
 */
export function isClaudeTrustPrompt(text: string): boolean {
  const compact = compactWords(text)

  return compact.includes('trustthisfolder') && compact.includes('noexit')
}

/**
 * O Claude está esperando o limite com a continuação automática armada: o
 * rodapé "Continuing automatically at … · Esc to cancel" está na tela. A linha
 * do histórico ("● Usage limit reached · continuing automatically … · esc to
 * cancel", em minúsculas; no 2.1.355, "set to continue automatically") fica na
 * tela depois de cancelar ou de o Claude voltar a trabalhar, e não conta: um
 * Esc ali interromperia o trabalho. Medido no Claude Code 2.1.323 (13/11/2026)
 * e no 2.1.355 (22/12/2026, com "esc" minúsculo); se o rodapé mudar, a resposta
 * é "não armada" e nada é enviado. Num bloco estreito o rodapé quebra em duas
 * linhas, até no meio de uma palavra: a busca é sem os espaços.
 */
export function isClaudeAutoContinueArmed(viewport: string): boolean {
  return /Continuingautomatically[^●∷❯]{0,40}[Ee]sctocancel/.test(viewport.replace(ANSI_ESCAPE, '').replace(/\s+/g, ''))
}

/** O Claude confirmou o cancelamento: "Automatic continue cancelled · /rate-limit-options to re-arm". */
export function isClaudeAutoContinueCancelled(viewport: string): boolean {
  return /automaticcontinuecancel/i.test(viewport.replace(ANSI_ESCAPE, '').replace(/\s+/g, ''))
}

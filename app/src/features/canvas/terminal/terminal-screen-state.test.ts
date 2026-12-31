import { describe, expect, it } from 'vitest'
import { loadFixture, replayFixture } from './__fixtures__/terminal-output/replay-fixture'
import { readViewport } from './terminal-buffer-reader'
import {
  cleanPrompt,
  hasClaudeInteractivePrompt,
  hasCodexInteractivePrompt,
  hasEmptyClaudeInput,
  hasEmptyCodexInput,
  isBusyScreen,
  isClaudeAutoContinueArmed,
  isClaudeAutoContinueCancelled,
  isClaudeBypassPermissionsWarning,
  isClaudeTrustPrompt,
  isCodexConversationLocked,
  isCodexTrustPrompt,
  isCodexUpdateExitBanner,
  looksLikeApprovalPrompt,
  codexOpensProvisionalComposer,
  readCodexVersion,
  readInputLineState,
} from './terminal-screen-state'

/** Tela de confiança na pasta do Codex 0.163.0, como o xterm a desenha (capturada num PTY real). */
const CODEX_FOLDER_TRUST_SCREEN = [
  '  Folder access',
  '  /home/ana/projeto',
  '  Trust this folder? Codex can read, edit, and run files here, subject to your permission',
  '  settings. Folder settings can run code automatically, even without a model request. Continue',
  '  only if you trust these files. Your trust decision will be saved.',
  '› 1. Trust and continue',
  '  2. Back to Agent Command Center',
  '  enter continue · esc back',
].join('\n')

describe('cleanPrompt', () => {
  it('strips ANSI escapes and collapses whitespace', () => {
    expect(cleanPrompt('\x1b[32m  ola   mundo \x1b[0m')).toBe('ola mundo')
  })

  it('returns an empty string for output that was only formatting', () => {
    expect(cleanPrompt('\x1b[2J\x1b[H')).toBe('')
  })
})

describe('isBusyScreen', () => {
  it('recognizes the working banner agent CLIs keep on screen', () => {
    expect(isBusyScreen('Working (7s • esc to interrupt)')).toBe(true)
    expect(isBusyScreen('Pensando… (12s · esc to interrupt)')).toBe(true)
  })

  it('recognizes a bare interrupt hint', () => {
    expect(isBusyScreen('esc to interrupt')).toBe(true)
  })

  it('recognizes the elapsed-time/token-count banner regardless of the rotating verb', () => {
    // Verbo real visto ao vivo ("Meandering") que não está em nenhuma lista
    // fixa — o Claude Code sorteia entre dezenas deles. Sem "esc to
    // interrupt" na mesma linha capturada: é a estrutura tempo · tokens que
    // precisa carregar a detecção sozinha.
    expect(
      isBusyScreen('Meandering… (4m 5s · 14.5k tokens · thinking with high effort)'),
    ).toBe(true)
    expect(isBusyScreen('Percolating… (7s · 812 tokens)')).toBe(true)
    expect(isBusyScreen('Herding cats (23s • 2.1k tokens • esc to interrupt)')).toBe(true)
  })

  it('o contador do Gemini segura o "Trabalhando": sem ele o turno silencioso vira Ocioso', () => {
    // Tela da gravação gemini-resposta: o spinner e os segundos não contam como mudança.
    expect(isBusyScreen('⠋ Thinking... (esc to cancel, 0s)')).toBe(true)
    expect(isBusyScreen('⠴ Lendo arquivos (esc to cancel, 2m)')).toBe(true)
    // O "Esc to cancel" de um diálogo não é trabalho.
    expect(isBusyScreen('Enter to confirm · Esc to cancel')).toBe(false)
  })

  it('toda tela da gravação do Gemini com o contador conta como trabalhando; a final não', async () => {
    const semFaixa: string[] = []
    let comContador = 0
    const final = await replayFixture(loadFixture('gemini-resposta'), {
      onChunk: (terminal) => {
        const tela = readViewport(terminal)
        if (!tela.includes('(esc to cancel')) return
        comContador += 1
        if (!isBusyScreen(tela)) semFaixa.push(tela)
      },
    })
    expect(comContador).toBeGreaterThan(0)
    expect(semFaixa).toEqual([])
    expect(isBusyScreen(readViewport(final))).toBe(false)
  })

  it('does not treat a settled prompt as busy', () => {
    expect(isBusyScreen('> ')).toBe(false)
  })

  it('does not treat prose mentioning work as busy', () => {
    // No interrupt hint: this is the agent's answer, not its status banner.
    expect(isBusyScreen('I finished working on the tests.')).toBe(false)
  })
})

describe('looksLikeApprovalPrompt', () => {
  it('detects a selection cursor on a yes/no option', () => {
    expect(looksLikeApprovalPrompt('❯ 1. Yes, continue')).toBe(true)
  })

  it('detects a numbered menu asking for confirmation', () => {
    const screen = ['Do you want to proceed?', '1. Sim', '2. Não'].join('\n')

    expect(looksLikeApprovalPrompt(screen)).toBe(true)
  })

  it('needs both the menu and the question, not a list alone', () => {
    // A plain numbered list in an answer must not read as a decision screen.
    const screen = ['Passos:', '1. instalar', '2. rodar'].join('\n')

    expect(looksLikeApprovalPrompt(screen)).toBe(false)
  })

  it('does not fire on ordinary output', () => {
    expect(looksLikeApprovalPrompt('Arquivos alterados: 3')).toBe(false)
  })

  it('segura o texto na pergunta de setup do Hermes, só enquanto não respondida', () => {
    expect(looksLikeApprovalPrompt('  Run:  hermes setup\n\nRun setup now? [Y/n] ')).toBe(true)
    expect(looksLikeApprovalPrompt('Run setup now? [Y/n] y\nWelcome to Hermes setup')).toBe(false)
  })
})

describe('hasCodexInteractivePrompt', () => {
  it('recognizes the empty composer as ready for input', () => {
    expect(hasCodexInteractivePrompt(['banner', '›', ''].join('\n'))).toBe(true)
  })

  it('recognizes the composer that shows the CLI suggestion', () => {
    // O composer vazio do Codex nunca aparece em branco: a CLI desenha uma
    // sugestão apagada dentro dele. Exigir a linha em branco era não reconhecer
    // nunca a prontidão, e o contexto só saía quando a espera de emergência
    // estourava.
    expect(hasCodexInteractivePrompt('› Summarize recent commits')).toBe(true)
  })

  it('recognizes the composer with text already written in it', () => {
    expect(hasCodexInteractivePrompt('› /resume')).toBe(true)
  })

  it('does not read the directory trust screen as the composer', () => {
    const screen = [
      'Do you trust the contents of this directory?',
      '› 1. Yes, continue',
      '  2. No, quit',
    ].join('\n')

    expect(hasCodexInteractivePrompt(screen)).toBe(false)
  })

  it('does not fire before the composer appears', () => {
    expect(hasCodexInteractivePrompt('carregando…')).toBe(false)
  })
})

describe('hasEmptyCodexInput', () => {
  it('is true only for a composer with nothing rendered in it', () => {
    expect(hasEmptyCodexInput('›  ')).toBe(true)
  })

  it('treats the CLI suggestion as content, so nobody writes over it', () => {
    expect(hasEmptyCodexInput('› Explain this codebase')).toBe(false)
  })
})

describe('isCodexConversationLocked', () => {
  const ask = ['› conserte o teste', '• Pronto.', '']
  const lock = ['  🔒  This conversation is open in another app            r to retry', '     Close it there and press R to continue here.', '']
  const composer = ['────────────', '› Ask Codex to do anything', '────────────', '  GPT-6.3 default · ~/projeto', '  ← for agents · ? for shortcuts']

  it('reconhece a tela do Codex 0.181, também com o rodapé quebrado num bloco estreito', () => {
    const wide = [...ask, ...lock, '   r retry   f fork   ←/esc command center   ctrl+c/q exit   ctrl+t transcript'].join('\n')
    expect(isCodexConversationLocked(wide)).toBe(true)
    expect(looksLikeApprovalPrompt(wide)).toBe(true)
    expect(isCodexConversationLocked([...ask, ...lock, '   r retry   f fork', '   ctrl+c/q exit'].join('\n'))).toBe(true)
  })

  it('o mesmo texto citado na conversa fica acima da entrada e não conta', () => {
    expect(isCodexConversationLocked([...ask, ...lock, '   r retry   f fork', ...composer].join('\n'))).toBe(false)
  })
})

describe('isCodexTrustPrompt', () => {
  it('detects the directory trust question', () => {
    expect(isCodexTrustPrompt('Do you trust the contents of this directory?')).toBe(true)
  })

  it('detects the wording variant built from separate phrases', () => {
    const screen = 'Trust this folder? It may have untrusted contents. 1. Yes, continue'

    expect(isCodexTrustPrompt(screen)).toBe(true)
  })

  it('sees through ANSI formatting and line breaks', () => {
    const screen = '\x1b[1mDo you trust the contents\x1b[0m\nof this directory?'

    expect(isCodexTrustPrompt(screen)).toBe(true)
  })

  it('does not fire on a normal approval prompt', () => {
    expect(isCodexTrustPrompt('Do you want to proceed? 1. Yes')).toBe(false)
  })

  it('reconhece a tela do Codex 0.158+ ("Trust this folder?")', () => {
    expect(isCodexTrustPrompt(CODEX_FOLDER_TRUST_SCREEN)).toBe(true)
  })

  it('reconhece a tela nova com ANSI e quebras do TUI no meio', () => {
    const screen = '\x1b[1mTrust this\x1b[0m\nfolder? Codex can read\n\x1b[2m› 1. Trust and\x1b[0m continue'

    expect(isCodexTrustPrompt(screen)).toBe(true)
  })

  it('não dispara com só uma das frases da tela nova', () => {
    expect(isCodexTrustPrompt('Should I trust this folder? It is new.')).toBe(false)
    expect(isCodexTrustPrompt('Clique em "Trust and continue" no Codex.')).toBe(false)
  })
})

describe('tela de confiança do Codex 0.158+ como decisão', () => {
  it('conta como tela de decisão', () => {
    expect(looksLikeApprovalPrompt(CODEX_FOLDER_TRUST_SCREEN)).toBe(true)
  })

  it('não vira a entrada do Codex', () => {
    expect(hasCodexInteractivePrompt(CODEX_FOLDER_TRUST_SCREEN)).toBe(false)
  })

  it('o compositor do Codex continua sem parecer decisão', () => {
    const composer = ['  >_ OpenAI Codex (v0.163.0)', '     /home/ana/projeto', '› Ask Codex to do anything', '  ? for shortcuts'].join('\n')

    expect(looksLikeApprovalPrompt(composer)).toBe(false)
  })
})

describe('readCodexVersion', () => {
  it('lê a versão do cabeçalho que o Codex desenha ao abrir', () => {
    const screen = ['  >_ OpenAI Codex (v0.163.0)', '     /home/ana/projeto', '› Ask Codex to do anything'].join('\n')

    expect(readCodexVersion(screen)).toBe('0.163.0')
  })

  it('aceita versão de pré-lançamento', () => {
    expect(readCodexVersion('>_ OpenAI Codex (v0.164.0-alpha.3)')).toBe('0.164.0-alpha.3')
  })

  it('não inventa versão quando o cabeçalho não traz uma', () => {
    expect(readCodexVersion('OpenAI Codex\ngpt-5.6 · medium\n›')).toBeUndefined()
  })
})

describe('codexOpensProvisionalComposer', () => {
  // Medido nos binários publicados: 0.155.0 não tem o compositor provisório;
  // 0.158.0, 0.160.0, 0.162.1 e 0.163.0 têm.
  it('vale a partir do 0.158.0', () => {
    expect(codexOpensProvisionalComposer('0.157.1')).toBe(false)
    expect(codexOpensProvisionalComposer('0.147.0')).toBe(false)
    expect(codexOpensProvisionalComposer('0.158.0')).toBe(true)
    expect(codexOpensProvisionalComposer('0.163.0')).toBe(true)
    expect(codexOpensProvisionalComposer('0.164.0-alpha.3')).toBe(true)
    expect(codexOpensProvisionalComposer('1.0.0')).toBe(true)
  })

  it('versão que não sabe ler não conta como nova', () => {
    expect(codexOpensProvisionalComposer('latest')).toBe(false)
  })
})

describe('isCodexUpdateExitBanner', () => {
  it('detects the self-update banner Codex prints before exiting', () => {
    expect(isCodexUpdateExitBanner('🎉Update ran successfully! Please restart Codex.')).toBe(
      true,
    )
  })

  it('sees through the surrounding update log lines', () => {
    const screen = [
      'Updating Codex via `npm install -g @openai/codex`...',
      'added 2 packages in 5m',
      '',
      '🎉Update ran successfully! Please restart Codex.',
    ].join('\n')

    expect(isCodexUpdateExitBanner(screen)).toBe(true)
  })

  it('does not fire on the update starting, before it finishes', () => {
    expect(
      isCodexUpdateExitBanner('Updating Codex via `npm install -g @openai/codex`...'),
    ).toBe(false)
  })

  it('does not fire on ordinary output mentioning a restart', () => {
    expect(isCodexUpdateExitBanner('Restart the dev server to pick up the change.')).toBe(
      false,
    )
  })
})

describe('telas reais do Claude Code (capturadas da CLI 2.1.227)', () => {
  /** Tela de aviso do modo yolo, o que a CLI mostra antes do REPL. */
  const BYPASS_WARNING = [
    '─'.repeat(60),
    '  WARNING: Claude Code running in Bypass Permissions mode',
    '  In Bypass Permissions mode, Claude Code will not ask for your approval before running',
    '  potentially dangerous commands.',
    '  By proceeding, you accept all responsibility for actions taken while running in Bypass',
    '  Permissions mode.',
    '  https://code.claude.com/docs/en/security',
    '  ❯ 1. No, exit',
    '    2. Yes, I accept',
    '  Enter to confirm · Esc to cancel',
  ].join('\n')

  /** REPL pronto, com a sugestão que a CLI desenha na entrada vazia. */
  const READY_PROMPT = [
    ' ▐▛███▜▌   Claude Code v2.1.227',
    '▝▜█████▛▘  Opus 5 with high effort · Claude Pro',
    '  ▘▘ ▝▝    ~/projetos/Felixo-AI-Core',
    '─'.repeat(60),
    '❯ Try "how does ChatWorkspace.tsx work?"',
    '─'.repeat(60),
    '⏵⏵ bypass permissions on (shift+tab to cycle) · ← for agents',
  ].join('\n')

  describe('isClaudeBypassPermissionsWarning', () => {
    it('detects the yolo warning screen', () => {
      expect(isClaudeBypassPermissionsWarning(BYPASS_WARNING)).toBe(true)
    })

    it('sees through ANSI formatting and line breaks', () => {
      const screen = '\x1b[1mWARNING: Claude Code running in Bypass Permissions\x1b[0m\nmode\n2. Yes, I accept'

      expect(isClaudeBypassPermissionsWarning(screen)).toBe(true)
    })

    it('does not fire on the ready prompt, whose footer also mentions bypass permissions', () => {
      expect(isClaudeBypassPermissionsWarning(READY_PROMPT)).toBe(false)
    })

    it('does not fire on the workspace trust dialog — a different screen, handled by isClaudeTrustPrompt', () => {
      const screen = [
        'Quick safety check: Is this a project you created or one you trust?',
        '❯ No, exit',
        '  Yes, I trust this folder',
      ].join('\n')

      expect(isClaudeBypassPermissionsWarning(screen)).toBe(false)
    })

    it('does not fire on the Codex trust wording', () => {
      expect(
        isClaudeBypassPermissionsWarning('Do you trust the contents of this directory?'),
      ).toBe(false)
    })
  })

  describe('isClaudeTrustPrompt', () => {
    // Texto real, capturado com `claude --dangerously-skip-permissions` numa
    // pasta nunca aberta antes: a flag não pula esta tela.
    const TRUST_PROMPT = [
      'Accessing workspace: C:\\Users\\pessoa\\projeto',
      'Quick safety check: Is this a project you created or one you trust?',
      "Claude Code'll be able to read, edit, and execute files here.",
      '❯ No, exit',
      '  Yes, I trust this folder',
      'Enter to confirm · Esc to cancel',
    ].join('\n')

    it('detects the workspace trust question', () => {
      expect(isClaudeTrustPrompt(TRUST_PROMPT)).toBe(true)
    })

    it('sees through ANSI formatting and line breaks', () => {
      const screen = '\x1b[1mYes, I trust this\x1b[0m folder\n❯ No, exit'
      expect(isClaudeTrustPrompt(screen)).toBe(true)
    })

    it('does not fire on the ready prompt', () => {
      expect(isClaudeTrustPrompt(READY_PROMPT)).toBe(false)
    })

    it('does not fire on the bypass permissions warning', () => {
      expect(isClaudeTrustPrompt(BYPASS_WARNING)).toBe(false)
    })

    it('does not fire on the Codex trust wording', () => {
      expect(isClaudeTrustPrompt('Do you trust the contents of this directory?')).toBe(false)
    })
  })

  describe('hasClaudeInteractivePrompt', () => {
    it('recognizes the ready prompt', () => {
      expect(hasClaudeInteractivePrompt(READY_PROMPT)).toBe(true)
    })

    it('recognizes a bare input line, without the CLI suggestion', () => {
      expect(hasClaudeInteractivePrompt(['─'.repeat(20), '│ ❯ ', '─'.repeat(20)].join('\n'))).toBe(
        true,
      )
    })

    it('recognizes the input line with text already written in it', () => {
      expect(hasClaudeInteractivePrompt('❯ Antes de qualquer tarefa: siga o padrão')).toBe(true)
    })

    it('does not mistake the yolo warning for the input line', () => {
      expect(hasClaudeInteractivePrompt(BYPASS_WARNING)).toBe(false)
    })

    it('does not mistake a decision dialog for the input line', () => {
      const screen = ['Do you want to proceed?', '❯ 1. Yes', '  2. No, and tell Claude why'].join(
        '\n',
      )

      expect(hasClaudeInteractivePrompt(screen)).toBe(false)
    })

    it('is false while the CLI is still booting (no input line drawn yet)', () => {
      expect(hasClaudeInteractivePrompt('Claude Code v2.1.227\nOpus 5 with high effort')).toBe(
        false,
      )
    })
  })

  describe('hasEmptyClaudeInput', () => {
    it('reads the CLI suggestion as an empty input', () => {
      expect(hasEmptyClaudeInput(READY_PROMPT)).toBe(true)
    })

    it('reads a bare marker as an empty input', () => {
      expect(hasEmptyClaudeInput('│ ❯ ')).toBe(true)
    })

    it('reads the block cursor as an empty input', () => {
      expect(hasEmptyClaudeInput('❯ █')).toBe(true)
    })

    it('is false once the context text is sitting in the input', () => {
      expect(hasEmptyClaudeInput('❯ Antes de qualquer tarefa: siga o PADRÃO DE QUALIDADE')).toBe(
        false,
      )
    })
  })
})

describe('readInputLineState', () => {
  const CLAUDE_READY = ['─'.repeat(20), '❯ Try "fix lint errors"', '─'.repeat(20)].join('\n')

  it('lê a entrada do Claude esperando texto', () => {
    expect(readInputLineState('claude', CLAUDE_READY)).toEqual({
      ready: true,
      visible: true,
      empty: true,
      menu: false,
    })
  })

  it('lê a entrada do Claude com texto escrito nela', () => {
    expect(readInputLineState('claude', '❯ Antes de qualquer tarefa: siga o padrão')).toEqual({
      ready: true,
      visible: true,
      empty: false,
      menu: false,
    })
  })

  it('não vê entrada nenhuma no aviso do modo yolo', () => {
    const screen = [
      'WARNING: Claude Code running in Bypass Permissions mode',
      '❯ 1. No, exit',
      '  2. Yes, I accept',
    ].join('\n')

    expect(readInputLineState('claude', screen)).toEqual({
      ready: false,
      visible: false,
      empty: false,
      menu: true,
    })
  })

  it('lê o composer vazio do Codex como pronto', () => {
    expect(readInputLineState('codex', '›  ')).toEqual({
      ready: true,
      visible: true,
      empty: true,
      menu: false,
    })
  })

  it('lê o composer do Codex com a sugestão da CLI como pronto', () => {
    expect(readInputLineState('codex', '› Write tests for @filename')).toEqual({
      ready: true,
      visible: true,
      empty: false,
      menu: false,
    })
  })

  it('lê o composer do Codex com texto escrito nele', () => {
    expect(readInputLineState('codex', '› /resume')).toEqual({
      ready: true,
      visible: true,
      empty: false,
      menu: false,
    })
  })

  it('não vê entrada nenhuma na tela de confiança do Codex', () => {
    const screen = ['Do you trust the contents of this directory?', '› 1. Yes, continue'].join(
      '\n',
    )

    expect(readInputLineState('codex', screen)).toEqual({
      ready: false,
      visible: false,
      empty: false,
      menu: true,
    })
  })

  it('responde "não sei" para CLI cuja entrada não sabemos reconhecer', () => {
    expect(readInputLineState('gemini', '❯ qualquer coisa')).toBeUndefined()
    expect(readInputLineState(undefined, CLAUDE_READY)).toBeUndefined()
  })
})

// Claude Code 2.1.358 e 2.1.304 retomando uma conversa grande e parada há dias, medidos em 30/12/2026.
const PEDIDOS_ANTIGOS = [
  '❯ Pedido 1 da conversa grande de teste',
  '● Resposta 1 da conversa grande de teste.',
  '❯ Pedido 2 da conversa grande de teste',
  '● Resposta 2 da conversa grande de teste.',
  '─'.repeat(60),
]
const MENU_DE_RETOMADA = [
  ...PEDIDOS_ANTIGOS,
  '  Resume this conversation?',
  '  This conversation has been inactive for 2d 23h 54m and is 260.1k tokens long. Resuming it will',
  '  use about 21% of your 5-hour usage limit.',
  '  ❯ 1. Resume',
  '    2. Start a new conversation  Claude can look this one up if you refer to it later',
  '  enter to confirm · esc to resume',
].join('\n')
const MENU_DO_RESUMO = [
  ...PEDIDOS_ANTIGOS,
  '  This session is 2d 23h old and 260.1k tokens.',
  '  Resuming the full session will consume a substantial portion of your usage limits. We recommend',
  '  resuming from a summary.',
  '  ❯ 1. Resume from summary (recommended)',
  '    2. Resume full session as-is',
  "    3. Don't ask me again",
  '  Enter to confirm · Esc to cancel',
].join('\n')

describe('menu da retomada de uma conversa grande do Claude', () => {
  it.each([
    ['retomar ou começar outra', MENU_DE_RETOMADA],
    ['retomar pelo resumo', MENU_DO_RESUMO],
  ])('%s: os pedidos antigos acima do menu não contam como entrada', (_nome, tela) => {
    expect(readInputLineState('claude', tela)).toEqual({ ready: false, visible: false, empty: false, menu: true })
  })

  it('com o menu respondido, a entrada abaixo dos pedidos antigos volta a valer', () => {
    const tela = [...PEDIDOS_ANTIGOS, '❯ ', '─'.repeat(60)].join('\n')
    expect(readInputLineState('claude', tela)).toEqual({ ready: true, visible: true, empty: true, menu: false })
  })

  it('pedido antigo que começa com número não é menu', () => {
    const tela = ['❯ 1. arrume o teste', '● Feito.', '─'.repeat(60), '❯ '].join('\n')
    expect(readInputLineState('claude', tela)).toMatchObject({ ready: true, menu: false })
  })
})

// Telas do Claude Code 2.1.323 no limite, medidas contra o backend do gravador do banner (13/11/2026).
const CLAUDE_LIMITE_HISTORICO = [
  '❯ diga oi',
  "  ⎿  You've hit your 5-hour limit · resets 7:20pm (America/Sao_Paulo)",
  '● Usage limit reached · continuing automatically at 7:20pm · esc to cancel',
  '✻ Cogitated for 0s · done 16:20',
]
const CLAUDE_ESPERANDO_O_LIMITE = [
  ...CLAUDE_LIMITE_HISTORICO,
  '❯',
  '  ⚠ Usage limit reached · limit resets 7:20pm',
  '    Continuing automatically at 7:20pm · Esc to cancel',
  '  ⏵⏵ auto mode on (shift+tab to cycle) · ← for agents',
].join('\n')
const CLAUDE_CONTINUACAO_CANCELADA = [
  ...CLAUDE_LIMITE_HISTORICO,
  '● Automatic continue cancelled · /rate-limit-options to re-arm',
  '❯',
  '  ⏵⏵ auto mode on (shift+tab to cycle) · ← for agents',
].join('\n')
const CLAUDE_TRABALHANDO_DEPOIS_DE_CONTINUAR = [
  ...CLAUDE_LIMITE_HISTORICO,
  '● Vou continuar a tarefa de onde parei.',
  '✻ Thinking… (3s · esc to interrupt)',
  '❯',
].join('\n')

describe('continuação automática do Claude no limite', () => {
  it('está armada com o rodapé "Continuing automatically … · Esc to cancel" na tela', () => {
    expect(isClaudeAutoContinueArmed(CLAUDE_ESPERANDO_O_LIMITE)).toBe(true)
    expect(isClaudeAutoContinueCancelled(CLAUDE_ESPERANDO_O_LIMITE)).toBe(false)
  })

  it('o cancelamento tira o rodapé e o Claude confirma na tela', () => {
    expect(isClaudeAutoContinueArmed(CLAUDE_CONTINUACAO_CANCELADA)).toBe(false)
    expect(isClaudeAutoContinueCancelled(CLAUDE_CONTINUACAO_CANCELADA)).toBe(true)
  })

  it('a linha do histórico não conta: com o Claude trabalhando, um Esc interromperia o trabalho', () => {
    expect(isClaudeAutoContinueArmed(CLAUDE_TRABALHANDO_DEPOIS_DE_CONTINUAR)).toBe(false)
  })

  it('o rodapé do 2.1.355, com "esc" minúsculo, conta; a linha nova do histórico não', () => {
    const historico = '∷ Usage limit reached · set to continue automatically at 1:34pm'
    const rodape = '    Continuing automatically at 1:34pm · esc to cancel'
    expect(isClaudeAutoContinueArmed(`${historico}\n${rodape}`)).toBe(true)
    expect(isClaudeAutoContinueArmed(historico)).toBe(false)
  })

  it.each([
    ['entre palavras', '    Continuing automatically at 1:34pm ·\nEsc to cancel'],
    ['no meio de uma palavra', '    Continuing automa\ntically at 1:34pm · Esc to canc\nel'],
  ])('num bloco estreito, com o rodapé quebrado %s, continua armada', (_caso, tela) => {
    expect(isClaudeAutoContinueArmed(tela)).toBe(true)
  })

  it('a linha do histórico quebrada em duas não conta', () => {
    expect(isClaudeAutoContinueArmed('∷ Usage limit reached · set to continue\nautomatically at 1:34pm · esc to cancel')).toBe(false)
    expect(isClaudeAutoContinueArmed('● Usage limit reached · continuing\nautomatically at 1:34pm · esc to cancel')).toBe(false)
  })

  it('fora do limite não há nada armado', () => {
    expect(isClaudeAutoContinueArmed('')).toBe(false)
    expect(isClaudeAutoContinueArmed('❯ continuing automatically when the build ends, esc to cancel')).toBe(false)
  })
})

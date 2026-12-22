import { describe, expect, it } from 'vitest'
import {
  cliSetupNoticeKey,
  describeCliUpdates,
  presentCliSetupStatus,
  type CliSetupStatus,
} from './cli-setup-presentation'
import { READING_TESTED_VERSIONS } from '../canvas/terminal/reading/reading-tested-versions'

function createStatus(status: Partial<CliSetupStatus>): CliSetupStatus {
  return {
    state: 'idle',
    message: '',
    updatedAt: '2026-08-13T12:00:00.000Z',
    ...status,
  }
}

describe('cli-setup-presentation', () => {
  it('says nothing when there was nothing to install', () => {
    expect(presentCliSetupStatus(createStatus({ state: 'idle' })).showIndicator).toBe(
      false,
    )
    expect(presentCliSetupStatus(null).showIndicator).toBe(false)
  })

  it('names the CLI being installed and its place in the queue', () => {
    const presentation = presentCliSetupStatus(
      createStatus({
        state: 'installing',
        clis: [
          { id: 'codex', name: 'Codex CLI', state: 'installed' },
          { id: 'claude', name: 'Claude Code CLI', state: 'installing' },
          { id: 'gemini', name: 'Gemini CLI', state: 'present' },
        ],
      }),
    )

    // A CLI ja presente na maquina nao entra na conta: ela nunca foi fila.
    expect(presentation.indicatorLabel).toBe('Instalando Claude Code CLI (2/2)')
    expect(presentation.progress).toBe(50)
  })

  it('drops the counter when there is a single CLI to install', () => {
    const presentation = presentCliSetupStatus(
      createStatus({
        state: 'installing',
        clis: [{ id: 'claude', name: 'Claude Code CLI', state: 'installing' }],
      }),
    )

    expect(presentation.indicatorLabel).toBe('Instalando Claude Code CLI')
  })

  // Sem CLI o app nao tem o que orquestrar: a falha e o unico estado que
  // interrompe e oferece acao.
  it('offers a retry when the install fails', () => {
    const presentation = presentCliSetupStatus(
      createStatus({ state: 'error', message: 'Nao foi possivel instalar: Gemini CLI.' }),
    )

    expect(presentation.canRetry).toBe(true)
    expect(presentation.showToast).toBe(true)
    expect(presentation.toastDescription).toContain('Gemini CLI')
  })

  it('com a versão anterior de volta, não diz que a CLI ficou faltando', () => {
    const present = (restored: boolean[]) =>
      presentCliSetupStatus(
        createStatus({
          state: 'error',
          message: 'Codex CLI não foi atualizada para a 0.180.0. A versão 0.179.0 voltou e continua funcionando.',
          clis: restored.map((value, index) => ({ id: `cli-${index}`, name: 'CLI', state: 'failed', restored: value })),
        }),
      )

    expect(present([true]).toastTitle).toBe('Uma atualização das CLIs de IA não deu certo')
    expect(present([true]).canRetry).toBe(true)
    expect(present([true, false]).toastTitle).toBe('Não foi possível instalar as CLIs de IA')
  })

  it('celebrates the end without asking for anything', () => {
    const presentation = presentCliSetupStatus(
      createStatus({ state: 'done', message: '2 CLIs de IA foram instaladas.' }),
    )

    expect(presentation.tone).toBe('success')
    expect(presentation.canRetry).toBe(false)
  })

  // Dispensar o andamento nao pode esconder o resultado: e ali que aparece a
  // falha, e com ela a unica acao disponivel.
  it('treats the result as a new notice, not as the one already dismissed', () => {
    const running = createStatus({ state: 'installing' })
    const failed = createStatus({ state: 'error' })

    expect(cliSetupNoticeKey(running)).toBe('em-andamento')
    expect(cliSetupNoticeKey(failed)).not.toBe(cliSetupNoticeKey(running))
  })
})

describe('aviso discreto de atualização das CLIs', () => {
  it('lista o que mudou de versão, separando a cópia do app da instalação do sistema', () => {
    const presentation = presentCliSetupStatus(
      createStatus({
        state: 'done',
        message: 'Codex CLI foi instalada e ja esta disponivel.',
        updates: [
          { id: 'codex', name: 'Codex CLI', scope: 'app', from: '0.150.1', to: '0.163.0-alpha.11' },
          { id: 'claude', name: 'Claude Code CLI', scope: 'sistema', from: '2.1.287', to: '2.1.300' },
        ],
      }),
    )

    expect(presentation.showToast).toBe(true)
    expect(presentation.tone).toBe('success')
    expect(presentation.toastTitle).toBe('CLIs de IA atualizadas')
    expect(presentation.indicatorLabel).toBe('CLIs atualizadas')
    expect(presentation.toastDescription).toBe(
      'Codex CLI 0.150.1 → 0.163.0-alpha.11 · Claude Code CLI do sistema 2.1.287 → 2.1.300. ' +
        'A aba Leitura ainda não foi conferida nesta versão de Codex CLI; se algo sair torto, use a aba Terminal.',
    )
    expect(presentation.canRetry).toBe(false)
  })

  it('a versão em que a Leitura foi conferida, ou uma CLI sem Leitura, não ganha o aviso', () => {
    const presentation = presentCliSetupStatus(
      createStatus({
        state: 'done',
        updates: [
          { id: 'claude', name: 'Claude Code CLI', scope: 'app', from: '2.1.300', to: READING_TESTED_VERSIONS.claude },
          // Correção da mesma versão: elas saem quase todo dia, e o aviso viraria ruído.
          { id: 'codex', name: 'Codex CLI', scope: 'app', from: '0.180.0', to: '0.180.7' },
          { id: 'openia', name: 'Openia', scope: 'app', from: '0.1.0', to: '0.2.0' },
        ],
      }),
    )

    expect(presentation.toastDescription).not.toContain('Leitura')
  })

  it('uma CLI que não existia aparece como instalada, sem seta', () => {
    expect(
      describeCliUpdates([{ id: 'gemini', name: 'Gemini CLI', scope: 'app', from: null, to: '0.65.0-preview.0' }]),
    ).toBe('Gemini CLI instalada (0.65.0-preview.0)')
  })

  it('a instalação fora do npm diz a origem e o aviso do canal', () => {
    expect(
      describeCliUpdates([
        {
          id: 'claude',
          name: 'Claude Code CLI',
          scope: 'sistema',
          origin: 'Homebrew',
          note: 'o canal do Homebrew esta na 2.1.300, abaixo da 2.2.0-next.1',
          from: '2.1.200',
          to: '2.1.300',
        },
      ]),
    ).toBe(
      'Claude Code CLI do sistema (Homebrew) 2.1.200 → 2.1.300 (o canal do Homebrew esta na 2.1.300, abaixo da 2.2.0-next.1)',
    )
  })

  it('sem atualização o fim continua sendo o aviso de CLIs prontas', () => {
    const presentation = presentCliSetupStatus(createStatus({ state: 'done', message: 'pronto', updates: [] }))

    expect(presentation.toastTitle).toBe('CLIs de IA prontas')
    expect(presentation.toastDescription).toBe('pronto')
  })
})

import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import {
  buildRedactedHandoffText,
  performContinuation,
  prepareRedactedTranscript,
  type ContinuationEnv,
  type ContinuationNodeOptions,
} from './account-continuation'
import { createFakeBridge, makeProposal } from './__fixtures__/account-chain-fixtures'
import { buildTerminalHandoffPrompt } from './terminal-handoff'

const TRANSCRIPT = { text: 'trabalho em andamento\n[redigido]', chars: 32, lines: 2 }

function env(overrides: Partial<ContinuationEnv> = {}) {
  const created: Array<{ sourceId: string; options: ContinuationNodeOptions }> = []
  const marked: Array<[string, string]> = []
  const base: ContinuationEnv = {
    bridge: createFakeBridge(),
    findNodeByOrigin: () => null,
    getSource: () => ({ command: 'codex', args: ['--model', 'gpt-5'], label: 'Codex · repo', cwd: '/repo' }),
    createNode: (sourceId, options) => {
      created.push({ sourceId, options })
      return 'bloco-2'
    },
    markSource: (sourceId, successorId) => marked.push([sourceId, successorId]),
    now: () => new Date('2026-09-28T17:33:00.000Z'),
    timeOptions: { timeZone: 'America/Sao_Paulo' },
    ...overrides,
  }
  return { env: base, created, marked }
}

const request = {
  proposal: makeProposal(),
  sourceNodeId: 'bloco-1',
  destinationAccountId: 'conta-b',
  autoSubmit: true,
  acknowledgeSourceActive: false,
  yolo: true,
  transcript: TRANSCRIPT,
}

describe('prepareRedactedTranscript', () => {
  it('redige no main e conta linhas do texto redigido', async () => {
    const bridge = createFakeBridge()
    const result = await prepareRedactedTranscript(bridge, 'chave sk-abc123\nfim')
    expect(result).toEqual({ ok: true, text: 'chave [redigido]\nfim', chars: 20, lines: 2 })
  })

  it('sem a ponte ou com falha, nada é enviado', async () => {
    expect((await prepareRedactedTranscript(null, 'x')).ok).toBe(false)
    const falha = createFakeBridge({ redactTranscript: () => ({ ok: false, message: 'grande demais' }) })
    expect(await prepareRedactedTranscript(falha, 'x')).toEqual({ ok: false, message: 'grande demais' })
  })
})

describe('performContinuation', () => {
  it('confirma no main e cria o bloco na conta de destino, modo cadeia, com ticket e origem', async () => {
    const bridge = createFakeBridge()
    const { env: e, created, marked } = env({ bridge })
    const outcome = await performContinuation(request, e)

    expect(outcome).toEqual({ ok: true, nodeId: 'bloco-2', reused: false })
    expect(bridge.calls).toEqual([
      {
        method: 'confirm',
        params: { proposalId: 'proposta-1', destinationAccountId: 'conta-b', transcriptChars: 32 },
      },
    ])
    expect(created).toHaveLength(1)
    const options = created[0].options
    expect(options).toMatchObject({
      command: 'codex',
      args: ['--model', 'gpt-5'],
      cwd: '/repo',
      label: 'Codex · repo · continuação (Trabalho)',
      accountId: 'conta-b',
      providerId: 'codex',
      accountMode: 'chain',
      chainTicket: 'proposta-1',
      chainOrigin: {
        switchEventId: 'proposta-1',
        fromNodeId: 'bloco-1',
        reasonClass: 'limit',
        decidedAt: '2026-09-28T17:33:00.000Z',
      },
      handoffAutoSubmit: true,
    })
    expect(options.handoffText).toContain('atingiu o limite de uso (detectado pelo app às 14:32)')
    expect(options.handoffText).toContain('[redigido]')
    // O bloco antigo só ganha a marca; nada é escrito nele.
    expect(marked).toEqual([['bloco-1', 'bloco-2']])
  })

  it('clique duplo: bloco que já nasceu desta troca é reaproveitado, sem novo confirm', async () => {
    const bridge = createFakeBridge()
    const { env: e, created } = env({ bridge, findNodeByOrigin: () => 'bloco-2' })
    expect(await performContinuation(request, e)).toEqual({ ok: true, nodeId: 'bloco-2', reused: true })
    expect(bridge.calls).toEqual([])
    expect(created).toEqual([])
  })

  it('terminal antigo ativo: nada abre e o código pede a segunda confirmação', async () => {
    const bridge = createFakeBridge({ confirm: () => ({ ok: false, code: 'SOURCE_ACTIVE' }) })
    const { env: e, created, marked } = env({ bridge })
    const outcome = await performContinuation(request, e)
    expect(outcome).toMatchObject({ ok: false, code: 'SOURCE_ACTIVE' })
    expect(created).toEqual([])
    expect(marked).toEqual([])

    await performContinuation({ ...request, acknowledgeSourceActive: true }, e)
    expect(bridge.calls.at(-1)?.params).toMatchObject({ acknowledgeSourceActive: true })
  })

  it('destino que mudou devolve a proposta nova e não cria nada', async () => {
    const nova = makeProposal({ recommendedAccountId: 'conta-c' })
    const bridge = createFakeBridge({ confirm: () => ({ ok: false, code: 'SUPERSEDED', proposal: nova }) })
    const { env: e, created } = env({ bridge })
    const outcome = await performContinuation(request, e)
    expect(outcome).toMatchObject({ ok: false, code: 'SUPERSEDED', proposal: nova })
    expect(created).toEqual([])
  })

  it('sem submissão automática o contexto vai esperando a pessoa', async () => {
    const { env: e, created } = env()
    await performContinuation({ ...request, autoSubmit: false }, e)
    expect(created[0].options.handoffAutoSubmit).toBe(false)
  })

  it('outro provedor abre com o Yolo escolhido no diálogo, não com o do bloco antigo', async () => {
    const bridge = createFakeBridge({
      confirm: () => ({ ok: true, ticket: 'proposta-1', destination: { accountId: 'conta-b', providerId: 'claude', label: 'Max' } }),
    })
    const source = { command: 'codex', args: ['--dangerously-bypass-approvals-and-sandbox'], label: 'Codex', cwd: '/repo' }
    const desmarcado = env({ bridge, getSource: () => source })
    await performContinuation({ ...request, yolo: false }, desmarcado.env)
    expect(desmarcado.created[0].options).toMatchObject({ command: 'claude', providerId: 'claude' })
    expect(desmarcado.created[0].options.args).toBeUndefined()

    const marcado = env({ bridge, getSource: () => ({ ...source, args: [] }) })
    await performContinuation(request, marcado.env)
    expect(marcado.created[0].options.args).toEqual(['--dangerously-skip-permissions'])
  })

  it('origem que sumiu não confirma nada', async () => {
    const bridge = createFakeBridge()
    const { env: e } = env({ bridge, getSource: () => null })
    expect(await performContinuation(request, e)).toMatchObject({ ok: false })
    expect(bridge.calls).toEqual([])
  })
})

describe('buildRedactedHandoffText ("Passar responsabilidade" manual)', () => {
  // A mesma redação que o main roda no `account-chain:redact-transcript`.
  const require = createRequire(import.meta.url)
  const { redactWrappedSecrets } = require('../../../../electron/services/secret-redaction.cjs') as {
    redactWrappedSecrets: (text: string) => string
  }
  const ponteDoMain = createFakeBridge({
    redactTranscript: (params) => {
      const text = redactWrappedSecrets((params as { text: string }).text)
      return { ok: true, text, chars: text.length }
    },
  })
  const entrada = (transcript: string) => ({
    sourceLabel: 'Claude · repo',
    sourceCommand: 'claude',
    cwd: '/repo',
    targetLabel: 'Codex · repo · continuação',
    transcript,
  })
  const SEGREDOS = [
    'sk-proj-AbCdEf0123456789AbCdEf0123456789AbCd',
    'ghp_0123456789abcdefghijABCDEFGHIJ012345',
  ]

  it('nenhum segredo do terminal chega ao texto da passagem', async () => {
    const transcript = [
      '$ export OPENAI_API_KEY=' + SEGREDOS[0],
      '$ git push https://x:' + SEGREDOS[1] + '@github.com/acme/repo.git',
      'feito',
    ].join('\n')
    // Antes, a passagem manual montava o texto com o histórico cru.
    expect(buildTerminalHandoffPrompt(entrada(transcript))).toContain(SEGREDOS[0])
    const result = await buildRedactedHandoffText(ponteDoMain, entrada(transcript))
    expect(result.ok).toBe(true)
    const text = result.ok ? result.text : ''
    for (const segredo of SEGREDOS) expect(text).not.toContain(segredo)
    expect(text).toContain('feito')
  })

  it('sem segredo, o texto é exatamente o de antes', async () => {
    const transcript = 'trabalho em andamento\n$ npm test\n3252 testes passaram'
    const result = await buildRedactedHandoffText(ponteDoMain, entrada(transcript))
    expect(result).toEqual({ ok: true, text: buildTerminalHandoffPrompt(entrada(transcript)) })
  })

  it('sem a ponte ou com falha na redação, nada é enviado', async () => {
    expect((await buildRedactedHandoffText(null, entrada('x'))).ok).toBe(false)
    const falha = createFakeBridge({ redactTranscript: () => ({ ok: false, message: 'grande demais' }) })
    expect(await buildRedactedHandoffText(falha, entrada('x'))).toEqual({ ok: false, message: 'grande demais' })
  })
})

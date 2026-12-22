import { describe, expect, it } from 'vitest'
import {
  accountChipLabel,
  BANNER_ACTION_LABELS,
  buildTerminalChainBanners,
  groupPendingProposals,
  chainLaunchSummary,
  confirmErrorText,
  exclusionsText,
  explainCandidateRank,
  failureClassLabel,
  formatAgo,
  formatBilling,
  formatCapacity,
  formatClockTime,
  cooldownAction,
  formatCooldown,
  formatLogin,
  formatMultiplier,
  ineligibilityText,
  isUsageBilling,
  moveChainMember,
  moveMember,
  rowMoveDelta,
  nodeIdFromPtySessionId,
  parseMultiplierInput,
  positionAnnouncement,
  ptySessionIdForNode,
  summarizeChain,
  toHistoryRow,
  toMemberUpdates,
} from './account-chain-view'
import { makeCandidate, makeDetection, makeMember, makeProposal, makeState } from './__fixtures__/account-chain-fixtures'
import type { AccountLoginCheck, AccountSwitchHistoryEntry } from '../../shared/types/account-chain'

const SP = { timeZone: 'America/Sao_Paulo' }
const NOW = Date.parse('2026-09-28T17:35:05.000Z')

describe('sessão PTY ↔ bloco', () => {
  it('ida e volta pelo prefixo canvas:', () => {
    expect(ptySessionIdForNode('abc')).toBe('canvas:abc')
    expect(nodeIdFromPtySessionId('canvas:abc')).toBe('abc')
  })

  it('sessão que não é de bloco não vira id', () => {
    expect(nodeIdFromPtySessionId('chat:1')).toBeNull()
    expect(nodeIdFromPtySessionId('canvas:')).toBeNull()
    expect(nodeIdFromPtySessionId(null)).toBeNull()
  })
})

describe('glossário', () => {
  it('rede e servidor nunca são chamados de limite', () => {
    expect(failureClassLabel('network')).not.toMatch(/limite/i)
    expect(failureClassLabel('provider')).not.toMatch(/limite/i)
    expect(failureClassLabel('timeout')).not.toMatch(/limite/i)
    expect(failureClassLabel('limit')).toBe('limite de uso')
  })
})

describe('horários', () => {
  it('mostra o horário local pedido e diz quando não há horário', () => {
    expect(formatClockTime('2026-09-28T17:32:05.000Z', SP)).toBe('14:32')
    expect(formatClockTime(null)).toBe('horário desconhecido')
    expect(formatClockTime('não é data')).toBe('horário desconhecido')
  })

  it('relativo curto em pt-BR', () => {
    expect(formatAgo('2026-09-28T17:33:05.000Z', NOW)).toBe('há 2 min')
    expect(formatAgo('2026-09-28T17:35:00.000Z', NOW)).toBe('agora')
  })
})

describe('formatCooldown', () => {
  const base = {
    accountId: 'conta-a',
    providerId: 'codex' as const,
    failureClass: 'limit' as const,
    detectedAt: '2026-09-28T17:32:05.000Z',
    untilAt: '2026-09-28T19:40:00.000Z',
    untilSource: 'texto' as const,
    alternativeUntilAt: null,
    alternativeUntilSource: null,
    evidence: null,
    needsCheck: false,
  }

  it('fim e fonte da espera', () => {
    expect(formatCooldown(base, SP)).toBe(
      'em espera até 16:40 · fonte: horário impresso pela CLI',
    )
  })

  it('mostra também a outra fonte quando medição e texto divergem', () => {
    expect(
      formatCooldown(
        { ...base, alternativeUntilAt: '2026-09-28T19:20:00.000Z', alternativeUntilSource: 'medicao' },
        SP,
      ),
    ).toBe('em espera até 16:40 · fonte: horário impresso pela CLI (medido: 16:20)')
  })

  it('auth e billing esperam uma ação, não um horário', () => {
    expect(formatCooldown({ ...base, failureClass: 'auth', untilAt: null, untilSource: 'checagem' })).toBe(
      'em espera até conferir o login de novo',
    )
    expect(formatCooldown({ ...base, failureClass: 'billing', untilAt: null, untilSource: 'checagem' })).toBe(
      'em espera até recarregar e conferir o login',
    )
  })

  it('espera vencida pede nova checagem, nunca volta a apta sozinha', () => {
    expect(formatCooldown({ ...base, needsCheck: true })).toMatch(/precisa conferir o login/)
  })

  it('espera vencida de "extra usage" pergunta à pessoa antes de liberar o uso extra', () => {
    const extra = { ...base, needsCheck: true, evidence: "You're out of extra usage · resets 1:20pm" }
    expect(formatCooldown(extra)).toBe('espera vencida · pode usar o uso extra?')
    expect(cooldownAction(extra)).toBe('allow-extra-usage')
    // Ainda correndo, é uma espera como as outras.
    expect(cooldownAction({ ...extra, needsCheck: false })).toBe('not-a-limit')
  })

  it('sem espera, nada', () => {
    expect(formatCooldown(null)).toBe('')
  })
})

describe('formatCapacity', () => {
  it('exemplo do dono: 50% × 20x = 1000', () => {
    expect(
      formatCapacity(
        {
          value: 1000,
          remainingPercent: 50,
          measuredAt: '2026-09-28T17:02:00.000Z',
          lastMeasuredAt: '2026-09-28T17:02:00.000Z',
          comparable: true,
        },
        20,
        SP,
      ),
    ).toBe('1000 = 50% × 20x · medido às 14:02')
  })

  it('sem medição atual não vira 0 nem 100', () => {
    const text = formatCapacity(
      { value: null, remainingPercent: null, measuredAt: null, lastMeasuredAt: '2026-09-28T16:02:00.000Z', comparable: true },
      1,
      SP,
    )
    expect(text).toBe('sem medição atual (última às 13:02)')
    expect(text).not.toMatch(/\b0\b|100/)
  })

  it('créditos em dinheiro não são comparáveis', () => {
    expect(
      formatCapacity(
        { value: null, remainingPercent: null, measuredAt: null, lastMeasuredAt: null, comparable: false },
        1,
      ),
    ).toMatch(/não comparável/)
  })
})

describe('multiplicador e cobrança', () => {
  it('diz a fonte do multiplicador e a divergência', () => {
    expect(formatMultiplier({ multiplier: 1, source: 'nao_declarado', declared: null, detected: null })).toBe(
      'não declarado (vale 1)',
    )
    expect(formatMultiplier({ multiplier: 20, source: 'declarado', declared: 20, detected: null })).toBe(
      '20x · declarado',
    )
    expect(formatMultiplier({ multiplier: 20, source: 'cli', declared: 5, detected: 20 })).toBe(
      '20x · informado pela CLI (você declarou 5x, a CLI informa 20x)',
    )
  })

  it('cobrança divergente é desconhecida e nunca presumida assinatura', () => {
    expect(formatBilling('assinatura', 'uso')).toMatch(/^cobrança desconhecida/)
    expect(isUsageBilling('assinatura', 'uso')).toBe(false)
    expect(formatBilling(null, null)).toBe('cobrança não declarada')
    expect(formatBilling('uso', null)).toBe('cobrança por uso (declarada)')
    expect(isUsageBilling(null, 'uso')).toBe(true)
  })
})

describe('formatLogin', () => {
  it('login conferido pela CLI diz que é checagem local', () => {
    expect(
      formatLogin(
        {
          status: 'logged_in',
          checkedAt: '2026-09-28T17:32:05.000Z',
          source: 'checagem',
          method: null,
          plan: null,
          identityStatus: 'matched',
        },
        NOW,
      ),
    ).toBe('conferido pela CLI há 3 min (checagem local)')
  })

  it('sem checagem diz que não foi conferido', () => {
    expect(formatLogin(null, NOW)).toBe('login não conferido')
  })

  const check = (values: Partial<AccountLoginCheck>): AccountLoginCheck => ({
    status: 'logged_in',
    checkedAt: '2026-09-28T17:32:05.000Z',
    source: 'checagem',
    method: null,
    plan: null,
    identityStatus: 'unbound',
    ...values,
  })

  it('Gemini é conferido por chamada ao modelo, não por checagem local', () => {
    expect(formatLogin(check({}), NOW, 'gemini')).toBe('conferido pela CLI há 3 min (chamada ao modelo)')
  })

  it('o motivo da falha só aparece no Gemini, onde o main manda um texto fixo', () => {
    const motivo = 'a Gemini CLI não atende mais contas individuais desde 18/06/2026 (a substituta é a Antigravity CLI)'
    expect(formatLogin(check({ status: 'erro', method: motivo }), NOW, 'gemini')).toBe(
      `a checagem falhou (há 3 min): ${motivo}`,
    )
    // No Openia o método é sempre "OpenRouter key store": não é motivo de falha.
    expect(formatLogin(check({ status: 'erro', method: 'OpenRouter key store' }), NOW, 'openia')).toBe(
      'a checagem falhou (há 3 min)',
    )
  })

  it('provedor sem checagem não promete que ela vem', () => {
    expect(formatLogin(check({ status: 'sem_checagem' }), NOW)).toBe(
      'a CLI deste provedor não oferece como conferir o login',
    )
  })
})

describe('ineligibilityText', () => {
  it('prefere o texto do main e cai no glossário', () => {
    expect(ineligibilityText('em-espera', 'em espera até 16:40')).toBe('em espera até 16:40')
    expect(ineligibilityText('sem-checagem-de-login')).toMatch(/não oferece como conferir o login/)
    expect(ineligibilityText(null)).toBe('')
  })
})

describe('summarizeChain', () => {
  it('desligada por padrão', () => {
    expect(summarizeChain(makeState({ settings: { enabled: false, strategy: 'manual', maxHopsPerLineage: 3, proactiveEnabled: false, proactiveThresholdPercent: 90, updatedAt: null } }))).toMatch(
      /^Desligada/,
    )
  })

  it('ligada sem contas habilitadas pede para habilitar', () => {
    expect(summarizeChain(makeState({ members: [makeMember({ enabled: false })] }))).toBe(
      'Ligada · 0 contas habilitadas: habilite as que podem receber trocas.',
    )
  })

  it('conta travada (sem checagem de login) não conta como habilitada', () => {
    expect(
      summarizeChain(makeState({ members: [makeMember({ enabled: true, locked: true, providerId: 'gemini' })] })),
    ).toMatch(/0 contas habilitadas/)
  })

  it('conta habilitadas e aptas', () => {
    expect(
      summarizeChain(
        makeState({
          members: [makeMember(), makeMember({ accountId: 'conta-b', eligible: false, reason: 'em-espera' })],
        }),
      ),
    ).toBe('Ligada · 2 contas habilitadas, 1 apta agora · Ordem manual.')
  })
})

describe('ordem da lista', () => {
  const members = [
    makeMember({ accountId: 'a', label: 'Pessoal' }),
    makeMember({ accountId: 'b', label: 'Trabalho' }),
    makeMember({ accountId: 'c', label: 'Reserva' }),
  ]

  it('move para cima e para baixo sem mutar a lista original', () => {
    expect(moveMember(members, 'b', -1)?.map((item) => item.accountId)).toEqual(['b', 'a', 'c'])
    expect(moveMember(members, 'b', 1)?.map((item) => item.accountId)).toEqual(['a', 'c', 'b'])
    expect(members.map((item) => item.accountId)).toEqual(['a', 'b', 'c'])
  })

  it('fora dos limites não manda nada', () => {
    expect(moveMember(members, 'a', -1)).toBeNull()
    expect(moveMember(members, 'c', 1)).toBeNull()
    expect(moveMember(members, 'x', 1)).toBeNull()
  })

  it('só move, anuncia e leva o foco quando o main aceita', async () => {
    const saved: string[][] = []
    const save = (ok: boolean) => async (next: typeof members) => {
      saved.push(next.map((item) => item.accountId))
      return ok ? { ok: true } : { ok: false }
    }

    await expect(moveChainMember({ members, accountId: 'c', delta: -1, busy: false, save: save(true) })).resolves.toEqual({
      moved: true,
      accountId: 'c',
      announcement: 'Reserva agora é a 2ª',
    })
    // O main recusou (ou deu conflito): nada anunciado, o foco fica onde está.
    await expect(moveChainMember({ members, accountId: 'c', delta: -1, busy: false, save: save(false) })).resolves.toEqual({
      moved: false,
    })
    // `run` já ocupado devolve null: também não moveu.
    await expect(moveChainMember({ members, accountId: 'c', delta: -1, busy: false, save: async () => null })).resolves.toEqual({
      moved: false,
    })
    expect(saved).toEqual([['a', 'c', 'b'], ['a', 'c', 'b']])
  })

  it('com a tela ocupada (checagem em curso) nem pede ao main', async () => {
    let calls = 0
    const outcome = await moveChainMember({
      members,
      accountId: 'c',
      delta: -1,
      busy: true,
      save: async () => {
        calls += 1
        return { ok: true }
      },
    })
    expect(outcome).toEqual({ moved: false })
    expect(calls).toBe(0)
  })

  it('Alt+setas só reordenam com o foco na própria linha', () => {
    expect(rowMoveDelta({ key: 'ArrowUp', altKey: true, onRow: true })).toBe(-1)
    expect(rowMoveDelta({ key: 'ArrowDown', altKey: true, onRow: true })).toBe(1)
    // Alt+↓ no seletor de cobrança abre o seletor; no multiplicador e no checkbox, nada move.
    expect(rowMoveDelta({ key: 'ArrowDown', altKey: true, onRow: false })).toBeNull()
    expect(rowMoveDelta({ key: 'ArrowUp', altKey: true, onRow: false })).toBeNull()
    expect(rowMoveDelta({ key: 'ArrowDown', altKey: false, onRow: true })).toBeNull()
    expect(rowMoveDelta({ key: 'Enter', altKey: true, onRow: true })).toBeNull()
  })

  it('anuncia a posição nova em ordinal', () => {
    expect(positionAnnouncement('Pessoal', 1)).toBe('Pessoal agora é a 2ª')
  })

  it('a regravação leva a lista inteira, na ordem, sem campos derivados', () => {
    expect(toMemberUpdates(members.slice(0, 1))).toEqual([
      { accountId: 'a', enabled: true, billingDeclared: null, multiplierDeclared: null },
    ])
  })
})

describe('parseMultiplierInput', () => {
  it('aceita 1 a 100, vírgula e o x no fim; vazio é não declarado', () => {
    expect(parseMultiplierInput('20')).toEqual({ ok: true, value: 20 })
    expect(parseMultiplierInput('2,5x')).toEqual({ ok: true, value: 2.5 })
    expect(parseMultiplierInput('  ')).toEqual({ ok: true, value: null })
  })

  it('recusa fora da faixa e texto', () => {
    expect(parseMultiplierInput('0')).toEqual({ ok: false })
    expect(parseMultiplierInput('101')).toEqual({ ok: false })
    expect(parseMultiplierInput('muito')).toEqual({ ok: false })
  })
})

describe('toHistoryRow', () => {
  const entry: AccountSwitchHistoryEntry = {
    id: 'evento-1',
    kind: 'continuation',
    state: 'spawned',
    from: { accountId: 'conta-a', providerId: 'codex', label: 'Pessoal' },
    to: { accountId: 'conta-b', providerId: 'codex', label: 'Trabalho' },
    failureClass: 'limit',
    reason: 'Limite de uso da conta Pessoal',
    strategy: 'manual',
    chosenBy: 'chain',
    sourceSessionId: 'canvas:bloco-1',
    targetSessionId: 'canvas:bloco-2',
    detectedAt: '2026-09-28T17:32:05.000Z',
    proposedAt: '2026-09-28T17:32:06.000Z',
    decidedAt: '2026-09-28T17:33:00.000Z',
    spawnedAt: '2026-09-28T17:33:02.000Z',
    sourceActiveAck: false,
    transcriptChars: 1200,
    postSwitchFailure: null,
  }

  it('origem → destino, motivo, estado e o bloco novo', () => {
    const row = toHistoryRow(entry, NOW, SP)
    expect(row.route).toBe('Pessoal (Codex) → Trabalho (Codex)')
    expect(row.reason).toBe('Limite de uso da conta Pessoal')
    expect(row.stateLabel).toBe('bloco aberto')
    expect(row.when).toBe('28/09/2026, 14:33')
    expect(row.at).toBe(entry.spawnedAt)
    expect(row.nodeId).toBe('bloco-2')
  })

  it('recusa de permissão ou de teto de custo não é "troca de provedor"', () => {
    const row = toHistoryRow({ ...entry, kind: 'provider_switch', state: 'refused', to: null }, NOW, SP)
    expect(row.kindLabel).toBe('pedido no chat')
    expect(row.route).toBe('Pessoal (Codex)')
    expect(toHistoryRow({ ...entry, kind: 'provider_switch' }, NOW, SP).kindLabel).toBe('troca de provedor no chat')
  })

  it('"Ir para o bloco" tem nome acessível próprio por linha, começando pelo texto visível', () => {
    // Antes todos os botões do registro se chamavam só "Ir para o bloco".
    const primeira = toHistoryRow(entry, NOW, SP)
    const segunda = toHistoryRow(
      {
        ...entry,
        id: 'evento-2',
        to: { accountId: 'conta-c', providerId: 'claude', label: 'Max' },
        spawnedAt: '2026-09-28T18:10:00.000Z',
      },
      NOW,
      SP,
    )
    expect(primeira.focusLabel).toBe('Ir para o bloco: Pessoal (Codex) para Trabalho (Codex), 28/09/2026, 14:33')
    expect(segunda.focusLabel).toMatch(/^Ir para o bloco: Pessoal \(Codex\) para Max \(Claude\), 28\/09\/2026, 15:10$/)
    expect(primeira.focusLabel).not.toBe(segunda.focusLabel)
  })

  it('aviso sem destino aponta para o bloco de origem; Login do sistema tem nome', () => {
    const row = toHistoryRow(
      {
        ...entry,
        kind: 'notice',
        state: 'noticed',
        to: null,
        from: { accountId: null, providerId: 'claude', label: null },
        targetSessionId: null,
        spawnedAt: null,
        decidedAt: null,
        reason: '',
      },
      NOW,
      SP,
    )
    expect(row.route).toBe('Login do sistema (Claude)')
    expect(row.reason).toBe('limite de uso')
    expect(row.nodeId).toBe('bloco-1')
  })
})

describe('accountChipLabel', () => {
  it('fixa é o padrão sem modo gravado', () => {
    expect(accountChipLabel({ accountId: 'conta-a', accountLabel: 'Pessoal' }).text).toBe('Pessoal · fixa')
  })

  it('cadeia e Login do sistema', () => {
    expect(
      accountChipLabel({ accountId: 'conta-a', accountLabel: 'Pessoal', accountMode: 'chain' }).text,
    ).toBe('Pessoal · cadeia')
    expect(accountChipLabel({ accountId: '', accountMode: 'chain' }).text).toBe('Login do sistema')
  })
})

describe('prévia e recomendação', () => {
  it('explica a posição conforme a estratégia', () => {
    const candidate = makeCandidate({
      capacity: { value: 1000, remainingPercent: 50, measuredAt: null, lastMeasuredAt: null, comparable: true },
      multiplier: 20,
    })
    expect(explainCandidateRank('manual', candidate, 0)).toBe('1ª apta na ordem manual')
    expect(explainCandidateRank('round_robin', candidate, 0)).toBe('próxima do rodízio')
    expect(explainCandidateRank('most_capacity', candidate, 0)).toBe('maior capacidade: 1000 = 50% × 20x')
    expect(
      explainCandidateRank('most_capacity', makeCandidate(), 1),
    ).toBe('sem medição atual, não comparada')
    expect(explainCandidateRank('subscription_first', makeCandidate({ billingDeclared: 'assinatura', billingDetected: 'uso' }), 0)).toBe(
      'cobrança desconhecida, depois das assinaturas',
    )
  })

  it('a prévia da Automática diz qual conta e por quê', () => {
    expect(chainLaunchSummary(makeProposal({ kind: 'launch' }))).toBe(
      'A cadeia vai usar: Trabalho (Codex) · 1ª apta na ordem manual.',
    )
    expect(chainLaunchSummary(makeProposal({ recommendedAccountId: null }))).toBeNull()
  })

  it('nenhuma conta apta lista o motivo de cada uma', () => {
    expect(
      exclusionsText([
        { accountId: 'a', providerId: 'codex', label: 'Pessoal', reason: 'em-espera', reasonText: null },
        { accountId: 'b', providerId: 'codex', label: 'Trabalho', reason: 'login-nao-conferido', reasonText: null },
      ]),
    ).toBe('Pessoal (Codex): em espera; Trabalho (Codex): login não conferido há pouco')
    expect(exclusionsText([])).toMatch(/Nenhuma conta/)
  })

  it('recusa do confirm vira texto que diz que nada foi aberto', () => {
    expect(confirmErrorText('EXPIRED')).toMatch(/Nada foi aberto/)
    expect(confirmErrorText('NOT_PENDING')).toMatch(/Nada foi aberto/)
    expect(confirmErrorText('OUTRO', 'falhou no main')).toBe('falhou no main')
  })
})

describe('faixas do bloco', () => {
  it('uso extra vencido: o bloco da conta pergunta, com "Sim, pode usar" e "Agora não"', () => {
    const cooldown = { ...makeProposal().cooldown!, needsCheck: true, evidence: "You're out of extra usage · resets 1:20pm" }
    const faixas = (espera: typeof cooldown | null) =>
      buildTerminalChainBanners({
        proposal: null,
        detection: null,
        successor: null,
        member: { accountId: 'conta-a', label: 'Pessoal', cooldown: espera },
      })

    const [banner] = faixas(cooldown)
    expect(banner.text).toMatch(/^Pode usar o uso extra\? A espera da conta Pessoal venceu/)
    expect(banner.actions.map((action) => BANNER_ACTION_LABELS[action])).toEqual(['Sim, pode usar', 'Agora não'])
    expect(banner.accountId).toBe('conta-a')
    expect(faixas({ ...cooldown, needsCheck: false })).toEqual([])
    expect(faixas(null)).toEqual([])
  })

  it('proposta aberta: motivo, horário, espera e Ver opções / Não era limite', () => {
    const [banner] = buildTerminalChainBanners({
      proposal: makeProposal(),
      detection: makeDetection(),
      successor: null,
      timeOptions: SP,
    })
    expect(banner.text).toBe(
      'Limite de uso da conta Pessoal às 14:32 · em espera até 16:40 · fonte: horário impresso pela CLI · a cadeia tem uma proposta de troca',
    )
    expect(banner.actions).toEqual(['view-options', 'not-a-limit'])
  })

  it('troca antecipada: "Uso acima do limiar", sem espera e sem "Não era limite"', () => {
    const [banner] = buildTerminalChainBanners({
      proposal: makeProposal({ failureClass: 'threshold', cooldown: null }),
      detection: null,
      successor: null,
      timeOptions: SP,
    })
    expect(banner.text).toBe('Uso acima do limiar da conta Pessoal às 14:32 · a cadeia tem uma proposta de troca')
    expect(banner.actions).toEqual(['view-options'])
  })

  it('bloco fixo: aviso e Passar responsabilidade, nunca proposta', () => {
    const [banner] = buildTerminalChainBanners({
      proposal: null,
      detection: makeDetection({ outcome: 'noticed', accountMode: 'pinned', proposalId: null }),
      successor: null,
      timeOptions: SP,
    })
    expect(banner.text).toMatch(/bloco fixo: nada troca sozinho$/)
    expect(banner.actions).not.toContain('view-options')
    expect(banner.actions).toContain('pass-responsibility')
  })

  it('Login do sistema só avisa; rede nunca vira limite', () => {
    const [sistema] = buildTerminalChainBanners({
      proposal: null,
      detection: makeDetection({ outcome: 'noticed', accountId: null, accountLabel: null, proposalId: null }),
      successor: null,
      timeOptions: SP,
    })
    expect(sistema.text).toContain('no Login do sistema')
    expect(sistema.text).toContain('Login do sistema: só aviso')
    const [rede] = buildTerminalChainBanners({
      proposal: null,
      detection: makeDetection({ outcome: 'informational', failureClass: 'network' }),
      successor: null,
      timeOptions: SP,
    })
    expect(rede.text).toBe('Falha de rede às 14:32; trocar de conta não resolve.')
    expect(rede.text).not.toMatch(/limite/i)
    expect(rede.actions).toEqual(['dismiss'])
  })

  it('ambíguo pergunta; perda de login oferece refazer o login no próprio terminal', () => {
    const [ambiguo] = buildTerminalChainBanners({
      proposal: null,
      detection: makeDetection({ outcome: 'ambiguous', ambiguous: true, proposalId: null }),
      successor: null,
    })
    expect(ambiguo.actions).toEqual(['treat-as-limit', 'ignore'])
    const [auth] = buildTerminalChainBanners({
      proposal: null,
      detection: makeDetection({ outcome: 'noticed', failureClass: 'auth', proposalId: null }),
      successor: null,
    })
    expect(auth.actions[0]).toBe('relogin')
  })

  it('o mesmo limite depois de "Agora não" avisa sem proposta e oferece a troca sob demanda', () => {
    const [aviso] = buildTerminalChainBanners({
      proposal: null,
      detection: makeDetection({
        outcome: 'declined_again',
        proposalId: null,
        detectedAt: '2026-09-28T17:40:00.000Z',
        declinedAt: '2026-09-28T17:33:00.000Z',
      }),
      successor: null,
      timeOptions: SP,
    })
    expect(aviso.tone).toBe('info')
    expect(aviso.text).toBe('Limite de uso da conta Pessoal de novo às 14:40 · você recusou a troca às 14:33')
    expect(aviso.actions).toEqual(['switch-account', 'dismiss'])
    expect(aviso.detectionId).toBe('deteccao-1')
    expect(aviso.proposalId).toBeNull()
    expect(BANNER_ACTION_LABELS['switch-account']).toBe('Trocar de conta')
  })

  it('troca antecipada: o bloco antigo segue rodando, a faixa não diz "Parado"', () => {
    const [banner] = buildTerminalChainBanners({
      proposal: null,
      detection: null,
      successor: { nodeId: 'bloco-2', label: 'Codex 2', at: '2026-09-28T17:33:00.000Z', reasonClass: 'threshold' },
      timeOptions: SP,
    })
    expect(banner.text).toBe('Uso acima do limiar · continuado em Codex 2 às 14:33')
  })

  it('bloco antigo mostra "continuado em" e só foca o novo', () => {
    const banners = buildTerminalChainBanners({
      proposal: null,
      detection: null,
      successor: { nodeId: 'bloco-2', label: 'Codex · continuação (Trabalho)', at: '2026-09-28T17:33:00.000Z', reasonClass: 'limit' },
      timeOptions: SP,
    })
    expect(banners).toHaveLength(1)
    expect(banners[0].text).toBe('Parado por limite de uso · continuado em Codex · continuação (Trabalho) às 14:33')
    expect(banners[0].actions).toEqual(['go-to-successor'])
  })
})

describe('groupPendingProposals', () => {
  it('agrupa pela mesma detecção da mesma conta e ignora a abertura em curso', () => {
    const groups = groupPendingProposals([
      makeProposal({ id: 'p1', proposedAt: '2026-09-28T17:32:07.000Z' }),
      makeProposal({ id: 'p2', sourceSessionId: 'canvas:bloco-2', proposedAt: '2026-09-28T17:32:06.000Z' }),
      makeProposal({ id: 'p3', incidentKey: 'outra', from: { ...makeProposal().from, label: 'Trabalho' } }),
      makeProposal({ id: 'lancamento', kind: 'launch', incidentKey: null }),
    ])
    expect(groups).toEqual([
      {
        key: 'conta-a|2026-09-28T17:32:05.000Z',
        proposalIds: ['p2', 'p1'],
        firstProposalId: 'p2',
        text: 'Conta Pessoal (Codex) bateu o limite em 2 blocos',
      },
      { key: 'outra', proposalIds: ['p3'], firstProposalId: 'p3', text: 'Conta Trabalho (Codex) bateu o limite em 1 bloco' },
    ])
  })
})

describe('cooldownAction', () => {
  const base = {
    accountId: 'conta-a',
    providerId: 'codex' as const,
    failureClass: 'limit' as const,
    detectedAt: '2026-09-28T17:32:05.000Z',
    untilAt: '2026-09-28T19:40:00.000Z',
    untilSource: 'texto' as const,
    alternativeUntilAt: null,
    alternativeUntilSource: null,
    evidence: null,
    needsCheck: false,
  }

  it('espera de limite vencida pede conferir o login, não "Não era limite" (que não tinha efeito nela)', () => {
    // Decisão do Felipe (11/11/2026, opção B): a regra 5 da política continua — a conta só volta depois da checagem.
    expect(cooldownAction({ ...base, needsCheck: true })).toBe('check-login')
  })

  it('espera de limite correndo oferece "Não era limite"; cobrança, "Já recarreguei"; login, nada', () => {
    expect(cooldownAction(base)).toBe('not-a-limit')
    expect(cooldownAction({ ...base, failureClass: 'billing', untilAt: null, untilSource: 'checagem' })).toBe('recharged')
    expect(cooldownAction({ ...base, failureClass: 'auth', untilAt: null, untilSource: 'checagem' })).toBeNull()
    expect(cooldownAction(null)).toBeNull()
  })
})

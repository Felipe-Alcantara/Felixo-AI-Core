import { describe, expect, it } from 'vitest'
import {
  buildContextFileReferences,
  buildInlineFallback,
  contextFileKindForPrompt,
  promptInsertionSourceForContextKind,
  isAgentCliCommand,
  isWindowsCommandPath,
  quoteContextFileName,
  splitInitialContext,
} from './context-file-delivery'

describe('context-file-delivery', () => {
  it('maps technical artifact kinds to prompt insertion origins', () => {
    expect(promptInsertionSourceForContextKind('catalog-prompt')).toBe('catalog')
    expect(promptInsertionSourceForContextKind('skill-prompt')).toBe('skill')
    expect(promptInsertionSourceForContextKind('manual-prompt')).toBe('manual')
    expect(promptInsertionSourceForContextKind('scratchpad-link')).toBe('file')
    expect(promptInsertionSourceForContextKind('initial-context')).toBe('system')
  })

  it('keeps agent slash commands out of the file channel', () => {
    expect(isAgentCliCommand('/resume\r')).toBe(true)
    expect(isAgentCliCommand('/clear')).toBe(true)
    expect(isAgentCliCommand('Leia o arquivo /resume antes de agir')).toBe(false)
  })

  it('classifies submitted prompts as handoff payloads', () => {
    expect(contextFileKindForPrompt('tarefa longa\r')).toBe('handoff')
    expect(contextFileKindForPrompt('contexto permanente')).toBe('initial-context')
  })

  it('quotes an artifact name containing a double quote without adding a path', () => {
    expect(quoteContextFileName('felixo-context-um"arquivo.txt')).toBe('"felixo-context-um\\"arquivo.txt"')
  })

  it('separates generated startup sections without rewriting their bodies', () => {
    const quality = 'qualidade literal\ncom dois parágrafos'
    const identity = 'Sua identidade no canvas:\n- Agente A'
    const result = splitInitialContext(
      `${quality}\n\nContexto do canvas:\ncanvas\n\n${identity}\n\nSkills disponíveis neste sistema\nskills`,
    )

    expect(result.map((part) => part.kind)).toEqual([
      'initial-context',
      'agent-identity',
      'skills-manifest',
    ])
    expect(result[0].content).toBe(quality)
    expect(result[1].content).toBe(identity)
    expect(result.some((part) => part.content.startsWith('Contexto do canvas:'))).toBe(false)
  })

  it('lists every delivered file and preserves submission on the compact reference', () => {
    const reference = buildContextFileReferences(
      [
        { kind: 'initial-context', name: 'felixo-context-1-initial-context.txt' },
        { kind: 'handoff', name: 'felixo-context-2-handoff.txt' },
      ],
      true,
    )

    expect(reference).toContain('initial-context: "felixo-context-1-initial-context.txt"')
    expect(reference).toContain('handoff: "felixo-context-2-handoff.txt"')
    expect(reference).toContain('felixo context read "felixo-context-1-initial-context.txt"')
    expect(reference).not.toContain('/tmp/')
    expect(reference).toContain('não fazem parte do repositório')
    expect(reference.endsWith('\r')).toBe(true)
  })

  it('usa o caminho absoluto do comando quando a ponte devolve um, em vez do nome nu', () => {
    // Regressão: uma função de shell de outra ferramenta com o mesmo nome
    // "felixo" (instalada no .bashrc/.zshrc da pessoa) vence o PATH em
    // bash/zsh — o nome nu roda o comando errado, sem erro nenhum.
    const reference = buildContextFileReferences(
      [{ kind: 'catalog-prompt', name: 'felixo-context-1-catalog-prompt.txt' }],
      false,
      '/opt/Felixo AI Core/bin/felixo',
    )

    expect(reference).toContain(
      'Leia com: "/opt/Felixo AI Core/bin/felixo" context read "felixo-context-1-catalog-prompt.txt"',
    )
    expect(reference).not.toMatch(/Leia com: felixo context read/)
    expect(reference).toContain('outro comando de mesmo nome pode existir no seu shell')
  })

  it('cai no nome nu "felixo" quando a ponte não devolve o caminho do comando', () => {
    const reference = buildContextFileReferences(
      [{ kind: 'catalog-prompt', name: 'felixo-context-1-catalog-prompt.txt' }],
      false,
    )

    expect(reference).toContain('Leia com: felixo context read "felixo-context-1-catalog-prompt.txt"')
  })

  it('com o pedido da pessoa entre os arquivos enviados, manda executá-lo depois de ler', () => {
    const contexto = { kind: 'initial-context' as const, name: 'a.txt' }
    const pedido = { kind: 'manual-prompt' as const, name: 'b.txt' }

    // Sem a frase o agente lia o "Primeiro pedido" como contexto e perguntava o que fazer.
    expect(buildContextFileReferences([contexto, pedido], true)).toContain('O arquivo manual-prompt é o pedido da pessoa: depois de ler tudo, execute-o.')
    expect(buildContextFileReferences([contexto], true)).not.toContain('execute-o')
    // Sem Enter a pessoa ainda vai escrever o que quer.
    expect(buildContextFileReferences([contexto, pedido], false)).not.toContain('execute-o')
  })

  it('marks inline fallback visibly', () => {
    expect(buildInlineFallback('corpo\r')).toMatch(/^AVISO DO FELIXO AI CORE/)
    expect(buildInlineFallback('corpo\r').endsWith('\r')).toBe(true)
  })
})

describe('linha de leitura por sistema', () => {
  const posix = '/home/ana/.config/felixo-ai-core/bin/felixo'
  const windows = 'C:\\Users\\Ana Maria\\AppData\\Roaming\\Felixo AI Core\\bin\\felixo.cmd'

  it('caminho de Windows ganha a linha do PowerShell com &, uma por arquivo', () => {
    const text = buildContextFileReferences(
      [
        { name: 'felixo-context-1-a.txt', kind: 'catalog-prompt' },
        { name: 'felixo-context-2-b.txt', kind: 'skills-manifest' },
      ],
      false,
      windows,
    )
    expect(text).toContain(`  Leia com: "${windows}" context read "felixo-context-1-a.txt"`)
    expect(text).toContain(`  No PowerShell: & "${windows}" context read "felixo-context-1-a.txt"`)
    expect(text.match(/No PowerShell: &/g)).toHaveLength(2)
  })

  it('sem Enter, termina em espaço: o que a pessoa escreve em seguida não cola no nome do arquivo', () => {
    const arquivo = [{ name: 'x.txt', kind: 'handoff' as const }]
    expect(buildContextFileReferences(arquivo, false)).toMatch(/"x\.txt" $/)
    expect(buildContextFileReferences(arquivo, true)).toMatch(/"x\.txt"\r$/)
  })

  it('caminho POSIX e nome nu não ganham a linha do PowerShell', () => {
    expect(buildContextFileReferences([{ name: 'x.txt', kind: 'handoff' }], false, posix)).not.toContain('PowerShell: &')
    expect(buildContextFileReferences([{ name: 'x.txt', kind: 'handoff' }], false)).not.toContain('PowerShell: &')
  })

  it('reconhece caminho de Windows com letra, barra normal e rede', () => {
    expect(isWindowsCommandPath(windows)).toBe(true)
    expect(isWindowsCommandPath('c:/x/felixo.cmd')).toBe(true)
    expect(isWindowsCommandPath('\\\\servidor\\pasta\\felixo.cmd')).toBe(true)
    expect(isWindowsCommandPath(posix)).toBe(false)
    expect(isWindowsCommandPath('felixo')).toBe(false)
  })
})


describe('instrução do preset como artefato próprio', () => {
  const texto = [
    'Siga o padrão de qualidade.',
    'Sua identidade no canvas: Revisor',
    'Skills disponíveis neste sistema (leia a que serve):\n- x',
    'Preset deste agente: Revisor de PR\n\nRevise o diff.',
    'ARQUIVO DE PLANEJAMENTO OBRIGATÓRIO\nCaminho: "plano.md"',
  ].join('\n\n')

  it('corta o preset num artefato agent-preset e tira ele do skills-manifest', () => {
    const parts = splitInitialContext(texto)
    const preset = parts.find((part) => part.kind === 'agent-preset')
    const manifesto = parts.find((part) => part.kind === 'skills-manifest')
    expect(preset?.content).toBe('Preset deste agente: Revisor de PR\n\nRevise o diff.')
    expect(manifesto?.content).not.toContain('Preset deste agente')
  })

  it('o arquivo de planejamento não cai dentro do preset', () => {
    const parts = splitInitialContext(texto)
    expect(parts.find((part) => part.kind === 'agent-preset')?.content).not.toContain('PLANEJAMENTO')
    expect(parts.at(-1)?.content).toContain('ARQUIVO DE PLANEJAMENTO OBRIGATÓRIO')
  })

  it('a origem do artefato é preset, não sistema', () => {
    expect(promptInsertionSourceForContextKind('agent-preset')).toBe('preset')
  })
})

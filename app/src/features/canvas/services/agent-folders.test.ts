import { describe, expect, it } from 'vitest'
import { buildClaudeFolderArgs, folderRejection } from './agent-folders'
import { buildAgentArgs } from './agent-launch-options'

const raw = String.raw

describe('pastas liberadas do agente', () => {
  it('recusa raiz, sistema, rede e caminho relativo', () => {
    const ruins = [raw`C:\\`, 'C:', '/', raw`\\servidor\pasta`, raw`C:\Windows\System32`, '/etc', 'pasta', raw`C:\a\..\b`, ' ']
    for (const p of ruins) expect(folderRejection(p), p).not.toBeNull()
    expect(folderRejection(raw`C:\Users\Pessoa Exemplo\Imagens`)).toBeNull()
    expect(folderRejection(raw`J:\Programação\Fotos\\`)).toBeNull()
  })

  it('monta --add-dir e nega Edit só nas pastas de leitura (espaço e acento)', () => {
    expect(
      buildClaudeFolderArgs([
        { path: raw`C:\Users\Pessoa Exemplo\Imagens`, mode: 'leitura' },
        { path: raw`J:\Programação\Docs`, mode: 'escrita' },
        { path: raw`C:\\`, mode: 'escrita' },
      ]),
    ).toEqual([
      raw`--add-dir=C:\Users\Pessoa Exemplo\Imagens`,
      raw`--add-dir=J:\Programação\Docs`,
      '--disallowedTools=Edit(//c/Users/Pessoa Exemplo/Imagens/**)',
    ])
  })

  it('colchete no nome não solta o "só ler" do Claude', () => {
    expect(buildClaudeFolderArgs([{ path: raw`C:\x\Fotos [antigas] (1), v2`, mode: 'leitura' }])).toEqual([
      raw`--add-dir=C:\x\Fotos [antigas] (1), v2`,
      '--disallowedTools=Edit(//c/x/Fotos ?antigas? (1), v2/**)',
    ])
  })

  it('padrão não amplia nada e outras CLIs ignoram', () => {
    expect(buildAgentArgs({ agentId: 'claude' })).toEqual([])
    expect(buildAgentArgs({ agentId: 'codex', folders: [{ path: raw`C:\x\y`, mode: 'escrita' }] })).toEqual([])
    expect(buildAgentArgs({ agentId: 'claude', folders: [{ path: raw`C:\x\y`, mode: 'escrita' }] })).toEqual([raw`--add-dir=C:\x\y`])
  })
})

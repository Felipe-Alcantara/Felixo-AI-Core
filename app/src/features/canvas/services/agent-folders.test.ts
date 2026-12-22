import { describe, expect, it } from 'vitest'
import { buildFolderArgs, buildFoldersInstruction, folderRejection, usableFolders } from './agent-folders'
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
      buildFolderArgs('claude', [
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
    expect(buildFolderArgs('claude', [{ path: raw`C:\x\Fotos [antigas] (1), v2`, mode: 'leitura' }])).toEqual([
      raw`--add-dir=C:\x\Fotos [antigas] (1), v2`,
      '--disallowedTools=Edit(//c/x/Fotos ?antigas? (1), v2/**)',
    ])
  })

  it('Codex só torna gravável a pasta de "ler e alterar"; Gemini inclui as duas, sem vírgula', () => {
    const folders = [
      { path: raw`C:\x\Imagens`, mode: 'leitura' as const },
      { path: raw`C:\x\Docs`, mode: 'escrita' as const },
      { path: raw`C:\x\a, b`, mode: 'escrita' as const },
    ]
    expect(buildFolderArgs('codex', folders.slice(0, 2))).toEqual([raw`--add-dir=C:\x\Docs`])
    expect(buildAgentArgs({ agentId: 'gemini', folders })).toEqual([
      raw`--include-directories=C:\x\Imagens`,
      raw`--include-directories=C:\x\Docs`,
    ])
  })

  it('o contexto inicial lista cada pasta e o que pode nela', () => {
    expect(buildFoldersInstruction([])).toBeUndefined()
    const text = buildFoldersInstruction(usableFolders('codex', [
      { path: raw`C:\x\Imagens`, mode: 'leitura' },
      { path: raw`C:\x\Docs`, mode: 'escrita' },
    ]))
    expect(text).toContain(raw`- "C:\x\Imagens": só ler`)
    expect(text).toContain(raw`- "C:\x\Docs": ler e alterar`)
  })

  it('padrão não amplia nada e as CLIs sem suporte ignoram', () => {
    expect(buildAgentArgs({ agentId: 'claude' })).toEqual([])
    expect(buildAgentArgs({ agentId: 'antigravity', folders: [{ path: raw`C:\x\y`, mode: 'escrita' }] })).toEqual([])
    expect(buildAgentArgs({ agentId: 'claude', folders: [{ path: raw`C:\x\y`, mode: 'escrita' }] })).toEqual([raw`--add-dir=C:\x\y`])
  })
})

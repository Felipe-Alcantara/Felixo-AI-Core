import { describe, expect, it } from 'vitest'
import { isConflict, parseStatusEntries, splitPath, statusDescriptor } from './git-status'

describe('parseStatusEntries', () => {
  it('separa o lado do stage do lado da árvore de trabalho', () => {
    const entries = parseStatusEntries([
      '## main...origin/main',
      ' M src/editado.ts',
      'M  src/preparado.ts',
      'MM src/nos-dois.ts',
      '?? src/novo.ts',
    ])

    // O cabeçalho de branch não é arquivo.
    expect(entries).toHaveLength(4)

    const porCaminho = new Map(entries.map((item) => [item.path, item]))
    expect(porCaminho.get('src/editado.ts')).toMatchObject({ staged: false, unstaged: true })
    expect(porCaminho.get('src/preparado.ts')).toMatchObject({ staged: true, unstaged: false })

    // Editado depois de adicionado: precisa aparecer nos DOIS grupos, senão a
    // pessoa commita achando que mandou a versão que está vendo na tela.
    expect(porCaminho.get('src/nos-dois.ts')).toMatchObject({ staged: true, unstaged: true })
  })

  it('trata arquivo novo como untracked, e não como modificação', () => {
    const [entry] = parseStatusEntries(['?? src/novo.ts'])

    expect(entry.untracked).toBe(true)
    // Untracked não tem versão anterior: chamá-lo de "unstaged" pediria um
    // diff contra algo que não existe.
    expect(entry.staged).toBe(false)
    expect(entry.unstaged).toBe(false)
  })

  it('lê renomeação e guarda o nome anterior', () => {
    const [entry] = parseStatusEntries(['R  src/velho.ts -> src/novo-nome.ts'])

    expect(entry.path).toBe('src/novo-nome.ts')
    expect(entry.originalPath).toBe('src/velho.ts')
    expect(entry.staged).toBe(true)
  })

  it('desfaz o escape octal de caminho acentuado', () => {
    // Com core.quotePath ligado (o padrão) o git entrega o caminho escapado.
    const [entry] = parseStatusEntries([' M "src/configura\\303\\247\\303\\243o.ts"'])

    expect(entry.path).toBe('src/configuração.ts')
  })

  it('ignora linha curta demais para ter caminho', () => {
    expect(parseStatusEntries(['', ' M', '## main'])).toEqual([])
  })
})

describe('statusDescriptor', () => {
  it('compara com o último commit: stage e árvore juntos', () => {
    const letra = (linha: string) => statusDescriptor(parseStatusEntries([linha])[0]).letter

    // Adicionado e editado de novo continua sendo arquivo novo para o commit.
    expect(letra('AM src/novo.ts')).toBe('A')
    expect(letra(' M src/a.ts')).toBe('M')
    expect(letra('M  src/a.ts')).toBe('M')
    // Apagado na árvore vence o que estava no stage.
    expect(letra('MD src/a.ts')).toBe('D')
    expect(letra('R  a.ts -> b.ts')).toBe('R')
    expect(letra('?? src/novo.ts')).toBe('U')
  })

  it('destaca todo tipo de conflito de merge, também os sem a letra U', () => {
    for (const codigo of ['UU', 'AA', 'DD', 'AU', 'UD']) {
      const [entry] = parseStatusEntries([`${codigo} src/conflito.ts`])
      expect(isConflict(entry), codigo).toBe(true)
      expect(statusDescriptor(entry).tone, codigo).toBe('conflito')
    }
  })
})

describe('splitPath', () => {
  it('separa pasta e nome', () => {
    expect(splitPath('app/src/index.css')).toEqual({ dir: 'app/src', name: 'index.css' })
    expect(splitPath('README.md')).toEqual({ dir: '', name: 'README.md' })
  })
})

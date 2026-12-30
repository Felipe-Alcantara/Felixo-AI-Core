import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const lerFonte = (arquivo: string) => readFileSync(join(__dirname, arquivo), 'utf8')

describe('aviso de pouco espaço', () => {
  it('fica acima do painel de ferramenta, que nasce no mesmo canto', () => {
    const aviso = lerFonte('CanvasView.tsx').match(/data-canvas-layout-warning\s+className="[^"]*\babsolute top-\S+ z-(\d+)\b/)
    const painel = [...lerFonte('tools/CanvasPanel.tsx').matchAll(/\bz-(\d+)\b/g)].map((m) => Number(m[1]))
    expect(aviso).not.toBeNull()
    expect(Number(aviso?.[1])).toBeGreaterThan(Math.max(...painel))
  })
})

describe('arrasto de bloco', () => {
  // O React Flow repassa os `onNode*` a todo NodeWrapper memoizado: uma função nova por quadro re-renderiza todos.
  it('nenhum handler de bloco do ReactFlow é criado no render', () => {
    expect(lerFonte('CanvasView.tsx')).not.toMatch(/\bonNode[A-Za-z]*=\{\s*(\(|async\b|function\b|\w+\s*=>)/)
  })
})

// Uma função criada no render e guardada num cache segura a geração inteira do canvas que a criou, que segura as
// anteriores pelos outros caches: eram quatro gerações a mais por abrir e fechar da gaveta, para sempre. Os dois elos
// abaixo precisam estar cortados juntos (medido em 30/12/2026: com um só, a corrente continua).
describe('gerações do canvas retidas', () => {
  const FUNCAO_NO_RENDER = /\bon[A-Z]\w*:\s*(\(|async\b|function\b|\w+\s*=>)/

  it.each([
    ['o data dos blocos', /const nodeDataById = useMemo\([\s\S]*?return dataById/, 'onDataChange: updateNodeData'],
    ['o Limpar/Exportar/Importar', /useCanvasTransfer\(\{[\s\S]*?\n {2}\}\)/, 'cancelPendingSaves'],
  ])('%s não guarda função criada no render', (_, trecho, contem) => {
    const fonte = lerFonte('CanvasView.tsx').match(trecho)?.[0]
    expect(fonte).toContain(contem)
    expect(fonte).not.toMatch(FUNCAO_NO_RENDER)
  })
})

describe('pílula de zoom', () => {
  it('Enquadrar usa a área útil (callback do canvas), não o fitView direto', () => {
    const pilula = lerFonte('CanvasZoomPill.tsx')
    expect(pilula).not.toMatch(/fitView/)
    expect(lerFonte('CanvasView.tsx')).toMatch(/onFit=\{\(\) => fitCanvasViewSafely\(240\)\}/)
  })
})

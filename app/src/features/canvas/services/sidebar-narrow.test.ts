import { describe, expect, it } from 'vitest'
import {
  NARROW_VIEWPORT_WIDTH,
  effectiveSidebarCollapsed,
  isNarrowViewport,
  resolveAutoCollapse,
  shouldCollapseSidebarForDrawer,
} from './sidebar-narrow'

describe('sidebar em janela estreita', () => {
  it('estreita é abaixo de 480 px, e 480 px já é janela normal', () => {
    expect(isNarrowViewport(NARROW_VIEWPORT_WIDTH - 1)).toBe(true)
    expect(isNarrowViewport(320)).toBe(true)
    expect(isNarrowViewport(NARROW_VIEWPORT_WIDTH)).toBe(false)
    expect(isNarrowViewport(768)).toBe(false)
  })

  it('numa janela normal vale o que a pessoa gravou', () => {
    expect(effectiveSidebarCollapsed({ narrow: false, stored: false, narrowExpanded: false })).toBe(false)
    expect(effectiveSidebarCollapsed({ narrow: false, stored: true, narrowExpanded: false })).toBe(true)
    // Expandir numa janela estreita não vaza para a janela normal.
    expect(effectiveSidebarCollapsed({ narrow: false, stored: true, narrowExpanded: true })).toBe(true)
  })

  it('numa janela estreita abre recolhida mesmo com a preferência de expandida', () => {
    expect(effectiveSidebarCollapsed({ narrow: true, stored: false, narrowExpanded: false })).toBe(true)
  })

  it('numa janela estreita a pessoa ainda pode expandir', () => {
    expect(effectiveSidebarCollapsed({ narrow: true, stored: true, narrowExpanded: true })).toBe(false)
    expect(effectiveSidebarCollapsed({ narrow: true, stored: false, narrowExpanded: true })).toBe(false)
  })

  it('recolhe a navegação só quando a sidebar expandida não cabe com a gaveta aberta', () => {
    // 288 (sidebar) + 440 (gaveta) + 240 (canvas) + 288 (Elementos) = 1256.
    expect(shouldCollapseSidebarForDrawer(1255, 440, 288)).toBe(true)
    expect(shouldCollapseSidebarForDrawer(1256, 440, 288)).toBe(false)
    // 1280×800: o laptop comum (e a sessão C do smoke) mantém "Configurar novo agente".
    expect(shouldCollapseSidebarForDrawer(1280, 440, 288)).toBe(false)
    // Sidebar alargada pela pessoa aperta antes.
    expect(shouldCollapseSidebarForDrawer(1280, 440, 320)).toBe(true)
    // Gaveta recolhida (trilho de 44 px) não aperta nada.
    expect(shouldCollapseSidebarForDrawer(768, 44, 288)).toBe(false)
  })
})

describe('quem recolhe quando os pisos não cabem', () => {
  const tudoAberto = { width: 1008, sidebar: 288, panel: 260, drawer: 453, inspector: 288, keptOpen: null } as const

  it('em 1008 px a gaveta leva a sidebar ao trilho e o painel leva Elementos ao puck', () => {
    expect(resolveAutoCollapse({ ...tudoAberto, panel: 0 })).toEqual({ sidebar: true, inspector: false, tight: true })
    expect(resolveAutoCollapse(tudoAberto)).toEqual({ sidebar: true, inspector: true, tight: true })
  })

  it('o que a pessoa abre à mão fica aberto, e cede a outra superfície', () => {
    expect(resolveAutoCollapse({ ...tudoAberto, keptOpen: 'sidebar' })).toMatchObject({ sidebar: false, inspector: true })
    expect(resolveAutoCollapse({ ...tudoAberto, keptOpen: 'inspector' })).toMatchObject({ sidebar: true, inspector: false })
    expect(resolveAutoCollapse({ ...tudoAberto, width: 1280, keptOpen: 'inspector' }))
      .toMatchObject({ sidebar: true, inspector: false })
  })

  it('1280 px guarda só Elementos; 1920 px não recolhe nada', () => {
    expect(resolveAutoCollapse({ ...tudoAberto, width: 1280 })).toEqual({ sidebar: false, inspector: true, tight: true })
    expect(resolveAutoCollapse({ ...tudoAberto, width: 1920 })).toEqual({ sidebar: false, inspector: false, tight: false })
  })

  it('sem painel nem gaveta, Elementos vira puck antes de cobrir o Enquadrar da pílula de zoom', () => {
    const nada = { sidebar: 288, panel: 0, drawer: 0, inspector: 288, keptOpen: null } as const
    // 288 (sidebar) + 224 (pílula) + 288 (Elementos) = 800.
    expect(resolveAutoCollapse({ ...nada, width: 800 })).toEqual({ sidebar: false, inspector: false, tight: false })
    expect(resolveAutoCollapse({ ...nada, width: 799 })).toEqual({ sidebar: false, inspector: true, tight: true })
    // 720 px é a largura mínima da janela; abrir a lista à mão leva a sidebar ao trilho, e a pílula vai junto.
    expect(resolveAutoCollapse({ ...nada, width: 720, keptOpen: 'inspector' })).toMatchObject({ sidebar: true, inspector: false })
    // Com o trilho: 52 + 224 + 288 = 564.
    expect(resolveAutoCollapse({ ...nada, sidebar: 52, width: 564 })).toMatchObject({ inspector: false })
    expect(resolveAutoCollapse({ ...nada, sidebar: 52, width: 563 })).toMatchObject({ inspector: true })
  })

  it('o trilho de 44 px não conta como aberto, mas a gaveta recolhida ocupa largura', () => {
    // 288 + 44 (gaveta recolhida) + 224 + 288 = 844; o painel recolhido flutua e não entra.
    expect(resolveAutoCollapse({ ...tudoAberto, width: 844, panel: 44, drawer: 44 }))
      .toEqual({ sidebar: false, inspector: false, tight: false })
    expect(resolveAutoCollapse({ ...tudoAberto, width: 843, panel: 44, drawer: 44 })).toMatchObject({ inspector: true })
  })
})

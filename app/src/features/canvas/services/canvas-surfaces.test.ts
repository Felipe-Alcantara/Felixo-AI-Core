import { describe, expect, it } from 'vitest'
import {
  MIN_CANVAS_STRIP,
  canvasSurfaceLayoutWarning,
  dockReservedBottom,
  drawerWidthLimit,
  freeCanvasArea,
  miniMapSize,
  panelWidthLimit,
  pendingStackInsets,
  splitHorizontalSpace,
} from './canvas-surfaces'

/** Notebook do relato: viewport útil de 1320x738. */
const LARGURA = 1320
/** Largura da sidebar expandida (ver SIDEBAR_WIDTH em canvas-surfaces.ts). */
const BARRA = 288
const MIN_PAINEL = 260
const MIN_GAVETA = 440

describe('painel e gaveta dividem a largura', () => {
  it('o painel encolhe quando a gaveta está aberta', () => {
    const semGaveta = panelWidthLimit(
      LARGURA,
      { toolbar: BARRA, drawer: 0, inspector: 0 },
      MIN_PAINEL,
    )
    const comGaveta = panelWidthLimit(
      LARGURA,
      { toolbar: BARRA, drawer: 585, inspector: 0 },
      MIN_PAINEL,
    )

    expect(comGaveta).toBeLessThan(semGaveta)
    expect(comGaveta).toBe(LARGURA - BARRA - 585 - MIN_CANVAS_STRIP)
  })

  it('a gaveta encolhe quando o painel está aberto', () => {
    const comPainel = drawerWidthLimit(
      LARGURA,
      { toolbar: BARRA, panel: 300, inspector: 0 },
      MIN_GAVETA,
    )

    expect(comPainel).toBe(LARGURA - BARRA - 300 - MIN_CANVAS_STRIP)
  })

  it('somados, os dois nunca passam da tela', () => {
    const painel = panelWidthLimit(LARGURA, { toolbar: BARRA, drawer: 585, inspector: 0 }, MIN_PAINEL)
    const gaveta = drawerWidthLimit(LARGURA, { toolbar: BARRA, panel: painel, inspector: 0 }, MIN_GAVETA)

    expect(BARRA + painel + gaveta).toBeLessThanOrEqual(LARGURA)
  })

  it('devolve o piso quando nem o piso caberia, em vez de um painel inútil', () => {
    // Tela estreita: espremer abaixo do mínimo daria um painel de poucos
    // pixels, que não mostra nada. Aí a sobreposição é declarada, não um
    // painel ilegível.
    const painel = panelWidthLimit(700, { toolbar: BARRA, drawer: 300, inspector: 0 }, MIN_PAINEL)

    expect(painel).toBe(MIN_PAINEL)
  })

  it('o inspector "Elementos" também encolhe painel e gaveta, como a gaveta encolhe o painel', () => {
    // O inspector é permanente (não fecha como a gaveta), mas reserva
    // largura real do mesmo jeito quando expandido.
    const semInspector = panelWidthLimit(LARGURA, { toolbar: BARRA, drawer: 0, inspector: 0 }, MIN_PAINEL)
    const comInspector = panelWidthLimit(LARGURA, { toolbar: BARRA, drawer: 0, inspector: 288 }, MIN_PAINEL)

    expect(comInspector).toBeLessThan(semInspector)
    expect(comInspector).toBe(LARGURA - BARRA - 288 - MIN_CANVAS_STRIP)
  })
})

describe('área livre do canvas', () => {
  it('desconta barra, painel, gaveta e inspector', () => {
    const area = freeCanvasArea(
      { width: LARGURA, height: 738 },
      { toolbar: BARRA, panel: 300, drawer: 0, inspector: 288 },
    )

    expect(area.left).toBe(BARRA + 300)
    expect(area.width).toBe(LARGURA - BARRA - 300 - 288)
  })

  it('não fica negativa quando tudo somado passa da tela', () => {
    const area = freeCanvasArea(
      { width: 600, height: 738 },
      { toolbar: BARRA, panel: 300, drawer: 300, inspector: 288 },
    )

    expect(area.width).toBe(0)
  })

  it('inspector recolhido (0) devolve a largura ao painel de ferramenta e ao Mini Map', () => {
    const recolhido = freeCanvasArea(
      { width: LARGURA, height: 738 },
      { toolbar: BARRA, panel: 300, drawer: 0, inspector: 0 },
    )
    const expandido = freeCanvasArea(
      { width: LARGURA, height: 738 },
      { toolbar: BARRA, panel: 300, drawer: 0, inspector: 288 },
    )

    expect(recolhido.width).toBe(expandido.width + 288)
  })
})

describe('coluna das aprovações pendentes', () => {
  const ocupado = { toolbar: 240, panel: 0, drawer: 0, inspector: 288 }

  it('fica entre a sidebar e o Elementos, sem entrar no painel de ferramenta', () => {
    expect(pendingStackInsets(1280, ocupado)).toEqual({ left: 240, right: 288 })
    expect(pendingStackInsets(1280, { ...ocupado, panel: 300 })).toEqual({ left: 556, right: 288 })
    expect(pendingStackInsets(1280, { ...ocupado, drawer: 512 })).toEqual({ left: 240, right: 800 })
    // 1024 com ferramenta aberta: sobram 220 px, ainda dá para ler sem cobrir o Elementos.
    expect(pendingStackInsets(1024, { ...ocupado, panel: 260 })).toEqual({ left: 516, right: 288 })
  })

  it('passa por cima do Elementos antes da gaveta, e usa a janela quando nem assim cabe', () => {
    expect(pendingStackInsets(1024, { ...ocupado, drawer: 444 })).toEqual({ left: 240, right: 444 })
    expect(pendingStackInsets(1280, { ...ocupado, drawer: 1160 })).toEqual({ left: 0, right: 0 })
  })
})

describe('Mini Map', () => {
  it('mantém o tamanho quando há espaço para ele e para a pílula de zoom', () => {
    // 200 (mapa) + 32 (margem) + 224 (pílula) = 456 de largura livre.
    expect(miniMapSize(456)).toEqual({ width: 200, height: 150 })
    expect(miniMapSize(840)).toEqual({ width: 200, height: 150 })
  })

  it('encolhe proporcionalmente quando o painel avança', () => {
    // Era isto que faltava: com o painel largo, o mapa ficava por baixo dele.
    const mapa = miniMapSize(404)

    expect(mapa).not.toBeNull()
    expect(mapa!.width).toBe(148)
    expect(mapa!.width / mapa!.height).toBeCloseTo(200 / 150, 1)
  })

  it('some quando nem o tamanho mínimo cabe ao lado da pílula de zoom', () => {
    // 96 (piso) + 32 + 224 = 352: abaixo disso o mapa cruzaria a pílula.
    expect(miniMapSize(351)).toBeNull()
    expect(miniMapSize(352)).toEqual({ width: 96, height: 72 })
    expect(miniMapSize(0)).toBeNull()
  })

  it('nunca cruza a pílula de zoom: com a sidebar expandida, o mapa não cabe em 768 px e cabe a partir de 1024', () => {
    const livre = (viewport: number) => freeCanvasArea({ width: viewport, height: 900 }, { toolbar: 288, panel: 0, drawer: 0, inspector: 288 }).width
    expect(miniMapSize(livre(768))).toBeNull()
    for (const viewport of [1024, 1280, 1920]) {
      const mapa = miniMapSize(livre(viewport))
      expect(mapa).not.toBeNull()
      // Borda esquerda do mapa (recuado 304 px da direita) depois do fim da pílula (288 + 20 + 208).
      expect(viewport - 304 - mapa!.width).toBeGreaterThanOrEqual(288 + 20 + 208)
    }
  })
})
describe('divisão de uma vez só entre painel e gaveta (splitHorizontalSpace)', () => {
  // Bug real reportado em 12/09/2026: "painéis conflitando com o terminal,
  // os dois ficam em looping se mexendo". `panelWidthLimit`/`drawerWidthLimit`
  // usados em duas mãos (cada lado lendo o valor JÁ CORTADO do outro, via
  // relato assíncrono num contexto compartilhado) formam uma referência
  // circular: provado com os mesmos números abaixo que isso pode alternar
  // entre dois valores PARA SEMPRE, nunca convergir. `splitHorizontalSpace`
  // calcula os dois de uma vez só, a partir só do que cada um QUER — sem
  // referência circular possível.
  it('nunca oscila: a mesma entrada sempre devolve a mesma saída (determinístico)', () => {
    const resultado1 = splitHorizontalSpace(900, 176, 380, 260, 700, 440)
    const resultado2 = splitHorizontalSpace(900, 176, 380, 260, 700, 440)

    expect(resultado1).toEqual(resultado2)
  })

  it('cabendo os dois inteiros, cada um recebe exatamente o que pediu', () => {
    expect(splitHorizontalSpace(1400, 176, 360, 260, 440, 440)).toEqual({
      panel: 360,
      drawer: 440,
    })
  })

  it('nem os pisos cabem: o painel fica no piso e a gaveta encolhe abaixo de 440 até caber', () => {
    // Painel `xl` + gaveta em 900px: sobram 564px (900-176-160); o painel fica
    // em 260 e a gaveta leva o resto (304), mas nunca menos que o piso de 320
    // — a faixa de canvas é que cede os 16px.
    expect(splitHorizontalSpace(900, 176, 360, 260, 440, 440)).toEqual({ panel: 260, drawer: 320 })
    // Com folga acima do piso, a gaveta pega exatamente o que sobra: nada se sobrepõe.
    const r = splitHorizontalSpace(1000, 176, 360, 260, 440, 440)
    expect(r).toEqual({ panel: 260, drawer: 404 })
    expect(176 + r.panel + r.drawer + 160).toBe(1000)
  })

  it('com Elementos aberto, painel + gaveta + inspector cabem sem sobrepor quando o piso de 320 permite', () => {
    // 1008px, barra recolhida (52), Elementos (288): 1008-52-288-160 = 508.
    const r = splitHorizontalSpace(1008, 52, 360, 260, 440, 440, undefined, 288)
    expect(r.drawer).toBe(320)
    expect(52 + r.panel + r.drawer + 288).toBeLessThanOrEqual(1008)
    // Barra expandida (288): nem o piso cabe; a gaveta fica no piso (sobreposição declarada).
    expect(splitHorizontalSpace(1008, 288, 360, 260, 440, 440, undefined, 288).drawer).toBe(320)
  })

  it('pisos cabem mas os dois inteiros não: divide o extra proporcionalmente ao que cada um pediu', () => {
    const resultado = splitHorizontalSpace(900, 176, 380, 260, 700, 300)

    expect(resultado.panel + resultado.drawer).toBeLessThanOrEqual(900 - 176 - MIN_CANVAS_STRIP)
    expect(resultado.panel).toBeGreaterThanOrEqual(260)
    expect(resultado.drawer).toBeGreaterThanOrEqual(300)
    // Quem pediu mais folga (gaveta: quer 400 a mais que o piso, painel só
    // 120) cede proporcionalmente mais do que faltou.
    expect(resultado.drawer - 300).toBeGreaterThan(resultado.panel - 260)
  })

  it('gaveta recolhida (pede menos que o próprio piso) não força o piso dela sobre o painel', () => {
    // A gaveta colapsada (44px, um trilho) é uma escolha explícita, não uma
    // superfície espremida — não deve reservar os 440px do piso "normal"
    // dela às custas do painel.
    const resultado = splitHorizontalSpace(900, 176, 360, 260, 44, 440)

    expect(resultado.drawer).toBe(44)
    expect(resultado.panel).toBe(360)
  })

  it('painel fechado: gaveta usa tudo que quiser, até o disponível', () => {
    expect(splitHorizontalSpace(900, 176, 0, 260, 2000, 440)).toEqual({
      panel: 0,
      drawer: 900 - 176 - MIN_CANVAS_STRIP,
    })
  })

  it('gaveta fechada: painel usa tudo que quiser, até o disponível', () => {
    expect(splitHorizontalSpace(900, 176, 2000, 260, 0, 440)).toEqual({
      panel: 900 - 176 - MIN_CANVAS_STRIP,
      drawer: 0,
    })
  })
})

describe('medida oscilante, janela pequena e gaveta fechada (splitHorizontalSpace)', () => {
  const LARGURAS = [320, 415, 480, 700, 900, 1000, 1276, 1320, 1436, 1500, 1920, 2560, 3840]
  const PEDIDOS = [0, 44, 200, 260, 360, 380, 440, 700, 900, 2000]
  const INSPETORES = [0, 288]

  // O que o loop de 12/09 fazia era devolver ao coordenador o valor JÁ CORTADO.
  // Se a saída, repetida como pedido, mudasse, haveria um segundo valor para
  // oscilar. Varre larguras, pedidos e inspector: a saída tem que ser um ponto fixo.
  it('reaplicar a saída como pedido não muda nada: converge na mesma passada', () => {
    for (const largura of LARGURAS) {
      for (const inspetor of INSPETORES) {
        for (const painel of PEDIDOS) {
          for (const gaveta of PEDIDOS) {
            const primeira = splitHorizontalSpace(largura, BARRA, painel, MIN_PAINEL, gaveta, MIN_GAVETA, undefined, inspetor)
            const segunda = splitHorizontalSpace(
              largura, BARRA, primeira.panel, MIN_PAINEL, primeira.drawer, MIN_GAVETA, undefined, inspetor,
            )

            expect(segunda, `${largura}px, inspector ${inspetor}, painel ${painel}, gaveta ${gaveta}`).toEqual(primeira)
          }
        }
      }
    }
  })

  it('viewport que oscila entre dois valores a cada quadro: a saída só acompanha a entrada, sem histerese nem deriva', () => {
    const dividir = (largura: number) => splitHorizontalSpace(largura, BARRA, 380, MIN_PAINEL, 700, MIN_GAVETA, undefined, 288)
    const larga = dividir(1600)
    const estreita = dividir(1500)
    expect(larga).not.toEqual(estreita)

    for (let quadro = 0; quadro < 200; quadro++) {
      expect(dividir(quadro % 2 === 0 ? 1600 : 1500)).toEqual(quadro % 2 === 0 ? larga : estreita)
    }
  })

  it('gaveta fechada em janela pequena: não reserva nada e o painel fica no piso (sobreposição declarada), nunca em zero', () => {
    for (const largura of [320, 415, 480, 720]) {
      const resultado = splitHorizontalSpace(largura, BARRA, 360, MIN_PAINEL, 0, MIN_GAVETA, undefined, 288)

      expect(resultado.drawer).toBe(0)
      expect(resultado.panel).toBeGreaterThanOrEqual(MIN_PAINEL)
      expect(Number.isFinite(resultado.panel)).toBe(true)
    }
  })

  // Janela mínima do app (720 px) com sidebar e inspector expandidos: `available`
  // é 0. O trilho recolhido sumia (0 px) e não havia como reabrir o terminal.
  it('gaveta recolhida (44) em janela pequena: continua 44 e o painel não é espremido abaixo do piso', () => {
    for (const largura of [417, 480, 720, 764]) {
      const resultado = splitHorizontalSpace(largura, BARRA, 360, MIN_PAINEL, 44, MIN_GAVETA, undefined, 288)

      expect(resultado.drawer, `${largura}px`).toBe(44)
      expect(resultado.panel, `${largura}px`).toBeGreaterThanOrEqual(MIN_PAINEL)
    }
  })

  it('painel recolhido (44) com a gaveta aberta em janela pequena: o trilho do painel continua 44', () => {
    for (const largura of [417, 480, 720, 764]) {
      const resultado = splitHorizontalSpace(largura, BARRA, 44, MIN_PAINEL, 800, MIN_GAVETA, undefined, 288)

      expect(resultado.panel, `${largura}px`).toBe(44)
      expect(resultado.drawer, `${largura}px`).toBeGreaterThanOrEqual(MIN_GAVETA)
    }
  })
})

describe('reserva de rodapé do dock "Elementos"', () => {
  // Bug real confirmado numa captura de tela em 760px de largura: um node
  // recém-criado nascia atrás do dock porque só 40px fixos eram reservados,
  // não a altura real dele.
  it('reserva a altura real do dock, medida do topo dele até o fim do container', () => {
    expect(dockReservedBottom(700, 580)).toBe(120)
  })

  it('nunca reserva negativo quando o dock mediu abaixo do fim do container', () => {
    expect(dockReservedBottom(700, 750)).toBe(0)
  })

  it('sem medida real (dockTop infinito, dock nunca reportou ou está colapsado), reserva zero', () => {
    // Melhor não reservar nada do que reservar um número inventado — o dock
    // colapsado praticamente não ocupa espaço mesmo.
    expect(dockReservedBottom(700, Number.POSITIVE_INFINITY)).toBe(0)
  })
})


describe('aviso de espaço reduzido', () => {
  it('anuncia quando painel, gaveta, inspector e faixa mínima não cabem', () => {
    expect(
      canvasSurfaceLayoutWarning(
        { width: 900, height: 738 },
        { toolbar: 176, panel: 260, drawer: 440, inspector: 288 },
      ),
    ).toMatch(/Pouco espa/)
  })

  it('não anuncia quando o recolhimento automático já fez caber (1008 px com a sidebar aberta à mão)', () => {
    expect(
      canvasSurfaceLayoutWarning(
        { width: 1008, height: 655 },
        { toolbar: 288, panel: 260, drawer: 320, inspector: 0 },
      ),
    ).toBeNull()
  })

  it('anuncia quando a altura impede o acesso ao conteúdo', () => {
    expect(
      canvasSurfaceLayoutWarning(
        { width: 1600, height: 180 },
        { toolbar: 176, panel: 260, drawer: 0, inspector: 0 },
      ),
    ).toMatch(/Pouco espa/)
  })
})

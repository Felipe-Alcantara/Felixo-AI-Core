/**
 * Janela estreita: abaixo disto (CSS px, o que o zoom de página também alcança: 1280 px a 300% são 427) a sidebar
 * expandida (até 240 px) deixa menos de 240 px para o canvas e para a pílula de zoom (208 px), e a lista Elementos
 * abre por cima dela. A sidebar abre recolhida; a pessoa pode expandi-la, e a escolha vale só enquanto a janela
 * seguir estreita (não sobrescreve a preferência gravada).
 */
import {
  COLLAPSED_SURFACE_WIDTH,
  DRAWER_MIN_WIDTH,
  DRAWER_SHRINK_FLOOR_WIDTH,
  INSPECTOR_WIDTH,
  MIN_CANVAS_STRIP,
  PANEL_MIN_WIDTH,
  SIDEBAR_RAIL_WIDTH,
  ZOOM_PILL_RESERVE,
} from './canvas-surfaces'

export const NARROW_VIEWPORT_WIDTH = 480
/** Abaixo disto, com a gaveta aberta, a conta preserva `DRAWER_CANVAS_STRIP` de canvas em vez da faixa normal. */
export const DRAWER_LAYOUT_BREAKPOINT = 1400
/** Faixa de canvas ao lado da gaveta: cabe a pílula de zoom. */
export const DRAWER_CANVAS_STRIP = 240

export function isNarrowViewport(width: number): boolean {
  return width < NARROW_VIEWPORT_WIDTH
}

export function isDrawerOpen(drawerWidth: number): boolean {
  return drawerWidth > COLLAPSED_SURFACE_WIDTH
}

/** Só recolhe quando a sidebar expandida não cabe ao lado da gaveta, da faixa do canvas e da lista Elementos. */
export function shouldCollapseSidebarForDrawer(width: number, drawerWidth: number, sidebarWidth: number): boolean {
  return isDrawerOpen(drawerWidth) && width < sidebarWidth + DRAWER_MIN_WIDTH + DRAWER_CANVAS_STRIP + INSPECTOR_WIDTH
}

/** Superfície que a pessoa abriu à mão por último durante o aperto; `null` quando nenhuma. */
export type SurfaceKeptOpen = 'sidebar' | 'inspector' | null

/**
 * Quem recolhe sozinho quando os pisos não cabem. Só lê o que cada superfície QUER, nunca o resultado do recolhimento:
 * é uma conta, então abrir e fechar em laço não tem como acontecer.
 *
 * A lista Elementos cede primeiro (vira o puck): recolher a sidebar move o painel que a pessoa acabou de abrir por ela.
 * A sidebar já cede antes quando é a gaveta que aperta. O que ela abre à mão fica aberto, e quem cede é a outra.
 */
export function resolveAutoCollapse({ width, sidebar, panel, drawer, inspector, keptOpen }: {
  width: number
  sidebar: number
  panel: number
  drawer: number
  inspector: number
  keptOpen: SurfaceKeptOpen
}): { sidebar: boolean; inspector: boolean; tight: boolean } {
  const panelOrDrawerOpen = panel > COLLAPSED_SURFACE_WIDTH || isDrawerOpen(drawer)
  // Sem painel nem gaveta, quem divide a faixa de baixo com a lista é a pílula de zoom: a lista cobriria o Enquadrar.
  const floors = panelOrDrawerOpen
    ? Math.min(panel, PANEL_MIN_WIDTH) + Math.min(drawer, DRAWER_SHRINK_FLOOR_WIDTH)
      + (isDrawerOpen(drawer) ? DRAWER_CANVAS_STRIP : MIN_CANVAS_STRIP)
    : drawer + ZOOM_PILL_RESERVE
  const fits = (sidebarWidth: number, inspectorWidth: number) => sidebarWidth + floors + inspectorWidth <= width
  const squeezedByDrawer = shouldCollapseSidebarForDrawer(width, drawer, sidebar)
  const collapseSidebar = keptOpen !== 'sidebar'
    && (squeezedByDrawer || (keptOpen === 'inspector' && !fits(sidebar, inspector)))

  return {
    sidebar: collapseSidebar,
    inspector: keptOpen !== 'inspector' && inspector > 0
      && !fits(collapseSidebar ? SIDEBAR_RAIL_WIDTH : sidebar, inspector),
    // Com a largura cheia da lista, e não a pedida: ao abri-la à mão, a escolha chega antes de a lista pedir espaço.
    tight: squeezedByDrawer || !fits(sidebar, INSPECTOR_WIDTH),
  }
}

/** A sidebar está recolhida? Estreita: recolhida até a pessoa expandir. Senão: o que ela gravou. */
export function effectiveSidebarCollapsed(input: { narrow: boolean; stored: boolean; narrowExpanded: boolean }): boolean {
  return input.narrow ? !input.narrowExpanded : input.stored
}

'use strict'

/**
 * Que ambiente gráfico é este, pelo que ele mesmo põe nas variáveis. Cada um tem
 * o seu driver em `drivers/`; `other` é o que não deixa um programa mexer na
 * janela de outro (ou ainda não tem driver), e ali fica a imagem ao vivo.
 */
function detectSession(env = process.env) {
  if (env.SWAYSOCK) return 'sway'
  if (env.HYPRLAND_INSTANCE_SIGNATURE) return 'hyprland'
  if (!env.WAYLAND_DISPLAY && env.XDG_SESSION_TYPE !== 'wayland') return env.DISPLAY ? 'x11' : 'other'
  const desktop = String(env.XDG_CURRENT_DESKTOP ?? '').toUpperCase().split(':')
  if (desktop.includes('KDE') || env.KDE_FULL_SESSION) return 'kde'
  if (desktop.includes('GNOME')) return 'gnome'
  return 'other'
}

module.exports = { detectSession }

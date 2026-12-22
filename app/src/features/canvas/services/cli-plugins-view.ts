import { translate } from '../../i18n/i18n-store'
import type { CliPluginEntry, CliPluginProvider } from '../../shared/types/cli-plugins'

/** A lista do marketplace do Claude passa de 3.000 itens: a tela mostra um trecho e a busca afunila. */
export const PLUGIN_ROWS_LIMIT = 100

export type PluginAction =
  | 'install'
  | 'remove'
  | 'enable'
  | 'disable'
  | 'update'
  | 'add-marketplace'
  | 'remove-marketplace'

/**
 * De onde o marketplace digitado vem (`dono/repo` é GitHub), para habilitar o
 * botão e mostrar na confirmação; `null` se não for aceito. O main revalida.
 */
export function marketplaceOrigin(source: string): string | null {
  const text = source.trim()
  if (/^[A-Za-z0-9][\w.-]*\/[A-Za-z0-9][\w.-]*$/.test(text)) return `https://github.com/${text}`
  if (/\s/.test(text) || !URL.canParse(text)) return null
  const url = new URL(text)
  // `href` mostra o domínio como a CLI vai ler (letra parecida vira `xn--`).
  return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
}

export function filterPlugins(entries: readonly CliPluginEntry[], query: string, limit = PLUGIN_ROWS_LIMIT) {
  const needle = query.trim().toLowerCase()
  const matches = needle
    ? entries.filter((entry) =>
        `${entry.name} ${entry.description} ${entry.marketplace}`.toLowerCase().includes(needle),
      )
    : entries
  return { rows: matches.slice(0, limit), total: matches.length }
}

const PROVIDER_NAMES: Record<CliPluginProvider, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  gemini: 'Gemini CLI',
}

/** Só o escopo `user` é do app; o que vem de projeto ou `local` fica para a CLI. */
export function canChangeEntry(entry: CliPluginEntry): boolean {
  return entry.scope === null || entry.scope === 'user'
}

/**
 * Texto da confirmação. A instalação e a atualização trazem o aviso de que o
 * plugin roda código na máquina, com a origem e a conta onde passa a valer.
 */
export function describeConfirmation(params: {
  action: PluginAction
  providerId: CliPluginProvider
  accountLabel: string
  target: string
  origin: string
}): { title: string; body: string; confirmLabel: string } {
  const { action, providerId, accountLabel, target, origin } = params
  const where = `${PROVIDER_NAMES[providerId]}, ${accountLabel}`
  const from = origin ? translate('plugins.origem', { origem: origin }) : translate('plugins.semOrigem')
  const code =
    translate('plugins.codigo')
  switch (action) {
    case 'install':
      return {
        title: translate('plugins.instalar.titulo', { alvo: target }),
        body: `${translate('plugins.soPara', { onde: where })}${from}${code}`,
        confirmLabel: translate('plugins.instalar'),
      }
    case 'update':
      return {
        title: translate('plugins.atualizar.titulo', { alvo: target }),
        body: `${translate('plugins.atualizar.corpo', { onde: where })}${providerId === 'gemini' ? translate('plugins.atualizar.gemini') : ''}${from}`,
        confirmLabel: translate('conta.atualizar'),
      }
    case 'enable':
      return { title: translate('plugins.ligar.titulo', { alvo: target }), body: translate('plugins.ligar.corpo', { onde: where }), confirmLabel: translate('plugins.ligar') }
    case 'disable':
      return {
        title: translate('plugins.desligar.titulo', { alvo: target }),
        body: translate('plugins.desligar.corpo', { onde: where }),
        confirmLabel: translate('plugins.desligar'),
      }
    case 'remove':
      return {
        title: translate('plugins.remover.titulo', { alvo: target }),
        body: translate('plugins.remover.corpo', { onde: where }),
        confirmLabel: translate('conta.contas.remover'),
      }
    case 'add-marketplace':
      return {
        title: translate('plugins.addMarketplace.titulo', { alvo: target }),
        body: `${translate('plugins.soPara', { onde: where })}${from} ${translate('plugins.addMarketplace.aviso')}`,
        confirmLabel: translate('mcp.adicionar.botao'),
      }
    case 'remove-marketplace':
      return {
        title: translate('plugins.remMarketplace.titulo', { alvo: target }),
        body: `${translate('plugins.remMarketplace.sai', { onde: where })}${from} ${translate(providerId === 'claude' ? 'plugins.remMarketplace.claude' : 'plugins.remMarketplace.codex')}`,
        confirmLabel: translate('conta.contas.remover'),
      }
  }
}

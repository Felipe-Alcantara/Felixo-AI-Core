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
  const from = origin ? ` Origem: ${origin}.` : ' A CLI não informou a origem.'
  const code =
    ' Plugins e extensões executam código de terceiros nesta máquina, podem ler os projetos abertos e registrar servidores MCP e hooks.'
  switch (action) {
    case 'install':
      return {
        title: `Instalar ${target}?`,
        body: `Vale só para ${where}.${from}${code}`,
        confirmLabel: 'Instalar',
      }
    case 'update':
      return {
        title: `Atualizar ${target}?`,
        body: `A versão nova também roda código de terceiros (${where}).${
          providerId === 'gemini'
            ? ' Ela pode trazer contexto, servidores MCP ou hooks novos, e confirmar aqui aceita essas mudanças.'
            : ''
        }${from}`,
        confirmLabel: 'Atualizar',
      }
    case 'enable':
      return { title: `Ligar ${target}?`, body: `Volta a rodar nos terminais novos de ${where}.`, confirmLabel: 'Ligar' }
    case 'disable':
      return {
        title: `Desligar ${target}?`,
        body: `Deixa de valer nos terminais novos de ${where}; nada é apagado.`,
        confirmLabel: 'Desligar',
      }
    case 'remove':
      return {
        title: `Remover ${target}?`,
        body: `Desinstala de ${where}. Os terminais já abertos continuam como estão.`,
        confirmLabel: 'Remover',
      }
    case 'add-marketplace':
      return {
        title: `Adicionar o marketplace ${target}?`,
        body: `Vale só para ${where}.${from} Um marketplace passa a oferecer código de terceiros a esta conta: adicione só de quem você confia. Nenhum plugin é instalado agora.`,
        confirmLabel: 'Adicionar',
      }
    case 'remove-marketplace':
      return {
        title: `Remover o marketplace ${target}?`,
        body: `Sai de ${where}.${from} ${
          providerId === 'claude'
            ? 'O Claude Code também desinstala os plugins que vieram dele e apaga as opções e os dados deles.'
            : 'Os plugins já instalados dele somem da lista, mas o Codex não os apaga: remova antes os que não quiser manter.'
        }`,
        confirmLabel: 'Remover',
      }
  }
}

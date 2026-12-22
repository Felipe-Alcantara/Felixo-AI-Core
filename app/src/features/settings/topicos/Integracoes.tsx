import { useId, useState, type KeyboardEvent } from 'react'
import { McpCatalogSection } from '../../canvas/components/tools/McpCatalogSection'
import { McpServersSection } from '../../canvas/components/tools/McpServersSection'
import { rovingIndex } from '../../canvas/services/keyboard-focus'
import { requestCanvasTool } from '../../canvas/services/open-tool-request'
import { useI18n } from '../../i18n/useI18n'
import { closeSettings } from '../settings-events'
import { TopicSection } from './comum'
import { N8nSection } from './N8n'

const TABS = [
  { key: 'meus', label: 'config.mcp.meus' },
  { key: 'catalogo', label: 'config.mcp.catalogo' },
] as const

/** Tópico Integrações: os servidores MCP (os meus e o catálogo), os workflows do n8n e o atalho para os plugins das CLIs. */
export function Integracoes() {
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('meus')
  const id = useId()
  const { t } = useI18n()

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = rovingIndex(TABS.findIndex((item) => item.key === tab), event.key, TABS.length)
    if (next === null) return
    event.preventDefault()
    setTab(TABS[next].key)
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
  }

  // As duas abas ficam montadas: um cadastro pela metade não se perde ao olhar o catálogo.
  const panel = (key: (typeof TABS)[number]['key']) => ({
    role: 'tabpanel',
    id: `${id}-${key}`,
    'aria-labelledby': `${id}-tab-${key}`,
    hidden: tab !== key,
  })

  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label={t('config.mcp.servidores')} onKeyDown={onKeyDown} className="flex gap-1 self-start rounded-xl border border-white/10 bg-white/3 p-1">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            id={`${id}-tab-${item.key}`}
            aria-selected={tab === item.key}
            aria-controls={`${id}-${item.key}`}
            tabIndex={tab === item.key ? 0 : -1}
            onClick={() => setTab(item.key)}
            className="felixo-btn rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100 aria-selected:bg-white/12 aria-selected:text-zinc-50"
          >
            {t(item.label)}
          </button>
        ))}
      </div>

      <div {...panel('meus')}>
        <TopicSection id="mcp-servidores">
          <McpServersSection />
        </TopicSection>
      </div>
      <div {...panel('catalogo')}>
        <TopicSection id="mcp-catalogo">
          <McpCatalogSection />
        </TopicSection>
      </div>

      <TopicSection id="n8n">
        <N8nSection />
      </TopicSection>

      <div className="felixo-settings-item flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-40 flex-1 text-xs text-zinc-300">{t('config.mcp.plugins')}</p>
        <button
          type="button"
          onClick={() => {
            // O painel fica atrás do diálogo: fecha antes de pedir.
            closeSettings()
            requestCanvasTool('cliPlugins')
          }}
          className="felixo-btn felixo-settings-btn"
        >
          {t('config.mcp.abrirPlugins')}
        </button>
      </div>
    </div>
  )
}

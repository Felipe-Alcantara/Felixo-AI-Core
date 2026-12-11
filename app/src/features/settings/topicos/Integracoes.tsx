import { useId, useState, type KeyboardEvent } from 'react'
import { McpCatalogSection } from '../../canvas/components/tools/McpCatalogSection'
import { McpServersSection } from '../../canvas/components/tools/McpServersSection'
import { rovingIndex } from '../../canvas/services/keyboard-focus'
import { requestCanvasTool } from '../../canvas/services/open-tool-request'
import { closeSettings } from '../settings-events'
import { TopicSection } from './comum'
import { N8nSection } from './N8n'

const TABS = [
  { key: 'meus', label: 'Meus MCPs' },
  { key: 'catalogo', label: 'Catálogo' },
] as const

/** Tópico Integrações: os servidores MCP (os meus e o catálogo), os workflows do n8n e o atalho para os plugins das CLIs. */
export function Integracoes() {
  const [tab, setTab] = useState<(typeof TABS)[number]['key']>('meus')
  const id = useId()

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
      <div role="tablist" aria-label="Servidores MCP" onKeyDown={onKeyDown} className="flex gap-1 border-b border-white/10 pb-1.5">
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
            className="felixo-btn rounded-sm px-2 py-1 text-xs text-zinc-500 hover:text-zinc-300 aria-selected:bg-white/10 aria-selected:text-zinc-100"
          >
            {item.label}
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

      <div className="border-t border-white/10 pt-3">
        <p className="text-xs text-zinc-500">Plugins e extensões das CLIs têm um painel próprio no canvas.</p>
        <button
          type="button"
          onClick={() => {
            // O painel fica atrás do diálogo: fecha antes de pedir.
            closeSettings()
            requestCanvasTool('cliPlugins')
          }}
          className="felixo-btn mt-1.5 rounded-md bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 ring-1 ring-white/10 hover:bg-zinc-700"
        >
          Abrir o painel de Plugins
        </button>
      </div>
    </div>
  )
}

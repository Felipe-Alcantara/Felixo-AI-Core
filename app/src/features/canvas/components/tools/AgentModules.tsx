import { useEffect, useRef } from 'react'
import { Download, PackagePlus, Trash2, Users } from 'lucide-react'
import { useMcpServers } from '../../hooks/useMcpServers'
import { moduleMcpServers, moduleUrls, type AgentModule } from '../../services/agent-module'
import { getAgent, type AgentId } from '../../services/agent-launch-options'
import { defaultAutomations } from '../../../shared/data/automations'
import type { CanvasSkill } from '../../types'

const AREAS: Record<string, string> = {
  programacao: 'Programação',
  produtividade: 'Produtividade',
  criativo: 'Criativo',
  social: 'Social media',
  sistemas: 'Configuração de sistemas',
  escritorio: 'Escritório',
  video: 'Vídeo',
  'audio-live': 'Áudio e live',
}

function Block({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null
  return (
    <div>
      <h4 className="felixo-field-label">{title}</h4>
      <ul className="space-y-0.5 break-words text-[11px] text-zinc-400">
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </div>
  )
}

/** Tudo o que o módulo pede, antes de instalar. Nada é gravado sem o "Instalar módulo". */
export function ModuleInstallReview({
  module,
  skills,
  installedVersion,
  busy,
  onConfirm,
  onCancel,
}: {
  module: AgentModule
  /** Catálogo de skills do app, para mostrar o nome e o endereço das de terceiros. */
  skills: readonly CanvasSkill[]
  installedVersion?: string
  busy: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const { servers } = useMcpServers()
  // O foco vai ao título: quem instala lê de cima, e o botão no fim rolaria o painel até lá.
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => titleRef.current?.focus(), [])
  const { requirements, permissions, cost } = module
  const skillIds = [...new Set(module.presets.flatMap((preset) => preset.skillIds))]
  const promptIds = [...new Set([...module.prompts, ...module.presets.flatMap((preset) => preset.promptIds ?? [])])]
  const tools = [...new Set([...requirements.tools, ...module.presets.flatMap((preset) => preset.requirements ?? [])])]
  const folders = [...permissions.folders, ...module.presets.flatMap((preset) => preset.pedePastas ?? [])]

  return (
    <section aria-label={`Instalar módulo ${module.name}`} className="space-y-3">
      <div>
        <h3 ref={titleRef} tabIndex={-1} className="text-sm font-medium">{module.name}</h3>
        <p className="text-[11px] text-zinc-400">{module.description}</p>
        <p className="mt-1 text-[11px] text-zinc-500">
          Versão {module.moduleVersion} · {module.author} · licença {module.license} ·{' '}
          {module.areas.map((area) => AREAS[area] ?? area).join(', ')}
        </p>
        {module.publisher && (
          <p className="text-[11px] text-zinc-500">
            {/* A tela de presets só chega aqui com assinatura conferida. */}
            {module.signature ? 'Assinatura do catálogo conferida. Publicador: ' : 'Publicador (não conferido): '}
            {module.publisher}
          </p>
        )}
      </div>
      <p className="rounded-sm border border-amber-500/30 p-2 text-[11px] text-amber-400">
        O texto de um módulo orienta agentes com acesso aos seus arquivos. Instale só o que veio de quem você confia.
        {installedVersion ? ` Você já instalou a versão ${installedVersion}: os presets antigos ficam e entram novos.` : ''}
      </p>

      <Block title="Custo" items={[cost.text, ...cost.paidServices.map((service) => `Serviço pago: ${service}`)]} />
      <Block
        title="Requisitos"
        items={[
          ...requirements.clis.map((cli) => `CLI: ${cli}`),
          ...tools.map((tool) => `Ferramenta: ${tool}`),
          ...requirements.accounts.map((account) => `Conta: ${account}`),
          ...requirements.keys.map((key) => `Chave ${key.name}: ${key.purpose}`),
          ...(requirements.systems.length ? [`Sistemas: ${requirements.systems.join(', ')}`] : []),
        ]}
      />
      <Block
        title="Permissões"
        items={[
          `Escreve em: ${permissions.writesTo.join(', ') || 'nada declarado'} (o app mostra, mas não limita)`,
          folders.length ? `Pede pasta (${[...new Set(folders)].join(', ')}): você escolhe depois, no preset` : 'Não pede pasta',
          'Yolo (acesso total): desligado',
        ]}
      />

      <div>
        <h4 className="felixo-field-label">Presets</h4>
        <ul className="space-y-1">
          {module.presets.map((preset, index) => (
            <li key={index} className="rounded-sm border border-white/10 p-2 text-[11px]">
              <p>
                {preset.name} · {preset.role} · {getAgent(preset.agentId as AgentId)?.label ?? preset.agentId}
                {preset.model ? ` · ${preset.model}` : ''}
              </p>
              {preset.contextPrompt && (
                <details>
                  <summary className="cursor-pointer text-zinc-400">Ver a instrução</summary>
                  <p className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-zinc-400">{preset.contextPrompt}</p>
                </details>
              )}
            </li>
          ))}
        </ul>
      </div>

      <Block
        title="Skills"
        items={skillIds.map((id) => {
          const skill = skills.find((item) => item.id === id)
          return /^https?:/.test(skill?.path ?? '') ? `${skill?.name} (de terceiros: ${skill?.path})` : (skill?.name ?? id)
        })}
      />
      <Block
        title="Servidores MCP"
        items={moduleMcpServers(module).map(
          (server) =>
            `${server.id} (${server.required ? 'obrigatório' : 'opcional'}, ${servers.some((item) => item.id === server.id) ? 'cadastrado' : 'não cadastrado: o módulo não instala MCP'})`,
        )}
      />
      <Block title="Prompts" items={promptIds.map((id) => defaultAutomations.find((item) => item.id === id)?.name ?? id)} />
      <Block
        title="Time (quem entrega a quem)"
        items={(module.team?.links ?? []).map(([from, to]) => `${module.presets[from].name} → ${module.presets[to].name}`)}
      />
      <Block title="Endereços citados" items={moduleUrls(module)} />
      {module.template && <p className="text-[11px] text-zinc-500">Traz um modelo de canvas, que esta versão ainda não abre.</p>}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="felixo-btn flex flex-1 items-center justify-center gap-1 rounded-sm bg-zinc-100 px-3 py-1.5 text-sm font-medium text-zinc-950 hover:bg-white"
        >
          <PackagePlus size={13} aria-hidden /> Instalar módulo
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className="felixo-btn felixo-secondary-action rounded-sm px-3 py-1.5 text-sm">
          Cancelar
        </button>
      </div>
    </section>
  )
}

/** Os módulos instalados: abrir o time, exportar o arquivo de novo ou tirar da lista. */
export function InstalledModules({
  modules,
  onOpenTeam,
  onExport,
  onRemove,
}: {
  modules: AgentModule[]
  onOpenTeam: (module: AgentModule) => void
  onExport: (module: AgentModule) => void
  onRemove: (module: AgentModule) => void
}) {
  if (!modules.length) return null
  return (
    <section aria-label="Módulos instalados" className="mt-4">
      <h3 className="felixo-field-label">Módulos instalados</h3>
      <p className="mb-2 text-[11px] text-zinc-500">
        Abrir time e Exportar usam o arquivo como foi instalado; o que você mudou nos presets não entra. O time
        abre na pasta e nas contas do último agente que você abriu.
      </p>
      <ul className="space-y-2">
        {modules.map((module) => (
          <li key={module.id} className="rounded-sm border border-white/10 p-2">
            <p className="text-sm font-medium">{module.name}</p>
            <p className="text-[11px] text-zinc-500">
              Versão {module.moduleVersion} · {module.author} · {module.presets.length} preset(s)
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {module.team?.links.length ? (
                <button
                  type="button"
                  onClick={() => onOpenTeam(module)}
                  className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]"
                >
                  <Users size={11} aria-hidden /> Abrir time
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onExport(module)}
                className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]"
              >
                <Download size={11} aria-hidden /> Exportar módulo
              </button>
              <button
                type="button"
                onClick={() => onRemove(module)}
                className="felixo-btn flex items-center gap-1 rounded-sm px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/10"
              >
                <Trash2 size={11} aria-hidden /> Tirar da lista
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

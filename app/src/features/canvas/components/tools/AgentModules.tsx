import { useEffect, useRef } from 'react'
import { Download, PackagePlus, Trash2, Users } from 'lucide-react'
import { useMcpServers } from '../../hooks/useMcpServers'
import { moduleMcpServers, moduleUrls, type AgentModule } from '../../services/agent-module'
import { getAgent, type AgentId } from '../../services/agent-launch-options'
import { defaultAutomations } from '../../../shared/data/automations'
import { translate } from '../../../i18n/i18n-store'
import { skillDisplay } from '../../services/skill-display'
import { useI18n } from '../../../i18n/useI18n'
import type { CanvasSkill } from '../../types'

const AREAS: Record<string, string> = {
  get programacao() { return translate('modulos.area.programacao') },
  get produtividade() { return translate('modulos.area.produtividade') },
  get criativo() { return translate('modulos.area.criativo') },
  social: 'Social media',
  get sistemas() { return translate('modulos.area.sistemas') },
  get escritorio() { return translate('modulos.area.escritorio') },
  get video() { return translate('modulos.area.video') },
  get 'audio-live'() { return translate('modulos.area.audio') },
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
  const { t } = useI18n()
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
    <section aria-label={t('modulos.instalarNome', { nome: module.name })} className="space-y-3">
      <div>
        <h3 ref={titleRef} tabIndex={-1} className="text-sm font-medium">{module.name}</h3>
        <p className="text-[11px] text-zinc-400">{module.description}</p>
        <p className="mt-1 text-[11px] text-zinc-500">
          {t('modulos.versao', { versao: module.moduleVersion })} · {module.author} · {t('modulos.licenca', { licenca: module.license })} ·{' '}
          {module.areas.map((area) => AREAS[area] ?? area).join(', ')}
        </p>
        {module.publisher && (
          <p className="text-[11px] text-zinc-500">
            {/* A tela de presets só chega aqui com assinatura conferida. */}
            {module.signature ? t('modulos.assinado') : t('modulos.naoAssinado')}
            {module.publisher}
          </p>
        )}
      </div>
      <p className="rounded-sm border border-amber-500/30 p-2 text-[11px] text-amber-400">
        {t('modulos.aviso')}
        {installedVersion ? t('modulos.jaInstalado', { versao: installedVersion }) : ''}
      </p>

      <Block title={t('modulos.custo')} items={[cost.text, ...cost.paidServices.map((service) => t('modulos.servicoPago', { nome: service }))]} />
      <Block
        title={t('modulos.requisitos')}
        items={[
          ...requirements.clis.map((cli) => `CLI: ${cli}`),
          ...tools.map((tool) => t('modulos.ferramenta', { nome: tool })),
          ...requirements.accounts.map((account) => t('modulos.conta', { nome: account })),
          ...requirements.keys.map((key) => t('modulos.chave', { nome: key.name, motivo: key.purpose })),
          ...(requirements.systems.length ? [t('modulos.sistemas', { lista: requirements.systems.join(', ') })] : []),
        ]}
      />
      <Block
        title={t('modulos.permissoes')}
        items={[
          t('modulos.escreveEm', { lista: permissions.writesTo.join(', ') || t('modulos.nadaDeclarado') }),
          folders.length ? t('modulos.pedePasta', { lista: [...new Set(folders)].join(', ') }) : t('modulos.semPasta'),
          t('modulos.yolo'),
        ]}
      />

      <div>
        <h4 className="felixo-field-label">Presets</h4>
        <ul className="space-y-1">
          {module.presets.map((preset, index) => (
            <li key={index} className="rounded-sm border border-white/10 p-2 text-[11px]">
              <p>
                {preset.name} · {t(`modulos.papel.${preset.role}`)} · {getAgent(preset.agentId as AgentId)?.label ?? preset.agentId}
                {preset.model ? ` · ${preset.model}` : ''}
              </p>
              {preset.contextPrompt && (
                <details>
                  <summary className="cursor-pointer text-zinc-400">{t('modulos.verInstrucao')}</summary>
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
          return /^https?:/.test(skill?.path ?? '') ? t('modulos.deTerceiros', { nome: skillDisplay(skill!).name, caminho: String(skill?.path) }) : (skill ? skillDisplay(skill).name : id)
        })}
      />
      <Block
        title={t('modulos.servidoresMcp')}
        items={moduleMcpServers(module).map(
          (server) =>
            `${server.id} (${t(server.required ? 'modulos.obrigatorio' : 'modulos.opcional')}, ${t(servers.some((item) => item.id === server.id) ? 'modulos.cadastrado' : 'modulos.naoCadastrado')})`,
        )}
      />
      <Block title="Prompts" items={promptIds.map((id) => defaultAutomations.find((item) => item.id === id)?.name ?? id)} />
      <Block
        title={t('modulos.time')}
        items={(module.team?.links ?? []).map(([from, to]) => `${module.presets[from].name} → ${module.presets[to].name}`)}
      />
      <Block title={t('modulos.enderecos')} items={moduleUrls(module)} />
      {module.template && <p className="text-[11px] text-zinc-500">{t('modulos.modeloCanvas')}</p>}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="felixo-btn flex flex-1 items-center justify-center gap-1 rounded-sm bg-zinc-100 px-3 py-1.5 text-sm font-medium text-zinc-950 hover:bg-white"
        >
          <PackagePlus size={13} aria-hidden /> {t('modulos.instalar')}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className="felixo-btn felixo-secondary-action rounded-sm px-3 py-1.5 text-sm">
          {t('conta.cancelar')}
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
  const { t } = useI18n()
  if (!modules.length) return null
  return (
    <section aria-label={t('modulos.instalados')} className="mt-4">
      <h3 className="felixo-field-label">{t('modulos.instalados')}</h3>
      <p className="mb-2 text-[11px] text-zinc-500">
        {t('modulos.instaladosAjuda')}
      </p>
      <ul className="space-y-2">
        {modules.map((module) => (
          <li key={module.id} className="rounded-sm border border-white/10 p-2">
            <p className="text-sm font-medium">{module.name}</p>
            <p className="text-[11px] text-zinc-500">
              {t('modulos.versao', { versao: module.moduleVersion })} · {module.author} · {t(module.presets.length === 1 ? 'modulos.presets.um' : 'modulos.presets.varios', { total: module.presets.length })}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {module.team?.links.length ? (
                <button
                  type="button"
                  onClick={() => onOpenTeam(module)}
                  className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]"
                >
                  <Users size={11} aria-hidden /> {t('modulos.abrirTime')}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onExport(module)}
                className="felixo-btn felixo-secondary-action flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]"
              >
                <Download size={11} aria-hidden /> {t('modulos.exportar')}
              </button>
              <button
                type="button"
                onClick={() => onRemove(module)}
                className="felixo-btn flex items-center gap-1 rounded-sm px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/10"
              >
                <Trash2 size={11} aria-hidden /> {t('modulos.tirar')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

import { fastModeUnavailableNote } from '../services/agent-launch-options'
import { modelOption } from '../services/agent-model-overlay'
import { mensagemDeFalha } from '../../shared/ipc/ipc-result'
import { useId, useRef, useState } from 'react'
import {
  Cloud,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  KeyRound,
  Link2,
  RotateCw,
  TerminalSquare,
  Trash2,
  UserRound,
} from 'lucide-react'
import { buildGithubChoiceOptions, describeGithubChoice } from '../services/github-session-choice'
import type { CliAccountAuthKind } from '../../shared/types/cli-accounts'
import {
  CHAIN_ACCOUNT_VALUE,
  CLOUD_AGENT_VALUE,
  SHELL_AGENT_VALUE,
  type AgentConfigValue,
} from '../services/agent-launch-preferences'
import { ADD_FOLDER_VALUE, type AgentConfig, type AgentConfigProject } from '../hooks/useAgentConfig'
import { ProviderMark } from '../../shared/brand/ProviderMark'
import { providerIdentity } from '../../shared/brand/provider-identity'
import { FelixoSelect, type FelixoSelectOption } from '../../shared/components/FelixoSelect'
import { OpeniaOutdatedNotice } from '../../setup/OpeniaOutdatedNotice'
import { AgentPresetFields } from './AgentPresetFields'
import { AgentFoldersField } from './AgentFoldersField'
import { receivesFolders } from '../services/agent-folders'
import { McpPicker } from './McpPicker'
import { receivesMcp } from '../services/agent-preset'
import { CloudSessionConfigFields } from './CloudSessionConfigFields'
import { WorktreeFields } from './WorktreeFields'

type Props = {
  config: AgentConfig
  projects: readonly AgentConfigProject[]
  /** Abre o seletor de pasta e devolve os ids dos projetos criados. */
  onAddFolder: () => Promise<string[]>
  /** `false` no diálogo de passagem: lá o nome vem da continuação. */
  showName?: boolean
  autoFocus?: boolean
  /**
   * Oferece "Agente na nuvem" entre os agentes. Só o menu Agente da toolbar liga:
   * a passagem de responsabilidade continua o trabalho num terminal.
   */
  allowCloud?: boolean
  /** Oferece "Isolar numa worktree". Só o menu Agente liga: a passagem continua na pasta de quem passa. */
  allowWorktree?: boolean
}

const CAMPO = 'felixo-control w-full'
const ROTULO = 'felixo-field-label'

const PROVIDER_VENDOR: Record<string, string> = {
  claude: 'Anthropic',
  codex: 'OpenAI',
  gemini: 'Google',
  opencode: 'Anomaly',
  hermes: 'Nous Research',
  openia: 'OpenRouter',
}

const EFFORT_DESCRIPTION: Record<string, string> = {
  low: 'Resposta mais rápida',
  medium: 'Equilíbrio',
  high: 'Maior esforço',
  max: 'Máximo disponível',
  xhigh: 'Esforço estendido',
  ultra: 'Esforço máximo',
}

/**
 * Os campos de "como abrir um agente", sem nenhuma opinião sobre onde eles
 * aparecem: o menu da toolbar os coloca num flyout, o diálogo de passar
 * responsabilidade os coloca num modal. O estado inteiro vem do
 * `useAgentConfig`, então os dois oferecem exatamente as mesmas opções — que
 * era o que não acontecia quando a passagem escolhia o agente de destino
 * sozinha, em rodízio, sem perguntar nada.
 */
export function AgentConfigFields({
  config,
  projects,
  onAddFolder,
  showName = true,
  autoFocus = false,
  allowCloud = false,
  allowWorktree = false,
}: Props) {
  const prefixo = useId()
  const isCloud = config.agentValue === CLOUD_AGENT_VALUE
  const planningFileInputRef = useRef<HTMLInputElement>(null)
  const openiaModelGroups = config.openiaModels.reduce<Record<string, typeof config.openiaModels>>(
    (groups, model) => {
      groups[model.vendor] ??= []
      groups[model.vendor].push(model)
      return groups
    },
    {},
  )
  const selectedOpeniaInterface = config.openiaInterfaces.find(
    (item) => item.key === config.openiaInterfaceKey,
  )
  const openiaKeyUsesSelectedAccount = config.accountId.trim() !== ''

  const agentOptions: FelixoSelectOption[] = [
    {
      value: SHELL_AGENT_VALUE,
      label: 'Nenhum (shell)',
      description: 'Terminal do sistema',
      icon: <TerminalSquare size={16} strokeWidth={1.5} />,
    },
    ...config.agents.map((item) => ({
      value: item.id,
      label: item.label,
      description: PROVIDER_VENDOR[item.id] ?? providerIdentity(item.command).label,
      icon: <ProviderMark command={item.command} size={17} />,
      searchText: `${item.label} ${PROVIDER_VENDOR[item.id] ?? ''}`,
    })),
    ...(allowCloud
      ? [
          {
            value: CLOUD_AGENT_VALUE,
            label: 'Agente na nuvem',
            description: 'Claude Code na nuvem, com o crédito da conta',
            icon: <Cloud size={16} strokeWidth={1.5} />,
            searchText: 'agente na nuvem cloud claude anthropic',
          },
        ]
      : []),
  ]

  // A nuvem roda numa pasta de projeto: não existe "sem projeto" para ela.
  const projectOptions: FelixoSelectOption[] = [
    ...(isCloud
      ? []
      : [
          {
            value: '',
            label: 'Local (sem projeto)',
            description: 'Executar no ambiente local',
            icon: <FolderOpen size={15} strokeWidth={1.5} />,
          },
        ]),
    ...projects.map((project) => ({
      value: project.id,
      label: project.name,
      meta: project.path,
      icon: <FolderOpen size={15} strokeWidth={1.5} />,
      searchText: `${project.name} ${project.path}`,
    })),
    {
      value: ADD_FOLDER_VALUE,
      label: 'Adicionar pasta…',
      description: 'Escolher uma pasta do computador',
      icon: <FolderPlus size={15} strokeWidth={1.5} />,
    },
  ]

  const handleProjectChange = async (value: string) => {
    if (value !== ADD_FOLDER_VALUE) {
      config.setProjectId(value)
      return
    }
    const addedIds = await onAddFolder()
    config.setProjectId(addedIds[0] ?? '')
  }

  const fastNote = fastModeUnavailableNote(config.agent)
  const agente = config.agent
  // Apelido com a versão real ao lado; o escolhido continua visível mesmo fora da lista desta conta.
  const modelOptions = agente
    ? [
        ...['', ...agente.models].map((m) => modelOption(agente, m)),
        ...(config.model && !agente.models.includes(config.model)
          ? [{ value: config.model, label: config.model, description: 'Fora da lista desta conta' }]
          : []),
      ]
    : []

  return (
    <>
      {showName && (
        <>
          <label htmlFor={`${prefixo}-name`} className={ROTULO}>
            Nome (opcional)
          </label>
          <input
            id={`${prefixo}-name`}
            autoFocus={autoFocus}
            value={config.name}
            onChange={(event) => config.setName(event.target.value)}
            placeholder="Ex.: Agente de testes"
            className={`${CAMPO} mb-3`}
          />
          <label htmlFor={`${prefixo}-responsible`} className={ROTULO}>
            Responsável (opcional)
          </label>
          <input
            id={`${prefixo}-responsible`}
            value={config.responsible}
            onChange={(event) => config.setResponsible(event.target.value)}
            placeholder="Ex.: Felipe"
            maxLength={60}
            className={`${CAMPO} mb-3`}
          />
        </>
      )}

      {!isCloud && <AgentPresetFields config={config} />}

      <label htmlFor={`${prefixo}-agent`} className={ROTULO}>
        Agente
      </label>
      <FelixoSelect
        id={`${prefixo}-agent`}
        value={config.agentValue}
        autoFocus={autoFocus && !showName}
        onChange={(value) => config.changeAgent(value as AgentConfigValue)}
        options={agentOptions}
        menuLabel="Agentes disponíveis"
        aria-label="Agente"
        className="mb-3"
      />

      {config.agentValue !== SHELL_AGENT_VALUE && (
        <CampoConta prefixo={prefixo} config={config} permitirCadeia={!isCloud} />
      )}

      {!isCloud && <CampoContaGithub prefixo={prefixo} config={config} />}

      {isCloud && <CloudSessionConfigFields config={config} />}

      {config.agent && (
        <>
          {config.agent.isLauncher ? (
            <div className="mb-3 rounded-sm bg-zinc-900/70 px-2 py-2 ring-1 ring-white/10">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-zinc-200">Configuração do Openia</p>
                <button
                  type="button"
                  onClick={config.refreshOpenia}
                  disabled={config.openiaLoading}
                  className="felixo-btn-icon rounded-sm p-0.5 text-zinc-500 hover:bg-white/5 hover:text-zinc-300 disabled:opacity-50"
                  title="Atualizar interfaces, modelos e estado da chave"
                  aria-label="Atualizar configuração do Openia"
                >
                  <RotateCw size={11} className={config.openiaLoading ? 'animate-spin' : undefined} />
                </button>
              </div>

              <OpeniaOutdatedNotice onUpdated={config.refreshOpenia} />

              <label htmlFor={`${prefixo}-openia-interface`} className={ROTULO}>
                Interface
              </label>
              <FelixoSelect
                id={`${prefixo}-openia-interface`}
                value={config.openiaInterfaceKey}
                onChange={config.setOpeniaInterfaceKey}
                disabled={config.openiaLoading || config.openiaInterfaces.length === 0}
                loading={config.openiaLoading && config.openiaInterfaces.length === 0}
                options={config.openiaInterfaces.length === 0
                  ? [{ value: '', label: config.openiaLoading ? 'Carregando interfaces…' : 'Openia não disponível', disabled: true }]
                  : config.openiaInterfaces.map((item) => ({
                    value: item.key,
                    label: item.name,
                    description: item.description,
                    icon: <span className="felixo-select-emoji" aria-hidden="true">{item.emoji}</span>,
                    searchText: `${item.name} ${item.key}`,
                  }))}
                menuLabel="Interfaces disponíveis"
                aria-label="Interface Openia"
                className="mb-2"
              />
              {selectedOpeniaInterface?.description && (
                <p className="mb-2 text-[11px] leading-relaxed text-zinc-500">
                  {selectedOpeniaInterface.description}
                </p>
              )}

              <label htmlFor={`${prefixo}-openia-model`} className={ROTULO}>
                Modelo
              </label>
              <FelixoSelect
                id={`${prefixo}-openia-model`}
                value={config.openiaModel}
                onChange={config.changeOpeniaModel}
                disabled={config.openiaLoading || config.openiaModels.length === 0}
                loading={config.openiaLoading && config.openiaModels.length === 0}
                options={[
                  { value: '', label: 'Padrão da interface', description: 'Usar a configuração da interface' },
                  ...Object.entries(openiaModelGroups).flatMap(([vendor, models]) => models.map((item) => ({
                    value: item.id,
                    label: item.name,
                    meta: `${vendor} · ${item.completionPrice > 0
                      ? `$${(item.completionPrice * 1_000_000).toFixed(2)}/M`
                      : 'free'}`,
                    searchText: `${item.name} ${item.id} ${vendor}`,
                  }))),
                ]}
                searchable
                searchPlaceholder="Buscar modelo…"
                menuLabel="Modelos disponíveis"
                aria-label="Modelo Openia"
                className="mb-2"
              />
              <p className="mb-2 text-[11px] leading-relaxed text-zinc-500">
                {!config.openiaLoading && config.openiaModels.length === 0
                  ? 'A lista de modelos do OpenRouter não carregou (sem rede ou Openia indisponível). Use o botão de atualizar acima para tentar de novo.'
                  : selectedOpeniaInterface?.supportsModelSelection
                  ? 'O modelo escolhido será aplicado automaticamente antes da interface abrir.'
                  : 'Esta interface usa a configuração própria dela; o Openia abrirá com o modelo padrão.'}
              </p>

              <label htmlFor={`${prefixo}-openia-key`} className={ROTULO}>
                Chave do OpenRouter
              </label>
              <div className="mb-1.5 flex gap-1.5">
                <input
                  id={`${prefixo}-openia-key`}
                  type="password"
                  autoComplete="new-password"
                  value={config.openiaKeyDraft}
                  onChange={(event) => config.setOpeniaKeyDraft(event.target.value)}
                  placeholder={
                    config.openiaKeyConfigured
                      ? openiaKeyUsesSelectedAccount
                        ? 'Chave desta conta já configurada'
                        : 'Chave do sistema já configurada'
                      : 'sk-or-…'
                  }
                  className="felixo-control min-w-0 flex-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => void config.saveOpeniaKey()}
                  disabled={config.openiaSaving || !config.openiaKeyDraft.trim()}
                  className="felixo-btn felixo-secondary-action rounded-sm px-2 text-[11px] disabled:opacity-50"
                >
                  {config.openiaSaving ? 'Salvando…' : 'Salvar'}
                </button>
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-500">
                {config.openiaKeyConfigured
                  ? openiaKeyUsesSelectedAccount
                    ? 'Chave desta conta configurada no armazenamento cifrado do Felixo; ela só será usada neste perfil.'
                    : 'Chave do login do sistema configurada no armazenamento do Openia.'
                  : openiaKeyUsesSelectedAccount
                    ? 'A chave será guardada cifrada nesta conta e nunca ficará no canvas, no comando ou nos logs.'
                    : 'A chave será enviada ao armazenamento do Openia para o login do sistema e não ficará no canvas.'}
              </p>
              {config.openiaError && (
                <p className="mt-2 text-[11px] leading-relaxed text-theme-error">{config.openiaError}</p>
              )}
            </div>
          ) : (
            <>
              {agente?.terminalOnly ? (
                <p className="mb-3 text-[11px] leading-relaxed text-zinc-500">{agente.note}</p>
              ) : (
                <>
                  <div className="mb-1 flex items-center justify-between">
                    <label htmlFor={`${prefixo}-model`} className="block text-xs font-medium text-zinc-400">
                      Modelo
                    </label>
                    <button
                      type="button"
                      onClick={config.refresh}
                      disabled={config.refreshing}
                      className="felixo-btn-icon rounded-sm p-0.5 text-zinc-500 hover:bg-white/5 hover:text-zinc-300 disabled:opacity-50"
                      title="Buscar de novo os modelos que as CLIs oferecem"
                      aria-label="Atualizar lista de modelos"
                    >
                      <RotateCw size={11} className={config.refreshing ? 'animate-spin' : undefined} />
                    </button>
                  </div>
                  <FelixoSelect
                    id={`${prefixo}-model`}
                    value={config.model}
                    onChange={config.changeModel}
                    options={modelOptions}
                    searchable
                    searchPlaceholder="Buscar modelo…"
                    menuLabel="Modelos disponíveis"
                    aria-label="Modelo"
                    className={config.modelListNote ? 'mb-1' : 'mb-3'}
                  />
                </>
              )}
              {config.modelListNote && (
                <p className="mb-3 text-[11px] leading-relaxed text-zinc-500">{config.modelListNote}</p>
              )}
              {config.modelOffer && (
                <div role="alert" className="mb-3 rounded-md border border-amber-400/30 bg-amber-400/10 p-2 text-[11px] leading-relaxed text-amber-100">
                  <p>
                    <strong>{config.modelOffer.model}</strong> não está mais nesta conta — usar{' '}
                    <strong>{config.modelOffer.suggestionLabel}</strong>?
                  </p>
                  <div className="mt-1.5 flex gap-1.5">
                    <button type="button" onClick={config.acceptModelOffer} className="felixo-btn rounded-sm felixo-primary-action px-2 py-1">
                      Usar {config.modelOffer.suggestionLabel}
                    </button>
                    <button type="button" onClick={config.keepModel} className="felixo-btn rounded-sm bg-zinc-700 px-2 py-1 text-zinc-100 hover:bg-zinc-600">
                      Manter {config.modelOffer.model}
                    </button>
                  </div>
                </div>
              )}
              {!config.modelOffer && config.modelRetirement && (
                <p className="mb-3 text-[11px] leading-relaxed text-amber-200/80">
                  {config.model} sai de linha
                  {config.modelRetirement.retirementAt
                    ? ` em ${new Date(config.modelRetirement.retirementAt).toLocaleDateString('pt-BR')}`
                    : ''}
                  ; a CLI indica {config.modelRetirement.model}.
                </p>
              )}
              {agente?.id === 'gemini' && (
                <p className="mb-3 text-[11px] leading-relaxed text-zinc-500">
                  O Gemini CLI não lista os modelos da conta (a lista é fixa) e, para rodar, precisa de chave de API
                  (uma conta por chave, no campo Conta, ou GEMINI_API_KEY no Login do sistema) ou de um projeto do
                  Google Cloud.
                </p>
              )}

              {config.effortLevels && (
                <>
                  <label htmlFor={`${prefixo}-effort`} className={ROTULO}>
                    Esforço de raciocínio
                  </label>
                  <FelixoSelect
                    id={`${prefixo}-effort`}
                    value={config.effort}
                    onChange={config.setEffort}
                    options={[
                      { value: '', label: 'Padrão', description: 'Configuração da CLI' },
                      ...config.effortLevels.map((level) => ({
                        value: level,
                        label: level,
                        description: EFFORT_DESCRIPTION[level],
                      })),
                    ]}
                    searchable
                    searchPlaceholder="Buscar esforço…"
                    menuLabel="Esforço de raciocínio"
                    aria-label="Esforço de raciocínio"
                    className="mb-3"
                  />
                </>
              )}

              <label className="felixo-checkbox-field mb-3">
                <input
                  type="checkbox"
                  checked={config.yolo}
                  onChange={(event) => config.setYolo(event.target.checked)}
                  className="felixo-checkbox"
                />
                <span className="felixo-checkbox-copy">
                  <span className="felixo-checkbox-label">Yolo</span>
                  <span className="felixo-checkbox-meta">Acesso total, sem confirmações</span>
                </span>
              </label>

              {!isCloud && receivesMcp(config.agent.id) && (
                <McpPicker
                  selected={config.mcpIds}
                  onToggle={(id) =>
                    config.setMcpIds((atual) => (atual.includes(id) ? atual.filter((item) => item !== id) : [...atual, id]))
                  }
                />
              )}

              {config.fastSupported && (
                <label className="felixo-checkbox-field mb-3">
                  <input
                    type="checkbox"
                    checked={config.fast}
                    onChange={(event) => config.setFast(event.target.checked)}
                    className="felixo-checkbox"
                  />
                  <span className="felixo-checkbox-copy">
                    <span className="felixo-checkbox-label">Modo fast</span>
                    <span className="felixo-checkbox-meta">
                      {config.agent?.id === 'claude'
                        ? 'Só no Opus. Cobra crédito pago, fora da assinatura; o app confirma ao abrir'
                        : 'Mais rápido, gasta mais do limite'}
                    </span>
                  </span>
                </label>
              )}
              {config.remoteControlSupported && (
                <label className="felixo-checkbox-field mb-3">
                  <input
                    type="checkbox"
                    checked={config.remoteControl}
                    onChange={(event) => config.setRemoteControl(event.target.checked)}
                    className="felixo-checkbox"
                  />
                  <span className="felixo-checkbox-copy">
                    <span className="felixo-checkbox-label">Acompanhar pelo celular (Remote Control)</span>
                    <span className="felixo-checkbox-meta">
                      Quem entrar na sua conta claude.ai dirige este agente, com as permissões dele
                    </span>
                  </span>
                </label>
              )}
              {!isCloud && config.agent?.id === 'claude' && (
                <label className="felixo-checkbox-field mb-3">
                  <input
                    type="checkbox"
                    checked={config.vsCodeBridge}
                    onChange={(event) => config.setVsCodeBridge(event.target.checked)}
                    className="felixo-checkbox"
                  />
                  <span className="felixo-checkbox-copy">
                    <span className="felixo-checkbox-label">Usar o VS Code aberto nesta pasta</span>
                    <span className="felixo-checkbox-meta">
                      O que você selecionar no editor vai junto com cada pedido (menos de arquivos .env)
                    </span>
                  </span>
                </label>
              )}
              {!isCloud && (config.agent?.id === 'codex' || config.agent?.id === 'gemini') && (
                <p className="mb-3 text-[11px] leading-relaxed text-zinc-500">
                  {config.agent.id === 'codex'
                    ? 'VS Code: com a pasta aberta nele, digite /ide on dentro do Codex.'
                    : 'VS Code: o Gemini só se conecta pelo terminal do próprio VS Code.'}
                </p>
              )}
              {config.agent && receivesFolders(config.agent.id) && (
                <AgentFoldersField
                  agentId={config.agent.id}
                  folders={config.folders}
                  onChange={config.setFolders}
                  yolo={config.yolo}
                />
              )}
              {fastNote && <p className="mb-3 text-[11px] leading-relaxed text-zinc-500">{fastNote}</p>}

              <label htmlFor={`${prefixo}-planning-file`} className={ROTULO}>
                Arquivo de planejamento
              </label>
              <div className="felixo-file-picker mb-3">
                <input
                  id={`${prefixo}-planning-file`}
                  value={config.planningFile}
                  onChange={(event) => config.setPlanningFile(event.target.value)}
                  placeholder="Caminho para um arquivo (opcional)"
                  className="felixo-control felixo-file-picker-input min-w-0 flex-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => planningFileInputRef.current?.click()}
                  className="felixo-file-picker-button felixo-btn-icon"
                  title="Selecionar arquivo de planejamento"
                  aria-label="Selecionar arquivo de planejamento"
                >
                  <FilePlus2 size={14} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <input
                  ref={planningFileInputRef}
                  type="file"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    if (!file) return
                    config.setPlanningFile(window.felixo?.getFilePath?.(file) || file.name)
                    event.target.value = ''
                  }}
                />
              </div>
            </>
          )}
        </>
      )}

      <label htmlFor={`${prefixo}-project`} className={ROTULO}>
        Projeto
      </label>
      <FelixoSelect
        id={`${prefixo}-project`}
        value={isCloud ? config.cloudProjectId : config.projectId}
        onChange={(value) => void handleProjectChange(value)}
        options={projectOptions}
        searchable={projects.length > 8}
        searchPlaceholder="Buscar projeto…"
        menuLabel="Projetos disponíveis"
        aria-label="Projeto"
        className="mb-3"
      />
      {allowWorktree && !isCloud && !config.isClaudeApi && config.agent && !config.agent.isLauncher && (
        <WorktreeFields prefixo={prefixo} choice={config.worktree} />
      )}
    </>
  )
}

/**
 * Sessão do GitHub do terminal (git e `gh`): a global do app, o login do
 * sistema ou uma das sessões logadas. Sem a lista (ponte ausente) o campo some:
 * não há o que escolher, e o main continua valendo a global.
 */
function CampoContaGithub({ prefixo, config }: { prefixo: string; config: AgentConfig }) {
  const snapshot = config.githubSessions
  if (!snapshot) return null
  const issue = describeGithubChoice(config.githubSessionChoice, snapshot).issue
  const nota =
    issue ?? (config.githubSessionNotice || (snapshot.sessions.length === 0 ? 'Para usar outra conta, entre no GitHub em Configurações → GitHub.' : ''))
  return (
    <>
      <label htmlFor={`${prefixo}-github`} className={ROTULO}>
        Conta do GitHub
      </label>
      <FelixoSelect
        id={`${prefixo}-github`}
        value={config.githubSessionChoice}
        onChange={(value) => config.setGithubSessionChoice(value)}
        options={buildGithubChoiceOptions(snapshot, config.githubSessionChoice)}
        menuLabel="Contas do GitHub"
        aria-label="Conta do GitHub"
        invalid={Boolean(issue)}
        className="mb-3"
      />
      {nota && (
        <p role={issue ? 'alert' : 'note'} className={`-mt-2 mb-3 text-[11px] leading-snug ${issue ? 'text-theme-error' : 'text-zinc-500'}`}>
          {nota}
        </p>
      )}
    </>
  )
}

/** Valor da opção que abre o cadastro de uma conta nova. */
const NOVA_CONTA = '__nova__'

/**
 * Contas que entram por chave, por agente. A do Claude abre um bloco de
 * conversa; as do Gemini abrem terminal, com a chave no ambiente dele.
 */
const CONTAS_POR_CHAVE: Partial<
  Record<
    string,
    { authKind: CliAccountAuthKind; opcao: string; descricao: string; naLista: string; aviso: string; campo: string }[]
  >
> = {
  claude: [
    {
      authKind: 'api-key',
      opcao: 'Nova conta por chave de API…',
      descricao: 'Usa a chave da Anthropic, inclusive créditos do Agent SDK',
      naLista: 'Chave de API · abre um bloco de conversa',
      aviso:
        'A conta guarda a chave de API da Anthropic (Console), cifrada pelo sistema. Ela abre um bloco de conversa, não o terminal.',
      campo: 'Chave de API da Anthropic (sk-ant-…)',
    },
  ],
  gemini: [
    {
      authKind: 'gemini-api-key',
      opcao: 'Nova conta por chave de API…',
      descricao: 'Usa a chave da API do Gemini (Google AI Studio)',
      naLista: 'Chave de API do Gemini',
      aviso:
        'A conta guarda a chave da API do Gemini, cifrada pelo sistema. O terminal dela recebe a chave, e o uso é cobrado nela.',
      campo: 'Chave da API do Gemini',
    },
    {
      authKind: 'vertex-ai',
      opcao: 'Nova conta por chave do Vertex AI…',
      descricao: 'Usa uma chave de API do Google Cloud',
      naLista: 'Chave do Vertex AI',
      aviso:
        'A conta guarda uma chave de API do Google Cloud para o Vertex AI (modo expresso), cifrada pelo sistema. O terminal dela recebe a chave, e o uso é cobrado nela.',
      campo: 'Chave de API do Google Cloud',
    },
  ],
}

/**
 * Escolha da conta com que o terminal nasce, e o cadastro de contas novas.
 *
 * Os dois moram juntos porque é no momento de escolher que a pessoa descobre
 * que a conta que ela quer ainda não existe — mandá-la para outra tela ali
 * seria perder o passo.
 */
function CampoConta({
  prefixo,
  config,
  permitirCadeia = true,
}: {
  prefixo: string
  config: AgentConfig
  /** A nuvem usa uma conta fixa: a cadeia escolheria a conta por conta própria. */
  permitirCadeia?: boolean
}) {
  const [criando, setCriando] = useState(false)
  const [tipoPorChave, setTipoPorChave] = useState<CliAccountAuthKind | null>(null)
  const [nome, setNome] = useState('')
  const [chave, setChave] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [erroRemocao, setErroRemocao] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [removendo, setRemovendo] = useState(false)
  const contaAtual = config.accounts.find((item) => item.id === config.accountId)
  // O Openia e as contas por chave guardam chave; as outras logam pela própria
  // CLI no terminal. A do Claude abre um bloco de conversa, que a nuvem não tem.
  const agenteId = config.agent?.id ?? ''
  const tiposPorChave = (agenteId === 'claude' && !permitirCadeia ? undefined : CONTAS_POR_CHAVE[agenteId]) ?? []
  const contaPorChave = tiposPorChave.find((tipo) => tipo.authKind === tipoPorChave)
  const pedeChave = config.agentValue === 'openia' || Boolean(contaPorChave)
  // O bloqueio da conta do GitHub aparece no campo dela, não neste.
  const problemaDeConta = config.accountSelectionIssue?.status === 'github-blocked' ? null : config.accountSelectionIssue
  // Com a lista ilegível nada pode ser criado nem conferido.
  const listaIlegivel = problemaDeConta?.status === 'list-failed'
  const viaCadeia = config.accountId === CHAIN_ACCOUNT_VALUE
  // A opção só aparece com a cadeia ligada e um provedor que ela confere; se
  // já estava escolhida (preferência salva), continua visível para o aviso
  // explicar por que não abre.
  const mostraCadeia = permitirCadeia && (config.chainLaunchAvailable || viaCadeia)

  async function criar() {
    setSalvando(true)
    setErro(null)

    let resultado: Awaited<ReturnType<typeof config.createAccount>>
    try {
      resultado = await config.createAccount(
        nome,
        pedeChave ? chave : undefined,
        contaPorChave?.authKind,
      )
    } catch (error) {
      // IPC rejeitado (criar, guardar a chave, desfazer): "Criando…" não pode ficar preso até remontar.
      setSalvando(false)
      setErro(mensagemDeFalha(error, 'Não foi possível criar a conta.'))
      return
    }

    setSalvando(false)

    if (!resultado.ok) {
      setErro(resultado.message)
      return
    }

    setNome('')
    setChave('')
    setCriando(false)
    setTipoPorChave(null)
  }

  async function remover() {
    if (!contaAtual || removendo) {
      return
    }

    setRemovendo(true)
    setErroRemocao(null)

    try {
      // A pergunta só sai depois que o processo principal diz quais terminais
      // estão vivos nesta conta, para nomear cada bloco que perde o login.
      const resultado = await config.removeAccount(contaAtual.id, contaAtual.label, (mensagem) =>
        window.confirm(mensagem),
      )
      if (resultado.status === 'failed') {
        setErroRemocao(resultado.message)
      }
    } catch {
      setErroRemocao('Não foi possível remover a conta.')
    } finally {
      setRemovendo(false)
    }
  }

  return (
    <>
      <label htmlFor={`${prefixo}-account`} className={ROTULO}>
        Conta
      </label>
      <div className="mb-3 flex items-center gap-1.5">
        <FelixoSelect
          id={`${prefixo}-account`}
          value={config.accountId}
          onChange={(value) => {
            const porChave = tiposPorChave.find((tipo) => value === `${NOVA_CONTA}${tipo.authKind}`)
            if (value === NOVA_CONTA || porChave) {
              setErroRemocao(null)
              setCriando(true)
              setTipoPorChave(porChave?.authKind ?? null)
              return
            }
            setErroRemocao(null)
            config.setAccountId(value)
          }}
          options={[
            {
              value: '',
              label: 'Login do sistema',
              description: 'Sessão atual do computador',
              icon: <UserRound size={15} strokeWidth={1.5} />,
            },
            ...(mostraCadeia
              ? [
                  {
                    value: CHAIN_ACCOUNT_VALUE,
                    label: 'Automática (cadeia)',
                    description: 'A cadeia escolhe a conta apta; abrir confirma',
                    icon: <Link2 size={15} strokeWidth={1.5} />,
                  },
                ]
              : []),
            ...config.accounts.map((conta) => {
              const porChave = CONTAS_POR_CHAVE[conta.providerId]?.find((tipo) => tipo.authKind === conta.authKind)
              const Icone = porChave ? KeyRound : UserRound
              return {
                value: conta.id,
                label: conta.label,
                description: porChave?.naLista ?? 'Perfil local',
                icon: <Icone size={15} strokeWidth={1.5} />,
              }
            }),
            {
              value: NOVA_CONTA,
              label: 'Nova conta…',
              description: 'Cadastrar outro perfil de login',
              icon: <UserRound size={15} strokeWidth={1.5} />,
            },
            ...tiposPorChave.map((tipo) => ({
              value: `${NOVA_CONTA}${tipo.authKind}`,
              label: tipo.opcao,
              description: tipo.descricao,
              icon: <KeyRound size={15} strokeWidth={1.5} />,
            })),
          ]}
          menuLabel="Contas disponíveis"
          aria-label="Conta"
          invalid={Boolean(problemaDeConta)}
          className="min-w-0 flex-1"
        />

        {contaAtual && (
          <button
            type="button"
            title={`Remover "${contaAtual.label}" e apagar o login dela`}
            aria-label={`Remover a conta "${contaAtual.label}"`}
            onClick={() => void remover()}
            disabled={removendo}
            className="felixo-btn flex shrink-0 items-center gap-1 rounded-sm bg-theme-error/10 px-2 py-1.5 text-[11px] text-theme-error hover:bg-theme-error/20 disabled:cursor-wait disabled:opacity-50"
          >
            <Trash2 size={13} aria-hidden="true" />
            {removendo ? 'Removendo…' : 'Remover'}
          </button>
        )}
      </div>

      {problemaDeConta && (
        <div
          role="alert"
          className="-mt-2 mb-3 flex items-start gap-2 text-[11px] leading-snug text-theme-error"
        >
          <p className="min-w-0 flex-1">{problemaDeConta.message}</p>
          {listaIlegivel && (
            <button
              type="button"
              onClick={() => config.retryAccountList()}
              className="felixo-btn shrink-0 rounded-sm bg-theme-error/10 px-2 py-1 text-[11px] text-theme-error hover:bg-theme-error/20"
            >
              Tentar de novo
            </button>
          )}
        </div>
      )}

      {config.isClaudeApi && !criando && (
        <p
          role={config.claudeApiIssue ? 'alert' : 'note'}
          className={`-mt-2 mb-3 text-[11px] leading-snug ${config.claudeApiIssue ? 'text-theme-error' : 'text-zinc-500'}`}
        >
          {config.claudeApiIssue ??
            'Abre um bloco de conversa em vez do terminal: o Claude Code roda sem a tela dele e cobra pela chave (inclusive créditos promocionais do Agent SDK).'}
        </p>
      )}

      {viaCadeia && !problemaDeConta && (
        <div
          role="status"
          aria-busy={!config.chainPreview}
          className="-mt-2 mb-3 flex items-start gap-2 text-[11px] leading-snug text-zinc-400"
        >
          <p className="min-w-0 flex-1">
            {config.chainPreview?.status === 'ready'
              ? `${config.chainPreview.summary} Abrir confirma essa conta.`
              : 'A cadeia está escolhendo a conta…'}
          </p>
          <button
            type="button"
            onClick={() => config.refreshChainPreview()}
            className="felixo-btn shrink-0 rounded-sm bg-white/6 px-2 py-1 text-[11px] text-zinc-300 hover:bg-white/12"
          >
            Recalcular
          </button>
        </div>
      )}

      {viaCadeia && config.chainLaunchError && (
        <p role="alert" className="-mt-2 mb-3 text-[11px] leading-snug text-theme-error">
          {config.chainLaunchError}
        </p>
      )}

      {config.accounts.length > 0 && !contaAtual && !criando && !problemaDeConta && !viaCadeia && (
        <p className="-mt-2 mb-3 text-[11px] leading-snug text-zinc-600">
          Selecione um perfil para abrir nele ou removê-lo.
        </p>
      )}

      {erroRemocao && (
        <p role="alert" className="-mt-2 mb-3 text-[11px] leading-snug text-theme-error">
          {erroRemocao}
        </p>
      )}

      {criando && (
        <div className="mb-3 rounded-sm border border-white/10 bg-black/20 p-2">
          <p className="mb-2 text-[11px] leading-snug text-zinc-500">
            {contaPorChave
              ? contaPorChave.aviso
              : pedeChave
                ? 'A conta guarda a chave do OpenRouter, cifrada pelo sistema.'
                : 'A conta começa sem login: a própria CLI conduz a entrada na primeira vez que você abrir um terminal nela.'}
          </p>

          <input
            value={nome}
            autoFocus
            onChange={(event) => setNome(event.target.value)}
            placeholder="Nome da conta (ex.: pessoal)"
            className={`${CAMPO} mb-2`}
          />

          {pedeChave && (
            <input
              value={chave}
              type="password"
              onChange={(event) => setChave(event.target.value)}
              placeholder={contaPorChave?.campo ?? 'Chave do OpenRouter'}
              aria-label={contaPorChave?.campo ?? 'Chave do OpenRouter'}
              className={`${CAMPO} mb-2`}
            />
          )}

          {erro && <p className="mb-2 text-[11px] text-theme-error">{erro}</p>}

          <div className="flex gap-2">
            <button
              type="button"
              disabled={!nome.trim() || (pedeChave && !chave.trim()) || salvando || listaIlegivel}
              title={listaIlegivel ? problemaDeConta?.message : undefined}
              onClick={() => void criar()}
              className="felixo-btn flex-1 rounded-sm bg-zinc-700 px-2 py-1 text-xs text-zinc-100 hover:bg-zinc-600 disabled:opacity-40"
            >
              {salvando ? 'Criando…' : 'Criar conta'}
            </button>
            <button
              type="button"
              onClick={() => {
                setCriando(false)
                setTipoPorChave(null)
                setErro(null)
              }}
              className="felixo-btn rounded-sm px-2 py-1 text-xs text-zinc-400 hover:bg-white/6"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </>
  )
}

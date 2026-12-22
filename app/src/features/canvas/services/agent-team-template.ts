import type { Edge } from '@xyflow/react'
import type { FrameColor } from '../types'
import type { NewTerminalOptions } from './new-terminal-options'
import { moduleAgentPreset, type AgentModule } from './agent-module'
import { buildAgentArgs, getAgent, type EffortLevel } from './agent-launch-options'
import { CHAIN_ACCOUNT_VALUE, type AgentLaunchPreferences } from './agent-launch-preferences'
import { receivesMcp } from './agent-preset'
import { needsLaunchStep } from './preset-launch'
import { COLLABORATION_GUIDANCE, COLLABORATION_TITLE } from './agent-collaboration-links'
import { quotePromptPath } from './prompt-paths'
import { translate } from '../../i18n/i18n-store'

/**
 * Times de agentes, já ligados pelo handoff. O padrão do menu é um coordenador,
 * dois produtores e um checador; um módulo (`.fxmodule`) traz o próprio time em
 * `presets` e `team.links`. Todo time tem um plano compartilhado.
 *
 * Módulo puro: só monta as opções dos terminais e as ligações. Quem cria os
 * blocos e grava as ligações é o canvas.
 */

type TeamRole = {
  name: string
  color: FrameColor
  /** Índices (em `TEAM_ROLES`) de quem recebe a entrega deste papel. */
  handsOffTo: number[]
  prompt: string
}

const SHARED_RULES =
  'Vocês trabalham como um time no canvas: um coordenador, dois produtores e um checador. A ligação entre os blocos mostra para quem você entrega. Conversa e saída não passam sozinhas de um terminal para o outro: registre o plano, as entregas e os bloqueios em arquivos .md compartilhados no canvas.'

export const TEAM_ROLES: readonly TeamRole[] = [
  {
    name: 'Coordenador',
    color: 'violet',
    handsOffTo: [1, 2],
    prompt: `${SHARED_RULES}\n\nPapel: COORDENADOR. Mantenha um único plano compartilhado (objetivo, divisão do trabalho, estado e próximo passo). Divida a tarefa entre o Produtor 1 e o Produtor 2 com entregas definidas e critério de aceite para cada uma. Não produza o entregável você mesmo: acompanhe o plano, destrave bloqueios e decida quando o Checador aprova ou devolve.`,
  },
  {
    name: 'Produtor 1',
    color: 'sky',
    handsOffTo: [3],
    prompt: `${SHARED_RULES}\n\nPapel: PRODUTOR 1. Receba a sua parte do Coordenador e produza o entregável combinado. Ao terminar, registre o que fez no plano compartilhado e envie o resultado (um arquivo .md) pelo comando \`felixo revisao enviar <arquivo.md>\`: ele espera o Checador e só imprime o caminho liberado depois da aprovação. Não entregue o resultado a ninguém antes disso. Se vier RECUSADO, corrija pelo motivo e envie de novo; depois de 3 recusas seguidas, pare e avise a pessoa. Se a parte não estiver clara, pergunte ao Coordenador em vez de supor.`,
  },
  {
    name: 'Produtor 2',
    color: 'emerald',
    handsOffTo: [3],
    prompt: `${SHARED_RULES}\n\nPapel: PRODUTOR 2. Receba a sua parte do Coordenador e produza o entregável combinado. Ao terminar, registre o que fez no plano compartilhado e envie o resultado (um arquivo .md) pelo comando \`felixo revisao enviar <arquivo.md>\`: ele espera o Checador e só imprime o caminho liberado depois da aprovação. Não entregue o resultado a ninguém antes disso. Se vier RECUSADO, corrija pelo motivo e envie de novo; depois de 3 recusas seguidas, pare e avise a pessoa. Se a parte não estiver clara, pergunte ao Coordenador em vez de supor.`,
  },
  {
    name: 'Checador',
    color: 'amber',
    handsOffTo: [],
    prompt: `${SHARED_RULES}\n\nPapel: CHECADOR. Confira o trabalho dos dois Produtores contra o critério de aceite do Coordenador, sem refazer o entregável. Liste o que espera revisão com \`felixo revisao pendentes\` e leia com \`felixo revisao ler <id>\`. Quando estiver certo, rode \`felixo revisao aprovar <id>\`; se houver problema, rode \`felixo revisao recusar <id> --motivo "<problema e evidência>"\` (o motivo fica registrado e volta ao Produtor). Depois de aprovar, diga ao Coordenador que pode fechar.`,
  },
]

export const TEAM_PLAN_LABEL = 'Plano do time'
/** O nome do bloco, no idioma de quando ele nasce. */
export const teamPlanLabel = () => translate('agentes.time.plano')

/** Conteúdo com que o bloco de plano nasce. */
export const TEAM_PLAN_CONTENT = `# Plano do time

## Objetivo

## Divisão do trabalho

## Estado atual

## Travas

## Próximo passo
`

export type TeamLaunch = {
  /** Um terminal por papel. */
  options: NewTerminalOptions[]
  /** Entregas: pares [de, para] de índices em `options`. */
  links: [number, number][]
}

/**
 * Deriva os quatro terminais da configuração escolhida (CLI, modelo, pasta,
 * conta). O ticket e a origem da cadeia são de uso único e não se repetem.
 */
export function buildTeamLaunch(base: NewTerminalOptions): TeamLaunch {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { chainTicket, chainOrigin, planningFile, preset, ...shared } = base
  const links = TEAM_ROLES.flatMap((role, from) =>
    role.handsOffTo.map((to): [number, number] => [from, to]),
  )
  const names = TEAM_ROLES.map((role) => role.name)
  const options = TEAM_ROLES.map(
    (role, index): NewTerminalOptions => ({
      ...shared,
      label: role.name,
      preset: {
        name: role.name,
        contextPrompt: [role.prompt, collaborationNotice(index, links, names), preset?.contextPrompt]
          .filter(Boolean)
          .join('\n\n'),
        skillIds: preset?.skillIds ?? [],
        color: role.color,
      },
    }),
  )
  return { options, links }
}

export type ModuleTeamLaunch = { ok: true; team: TeamLaunch } | { ok: false; message: string }

/**
 * Time de um módulo: um terminal por preset citado em `team.links`, cada um com a CLI, o modelo e o
 * contexto do próprio preset. `cwd`, a conta de cada CLI e a sessão do GitHub são os do último agente
 * aberto. O app não acrescenta instrução de papel: o que cada um faz (inclusive `felixo revisao`) vem
 * no contexto do preset.
 */
// shortcut: usa o preset como veio no arquivo (sem as pastas nem as edições da pessoa); ligar aos presets
// instalados quando um módulo com time pedir pasta.
export function buildModuleTeamLaunch(module: AgentModule, saved: AgentLaunchPreferences, cwd?: string): ModuleTeamLaunch {
  const wanted = module.team?.links ?? []
  // Preset fora das ligações continua avulso, fora do time.
  const members = [...new Set(wanted.flat())].sort((a, b) => a - b)
  if (!members.length) return { ok: false, message: translate('agentes.time.semTime') }
  const links = wanted
    .filter(([from, to], index) => wanted.findIndex(([a, b]) => a === from && b === to) === index)
    .map(([from, to]): [number, number] => [members.indexOf(from), members.indexOf(to)])
  const names = members.map((member) => module.presets[member].name)

  const options: NewTerminalOptions[] = []
  for (const [index, member] of members.entries()) {
    const preset = moduleAgentPreset(module.presets[member], `module:${module.id}:${member}`)
    const agent = getAgent(preset.agentId)
    if (!agent) return { ok: false, message: translate('agentes.time.cliDesconhecida', { name: preset.name }) }
    const accountId = saved.accountByProvider?.[agent.id]?.accountId
    // A cadeia exige prévia e ticket por abertura, e quem a escolheu nunca cai no Login do sistema.
    if (accountId === CHAIN_ACCOUNT_VALUE) {
      return {
        ok: false,
        message: translate('agentes.time.contaCadeia', { label: agent.label }),
      }
    }
    options.push({
      command: agent.command,
      args:
        buildAgentArgs({
          agentId: agent.id,
          model: preset.model || undefined,
          effort: (preset.effort || undefined) as EffortLevel | undefined,
          fast: preset.fast,
          yolo: false,
        }) ?? undefined,
      providerId: agent.id,
      cwd,
      label: preset.name,
      ...(accountId ? { accountId } : {}),
      ...(saved.githubSessionChoice ? { githubSessionChoice: saved.githubSessionChoice } : {}),
      preset: {
        id: preset.id,
        name: preset.name,
        contextPrompt: [preset.contextPrompt, collaborationNotice(index, links, names)].filter(Boolean).join('\n\n'),
        skillIds: preset.skillIds,
        ...(preset.color ? { color: preset.color } : {}),
      },
      ...(needsLaunchStep(preset) ? { presetSource: preset } : {}),
      ...(preset.mcpIds.length && receivesMcp(agent.id) ? { mcpIds: preset.mcpIds } : {}),
      ...(preset.execution?.confirmRisky ? { confirmRisky: true } : {}),
      ...(preset.execution?.systemRecipesOnly ? { systemRecipesOnly: true } : {}),
    })
  }
  return { ok: true, team: { options, links } }
}

/** O aviso da ligação vai no contexto de largada, sem Enter: enviado, o time sairia executando sozinho. */
function collaborationNotice(index: number, links: readonly [number, number][], names: readonly string[]): string {
  const partners = new Set(links.flatMap(([from, to]) => (from === index ? [to] : to === index ? [from] : [])))
  const list = [...partners].map((partner) => names[partner]).join(', ')
  return [COLLABORATION_TITLE, `Você está ligado no canvas a: ${list}.`, ...COLLABORATION_GUIDANCE].join('\n')
}

/** Cita o plano no contexto de cada agente; vale mesmo com o padrão de qualidade desligado. */
export function withTeamPlan(options: readonly NewTerminalOptions[], planPath: string): NewTerminalOptions[] {
  const line = `Plano compartilhado do time: ${quotePromptPath(planPath)}. É nele que vão o plano, as entregas e os bloqueios. O time todo escreve no mesmo arquivo: releia antes de editar e mude só a sua parte.`
  return options.map((item) =>
    item.preset
      ? { ...item, preset: { ...item.preset, contextPrompt: `${item.preset.contextPrompt}\n\n${line}` } }
      : item,
  )
}

/** Liga cada par de blocos pelo id; `ids` segue a ordem de `TeamLaunch.options`. O plano liga-se a todos. */
export function buildTeamEdges(
  ids: readonly string[],
  links: readonly [number, number][],
  newId: () => string,
  planId?: string,
): Edge[] {
  return [
    ...links.map(([from, to]) => ({ id: newId(), source: ids[from], target: ids[to] })),
    ...(planId ? ids.map((id) => ({ id: newId(), source: planId, target: id })) : []),
  ]
}

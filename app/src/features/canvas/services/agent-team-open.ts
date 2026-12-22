import type { Edge } from '@xyflow/react'
import { buildTeamEdges, TEAM_PLAN_CONTENT, type TeamLaunch, withTeamPlan } from './agent-team-template'
import { writeCanvasFile } from './canvas-file-create'
import type { NewTerminalOptions } from './new-terminal-options'

type TeamCanvas = {
  /** Devolve os ids na ordem das opções; menos ids = a abertura foi cancelada. */
  addTerminals: (options: NewTerminalOptions[]) => Promise<string[]>
  addPlanBlock: (id: string, fileName: string) => void
  addEdges: (edges: Edge[]) => void
}

/** Abre o time: os quatro terminais, o bloco de plano e as ligações entre eles. */
export async function openAgentTeam(team: TeamLaunch, canvas: TeamCanvas): Promise<void> {
  const newId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
  // O caminho vai no contexto antes de os agentes subirem; o arquivo só é gravado depois
  // que o time abriu, para uma abertura cancelada não deixar .md solto.
  const fileName = `plano-do-time-${Date.now()}.md`
  const resolved = await window.felixo?.canvasFiles?.resolve({ name: fileName }).catch(() => undefined)
  const planPath = resolved?.ok ? resolved.path : undefined
  const ids = await canvas.addTerminals(planPath ? withTeamPlan(team.options, planPath) : team.options)
  if (ids.length !== team.options.length) return

  const planId = planPath && (await writeCanvasFile(fileName, TEAM_PLAN_CONTENT)) ? `file-${newId()}` : undefined
  if (planId) canvas.addPlanBlock(planId, fileName)
  canvas.addEdges(buildTeamEdges(ids, team.links, () => `edge-${newId()}`, planId))
}

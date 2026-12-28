import type { useWorkflowRecovery } from '../canvas/hooks/useWorkflowRecovery'
import { translate } from '../i18n/i18n-store'
import type { Linha } from './linhas'

export type Retomada = Pick<ReturnType<typeof useWorkflowRecovery>, 'interrupted' | 'unlinked' | 'run' | 'automatic'>

/** O aviso "Workflow interrompido" do canvas, em linhas: quem ficou no meio do trabalho e o que digitar. */
export function linhasDaRetomada({ interrupted, unlinked, run, automatic }: Retomada): Linha[] {
  const nomes = (lista: Retomada['interrupted']) => lista.map((agente) => agente.label).join(', ')
  const linhas: Linha[] = []
  if (run) {
    const n = run.order.length
    const enviados = run.order.filter((id) => run.entries[id].phase === 'sent' || run.entries[id].phase === 'done').length
    const titulo = translate(automatic ? 'blocos.retomada.atualizado' : 'blocos.retomada.retomando')
    const andamento = translate(n === 1 ? 'blocos.retomada.enviados.um' : 'blocos.retomada.enviados.varios', {
      enviados, n, nomes: nomes(interrupted.filter((agente) => run.order.includes(agente.id))),
    })
    linhas.push({ texto: `${titulo}. ${andamento}`, tom: 'fraco' })
  } else if (interrupted.length > 0) {
    linhas.push({ texto: translate('texto.retomada.interrompidos', { nomes: nomes(interrupted) }), tom: 'aviso' })
  }
  if (unlinked.length > 0) linhas.push({ texto: translate('texto.retomada.semConversa', { nomes: nomes(unlinked) }), tom: 'aviso' })
  return linhas
}

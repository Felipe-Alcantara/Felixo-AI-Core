// Terminais que continuaram vivos no serviço de terminais enquanto o app esteve
// fora (atualização, travamento). Para o canvas, um bloco desses veio do disco,
// mas já tem processo: não é segurado por retomada nenhuma, e o `ensure()` só
// reanexa. Sem o serviço em jogo, o preload não expõe `survivors` e a captura
// segue síncrona, como sempre foi.
import { ptySessionIdForNode } from '../terminal/pty-session-id'
import type { RestoredTerminalsCapture, TerminalRunRegistry } from './terminal-run-registry'

export function captureRestoredTerminals(
  registry: TerminalRunRegistry,
  agentTerminalIds: string[],
  apply: (capture: RestoredTerminalsCapture) => void,
): void {
  const survivors = window.felixo?.pty?.survivors
  if (!survivors) {
    apply(registry.captureRestored(agentTerminalIds))
    return
  }
  void survivors()
    .catch(() => null)
    .then((result) => {
      const alive = new Set(result?.sessionIds ?? [])
      // Primeiro como vindos do disco (o Reiniciar segue o plano de retomada),
      // depois como já iniciados, para nenhum ficar "aguardando escolha".
      registry.captureRestored(agentTerminalIds)
      for (const id of agentTerminalIds) {
        if (alive.has(ptySessionIdForNode(id))) registry.markStarted(id)
      }
      apply(registry.captureRestored(agentTerminalIds))
    })
}

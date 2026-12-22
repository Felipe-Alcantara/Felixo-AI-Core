import { Terminal } from '@xterm/xterm'
import { subscribeLocale, translate } from '../../i18n/i18n-store'

// O leitor de tela lê estes dois textos do xterm, que vêm em inglês. Vale para todo terminal do app.
// Nos testes o xterm é de mentira e não tem `strings`.
function aplicar() {
  if (!Terminal.strings) return
  Terminal.strings.promptLabel = translate('blocos.leitor.entradaTerminal')
  Terminal.strings.tooMuchOutput = translate('blocos.leitor.saidaDemais')
}

aplicar()
subscribeLocale(aplicar)

import { Terminal } from '@xterm/xterm'

// O leitor de tela lê estes dois textos do xterm, que vêm em inglês. Vale para todo terminal do app.
// Nos testes o xterm é de mentira e não tem `strings`.
if (Terminal.strings) {
  Terminal.strings.promptLabel = 'Entrada do terminal'
  Terminal.strings.tooMuchOutput = 'Saída demais para ler em voz alta; percorra as linhas à mão'
}

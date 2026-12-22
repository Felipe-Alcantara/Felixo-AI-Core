import { auxIdDaSuperficie, destacarSuperficie, superficiesDestacadas } from '../../shared/janelas/superficies'

/** O Electron recria a página quando o <webview> muda de documento: a pessoa precisa saber antes. */
export const AVISO_DE_PAGINA_EM_JANELA =
  'Mudar a Página Web de janela recarrega a página. O histórico, a rolagem e os campos preenchidos voltam; senha digitada, texto em editor da própria página e vídeo em andamento se perdem. Continuar?'

/** Os blocos que têm janela própria (o terminal tem caminho à parte, pela gaveta). */
export const BLOCOS_COM_JANELA: ReadonlySet<string> = new Set(['note', 'file', 'webpage', 'diagram'])

/** "Abrir em janela" de fora do bloco (menu de contexto): abre, ou traz para a frente a que já existe. */
export function openBlockInWindow(nodeId: string, type: string): void {
  const surface = `node:${nodeId}`
  if (superficiesDestacadas().some((item) => item.id === surface)) {
    void window.felixo?.auxWindows?.focus(auxIdDaSuperficie(surface))
    return
  }
  if (type === 'webpage' && !window.confirm(AVISO_DE_PAGINA_EM_JANELA)) return
  destacarSuperficie(surface)
}

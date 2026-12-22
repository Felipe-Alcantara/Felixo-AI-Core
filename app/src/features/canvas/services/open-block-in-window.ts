import { translate } from '../../i18n/i18n-store'
import { auxIdDaSuperficie, destacarSuperficie, superficiesDestacadas } from '../../shared/janelas/superficies'

/** O Electron recria a página quando o <webview> muda de documento: a pessoa precisa saber antes. */
export const avisoDePaginaEmJanela = () =>
  translate('blocos.pagina.avisoJanela')

/** Os blocos que têm janela própria (o terminal tem caminho à parte, pela gaveta). */
export const BLOCOS_COM_JANELA: ReadonlySet<string> = new Set(['note', 'file', 'webpage', 'diagram'])

/** "Abrir em janela" de fora do bloco (menu de contexto): abre, ou traz para a frente a que já existe. */
export function openBlockInWindow(nodeId: string, type: string): void {
  const surface = `node:${nodeId}`
  if (superficiesDestacadas().some((item) => item.id === surface)) {
    void window.felixo?.auxWindows?.focus(auxIdDaSuperficie(surface))
    return
  }
  if (type === 'webpage' && !window.confirm(avisoDePaginaEmJanela())) return
  destacarSuperficie(surface)
}

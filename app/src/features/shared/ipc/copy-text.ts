import { translate } from '../../i18n/i18n-store'
import { areaDeTransferencia } from '../janelas/multijanela'
import { resultadoDeIpc, type IpcOutcome } from './ipc-result'

/** O que a cópia precisa do ambiente (a ponte do navegador), para poder ser testada sem DOM. */
export type AmbienteDeCopia = {
  writeText?: (text: string) => Promise<void>
}


/**
 * Copia texto e diz se copiou. Sem `navigator.clipboard` (contexto sem permissão, janela sem foco) ou com a
 * promessa rejeitada, devolve falha com a mensagem: quem chama mostra "Copiado" só no sucesso, em vez de um
 * `navigator.clipboard?.writeText(...)` que não faz nada e deixa o ✓ aparecer.
 */
export async function copiarTexto(
  text: string,
  ambiente: AmbienteDeCopia = {
    writeText: areaDeTransferencia() ? (valor) => areaDeTransferencia()!.writeText(valor) : undefined,
  },
): Promise<IpcOutcome<true>> {
  if (!ambiente.writeText) return { ok: false, message: translate('copiar.semSuporte') }
  const escrever = ambiente.writeText
  const desfecho = await resultadoDeIpc(async () => {
    await escrever(text)
    return true as const
  }, translate('copiar.falha'))
  // A mensagem do navegador ("Document is not focused") não ajuda a pessoa: fica a frase própria.
  return desfecho.ok ? desfecho : { ok: false, message: translate('copiar.falha') }
}

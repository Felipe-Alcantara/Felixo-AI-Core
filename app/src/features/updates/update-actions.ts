import { translate } from '../i18n/i18n-store'
import { resultadoDeIpc, type IpcOutcome } from '../shared/ipc/ipc-result'
import { translateResult } from '../shared/ipc/main-message'

type PonteDeAtualizacao = {
  install?: () => Promise<{ ok?: boolean; message?: string } | undefined>
  check?: () => Promise<{ ok?: boolean; message?: string } | undefined>
  download?: () => Promise<{ ok?: boolean; message?: string } | undefined>
  setAutoDownload?: (enabled: boolean) => Promise<{ ok?: boolean; message?: string } | undefined>
}

/** "Versão X pronta": se o processo principal recusa ou a IPC falha, devolve a mensagem em vez de não acontecer nada. */
export function instalarAtualizacao(ponte: PonteDeAtualizacao | undefined): Promise<IpcOutcome<unknown>> {
  return resultadoDeIpc(async () => translateResult(await ponte?.install?.()), translate('atualizacao.semInstalar'))
}

export function verificarAtualizacao(ponte: PonteDeAtualizacao | undefined): Promise<IpcOutcome<unknown>> {
  return resultadoDeIpc(async () => translateResult(await ponte?.check?.()), translate('atualizacao.semVerificar'))
}

/** "Baixar agora": só existe quando "baixar automaticamente" está desligado e há uma versão encontrada. */
export function baixarAtualizacao(ponte: PonteDeAtualizacao | undefined): Promise<IpcOutcome<unknown>> {
  return resultadoDeIpc(async () => translateResult(await ponte?.download?.()), translate('atualizacao.semBaixar'))
}

export function definirBaixarAutomaticamente(
  ponte: PonteDeAtualizacao | undefined,
  enabled: boolean,
): Promise<IpcOutcome<unknown>> {
  return resultadoDeIpc(async () => translateResult(await ponte?.setAutoDownload?.(enabled)), translate('atualizacao.semSalvar'))
}

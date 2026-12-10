import { resultadoDeIpc, type IpcOutcome } from '../shared/ipc/ipc-result'

type PonteDeAtualizacao = {
  install?: () => Promise<{ ok?: boolean; message?: string } | undefined>
  check?: () => Promise<{ ok?: boolean; message?: string } | undefined>
  download?: () => Promise<{ ok?: boolean; message?: string } | undefined>
  setAutoDownload?: (enabled: boolean) => Promise<{ ok?: boolean; message?: string } | undefined>
}

/** "Versão X pronta": se o processo principal recusa ou a IPC falha, devolve a mensagem em vez de não acontecer nada. */
export function instalarAtualizacao(ponte: PonteDeAtualizacao | undefined): Promise<IpcOutcome<unknown>> {
  return resultadoDeIpc(() => ponte?.install?.(), 'Não foi possível instalar a atualização agora.')
}

export function verificarAtualizacao(ponte: PonteDeAtualizacao | undefined): Promise<IpcOutcome<unknown>> {
  return resultadoDeIpc(() => ponte?.check?.(), 'Não foi possível verificar atualizações agora.')
}

/** "Baixar agora": só existe quando "baixar automaticamente" está desligado e há uma versão encontrada. */
export function baixarAtualizacao(ponte: PonteDeAtualizacao | undefined): Promise<IpcOutcome<unknown>> {
  return resultadoDeIpc(() => ponte?.download?.(), 'Não foi possível baixar a atualização agora.')
}

export function definirBaixarAutomaticamente(
  ponte: PonteDeAtualizacao | undefined,
  enabled: boolean,
): Promise<IpcOutcome<unknown>> {
  return resultadoDeIpc(() => ponte?.setAutoDownload?.(enabled), 'Não foi possível salvar a escolha de baixar atualizações.')
}

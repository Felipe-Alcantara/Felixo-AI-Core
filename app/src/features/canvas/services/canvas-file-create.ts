import { translate } from '../../i18n/i18n-store'
import { clearPersistenceFailure, describeFailure, reportPersistenceFailure } from './canvas-persistence-status'

/**
 * Grava o .md de um bloco de arquivo, para agentes e o observador o verem. Sem
 * o arquivo o bloco apontaria para um .md que não existe: quem chama só cria o
 * bloco com `true`, e a falha aparece na barra de status.
 */
export async function writeCanvasFile(fileName: string, content: string): Promise<boolean> {
  if (!window.felixo?.canvasFiles) return true
  const failureKey = `file:create:${fileName}`
  let created: { ok?: boolean; message?: string } | undefined
  try {
    created = await window.felixo.canvasFiles.write({ name: fileName, content })
  } catch (error) {
    created = { ok: false, message: describeFailure(error, '') }
  }
  if (!created?.ok) {
    reportPersistenceFailure(
      failureKey,
      `${translate('blocos.arquivoBloco.falhaCriar')}${created?.message ? `: ${created.message}` : '.'}`,
    )
    return false
  }
  clearPersistenceFailure(failureKey)
  return true
}

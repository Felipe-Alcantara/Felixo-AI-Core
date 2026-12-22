// Só tipos e a mensagem: os leitores e o ELK ficam no worker, fora do pacote principal.
import { DEFAULT_LOCALE, getLocale, translate } from '../../i18n/i18n-store'
import { falha, type Resposta } from './resposta'

export const LIMITE_DE_LETRAS = 200_000
const PRAZO_MS = 20_000
/** Sem pedido por este tempo, o worker sai e devolve a memória do ELK. */
const OCIOSO_MS = 60_000

let worker: Worker | undefined
let descanso: ReturnType<typeof setTimeout> | undefined
/** Um por vez: assim o prazo conta só o próprio desenho, e um texto que trava não derruba os outros. */
let fila: Promise<unknown> = Promise.resolve()

/**
 * Lê e posiciona um diagrama fora da tela. Nunca rejeita: todo problema volta em `erros`.
 * `null` quando o pedido foi cancelado antes da vez dele.
 */
export function desenhar(texto: string, arquivo: string | undefined, sinal: AbortSignal): Promise<Resposta | null> {
  if (texto.length > LIMITE_DE_LETRAS)
    return Promise.resolve(
      falha(translate('blocos.diagrama.grandeDemais', { n: texto.length.toLocaleString(getLocale()), limite: LIMITE_DE_LETRAS.toLocaleString(getLocale()) })),
    )
  const vez = fila.then(() => (sinal.aborted ? null : executar(texto, arquivo)))
  fila = vez
  return vez
}

const semWorker = (): Resposta => ({ ...falha(translate('blocos.diagrama.naoDesenhou')), desenho: null, passageira: true })

function executar(texto: string, arquivo?: string): Promise<Resposta> {
  clearTimeout(descanso)
  return new Promise((resolver) => {
    let atual: Worker
    const terminar = (resposta: Resposta, soltar: boolean) => {
      clearTimeout(prazo)
      if (soltar) encerrar()
      else descanso = setTimeout(encerrar, OCIOSO_MS)
      resolver(resposta)
    }
    const prazo = setTimeout(
      () => terminar(falha(translate('blocos.diagrama.demorou')), true),
      PRAZO_MS,
    )
    try {
      atual = worker ??= new Worker(new URL('./diagrama.worker.ts', import.meta.url), { type: 'module' })
      atual.onmessage = ({ data }: MessageEvent<Resposta>) => terminar(data, false)
      atual.onerror = () => terminar(semWorker(), true)
      // O worker tem o próprio módulo de idioma: sem isto os erros sairiam sempre em pt-BR.
      atual.postMessage({ texto, arquivo, ...(getLocale() !== DEFAULT_LOCALE && { idioma: getLocale() }) })
    } catch {
      terminar(semWorker(), true)
    }
  })
}

function encerrar() {
  worker?.terminate()
  worker = undefined
}

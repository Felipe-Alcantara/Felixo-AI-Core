import { processar } from './processar'

self.onmessage = async ({ data }: MessageEvent<{ texto: string; arquivo?: string }>) => {
  self.postMessage(await processar(data.texto, data.arquivo))
}

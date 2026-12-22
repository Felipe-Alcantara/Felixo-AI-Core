import { DEFAULT_LOCALE, setLocale, type AppLocale } from '../../i18n/i18n-store'
import { processar } from './processar'

self.onmessage = async ({ data }: MessageEvent<{ texto: string; arquivo?: string; idioma?: AppLocale }>) => {
  setLocale(data.idioma ?? DEFAULT_LOCALE)
  self.postMessage(await processar(data.texto, data.arquivo))
}

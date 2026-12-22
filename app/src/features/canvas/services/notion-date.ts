import { getLocale } from '../../i18n/i18n-store'

/** Prazo da tarefa no idioma escolhido; texto que não é data volta como veio. */
export function formatShortDate(value: string): string {
  // Só o dia é um dia local: `new Date` o leria como meia-noite UTC e, no Brasil, mostraria a véspera.
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString(getLocale(), getLocale() === 'en' ? { month: 'short', day: 'numeric', year: 'numeric' } : undefined)
}

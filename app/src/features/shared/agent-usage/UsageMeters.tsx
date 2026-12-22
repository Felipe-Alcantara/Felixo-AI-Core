import type { UsageMeter } from './usage-view'

/** Barra cheia = sobra tudo, como uma bateria. */
export function UsageMeters({ meters, faded = false }: { meters: UsageMeter[]; faded?: boolean }) {
  if (meters.length === 0) return null
  return (
    <ul className="felixo-usage-meters mt-2.5" data-faded={faded || undefined}>
      {meters.map((meter) => (
        <li key={meter.key} className="min-w-0" data-tone={meter.tone}>
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="min-w-0 text-zinc-400">{meter.name}</span>
            <span className="shrink-0 font-semibold text-zinc-100 tabular-nums">{meter.text}</span>
          </div>
          <div className="felixo-usage-meter mt-1.5" aria-hidden="true">
            {meter.left !== null && <span style={{ width: `${meter.left}%` }} />}
          </div>
          {meter.when && <p className="mt-1 text-[11px] text-zinc-500">{meter.when}</p>}
        </li>
      ))}
    </ul>
  )
}

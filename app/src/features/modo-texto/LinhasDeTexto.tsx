import type { Linha } from './linhas'

const COR: Record<NonNullable<Linha['tom']>, string> = {
  titulo: 'font-bold text-(--f-core-white)',
  fraco: 'text-zinc-400',
  aviso: 'text-(--color-warning)',
}

export function Linhas({ linhas }: { linhas: readonly Linha[] }) {
  return linhas.map((linha, indice) => (
    <div key={indice} className={linha.tom ? COR[linha.tom] : undefined}>
      {linha.texto || '\u00a0'}
    </div>
  ))
}

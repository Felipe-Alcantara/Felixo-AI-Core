import { useI18n } from '../../../i18n/useI18n'
import { useRef } from 'react'
import { CircleCheck, TriangleAlert } from 'lucide-react'
import type { ErroNaTela } from '../../diagrama/dizer'

type DiagramaEditorProps = {
  texto: string
  erros: ErroNaTela[]
  /** O arquivo ligado não pôde ser lido: escrever por cima dele apagaria o que não se viu. */
  somenteLeitura: boolean
  aoEscrever: (texto: string) => void
}

const ALTURA_DA_LINHA = 20

/** O texto do diagrama, com as linhas numeradas e cada erro levando à linha dele. */
export function DiagramaEditor({ texto, erros, somenteLeitura, aoEscrever }: DiagramaEditorProps) {
  const { t } = useI18n()
  const area = useRef<HTMLTextAreaElement>(null)
  const numeros = useRef<HTMLDivElement>(null)
  const linhas = texto.split('\n')
  const comErro = new Set(erros.map((erro) => erro.linha))

  const irPara = (linha: number) => {
    const el = area.current
    if (!el || linha < 1) return
    const inicio = linhas.slice(0, linha - 1).join('\n').length + (linha > 1 ? 1 : 0)
    el.focus()
    el.setSelectionRange(inicio, inicio + (linhas[linha - 1]?.length ?? 0))
    el.scrollTop = (linha - 4) * ALTURA_DA_LINHA
  }

  return (
    <div className="nodrag nowheel nopan flex min-h-0 min-w-0 flex-1 flex-col bg-(--f-core-graphite)">
      <div className="flex min-h-0 flex-1 font-mono text-xs leading-5">
        <div ref={numeros} aria-hidden className="shrink-0 overflow-hidden pt-2 pb-8 text-right text-(--f-core-muted) select-none">
          {linhas.map((_, i) => (
            <div
              key={i}
              className={`min-w-9 pr-2 pl-2 ${comErro.has(i + 1) ? 'bg-[color-mix(in_srgb,var(--color-error)_20%,transparent)] font-semibold text-theme-error' : ''}`}
            >
              {i + 1}
            </div>
          ))}
        </div>
        <textarea
          ref={area}
          value={texto}
          readOnly={somenteLeitura}
          wrap="off"
          spellCheck={false}
          autoCapitalize="off"
          aria-label={t('blocos.diagrama.textoRotulo')}
          aria-invalid={erros.length > 0}
          className="min-w-0 flex-1 resize-none overflow-auto bg-transparent pt-2 pr-3 pb-2 pl-1 whitespace-pre text-(--f-core-white-soft) outline-hidden [font-variant-ligatures:none]"
          onScroll={(event) => {
            if (numeros.current) numeros.current.scrollTop = event.currentTarget.scrollTop
          }}
          onChange={(event) => aoEscrever(event.target.value)}
        />
      </div>
      <div role="status" className="max-h-[40%] shrink-0 overflow-auto border-t border-white/10 text-[11px]">
        {erros.length === 0 ? (
          <p className="flex items-center gap-1.5 px-2.5 py-1.5 text-(--f-core-secondary)">
            <CircleCheck size={12} className="shrink-0 text-(--color-success)" aria-hidden />
            {t('blocos.diagrama.tudoCerto')}
          </p>
        ) : (
          <ul>
            {erros.map((erro, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => irPara(erro.linha)}
                  title={erro.linha ? t('blocos.diagrama.irLinha') : undefined}
                  className="felixo-btn-flat flex w-full items-start gap-1.5 bg-[color-mix(in_srgb,var(--color-error)_12%,transparent)] px-2.5 py-1.5 text-left text-theme-error hover:bg-[color-mix(in_srgb,var(--color-error)_20%,transparent)]"
                >
                  <TriangleAlert size={12} className="mt-0.5 shrink-0" aria-hidden />
                  <span>
                    {erro.linha > 0 && <strong>{t('blocos.diagrama.linha', { n: erro.linha })}. </strong>}
                    {erro.mensagem}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

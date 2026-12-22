import { useId, useLayoutEffect, useRef } from 'react'
import { preferredLocale } from './first-run-language'
import type { AppLocale } from './i18n-store'

// Os dois idiomas aparecem juntos: ainda não se sabe qual a pessoa lê, então isto não vem do catálogo.
const PERGUNTA = { 'pt-BR': 'Em que idioma você quer usar o app?', en: 'Which language do you want to use?' }
const DEPOIS = {
  'pt-BR': 'Dá para trocar depois em Configurações → Geral.',
  en: 'You can change it later in Settings → General.',
}
const BOTOES: readonly { locale: AppLocale; nome: string }[] = [
  { locale: 'pt-BR', nome: 'Português (Brasil)' },
  { locale: 'en', nome: 'English' },
]
const FECHAR = 'Fechar e manter em português / Close and keep Portuguese'

/** `<dialog>` modal, como as confirmações do app: o navegador prende o foco e deixa o resto inerte. */
export function LanguageQuestion({ onChoose }: { onChoose: (locale: AppLocale) => void }) {
  const id = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const focoRef = useRef<HTMLButtonElement>(null)
  const preferido = preferredLocale(typeof navigator === 'undefined' ? null : navigator.language)

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    dialog?.showModal()
    focoRef.current?.focus()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-labelledby={`${id}-pergunta`}
      aria-describedby={`${id}-depois`}
      data-felixo-language-question
      // Esc ou fechar: fica em português e não pergunta de novo.
      onCancel={(event) => {
        event.preventDefault()
        onChoose('pt-BR')
      }}
      className="felixo-anim-sequential-panel felixo-flyout m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg bg-zinc-800 p-6 text-center text-zinc-100 shadow-2xl ring-1 ring-white/10 backdrop:bg-black/60"
    >
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => onChoose('pt-BR')}
          aria-label={FECHAR}
          title={FECHAR}
          className="felixo-btn rounded-sm px-2 py-1 text-sm text-zinc-400 hover:bg-white/5"
        >
          ×
        </button>
      </div>
      <h1 id={`${id}-pergunta`} className="text-base font-semibold">
        <span lang="pt-BR" className="block">{PERGUNTA['pt-BR']}</span>
        <span lang="en" className="mt-1 block text-zinc-300">{PERGUNTA.en}</span>
      </h1>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {BOTOES.map(({ locale, nome }) => (
          <button
            key={locale}
            ref={locale === preferido ? focoRef : undefined}
            type="button"
            lang={locale}
            onClick={() => onChoose(locale)}
            className="felixo-btn rounded-lg border border-white/15 px-4 py-4 text-base font-medium hover:bg-white/10"
          >
            {nome}
          </button>
        ))}
      </div>
      <p id={`${id}-depois`} className="mt-4 text-[11px] leading-relaxed text-zinc-400">
        <span lang="pt-BR" className="block">{DEPOIS['pt-BR']}</span>
        <span lang="en" className="block">{DEPOIS.en}</span>
      </p>
    </dialog>
  )
}

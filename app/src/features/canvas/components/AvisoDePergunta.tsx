import { useI18n } from '../../i18n/useI18n'
import { useEffect, useState } from 'react'
import { MessageCircleQuestion } from 'lucide-react'
import type { CanvasAgentQuestion } from '../types'
import { mesmaPasta } from '../services/same-folder'

/**
 * A pergunta de um agente é respondida na janela principal. Quem está com o
 * terminal numa janela própria precisa saber: o aviso aparece quando a pergunta
 * veio da pasta deste terminal (o pedido só diz a pasta, não o terminal).
 */
export function AvisoDePergunta({ cwd }: { cwd?: string }) {
  const { t } = useI18n()
  const [perguntas, setPerguntas] = useState<CanvasAgentQuestion[]>([])

  useEffect(() => {
    let vivo = true
    void window.felixo?.canvas
      ?.listQuestions?.()
      .then((result) => {
        if (vivo && result?.ok) setPerguntas(result.requests ?? [])
      })
      // Sem a lista o aviso só não aparece agora; o evento traz a próxima.
      .catch(() => {})
    const parar = window.felixo?.canvas?.onQuestions?.((data) => setPerguntas(data.requests ?? []))
    return () => {
      vivo = false
      parar?.()
    }
  }, [])

  if (!perguntas.some((item) => item.estado === 'pendente' && mesmaPasta(item.origem, cwd))) return null

  return (
    <div role="status" className="flex shrink-0 items-center gap-2 border-b border-white/10 bg-amber-500/15 px-2 py-1 text-xs text-amber-200">
      <MessageCircleQuestion size={13} aria-hidden />
      <span className="min-w-0 flex-1">{t('blocos.pergunta.aviso')}</span>
      <button type="button" onClick={() => void window.felixo?.auxWindows?.showMain()} className="felixo-btn rounded-sm px-2 py-0.5 text-xs underline hover:bg-white/10">
        {t('blocos.pergunta.responder')}
      </button>
    </div>
  )
}

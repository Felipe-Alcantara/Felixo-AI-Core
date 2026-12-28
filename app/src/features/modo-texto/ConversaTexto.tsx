import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useTerminalReading } from '../canvas/hooks/useTerminalReading'
import { readingProfileFor } from '../canvas/terminal/reading/reading-profiles'
import type { SessionActivity } from '../canvas/terminal/terminal-session-api'
import { useTerminalSessions } from '../canvas/terminal/terminal-session-context'
import { useI18n } from '../i18n/useI18n'
import { caudaDaConversa } from './linhas'

const MAX_LINHAS = 600
const INTERVALO_MS = 1000
/** Distância do fim, em px, que ainda conta como "estava no fim". */
const PERTO_DO_FIM_PX = 24

type Props = {
  id: string
  cabecalho: string
  providerId?: string
  comando?: string
  atividade?: SessionActivity
  /** A caixa que rola, para o PageUp/PageDown da linha de comando. */
  caixaRef: RefObject<HTMLDivElement | null>
  /** Ao entrar e ao sair: o que a pessoa viu aqui deixa de ser novidade. */
  aoVer: (id: string) => void
}

/**
 * A conversa do agente em texto; quem escreve nela é a linha de comando. É a Leitura do canvas. O Claude em tela
 * cheia só deixa a tela no xterm, então a conversa dele vem do arquivo da sessão, relido quando o estado muda.
 */
export function ConversaTexto({ id, cabecalho, providerId, comando, atividade, caixaRef, aoVer }: Props) {
  const { t } = useI18n()
  const store = useTerminalSessions()
  const leitura = useTerminalReading(id, readingProfileFor(providerId, comando), {
    enabled: true, throttleMs: INTERVALO_MS, maxLines: MAX_LINHAS,
  })
  const [lida, setLida] = useState<{ texto: string; doArquivo: boolean } | null>(null)
  const noFim = useRef(true)

  useEffect(() => {
    aoVer(id)
    return () => aoVer(id)
  }, [aoVer, id])

  useEffect(() => {
    let ativo = true
    store.getHandoffTranscript(id).then(
      ({ text, fromSessionFile }) => {
        if (ativo) setLida({ texto: caudaDaConversa(text), doArquivo: fromSessionFile === true })
      },
      () => undefined,
    )
    return () => {
      ativo = false
    }
  }, [atividade, id, store])

  // Quem rolou para cima para ler não perde o lugar a cada resposta.
  useLayoutEffect(() => {
    const caixa = caixaRef.current
    if (caixa && noFim.current) caixa.scrollTo({ top: caixa.scrollHeight })
  }, [caixaRef, leitura, lida])

  const doArquivo = lida?.doArquivo === true
  // Com a conversa do arquivo, a tela só acrescenta enquanto ele trabalha ou pergunta.
  const falas = doArquivo && atividade === 'idle' ? [] : (leitura?.turns ?? [])
  const texto = doArquivo || !leitura ? lida?.texto : undefined

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <p className="shrink-0 px-3 py-1 text-zinc-400">{cabecalho}</p>
      <div
        ref={caixaRef}
        onScroll={({ currentTarget: caixa }) => {
          noFim.current = caixa.scrollHeight - caixa.scrollTop - caixa.clientHeight <= PERTO_DO_FIM_PX
        }}
        className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words px-3"
        data-modo-texto-conversa={id}
      >
        {texto && <div>{texto}</div>}
        {doArquivo && falas.length > 0 && <p className="mt-3 text-zinc-400">{t('texto.conversa.tela')}</p>}
        {falas.map((fala, indice) => (
          <section key={indice} className="mt-2">
            <p className="font-bold text-(--f-core-white)">{t(`agentes.leitura.papel.${fala.role}`)}</p>
            <div>{fala.text}</div>
          </section>
        ))}
        {!texto && falas.length === 0 && <p className="text-zinc-400">{t('agentes.leitura.nada')}</p>}
        {atividade === 'waiting_approval' && <p className="mt-2 text-(--color-warning)">{t('texto.conversa.responda')}</p>}
      </div>
    </div>
  )
}

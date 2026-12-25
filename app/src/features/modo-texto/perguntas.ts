import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { confirmou, escolherOpcao } from './comandos'
import { translate } from '../i18n/i18n-store'

export type Opcao = { valor: string; rotulo: string; detalhe?: string }

export type Pergunta =
  | { tipo: 'confirmar'; titulo: string }
  | { tipo: 'texto'; titulo: string }
  | { tipo: 'escolher'; titulo: string; opcoes: readonly Opcao[] }

export type Perguntas = {
  /** `true` só com um "sim" escrito. */
  confirmar: (titulo: string) => Promise<boolean>
  /** O texto digitado (pode ser vazio); `null` = cancelou. */
  texto: (titulo: string) => Promise<string | null>
  /** O valor escolhido; `null` = cancelou. */
  escolher: (titulo: string, opcoes: readonly Opcao[]) => Promise<string | null>
}

/** Uma pergunta por vez, respondida na mesma linha de comando. Pergunta nova cancela a anterior. */
export function usePerguntas() {
  const [atual, setAtual] = useState<Pergunta | null>(null)
  /** Por que a última resposta não serviu; a pergunta continua aberta. */
  const [aviso, setAviso] = useState<string | null>(null)
  const pendente = useRef<{ pergunta: Pergunta; resolver: (resposta: string | null) => void } | null>(null)

  const encerrar = useCallback((resposta: string | null) => {
    const anterior = pendente.current
    pendente.current = null
    setAtual(null)
    setAviso(null)
    anterior?.resolver(resposta)
  }, [])

  // Sair do modo com uma pergunta aberta é cancelar.
  useEffect(() => () => encerrar(null), [encerrar])

  const fazer = useCallback((pergunta: Pergunta) => {
    encerrar(null)
    return new Promise<string | null>((resolver) => {
      pendente.current = { pergunta, resolver }
      setAtual(pergunta)
    })
  }, [encerrar])

  const perguntas = useMemo<Perguntas>(() => ({
    confirmar: async (titulo) => confirmou((await fazer({ tipo: 'confirmar', titulo })) ?? ''),
    texto: (titulo) => fazer({ tipo: 'texto', titulo }),
    escolher: (titulo, opcoes) => fazer({ tipo: 'escolher', titulo, opcoes }),
  }), [fazer])

  const responder = useCallback((linha: string) => {
    const pergunta = pendente.current?.pergunta
    if (!pergunta) return
    if (pergunta.tipo !== 'escolher') {
      encerrar(linha.trim())
      return
    }
    const indice = escolherOpcao(linha, pergunta.opcoes.map((opcao) => opcao.rotulo), pergunta.opcoes.map((opcao) => opcao.valor))
    if (indice === null) setAviso(translate('texto.pergunta.opcaoInvalida', { total: pergunta.opcoes.length }))
    else encerrar(pergunta.opcoes[indice].valor)
  }, [encerrar])

  const cancelar = useCallback(() => encerrar(null), [encerrar])
  return { atual, aviso, perguntas, responder, cancelar }
}

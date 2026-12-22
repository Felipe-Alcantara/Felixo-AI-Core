import { useI18n } from '../../i18n/useI18n'
import { useEffect, useState } from 'react'
import { desenhar } from '../diagrama/desenhar'
import type { Erro } from '../diagrama/modelo'
import type { Desenho } from '../diagrama/resposta'

type Estado = {
  /** O texto a que `erros` se refere; diferente do atual enquanto o desenho novo não chega. */
  texto: string | null
  /** Os `erros` saem no idioma do pedido: trocar o idioma desenha de novo. */
  idioma?: string
  /** O último desenho certo: continua na tela enquanto o texto tem erro. */
  desenho: Desenho | null
  erros: Erro[]
}

/**
 * O canvas desmonta o bloco que sai da tela; sem isto, voltar a ele recalcularia tudo e um texto com erro
 * perderia o último desenho certo.
 * shortcut: guarda um desenho por bloco até fechar o app; limpar ao apagar o bloco se passar de centenas.
 */
const ultimos = new Map<string, Estado>()

/** Espera entre a última tecla e o desenho novo. */
const ESPERA_MS = 250

export function useDiagrama(id: string, texto: string, arquivo?: string): Estado {
  const { locale } = useI18n()
  const [estado, setEstado] = useState<Estado>(() => ultimos.get(id) ?? { texto: null, desenho: null, erros: [] })

  useEffect(() => {
    const anterior = ultimos.get(id)
    if ((anterior?.texto === texto && anterior.idioma === locale) || !texto.trim()) return
    const cancelar = new AbortController()
    const espera = setTimeout(
      () =>
        void desenhar(texto, arquivo, cancelar.signal).then((resposta) => {
          if (!resposta || cancelar.signal.aborted) return
          const novo = { texto, idioma: locale, erros: resposta.erros, desenho: resposta.desenho ?? ultimos.get(id)?.desenho ?? null }
          // Uma falha do worker não gruda no texto: remontar o bloco tenta de novo.
          if (resposta.desenho || !resposta.passageira) ultimos.set(id, novo)
          setEstado(novo)
        }),
      anterior ? ESPERA_MS : 0,
    )
    return () => {
      clearTimeout(espera)
      cancelar.abort()
    }
  }, [id, texto, arquivo, locale])

  return estado
}

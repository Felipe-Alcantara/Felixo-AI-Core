import { useEffect, useState } from 'react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'

export type Context7UsoDados = {
  instalado: boolean
  temChave: boolean
  usadas: number
  inclusas: number
  renovaEm: string
  gratis: boolean
}

/** Acima disto a cota do mês está no fim e a linha vira aviso. */
const PERTO_DO_FIM = 0.8
const PAINEL = 'https://context7.com/dashboard'
const FALHA = 'Não foi possível consultar o uso do Context7.'

/** Quanto da cota do mês o Context7 já gastou, na linha do MCP e no fim da instalação. */
export function Context7Uso() {
  const [uso, setUso] = useState<({ ok: boolean; message?: string } & Partial<Context7UsoDados>) | null>(null)

  useEffect(() => {
    let vivo = true
    window.felixo?.mcp?.context7Uso?.().then(
      (resultado) => {
        if (vivo) setUso(resultado)
      },
      (falha) => {
        if (vivo) setUso({ ok: false, message: mensagemDeFalha(falha, FALHA) })
      },
    )
    return () => {
      vivo = false
    }
  }, [])

  if (!uso) return null
  if (!uso.ok) return <span role="status" className="block text-xs text-(--color-warning)">{uso.message ?? FALHA}</span>
  if (!uso.instalado) return null
  if (!uso.temChave) return <span className="block text-xs text-zinc-500">Sem a chave, o app não vê quanto da cota do mês já foi usado.</span>

  const { usadas = 0, inclusas = 0, renovaEm = '', gratis } = uso
  const data = new Date(renovaEm)
  const volta = Number.isNaN(data.getTime()) ? '' : data.toLocaleDateString('pt-BR', { timeZone: 'UTC' })
  const acabou = inclusas > 0 && usadas >= inclusas
  const perto = inclusas > 0 && usadas >= inclusas * PERTO_DO_FIM
  const numero = (valor: number) => valor.toLocaleString('pt-BR')
  const texto = !inclusas
    ? `${numero(usadas)} consultas neste mês.`
    : acabou && gratis
      ? `Cota do Context7 esgotada${volta ? `; volta em ${volta}` : ''}.`
      : `${numero(usadas)} de ${numero(inclusas)} consultas neste mês${volta ? `; a contagem zera em ${volta}` : ''}.${
          perto ? (gratis ? ' A cota está acabando.' : ' O que passar disso é cobrado.') : ''
        }`

  return (
    <span role="status" className={`block text-xs ${perto ? 'text-(--color-warning)' : 'text-zinc-500'}`}>
      {texto}{' '}
      <a href={PAINEL} target="_blank" rel="noreferrer" className="underline decoration-dotted hover:text-zinc-200">
        Ver o painel
      </a>
    </span>
  )
}

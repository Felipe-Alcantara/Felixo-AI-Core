import { useEffect, useState } from 'react'

const CONECTORES = {
  'google-drive': {
    chave: 'drive',
    conectado: 'Drive já conectado no Claude',
    falta: 'O Drive ainda não aparece conectado em nenhuma conta do Claude.',
    link: 'Conectar o Drive no site do Claude',
  },
  'google-agenda': {
    chave: 'agenda',
    conectado: 'Agenda já conectada no Claude',
    falta: 'A Agenda ainda não aparece conectada em nenhuma conta do Claude.',
    link: 'Conectar a Agenda no site do Claude',
  },
} as const

/**
 * Cartões "Google Drive" e "Google Agenda" do catálogo: em quais contas do Claude o conector já
 * está ligado e o link para ligar. O app não instala um segundo Drive.
 */
export function ClaudeConector({ id }: { id: keyof typeof CONECTORES }) {
  const { chave, conectado, falta, link } = CONECTORES[id]
  const [contas, setContas] = useState<string[] | null>(null)

  useEffect(() => {
    let vivo = true
    window.felixo?.google
      ?.contasConectadas()
      .then((resultado) => {
        if (vivo && resultado.ok) setContas(resultado.contas?.[chave] ?? [])
      })
      // Sem a leitura, fica só o link: melhor que afirmar que falta conectar.
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [chave])

  return (
    <div className="mt-2 space-y-1">
      {contas !== null && (
        <p role="status" className="text-xs text-zinc-300">
          {contas.length > 0 ? `${conectado}: ${contas.join(', ')}.` : falta}
        </p>
      )}
      <a
        href="https://claude.ai/settings/connectors"
        target="_blank"
        rel="noreferrer"
        className="block text-xs text-zinc-300 underline decoration-dotted"
      >
        {link}
      </a>
    </div>
  )
}

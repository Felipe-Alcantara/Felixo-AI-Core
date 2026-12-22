import { useEffect, useState } from 'react'
import { useI18n } from '../../../i18n/useI18n'

const CONECTORES = {
  'google-drive': {
    chave: 'drive',
    conectado: 'mcp.conector.drive.conectado',
    falta: 'mcp.conector.drive.falta',
    link: 'mcp.conector.drive.link',
  },
  'google-agenda': {
    chave: 'agenda',
    conectado: 'mcp.conector.agenda.conectado',
    falta: 'mcp.conector.agenda.falta',
    link: 'mcp.conector.agenda.link',
  },
} as const

/**
 * Cartões "Google Drive" e "Google Agenda" do catálogo: em quais contas do Claude o conector já
 * está ligado e o link para ligar. O app não instala um segundo Drive.
 */
export function ClaudeConector({ id }: { id: keyof typeof CONECTORES }) {
  const { t } = useI18n()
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
          {contas.length > 0 ? `${t(conectado)}: ${contas.join(', ')}.` : t(falta)}
        </p>
      )}
      <a
        href="https://claude.ai/settings/connectors"
        target="_blank"
        rel="noreferrer"
        className="block text-xs text-zinc-300 underline decoration-dotted"
      >
        {t(link)}
      </a>
    </div>
  )
}

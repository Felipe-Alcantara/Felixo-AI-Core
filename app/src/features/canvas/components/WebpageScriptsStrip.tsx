import { useI18n } from '../../i18n/useI18n'
import { useEffect, useState } from 'react'
import { Code2 } from 'lucide-react'
import { openSettings } from '../../settings/settings-events'
import type { UserScriptRun } from '../types'

/** Faixa do bloco Página Web: quais scripts de usuário rodaram na página que está aberta. */
export function WebpageScriptsStrip({ webContentsId }: { webContentsId: number | null }) {
  const { t } = useI18n()
  const [rodados, setRodados] = useState<{ de: number; scripts: UserScriptRun[] } | null>(null)

  useEffect(() => {
    if (webContentsId === null) return undefined
    let avisado = false
    const parar = window.felixo?.userscripts?.onRan((aviso) => {
      if (aviso.webContentsId !== webContentsId) return
      avisado = true
      setRodados({ de: webContentsId, scripts: aviso.scripts })
    })
    // O que já tinha rodado antes de o bloco escutar; um aviso mais novo ganha.
    void window.felixo?.userscripts?.ranIn({ webContentsId }).then((resposta) => {
      if (!avisado && resposta.ok) setRodados({ de: webContentsId, scripts: resposta.scripts ?? [] })
    })
    return parar
  }, [webContentsId])

  const scripts = rodados && rodados.de === webContentsId ? rodados.scripts : []
  if (scripts.length === 0) return null
  const nomes = scripts.map((script) => (script.falhou ? t('blocos.scripts.naoRodou', { nome: script.nome }) : script.nome)).join(', ')

  return (
    <div role="status" className="nodrag flex items-center gap-2 border-b border-white/10 px-2 py-1 text-[11px] text-zinc-400">
      <Code2 size={12} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1 truncate" title={nomes}>
        {scripts.length === 1 ? t('blocos.scripts.um') : t('blocos.scripts.varios', { n: scripts.length })}: {nomes}
      </span>
      <button
        type="button"
        onClick={() => openSettings('navegador', 'scripts-de-usuario')}
        aria-label={t('blocos.scripts.gerenciarRotulo')}
        className="felixo-btn shrink-0 rounded-sm border border-white/10 px-1.5 py-0.5 hover:bg-white/10"
      >
        {t('blocos.scripts.gerenciar')}
      </button>
    </div>
  )
}

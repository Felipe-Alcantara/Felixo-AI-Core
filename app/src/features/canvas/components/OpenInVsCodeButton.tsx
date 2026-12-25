import { useI18n } from '../../i18n/useI18n'
import { useEffect, useState, type ReactNode } from 'react'
import { SquareCode } from 'lucide-react'
import { mensagemDeFalha } from '../../shared/ipc/ipc-result'
import { NoticeStackItem } from '../../shared/notices/NoticeStack'
import { ExitPresence } from '../../shared/components/ExitPresence'

type OpenInVsCodeButtonProps = {
  /** Arquivo ou pasta; o processo principal só abre o que é de um projeto registrado ou já escolhido. */
  path: string
  /** Dica e nome acessível. */
  label?: string
  /** Linha em que o arquivo abre, lida na hora do clique. */
  getLine?: () => number | undefined
  className: string
  size?: number
  /** Texto ao lado do ícone, para quem mostra o botão com nome. */
  children?: ReactNode
}

/** "Abrir no VS Code". A falha (sem VS Code, pasta fora dos projetos) vira um aviso com o motivo. */
export function OpenInVsCodeButton({ path, label: rotuloDado, getLine, className, size = 13, children }: OpenInVsCodeButtonProps) {
  const { t } = useI18n()
  const label = rotuloDado ?? t('blocos.vscode.abrir')
  const [falha, setFalha] = useState<{ texto: string; documento: Document } | null>(null)

  useEffect(() => {
    if (!falha) return
    const timer = window.setTimeout(() => setFalha(null), 8000)
    return () => window.clearTimeout(timer)
  }, [falha])

  const abrir = async (documento: Document) => {
    setFalha(null)
    try {
      const result = await window.felixo?.textFiles?.openInVsCode?.({ path, line: getLine?.() })
      if (!result?.ok) setFalha({ texto: result?.message ?? t('blocos.vscode.falha'), documento })
    } catch (error) {
      setFalha({ texto: mensagemDeFalha(error, t('blocos.vscode.falha')), documento })
    }
  }

  return (
    <>
      <button
        type="button"
        className={className}
        // O bloco pode estar numa janela própria: o aviso sai no documento do clique.
        onClick={(event) => void abrir(event.currentTarget.ownerDocument)}
        title={label}
        aria-label={label}
      >
        <SquareCode size={size} />
        {children}
      </button>
      <ExitPresence>
        {falha && (
          <NoticeStackItem documento={falha.documento}>
            <p role="alert" className="felixo-flyout rounded-xl border border-white/10 bg-slate-900/95 p-3 text-xs text-theme-error! shadow-xl">
              {falha.texto}
            </p>
          </NoticeStackItem>
        )}
      </ExitPresence>
    </>
  )
}

/** Estado da ponte no cartão do agente que abriu com ela: há um editor na pasta dele? */
export function VsCodeBridgeBadge({ folder }: { folder: string }) {
  const { t } = useI18n()
  const [ide, setIde] = useState<string | null | undefined>(undefined)

  useEffect(() => {
    let ativo = true
    // Conferido ao montar e ao voltar para o app, que é quando a pessoa acabou de abrir o editor.
    const conferir = () =>
      void window.felixo?.textFiles?.ideWindow?.({ folder }).then(
        (result) => ativo && setIde(result?.ok ? (result.ide ?? null) : null),
        () => {},
      )
    conferir()
    window.addEventListener('focus', conferir)
    return () => {
      ativo = false
      window.removeEventListener('focus', conferir)
    }
  }, [folder])

  if (ide === undefined) return null
  const pasta = folder.split(/[\\/]/).filter(Boolean).pop() ?? folder
  return (
    <span
      className="felixo-node-account"
      data-terminal-vscode
      title={
        ide
          ? t('blocos.vscode.aberto', { ide, pasta })
          : t('blocos.vscode.fechadoDica', { pasta })
      }
    >
      {ide ? t('blocos.vscode.abertoCurto') : t('blocos.vscode.fechadoCurto')}
    </span>
  )
}

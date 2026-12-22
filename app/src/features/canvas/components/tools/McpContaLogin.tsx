import { useEffect, useRef, useState } from 'react'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import type { McpCatalogEntry, McpLoginCode } from '../../services/mcp-catalog'

const BOTAO = 'felixo-btn felixo-settings-btn'
const FALHA = 'Não foi possível entrar na conta.'

/**
 * Login por código na instalação (Microsoft 365): a pessoa digita o código no site do serviço e o
 * app só espera. O acesso fica no processo principal (`electron/services/mcp/ms365-login.cjs`).
 * `onConta` recebe a conta conectada, ou `null` enquanto não há uma.
 */
export function McpContaLogin({ entrada, disabled, onConta }: { entrada: McpCatalogEntry; disabled: boolean; onConta: (conta: string | null) => void }) {
  const { id, autorizacao, variantes = [] } = entrada.felixo
  const [tipo, setTipo] = useState(variantes[0]?.id ?? '')
  const [codigo, setCodigo] = useState<McpLoginCode | null>(null)
  const [entrando, setEntrando] = useState(false)
  const [conta, setConta] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const vivo = useRef(true)

  useEffect(() => {
    vivo.current = true
    const parar = window.felixo?.mcpCatalog?.onCode((entry) => {
      if (entry.id === id) setCodigo(entry)
    })
    return () => {
      // Fechar a instalação descarta o preparado, e isso encerra o login.
      vivo.current = false
      parar?.()
    }
  }, [id])

  async function entrar() {
    setEntrando(true)
    setCodigo(null)
    setErro(null)
    setConta(null)
    onConta(null)
    try {
      const resultado = await window.felixo?.mcpCatalog?.login(id, tipo)
      if (!vivo.current) return
      if (resultado?.ok && resultado.conta) {
        setConta(resultado.conta)
        onConta(resultado.conta)
      } else {
        setErro(resultado?.message ?? FALHA)
      }
    } catch (falha) {
      if (vivo.current) setErro(mensagemDeFalha(falha, FALHA))
    } finally {
      if (vivo.current) setEntrando(false)
    }
  }

  return (
    <div className="felixo-settings-notice mt-4">
      <p className="font-medium text-zinc-100">Entre com a sua conta. A senha só é digitada no site do serviço.</p>
      <ol className="mt-1 list-decimal pl-4 text-xs text-zinc-400">
        {autorizacao.passos?.map((passo) => <li key={passo}>{passo}</li>)}
      </ol>
      <fieldset className="mt-2" disabled={disabled || entrando}>
        <legend className="text-xs font-semibold text-zinc-200">Tipo de conta</legend>
        {variantes.map((variante) => (
          <label key={variante.id} className="mt-1 flex items-start gap-2 text-xs text-zinc-300">
            <input
              type="radio"
              name={`mcp-${id}-conta`}
              checked={tipo === variante.id}
              onChange={() => {
                setTipo(variante.id)
                setConta(null)
                onConta(null)
              }}
              className="mt-0.5"
            />
            <span>
              {variante.nome} <span className="text-zinc-500">({variante.descricao})</span>
            </span>
          </label>
        ))}
      </fieldset>
      {entrando ? (
        <>
          <p role="status" className="mt-2 break-words text-xs text-zinc-100">
            {!codigo ? (
              'Pedindo o código à Microsoft…'
            ) : codigo.url && codigo.codigo ? (
              <>
                Abra{' '}
                <a href={codigo.url} target="_blank" rel="noreferrer" className="underline decoration-dotted">
                  {codigo.url}
                </a>{' '}
                e digite <strong className="select-all font-mono text-sm">{codigo.codigo}</strong>. O app espera aqui.
              </>
            ) : (
              codigo.mensagem
            )}
          </p>
          <button type="button" onClick={() => void window.felixo?.mcpCatalog?.cancelLogin(id)} className={`${BOTAO} mt-2`}>
            Cancelar login
          </button>
        </>
      ) : (
        <button type="button" onClick={() => void entrar()} disabled={disabled || !tipo} className={`${BOTAO} mt-2`}>
          Entrar na conta
        </button>
      )}
      {conta && (
        <p role="status" className="mt-2 break-all text-xs text-(--color-success)">
          Conectado como {conta}.
        </p>
      )}
      {erro && (
        <p role="alert" className="mt-2 break-words text-xs text-(--color-error)">
          {erro}
        </p>
      )}
    </div>
  )
}

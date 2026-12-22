import { useEffect, useState } from 'react'
import { Vault } from 'lucide-react'
import { SettingsHeader } from '../SettingsSection'

type Resumo = Awaited<ReturnType<NonNullable<NonNullable<typeof window.felixo>['vault']>['status']>>

const AREAS: ReadonlyArray<readonly [string, string]> = [
  ['cli-accounts', 'Contas das CLIs'],
  ['notion', 'Notion'],
  ['mcp', 'Servidores MCP'],
  ['speech', 'Ditado'],
]

function contagem(valor: number | null | undefined): string {
  if (typeof valor !== 'number') return 'não deu para contar'
  if (valor === 0) return 'nenhuma'
  return valor === 1 ? '1 chave' : `${valor} chaves`
}


/**
 * Onde as chaves (contas das CLIs, Notion, MCP e ditado) estão guardadas. O arquivo cifrado manda e o
 * cofre do sistema recebe uma cópia (R3), que só o ditado usa para enviar (R5). Só modo e contagens chegam
 * aqui, nunca um segredo.
 */
export function CofreDoSistemaSection() {
  const [resumo, setResumo] = useState<Resumo | null>(null)

  useEffect(() => {
    let cancelled = false
    const status = window.felixo?.vault?.status
    // Sem a ponte (navegador, teste do renderer), o app não tem como copiar: vale o mesmo texto da cópia desligada.
    ;(status ? status() : Promise.resolve<Resumo>({ copia: false }))
      .then((valor) => {
        if (!cancelled) setResumo(valor)
      })
      .catch(() => {
        if (!cancelled) setResumo({ copia: true, modo: null, disponivel: false, areas: null })
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <section aria-label="Cofre do sistema">
      <SettingsHeader icon={Vault} title="Cofre do sistema">
        {resumo === null
          ? 'Lendo…'
          : !resumo.copia
            ? 'As chaves ficam só no arquivo do app, cifrado pelo sistema. Por enquanto, a cópia no cofre do sistema existe só no app instalado do Windows.'
            : !resumo.disponivel
              ? 'O cofre do sistema não respondeu. As chaves seguem no arquivo do app, cifrado pelo sistema.'
              : resumo.modo !== 'nativo'
                ? 'O cofre do sistema não carregou nesta abertura, e nada foi copiado. As chaves seguem no arquivo do app, cifrado pelo sistema.'
                : 'As chaves ficam no arquivo do app, cifrado pelo sistema, e ganham uma cópia no Gerenciador de Credenciais do Windows. O ditado envia a chave a partir da cópia; o resto é lido do arquivo.'}
      </SettingsHeader>
      {resumo?.copia && resumo.disponivel && resumo.modo === 'nativo' && (
        <ul className="mt-3 grid grid-cols-2 gap-2 text-xs text-zinc-300">
          {AREAS.map(([area, rotulo]) => (
            <li key={area} className="felixo-settings-item">{`${rotulo}: ${contagem(resumo.areas?.[area])}`}</li>
          ))}
        </ul>
      )}
    </section>
  )
}

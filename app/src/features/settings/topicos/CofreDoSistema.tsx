import { useEffect, useState } from 'react'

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

function Texto({ children }: { children: string }) {
  return <p className="mt-1 text-xs leading-relaxed text-zinc-500">{children}</p>
}

/**
 * Onde as chaves (contas das CLIs, Notion, MCP e ditado) estão guardadas. O app lê sempre do arquivo
 * cifrado; o cofre do sistema recebe uma cópia (R3). Só modo e contagens chegam aqui, nunca um segredo.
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
      <h3 className="text-xs font-medium text-zinc-200">Cofre do sistema</h3>
      {resumo === null ? (
        <Texto>Lendo…</Texto>
      ) : !resumo.copia ? (
        <Texto>
          As chaves ficam só no arquivo do app, cifrado pelo sistema. Por enquanto, a cópia no cofre do sistema existe
          só no app instalado do Windows.
        </Texto>
      ) : !resumo.disponivel ? (
        <Texto>O cofre do sistema não respondeu. As chaves seguem no arquivo do app, cifrado pelo sistema.</Texto>
      ) : resumo.modo !== 'nativo' ? (
        <Texto>
          O cofre do sistema não carregou nesta abertura, e nada foi copiado. As chaves seguem no arquivo do app,
          cifrado pelo sistema.
        </Texto>
      ) : (
        <>
          <Texto>
            As chaves ficam no arquivo do app, cifrado pelo sistema, e ganham uma cópia no Gerenciador de Credenciais do
            Windows. O app continua lendo do arquivo.
          </Texto>
          <ul className="mt-2 space-y-0.5 text-xs text-zinc-400">
            {AREAS.map(([area, rotulo]) => (
              <li key={area}>{`${rotulo}: ${contagem(resumo.areas?.[area])}`}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

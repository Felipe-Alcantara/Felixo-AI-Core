import { useEffect, useMemo, useState } from 'react'

export type WorktreeInspection = {
  currentBranch: string
  defaultBranch: string
  branch: string
  path: string
  warning: string
}

/**
 * A opção "Isolar numa worktree" do menu Agente. Só há o que oferecer quando a
 * pasta escolhida é um repositório git (o processo principal responde); o que a
 * pessoa vê (branch, pasta, aviso de caminho longo) é o que a criação vai usar.
 */
export function useWorktreeChoice(projectPath: string | undefined, fallbackName: string) {
  const [enabled, setEnabled] = useState(false)
  const [branchName, setBranchName] = useState('')
  const [base, setBase] = useState<'head' | 'default'>('head')
  const [inspection, setInspection] = useState<(WorktreeInspection & { projectPath: string }) | null>(null)
  const name = branchName.trim() || fallbackName

  useEffect(() => {
    const inspect = window.felixo?.git?.worktreeInspect
    if (!projectPath || !inspect) return
    let active = true
    // Espera a pessoa parar de digitar: cada consulta roda o git algumas vezes.
    const timer = setTimeout(() => {
      void inspect({ projectPath, name })
        .then((result) => {
          if (!active) return
          setInspection(
            result.ok
              ? {
                  projectPath,
                  currentBranch: result.currentBranch ?? '',
                  defaultBranch: result.defaultBranch ?? '',
                  branch: result.branch ?? '',
                  path: result.path ?? '',
                  warning: result.warning ?? '',
                }
              : null,
          )
        })
        .catch(() => active && setInspection(null))
    }, 250)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [projectPath, name])

  // Resposta de outra pasta não vale: a opção some até a nova chegar.
  const info = inspection && inspection.projectPath === projectPath ? inspection : null
  // Sem branch atual (HEAD destacado) só resta a padrão, e vice-versa.
  const effectiveBase: 'head' | 'default' = !info?.currentBranch ? 'default' : !info.defaultBranch ? 'head' : base
  const available = info !== null
  const isolate = useMemo(
    () => (enabled && available ? { name, base: effectiveBase } : undefined),
    [available, effectiveBase, enabled, name],
  )

  return {
    info,
    enabled,
    setEnabled,
    branchName,
    setBranchName,
    base: effectiveBase,
    setBase,
    isolate,
  }
}

export type WorktreeChoice = ReturnType<typeof useWorktreeChoice>

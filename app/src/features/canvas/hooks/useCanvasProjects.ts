// Estado dos projetos disponíveis no canvas: carga inicial, recarga, o fluxo
// "Adicionar pasta…" (escolher pasta, detectar repositórios e registrá-los) e
// a remoção de uma pasta da lista.
import { useCallback, useEffect, useState } from 'react'
import { onRepositoryCloned } from '../services/repository-opening'

export type CanvasProject = { id: string; name: string; path: string }

// Ordem alfabética (pt-BR, sem diferenciar maiúsculas/minúsculas) para a
// lista de projetos ficar sempre previsível, independente da ordem de
// criação/registro vinda do backend.
export function sortByName(projects: CanvasProject[]): CanvasProject[] {
  return [...projects].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }))
}

/** O nome da pasta, com a barra de qualquer sistema. */
export function folderName(folder: string): string {
  return folder.split(/[\\/]/).filter(Boolean).pop() ?? folder
}

export function useCanvasProjects() {
  const [projects, setProjects] = useState<CanvasProject[]>([])

  const reloadProjects = useCallback(() => {
    void window.felixo?.projects?.list().then((result) => {
      if (result?.ok && Array.isArray(result.projects)) {
        setProjects(
          sortByName(
            (result.projects as CanvasProject[]).filter(
              (project) => project && typeof project.path === 'string',
            ),
          ),
        )
      }
    })
  }, [])

  // Um repositório clonado entra nos projetos também para o menu de terminais.
  useEffect(() => onRepositoryCloned(reloadProjects), [reloadProjects])

  // Pick a folder, register its repos as projects, refresh the list and return
  // the new project ids — used by the terminal menu's "Adicionar pasta…".
  const addProjectFolder = useCallback(async (): Promise<string[]> => {
    const bridge = window.felixo?.projects
    if (!bridge) {
      return []
    }

    const folder = await bridge.pickFolder()
    if (!folder) {
      return []
    }

    const repos = await bridge.detectRepos(folder)
    const picked =
      repos.length > 0
        ? repos
        : [{ name: folderName(folder), path: folder }]

    const existingByPath = new Map(projects.map((project) => [project.path, project.id]))
    const ids: string[] = []
    for (const repo of picked) {
      const existingId = existingByPath.get(repo.path)
      if (existingId) {
        ids.push(existingId)
        continue
      }
      const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
      await bridge.save({ id, name: repo.name, path: repo.path })
      ids.push(id)
    }

    reloadProjects()
    return ids
  }, [reloadProjects, projects])

  // Só desregistra a pasta da lista de projetos — nada é apagado do disco.
  // A remoção local é otimista para a lista reagir na hora; o reload logo em
  // seguida reconcilia com o que o backend realmente gravou.
  const removeProjectFolder = useCallback(
    async (projectId: string): Promise<boolean> => {
      const bridge = window.felixo?.projects
      if (!bridge) {
        return false
      }

      setProjects((current) => current.filter((project) => project.id !== projectId))

      const result = await bridge.delete(projectId)
      reloadProjects()
      return result?.ok === true
    },
    [reloadProjects],
  )

  useEffect(() => {
    let cancelled = false

    void window.felixo?.projects?.list().then((result) => {
      if (cancelled || !result.ok || !Array.isArray(result.projects)) {
        return
      }

      const loaded = sortByName(
        (result.projects as CanvasProject[]).filter(
          (project) => project && typeof project.path === 'string',
        ),
      )
      setProjects(loaded)
    })

    return () => {
      cancelled = true
    }
  }, [])

  return { projects, reloadProjects, addProjectFolder, removeProjectFolder }
}

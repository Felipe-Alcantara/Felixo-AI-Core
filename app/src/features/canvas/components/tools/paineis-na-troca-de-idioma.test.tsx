// @vitest-environment jsdom
import { createRequire } from 'node:module'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { getLocale, setLocale } from '../../../i18n/i18n-store'
import { FetchAllPanel } from './FetchAllPanel'
import { SkillsPanel } from './SkillsPanel'

const { BUILTIN_SKILLS } = createRequire(import.meta.url)('../../../../../electron/services/skills/skills-catalog.cjs') as {
  BUILTIN_SKILLS: { slug: string; name: string; description: string }[]
}
const doApp = (slug: string) => {
  const { name, description } = BUILTIN_SKILLS.find((skill) => skill.slug === slug)!
  return { id: `builtin-${slug}`, name, description, path: '/skill.md', source: 'builtin' }
}

afterEach(() => {
  cleanup()
  setLocale('pt-BR', null)
  delete (window as { felixo?: unknown }).felixo
})

it('Skills: as do sistema mostram o texto do idioma e mandam ao agente o nome do catálogo', async () => {
  const skill = doApp('escrever-em-elementos-do-canvas')
  ;(window as { felixo?: unknown }).felixo = {
    canvas: {
      getSkills: async () => ({ ok: true, skills: [] }),
      listAvailableSkills: async () => ({ ok: true, skills: [skill], hiddenSkills: [], communityEnabled: true }),
    },
  }
  const ativar = vi.fn(async () => 'sent' as const)
  render(<SkillsPanel onActivateSkill={ativar} onClose={() => {}} />)
  expect((await screen.findByText(skill.name)).getAttribute('title')).toBe(skill.description)

  act(() => void setLocale('en', null))
  expect(screen.queryByText(skill.name)).toBeNull()
  const linha = document.querySelector<HTMLElement>(`[data-felixo-skill-id="${skill.id}"]`)!
  expect(linha.querySelector('span')!.title).not.toBe(skill.description)
  await act(async () => linha.querySelector<HTMLButtonElement>('[data-felixo-skill-activate]')!.click())
  expect(ativar).toHaveBeenCalledWith(expect.objectContaining({ name: skill.name }))
})

it('Fetch All: a dica do botão e o aviso do processo principal acompanham a troca', async () => {
  ;(window as { felixo?: unknown }).felixo = {
    fetchAll: {
      getState: async () => ({ ok: true }),
      getSettings: async () => ({ ok: true, settings: { roots: [], ignoredPaths: [] } }),
      getScope: async () => ({ ok: false, message: getLocale() === 'en' ? 'No root folder' : 'Nenhuma raiz' }),
      onProgress: () => () => {},
      listRequests: async () => ({ ok: true, requests: [] }),
      onRequests: () => () => {},
    },
  }
  render(<FetchAllPanel onClose={() => {}} />)
  expect(await screen.findByText('Nenhuma raiz')).toBeTruthy()
  expect(screen.getAllByTitle(/^Adicione as pastas a varrer/).length).toBeGreaterThan(0)

  await act(async () => void setLocale('en', null))
  expect(await screen.findByText('No root folder')).toBeTruthy()
  expect(screen.queryAllByTitle(/^Adicione as pastas a varrer/)).toEqual([])
})

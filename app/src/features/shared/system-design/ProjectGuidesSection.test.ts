// @vitest-environment jsdom
import { createRequire } from 'node:module'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  buildDefaultQualityStandardPrompt,
  qualityStandardGuidesFrom,
} from '../../canvas/services/quality-standard-prompt'
import { ProjectCard } from './ProjectGuidesSection'
import type { SystemDesignProject, SystemDesignProjectFileStatus } from './types'

const require = createRequire(import.meta.url)
const core = require('../../../../electron/core/system-design-project.cjs')

const FILE_URL = 'https://github.com/acme/guia-do-arquivo'
const HASH = 'a'.repeat(64)

function renderCard(status: SystemDesignProjectFileStatus) {
  const project: SystemDesignProject = {
    directory: '/repo',
    root: '/repo',
    authorized: true,
    layer: status === 'confirmado' ? 'projeto' : 'padrao',
    guides: [],
    replaced: [],
    file: { present: true, path: '.felixo/system-design.json', status, guides: [], problems: [], hash: HASH },
    folders: [],
    appGuides: [],
    useGuideFolders: true,
  }
  return renderToStaticMarkup(createElement(ProjectCard, { project }))
}

/** Projeto registrado e sem escolha própria: o "projeto novo". */
const NEW_PROJECT: SystemDesignProject = {
  directory: '/repo',
  root: '/repo',
  authorized: true,
  layer: 'padrao',
  guides: [],
  replaced: [],
  file: { present: false, path: '.felixo/system-design.json', status: 'ausente', guides: [], problems: [], hash: null },
  folders: [],
  appGuides: [],
  useGuideFolders: true,
}
const FELIXO = { repoUrl: 'https://github.com/Felipe-Alcantara/Felixo-System-Design.git', branch: 'main' }
const DOKTOR = { repoUrl: 'https://github.com/AndreGustavoms/Doktor-SystemDesign.git', branch: 'main' }

function renderNewProject() {
  const systemDesign = {
    saveProject: vi.fn(async () => ({ ok: true })),
    saveConfig: vi.fn(),
    sync: vi.fn(async () => ({ ok: true })),
  }
  ;(window as unknown as { felixo: unknown }).felixo = { systemDesign }
  render(createElement(ProjectCard, { project: NEW_PROJECT }))
  const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement
  return {
    ...systemDesign,
    felixo: box('Felixo System Design · back-end'),
    doktor: box('Doktor System-Design · front-end'),
    use: screen.getByRole('button', { name: 'Usar neste projeto' }) as HTMLButtonElement,
  }
}

describe('cartão do projeto: perguntar a fonte por área', () => {
  afterEach(() => {
    cleanup()
    delete (window as unknown as { felixo?: unknown }).felixo
  })

  it('projeto novo oferece as duas marcadas e só grava, no projeto, depois do clique', async () => {
    const card = renderNewProject()

    expect([card.felixo.checked, card.doktor.checked]).toEqual([true, true])
    expect(card.saveProject).not.toHaveBeenCalled()

    fireEvent.click(card.use)
    await act(async () => {})

    expect(card.saveProject).toHaveBeenCalledExactlyOnceWith('/repo', { guides: [FELIXO, DOKTOR] })
    expect(card.saveConfig).not.toHaveBeenCalled()
  })

  it('leva só a que ficou marcada; sem nenhuma, não há o que usar', async () => {
    const card = renderNewProject()

    fireEvent.click(card.felixo)
    fireEvent.click(card.doktor)
    expect(card.use.disabled).toBe(true)

    fireEvent.click(card.doktor)
    fireEvent.click(card.use)
    await act(async () => {})

    expect(card.saveProject).toHaveBeenCalledExactlyOnceWith('/repo', { guides: [DOKTOR] })
  })

  it('não pergunta a quem já escolheu, tem arquivo a confirmar ou está fora dos projetos', () => {
    const markup = (change: Partial<SystemDesignProject>) =>
      renderToStaticMarkup(createElement(ProjectCard, { project: { ...NEW_PROJECT, ...change } }))

    expect(markup({})).toContain('Quais guias este projeto deve seguir?')
    expect(markup({ layer: 'projeto' })).not.toContain('Quais guias')
    expect(markup({ file: { ...NEW_PROJECT.file!, present: true, status: 'pendente' } })).not.toContain('Quais guias')
    expect(markup({ authorized: false, root: null })).not.toContain('Quais guias')
  })
})

describe('cartão do projeto: desligar o arquivo de guias', () => {
  it('confirmado oferece só "Ignorar arquivo"', () => {
    const markup = renderCard('confirmado')

    expect(markup).toContain('Ignorar arquivo')
    expect(markup).not.toContain('Usar estes guias')
  })

  it('pendente e alterado seguem com as duas escolhas; ignorado só volta a considerar', () => {
    for (const status of ['pendente', 'alterado'] as const) {
      expect(renderCard(status)).toContain('Usar estes guias')
      expect(renderCard(status)).toContain('Ignorar arquivo')
    }
    expect(renderCard('ignorado')).toContain('Voltar a considerar o arquivo')
    expect(renderCard('ignorado')).not.toContain('Ignorar arquivo')
  })

  it('o lembrete de um agente novo deixa de citar o guia do arquivo ignorado', () => {
    const file = { present: true, parsed: { hash: HASH, guides: [{ repoUrl: FILE_URL, branch: 'main' }], problems: [] } }
    const userGuides = [{ kind: 'git', label: 'Meu guia', repoUrl: 'https://github.com/acme/meu-guia', branch: 'main', origin: 'custom' }]
    const reminder = (settings: unknown) => {
      const projectLayer = core.resolveProjectLayer({ settings, file })
      const effective = core.resolveEffectiveGuides({ userGuides, userSourceMode: 'custom', projectLayer })
      return buildDefaultQualityStandardPrompt(qualityStandardGuidesFrom(effective))
    }
    const confirmed = core.applyProjectChange(core.normalizeProjectSettings(), { confirmFile: HASH }, { currentFileHash: HASH }).settings
    const ignored = core.applyProjectChange(confirmed, { ignoreFile: true }).settings

    expect(reminder(confirmed)).toContain(FILE_URL)
    expect(reminder(ignored)).not.toContain(FILE_URL)
    expect(reminder(ignored)).toContain('https://github.com/acme/meu-guia')
  })
})

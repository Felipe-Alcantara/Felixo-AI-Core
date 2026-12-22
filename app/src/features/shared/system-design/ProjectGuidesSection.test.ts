import { createRequire } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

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

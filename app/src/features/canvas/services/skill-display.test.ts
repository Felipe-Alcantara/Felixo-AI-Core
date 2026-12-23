import { createRequire } from 'node:module'
import { afterEach, describe, expect, it } from 'vitest'
import { setLocale } from '../../i18n/i18n-store'
import { PT_BR } from '../../i18n/messages.pt-BR'
import { skillDisplay } from './skill-display'

const catalog = createRequire(import.meta.url)('../../../../electron/services/skills/skills-catalog.cjs')
type Entry = { id: string; name: string; description: string }
const shipped: Entry[] = [
  ...catalog.BUILTIN_SKILLS.map((skill: Entry & { slug: string }) => ({ ...skill, id: `builtin-${skill.slug}` })),
  ...catalog.COMMUNITY_SKILLS,
]

afterEach(() => setLocale('pt-BR'))

describe('skills que vêm com o app, na tela', () => {
  it('toda skill do catálogo tem chave, com o mesmo português', () => {
    const texts = PT_BR as Record<string, string>
    for (const skill of shipped) {
      expect(texts[`skills.app.${skill.id}.nome`], skill.id).toBe(skill.name)
      expect(texts[`skills.app.${skill.id}.descricao`], skill.id).toBe(skill.description)
    }
  })

  it('em inglês traduz a do catálogo e deixa como está a que a pessoa escreveu', () => {
    setLocale('en')
    for (const skill of shipped.filter((item) => !item.name.startsWith('Remotion') && !/\(Anthropic\)$/.test(item.name))) {
      expect(skillDisplay(skill).name, skill.id).not.toBe(skill.name)
    }
    const own = { id: 'user-1', name: 'Minha skill', description: 'Faz algo' }
    expect(skillDisplay(own)).toEqual({ name: 'Minha skill', description: 'Faz algo' })
  })
})

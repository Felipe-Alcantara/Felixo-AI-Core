// @vitest-environment jsdom
import { cleanup, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { listSettingsTopics } from '../settings-registry'
import { GitHub } from './GitHub'
import { Navegador } from './Navegador'

// As seções falam com o processo principal e têm teste próprio: aqui vale o que o tópico monta em volta delas.
vi.mock('../../canvas/components/tools/GithubSessionsSection', () => ({ GithubSessionsSection: () => <h3>Contas</h3> }))
vi.mock('../../canvas/components/tools/WebviewSitePermissionsSection', () => ({ WebviewSitePermissionsSection: () => <h3>Permissões</h3> }))

afterEach(cleanup)

const ids = (container: HTMLElement) => Array.from(container.querySelectorAll('[data-settings-id]')).map((node) => node.getAttribute('data-settings-id'))
const badge = (container: HTMLElement) => container.querySelector('[data-settings-when]')?.textContent

describe('tópicos GitHub e Navegador', () => {
  it('GitHub mostra as contas, "em terminais novos", e diz onde o login fica guardado', () => {
    const { container } = render(<GitHub />)
    expect(ids(container)).toEqual(['github'])
    expect(badge(container)).toBe('Vale em terminais novos')
    expect(within(container).getByText(/sem criptografia/)).toBeTruthy()
  })

  it('Navegador mostra as permissões dos sites, que valem na hora', () => {
    const { container } = render(<Navegador />)
    expect(ids(container)).toEqual(['permissoes-de-sites'])
    expect(badge(container)).toBe('Vale agora')
  })

  it('os dois aparecem na lateral', () => {
    expect(listSettingsTopics()).toEqual(expect.arrayContaining(['github', 'navegador']))
  })
})

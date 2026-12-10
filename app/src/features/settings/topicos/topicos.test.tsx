// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsDialogHost } from '../SettingsDialogHost'
import { openSettings } from '../settings-events'
import { SETTINGS_REGISTRY, SETTINGS_WHEN_LABELS } from '../settings-registry'
import { Agentes } from './Agentes'
import { TerminalClaude } from './TerminalClaude'

// As seções reais falam com o processo principal e têm teste próprio: aqui vale o que o tópico monta em volta delas.
vi.mock('../../canvas/components/tools/AgentsFullAccessSection', () => ({ AgentsFullAccessSection: () => <h3>Agentes nascem com acesso total</h3> }))
vi.mock('../../canvas/components/tools/QuickQuestionSettingsSection', () => ({
  QuickQuestionSettingsSection: () => <h3>Pergunta rápida</h3>,
  QuickQuestionModelFields: () => <h3>Pergunta rápida: modelo e esforço</h3>,
}))
vi.mock('../../shared/system-design/SystemDesignSettingsSection', () => ({ SystemDesignSettingsSection: () => <h3>System Design</h3> }))
vi.mock('../InstrucoesAgentes', () => ({
  QualityStandardField: () => (
    <div>
      <h3>Padrão de qualidade</h3>
      <div data-settings-id="workflow">Workflow (subopção)</div>
    </div>
  ),
  PromptField: ({ label }: { label: string }) => <h3>{label}</h3>,
}))
vi.mock('../../canvas/components/tools/ClaudeTerminalScrollSection', () => ({ ClaudeTerminalScrollSection: () => <h3>Modo clássico</h3> }))
vi.mock('../../canvas/components/tools/ClaudeConfigDefaultsSection', () => ({ ClaudeConfigDefaultsSection: () => <h3>Padrões do Claude</h3> }))

vi.mock('../SettingsPanel', () => ({ SettingsPanel: () => <p>Todas</p> }))

afterEach(() => cleanup())

const ids = (container: HTMLElement) => Array.from(container.querySelectorAll('[data-settings-id]')).map((node) => node.getAttribute('data-settings-id'))
const entry = (id: string) => SETTINGS_REGISTRY.find((item) => item.id === id)

describe('tópico Agentes', () => {
  it('mostra o que o plano manda para ele e deixa o avançado atrás de "Mostrar opções avançadas"', () => {
    const { container } = render(<Agentes />)

    const advanced = container.querySelector<HTMLElement>('[data-settings-advanced]')
    expect(advanced?.hidden).toBe(true)
    const visible = ids(container).filter((id) => !advanced?.contains(container.querySelector(`[data-settings-id="${id}"]`)))
    expect(visible).toEqual(['agentes-acesso-total', 'pergunta-rapida', 'padrao-de-qualidade', 'workflow', 'system-design'])
    // O Workflow é subopção do padrão de qualidade: aparece dentro dele, logo depois, e não no bloco avançado.
    expect(screen.getByText('Workflow (subopção)')).toBeTruthy()
    expect(ids(advanced as HTMLElement)).toEqual(['pergunta-rapida-modelo', 'instrucao-arquivo', 'instrucao-bootstrap'])
    SETTINGS_REGISTRY.filter((item) => item.topico === 'agentes' && item.id !== 'workflow').forEach((item) => {
      expect(ids(container)).toContain(item.id)
      expect(advanced?.querySelector(`[data-settings-id="${item.id}"]`) !== null).toBe(item.avancada)
    })

    const toggle = screen.getByRole('button', { name: 'Mostrar opções avançadas' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    expect(advanced?.hidden).toBe(false)
    expect(screen.getByRole('button', { name: 'Ocultar opções avançadas' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('cada seção leva o selo "quando vale" do registro', () => {
    const { container } = render(<Agentes />)
    const badge = (id: string) => container.querySelector(`[data-settings-id="${id}"] [data-settings-when]`)
    expect(badge('agentes-acesso-total')?.textContent).toBe(SETTINGS_WHEN_LABELS[entry('agentes-acesso-total')!.quandoVale])
    expect(badge('padrao-de-qualidade')?.textContent).toBe('Vale em terminais novos')
    expect(badge('pergunta-rapida')?.textContent).toBe('Vale agora')
  })
})

describe('tópico Terminal do Claude', () => {
  it('mostra o modo clássico e os padrões do Claude, ambos "em terminais novos"', () => {
    const { container } = render(<TerminalClaude />)
    expect(ids(container)).toEqual(['rolagem-do-claude', 'padroes-do-claude'])
    const badges = Array.from(container.querySelectorAll('[data-settings-when]')).map((node) => node.textContent)
    expect(badges).toEqual(['Vale em terminais novos', 'Vale em terminais novos'])
    expect(within(container).getByText('Modo clássico')).toBeTruthy()
  })
})

describe('diálogo com os tópicos novos', () => {
  it('a lateral lista Agentes e Terminal do Claude, e a busca por uma opção avançada abre o bloco e leva até ela', async () => {
    HTMLElement.prototype.scrollIntoView = vi.fn()
    render(<SettingsDialogHost />)
    act(() => openSettings())
    const dialog = await screen.findByRole('dialog', { name: 'Configurações' })
    const nav = within(dialog).getByRole('navigation', { name: 'Tópicos de configurações' })
    expect(within(nav).getByRole('button', { name: 'Agentes' })).toBeTruthy()
    expect(within(nav).getByRole('button', { name: 'Terminal do Claude' })).toBeTruthy()

    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Buscar configurações' }), { target: { value: 'bootstrap' } })
    fireEvent.click(await screen.findByRole('button', { name: /Instrução de bootstrap/ }))

    await waitFor(() => {
      const section = dialog.querySelector<HTMLElement>('[data-settings-id="instrucao-bootstrap"]')
      expect(section).not.toBeNull()
      expect(section?.closest('[data-settings-advanced]')?.hasAttribute('hidden')).toBe(false)
      expect(document.activeElement).toBe(section)
    })
  })
})

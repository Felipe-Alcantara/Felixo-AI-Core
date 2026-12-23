// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { setLocale } from '../../i18n/i18n-store'
import { AppSidebar } from './AppSidebar'
import { QaLoggerPanel } from './QaLoggerPanel'

// 22/12/2026 às 21:05:09 no fuso de quem roda o teste.
const quando = new Date(2026, 11, 22, 21, 5, 9).toISOString()

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {}
})
afterEach(() => {
  cleanup()
  setLocale('pt-BR', null)
  delete (window as { felixo?: unknown }).felixo
})

it('barra lateral do Chat: a data da conversa segue o idioma, também na troca', () => {
  const nada = () => {}
  const props = {
    models: [], projects: [], activeProjectIds: new Set(), isOpen: true,
    sessions: [{ id: 's1', title: 'Conversa', messages: [], createdAt: quando, updatedAt: quando }],
    onNewIdea: nada, onOpenModelSettings: nada, onOpenProjects: nada, onOpenAutomations: nada, onOpenSkills: nada,
    onOpenCode: nada, onOpenExport: nada, onOpenNotes: nada, onOpenAgentUsage: nada, onToggleSidebar: nada,
    onSelectSession: nada, onDeleteSession: nada, onToggleProject: nada, onOpenModelSettingsFor: nada, onRemoveModel: nada,
  } as unknown as ComponentProps<typeof AppSidebar>
  render(<AppSidebar {...props} />)
  expect(screen.getByText('22/12, 21:05')).toBeTruthy()

  act(() => void setLocale('en', null))
  expect(screen.getByText('12/22, 09:05 PM')).toBeTruthy()
})

it('logs do Chat: a hora segue o idioma, também na troca', async () => {
  ;(window as { felixo?: unknown }).felixo = {
    qaLogger: {
      getEntries: async () => [{ id: 1, createdAt: quando, level: 'info', scope: 'teste', message: 'oi' }],
      onEntry: () => () => {},
      onCleared: () => () => {},
    },
  }
  render(<QaLoggerPanel isOpen onToggleOpen={() => {}} />)
  expect(await screen.findByText('21:05:09')).toBeTruthy()

  act(() => void setLocale('en', null))
  expect(screen.getByText('09:05:09 PM')).toBeTruthy()
})

// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { setLocale } from '../../i18n/i18n-store'
import type { PendingPresetLaunch } from '../hooks/usePresetLaunch'
import { NATIVE_PRESETS } from '../services/agent-preset'
import { PresetLaunchDialog } from './PresetLaunchDialog'

afterEach(() => {
  cleanup()
  setLocale('pt-BR', null)
})

it('o nome de acessibilidade de cada entrada é o rótulo mostrado, no idioma do app', () => {
  const preset = NATIVE_PRESETS.find((item) => item.id === 'native:escritor-tasks')!
  const launch = { options: { presetSource: preset }, submit: vi.fn(), cancel: vi.fn() } as unknown as PendingPresetLaunch
  setLocale('en', null)
  const { container } = render(<PresetLaunchDialog launch={launch} blocks={[]} />)

  expect(screen.getByText('Subagent limit *')).toBeTruthy()
  expect(container.querySelector('[aria-label="Subagent limit"]')).toBeTruthy()
  const nomes = [...container.querySelectorAll('[aria-label]')].map((item) => item.getAttribute('aria-label'))
  for (const { label } of preset.inputs!) expect(nomes.filter((nome) => nome?.includes(label))).toEqual([])
})

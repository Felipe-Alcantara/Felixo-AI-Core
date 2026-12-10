// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { listSettingsTopics } from '../settings-registry'
import { Notificacoes } from './Notificacoes'
import { Voz } from './Voz'

vi.mock('../../canvas/components/tools/DictationSettingsSection', () => ({ DictationSettingsSection: () => <h3>Ditado</h3> }))
vi.mock('../../canvas/components/tools/NotificationSettingsSection', () => ({
  NotificationSoundSettings: () => <h3>Som</h3>,
  SystemNotificationSettings: () => <h3>Sistema</h3>,
}))

afterEach(cleanup)

const ids = (container: HTMLElement) => Array.from(container.querySelectorAll('[data-settings-id]')).map((node) => node.getAttribute('data-settings-id'))

describe('tópicos Voz e Notificações', () => {
  it('cada um mostra as suas seções e aparece na lateral', () => {
    expect(ids(render(<Voz />).container)).toEqual(['ditado'])
    cleanup()
    expect(ids(render(<Notificacoes />).container)).toEqual(['som-das-notificacoes', 'avisos-do-sistema'])
    expect(listSettingsTopics()).toEqual(expect.arrayContaining(['voz', 'notificacoes']))
  })
})

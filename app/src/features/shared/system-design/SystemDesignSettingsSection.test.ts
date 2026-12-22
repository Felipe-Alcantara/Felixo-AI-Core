// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SystemDesignSettingsSection } from './SystemDesignSettingsSection'
import type { SystemDesignConfig, SystemDesignGuideInput } from './types'
import { UNLOADED_CONFIG } from './useSystemDesignSettings'

const APP_DEFAULT = { repoUrl: 'https://github.com/acme/padrao', branch: 'main' }

/** O que o processo principal devolve para uma lista de guias (vazia = padrão do app). */
function configWith(chosen: SystemDesignGuideInput[]): SystemDesignConfig {
  const origin = chosen.length ? 'custom' : 'default'
  return {
    ...UNLOADED_CONFIG,
    enabled: false,
    sourceMode: origin,
    guides: (chosen.length ? chosen : [APP_DEFAULT]).map((guide) => ({
      ...guide,
      key: `${guide.repoUrl}#${guide.branch}`,
      kind: 'git' as const,
      label: `${guide.repoUrl} (${guide.branch})`,
      origin,
      syncState: 'never-synced' as const,
      sha: null,
      syncedAt: null,
      lastError: null,
    })),
  }
}

afterEach(() => {
  cleanup()
  delete (window as { felixo?: unknown }).felixo
})

describe('a fonte que a pessoa escolheu, em "Seus guias"', () => {
  it('aparece com o selo e a data da última sincronização', async () => {
    const chosen = configWith([{ repoUrl: 'https://github.com/acme/fork', branch: 'main' }])
    const config: SystemDesignConfig = {
      ...chosen,
      enabled: true,
      guides: [{ ...chosen.guides[0], syncState: 'synced', syncedAt: '2026-10-01T13:00:00.000Z' }],
    }
    ;(window as { felixo?: unknown }).felixo = {
      systemDesign: {
        getConfig: async () => ({ ok: true, config }),
        sync: async () => ({ ok: true, config }),
        listDocuments: async () => ({ ok: true, documents: [] }),
      },
    }
    render(createElement(SystemDesignSettingsSection))

    expect(await screen.findByText('escolhido por você')).toBeTruthy()
    expect(screen.getByText(/^Última sincronização em .*2026/)).toBeTruthy()
  })
})

describe('usar outro repositório ou branch no System Design', () => {
  it('nasce recolhido e deixa trocar o padrão do app por outra fonte', async () => {
    let config = configWith([])
    const saveConfig = vi.fn(async ({ guides }: { guides: SystemDesignGuideInput[] }) => {
      config = configWith(guides)
      return { ok: true, config }
    })
    ;(window as { felixo?: unknown }).felixo = {
      systemDesign: {
        getConfig: async () => ({ ok: true, config }),
        saveConfig,
        sync: async () => ({ ok: true, config }),
        listDocuments: async () => ({ ok: true, documents: [] }),
      },
    }
    render(createElement(SystemDesignSettingsSection))

    const url = screen.getByLabelText('URL do repositório do guia') as HTMLInputElement
    const disclosure = url.closest('details')!
    expect(disclosure.open).toBe(false)
    expect(disclosure.querySelector('summary')!.textContent).toBe('Usar outro repositório ou branch')

    const add = screen.getByRole('button', { name: 'Adicionar guia' }) as HTMLButtonElement
    fireEvent.change(url, { target: { value: 'https://github.com/acme/fork' } })
    fireEvent.change(screen.getByLabelText('Branch do guia'), { target: { value: 'equipe' } })
    await waitFor(() => expect(add.disabled).toBe(false))
    fireEvent.click(add)

    const fork = { repoUrl: 'https://github.com/acme/fork', branch: 'equipe' }
    await waitFor(() => expect(saveConfig).toHaveBeenLastCalledWith({ guides: [APP_DEFAULT, fork] }))

    const remove = await screen.findByRole('button', { name: `Tirar ${APP_DEFAULT.repoUrl} (main) da sua lista` })
    await waitFor(() => expect((remove as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(remove)
    await waitFor(() => expect(saveConfig).toHaveBeenLastCalledWith({ guides: [fork] }))
  })
})

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Bot } from 'lucide-react'
import { SettingsHeader } from '../SettingsSection'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'
import { ThemeProvider } from '../../shared/theme/ThemeProvider'
import { ESTILO_STORAGE_KEY } from '../../shared/theme/estilo-visual'
import { THEME_STORAGE_KEY } from '../../shared/theme/theme-storage'
import { SettingsDialogHost } from '../SettingsDialogHost'
import { openSettings } from '../settings-events'
import { SETTINGS_REGISTRY, SETTINGS_WHEN_LABELS } from '../settings-registry'
import { Agentes } from './Agentes'
import { TerminalClaude } from './TerminalClaude'

// As seções reais falam com o processo principal e têm teste próprio: aqui vale o que o tópico monta em volta delas.
vi.mock('../../canvas/components/tools/AgentsFullAccessSection', () => ({ AgentsFullAccessSection: () => <SettingsHeader icon={Bot} title="Agentes nascem com acesso total" /> }))
vi.mock('../../canvas/components/tools/AgentPermissionsSection', () => ({ AgentPermissionsSection: () => <SettingsHeader icon={Bot} title="O que os agentes fazem sem perguntar" /> }))
vi.mock('../KeepAgentsAliveField', () => ({ KeepAgentsAliveField: () => <SettingsHeader icon={Bot} title="Manter os agentes vivos" /> }))
vi.mock('../../canvas/components/tools/QuickQuestionSettingsSection', () => ({
  QuickQuestionSettingsSection: () => <SettingsHeader icon={Bot} title="Pergunta rápida" />,
  QuickQuestionModelFields: () => <SettingsHeader icon={Bot} title="Pergunta rápida: modelo e esforço" />,
}))
vi.mock('../../shared/system-design/SystemDesignSettingsSection', () => ({ SystemDesignSettingsSection: () => <SettingsHeader icon={Bot} title="System Design" /> }))
vi.mock('../InstrucoesAgentes', () => ({
  QualityStandardField: () => (
    <div>
      <SettingsHeader icon={Bot} title="Padrão de qualidade" />
      <div data-settings-id="workflow">Workflow (subopção)</div>
    </div>
  ),
  PromptField: ({ label }: { label: string }) => <SettingsHeader icon={Bot} title={label} />,
}))
vi.mock('../../canvas/components/tools/ClaudeTerminalScrollSection', () => ({ ClaudeTerminalScrollSection: () => <SettingsHeader icon={Bot} title="Modo clássico do Claude" /> }))
vi.mock('../../canvas/components/tools/ClaudeConfigDefaultsSection', () => ({ ClaudeConfigDefaultsSection: () => <SettingsHeader icon={Bot} title="Padrões do Claude" /> }))

const reset = vi.hoisted(() => vi.fn())
vi.mock('../../onboarding/onboarding-store-proxy', () => ({ onboardingStore: { reset } }))
// O botão de reiniciar tem teste próprio; aqui só importa quando ele aparece.
vi.mock('../../shared/graphics/RelaunchButton', () => ({ RelaunchButton: () => <button type="button">Reiniciar agora</button> }))

type Updates = NonNullable<NonNullable<typeof window.felixo>['updates']>
type UpdateStatusValue = Parameters<Parameters<Updates['onStatus']>[0]>[0]

function stubBridge(overrides: { supported?: boolean; autoOpen?: boolean; status?: UpdateStatusValue } = {}) {
  // Cada campo que usa `useUpdateStatus` assina o próprio fluxo: o teste empurra o status para todos.
  const subscribers = new Set<(status: UpdateStatusValue) => void>()
  const pushStatus = { current: (next: UpdateStatusValue) => subscribers.forEach((callback) => callback(next)) }
  const status: UpdateStatusValue = overrides.status ?? {
    state: 'idle',
    message: 'Aplicativo atualizado.',
    updatedAt: '2026-12-10T10:00:00.000Z',
    autoDownload: true,
    lastCheckedAt: '2026-12-10T09:30:00.000Z',
  }
  const felixo = {
    getVersion: vi.fn(async () => '0.1.500-test'),
    settings: { setTheme: vi.fn(), getTheme: vi.fn(async () => null) },
    autostart: {
      getConfig: vi.fn(async () => ({ ok: true, config: { supported: true, enabled: false } })),
      setEnabled: vi.fn(async (enabled: boolean) => ({ ok: true, supported: true, enabled })),
    },
    routines: {
      list: vi.fn(async () => ({
        ok: true,
        rotinas: [{ id: 'r-00000001', nome: 'OBS', oque: 'Abrir C:\\obs.exe', quando: 'Toda vez que você entrar no computador', pausada: false, concluida: false, noSistema: true, proxima: null, ultima: null }],
      })),
      remove: vi.fn(async () => ({ ok: true, rotinas: [] })),
      setPaused: vi.fn(async () => ({ ok: true, rotinas: [] })),
    },
    systemRecipes: {
      history: vi.fn(async () => ({ ok: true, mudancas: [] as unknown[] })),
      undo: vi.fn(async () => ({ ok: true, mudancas: [] as unknown[] })),
    },
    agentsAfterUpdate: {
      get: vi.fn(async () => ({ ok: true, enabled: true, continueNow: false })),
      set: vi.fn(async (enabled: boolean) => ({ ok: true, enabled, continueNow: false })),
    },
    closeBehavior: {
      get: vi.fn(async () => ({ ok: true, behavior: 'tray' as const, supported: overrides.supported ?? true })),
      set: vi.fn(async (behavior: 'tray' | 'quit') => ({ ok: true, behavior, supported: true })),
    },
    cliSetup: {
      getAutoInstall: vi.fn(async () => ({ ok: true, enabled: true })),
      setAutoInstall: vi.fn(async (enabled: boolean) => ({ ok: true, enabled })),
    },
    onboarding: {
      getAutoOpen: vi.fn(async () => ({ ok: true, autoOpen: overrides.autoOpen ?? true })),
      setAutoOpen: vi.fn(async (autoOpen: boolean) => ({ ok: true, autoOpen })),
    },
    updates: {
      getStatus: vi.fn(async () => ({ ok: true, status })),
      check: vi.fn(async () => ({ ok: true })),
      install: vi.fn(async () => ({ ok: true })),
      download: vi.fn(async () => ({ ok: true })),
      setAutoDownload: vi.fn(async () => ({ ok: true })),
      onStatus: vi.fn((callback: (status: UpdateStatusValue) => void) => {
        subscribers.add(callback)
        return () => subscribers.delete(callback)
      }),
    },
  }
  ;(window as unknown as { felixo: unknown }).felixo = felixo
  return { felixo, pushStatus }
}

function mountSettings() {
  return render(
    <ThemeProvider>
      <SettingsDialogHost />
    </ThemeProvider>,
  )
}

async function abrir(topico: 'geral' | 'aparencia', configuracao?: Parameters<typeof openSettings>[1]) {
  act(() => openSettings(topico, configuracao))
  const dialog = await screen.findByRole('dialog', { name: 'Configurações' }, { timeout: 10_000 })
  const view = await waitFor(() => {
    const element = dialog.querySelector<HTMLElement>(`[data-settings-topic="${topico}"]`)
    if (!element || !element.querySelector('[data-settings-id]')) throw new Error('tópico ainda carregando')
    return element
    // O tópico é um chunk lazy: o primeiro import pode passar de 1 s com a máquina ocupada.
  }, { timeout: 10_000 })
  return { dialog, view }
}

beforeEach(() => {
  instalarLocalStorageEmMemoria()
  HTMLElement.prototype.scrollIntoView = vi.fn()
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(() => [{}] as unknown as DOMRectList)
  window.matchMedia = vi.fn(() => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
  reset.mockClear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (window as unknown as { felixo?: unknown }).felixo
})

const ids = (container: HTMLElement) => Array.from(container.querySelectorAll('[data-settings-id]')).map((node) => node.getAttribute('data-settings-id'))
const entry = (id: string) => SETTINGS_REGISTRY.find((item) => item.id === id)

describe('tópico Agentes', () => {
  it('mostra o que o plano manda para ele e deixa o avançado atrás de "Mostrar opções avançadas"', () => {
    const { container } = render(<Agentes />)

    const advanced = container.querySelector<HTMLElement>('[data-settings-advanced]')
    expect(advanced?.hidden).toBe(true)
    const visible = ids(container).filter((id) => !advanced?.contains(container.querySelector(`[data-settings-id="${id}"]`)))
    expect(visible).toEqual(['agentes-acesso-total', 'sessoes-do-celular', 'agentes-sem-perguntar', 'pergunta-rapida', 'padrao-de-qualidade', 'workflow', 'system-design'])
    // O Workflow é subopção do padrão de qualidade: aparece dentro dele, logo depois, e não no bloco avançado.
    expect(screen.getByText('Workflow (subopção)')).toBeTruthy()
    expect(ids(advanced as HTMLElement)).toEqual(['agentes-sempre-vivos', 'pergunta-rapida-modelo', 'instrucao-arquivo', 'instrucao-bootstrap'])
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
    expect(within(container).getByText('Modo clássico do Claude')).toBeTruthy()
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

describe('tópico Aparência', () => {
  it('o Zoom pede o passo ao processo principal e mostra a porcentagem quando a janela muda', async () => {
    let factor = 1
    const apply = vi.fn()
    const { felixo } = stubBridge()
    Object.assign(felixo, { windowZoom: { getFactor: () => factor, apply } })
    mountSettings()
    const { dialog } = await abrir('aparencia')
    const group = within(dialog).getByRole('group', { name: 'Zoom da interface' })

    fireEvent.click(within(group).getByRole('button', { name: 'Aumentar zoom' }))
    fireEvent.click(within(group).getByRole('button', { name: 'Diminuir zoom' }))
    fireEvent.click(within(group).getByRole('button', { name: 'Voltar a 100%' }))
    expect(apply.mock.calls).toEqual([['in'], ['out'], ['reset']])

    expect(within(group).getByRole('status').textContent).toBe('100%')
    factor = 1.0954
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(within(group).getByRole('status').textContent).toBe('110%')
  })

  it('Estilo e Tema são escolhas separadas: trocar o estilo grava, vale na hora e não mexe no tema', async () => {
    stubBridge()
    mountSettings()
    const { view } = await abrir('aparencia')
    const temaAntes = document.documentElement.dataset.theme

    const estilos = within(view).getByRole('radiogroup', { name: 'Estilo' })
    const opcoes = within(estilos).getAllByRole<HTMLInputElement>('radio')
    expect(opcoes.map((opcao) => [opcao.value, opcao.checked])).toEqual([
      ['colorido', true], ['preto-e-branco', false], ['discreto', false], ['classico', false],
    ])
    fireEvent.click(within(estilos).getByRole('radio', { name: 'Clássico' }))

    expect(window.localStorage.getItem(ESTILO_STORAGE_KEY)).toBe('classico')
    expect(document.documentElement.dataset.visual).toBe('classico')
    expect(within(estilos).getByRole<HTMLInputElement>('radio', { name: 'Clássico' }).checked).toBe(true)
    expect(document.documentElement.dataset.theme).toBe(temaAntes)

    fireEvent.click(within(estilos).getByRole('radio', { name: 'Colorido' }))
  })

  it('tem o Tema com a opção "Sistema", que grava ao mudar e mostra o que vale agora', async () => {
    stubBridge()
    mountSettings()
    const { view } = await abrir('aparencia')

    const secao = view.querySelector('[data-settings-id="tema"]')
    expect(secao).not.toBeNull()
    expect(within(secao as HTMLElement).getByText(SETTINGS_WHEN_LABELS.agora)).toBeTruthy()

    const temas = within(view).getByRole('radiogroup', { name: 'Tema' })
    for (const nome of ['Sistema', 'Escuro', 'Claro', 'Alto contraste']) expect(within(temas).getByRole('radio', { name: nome })).toBeTruthy()
    fireEvent.click(within(temas).getByRole('radio', { name: 'Sistema' }))

    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('system')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(within(secao as HTMLElement).getByRole('status').textContent).toMatch(/Seguindo o tema do sistema: agora escuro/)
  })
})

describe('tópico Geral', () => {
  it('tem as dez configurações visíveis, cada uma com o selo "quando vale" do registro, e o avançado escondido', async () => {
    stubBridge()
    mountSettings()
    const { view } = await abrir('geral')

    const visiveis = SETTINGS_REGISTRY.filter((entry) => entry.topico === 'geral' && !entry.avancada)
    expect(visiveis).toHaveLength(10)
    for (const entry of visiveis) {
      const secao = view.querySelector<HTMLElement>(`[data-settings-id="${entry.id}"]`)
      expect(secao, entry.id).not.toBeNull()
      expect(await within(secao as HTMLElement).findByText(SETTINGS_WHEN_LABELS[entry.quandoVale]), entry.id).toBeTruthy()
      expect((secao as HTMLElement).closest('[data-settings-advanced]'), entry.id).toBeNull()
    }

    const avancado = view.querySelector<HTMLElement>('[data-settings-advanced]')
    expect(avancado?.hidden).toBe(true)
    expect(within(view).getByRole('button', { name: 'Mostrar opções avançadas' }).getAttribute('aria-expanded')).toBe('false')
    expect(avancado?.querySelector('[data-settings-id="atualizacoes-baixar-sozinho"]')).not.toBeNull()
  })

  it('Rotinas lista o que o app criou e remove pelo botão com nome', async () => {
    const { felixo } = stubBridge()
    mountSettings()
    const { view } = await abrir('geral')
    const secao = view.querySelector<HTMLElement>('[data-settings-id="rotinas"]') as HTMLElement

    fireEvent.click(await within(secao).findByRole('button', { name: 'Remover a rotina OBS' }))

    await waitFor(() => expect(felixo.routines.remove).toHaveBeenCalledWith('r-00000001'))
    expect(await within(secao).findByText(/Nenhuma rotina/)).toBeTruthy()
  })

  it('Ajustes do sistema lista o que o app mudou e desfaz pelo botão com nome', async () => {
    const { felixo } = stubBridge()
    const mudanca = { id: 's-00000001', titulo: 'Tema', de: 'claro', para: 'escuro', em: '2026-12-22T12:00:00.000Z', origem: '/proj', ok: true }
    felixo.systemRecipes.history.mockResolvedValue({ ok: true, mudancas: [mudanca] })
    felixo.systemRecipes.undo.mockResolvedValue({ ok: true, mudancas: [{ ...mudanca, desfeito: '2026-12-22T12:05:00.000Z' }] })
    mountSettings()
    const { view } = await abrir('geral')
    const secao = view.querySelector<HTMLElement>('[data-settings-id="ajustes-do-sistema"]') as HTMLElement

    fireEvent.click(await within(secao).findByRole('button', { name: 'Desfazer Tema: claro → escuro' }))

    await waitFor(() => expect(felixo.systemRecipes.undo).toHaveBeenCalledWith('s-00000001'))
    expect(await within(secao).findByText(/Desfeita/)).toBeTruthy()
    expect(within(secao).queryByRole('button', { name: /Desfazer Tema/ })).toBeNull()
  })

  it('desligar a instalação automática das CLIs grava e diz o que deixa de funcionar', async () => {
    const { felixo } = stubBridge()
    mountSettings()
    const { view } = await abrir('geral')
    const secao = view.querySelector<HTMLElement>('[data-settings-id="clis-instalacao-automatica"]') as HTMLElement
    const chave = await within(secao).findByRole('switch', { name: 'Instalar e atualizar as CLIs sozinho' })
    expect(within(secao).queryByText(/não instala as CLIs que faltam/)).toBeNull()

    fireEvent.click(chave)

    await waitFor(() => expect(felixo.cliSetup.setAutoInstall).toHaveBeenCalledWith(false))
    expect(await within(secao).findByText(/não instala as CLIs que faltam/)).toBeTruthy()
    expect(chave.getAttribute('aria-checked')).toBe('false')
  })

  it('Idioma diz que as telas mudam na hora', async () => {
    stubBridge()
    mountSettings()
    const { view } = await abrir('geral')
    const secao = view.querySelector<HTMLElement>('[data-settings-id="idioma"]') as HTMLElement
    expect(within(secao).getByText(/As telas mudam na hora/)).toBeTruthy()
  })

  it('"Ao fechar a janela" lê do processo principal e grava ao mudar, sem recarregar', async () => {
    const { felixo } = stubBridge()
    mountSettings()
    const { view } = await abrir('geral')

    const select = await within(view).findByRole('combobox', { name: 'Ao fechar a janela' })
    expect(select.textContent).toMatch(/Esconder na bandeja/)
    fireEvent.click(select)
    fireEvent.click(screen.getByRole('option', { name: /Encerrar o app/ }))

    await waitFor(() => expect(felixo.closeBehavior.set).toHaveBeenCalledWith('quit'))
    await waitFor(() => expect(within(view).getByRole('combobox', { name: 'Ao fechar a janela' }).textContent).toMatch(/Encerrar o app/))
  })

  it('"Ao fechar a janela" não muda a escolha mostrada quando a gravação falha, e diz por quê', async () => {
    const { felixo } = stubBridge()
    felixo.closeBehavior.set.mockResolvedValue({ ok: false, message: 'Não foi possível salvar o que fazer ao fechar a janela.' } as never)
    mountSettings()
    const { view } = await abrir('geral')

    fireEvent.click(await within(view).findByRole('combobox', { name: 'Ao fechar a janela' }))
    fireEvent.click(screen.getByRole('option', { name: /Encerrar o app/ }))

    expect((await within(view).findByRole('alert')).textContent).toMatch(/Não foi possível salvar/)
    expect(within(view).getByRole('combobox', { name: 'Ao fechar a janela' }).textContent).toMatch(/Esconder na bandeja/)
  })

  it('"Depois de atualizar" vem ligado, grava ao mudar e, se a gravação falha, volta e diz por quê', async () => {
    const { felixo } = stubBridge()
    mountSettings()
    const { view } = await abrir('geral')
    const chave = () => within(view).getByRole('switch', { name: 'Depois de atualizar, continuar os agentes sozinho' })
    await waitFor(() => expect((chave() as HTMLButtonElement).disabled).toBe(false))
    expect(chave().getAttribute('aria-checked')).toBe('true')

    felixo.agentsAfterUpdate.set.mockResolvedValueOnce({ ok: false, message: 'Disco cheio.' } as never)
    fireEvent.click(chave())
    expect((await within(view).findByRole('alert')).textContent).toBe('Disco cheio.')
    expect(chave().getAttribute('aria-checked')).toBe('true')

    fireEvent.click(chave())
    await waitFor(() => expect(chave().getAttribute('aria-checked')).toBe('false'))
    expect(felixo.agentsAfterUpdate.set).toHaveBeenLastCalledWith(false)
  })

  it('sem bandeja (macOS, dev) "Ao fechar a janela" explica em vez de oferecer uma escolha que não faz nada', async () => {
    stubBridge({ supported: false })
    mountSettings()
    const { view } = await abrir('geral')
    await within(view).findByText(/fechar a janela sempre encerra o app e os agentes/)
    expect(within(view).queryByRole('combobox', { name: 'Ao fechar a janela' })).toBeNull()
  })

  it('"Abrir o tutorial no primeiro uso" grava ao mudar e só então oferece o "Reiniciar agora"', async () => {
    const { felixo } = stubBridge()
    mountSettings()
    const { view } = await abrir('geral')

    const chave = await within(view).findByRole('switch', { name: 'Abrir o tutorial no primeiro uso' })
    expect(chave.getAttribute('aria-checked')).toBe('true')
    expect(within(view).queryByRole('button', { name: 'Reiniciar agora' })).toBeNull()

    fireEvent.click(chave)

    await waitFor(() => expect(felixo.onboarding.setAutoOpen).toHaveBeenCalledWith(false))
    await waitFor(() => expect(chave.getAttribute('aria-checked')).toBe('false'))
    expect(within(view).getByRole('button', { name: 'Reiniciar agora' })).toBeTruthy()
  })

  it('"Redefinir tutoriais" pede confirmação na tela, fecha as Configurações e só então redefine', async () => {
    stubBridge()
    mountSettings()
    const { view } = await abrir('geral')

    fireEvent.click(within(view).getByRole('button', { name: 'Redefinir tutoriais' }))
    expect(reset).not.toHaveBeenCalled()
    // Teclado: o botão usado some, então o foco vai para o Cancelar e volta ao gatilho.
    expect(document.activeElement).toBe(within(view).getByRole('button', { name: 'Cancelar' }))
    fireEvent.click(within(view).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(document.activeElement).toBe(within(view).getByRole('button', { name: 'Redefinir tutoriais' })))

    fireEvent.click(within(view).getByRole('button', { name: 'Redefinir tutoriais' }))
    fireEvent.click(within(view).getByRole('button', { name: 'Redefinir e abrir' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(reset).toHaveBeenCalledTimes(1))
  })

  it('Atualizações mostra versão e última verificação, e Verificar agora chama o processo principal', async () => {
    const { felixo } = stubBridge()
    mountSettings()
    const { view } = await abrir('geral')

    const secao = view.querySelector<HTMLElement>('[data-settings-id="atualizacoes"]') as HTMLElement
    await within(secao).findByText('0.1.500-test')
    expect(within(secao).getByText(/2026|26/)).toBeTruthy()
    expect(within(secao).queryByRole('button', { name: 'Baixar agora' })).toBeNull()

    const verificar = await waitFor(() => {
      const button = within(secao).getByRole('button', { name: 'Verificar agora' })
      expect((button as HTMLButtonElement).disabled).toBe(false)
      return button
    })
    fireEvent.click(verificar)
    await waitFor(() => expect(felixo.updates.check).toHaveBeenCalledTimes(1))
  })

  it('Atualizações: "Baixar agora" só aparece com versão encontrada e download automático desligado', async () => {
    const { felixo, pushStatus } = stubBridge()
    mountSettings()
    const { view } = await abrir('geral')
    const secao = view.querySelector<HTMLElement>('[data-settings-id="atualizacoes"]') as HTMLElement
    await within(secao).findByText('0.1.500-test')

    act(() =>
      pushStatus.current({ state: 'available', message: 'Atualização 9.9.9 encontrada.', updatedAt: '2026-12-10T10:00:00.000Z', version: '9.9.9', autoDownload: true }),
    )
    expect(within(secao).queryByRole('button', { name: 'Baixar agora' })).toBeNull()

    act(() =>
      pushStatus.current({ state: 'available', message: 'Atualização 9.9.9 encontrada.', updatedAt: '2026-12-10T10:00:00.000Z', version: '9.9.9', autoDownload: false }),
    )
    fireEvent.click(within(secao).getByRole('button', { name: 'Baixar agora' }))
    await waitFor(() => expect(felixo.updates.download).toHaveBeenCalledTimes(1))
  })

  it('"Baixar automaticamente" (avançado) reflete o processo principal e grava ao mudar', async () => {
    const { felixo } = stubBridge()
    mountSettings()
    const { view } = await abrir('geral')
    fireEvent.click(within(view).getByRole('button', { name: 'Mostrar opções avançadas' }))

    const chave = await waitFor(() => {
      const element = within(view).getByRole('switch', { name: 'Baixar atualizações automaticamente' })
      expect((element as HTMLButtonElement).disabled).toBe(false)
      return element
    })
    expect(chave.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(chave)
    await waitFor(() => expect(felixo.updates.setAutoDownload).toHaveBeenCalledWith(false))
  })

  it('a busca por uma opção avançada abre o "Mostrar opções avançadas" e leva o foco até ela', async () => {
    stubBridge()
    mountSettings()
    const { dialog, view } = await abrir('geral')
    const avancado = view.querySelector<HTMLElement>('[data-settings-advanced]') as HTMLElement
    expect(avancado.hidden).toBe(true)

    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Buscar configurações' }), { target: { value: 'baixar automaticamente' } })
    fireEvent.click(within(dialog).getByRole('button', { name: /^Baixar atualizações automaticamente/ }))

    const secao = dialog.querySelector('[data-settings-id="atualizacoes-baixar-sozinho"]')
    await waitFor(() => expect(document.activeElement).toBe(secao))
    expect(avancado.hidden).toBe(false)
  })
})

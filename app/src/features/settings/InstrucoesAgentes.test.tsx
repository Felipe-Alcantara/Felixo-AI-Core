// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PromptField, QualityStandardField } from './InstrucoesAgentes'
import { onSettingsPromptSaved, type SettingsPromptSaved } from './settings-events'

type Canvas = {
  getQualityStandard: ReturnType<typeof vi.fn>
  setQualityStandard: ReturnType<typeof vi.fn>
}

let canvas: Canvas
let saved: SettingsPromptSaved[]
let stopListening: () => void

beforeEach(() => {
  saved = []
  stopListening = onSettingsPromptSaved((event) => saved.push(event))
  canvas = {
    getQualityStandard: vi.fn(async () => ({ ok: true, prompt: null, enabled: true, workflowEnabled: false })),
    setQualityStandard: vi.fn(async () => ({ ok: true })),
  }
  ;(window as unknown as { felixo: unknown }).felixo = {
    canvas,
    systemDesign: { getConfig: vi.fn(async () => ({ ok: false })) },
  }
})

afterEach(() => {
  stopListening()
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

const workflowSwitch = () => screen.getByRole('switch', { name: 'Incluir o Workflow no contexto inicial' })
const notionSwitch = () => screen.getByRole('switch', { name: 'Incluir o complemento do Notion' })
const qualitySwitch = () => screen.getByRole('switch', { name: 'Sempre lembrar o agente do padrão de qualidade' })

async function renderQuality() {
  render(<QualityStandardField />)
  await waitFor(() => expect(canvas.getQualityStandard).toHaveBeenCalled())
}

describe('padrão de qualidade com o Workflow como subopção', () => {
  it('o Workflow grava ao mudar, pela mesma chamada do padrão de qualidade, e avisa o canvas', async () => {
    await renderQuality()
    expect(workflowSwitch().getAttribute('aria-checked')).toBe('false')

    fireEvent.click(workflowSwitch())

    await waitFor(() => expect(canvas.setQualityStandard).toHaveBeenCalledWith({ workflowEnabled: true }))
    expect(workflowSwitch().getAttribute('aria-checked')).toBe('true')
    // Sem botão Salvar para o interruptor: o canvas já recebe o valor novo.
    await waitFor(() => expect(saved.at(-1)).toMatchObject({ kind: 'quality', value: { workflowEnabled: true } }))
  })

  it('o complemento do Notion nasce desligado, só libera com o Workflow ligado e grava a própria chave', async () => {
    await renderQuality()
    expect(notionSwitch().getAttribute('aria-checked')).toBe('false')
    expect(notionSwitch().hasAttribute('disabled')).toBe(true)

    fireEvent.click(workflowSwitch())
    await waitFor(() => expect(notionSwitch().hasAttribute('disabled')).toBe(false))
    fireEvent.click(notionSwitch())

    await waitFor(() => expect(canvas.setQualityStandard).toHaveBeenLastCalledWith({ workflowNotionEnabled: true }))
    expect(notionSwitch().getAttribute('aria-checked')).toBe('true')
    await waitFor(() => expect(saved.at(-1)).toMatchObject({ kind: 'quality', value: { workflowNotionEnabled: true } }))
  })

  it('o liga/desliga do padrão de qualidade também grava ao mudar, e sem ele o Workflow não vale', async () => {
    await renderQuality()
    fireEvent.click(qualitySwitch())

    await waitFor(() => expect(canvas.setQualityStandard).toHaveBeenCalledWith({ enabled: false }))
    expect(workflowSwitch().hasAttribute('disabled')).toBe(true)
    await waitFor(() => expect(saved.at(-1)).toMatchObject({ kind: 'quality', value: { enabled: false } }))
  })

  it('recusa do processo principal devolve o interruptor e mostra o erro, sem avisar o canvas', async () => {
    await renderQuality()
    canvas.setQualityStandard.mockResolvedValueOnce({ ok: false, message: 'Banco indisponível.' })

    fireEvent.click(workflowSwitch())

    expect((await screen.findByRole('alert')).textContent).toBe('Banco indisponível.')
    expect(workflowSwitch().getAttribute('aria-checked')).toBe('false')
    expect(saved).toEqual([])
  })

  it('o texto longo tem Salvar e avisa a edição não salva; o rascunho não vai no liga/desliga', async () => {
    await renderQuality()
    const area = screen.getByRole('textbox', { name: 'Texto do padrão de qualidade' })
    const notice = () => document.querySelector('[data-settings-unsaved]')
    expect(notice()).toBeNull()

    fireEvent.change(area, { target: { value: 'Sempre rode os testes antes de entregar.' } })
    expect(notice()?.textContent).toContain('Edição não salva')

    fireEvent.click(qualitySwitch())
    await waitFor(() => expect(canvas.setQualityStandard).toHaveBeenCalledWith({ enabled: false }))
    // O que o canvas recebe é o texto gravado (nenhum), não o rascunho.
    await waitFor(() => expect(saved.at(-1)).toMatchObject({ value: { prompt: '', enabled: false } }))
    fireEvent.click(qualitySwitch())
    await waitFor(() => expect(canvas.setQualityStandard).toHaveBeenLastCalledWith({ enabled: true }))

    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(canvas.setQualityStandard).toHaveBeenLastCalledWith({ prompt: 'Sempre rode os testes antes de entregar.' }))
    await waitFor(() => expect(notice()).toBeNull())
    expect(saved.at(-1)).toMatchObject({ kind: 'quality', value: { prompt: 'Sempre rode os testes antes de entregar.', enabled: true } })
  })
})

describe('instrução de arquivo ligado', () => {
  const props = {
    label: 'Instrução de teste',
    help: 'Ajuda.',
    defaultValue: 'Leia {{path}} como {{agent}}.',
    load: () => Promise.resolve({ ok: true, prompt: null }),
  }

  it('texto sem {{path}} não é gravado e a tela mantém o que a pessoa digitou', async () => {
    const persist = vi.fn(async () => ({ ok: true }))
    render(<PromptField {...props} persist={persist} />)
    const area = screen.getByLabelText('Instrução de teste')

    fireEvent.change(area, { target: { value: 'Leia o arquivo.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))

    expect((await screen.findByRole('alert')).textContent).toContain('{{path}}')
    expect(persist).not.toHaveBeenCalled()
    expect((area as HTMLTextAreaElement).value).toBe('Leia o arquivo.')
  })

  it('Salvar grava e some com o aviso; "Padrão" apaga a personalização (grava null)', async () => {
    const persist = vi.fn(async () => ({ ok: true }))
    const onSaved = vi.fn()
    render(<PromptField {...props} persist={persist} onSaved={onSaved} />)

    fireEvent.change(screen.getByLabelText('Instrução de teste'), { target: { value: 'Abra {{path}} ({{agent}}).' } })
    expect(document.querySelector('[data-settings-unsaved]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(persist).toHaveBeenCalledWith('Abra {{path}} ({{agent}}).'))
    await waitFor(() => expect(document.querySelector('[data-settings-unsaved]')).toBeNull())

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Padrão' }))
    })
    await waitFor(() => expect(persist).toHaveBeenLastCalledWith(null))
    expect(onSaved).toHaveBeenLastCalledWith(props.defaultValue)
  })
})

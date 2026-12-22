// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StorybookBadge } from './StorybookBadge'

const flush = () => act(async () => new Promise((ok) => setTimeout(ok, 0)))

function responder(estado: string | null) {
  const storybook = vi.fn(async () => ({ ok: true, storybook: estado ? { pasta: '/projeto', porta: 6006, estado } : null }))
  window.felixo = { mcp: { storybook } } as unknown as typeof window.felixo
  return storybook
}

describe('selo do Storybook no bloco do agente', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    delete window.felixo
  })

  it.each([
    ['fechado', 'Storybook fechado', 'npm', ['run', 'storybook']],
    ['sem-addon', 'Ligar Storybook', 'npx', ['storybook', 'add', '@storybook/addon-mcp']],
  ])('%s: pergunta antes e só roda o comando com o sim', async (estado, selo, command, args) => {
    responder(estado)
    const onRun = vi.fn()
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    const { getByRole } = render(<StorybookBadge command="claude" cwd="/projeto/src" onRun={onRun} />)
    await flush()

    const botao = getByRole('button')
    expect(botao.textContent).toBe(selo)
    fireEvent.click(botao)
    expect(onRun).not.toHaveBeenCalled()
    fireEvent.click(botao)
    expect(confirmar).toHaveBeenCalledTimes(2)
    expect(onRun).toHaveBeenCalledWith({ label: 'Storybook', command, args, cwd: '/projeto' })
  })

  it('sem nada a avisar não aparece, e terminal comum nem pergunta', async () => {
    const storybook = responder('pronto')
    const { queryByRole } = render(
      <>
        <StorybookBadge command="codex" cwd="/projeto" />
        <StorybookBadge command="bash" cwd="/projeto" />
      </>,
    )
    await flush()
    expect(queryByRole('button')).toBeNull()
    expect(storybook).toHaveBeenCalledTimes(1)
  })
})

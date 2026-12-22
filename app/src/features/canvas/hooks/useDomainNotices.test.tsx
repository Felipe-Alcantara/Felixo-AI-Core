// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NotificationsPanel } from '../components/NotificationsPanel'
import { useDomainNotices } from './useDomainNotices'

const AVISO = { dominio: 'exemplo.com.br', venceEm: '2027-04-12T02:54:57Z', dias: 30, chave: '2027-04-12:30' }
const nada = () => {}

function Sino() {
  const dominios = useDomainNotices()
  return (
    <NotificationsPanel
      nodes={[]}
      notifications={[]}
      updateItem={null}
      dominiosItem={dominios}
      volume={1}
      onClose={nada}
      onFocusNode={nada}
      onExpandNode={nada}
      onMarkRead={nada}
      onMarkAllRead={nada}
      onRemove={nada}
      onClearRead={nada}
      onToggleMuted={nada}
    />
  )
}

describe('aviso de vencimento no sino', () => {
  afterEach(() => {
    cleanup()
    delete window.felixo
  })

  it('mostra o domínio a 30 dias do vencimento, com o painel à mão, e some depois do "Já vi"', async () => {
    const api = {
      conferir: vi.fn(async () => ({ ok: true, avisos: [AVISO] })),
      marcarVisto: vi.fn(async () => ({ ok: true, avisos: [] })),
    }
    window.felixo = { dominios: api } as unknown as typeof window.felixo
    render(<Sino />)
    await act(async () => {})

    expect(screen.getByRole('status').textContent).toContain('exemplo.com.br vence em 30 dias')
    expect(screen.getByRole('status').textContent).toContain('12/04/2027')
    expect(screen.getByRole('link', { name: 'Abrir o Registro.br' }).getAttribute('href')).toBe('https://registro.br')
    expect(screen.queryByText('Nenhum agente aguardando ação.')).toBeNull()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Já vi o aviso de exemplo.com.br' }))
    })
    expect(api.marcarVisto).toHaveBeenCalledWith('exemplo.com.br', '2027-04-12:30')
    expect(screen.queryByRole('status')).toBeNull()
  })
})

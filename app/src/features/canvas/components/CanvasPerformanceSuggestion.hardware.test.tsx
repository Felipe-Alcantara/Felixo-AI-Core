// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { HardwareNotices } from '../../shared/hardware/HardwareNotices'
import { CanvasPerformanceSuggestion } from './CanvasPerformanceSuggestion'

vi.mock('../terminal/terminal-session-context', () => ({ useSessionSnapshots: () => ({}) }))
vi.mock('../../shared/graphics/gpu-status-store', () => ({ useGpuStatus: () => null, acknowledgeGpuFallback: vi.fn() }))
vi.mock('../../shared/performance/performance-mode-context', () => ({
  usePerformanceMode: () => ({ performanceMode: false, setPerformanceMode: vi.fn(), recoveryNotice: false, dismissRecoveryNotice: vi.fn() }),
}))

afterEach(() => {
  cleanup()
  delete (window as { felixo?: unknown }).felixo
})

it('em máquina de poucas CPUs com o canvas carregado aparece uma sugestão só, e responder encerra as duas', async () => {
  const perfil = { logicalCpuCount: 2, lowCpu: true, lowCpuThreshold: 4, suggestPerformanceMode: true }
  Object.assign(window, { felixo: { hardware: { getProfile: () => Promise.resolve(perfil) } } })
  render(<><HardwareNotices /><CanvasPerformanceSuggestion nodeCount={300} hydrated /></>)

  await screen.findByText(/Este computador tem 2/)
  // A do canvas sai no render seguinte ao aviso de hardware se registrar.
  await waitFor(() => expect(screen.getAllByText('Ligar o Modo Performance?')).toHaveLength(1))

  fireEvent.click(screen.getByRole('button', { name: 'Agora não' }))
  expect(screen.queryByText('Ligar o Modo Performance?')).toBeNull()
})

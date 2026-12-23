import { translate } from '../../i18n/i18n-store'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import type { FelixoSelectOption } from '../components/FelixoSelect'

/**
 * Preferência de placa de vídeo, como o processo principal descreve em
 * `graphics:get-config` (`electron/services/gpu-preference-session.cjs`).
 */
export type GpuPreference = 'auto' | 'integrada' | 'dedicada'

export type GpuFallbackReason =
  | 'previous-start-unfinished'
  | 'gpu-disabled'
  | 'vulkan-unavailable'
  | 'gpu-process-gone'
  | 'relaunch-failed'

export type GpuFallback = {
  from: Exclude<GpuPreference, 'auto'>
  reason: GpuFallbackReason
  at: string | null
  detail: string | null
}

export type GpuPreferenceStatus = {
  /** Salva no perfil; vale a partir da próxima abertura. */
  preference: GpuPreference
  /** O que esta abertura aplicou de fato. */
  applied: GpuPreference
  /**
   * Por que esta abertura não aplicou a escolha salva. `relaunch-in-progress`:
   * ela aconteceu enquanto outra reabria o app com o ambiente limpo.
   */
  notApplied: 'software-rendering' | 'unsupported-platform' | 'profile-unwritable' | 'relaunch-in-progress' | null
  sessionOutcome: 'not-guarded' | 'pending' | 'healthy' | 'reverted'
  supported: boolean
  unsupportedReason: string | null
  fallback: GpuFallback | null
  /**
   * Entradas do `getGPUInfo` que não são renderizador por software. No Windows
   * podem incluir NPUs (o Chromium as lista junto): não conte placas por aqui;
   * quem diz se há escolha é `multipleGpus`.
   */
  devices: { vendorId: number; deviceId: number }[]
  multipleGpus: boolean
  /** Opções que não teriam efeito nesta máquina, com o motivo (ver `electron/core/gpu-devices.cjs`). */
  unavailablePreferences?: Partial<Record<Exclude<GpuPreference, 'auto'>, GpuUnavailableReason>>
}

/** macOS com placa NVIDIA: a lista de bugs de driver do Chromium força a placa de baixo consumo. */
export type GpuUnavailableReason = 'macos-nvidia-forced-low-power'

const UNAVAILABLE_REASON_TEXT: Record<GpuUnavailableReason, MessageKey> = {
  'macos-nvidia-forced-low-power': 'gpu.indisponivel.macos',
}

export const GPU_PREFERENCE_OPTIONS: FelixoSelectOption[] = [
  {
    value: 'auto',
    get label() { return translate('gpu.opcao.auto') },
    get description() { return translate('gpu.opcao.autoDesc') },
  },
  {
    value: 'integrada',
    get label() { return translate('gpu.opcao.integrada') },
    get description() { return translate('gpu.opcao.integradaDesc') },
  },
  {
    value: 'dedicada',
    get label() { return translate('gpu.opcao.dedicada') },
    get description() { return translate('gpu.opcao.dedicadaDesc') },
  },
]

const PREFERENCE_LABEL: Record<GpuPreference, MessageKey> = {
  auto: 'gpu.opcao.auto',
  integrada: 'gpu.opcao.integrada',
  dedicada: 'gpu.opcao.dedicadaCurta',
}

export function gpuPreferenceLabel(preference: GpuPreference): string {
  return translate(PREFERENCE_LABEL[preference])
}

export function isGpuPreference(value: string): value is GpuPreference {
  return value === 'auto' || value === 'integrada' || value === 'dedicada'
}

/**
 * A escolha só faz sentido com duas placas ou mais. Com uma só, a opção nem
 * aparece; sem mecanismo no sistema, aparece desligada e com o motivo.
 *
 * Exceção: com uma escolha salva que não é Automático, o campo aparece mesmo
 * sem duas placas (a dedicada desligada no MUX, uma eGPU desconectada, o modo
 * compatível, em que o app não lê as placas), para a pessoa poder voltar para
 * Automático pela tela. No Linux a Dedicada salva continua valendo com uma
 * placa só. Depois de a pessoa salvar (`justSaved`), o campo continua na tela
 * com a confirmação, mesmo que a escolha nova seja Automático.
 */
export function shouldShowGpuChoice(
  status: GpuPreferenceStatus | null | undefined,
  { justSaved = false }: { justSaved?: boolean } = {},
): boolean {
  if (!status) return false
  return status.multipleGpus || status.preference !== 'auto' || justSaved
}

/**
 * Por que só Automático pode ser escolhido nesta abertura, ou `null` quando as
 * três opções valem.
 */
export function describeGpuChoiceLimit(status: GpuPreferenceStatus): string | null {
  if (status.multipleGpus) {
    const reasons = Object.values(status.unavailablePreferences ?? {})
    return reasons.length > 0 ? reasons.map((reason) => translate(UNAVAILABLE_REASON_TEXT[reason])).join(' ') : null
  }
  // Sem duas placas o campo só aparece para desfazer uma escolha salva (ou logo
  // depois de salvar Automático, com a confirmação): com Automático salvo não há
  // mais o que limitar, e o aviso de antes ficaria apontando para uma escolha que
  // a pessoa acabou de tirar.
  if (status.preference === 'auto') return null
  if (status.notApplied === 'software-rendering') {
    return translate('gpu.limite.software')
  }
  if (status.applied === status.preference) {
    return translate('gpu.limite.aplicada')
  }
  return translate('gpu.limite.semDuas')
}

/** O que a opção salva diz de si mesma quando não há duas placas: sem contradizer `describeAppliedGpu`. */
function describeSavedOption(status: GpuPreferenceStatus): string {
  if (status.notApplied === 'software-rendering') return translate('gpu.salva.semEfeito')
  return status.applied === status.preference ? translate('gpu.salva.aplicada') : translate('gpu.salva.proxima')
}

/** As opções do seletor, com as que não valem nesta abertura desligadas e o motivo na descrição. */
export function gpuPreferenceOptions(status: GpuPreferenceStatus): FelixoSelectOption[] {
  return GPU_PREFERENCE_OPTIONS.map((option) => {
    if (option.value === 'auto') return option
    if (!status.multipleGpus) {
      // A escolha salva não é "indisponível": é a que está valendo (ou vai valer).
      if (option.value === status.preference) return { ...option, disabled: true, description: describeSavedOption(status) }
      return { ...option, disabled: true, description: translate('gpu.indisponivelAgora') }
    }
    const unavailable = status.unavailablePreferences?.[option.value as Exclude<GpuPreference, 'auto'>]
    return unavailable ? { ...option, disabled: true, description: translate('gpu.opcao.semEfeito') } : option
  })
}

/** Texto do aviso de volta automática para Automático, em linguagem de quem usa. */
export function describeGpuFallback(fallback: GpuFallback): string {
  const placa = fallback.from === 'dedicada' ? translate('gpu.placaDedicada') : translate('gpu.placaIntegrada')
  const nextStart = translate('gpu.voltaProxima')
  switch (fallback.reason) {
    case 'previous-start-unfinished':
      return translate('gpu.aviso.naoAbriu', { placa })
    case 'gpu-disabled':
      return translate('gpu.aviso.semAceleracao', { placa, proxima: nextStart })
    case 'vulkan-unavailable':
      return translate('gpu.aviso.vulkan', { placa, proxima: nextStart })
    case 'gpu-process-gone':
      return translate('gpu.aviso.caiu', { placa, proxima: nextStart })
    case 'relaunch-failed':
      return translate('gpu.aviso.variaveis', { placa })
  }
}

/** O que esta abertura aplicou, para a pessoa não confundir com o que está salvo. */
export function describeAppliedGpu(status: GpuPreferenceStatus): string {
  if (status.notApplied === 'software-rendering') {
    return translate('gpu.aplicada.software')
  }
  if (status.notApplied === 'profile-unwritable') {
    return translate('gpu.aplicada.perfil')
  }
  if (status.notApplied === 'relaunch-in-progress') {
    return translate('gpu.aplicada.reabrindo', { preferencia: gpuPreferenceLabel(status.preference) })
  }
  const applied = `Nesta abertura: ${gpuPreferenceLabel(status.applied)}.`
  return status.preference === status.applied
    ? applied
    : translate('gpu.aplicada.proxima', { aplicada: applied, preferencia: gpuPreferenceLabel(status.preference) })
}

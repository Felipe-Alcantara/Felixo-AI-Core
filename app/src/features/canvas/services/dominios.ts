import { translate } from '../../i18n/i18n-store'
/** "Meus domínios" (.br): o que o processo principal devolve (ver `electron/services/domains/`) e como se lê. */
export type DominioAcompanhado = {
  dominio: string
  situacao?: 'registrado' | 'nao-registrado' | 'reservado'
  zona?: string | null
  venceEm?: string
  /** Motivo da última consulta ter falhado; a data guardada continua valendo. */
  falha?: string
}

export type AvisoDeDominio = { dominio: string; venceEm: string; dias: number; chave: string }

export type DominiosResposta = {
  ok: boolean
  message?: string
  dominios?: DominioAcompanhado[]
  avisos?: AvisoDeDominio[]
}

/** A lista mudou nas Configurações: o sino confere de novo. */
export const EVENTO_DOMINIOS = 'felixo:dominios-mudou'
export const PAINEL_REGISTRO_BR = 'https://registro.br'

/** A data como o Registro.br a publica, sem converter fuso. */
export const dataBr = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/')

export function textoDoPrazo(dias: number): string {
  if (dias === 0) return translate('blocos.dominios.venceHoje')
  const quantos = translate(Math.abs(dias) === 1 ? 'blocos.dominios.dia' : 'blocos.dominios.dias', { n: Math.abs(dias) })
  return dias < 0 ? translate('blocos.dominios.venceu', { tempo: quantos }) : translate('blocos.dominios.vence', { tempo: quantos })
}

export function resumoDoDominio({ situacao, zona, venceEm, falha }: DominioAcompanhado): string {
  return [
    situacao === 'registrado' ? null : translate('blocos.dominios.naoRegistrado'),
    venceEm ? translate('blocos.dominios.vencimento', { data: dataBr(venceEm) }) : null,
    zona ? `DNS: ${zona}` : translate('blocos.dominios.semDns'),
    falha ? translate('blocos.dominios.consultaFalhou') : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

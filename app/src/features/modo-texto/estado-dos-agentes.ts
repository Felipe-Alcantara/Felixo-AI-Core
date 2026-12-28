import { useCallback, useEffect, useState } from 'react'
import { onlyBackgroundCommandsRunning, parseProgramStatus, subjectFromTitle, titleSaysWorking } from '../canvas/terminal/program-status'
import { ptySessionIdForNode } from '../canvas/terminal/pty-session-id'
import { waitingLabel } from '../canvas/terminal/session-metadata'
import type { SessionActivity, SessionSnapshot } from '../canvas/terminal/terminal-session-api'
import { translate } from '../i18n/i18n-store'

/** O que dá para saber de um terminal só ouvindo a saída dele, sem montar um xterm. */
export type EstadoLeve = {
  vivo: boolean
  codigo?: number
  /** O programa (OSC 7501) ou o título da janela disse. `undefined` = não anuncia. */
  situacao?: 'trabalhando' | 'aguardando' | 'pede' | 'erro'
  pedido?: 'permission' | 'question' | 'auth'
  assunto?: string
}

export type EstadosLeves = Readonly<Record<string, EstadoLeve>>

// shortcut: um anúncio partido entre dois pedaços da saída é perdido; o próximo corrige. Abrir o agente lê a tela inteira.
// eslint-disable-next-line no-control-regex
const ANUNCIO = /\x1b\](7501|0|2);([^\x07\x1b]*)(?:\x07|\x1b\\)/g

/** Atualiza o estado com um pedaço da saída; o mesmo objeto quando nada mudou. */
export function lerSaida(estado: EstadoLeve, dados: string): EstadoLeve {
  // O resto que chega depois do fim não ressuscita o processo.
  if (!estado.vivo || !dados.includes('\x1b]')) return estado
  let novo = estado
  for (const [, codigo, corpo] of dados.matchAll(ANUNCIO)) novo = aplicarAnuncio(novo, codigo, corpo)
  return iguais(estado, novo) ? estado : novo
}

function aplicarAnuncio(estado: EstadoLeve, codigo: string, corpo: string): EstadoLeve {
  if (codigo !== '7501') {
    const situacao = titleSaysWorking(corpo) ? 'trabalhando' : estado.situacao === 'trabalhando' ? 'aguardando' : estado.situacao
    return { ...estado, situacao, assunto: subjectFromTitle(corpo) ?? estado.assunto }
  }
  const relato = parseProgramStatus(corpo)
  // Só o registro raiz manda no estado do bloco.
  if (relato?.type !== 'report' || relato.id !== undefined) return estado
  const situacao = {
    working: onlyBackgroundCommandsRunning(relato.msg) ? 'aguardando' : 'trabalhando',
    idle: 'aguardando',
    done: 'aguardando',
    blocked: 'pede',
    error: 'erro',
  }[relato.state] as EstadoLeve['situacao']
  return { ...estado, situacao, pedido: relato.kind, assunto: relato.title ?? estado.assunto }
}

function iguais(a: EstadoLeve, b: EstadoLeve): boolean {
  return a.vivo === b.vivo && a.codigo === b.codigo && a.situacao === b.situacao && a.pedido === b.pedido && a.assunto === b.assunto
}

/** Estado em palavras. O xterm aberto (`snapshot`) sabe mais e vence. */
export function descreverEstado(snapshot: SessionSnapshot | undefined, leve: EstadoLeve | undefined): string {
  if (snapshot) {
    switch (snapshot.activity) {
      case 'starting': return translate('agentes.estado.iniciando')
      case 'working': return translate('agentes.estado.trabalhando')
      case 'waiting_approval': return waitingLabel(snapshot.blockKind)
      case 'idle': return translate('agentes.estado.aguardando')
      case 'error': return translate('agentes.estado.erro')
      case 'exited': return encerrado(snapshot.exitCode)
    }
  }
  if (!leve) return translate('texto.estado.parado')
  if (!leve.vivo) return encerrado(leve.codigo)
  if (leve.situacao === 'trabalhando') return translate('agentes.estado.trabalhando')
  if (leve.situacao === 'pede') return waitingLabel(leve.pedido)
  if (leve.situacao === 'erro') return translate('agentes.estado.erro')
  if (leve.situacao === 'aguardando') return translate('agentes.estado.aguardando')
  return translate('texto.estado.rodando')
}

const encerrado = (codigo?: number) => `${translate('agentes.estado.encerrado')}${codigo === undefined ? '' : ` (${codigo})`}`

/** Tem processo de pé agora? */
export function estaVivo(snapshot: SessionSnapshot | undefined, leve: EstadoLeve | undefined): boolean {
  if (snapshot) return snapshot.activity !== 'exited' && snapshot.activity !== 'error'
  return leve?.vivo === true
}

/** A mesma situação no vocabulário do store, para o ponto de salvamento (`workMark`). `undefined` = não se sabe. */
export function atividadeLeve(leve: EstadoLeve | undefined): SessionActivity | undefined {
  if (!leve?.vivo) return undefined
  if (leve.situacao === 'trabalhando') return 'working'
  if (leve.situacao === 'pede') return 'waiting_approval'
  return leve.situacao === 'aguardando' ? 'idle' : undefined
}

const PREFIXO = ptySessionIdForNode('')

/**
 * O estado dos terminais que já estavam de pé quando o modo texto abriu, ouvindo a saída deles. Quem é
 * aberto aqui tem o snapshot do store. Só renderiza quando um estado muda.
 */
export function useEstadosLeves() {
  const [estados, setEstados] = useState<EstadosLeves>({})
  useEffect(() => {
    const pty = window.felixo?.pty
    if (!pty) return undefined
    let ativo = true
    const mudar = (sessionId: string, proximo: (estado: EstadoLeve | undefined) => EstadoLeve | undefined) => {
      if (!sessionId.startsWith(PREFIXO)) return
      const id = sessionId.slice(PREFIXO.length)
      setEstados((atuais) => {
        const novo = proximo(atuais[id])
        return !novo || novo === atuais[id] ? atuais : { ...atuais, [id]: novo }
      })
    }
    const offData = pty.onData(({ sessionId, data }) => mudar(sessionId, (estado) => estado && lerSaida(estado, data)))
    const offExit = pty.onExit(({ sessionId, exitCode }) => mudar(sessionId, () => ({ vivo: false, codigo: exitCode })))
    void pty.liveSessions?.().then((resultado) => {
      if (!ativo) return
      for (const { sessionId } of resultado?.sessions ?? []) mudar(sessionId, (estado) => estado ?? { vivo: true })
    }).catch(() => undefined)
    return () => {
      ativo = false
      offData()
      offExit()
    }
  }, [])
  /** O processo foi encerrado por aqui: o fim forçado não avisa pelo `onExit`. */
  const esquecer = useCallback((id: string) => setEstados((atuais) => {
    const resto = { ...atuais }
    delete resto[id]
    return resto
  }), [])
  return { estados, esquecer }
}

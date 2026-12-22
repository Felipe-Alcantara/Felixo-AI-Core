import { useEffect, useState } from 'react'
import { providerIdentity } from '../../shared/brand/provider-identity'
import type { RunFileOptions } from '../services/run-file-command'

const INTERVALO_MS = 10_000

const AVISOS = {
  fechado: {
    selo: 'Storybook fechado',
    resumo: () => 'O Storybook deste projeto não está aberto.',
    pergunta: 'Abrir agora? O app roda "npm run storybook" num terminal novo. Se o agente não enxergar o Storybook depois, reinicie-o.',
    command: 'npm',
    args: ['run', 'storybook'],
  },
  'porta-ocupada': {
    selo: '! Storybook: porta ocupada',
    resumo: (porta: number) => `A porta ${porta} está com outro programa ou projeto.`,
    pergunta: 'Abrir o Storybook deste projeto mesmo assim? Se o terminal perguntar por outra porta, aceite e reinicie o agente.',
    command: 'npm',
    args: ['run', 'storybook'],
  },
  'sem-addon': {
    selo: 'Ligar Storybook',
    resumo: () => 'Este projeto tem Storybook, mas os agentes não têm acesso a ele.',
    pergunta: 'Dar acesso? O app roda "npx storybook add @storybook/addon-mcp" num terminal novo, o que muda o package.json do projeto. Depois, abra o Storybook e reinicie o agente.',
    command: 'npx',
    args: ['storybook', 'add', '@storybook/addon-mcp'],
  },
}

type Situacao = { pasta: string; porta: number; estado: 'pronto' | keyof typeof AVISOS }

type Props = { command?: string; cwd?: string; onRun?: (options: RunFileOptions) => void }

/** No bloco do agente: o Storybook do projeto está fechado ou ainda não serve os agentes. */
export function StorybookBadge({ command, cwd, onRun }: Props) {
  const [situacao, setSituacao] = useState<Situacao | null>(null)
  // Só quem recebe o MCP (ver `mcp-injection.cjs`) pergunta.
  const pasta = ['claude', 'codex', 'gemini'].includes(providerIdentity(command).id) ? cwd : undefined

  useEffect(() => {
    if (!pasta) return
    let ativo = true
    let timer: number | undefined
    const consultar = async () => {
      const result = await window.felixo?.mcp?.storybook?.(pasta).catch(() => null)
      if (!ativo) return
      const nova = result?.ok ? (result.storybook ?? null) : null
      setSituacao(nova)
      // Só uma pasta com Storybook vale a pergunta de novo: ele abre e fecha enquanto o agente roda.
      if (nova) timer = window.setTimeout(consultar, INTERVALO_MS)
    }
    void consultar()
    return () => {
      ativo = false
      window.clearTimeout(timer)
    }
  }, [pasta])

  if (!pasta || !situacao || situacao.estado === 'pronto') return null
  const aviso = AVISOS[situacao.estado]
  const resumo = aviso.resumo(situacao.porta)
  return (
    <button
      type="button"
      className="felixo-btn nodrag felixo-node-account"
      data-terminal-storybook={situacao.estado}
      title={resumo}
      aria-label={`${aviso.selo.replace('! ', '')}. ${resumo}`}
      onClick={() => {
        if (window.confirm(`${resumo}\n\n${aviso.pergunta}`)) {
          onRun?.({ label: 'Storybook', command: aviso.command, args: aviso.args, cwd: situacao.pasta })
        }
      }}
    >
      {aviso.selo}
    </button>
  )
}

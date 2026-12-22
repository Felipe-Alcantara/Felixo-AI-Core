import { useCallback, useEffect, useId, useState } from 'react'
import { Workflow } from 'lucide-react'
import { webviewProfilesStore } from '../../canvas/services/webview-profiles-store'
import { FelixoToggle } from '../../shared/components/FelixoToggle'
import { SettingsHeader } from '../SettingsSection'
import { closeSettings } from '../settings-events'
import { AdvancedOptions } from './comum'
import { N8nAgentesSection } from './N8nAgentes'
import type { N8nActionResult, N8nProgress, N8nStatus } from './n8n-types'

const ESTADO: Record<N8nStatus['estado'], string> = {
  'sem-docker': 'O Docker não está instalado neste computador.',
  'docker-parado': 'O Docker está instalado, mas não está rodando.',
  'nao-instalado': 'Não instalado.',
  parado: 'Desligado.',
  ligando: 'Ligando… o editor abre quando o n8n responder.',
  rodando: 'Rodando.',
  'com-erro': 'O contêiner está com erro.',
  'sem-resposta': 'O endereço não respondeu agora.',
}

const BOTAO = 'felixo-btn felixo-settings-btn'
const PERIGO = 'felixo-btn felixo-settings-btn felixo-settings-btn-danger'

/**
 * Workflows do n8n: a instância oficial do n8n, instalada pelo Docker ou conectada por URL, e o
 * editor dela num bloco Página Web. O n8n tem licença própria (Sustainable Use): uso pessoal ou interno.
 */
export function N8nSection() {
  const n8n = window.felixo?.n8n
  const urlId = useId()
  const [status, setStatus] = useState<N8nStatus | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [mensagem, setMensagem] = useState<{ ok: boolean; texto: string } | null>(null)
  const [confirmar, setConfirmar] = useState<'instalar' | 'apagar' | 'runners' | 'atualizar' | null>(null)
  const [url, setUrl] = useState('')
  const [chave, setChave] = useState('')
  const chaveId = useId()
  const [progresso, setProgresso] = useState<N8nProgress | null>(null)

  const aplicar = useCallback((r: Awaited<ReturnType<NonNullable<typeof n8n>['status']>> | null) => {
    if (r?.ok && r.status) setStatus(r.status)
    else setMensagem({ ok: false, texto: r?.message ?? 'Não foi possível ler o estado do n8n.' })
  }, [])

  const recarregar = async () => aplicar((await n8n?.status().catch(() => null)) ?? null)

  useEffect(() => {
    let cancelado = false
    n8n
      ?.status()
      .catch(() => null)
      .then((r) => {
        if (!cancelado) aplicar(r)
      })
    return () => {
      cancelado = true
    }
  }, [n8n, aplicar])

  // Vem do main, então a barra reaparece se a tela for reaberta no meio do download.
  useEffect(
    () =>
      n8n?.onProgress((novo) => {
        setProgresso(novo)
        // Acabou (ou passou a baixar sem contagem): quem reabriu a tela não tem o resultado da ação.
        if (!novo) n8n.status().catch(() => null).then(aplicar)
      }),
    [n8n, aplicar],
  )

  // "Ligando" não é estado final: o n8n leva alguns segundos para responder ao /healthz.
  const ligando = status?.estado === 'ligando'
  useEffect(() => {
    if (!ligando) return undefined
    const timer = window.setInterval(() => {
      n8n?.status().catch(() => null).then(aplicar)
    }, 3000)
    return () => window.clearInterval(timer)
  }, [ligando, n8n, aplicar])

  if (!n8n) return <p className="text-xs text-zinc-500">O n8n só está disponível no aplicativo.</p>

  async function executar(rotulo: string, acao: () => Promise<N8nActionResult>) {
    setOcupado(rotulo)
    setMensagem(null)
    setConfirmar(null)
    try {
      const r = await acao()
      if (r.message || !r.ok) setMensagem({ ok: r.ok, texto: r.message ?? 'Não deu certo.' })
    } catch {
      setMensagem({ ok: false, texto: 'Não foi possível falar com o processo principal.' })
    } finally {
      setOcupado(null)
      // O bloco de execuções relê na hora (ligou, desligou ou salvou a chave).
      window.dispatchEvent(new Event('felixo:n8n-mudou'))
      await recarregar()
    }
  }

  async function abrirEditor() {
    const r = await n8n!.openEditor().catch(() => ({ ok: false, message: 'Não foi possível abrir o editor.' }))
    if (!r.ok) return setMensagem({ ok: false, texto: r.message ?? 'Não foi possível abrir o editor.' })
    // O main pode ter criado o perfil "n8n" agora: sem reler a lista, o bloco diria "Perfil removido".
    void webviewProfilesStore.refresh()
    // A Página Web nasce no canvas, atrás deste diálogo.
    closeSettings()
  }

  const travado = ocupado !== null || progresso !== null
  const baixouTudo = progresso !== null && progresso.baixadoMb >= progresso.totalMb
  const local = status?.modo === 'local'
  const remoto = status?.modo === 'remoto'
  const ligado = status?.estado === 'rodando' || status?.estado === 'ligando'

  return (
    <section aria-label="Workflows do n8n">
      <SettingsHeader icon={Workflow} title="Workflows do n8n">
        O n8n oficial roda ao lado do app, nesta máquina pelo Docker ou num n8n que você já tem, e o editor abre num bloco
        Página Web do canvas. A licença do n8n vale para uso pessoal ou da sua equipe.
      </SettingsHeader>

      <p role="status" data-tone={status?.estado === 'rodando' ? 'ok' : undefined} className="felixo-settings-notice mt-3 font-medium">
        {status ? (remoto ? `Conectado a ${status.url}. ${ESTADO[status.estado]}` : ESTADO[status.estado]) : 'Lendo…'}
        {ocupado && <span className="ml-1">{ocupado}</span>}
      </p>
      {/* Fora do role="status": o leitor de tela não repete a cada MB. */}
      {progresso && (
        <div className="mt-2 text-xs text-zinc-400">
          <p>
            {baixouTudo
              ? `Download concluído (${progresso.totalMb} MB). Preparando o n8n…`
              : `${progresso.baixadoMb} de ${progresso.totalMb} MB baixados`}
          </p>
          <div
            className="mt-1 h-1 overflow-hidden rounded-full bg-white/10"
            role="progressbar"
            aria-label="Download do n8n"
            aria-valuenow={progresso.baixadoMb}
            aria-valuemin={0}
            aria-valuemax={progresso.totalMb}
            aria-valuetext={`${progresso.baixadoMb} de ${progresso.totalMb} MB`}
          >
            <div
              className="h-full rounded-full bg-(--f-core-active) transition-[width] duration-300"
              style={{ width: `${Math.min(100, (progresso.baixadoMb / progresso.totalMb) * 100)}%` }}
            />
          </div>
        </div>
      )}
      {mensagem && (
        <p data-tone={mensagem.ok ? 'ok' : 'error'} className="felixo-settings-notice mt-2">
          {mensagem.texto}
        </p>
      )}

      {status?.estado === 'sem-docker' && (
        <p className="mt-2 text-xs leading-relaxed text-zinc-400">
          Para instalar por aqui, instale o Docker Desktop (docker.com) e ligue nele "Start Docker Desktop when you sign in",
          para o n8n voltar sozinho depois de reiniciar o computador. Sem Docker, conecte a um n8n que você já tem.
        </p>
      )}
      {status?.estado === 'docker-parado' && (
        <button type="button" disabled={travado} onClick={() => void executar('Verificando…', async () => ({ ok: true }))} className={`${BOTAO} mt-2`}>
          Verificar de novo
        </button>
      )}

      {status?.estado === 'nao-instalado' && confirmar !== 'instalar' && (
        <button type="button" disabled={travado} onClick={() => setConfirmar('instalar')} className={`${BOTAO} felixo-settings-btn-primary mt-3`}>
          Instalar o n8n
        </button>
      )}
      {confirmar === 'instalar' && status && (
        <div className="felixo-settings-item felixo-anim-settings-in mt-3 text-xs leading-relaxed text-zinc-300">
          <p>
            Vai baixar as imagens oficiais <code>{status.imagem.nome}</code> e a do runner na mesma versão (cerca de{' '}
            {status.imagem.tamanhoMb} MB ao todo) e criar os contêineres felixo-n8n e felixo-n8n-runners. Só esta máquina
            acessa o n8n (127.0.0.1:5678), e os nós Code rodam no contêiner do runner, longe das credenciais. Os dois
            continuam ligados com o app fechado, enquanto o Docker estiver rodando. Se sobraram dados de uma instalação
            anterior, o app copia o volume antes de o n8n mexer nele.
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => void executar('Baixando e instalando… pode levar alguns minutos.', () => n8n.install({ confirmed: true }))} className={`${BOTAO} felixo-settings-btn-primary`}>
              Baixar e instalar
            </button>
            <button type="button" autoFocus onClick={() => setConfirmar(null)} className={BOTAO}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {(local || remoto) && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {(ligado || remoto) && (
            <button type="button" disabled={travado} onClick={() => void abrirEditor()} className={`${BOTAO} felixo-settings-btn-primary`}>
              Abrir editor do n8n
            </button>
          )}
          {local && status?.estado === 'parado' && (
            <button type="button" disabled={travado} onClick={() => void executar('Ligando…', () => n8n.start())} className={`${BOTAO} felixo-settings-btn-primary`}>
              Ligar
            </button>
          )}
          {local && ligado && (
            <button type="button" disabled={travado} onClick={() => void executar('Desligando…', () => n8n.stop())} className={BOTAO}>
              Desligar
            </button>
          )}
          {remoto && (
            <button type="button" disabled={travado} onClick={() => void executar('', () => n8n.disconnect())} className={BOTAO}>
              Desconectar
            </button>
          )}
        </div>
      )}

      {(local || remoto) && status && (
        <N8nAgentesSection status={status} travado={travado} executar={executar} setMcpToken={n8n.setMcpToken} clearMcpToken={n8n.clearMcpToken} />
      )}

      {local && status?.runnersExternos === false && (
        <div data-tone="warn" className="felixo-settings-notice mt-3">
          <p>
            Esta instalação roda os nós Code dentro do próprio n8n, com acesso às credenciais. Para os agentes do canvas
            criarem e editarem workflows, separe os nós Code num contêiner à parte. O contêiner do n8n é recriado; workflows e
            credenciais continuam no volume.
          </p>
          {confirmar !== 'runners' ? (
            <button type="button" disabled={travado} onClick={() => setConfirmar('runners')} className={`${BOTAO} mt-2`}>
              Separar os nós Code
            </button>
          ) : (
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => void executar('Recriando o contêiner… pode levar alguns minutos.', () => n8n.enableExternalRunners({ confirmed: true }))}
                className={BOTAO}
              >
                Recriar e separar
              </button>
              <button type="button" autoFocus onClick={() => setConfirmar(null)} className={BOTAO}>
                Cancelar
              </button>
            </div>
          )}
        </div>
      )}

      {local && status?.podeAtualizar && (
        <div data-tone="warn" className="felixo-settings-notice mt-3">
          <p>
            Há uma versão nova do n8n: {status.imagem.versao} (a instalada é a {status.versaoInstalada}). Antes de atualizar,
            abra o editor em Settings → Migration Report e resolva o que ele apontar.
          </p>
          {confirmar !== 'atualizar' ? (
            <button type="button" disabled={travado} onClick={() => setConfirmar('atualizar')} className={`${BOTAO} mt-2`}>
              Atualizar o n8n
            </button>
          ) : (
            <>
              <p className="mt-2">
                O app baixa cerca de {status.imagem.tamanhoMb} MB, desliga o n8n, copia workflows, credenciais e a chave para
                um volume de segurança e religa na versão nova. Na linha 3, nós antigos (Function, Cron, Interval e outros)
                deixam de funcionar, pacotes da comunidade não verificados param de carregar e cada tarefa do nó Code tem 60
                segundos.
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => void executar('Copiando os dados e atualizando… pode levar alguns minutos.', () => n8n.update({ confirmed: true }))}
                  className={BOTAO}
                >
                  Copiar os dados e atualizar
                </button>
                <button type="button" autoFocus onClick={() => setConfirmar(null)} className={BOTAO}>
                  Cancelar
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {local && status && (
        <>
          <div className="felixo-settings-item my-3 flex items-center justify-between gap-3">
            <span className="text-xs text-zinc-200">
              Iniciar com o computador (o n8n volta sozinho quando o Docker inicia)
            </span>
            <FelixoToggle
              checked={status.iniciaComComputador ?? true}
              onChange={(ligar) => void executar('', () => n8n.setAutostart(ligar))}
              label="Iniciar com o computador"
              disabled={travado}
            />
          </div>
          <AdvancedOptions>
            <p className="text-xs text-zinc-500">
              Versão {status.versaoInstalada ?? status.imagem.versao}. Desinstalar tira o contêiner e mantém workflows e
              credenciais no volume felixo-n8n-data. Apagar os dados leva junto as cópias feitas nas atualizações.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={travado} onClick={() => void executar('Desinstalando…', () => n8n.uninstall())} className={BOTAO}>
                Desinstalar (mantém os dados)
              </button>
              {confirmar !== 'apagar' ? (
                <button type="button" disabled={travado} onClick={() => setConfirmar('apagar')} className={PERIGO}>
                  Apagar os dados do n8n
                </button>
              ) : (
                <>
                  <button type="button" onClick={() => void executar('Apagando…', () => n8n.deleteData({ confirmed: true }))} className={PERIGO}>
                    Apagar workflows e credenciais
                  </button>
                  <button type="button" autoFocus onClick={() => setConfirmar(null)} className={BOTAO}>
                    Cancelar
                  </button>
                </>
              )}
            </div>
          </AdvancedOptions>
        </>
      )}

      {status && (local || remoto) && status.estado !== 'nao-instalado' && (
        <div className="mt-3">
          <label htmlFor={chaveId} className="felixo-field-label">
            Chave de API (para o bloco "Execuções do n8n")
          </label>
          {status.temChave ? (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <span>Chave salva neste computador.</span>
              <button type="button" disabled={travado} onClick={() => void executar('', () => n8n.clearApiKey())} className={BOTAO}>
                Remover chave
              </button>
            </div>
          ) : (
            <>
              <div className="flex gap-2">
                <input
                  id={chaveId}
                  type="password"
                  autoComplete="off"
                  value={chave}
                  onChange={(event) => setChave(event.target.value)}
                  className="felixo-control min-w-0 flex-1 text-xs"
                />
                <button
                  type="button"
                  disabled={travado || !chave.trim()}
                  onClick={() => void executar('Testando a chave…', () => n8n.setApiKey(chave.trim())).then(() => setChave(''))}
                  className={BOTAO}
                >
                  Salvar chave
                </button>
              </div>
              <p className="mt-1 text-xs text-zinc-500">
                No editor do n8n: Settings → n8n API → Create an API key. Fica cifrada neste computador.
              </p>
            </>
          )}
        </div>
      )}

      {status && !local && !remoto && (
        <div className="mt-3">
          <label htmlFor={urlId} className="felixo-field-label">
            Endereço do seu n8n
          </label>
          <div className="flex gap-2">
            <input
              id={urlId}
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://seu-n8n.exemplo.com"
              className="felixo-control min-w-0 flex-1 text-xs"
            />
            <button
              type="button"
              disabled={travado || !url.trim()}
              onClick={() => void executar('Conectando…', () => n8n.connectUrl(url.trim()))}
              className={BOTAO}
            >
              Conectar
            </button>
          </div>
          <p className="mt-1 text-xs text-zinc-500">n8n Cloud ou servidor próprio, em https. O app testa o endereço antes de guardar.</p>
        </div>
      )}
    </section>
  )
}

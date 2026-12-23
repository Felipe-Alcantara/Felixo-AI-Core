/**
 * A janela de outro programa dentro de um painel vazio: o "Encaixar janela" com
 * a lista do que está aberto e, depois de encaixada, o lugar que a janela cobre.
 * Onde o encaixe não é possível, o painel diz por quê e oferece "Mostrar janela ao vivo": a imagem, só para ver.
 * O que mexe na janela é o processo principal (`services/window-dock/`).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { AppWindow, MonitorPlay } from 'lucide-react'
import { useI18n } from '../../i18n/useI18n'
import { useAgentShortcuts } from '../hooks/useAgentShortcuts'
import { formatShortcutKeys } from '../services/canvas-shortcuts'
import { CAMADAS_SEM_AVISOS, temCamadaPorCima } from './camadas-por-cima'
import {
  agendarEnvio,
  definirAtalhoDeVoltar,
  encaixar,
  medirJanela,
  posicionarAvisos,
  useAtalhoOcupado,
  type Encaixe,
  type JanelaDoSistema,
} from './janelas-encaixadas'
import { HeaderMenu, HeaderMenuGroup, HeaderMenuItem } from './TerminalHeaderMenu'
import type { ImagemAoVivo, useImagemAoVivo } from './useImagemAoVivo'

const CONFERIR_LUGAR_MS = 100

type Janela = { id: string; title: string; app?: string; unavailable?: string }

const paraEncaixar = () => window.felixo?.windowDock?.list()
const paraVerAoVivo = () => window.felixo?.windowDock?.liveSources()

/** Lembra que a Acessibilidade já esteve liberada: desligada depois disso, o texto é outro. */
const JA_LIBERADA = 'felixo.mesa.acessibilidade'
const BOTAO_DO_PAINEL = 'felixo-btn shrink-0 rounded-sm border border-white/10 px-1.5 py-0.5 hover:bg-white/10'

/** macOS sem a permissão: nada é pedido antes do clique, e o clique explica por que ela é precisa. */
function PedirAcessibilidade({ aoLiberar }: { aoLiberar: () => void }) {
  const { t } = useI18n()
  const [jaLiberada] = useState(() => localStorage.getItem(JA_LIBERADA) !== null)
  const [clicou, setClicou] = useState(false)
  return (
    <>
      <button
        type="button"
        className={BOTAO_DO_PAINEL}
        onClick={async () => {
          const resposta = await window.felixo?.windowDock?.requestPermission()
          if (resposta?.granted) aoLiberar()
          else setClicou(true)
        }}
      >
        {t('agentes.janela.encaixar')}
      </button>
      {(clicou || jaLiberada) && (
        <>
          <p role="status">{t(jaLiberada ? 'agentes.janela.acessibilidadeDesligada' : 'agentes.janela.pedirAcessibilidade')}</p>
          <button type="button" className={BOTAO_DO_PAINEL} onClick={() => void window.felixo?.windowDock?.openPermission()}>
            {t('agentes.janela.abrirAjustes')}
          </button>
        </>
      )}
    </>
  )
}

/** GNOME com Wayland: a extensão sem a qual não dá para mover janela. */
function ExtensaoDoGnome({ estado, aoMudar }: { estado: 'missing' | 'inactive'; aoMudar: () => void }) {
  const { t } = useI18n()
  const [aviso, setAviso] = useState<string>()
  const instalar = estado === 'missing'
  return (
    <>
      <button
        type="button"
        className={BOTAO_DO_PAINEL}
        onClick={async () => {
          const resposta = await window.felixo?.windowDock?.gnomeExtension(instalar ? 'install' : 'remove')
          setAviso(resposta?.message)
          if (resposta?.ok) aoMudar()
        }}
      >
        {t(instalar ? 'agentes.janela.instalarExtensao' : 'agentes.janela.removerExtensao')}
      </button>
      {aviso && (
        <p role="alert" className="text-amber-300">
          {aviso}
        </p>
      )}
    </>
  )
}

function ListaDeJanelas({
  buscar,
  acao,
  vazia,
  onEscolher,
}: {
  buscar: () => Promise<{ ok: boolean; windows?: Janela[]; message?: string }> | undefined
  /** Começo da dica de cada item. */
  acao: string
  vazia: string
  onEscolher: (janela: Janela) => void
}) {
  const { t } = useI18n()
  const [lista, setLista] = useState<{ janelas?: Janela[]; erro?: string } | null>(null)
  const caixaRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let vivo = true
    void buscar()?.then((resposta) => {
      if (vivo) setLista(resposta.ok ? { janelas: resposta.windows ?? [] } : { erro: resposta.message })
    })
    return () => {
      vivo = false
    }
  }, [buscar])
  // A lista chega depois do menu abrir: o teclado vai para o primeiro item quando ela aparece.
  useEffect(() => {
    caixaRef.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus()
  }, [lista])

  const janelas = lista?.janelas ?? []
  const programas = [...new Set(janelas.map((janela) => janela.app ?? ''))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  return (
    <div ref={caixaRef}>
      {!lista && (
        <p role="status" className="px-3 py-2 text-zinc-400">
          {t('agentes.janela.procurando')}
        </p>
      )}
      {lista && janelas.length === 0 && (
        <p role="status" className="px-3 py-2 text-zinc-400">
          {lista.erro ?? vazia}
        </p>
      )}
      {programas.map((programa) => (
        <HeaderMenuGroup key={programa} label={programa || t('agentes.janela.outrosProgramas')}>
          {janelas
            .filter((janela) => (janela.app ?? '') === programa)
            .map((janela) => (
              <HeaderMenuItem
                key={janela.id}
                label={janela.title}
                unavailable={janela.unavailable}
                title={janela.unavailable ?? `${acao}: ${janela.title}`}
                onSelect={() => onEscolher(janela)}
              />
            ))}
        </HeaderMenuGroup>
      ))}
    </div>
  )
}

/** No painel vazio: encaixar onde dá, a imagem ao vivo onde não dá; fora da tela cheia, explica. */
export function EncaixarJanela({
  paneId,
  telaCheia,
  erro,
  aoVivo,
}: {
  paneId: string
  telaCheia: boolean
  erro?: string
  aoVivo: ReturnType<typeof useImagemAoVivo>
}) {
  const { t } = useI18n()
  const [sistema, setSistema] = useState<{ available: boolean; reason?: string; picker?: boolean; accessibility?: boolean; extension?: 'active' | 'inactive' | 'missing' }>()
  /** Muda quando a extensão do GNOME é instalada ou removida: hora de conferir de novo. */
  const [mudancas, setMudancas] = useState(0)
  const reconferir = () => setMudancas((antes) => antes + 1)
  const temPonte = Boolean(window.felixo?.windowDock)
  useEffect(() => {
    if (!temPonte || !telaCheia) return
    let vivo = true
    // No Windows também acorda o ajudante, para a lista não demorar no clique.
    const conferir = () =>
      void window.felixo?.windowDock?.availability().then((resposta) => {
        if (!vivo) return
        if (resposta.accessibility) localStorage.setItem(JA_LIBERADA, '1')
        setSistema(resposta)
      })
    conferir()
    // No macOS a permissão é dada nos Ajustes do Sistema: na volta, conferir de novo.
    window.addEventListener('focus', conferir)
    return () => {
      vivo = false
      window.removeEventListener('focus', conferir)
    }
  }, [temPonte, telaCheia, mudancas])

  if (!temPonte) return null
  if (!telaCheia) {
    // No Linux depende do ambiente: só a tela cheia, onde o sistema é consultado, diz qual dos dois.
    const encaixa = window.felixo?.platform === 'win32' || window.felixo?.platform === 'darwin'
    return <p>{t(encaixa ? 'agentes.janela.dicaEncaixar' : 'agentes.janela.dicaEncaixarOuVer')}</p>
  }
  if (!sistema) return null
  const falha = sistema.available ? erro : aoVivo.aviso
  return (
    <>
      {sistema.accessibility === false && <PedirAcessibilidade aoLiberar={() => setSistema({ available: true, accessibility: true })} />}
      {sistema.available ? (
        <div className="flex items-center gap-1">
          <span aria-hidden>{t('agentes.janela.encaixar')}</span>
          <HeaderMenu
            id="encaixar"
            label={t('agentes.janela.encaixar')}
            menuLabel={t('agentes.janela.abertas')}
            title={t('agentes.janela.encaixarDica')}
            icon={<AppWindow size={16} />}
          >
            <ListaDeJanelas
              buscar={paraEncaixar}
              acao={t('agentes.janela.encaixarAcao')}
              vazia={t('agentes.janela.nenhumaRedimensionavel')}
              onEscolher={(janela) => encaixar(paneId, janela as JanelaDoSistema)}
            />
            {sistema.extension === 'active' && (
              <HeaderMenuGroup label={t('agentes.janela.extensaoGnome')}>
                <HeaderMenuItem
                  label={t('agentes.janela.extensaoRemover')}
                  title={t('agentes.janela.extensaoRemoverDica')}
                  onSelect={() => void window.felixo?.windowDock?.gnomeExtension('remove').then((resposta) => resposta.ok && reconferir())}
                />
              </HeaderMenuGroup>
            )}
          </HeaderMenu>
        </div>
      ) : sistema.picker ? (
        <button
          type="button"
          className="felixo-btn shrink-0 rounded-sm border border-white/10 px-1.5 py-0.5 hover:bg-white/10"
          title={t('agentes.janela.sistemaPergunta')}
          onClick={() => void aoVivo.mostrar()}
        >
          {t('agentes.janela.aoVivo')}
        </button>
      ) : (
        <div className="flex items-center gap-1">
          <span aria-hidden>{t('agentes.janela.aoVivo')}</span>
          <HeaderMenu
            id="ao-vivo"
            label={t('agentes.janela.aoVivo')}
            menuLabel={t('agentes.janela.abertas')}
            title={t('agentes.janela.aoVivoDica')}
            icon={<MonitorPlay size={16} />}
          >
            <ListaDeJanelas buscar={paraVerAoVivo} acao={t('agentes.janela.aoVivoAcao')} vazia={t('agentes.janela.nenhumaOutra')} onEscolher={(janela) => void aoVivo.mostrar(janela)} />
          </HeaderMenu>
        </div>
      )}
      {!sistema.available && sistema.reason && <p role="status">{sistema.reason}</p>}
      {!sistema.available && sistema.extension && sistema.extension !== 'active' && <ExtensaoDoGnome estado={sistema.extension} aoMudar={reconferir} />}
      {falha && (
        <p role="alert" className="text-amber-300">
          {falha}
        </p>
      )}
    </>
  )
}

/** O corpo do painel com a imagem ao vivo: só para ver; o clique leva à janela de verdade. */
export function JanelaAoVivo({ imagem }: { imagem: ImagemAoVivo }) {
  const { t } = useI18n()
  const videoRef = useRef<HTMLVideoElement>(null)
  const [aviso, setAviso] = useState<string>()
  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = imagem.stream
  }, [imagem.stream])

  return (
    <div data-felixo-janela-ao-vivo className="flex min-h-0 flex-1 flex-col gap-1 p-1 text-center text-xs text-zinc-400">
      <button
        type="button"
        className="felixo-btn-flat relative min-h-0 flex-1 rounded-sm"
        aria-label={t('agentes.janela.trazer', { titulo: imagem.titulo })}
        title={t('agentes.janela.trazerDica')}
        onClick={async () => {
          const resposta = await window.felixo?.windowDock?.liveRaise(imagem.id ?? '')
          setAviso(resposta?.ok ? undefined : resposta?.message)
        }}
      >
        <video ref={videoRef} autoPlay muted playsInline aria-hidden className="absolute inset-0 h-full w-full object-contain" />
      </button>
      {aviso && <p role="status">{aviso}</p>}
    </div>
  )
}

/** O corpo do painel encaixado: a janela do outro programa fica por cima deste retângulo. */
export function JanelaEncaixada({ paneId, telaCheia, encaixe }: { paneId: string; telaCheia: boolean; encaixe: Encaixe }) {
  const { t } = useI18n()
  const lugarRef = useRef<HTMLDivElement>(null)
  const { shortcuts } = useAgentShortcuts()
  const voltar = shortcuts['mesa-voltar']
  const ocupado = useAtalhoOcupado()
  const teclas = formatShortcutKeys(voltar, window.felixo?.platform ?? 'win32')

  useEffect(() => definirAtalhoDeVoltar(voltar), [voltar])

  useLayoutEffect(() => {
    const lugar = lugarRef.current
    if (!lugar) return undefined
    const documento = lugar.ownerDocument
    const medir = () => {
      const caixa = lugar.getBoundingClientRect()
      const aVista =
        telaCheia &&
        caixa.width >= 1 &&
        caixa.height >= 1 &&
        // Arrastando um painel, a janela taparia o destino do arrasto.
        !documento.querySelector('[data-felixo-mesa-arrastando="painel"]') &&
        !temCamadaPorCima(lugar, lugar, CAMADAS_SEM_AVISOS)
      medirJanela(paneId, aVista ? { x: caixa.x, y: caixa.y, width: caixa.width, height: caixa.height } : null)
      posicionarAvisos(documento)
    }
    medir()
    const observador = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(medir)
    observador?.observe(lugar)
    // Trocar de lugar sem mudar de tamanho e o que abre por cima: conferidos por tempo.
    const relogio = window.setInterval(medir, CONFERIR_LUGAR_MS)
    return () => {
      observador?.disconnect()
      window.clearInterval(relogio)
      medirJanela(paneId, null)
      posicionarAvisos(documento)
    }
  }, [paneId, telaCheia])

  return (
    <div
      ref={lugarRef}
      data-felixo-janela-encaixada
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 overflow-auto p-3 text-center text-xs text-zinc-400"
    >
      <p>
        {telaCheia
          ? t('agentes.janela.ficaAqui', { programa: encaixe.janela?.app || t('agentes.janela.outroPrograma') })
          : t('agentes.janela.minimizada')}
      </p>
      {telaCheia && (
        <button type="button" className="felixo-btn shrink-0 rounded-sm border border-white/10 px-1.5 py-0.5 hover:bg-white/10" onClick={agendarEnvio}>
          {t('agentes.janela.mostrar')}
        </button>
      )}
      <p>
        {ocupado
          ? t('agentes.janela.atalhoOcupado', { teclas })
          : // No Linux nem todo ambiente tem atalho global (sway, GNOME antigo): o clique sempre volta.
            t(window.felixo?.platform === 'linux' ? 'agentes.janela.voltarOuClique' : 'agentes.janela.voltar', { teclas })}
      </p>
    </div>
  )
}

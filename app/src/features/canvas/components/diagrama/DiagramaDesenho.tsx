import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'
import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { AppWindow, Cloud, Cog, Database, Maximize, UserRound, ZoomIn, ZoomOut, type LucideIcon } from 'lucide-react'
import type { Ponto } from '../../diagrama/layout'
import { TIPOS, type Diagrama, type Tipo } from '../../diagrama/modelo'
import type { Desenho } from '../../diagrama/resposta'
import { useSuperficie } from '../../../shared/janelas/superficie-contexto'

const VISUAL: Record<Tipo, { nome: Parameters<typeof translate>[0]; Icone: LucideIcon; cor: string }> = {
  pessoa: { nome: 'blocos.diagrama.tipo.pessoa', Icone: UserRound, cor: 'nota' },
  tela: { nome: 'blocos.diagrama.tipo.tela', Icone: AppWindow, cor: 'arquivo' },
  servico: { nome: 'blocos.diagrama.tipo.servico', Icone: Cog, cor: 'agente' },
  dados: { nome: 'blocos.diagrama.tipo.dados', Icone: Database, cor: 'pagina' },
  externo: { nome: 'blocos.diagrama.tipo.externo', Icone: Cloud, cor: 'desenho' },
}

/** As mesmas cores de tipo do canvas (`--tipo-*`, index.css), que já trocam com o tema. */
const corDo = (tipo: Tipo) => ({ '--cor': `var(--tipo-${VISUAL[tipo].cor})` }) as CSSProperties

/** Cada grupo dentro de outro fica um degrau mais claro (ou mais escuro, no tema claro). */
const fundoDoNivel = (nivel: number) => `color-mix(in srgb, var(--f-core-white) ${3 * (nivel + 1)}%, var(--f-surface-panel))`

const ZOOM_MAXIMO = 6
const PASSO_DE_ZOOM = 1.5
/** Menor escala em que o nome da caixa (14px) se lê sem ampliar: 11px. */
const ESCALA_LEGIVEL = 0.8
/** Respiro em volta do desenho (`m-3` dos dois lados), em px. */
const RESPIRO = 24

/** Caminho do ELK com os cantos arredondados. */
function arredondar(pontos: Ponto[]) {
  return pontos.reduce((d, p, i) => {
    if (i === 0) return `M${p.x},${p.y}`
    const depois = pontos[i + 1]
    if (!depois) return `${d}L${p.x},${p.y}`
    const aproximar = (q: Ponto) => {
      const distancia = Math.hypot(q.x - p.x, q.y - p.y) || 1
      const raio = Math.min(9, distancia / 2) / distancia
      return `${p.x + (q.x - p.x) * raio},${p.y + (q.y - p.y) * raio}`
    }
    return `${d}L${aproximar(pontos[i - 1])}Q${p.x},${p.y} ${aproximar(depois)}`
  }, '')
}

/** O layout dá a posição dentro do grupo; o SVG precisa dela no desenho inteiro. */
function posicoesNoDesenho({ diagrama, posicoes }: Desenho) {
  const pais = new Map([...diagrama.grupos, ...diagrama.nos].map((item) => [item.id, item.grupo]))
  return (id: string) => {
    const { largura: width, altura: height, ...caixa } = posicoes.caixas[id]
    let { x, y } = caixa
    let nivel = 0
    for (let pai = pais.get(id); pai; pai = pais.get(pai)) {
      x += posicoes.caixas[pai].x
      y += posicoes.caixas[pai].y
      nivel += 1
    }
    return { nivel, area: { x, y, width, height } }
  }
}

const contar = (n: number, chave: 'caixa' | 'ligacao') => translate(`blocos.diagrama.${chave}.${n === 1 ? 'um' : 'varios'}`, { n })
const resumo = (d: Diagrama) => `${contar(d.nos.length, 'caixa')} · ${contar(d.ligacoes.length, 'ligacao')}`

/**
 * O diagrama em SVG próprio, e não em um React Flow dentro do React Flow do canvas: os dois disputariam
 * arrasto, zoom e rolagem. O `viewBox` faz o desenho caber no bloco; a medida em JavaScript só diz se, cabendo
 * inteiro, a letra ainda se lê. Quando não, ele nasce maior que o bloco, a partir do começo do fluxo.
 */
export function DiagramaDesenho({ desenho, selecionado = false }: { desenho: Desenho; selecionado?: boolean }) {
  const { t } = useI18n()
  const { diagrama, posicoes } = desenho
  const { largura, altura } = posicoes
  const ponta = useId()
  /** `null` até a pessoa mexer no zoom: até lá vale o que deixa a letra legível. */
  const [escolhido, setEscolhido] = useState<number | null>(null)
  /** Escala com que o desenho inteiro cabe na área; zero antes de medir. */
  const [escalaInteiro, setEscalaInteiro] = useState(0)
  const zoom = escolhido ?? (escalaInteiro > 0 ? Math.max(1, ESCALA_LEGIVEL / escalaInteiro) : 1)
  const janelaPropria = useSuperficie()?.destacada ?? false
  // Inteiro no bloco, a roda e o arrasto são do canvas. Maior que ele, são do desenho, mas só depois de a pessoa
  // escolher o bloco ou o zoom: quem só passa por cima continua movendo o canvas.
  const rola = zoom > 1 && (selecionado || escolhido !== null || janelaPropria)
  const [foco, setFoco] = useState<string | null>(null)
  const rolagem = useRef<HTMLDivElement>(null)
  /** O ponto do desenho que estava no meio da área, em fração: o zoom o mantém no lugar. */
  const centro = useRef(diagrama.direcao === 'baixo' ? { x: 0.5, y: 0 } : { x: 0, y: 0.5 })
  const lembrarCentro = (el: HTMLElement) => {
    centro.current = {
      x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
    }
  }

  const mudarZoom = (novo: number) => {
    if (rolagem.current && zoom > 1) lembrarCentro(rolagem.current)
    else centro.current = { x: 0.5, y: 0.5 }
    setEscolhido(Math.min(ZOOM_MAXIMO, Math.max(1, novo)))
  }
  useLayoutEffect(() => {
    const el = rolagem.current
    if (!el) return undefined
    let medido = false
    const medir = () => {
      if (!el.clientWidth || !el.clientHeight) return
      if (medido && el.scrollWidth > el.clientWidth + 1) lembrarCentro(el)
      medido = true
      setEscalaInteiro(Math.min((el.clientWidth - RESPIRO) / largura, (el.clientHeight - RESPIRO) / altura, 1.1))
    }
    medir()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observador = new ResizeObserver(medir)
    observador.observe(el)
    return () => observador.disconnect()
  }, [altura, largura])
  useLayoutEffect(() => {
    const el = rolagem.current
    if (!el) return
    el.scrollLeft = centro.current.x * el.scrollWidth - el.clientWidth / 2
    el.scrollTop = centro.current.y * el.scrollHeight - el.clientHeight / 2
  }, [zoom])

  const onde = posicoesNoDesenho(desenho)
  const grupos = diagrama.grupos.map((g) => ({ ...g, ...onde(g.id) })).sort((a, b) => a.nivel - b.nivel)
  const usados = TIPOS.filter((tipo) => diagrama.nos.some((n) => n.tipo === tipo))
  const botao = 'felixo-btn-icon rounded-sm p-1 text-(--f-core-secondary) hover:bg-white/10 hover:text-(--f-core-white) disabled:opacity-40'

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-(--f-surface-panel)">
      <div className="flex items-baseline gap-2 px-3 pt-2 pb-1">
        <h3 className="min-w-0 truncate font-(family-name:--f-core-font-display) text-lg classico:text-base classico:[font-family:inherit] font-semibold text-(--f-core-white)" title={diagrama.titulo}>
          {diagrama.titulo || t('blocos.diagrama.semTitulo')}
        </h3>
        <span className="shrink-0 text-[11px] text-(--f-core-secondary)">{resumo(diagrama)}</span>
      </div>

      <div
        ref={rolagem}
        data-diagrama-area
        style={{ containerType: 'size', backgroundImage: 'radial-gradient(var(--f-canvas-dot) 1.2px, transparent 1.2px)', backgroundSize: '22px 22px' }}
        className={`grid min-h-0 flex-1 [place-content:safe_center] ${
          rola ? 'nodrag nowheel nopan cursor-grab overflow-auto active:cursor-grabbing' : zoom > 1 ? 'overflow-auto' : 'overflow-hidden'
        }`}
        onPointerMove={(event) => {
          if (!rola || event.buttons !== 1) return
          const el = event.currentTarget
          // O canvas inteiro pode estar ampliado: o ponteiro anda em pixels da tela.
          const escala = el.getBoundingClientRect().width / el.offsetWidth || 1
          el.scrollLeft -= event.movementX / escala
          el.scrollTop -= event.movementY / escala
        }}
      >
        <svg
          viewBox={`0 0 ${largura} ${altura}`}
          role="group"
          aria-label={t('blocos.diagrama.desenhoRotulo', { titulo: diagrama.titulo || t('blocos.diagrama.semTituloMin'), resumo: resumo(diagrama) })}
          // geometricPrecision: sem isso o texto reduzido perde o espaço entre as letras.
          className="m-3 block select-none [text-rendering:geometricPrecision]"
          style={{
            width: `calc(${zoom} * min(100cqw - ${RESPIRO}px, (100cqh - ${RESPIRO}px) * ${largura / altura}, ${largura * 1.1}px))`,
            aspectRatio: `${largura} / ${altura}`,
          }}
        >
          <defs>
            <marker id={ponta} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0.5 1 9.5 5 0.5 9z" style={{ fill: 'var(--f-core-secondary)' }} />
            </marker>
          </defs>

          {grupos.map(({ id, nivel, area }) => (
            <rect
              key={id}
              {...area}
              rx="16"
              strokeWidth="1.5"
              style={{ fill: fundoDoNivel(nivel), stroke: 'color-mix(in srgb, var(--f-core-white) 16%, transparent)' }}
            />
          ))}

          {diagrama.ligacoes.map(({ de, para, tracejada }, i) => (
            <path
              key={i}
              d={arredondar(posicoes.rotas[i].pontos)}
              fill="none"
              strokeWidth="1.6"
              strokeDasharray={tracejada && '6 5'}
              markerEnd={`url(#${ponta})`}
              className="transition-opacity"
              style={{ stroke: 'var(--f-core-secondary)', opacity: foco && de !== foco && para !== foco ? 0.16 : 1 }}
            />
          ))}

          {diagrama.nos.map((no) => {
            const { Icone, nome } = VISUAL[no.tipo]
            return (
              <foreignObject key={no.id} {...onde(no.id).area} className="overflow-visible">
                <button
                  type="button"
                  title={[no.nome, no.descricao].filter(Boolean).join('\n')}
                  aria-label={`${t(nome)}: ${[no.nome, no.descricao].filter(Boolean).join('. ')}`}
                  aria-pressed={foco === no.id}
                  onClick={() => setFoco(foco === no.id ? null : no.id)}
                  style={corDo(no.tipo)}
                  className={`flex h-full w-full flex-col overflow-hidden border bg-[linear-gradient(160deg,color-mix(in_srgb,var(--cor)_var(--forca-fundo),var(--f-surface-floating)),var(--f-surface-floating)_64%)] px-[13px] py-[11px] text-left text-[14px] outline-offset-[-3px] focus-visible:outline-2 focus-visible:outline-(--cor) ${
                    no.tipo === 'pessoa' ? 'rounded-[28px]' : 'rounded-[13px]'
                  } ${no.tipo === 'externo' ? 'border-dashed' : ''} ${
                    foco === no.id
                      ? 'border-(--cor) shadow-[0_0_0_2px_var(--cor)]'
                      : 'border-[color-mix(in_srgb,var(--cor)_var(--forca-borda),var(--f-line,var(--f-surface-floating)))] shadow-[0_6px_18px_rgb(0_0_0/calc(0.32*var(--f-shade)))]'
                  }`}
                >
                  <span className="flex h-8 w-full shrink-0 items-center gap-[9px]">
                    <span
                      className={`grid h-[30px] w-[30px] shrink-0 place-items-center bg-[color-mix(in_srgb,var(--cor)_var(--forca-selo),transparent)] text-(--cor) ${
                        no.tipo === 'pessoa' ? 'rounded-full' : 'rounded-[9px]'
                      }`}
                    >
                      <Icone size={17} aria-hidden />
                    </span>
                    <strong className="min-w-0 truncate font-semibold text-(--f-core-white)">{no.nome}</strong>
                  </span>
                  {no.descricao && (
                    <span className="mt-[5px] line-clamp-4 text-[12.5px] leading-[17px] text-(--f-core-secondary)">{no.descricao}</span>
                  )}
                </button>
              </foreignObject>
            )
          })}

          {/* Por cima das setas: o fundo do nome e do rótulo abre um vão no traço. */}
          {grupos.map(({ id, nome, nivel, area }) => (
            <foreignObject key={id} x={area.x + 12} y={area.y + 11} width={area.width - 24} height="24" className="pointer-events-none">
              <p className="flex">
                <span className="truncate rounded-md px-1.5 text-[14px] leading-6 font-semibold text-(--f-core-secondary)" style={{ background: fundoDoNivel(nivel) }}>
                  {nome}
                </span>
              </p>
            </foreignObject>
          ))}
          {diagrama.ligacoes.map(({ de, para, rotulo }, i) => {
            const lugar = posicoes.rotas[i].rotulo
            if (!rotulo || !lugar) return null
            return (
              <foreignObject
                key={i}
                x={lugar.x - 8}
                y={lugar.y}
                width={lugar.largura + 16}
                height={lugar.altura}
                className="pointer-events-none transition-opacity"
                style={{ opacity: foco && de !== foco && para !== foco ? 0.16 : 1 }}
              >
                <div className="flex h-full items-center justify-center">
                  <span className="rounded-md bg-(--f-surface-panel) px-1.5 text-center text-[12px] leading-[15px] text-(--f-core-white-soft)">{rotulo}</span>
                </div>
              </foreignObject>
            )
          })}
        </svg>
      </div>

      <div className="nodrag flex items-center justify-between gap-3 px-2 pb-1.5">
        <span className="flex shrink-0 items-center gap-0.5">
          <button type="button" className={botao} onClick={() => mudarZoom(zoom / PASSO_DE_ZOOM)} disabled={zoom === 1} aria-label={t('blocos.diagrama.diminuirRotulo')} title={t('blocos.diagrama.diminuir')}>
            <ZoomOut size={13} />
          </button>
          <button type="button" className={botao} onClick={() => mudarZoom(zoom * PASSO_DE_ZOOM)} disabled={zoom >= ZOOM_MAXIMO} aria-label={t('blocos.diagrama.aumentarRotulo')} title={t('blocos.diagrama.aumentar')}>
            <ZoomIn size={13} />
          </button>
          <button type="button" className={botao} onClick={() => mudarZoom(1)} disabled={zoom === 1} aria-label={t('blocos.diagrama.inteiro')} title={t('blocos.diagrama.inteiro')}>
            <Maximize size={13} />
          </button>
        </span>
        <ul className="flex h-4 min-w-0 flex-wrap justify-end gap-x-3 overflow-hidden text-[11px] leading-4 text-(--f-core-secondary)">
          {usados.map((tipo) => {
            const { nome, Icone } = VISUAL[tipo]
            return (
              <li key={tipo} style={corDo(tipo)} className="flex shrink-0 items-center gap-1">
                <Icone size={12} className="text-(--cor)" aria-hidden /> {t(nome)}
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

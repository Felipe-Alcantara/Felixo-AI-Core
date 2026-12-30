import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Download, Trash2, Upload } from 'lucide-react'
import { formatShortcutKeys } from '../../canvas/services/canvas-shortcuts'
import { useI18n } from '../../i18n/useI18n'
import exemploMare from '../../shared/theme/exemplos/mare.felixo-theme.json'
import exemploPapel from '../../shared/theme/exemplos/papel.felixo-theme.json'
import {
  CORES_ANSI,
  conferirTema,
  escreverArquivoDeTema,
  lerArquivoDeTema,
  nomeDoArquivoDeTema,
  TEMA_BYTES_MAXIMO,
  type AvisoDoTema,
  type LeituraDoTema,
  type Tema,
} from '../../shared/theme/tema-arquivo'
import { CONTRASTE_MINIMO, contrastesFracos, coresDoTema } from '../../shared/theme/tema-cores'
import { buscarTema, guardarTema, idDoTema, removerTema, TEMAS_MAXIMO, temaParaExportar } from '../../shared/theme/temas-importados'
import { useAppTheme } from '../../shared/theme/theme-context'

const GUIA_URL = 'https://github.com/Felipe-Alcantara/Felixo-AI-Core/blob/main/docs/guias/GUIA-TEMAS.md'
const EXEMPLOS = [exemploMare, exemploPapel]
const AVISOS_A_VISTA = 6
/** A linha de terminal da prévia: é o que se digita, igual nos dois idiomas. */
const [PASTA, RAMO, COMANDO] = ['~/app', 'main', '$ npm test']

/** Importar, experimentar e exportar temas de cor. A lista dos importados fica com os outros temas, em `ThemeField`. */
export function TemasImportados() {
  const { t, locale } = useI18n()
  const { theme, resolvedTheme, setTheme } = useAppTheme()
  const [previa, setPrevia] = useState<{ tema: Tema; avisos: AvisoDoTema[] } | null>(null)
  // Com `tema`, o recado só vale enquanto aquele tema está em uso.
  const [recado, setRecado] = useState<{ erro: boolean; texto: string; tema?: string } | null>(null)
  const entrada = useRef<HTMLInputElement>(null)
  const numero = (valor: number) => valor.toLocaleString(locale, { maximumFractionDigits: 1 })

  const mostrar = (leitura: LeituraDoTema) => {
    setPrevia(leitura.ok ? leitura : null)
    setRecado(leitura.ok ? null : { erro: true, texto: t(`aparencia.temas.erro.${leitura.erro}`, { limite: TEMA_BYTES_MAXIMO / 1024 }) })
  }

  const importar = async (event: ChangeEvent<HTMLInputElement>) => {
    const arquivo = event.target.files?.[0]
    // Escolher o mesmo arquivo de novo, depois de editado, precisa disparar outra vez.
    event.target.value = ''
    if (!arquivo) return
    if (arquivo.size > TEMA_BYTES_MAXIMO) return mostrar({ ok: false, erro: 'grande' })
    try {
      mostrar(lerArquivoDeTema(await arquivo.text()))
    } catch {
      setPrevia(null)
      setRecado({ erro: true, texto: t('aparencia.temas.erro.ler') })
    }
  }

  const exportar = async () => {
    const tema = temaParaExportar(resolvedTheme)
    try {
      const salvo = await window.felixo?.files?.saveTextFile({
        defaultPath: nomeDoArquivoDeTema(tema.name),
        content: escreverArquivoDeTema(tema),
        filters: [{ name: t('aparencia.temas.tipoArquivo'), extensions: ['json'] }],
      })
      if (salvo?.canceled) return
      setRecado(salvo?.ok ? { erro: false, texto: t('aparencia.temas.exportado') } : { erro: true, texto: salvo?.message ?? t('diario.erroSalvar') })
    } catch {
      setRecado({ erro: true, texto: t('diario.erroSalvar') })
    }
  }

  const usar = (tema: Tema) => {
    const id = guardarTema(tema)
    if (!id) return setRecado({ erro: true, texto: t('aparencia.temas.erro.cheio', { total: TEMAS_MAXIMO }) })
    setTheme(id)
    fecharPrevia()
    setRecado({ erro: false, texto: t('aparencia.temas.emUso', { nome: tema.name }), tema: id })
  }

  // O botão que estava em foco sai junto com a prévia: o foco volta para quem a abriu.
  const fecharPrevia = () => {
    setPrevia(null)
    entrada.current?.focus()
  }

  return (
    <div className="mt-3 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="felixo-btn felixo-settings-btn cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--color-accent)">
          <Upload size={14} aria-hidden="true" />
          {t('aparencia.temas.importar')}
          <input ref={entrada} type="file" accept=".json,application/json" className="sr-only" onChange={(event) => void importar(event)} />
        </label>
        <button type="button" onClick={() => void exportar()} className="felixo-btn felixo-settings-btn">
          <Download size={14} aria-hidden="true" />
          {t('aparencia.temas.exportar')}
        </button>
        <span className="ml-1 text-xs text-zinc-400">{t('aparencia.temas.exemplos')}</span>
        {EXEMPLOS.map((exemplo) => (
          <button key={exemplo.name} type="button" onClick={() => mostrar(conferirTema(exemplo))} className="felixo-btn felixo-settings-btn">
            {exemplo.name}
          </button>
        ))}
      </div>
      {recado && (!recado.tema || recado.tema === theme) && (
        <p role={recado.erro ? 'alert' : 'status'} className="felixo-settings-notice" data-tone={recado.erro ? 'error' : 'ok'}>
          {recado.texto}
        </p>
      )}
      {previa && <Previa key={idDoTema(previa.tema)} {...previa} numero={numero} onUsar={() => usar(previa.tema)} onCancelar={fecharPrevia} />}
      <p className="text-xs leading-relaxed text-zinc-400">
        {t('aparencia.temas.saida', { atalho: formatShortcutKeys('Mod+Alt+Shift+T', window.felixo?.platform ?? 'win32') })}{' '}
        <a href={GUIA_URL} target="_blank" rel="noreferrer" className="text-zinc-200 underline underline-offset-2">
          {t('aparencia.temas.guia')}
        </a>
      </p>
    </div>
  )
}

/** O tema antes de valer: como fica, o que do arquivo não entrou e os pares difíceis de ler. */
function Previa({ tema, avisos, numero, onUsar, onCancelar }: {
  tema: Tema
  avisos: AvisoDoTema[]
  numero: (valor: number) => string
  onUsar: () => void
  onCancelar: () => void
}) {
  const { t } = useI18n()
  const caixa = useRef<HTMLDivElement>(null)
  const fracos = contrastesFracos(tema)

  // A prévia nasce abaixo dos botões: o foco leva a pessoa (e o leitor de tela) até ela.
  useEffect(() => caixa.current?.focus(), [])

  return (
    <div ref={caixa} role="group" tabIndex={-1} aria-label={t('aparencia.temas.previa', { nome: tema.name })} className="felixo-settings-item flex flex-col gap-3" data-felixo-previa-do-tema>
      <div className="text-xs leading-relaxed text-zinc-400">
        <p className="text-[13px] font-semibold text-zinc-100">
          {tema.name} {tema.author && <span className="font-normal text-zinc-400">{t('aparencia.temas.autor', { autor: tema.author })}</span>}
        </p>
        <p>{t(buscarTema(idDoTema(tema)) ? 'aparencia.temas.atualiza' : 'aparencia.temas.previaAjuda')}</p>
      </div>
      <Amostra tema={tema} />
      {fracos.length > 0 ? (
        <div className="felixo-settings-notice" data-tone="warn">
          <p>{t('aparencia.temas.contraste', { minimo: numero(CONTRASTE_MINIMO) })}</p>
          <ul className="mt-1 list-disc pl-4">
            {fracos.map(({ par, frente, fundo, razao }) => (
              <li key={par}>
                {/* Para baixo, para 4,49 não aparecer como 4,5. */}
                {t(`aparencia.temas.par.${par}`)}: {numero(Math.floor(razao * 10) / 10)}:1 (<code>{frente}</code> / <code>{fundo}</code>)
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="felixo-settings-notice" data-tone="ok">{t('aparencia.temas.contrasteBom', { minimo: numero(CONTRASTE_MINIMO) })}</p>
      )}
      {avisos.length > 0 && (
        <div className="felixo-settings-notice" data-tone="warn">
          <p>{t('aparencia.temas.ignorado')}</p>
          <ul className="mt-1 list-disc pl-4 wrap-anywhere">
            {avisos.slice(0, AVISOS_A_VISTA).map(({ tipo, onde }, indice) => (
              <li key={indice}>{t(`aparencia.temas.ignorado.${tipo}`, { onde })}</li>
            ))}
            {avisos.length > AVISOS_A_VISTA && <li>{t('aparencia.temas.ignorado.mais', { total: avisos.length - AVISOS_A_VISTA })}</li>}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onUsar} className="felixo-btn felixo-settings-btn felixo-settings-btn-primary">{t('aparencia.temas.usar')}</button>
        <button type="button" onClick={onCancelar} className="felixo-btn felixo-settings-btn">{t('aparencia.temas.cancelar')}</button>
      </div>
    </div>
  )
}

/** Um pedaço do app e do terminal nas cores do tema. São as mesmas cores, já completas, que vão para a tela. */
function Amostra({ tema }: { tema: Tema }) {
  const { t } = useI18n()
  const { cores, terminal } = coresDoTema(tema)
  const botao = 'inline-flex h-7 items-center rounded-lg px-3 font-medium'
  return (
    <div aria-hidden="true" className="grid gap-3 rounded-lg border p-3 text-xs md:grid-cols-2" style={{ background: cores.background, borderColor: cores.border }}>
      <div className="flex flex-col gap-2 rounded-lg border p-3" style={{ background: cores.surface, borderColor: cores.border, color: cores.text }}>
        <span className="font-semibold">{t('aparencia.temas.amostra.titulo')}</span>
        <span style={{ color: cores.mutedText }}>{t('aparencia.temas.amostra.apoio')}</span>
        <span className="flex gap-2">
          <span className={botao} style={{ background: cores.accent, color: cores.onAccent }}>{t('aparencia.temas.amostra.permitir')}</span>
          <span className={`${botao} border`} style={{ background: cores.elevated, borderColor: cores.border }}>{t('aparencia.temas.amostra.recusar')}</span>
        </span>
        <span className="flex gap-3 font-medium">
          <span style={{ color: cores.success }}>{t('aparencia.temas.amostra.pronto')}</span>
          <span style={{ color: cores.warning }}>{t('aparencia.temas.amostra.atencao')}</span>
          <span style={{ color: cores.error }}>{t('aparencia.temas.amostra.erro')}</span>
        </span>
      </div>
      <div className="flex flex-col gap-1 rounded-lg border p-3 font-mono" style={{ background: terminal.background, borderColor: cores.border, color: terminal.text }}>
        <span><span style={{ color: terminal.green }}>{PASTA}</span> <span style={{ color: terminal.blue }}>{RAMO}</span> {COMANDO}</span>
        <span><span style={{ color: terminal.green }}>✓ 12</span> <span style={{ color: terminal.red }}>✗ 1</span> <span style={{ color: terminal.yellow }}>! 2</span></span>
        <span><span style={{ background: terminal.selection }}>{t('aparencia.temas.amostra.selecao')}</span></span>
        <span>$ <span className="inline-block h-3.5 w-2 align-middle" style={{ background: terminal.cursor }} /></span>
        <span className="mt-auto grid grid-cols-8 gap-1 pt-1">
          {CORES_ANSI.map((nome) => (
            <span key={nome} className="h-2.5 rounded-sm" style={{ background: terminal[nome] }} />
          ))}
        </span>
      </div>
    </div>
  )
}

/** O botão que fica sobre o cartão de um tema importado. */
export function RemoverTema({ tema }: { tema: Tema }) {
  const { t } = useI18n()
  const rotulo = t('aparencia.temas.remover', { nome: tema.name })
  return (
    <button
      type="button"
      aria-label={rotulo}
      title={rotulo}
      onClick={() => {
        if (window.confirm(t('aparencia.temas.removerPergunta', { nome: tema.name }))) removerTema(idDoTema(tema))
      }}
      className="felixo-btn-icon absolute right-2 bottom-2 rounded-md p-1 text-zinc-400 hover:bg-theme-error/10 hover:text-theme-error"
    >
      <Trash2 size={14} aria-hidden="true" />
    </button>
  )
}

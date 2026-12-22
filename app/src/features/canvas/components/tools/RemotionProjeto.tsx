import { useCallback, useEffect, useState } from 'react'
import { closeSettings } from '../../../settings/settings-events'
import { mensagemDeFalha } from '../../../shared/ipc/ipc-result'
import { getWebpageOpener } from '../../../shared/links/link-chooser-store'
import { acompanharPrevia } from '../../hooks/usePreviaDoRemotion'

const BOTAO = 'felixo-btn felixo-settings-btn'
const LICENCA = 'https://www.remotion.pro/license'

type Estado = { pasta: string | null; renderiza: boolean; criando: boolean; studio: string | null }

/**
 * O projeto de vídeo do Remotion: pergunta a licença, cria o projeto na pasta que a pessoa escolhe
 * e abre a prévia num bloco Página Web. Tudo roda no processo principal (`remotion-projeto.cjs`).
 */
export function RemotionProjeto() {
  const [estado, setEstado] = useState<Estado | null>(null)
  const [empresaGrande, setEmpresaGrande] = useState<boolean | null>(null)
  const [ocupado, setOcupado] = useState<'criar' | 'previa' | 'outro' | null>(null)
  const [andamento, setAndamento] = useState('')
  const [aviso, setAviso] = useState<{ ok: boolean; message: string } | null>(null)

  const ler = useCallback(
    () =>
      window.felixo?.remotion?.estado().then((lido) => {
        if (!lido.ok) return
        setEstado({ pasta: lido.pasta ?? null, renderiza: lido.renderiza !== false, criando: lido.criando === true, studio: lido.studio ?? null })
      }),
    [],
  )

  useEffect(() => {
    void ler()
  }, [ler])
  // Reaberta com a criação em andamento, a tela não tem o pedido para esperar: relê até terminar.
  const acompanhar = estado?.criando === true && ocupado === null
  useEffect(() => {
    if (!acompanhar) return
    const relogio = window.setInterval(() => void ler(), 2000)
    return () => window.clearInterval(relogio)
  }, [acompanhar, ler])
  useEffect(
    () =>
      window.felixo?.remotion?.onProgresso((texto) => {
        const linha = texto.trim().split('\n').at(-1)
        if (linha) setAndamento(linha)
      }),
    [],
  )

  async function pedir<T extends { ok: boolean; message?: string }>(quem: 'criar' | 'previa' | 'outro', acao: () => Promise<T> | undefined, falha: string) {
    setOcupado(quem)
    setAviso(null)
    try {
      const resposta = await acao()
      if (resposta?.ok) return resposta
      setAviso({ ok: false, message: resposta?.message ?? falha })
    } catch (erro) {
      setAviso({ ok: false, message: mensagemDeFalha(erro, falha) })
    } finally {
      setOcupado(null)
      await ler()
    }
    return null
  }

  async function criar() {
    setAndamento('')
    const feito = await pedir('criar', () => window.felixo?.remotion?.criar(empresaGrande === true), 'Não foi possível criar o projeto de vídeo.')
    if (feito?.pasta) setAviso({ ok: true, message: feito.message ?? 'Projeto criado.' })
  }

  async function abrirPrevia() {
    const aberta = await pedir('previa', () => window.felixo?.remotion?.abrirStudio(), 'Não foi possível abrir a prévia.')
    if (!aberta?.url) return
    const abrirPagina = getWebpageOpener()
    if (!abrirPagina) {
      setAviso({ ok: true, message: `Prévia no ar em ${aberta.url}` })
      return
    }
    acompanharPrevia(aberta.url)
    // O bloco nasce no canvas, atrás do diálogo de Configurações.
    closeSettings()
    abrirPagina(aberta.url)
  }

  async function fecharPrevia() {
    acompanharPrevia(null)
    await pedir('outro', () => window.felixo?.remotion?.pararStudio(), 'Não foi possível fechar a prévia.')
  }

  if (!estado) return null
  if (!estado.renderiza) {
    return <p className="mt-2 text-xs text-(--color-warning)">Este Windows é ARM: o Remotion não renderiza vídeo aqui.</p>
  }

  const criando = ocupado === 'criar' || estado.criando
  const formulario = (
    <>
      <fieldset disabled={criando} className="mt-2 text-xs text-zinc-400">
        <legend className="font-medium text-zinc-200">Licença: é para uma empresa com mais de 3 pessoas?</legend>
        <p>Grátis, inclusive para uso comercial, para pessoa física, empresa com até 3 funcionários, organização sem fins lucrativos e para avaliar.</p>
        <div className="mt-1 flex gap-4">
          {[false, true].map((resposta) => (
            <label key={String(resposta)} className="flex items-center gap-1.5">
              <input type="radio" name="remotion-licenca" checked={empresaGrande === resposta} onChange={() => setEmpresaGrande(resposta)} />
              {resposta ? 'Sim' : 'Não'}
            </label>
          ))}
        </div>
        {empresaGrande && (
          <p className="mt-1 text-(--color-warning)">
            A empresa precisa comprar a Company License: US$ 25 por mês por pessoa, ou US$ 0,01 por vídeo gerado por
            automação (mínimo de US$ 100 por mês).{' '}
            <a href={LICENCA} target="_blank" rel="noreferrer" className="underline decoration-dotted hover:text-zinc-200">
              Ver preços e comprar
            </a>
            . O app só avisa: não confere.
          </p>
        )}
      </fieldset>
      <button type="button" disabled={empresaGrande === null || criando || ocupado !== null} onClick={() => void criar()} className={`${BOTAO} mt-2`}>
        Escolher pasta e criar projeto
      </button>
      <p className="mt-1 text-xs text-zinc-500">
        Baixa cerca de 200 MB (pacotes e um navegador próprio) e ocupa perto de 1 GB no disco. Precisa de internet e
        leva alguns minutos.
      </p>
    </>
  )

  return (
    <div className="mt-2">
      {estado.pasta ? (
        <>
          <p className="break-words text-xs text-zinc-300">Projeto em {estado.pasta}</p>
          <p className="text-xs text-zinc-400">
            Abra o preset “Vídeo com código” nessa pasta e peça “um título animado de 5 segundos”. O MP4 sai em out.
          </p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <button type="button" disabled={ocupado !== null || criando} onClick={() => void abrirPrevia()} className={BOTAO}>
              {ocupado === 'previa' ? 'Abrindo a prévia…' : 'Abrir prévia no canvas'}
            </button>
            <button
              type="button"
              disabled={ocupado !== null}
              onClick={() => void pedir('outro', () => window.felixo?.remotion?.abrirPasta(), 'Não foi possível abrir a pasta.')}
              className={BOTAO}
            >
              Abrir a pasta do vídeo
            </button>
            {estado.studio && (
              <button type="button" disabled={ocupado !== null} onClick={() => void fecharPrevia()} className={BOTAO}>
                Fechar a prévia
              </button>
            )}
          </div>
          <details className="mt-2 text-xs text-zinc-400">
            <summary className="cursor-pointer">Criar em outro lugar</summary>
            {formulario}
          </details>
        </>
      ) : (
        formulario
      )}
      {criando && (
        <div className="mt-2">
          <progress aria-label="Criando o projeto de vídeo" className="w-full" />
          <p aria-live="polite" className="break-words text-xs text-zinc-400">
            {andamento || 'Preparando…'}
          </p>
          <button type="button" onClick={() => void window.felixo?.remotion?.cancelar()} className={`${BOTAO} mt-1`}>
            Cancelar
          </button>
        </div>
      )}
      {aviso && (
        <p role="status" data-tone={aviso.ok ? 'ok' : 'warn'} className="felixo-settings-notice mt-2 break-words">
          {aviso.message}
        </p>
      )}
    </div>
  )
}

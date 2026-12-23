import { useEffect, useState } from 'react'
import {
  EVENTO_DOMINIOS,
  PAINEL_REGISTRO_BR,
  resumoDoDominio,
  type DominioAcompanhado,
  type DominiosResposta,
} from '../../services/dominios'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'

const BOTAO = 'felixo-btn felixo-settings-btn'
const falha = () => translate('dominios.falhaApp')

/** A lista de domínios .br que o app confere uma vez por dia; mora no cartão "Registro.br" do catálogo. */
export function MeusDominios() {
  const { t } = useI18n()
  const [dominios, setDominios] = useState<DominioAcompanhado[]>([])
  const [nome, setNome] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    void window.felixo?.dominios
      ?.conferir()
      .then((resposta) => {
        if (resposta.ok) setDominios(resposta.dominios ?? [])
        else setErro(resposta.message ?? falha())
      })
      .catch(() => setErro(falha()))
  }, [])

  /** Adiciona ou remove; dando certo, o sino confere de novo. */
  async function mudar(acao: () => Promise<DominiosResposta> | undefined) {
    setOcupado(true)
    setErro(null)
    const resposta = await Promise.resolve(acao()).catch(() => undefined)
    setOcupado(false)
    if (!resposta?.ok) {
      setErro(resposta?.message ?? falha())
      return false
    }
    setDominios(resposta.dominios ?? [])
    window.dispatchEvent(new Event(EVENTO_DOMINIOS))
    return true
  }

  return (
    <div className="mt-3">
      <p className="text-xs font-semibold text-zinc-200">{t('dominios.titulo')}</p>
      <p className="text-xs text-zinc-500">
        {t('dominios.ajuda')}
      </p>
      <ul className="mt-1 space-y-1" aria-label={t('dominios.titulo')}>
        {dominios.map((item) => (
          <li key={item.dominio} className="flex items-center gap-2 text-xs">
            <span className="min-w-0 flex-1 break-words text-zinc-400">
              <span className="text-zinc-100">{item.dominio}</span> · {resumoDoDominio(item)}
            </span>
            <button
              type="button"
              disabled={ocupado}
              onClick={() => void mudar(() => window.felixo?.dominios?.remover(item.dominio))}
              aria-label={t('dominios.pararDe', { dominio: item.dominio })}
              className={BOTAO}
            >
              {t('dominios.remover')}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void mudar(() => window.felixo?.dominios?.adicionar(nome)).then((feito) => feito && setNome(''))
        }}
      >
        <input
          value={nome}
          onChange={(event) => setNome(event.target.value)}
          aria-label={t('dominios.adicionar')}
          placeholder={t('dominios.exemplo')}
          className="felixo-control min-w-0 flex-1 text-xs"
        />
        <button type="submit" disabled={ocupado || !nome.trim()} className={BOTAO}>
          {ocupado ? t('dominios.consultando') : t('dominios.acompanhar')}
        </button>
      </form>
      {erro && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-2">
          {erro}
        </p>
      )}
      <a
        href={PAINEL_REGISTRO_BR}
        target="_blank"
        rel="noreferrer"
        className="mt-2 mr-3 inline-block text-xs text-zinc-400 underline decoration-dotted hover:text-zinc-200"
      >
        {t('dominios.abrirRegistro')}
      </a>
    </div>
  )
}

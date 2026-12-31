import { useEffect, useState } from 'react'
import { changeAgentsFullAccess, loadAgentsFullAccess } from '../canvas/services/agents-full-access-preference'
import { LOCALES, setLocale, type AppLocale } from '../i18n/i18n-store'
import type { MessageKey } from '../i18n/messages.pt-BR'
import { useI18n } from '../i18n/useI18n'
import { usePerformanceMode } from '../shared/performance/performance-mode-context'
import { useAppTheme } from '../shared/theme/theme-context'
import { idDoTema, useTemasImportados } from '../shared/theme/temas-importados'
import { THEME_OPTIONS } from '../shared/theme/theme-options'
import type { AppTheme } from '../shared/theme/theme-storage'
import type { Opcao } from './perguntas'

export type ItemDeConfig = {
  chave: string
  rotulo: string
  atual: string
  opcoes: readonly Opcao[]
  /** Mensagem da falha; `null` = gravou. */
  gravar: (valor: string) => Promise<string | null> | null
}

/** As configurações principais, nas mesmas fontes que o diálogo de Configurações usa. */
export function useConfigTexto(): ItemDeConfig[] {
  const { t, locale } = useI18n()
  const { theme, setTheme } = useAppTheme()
  const temasImportados = useTemasImportados()
  const { performanceMode, setPerformanceMode } = usePerformanceMode()
  const [acessoTotal, setAcessoTotal] = useState(loadAgentsFullAccess)
  const [iniciar, setIniciar] = useState<boolean | null>(null)
  const [fechar, setFechar] = useState<'tray' | 'quit' | null>(null)

  // `null` = a plataforma não tem a opção, e ela não aparece.
  useEffect(() => {
    void window.felixo?.autostart?.getConfig().then((lido) => {
      if (lido.ok && lido.config?.supported) setIniciar(lido.config.enabled)
    }).catch(() => undefined)
    void window.felixo?.closeBehavior?.get().then((lido) => {
      if (lido.ok && lido.supported) setFechar(lido.behavior === 'quit' ? 'quit' : 'tray')
    }).catch(() => undefined)
  }, [])

  const simNao: Opcao[] = [{ valor: 'sim', rotulo: t('texto.sim') }, { valor: 'nao', rotulo: t('texto.nao') }]
  const ligado = (valor: boolean) => (valor ? 'sim' : 'nao')

  const itens: ItemDeConfig[] = [
    {
      chave: 'idioma', rotulo: t('idioma.rotulo'), atual: locale,
      opcoes: LOCALES.map((valor) => ({ valor, rotulo: t(`idioma.opcao.${valor}` as MessageKey) })),
      gravar: (valor) => (setLocale(valor as AppLocale), null),
    },
    {
      chave: 'tema', rotulo: t('texto.config.tema'), atual: theme,
      opcoes: [
        ...THEME_OPTIONS.map((opcao) => ({ valor: opcao.value, rotulo: String(opcao.label) })),
        ...temasImportados.map((tema) => ({ valor: idDoTema(tema), rotulo: tema.name })),
      ],
      gravar: (valor) => (setTheme(valor as AppTheme), null),
    },
    {
      chave: 'desempenho', rotulo: t('desempenho.titulo'), atual: ligado(performanceMode), opcoes: simNao,
      gravar: (valor) => (setPerformanceMode(valor === 'sim'), null),
    },
    {
      chave: 'acesso', rotulo: t('texto.config.acesso'), atual: ligado(acessoTotal), opcoes: simNao,
      gravar: async (valor) => {
        if (await changeAgentsFullAccess(valor === 'sim')) setAcessoTotal(valor === 'sim')
        return null
      },
    },
  ]
  if (iniciar !== null) {
    itens.push({
      chave: 'iniciar', rotulo: t('autostart.titulo'), atual: ligado(iniciar), opcoes: simNao,
      gravar: async (valor) => {
        const resultado = await window.felixo?.autostart?.setEnabled(valor === 'sim').catch(() => undefined)
        if (!resultado?.ok) return resultado?.message ?? t('autostart.erroSalvar')
        setIniciar(resultado.enabled)
        return null
      },
    })
  }
  if (fechar !== null) {
    itens.push({
      chave: 'fechar', rotulo: t('config.fechar.titulo'), atual: fechar,
      opcoes: [{ valor: 'tray', rotulo: t('config.fechar.bandeja') }, { valor: 'quit', rotulo: t('config.fechar.encerrar') }],
      gravar: async (valor) => {
        const resultado = await window.felixo?.closeBehavior?.set(valor as 'tray' | 'quit').catch(() => undefined)
        if (!resultado?.ok) return resultado?.message ?? t('config.fechar.erroSalvar')
        setFechar(valor as 'tray' | 'quit')
        return null
      },
    })
  }
  return itens
}

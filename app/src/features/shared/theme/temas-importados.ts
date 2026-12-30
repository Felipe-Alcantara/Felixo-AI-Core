import { useSyncExternalStore } from 'react'
import { conferirTema, type Tema } from './tema-arquivo'
import { CONTRASTE_MINIMO, CORES_BASE, coresDoTema, cssDoTema, misturar, temaCompleto, temaDoXterm } from './tema-cores'
import type { ResolvedTheme, TemaImportadoId } from './theme-storage'

/**
 * Os temas que a pessoa importou e o que está na tela. A lista mora no localStorage, ao lado da escolha do tema, com um
 * espelho no processo principal (`window-background.cjs`): ele pinta a janela antes de o renderer existir e devolve a
 * lista se o localStorage chegar vazio. O `<head>` do index.html lê a mesma chave (um teste confere).
 */
export const TEMAS_STORAGE_KEY = 'felixo-ai-core.temas'
/** Quantos temas cabem na lista; o processo principal usa o mesmo teto. */
export const TEMAS_MAXIMO = 50
const FOLHA_ID = 'felixo-tema'

/** O mesmo nome e autor é o mesmo tema: importar de novo atualiza em vez de repetir. */
export const idDoTema = (tema: Pick<Tema, 'name' | 'author'>): TemaImportadoId => `tema:${tema.name}/${tema.author}`

/** Confere cada tema de novo: o que está gravado pode ter vindo de outra versão do app, ou ter sido editado à mão. */
function conferirLista(bruto: unknown): Tema[] {
  return (Array.isArray(bruto) ? bruto : []).slice(0, TEMAS_MAXIMO).flatMap((item) => {
    const leitura = conferirTema(item)
    return leitura.ok ? [leitura.tema] : []
  })
}

function lerGravados(): Tema[] {
  try {
    return conferirLista(JSON.parse(window.localStorage.getItem(TEMAS_STORAGE_KEY) ?? '[]'))
  } catch {
    return []
  }
}

let temas: Tema[] | null = null
let ativo: Tema | null = null
const ouvintesDaLista = new Set<() => void>()
const ouvintesDoAtivo = new Set<() => void>()

export const listarTemas = (): Tema[] => (temas ??= lerGravados())
export const buscarTema = (id: string): Tema | null => listarTemas().find((tema) => idDoTema(tema) === id) ?? null

function gravar(proximos: Tema[]) {
  temas = proximos
  try {
    window.localStorage.setItem(TEMAS_STORAGE_KEY, JSON.stringify(proximos))
  } catch {
    // Sem localStorage os temas valem só para esta sessão.
  }
  window.felixo?.settings?.setCustomThemes?.(proximos)
  ouvintesDaLista.forEach((avisar) => avisar())
}

/** Guarda o tema (ou atualiza o de mesmo nome e autor). `null` quando a lista está cheia. */
export function guardarTema(tema: Tema): TemaImportadoId | null {
  const id = idDoTema(tema)
  const lista = listarTemas()
  const posicao = lista.findIndex((item) => idDoTema(item) === id)
  if (posicao < 0 && lista.length >= TEMAS_MAXIMO) return null
  gravar(posicao < 0 ? [...lista, tema] : lista.with(posicao, tema))
  return id
}

export const removerTema = (id: string) => gravar(listarTemas().filter((tema) => idDoTema(tema) !== id))

/** Volta a lista a partir do espelho do processo principal, quando o localStorage chegou vazio. */
export async function recuperarTemas() {
  if (listarTemas().length > 0) return
  const recuperados = conferirLista(await window.felixo?.settings?.getCustomThemes?.())
  if (recuperados.length > 0) gravar(recuperados)
}

export function useTemasImportados(): Tema[] {
  return useSyncExternalStore((avisar) => {
    ouvintesDaLista.add(avisar)
    return () => ouvintesDaLista.delete(avisar)
  }, listarTemas, listarTemas)
}

/** O tema próprio na tela agora; `null` com um dos temas do app. */
export const temaAtivo = () => ativo

/**
 * As opções de cor do xterm agora. O contraste mínimo só entra com tema próprio: os agentes escrevem em cores feitas
 * para fundo escuro, e num fundo claro o texto branco deles sumiria.
 */
export const coresDoXterm = () => ({ theme: temaDoXterm(ativo), minimumContrastRatio: ativo ? CONTRASTE_MINIMO : 1 })

/** Atrás das ocorrências da busca no terminal; a atual leva por cima a cor de seleção do xterm. */
export function corDaBusca() {
  if (!ativo) return '#6b5410'
  const { background, yellow } = coresDoTema(ativo).terminal
  return misturar(background, yellow, 0.4)
}

/** Quem pinta fora do CSS (o xterm) refaz as cores quando o tema próprio entra, muda ou sai. */
export function aoMudarTemaAtivo(avisar: () => void): () => void {
  ouvintesDoAtivo.add(avisar)
  return () => ouvintesDoAtivo.delete(avisar)
}

/** Troca a folha de estilo do tema na hora. As janelas soltas a copiam junto com as outras (`multijanela.ts`). */
export function aplicarTemaProprio(tema: Tema | null) {
  if (tema === ativo) return
  ativo = tema
  const folha = document.getElementById(FOLHA_ID) ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: FOLHA_ID }))
  folha.textContent = tema ? cssDoTema(tema) : ''
  document.documentElement.toggleAttribute('data-tema-proprio', tema !== null)
  ouvintesDoAtivo.forEach((avisar) => avisar())
}

/** O tema na tela como arquivo completo, para servir de modelo: o próprio, ou o do app com as cores de fábrica. */
export function temaParaExportar(resolvido: ResolvedTheme): Tema {
  if (ativo) return temaCompleto(ativo)
  const base = resolvido === 'light' ? 'light' : 'dark'
  return temaCompleto({
    format: 'felixo-theme',
    version: 1,
    name: 'Meu tema',
    author: '',
    base,
    colors:
      resolvido === 'high_contrast'
        ? { ...CORES_BASE.dark, background: '#000000', border: '#4a7d99', accent: '#67e8f9', onAccent: '#042028' }
        : CORES_BASE[base],
    terminal: { background: '#0b0f14', text: '#ffffff' },
  })
}

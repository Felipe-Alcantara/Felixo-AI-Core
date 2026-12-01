/**
 * Quais superfícies do canvas (painel de ferramenta, nota, arquivo, Mini Map,
 * Página Web) estão numa janela própria, e quais ficam por cima. O que está
 * salvo é reaberto na próxima execução; a posição de cada janela é do processo
 * principal (`window.aux.<id>.state`).
 */
const CHAVE = 'felixo.canvas.superficies-destacadas'

/**
 * Sair do app também fecha as janelas auxiliares, e isso pareceria um X da
 * pessoa. O X só apaga a lembrança depois desta espera: o app que está saindo é
 * destruído antes de ela vencer.
 */
export const ESPERA_PARA_ESQUECER_MS = 2000

export type Superficie = { id: string; porCima: boolean }

const eSuperficie = (item: unknown): item is Superficie => typeof (item as Superficie | null)?.id === 'string' && (item as Superficie).id !== ''

function ler(): Superficie[] {
  try {
    const lido: unknown = JSON.parse(localStorage.getItem(CHAVE) ?? '[]')
    return Array.isArray(lido) ? lido.filter(eSuperficie).map(({ id, porCima }) => ({ id, porCima: porCima === true })) : []
  } catch {
    return []
  }
}

/** `abertas` é o que a tela mostra; `lembradas`, o que está no disco (inclui um X ainda no prazo). */
let abertas: Superficie[] | null = null
const esquecimentos = new Map<string, ReturnType<typeof setTimeout>>()
const ouvintes = new Set<() => void>()

function gravar(lista: Superficie[]): void {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(lista))
  } catch {
    // Sem armazenamento a janela só não reabre sozinha.
  }
}

export function superficiesDestacadas(): Superficie[] {
  abertas ??= ler()
  return abertas
}

function publicar(lista: Superficie[]): void {
  abertas = lista
  ouvintes.forEach((ouvinte) => ouvinte())
}

export function assinarSuperficies(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte)
  return () => ouvintes.delete(ouvinte)
}

function cancelarEsquecimento(id: string): void {
  clearTimeout(esquecimentos.get(id))
  esquecimentos.delete(id)
}

export function destacarSuperficie(id: string): void {
  if (superficiesDestacadas().some((item) => item.id === id)) return
  cancelarEsquecimento(id)
  const nova = { id, porCima: ler().find((item) => item.id === id)?.porCima ?? false }
  gravar([...ler().filter((item) => item.id !== id), nova])
  publicar([...superficiesDestacadas(), nova])
}

export function devolverSuperficie(id: string, { peloX = false }: { peloX?: boolean } = {}): void {
  cancelarEsquecimento(id)
  const apagar = () => gravar(ler().filter((item) => item.id !== id))
  if (peloX) esquecimentos.set(id, setTimeout(apagar, ESPERA_PARA_ESQUECER_MS))
  else apagar()
  publicar(superficiesDestacadas().filter((item) => item.id !== id))
}

export function marcarPorCima(id: string, porCima: boolean): void {
  const trocar = (lista: Superficie[]) => lista.map((item) => (item.id === id ? { ...item, porCima } : item))
  gravar(trocar(ler()))
  publicar(trocar(superficiesDestacadas()))
}

/** Na partida do canvas: bloco apagado não reabre janela. */
export function esquecerSuperficiesSem(blocos: ReadonlySet<string>): void {
  for (const { id } of superficiesDestacadas()) {
    if (id.startsWith('node:') && !blocos.has(id.slice(5))) devolverSuperficie(id)
  }
}

/** Nome da janela auxiliar: legível, dentro de 40 caracteres e sem colisão entre ids parecidos. */
export function auxIdDaSuperficie(id: string): string {
  let hash = 5381
  for (let i = 0; i < id.length; i += 1) hash = ((hash * 33) ^ id.charCodeAt(i)) >>> 0
  const legivel = id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 28)
  return `s-${legivel}-${hash.toString(36)}`
}

export function recarregarSuperficiesParaTeste(): void {
  for (const id of [...esquecimentos.keys()]) cancelarEsquecimento(id)
  abertas = null
}

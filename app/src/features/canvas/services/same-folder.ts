const normalizar = (caminho: string) => {
  const barras = caminho.replace(/\\/g, '/').replace(/\/+$/, '')
  // Caminho do Windows não diferencia maiúsculas.
  return /^[a-z]:/i.test(barras) ? barras.toLowerCase() : barras
}

/** Os dois caminhos são a mesma pasta? Vazio nunca combina. */
export function mesmaPasta(a?: string, b?: string): boolean {
  return Boolean(a && b) && normalizar(a as string) === normalizar(b as string)
}

/**
 * Região viva das faixas de um bloco (retomada, chave ou conta recusada e
 * cadeia), montada com o bloco e sempre presente, invisível. As faixas visíveis
 * não são `role="status"`: elas nasciam já preenchidas, e o leitor de tela não
 * anuncia uma região viva que entra no DOM com o texto pronto. Aqui cada faixa
 * entra como um parágrafo novo (é anunciada), a que já estava não muda e a que
 * sai não é lida. `aria-atomic="false"` porque `role="status"` é atômico por
 * padrão: sem ele, cada faixa nova releria todas as outras.
 */
export function TerminalChainAnnouncer({ banners }: { banners: ReadonlyArray<{ key: string; text: string }> }) {
  return (
    <div role="status" aria-live="polite" aria-atomic="false" className="sr-only">
      {banners.map((banner) => (
        <p key={banner.key}>{banner.text}</p>
      ))}
    </div>
  )
}

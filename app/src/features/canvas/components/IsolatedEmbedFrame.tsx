import { ISOLATED_EMBED_SANDBOX } from '../services/excalidraw-embeds'

/** Frame dos embeds com script de terceiro: outra origem e sandbox sem `allow-same-origin`. */
export function IsolatedEmbedFrame({ src }: { src: string }) {
  return (
    <iframe
      className="excalidraw__embeddable"
      src={src}
      scrolling="no"
      referrerPolicy="no-referrer-when-downgrade"
      title="Excalidraw Embedded Content"
      allow="autoplay; clipboard-write; encrypted-media; picture-in-picture"
      allowFullScreen
      sandbox={ISOLATED_EMBED_SANDBOX}
    />
  )
}

/** Lugar do embed que fica em branco aqui (`opensOnlyInBrowser`); o link sai pelo navegador (guarda da janela). */
export function EmbedBrowserCard({ link }: { link: string }) {
  return (
    <div className="excalidraw__embeddable flex h-full w-full flex-col items-center justify-center gap-2 bg-zinc-800 p-4 text-center text-sm text-zinc-100">
      <p>Este link não abre dentro do desenho.</p>
      <a href={link} target="_blank" rel="noreferrer" className="underline focus-visible:outline-2">
        Abrir no navegador
      </a>
    </div>
  )
}

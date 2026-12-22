import {
  Children,
  isValidElement,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { useI18n } from '../../i18n/useI18n'
import { Check, Copy } from 'lucide-react'
import hljs from 'highlight.js/lib/core'
import bashLanguage from 'highlight.js/lib/languages/bash'
import cssLanguage from 'highlight.js/lib/languages/css'
import javascriptLanguage from 'highlight.js/lib/languages/javascript'
import jsonLanguage from 'highlight.js/lib/languages/json'
import markdownLanguage from 'highlight.js/lib/languages/markdown'
import pythonLanguage from 'highlight.js/lib/languages/python'
import typescriptLanguage from 'highlight.js/lib/languages/typescript'
import xmlLanguage from 'highlight.js/lib/languages/xml'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  MAX_MARKDOWN_CONTENT_CHARS,
  prepareMarkdownContent,
} from './markdown-content-safety'
import { hasHiddenUrlCharacters } from '../external-url-policy'
import {
  MARKDOWN_ANCHOR_ATTRIBUTE,
  markdownHeadingSlug,
} from './markdown-heading-anchor'
import {
  HIDDEN_HREF_PROPERTY,
  isRelativeMarkdownLink,
  remarkRefuseHiddenUrlCharacters,
  resolveMarkdownImageSrc,
  sanitizeMarkdownUrl,
} from './markdown-image-src'
import { MarkdownLink, type ResolveMarkdownRelativeLink } from './MarkdownLink'
import { areaDeTransferencia } from '../janelas/multijanela'

type MarkdownContentProps = {
  content: string
  /**
   * Pasta do arquivo sendo exibido, para resolver imagem com caminho
   * relativo (`./foto.png`, a convenção de imagem de post do blog) contra o
   * disco. Sem isso, caminho relativo passa como veio — o comportamento de
   * sempre, correto para markdown sem arquivo por trás (ex.: chat).
   */
  baseDir?: string
  /** Raiz que as imagens relativas não podem deixar (padrão: `baseDir`; ver `markdownImageRoot`). */
  imageRoot?: string
  /**
   * Destino, dentro da tela, dos links relativos do documento (ex.: os guias
   * do System Design citando uns aos outros). Sem ele, link relativo vira
   * texto: fora de um conjunto de documentos, ele não leva a lugar nenhum.
   * Precisa ser estável (`useMemo`/`useCallback`): uma identidade nova refaz
   * os componentes do Markdown.
   */
  resolveRelativeLink?: ResolveMarkdownRelativeLink
}

const highlightLanguageAliases: Record<string, string> = {
  html: 'xml',
  js: 'javascript',
  jsx: 'javascript',
  md: 'markdown',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  ts: 'typescript',
  tsx: 'typescript',
}

/**
 * Schema único para conteúdo vindo de agentes, arquivos e histórico.
 *
 * A lista mantém os elementos gerados pelo GFM e os componentes visuais que o
 * canvas usa. Elementos ativos/embeddables ficam fora; protocolos de URL são
 * repetidos aqui de forma explícita e a função `sanitizeMarkdownUrl` aplica a
 * mesma política quando o AST já virou props React.
 */
const MARKDOWN_SANITIZE_SCHEMA = {
  ...defaultSchema,
  tagNames: [
    'a',
    'b',
    'blockquote',
    'br',
    'code',
    'dd',
    'del',
    'details',
    'div',
    'dl',
    'dt',
    'em',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'hr',
    'i',
    'img',
    'input',
    'ins',
    'kbd',
    'li',
    'ol',
    'p',
    'pre',
    'q',
    'rp',
    'rt',
    'ruby',
    's',
    'samp',
    'section',
    'span',
    'strike',
    'strong',
    'sub',
    'summary',
    'sup',
    'table',
    'tbody',
    'td',
    'tfoot',
    'th',
    'thead',
    'tr',
    'tt',
    'ul',
    'var',
  ],
  protocols: {
    ...defaultSchema.protocols,
    cite: ['http', 'https'],
    href: ['http', 'https', 'mailto'],
    longDesc: ['http', 'https'],
    // Imagens remotas não entram no AST com `src`: a prévia mostra alt text e
    // evita request automático. `data:` ainda passa pela segunda barreira,
    // que aplica MIME raster e limite de 2 MiB em `isSafeDataImage`.
    src: ['data'],
  },
  strip: [
    'script',
    'style',
    'iframe',
    'object',
    'embed',
    'form',
    'base',
    'meta',
    'link',
    'svg',
    'math',
    'video',
    'audio',
    'source',
    'track',
  ],
}

/** O mínimo de um nó hast que o plugin abaixo precisa ler e marcar. */
type HastLinkNode = {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  data?: Record<string, unknown>
  children?: HastLinkNode[]
}

const WRITTEN_HREF_DATA_KEY = 'markdownWrittenHref'

/**
 * Plugin rehype que guarda, em `node.data`, o destino escrito de cada link
 * ANTES do `rehype-sanitize`. O sanitize apaga o `href` de esquema fora da
 * lista (`javascript:`, `file:`, `vscode:`) e o `urlTransform` nem chega a ser
 * chamado para ele; o que a política recusa depois chega vazio ao componente
 * `a`. Sem uma cópia, o link recusado virava só o rótulo e o endereço sumia.
 *
 * `node.data` e não uma propriedade: o sanitize preserva `data` (clona) sem
 * precisar de schema, e HTML cru não consegue escrever ali — um
 * `data-markdown-written-href` no documento vira propriedade, não isto. A
 * cópia nunca vira `href`: o `MarkdownLink` só a mostra na dica e a copia.
 */
function rehypeKeepWrittenHref() {
  return (tree: HastLinkNode) => {
    const visit = (node: HastLinkNode) => {
      if (node.type === 'element' && node.tagName === 'a') {
        const written = writtenHrefFromProperties(node.properties)
        if (written) node.data = { ...node.data, [WRITTEN_HREF_DATA_KEY]: written }
      }
      node.children?.forEach(visit)
    }
    visit(tree)
  }
}

/**
 * O `href`, ou — sem ele — o destino que `remarkRefuseHiddenUrlCharacters`
 * tirou por ter invisível. A propriedade some aqui, e só vale com invisível:
 * um `data-markdown-hidden-href` limpo escrito em HTML cru é ignorado.
 */
function writtenHrefFromProperties(properties: Record<string, unknown> | undefined): string | undefined {
  if (!properties) return undefined
  const { href } = properties
  const hidden = properties[HIDDEN_HREF_PROPERTY]
  delete properties[HIDDEN_HREF_PROPERTY]
  if (typeof href === 'string' && href) return href
  return typeof hidden === 'string' && hasHiddenUrlCharacters(hidden) ? hidden : undefined
}

function writtenHrefOf(node: { data?: unknown } | undefined): string | undefined {
  // `ElementData` do hast não declara a chave: ela é deste arquivo, gravada
  // por `rehypeKeepWrittenHref`.
  const value = (node?.data as Record<string, unknown> | undefined)?.[WRITTEN_HREF_DATA_KEY]
  return typeof value === 'string' ? value : undefined
}

hljs.registerLanguage('bash', bashLanguage)
hljs.registerLanguage('css', cssLanguage)
hljs.registerLanguage('javascript', javascriptLanguage)
hljs.registerLanguage('json', jsonLanguage)
hljs.registerLanguage('markdown', markdownLanguage)
hljs.registerLanguage('python', pythonLanguage)
hljs.registerLanguage('typescript', typescriptLanguage)
hljs.registerLanguage('xml', xmlLanguage)

/**
 * Uma fábrica, não um objeto fixo: `img` e `pre` (que pode renderizar outro
 * `MarkdownContent` aninhado) precisam do `baseDir` atual para resolver
 * imagem com caminho relativo, e `a` precisa do resolvedor de links
 * relativos. `react-markdown` só repassa pra cada componente o que o próprio
 * Markdown escreveu — nenhum jeito de injetar um prop extra por fora — então
 * os dois entram por closure.
 */
function createMarkdownComponents(
  baseDir: string | undefined,
  imageRoot: string | undefined,
  resolveRelativeLink: ResolveMarkdownRelativeLink | undefined,
): Components {
  return {
    h1({ children }) {
      return (
        <h1 className="text-base font-semibold text-zinc-50" {...headingAnchor(children)}>
          {children}
        </h1>
      )
    },
    h2({ children }) {
      return (
        <h2 className="text-sm font-semibold text-zinc-100" {...headingAnchor(children)}>
          {children}
        </h2>
      )
    },
    h3({ children }) {
      return (
        <h3 className="text-[13px] font-semibold text-zinc-100" {...headingAnchor(children)}>
          {children}
        </h3>
      )
    },
    h4({ children }) {
      return (
        <h4 className="text-[13px] font-semibold text-zinc-100" {...headingAnchor(children)}>
          {children}
        </h4>
      )
    },
    h5({ children }) {
      return (
        <h5 className="text-[12px] font-semibold text-zinc-200" {...headingAnchor(children)}>
          {children}
        </h5>
      )
    },
    h6({ children }) {
      return (
        <h6
          className="text-[11px] font-semibold uppercase text-zinc-300"
          {...headingAnchor(children)}
        >
          {children}
        </h6>
      )
    },
    p({ children }) {
      return <p className="whitespace-pre-wrap text-zinc-100">{children}</p>
    },
    strong({ children }) {
      return <strong className="font-semibold text-zinc-50">{children}</strong>
    },
    em({ children }) {
      return <em className="italic text-zinc-100">{children}</em>
    },
    del({ children }) {
      return <del className="text-zinc-400 line-through">{children}</del>
    },
    a({ children, href, node }) {
      return (
        <MarkdownLink
          href={href}
          resolveRelativeLink={resolveRelativeLink}
          writtenHref={writtenHrefOf(node)}
        >
          {children}
        </MarkdownLink>
      )
    },
    blockquote({ children }) {
      return (
        <blockquote className="border-l-2 border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] pl-3 text-zinc-300">
          {children}
        </blockquote>
      )
    },
    ul({ children, className }) {
      const isTaskList = className?.includes('contains-task-list')

      return (
        <ul
          className={joinClassNames(
            isTaskList
              ? 'space-y-1 pl-0 text-zinc-100'
              : 'list-disc space-y-1 pl-4 text-zinc-100 marker:text-zinc-500',
            className,
          )}
        >
          {children}
        </ul>
      )
    },
    ol({ children, className }) {
      return (
        <ol
          className={joinClassNames(
            'list-decimal space-y-1 pl-4 text-zinc-100 marker:text-zinc-500',
            className,
          )}
        >
          {children}
        </ol>
      )
    },
    li({ children, className }) {
      const isTaskItem = className?.includes('task-list-item')

      return (
        <li
          className={joinClassNames(
            isTaskItem ? 'flex list-none items-start gap-2 pl-0' : 'pl-1',
            className,
          )}
        >
          {children}
        </li>
      )
    },
    hr() {
      return <hr className="my-3 border-white/8" />
    },
    table({ children }) {
      return (
        <div className="max-w-full overflow-x-auto rounded-lg border border-white/8">
          <table className="w-full min-w-max border-collapse text-left text-[12px]">
            {children}
          </table>
        </div>
      )
    },
    thead({ children }) {
      return <thead className="bg-white/5 text-zinc-200">{children}</thead>
    },
    tbody({ children }) {
      return <tbody className="divide-y divide-white/6">{children}</tbody>
    },
    tr({ children }) {
      return <tr>{children}</tr>
    },
    th({ children }) {
      return (
        <th className="border-r border-white/6 px-3 py-2 font-semibold last:border-r-0">
          {children}
        </th>
      )
    },
    td({ children }) {
      return (
        <td className="border-r border-white/6 px-3 py-2 text-zinc-300 last:border-r-0">
          {children}
        </td>
      )
    },
    img(props) {
      return <MarkdownImage {...props} baseDir={baseDir} imageRoot={imageRoot} />
    },
    input({ checked, disabled, type }) {
      return (
        <input
          checked={checked}
          className="mr-2 align-middle accent-orange-200"
          disabled={disabled}
          type={type}
        />
      )
    },
    code({ children, className }) {
      return <code className={className}>{children}</code>
    },
    pre({ children }) {
      const language = getCodeBlockLanguage(children)
      const codeText = getCodeBlockText(children)
      const recoveredMarkdown = recoverMarkdownSwallowedByCodeBlock(codeText, language)

      if (recoveredMarkdown) {
        return (
          <>
            <CodeBlock code={recoveredMarkdown.code} language={language} />
            {/* baseDir explícito: sem isso, o `<MarkdownContent>` aninhado
              nasceria sem saber a pasta do arquivo. */}
            <MarkdownContent
              baseDir={baseDir}
              imageRoot={imageRoot}
              content={recoveredMarkdown.markdown}
              resolveRelativeLink={resolveRelativeLink}
            />
          </>
        )
      }

      return <CodeBlock code={codeText} language={language} />
    },
  }
}

function MarkdownImage({
  alt,
  src,
  title,
  baseDir,
  imageRoot,
}: ComponentProps<'img'> & { baseDir: string | undefined; imageRoot: string | undefined }) {
  const resolvedSrc =
    typeof src === 'string' ? resolveMarkdownImageSrc(src, baseDir, imageRoot ?? baseDir) : src
  const [hasError, setHasError] = useState(!resolvedSrc)
  const { t } = useI18n()

  if (hasError) {
    return (
      <span
        className="inline-flex max-w-full items-center rounded-md border border-white/8 bg-white/4 px-2 py-1 text-[12px] text-zinc-300"
        title={typeof src === 'string' ? src : title}
      >
        {alt || t('markdown.imagemIndisponivel')}
      </span>
    )
  }

  return (
    <img
      alt={alt ?? ''}
      className="max-h-64 max-w-full rounded-lg border border-white/8 object-contain"
      loading="lazy"
      onError={() => setHasError(true)}
      src={resolvedSrc}
      title={title}
    />
  )
}

function CodeBlock({ code, language }: { code: string; language: string }) {
  const { t } = useI18n()
  const highlightedCode = highlightCode(code, language)

  const [copied, setCopied] = useState(false)

  function handleCopy() {
    areaDeTransferencia()!.writeText(code).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }

  return (
    <div className="max-w-full overflow-hidden rounded-xl border border-white/8 bg-black/25">
      <div className="flex h-7 items-center justify-between border-b border-white/6 px-3 font-mono text-[10px] uppercase text-zinc-400">
        <span>{language || t('markdown.codigo')}</span>
        <button
          type="button"
          title={t('markdown.copiarCodigo')}
          onClick={handleCopy}
          className="felixo-btn flex items-center gap-1 hover:text-zinc-200"
        >
          {copied ? (
            <>
              <Check size={11} className="text-(--f-core-white-soft)" />
              <span className="normal-case text-(--f-core-white-soft)">{t('markdown.copiado')}</span>
            </>
          ) : (
            <>
              <Copy size={11} />
              <span className="normal-case">{t('markdown.copiar')}</span>
            </>
          )}
        </button>
      </div>
      <pre className="max-h-80 overflow-auto p-3 font-mono text-[12px] leading-relaxed text-zinc-200">
        {highlightedCode ? (
          <code
            className={joinClassNames(
              'hljs',
              language ? `language-${language}` : undefined,
            )}
            dangerouslySetInnerHTML={{ __html: highlightedCode }}
          />
        ) : (
          <code>{code}</code>
        )}
      </pre>
    </div>
  )
}

export function MarkdownContent({ content, baseDir, imageRoot, resolveRelativeLink }: MarkdownContentProps) {
  const { t, locale } = useI18n()
  const normalizedContent = normalizeMarkdownContent(content)
  const components = useMemo(
    () => createMarkdownComponents(baseDir, imageRoot, resolveRelativeLink),
    [baseDir, imageRoot, resolveRelativeLink],
  )

  return (
    <div className="markdown-content space-y-2 overflow-hidden text-[13px] leading-relaxed text-zinc-100">
      <ReactMarkdown
        components={components}
        rehypePlugins={[
          rehypeRaw,
          // Entre os dois: depois do HTML cru virar nó (o `rehype-raw` refaz a
          // árvore) e antes do sanitize apagar o `href` recusado.
          rehypeKeepWrittenHref,
          [rehypeSanitize, MARKDOWN_SANITIZE_SCHEMA],
        ]}
        remarkPlugins={[remarkGfm, remarkRefuseHiddenUrlCharacters]}
        urlTransform={
          resolveRelativeLink ? sanitizeMarkdownUrlKeepingRelativeLinks : sanitizeMarkdownUrl
        }
      >
        {normalizedContent.text}
      </ReactMarkdown>
      {normalizedContent.truncated && (
        <p
          className="rounded-md border border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_12%,transparent)] px-2 py-1 text-[11px] text-(--color-warning)"
          role="status"
        >
          {t('markdown.truncado', { total: MAX_MARKDOWN_CONTENT_CHARS.toLocaleString(locale) })}
        </p>
      )}
    </div>
  )
}

/**
 * A política de sempre, exceto que link relativo chega intacto ao componente
 * `a`, onde o resolvedor decide se ele tem destino. Nunca vira `href` de
 * verdade: `MarkdownLink` o troca por botão ou texto.
 */
function sanitizeMarkdownUrlKeepingRelativeLinks(value: string, key: string): string {
  if (key === 'href' && isRelativeMarkdownLink(value)) return value.trim()
  return sanitizeMarkdownUrl(value, key)
}

/** Marca o título como destino de `[texto](#slug)` (ver `markdown-heading-anchor`). */
function headingAnchor(children: ReactNode) {
  return { [MARKDOWN_ANCHOR_ATTRIBUTE]: markdownHeadingSlug(getPlainText(children)) }
}

function normalizeMarkdownContent(content: string) {
  const prepared = prepareMarkdownContent(content)

  return {
    text: unwrapMarkdownDocumentFences(prepared.text),
    truncated: prepared.truncated,
  }
}

function unwrapMarkdownDocumentFences(content: string) {
  const lines = content.split('\n')
  const normalizedLines: string[] = []
  let index = 0

  while (index < lines.length) {
    const line = lines[index]

    if (!isMarkdownFenceOpener(line)) {
      normalizedLines.push(line)
      index += 1
      continue
    }

    const closingFenceIndex = findMarkdownDocumentFenceCloser(
      lines,
      index,
      getFenceMarker(line),
    )

    if (closingFenceIndex === -1) {
      normalizedLines.push(...lines.slice(index + 1))
      break
    }

    normalizedLines.push(...lines.slice(index + 1, closingFenceIndex))
    index = closingFenceIndex + 1
  }

  return normalizedLines.join('\n')
}

function findMarkdownDocumentFenceCloser(
  lines: string[],
  openingFenceIndex: number,
  openingMarker: string,
) {
  let nestedFenceMarker = ''

  for (let index = openingFenceIndex + 1; index < lines.length; index += 1) {
    const line = lines[index]

    if (nestedFenceMarker) {
      if (isFenceCloser(line, nestedFenceMarker)) {
        nestedFenceMarker = ''
      }

      continue
    }

    if (isNonMarkdownFenceOpener(line)) {
      nestedFenceMarker = getFenceMarker(line)
      continue
    }

    if (isFenceCloser(line, openingMarker)) {
      return index
    }
  }

  return -1
}

function isMarkdownFenceOpener(line: string) {
  return /^(`{3,}|~{3,})\s*(markdown|md)\s*$/i.test(line.trim())
}

function isNonMarkdownFenceOpener(line: string) {
  return /^(`{3,}|~{3,})\s+(?!markdown\s*$|md\s*$)\S+/i.test(line.trim())
}

function isFenceCloser(line: string, openingMarker: string) {
  const trimmedLine = line.trim()

  if (!openingMarker) {
    return false
  }

  const fenceCharacter = openingMarker[0]
  const fenceLength = openingMarker.length
  const closingFencePattern = new RegExp(`^\\${fenceCharacter}{${fenceLength},}\\s*$`)

  return closingFencePattern.test(trimmedLine)
}

function getFenceMarker(line: string) {
  return line.trim().match(/^(`{3,}|~{3,})/)?.[1] ?? ''
}

function getCodeBlockLanguage(children: ReactNode) {
  let language = ''

  Children.forEach(children, (child) => {
    if (language || !isValidElement(child)) {
      return
    }

    const className = getElementClassName(child.props)
    const languageMatch = /language-([a-zA-Z0-9_-]+)/.exec(className)

    if (languageMatch) {
      language = languageMatch[1]
    }
  })

  return language
}

function getCodeBlockText(children: ReactNode) {
  let text = ''

  Children.forEach(children, (child) => {
    text += getPlainText(child)
  })

  return text
}

function getPlainText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }

  if (Array.isArray(node)) {
    return node.map((child) => getPlainText(child)).join('')
  }

  if (isValidElement(node)) {
    return getPlainText((node.props as { children?: ReactNode }).children)
  }

  return ''
}

function recoverMarkdownSwallowedByCodeBlock(codeText: string, language: string) {
  if (!language || isMarkdownLanguage(language)) {
    return null
  }

  const lines = codeText.replace(/\r\n?/g, '\n').split('\n')
  const boundaryIndex = findSwallowedMarkdownBoundary(lines)

  if (boundaryIndex === -1) {
    return null
  }

  const code = lines.slice(0, boundaryIndex).join('\n').trimEnd()
  const markdown = lines.slice(boundaryIndex).join('\n').trimStart()

  if (!code || !markdown) {
    return null
  }

  return { code, markdown }
}

function highlightCode(code: string, language: string) {
  const normalizedLanguage = normalizeHighlightLanguage(language)

  if (!normalizedLanguage) {
    return ''
  }

  try {
    return hljs.highlight(code, {
      ignoreIllegals: true,
      language: normalizedLanguage,
    }).value
  } catch {
    return ''
  }
}

function normalizeHighlightLanguage(language: string) {
  const normalizedLanguage = language.trim().toLowerCase()
  const mappedLanguage =
    highlightLanguageAliases[normalizedLanguage] ?? normalizedLanguage

  return hljs.getLanguage(mappedLanguage) ? mappedLanguage : ''
}

function findSwallowedMarkdownBoundary(lines: string[]) {
  for (let index = 1; index < lines.length; index += 1) {
    const trimmedLine = lines[index].trim()

    if (!trimmedLine || !hasCodeBefore(lines, index)) {
      continue
    }

    if (isMarkdownBlockStart(trimmedLine)) {
      return index
    }

    if (isMarkdownSectionLabel(trimmedLine) && hasMarkdownBlockSoon(lines, index)) {
      return index
    }
  }

  return -1
}

function hasCodeBefore(lines: string[], boundaryIndex: number) {
  return lines
    .slice(0, boundaryIndex)
    .some((line) => line.trim() && !isMarkdownSectionLabel(line.trim()))
}

function hasMarkdownBlockSoon(lines: string[], index: number) {
  const nextLines = lines.slice(index + 1, index + 7)

  return nextLines.some((line) => {
    const trimmedLine = line.trim()

    return trimmedLine && isMarkdownBlockStart(trimmedLine)
  })
}

function isMarkdownBlockStart(line: string) {
  return (
    /^#{1,6}\s+\S/.test(line) ||
    /^[-*_]{3,}$/.test(line) ||
    /^>\s+\S/.test(line) ||
    /^[-*+]\s+\S/.test(line) ||
    /^\d+[.)]\s+\S/.test(line) ||
    /^\|.+\|$/.test(line) ||
    /^!\[[^\]]*]\([^)]+/.test(line) ||
    /^\[[^\]]+]\([^)]+/.test(line) ||
    isMarkdownFenceOpener(line)
  )
}

function isMarkdownSectionLabel(line: string) {
  return /^[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9 "'`.,()/_-]{0,80}:\s*$/.test(line)
}

function isMarkdownLanguage(language: string) {
  return /^(md|markdown|mdx|text|txt)$/i.test(language)
}

function getElementClassName(props: unknown) {
  if (!props || typeof props !== 'object' || !('className' in props)) {
    return ''
  }

  const { className } = props as { className?: unknown }

  return typeof className === 'string' ? className : ''
}

function joinClassNames(...classNames: Array<string | undefined>) {
  return classNames.filter(Boolean).join(' ')
}

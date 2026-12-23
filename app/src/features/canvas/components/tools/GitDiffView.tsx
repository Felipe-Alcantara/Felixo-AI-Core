import { useMemo, type ReactNode } from 'react'
import type { GitRepoFile } from '../../../chat/types'
import { parseDiff, type DiffLine } from './git-diff'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

type DiffFile = {
  path: string
  untracked: boolean
  /** Aberto pelo explorador sem alteração pendente: mostra o conteúdo, não um diff. */
  clean?: boolean
} | null

type GitDiffViewProps = {
  file: DiffFile
  /** Saída bruta do `git diff`; `null` quando a leitura falhou. */
  diff: string | null
  /** O diff passou do limite de leitura e não veio. */
  tooLarge?: boolean
  loading: boolean
  /** Conteúdo do arquivo, quando ele foi aberto limpo pelo explorador. */
  content?: GitRepoFile | null
  icone: ReactNode
  /** Rótulo do cabeçalho quando o diff não é do que está por commitar (o de uma worktree ou de um commit). */
  side?: string
}

/**
 * Leitor do arquivo escolhido: o diff de quem mudou, o conteúdo de quem não.
 *
 * Os dois usam a mesma tabela com números de linha — um diff sem eles obriga
 * a abrir o arquivo para saber onde a mudança caiu, e um arquivo sem eles
 * não dá referência para conversar sobre ele.
 */
export function GitDiffView({ file, diff, tooLarge, loading, content, icone, side: rotulo }: GitDiffViewProps) {
  const { t } = useI18n()
  const lines = useMemo(() => readableLines(parseDiff(diff)), [diff])
  const contentLines = useMemo(
    () => (content && !content.binary && !content.truncated ? splitLines(content.content) : []),
    [content],
  )

  if (!file) {
    return (
      <div className="felixo-scm-diff is-empty">
        {icone}
        <p>{t('diff.escolha')}</p>
      </div>
    )
  }

  const side =
    rotulo ?? translate(file.clean ? 'diff.semAlteracoes' : file.untracked ? 'diff.novo' : 'diff.alteracoes')

  return (
    <div className="felixo-scm-diff">
      <header className="felixo-scm-diff-head">
        <span className="felixo-scm-diff-path" title={file.path}>
          {file.path}
        </span>
        <span className="felixo-scm-diff-side">
          {side}
          {content && !content.binary && ` · ${formatSize(content.size)}`}
        </span>
      </header>

      {loading && (
        <p className="felixo-scm-diff-status">
          {file.clean ? t('diff.lendoArquivo') : t('diff.lendo')}
        </p>
      )}

      {!loading && file.clean && content?.binary && (
        <p className="felixo-scm-diff-status">
          {t('diff.binario')}{formatSize(content.size)}{t('diff.binarioFim')}
        </p>
      )}

      {!loading && file.clean && content?.truncated && (
        <p className="felixo-scm-diff-status">
          {t('diff.grande')}{formatSize(content.size)}{t('diff.grandeFim')}
        </p>
      )}

      {!loading && file.clean && !content && (
        <p className="felixo-scm-diff-status">{t('diff.falhaLer')}</p>
      )}

      {!loading && file.clean && contentLines.length > 0 && (
        <div className="felixo-scm-diff-body">
          <table className="felixo-scm-diff-table is-plain">
            <tbody>
              {contentLines.map((text, index) => (
                <tr key={index} className="felixo-diff-context">
                  <td className="felixo-diff-num" aria-hidden>
                    {index + 1}
                  </td>
                  <td className="felixo-diff-text">
                    <pre>{text === '' ? ' ' : text}</pre>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && !file.clean && lines.length === 0 && (
        <p className="felixo-scm-diff-status">
          {tooLarge ? t('diff.grandeDemais') : diff === null ? t('diff.falhaDiff') : t('diff.semDiff')}
        </p>
      )}

      {!loading && !file.clean && lines.length > 0 && (
        <div className="felixo-scm-diff-body">
          <table className="felixo-scm-diff-table">
            <tbody>
              {lines.map((line, index) => (
                <tr key={index} className={`felixo-diff-${line.kind}`}>
                  <td className="felixo-diff-num" aria-hidden>
                    {line.oldNumber ?? ''}
                  </td>
                  <td className="felixo-diff-num" aria-hidden>
                    {line.newNumber ?? ''}
                  </td>
                  <td className="felixo-diff-sign">{SIGNS[line.kind]}</td>
                  <td className="felixo-diff-text">
                    <pre>{line.text === '' ? ' ' : line.text}</pre>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/** Adicionada e removida se distinguem também sem cor. */
const SIGNS: Partial<Record<DiffLine['kind'], string>> = { added: '+', removed: '−' }

/**
 * Tira o cabeçalho técnico do git (o caminho já está no topo do leitor). O
 * "diff --git" só fica quando há mais de um arquivo (diff de worktree), onde é o
 * que separa um do outro.
 */
function readableLines(lines: DiffLine[]): DiffLine[] {
  const severalFiles = lines.filter((line) => line.kind === 'meta' && line.text.startsWith('diff --git')).length > 1
  return lines.filter(
    (line) =>
      line.kind !== 'meta' ||
      !(HEADER_NOISE.test(line.text) || (!severalFiles && line.text.startsWith('diff --git'))),
  )
}

const HEADER_NOISE = /^(index [0-9a-f]+\.\.|--- |\+\+\+ |(new|deleted) file mode )/

/** Quebra em linhas sem inventar uma linha vazia extra no final do arquivo. */
function splitLines(text: string): string[] {
  const lines = text.split(/\r?\n/)
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

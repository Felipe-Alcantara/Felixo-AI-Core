import { translate } from '../../i18n/i18n-store'
import { useCallback, useEffect, useRef, useState } from 'react'
import { clearPersistenceFailure, reportPersistenceFailure } from '../services/canvas-persistence-status'
import { writeFileNodeContent } from '../services/file-node-write'

/**
 * O conteúdo por trás de um bloco de arquivo, venha ele de onde vier.
 *
 * Um bloco pode estar ligado a duas coisas diferentes:
 *
 * - um `.md` da pasta do próprio app (`fileName`), que o bloco criou e é dono;
 * - um arquivo que já existe no disco (`filePath`), aberto pela pessoa e que
 *   pertence a um projeto — o bloco só aponta para ele.
 *
 * As duas fontes têm IPC próprio, por razões de segurança que não interessam a
 * quem desenha o bloco. Este hook resolve qual usar e entrega sempre a mesma
 * coisa, para o componente cuidar de aparência e não de origem.
 */

/** Espera entre a última tecla e a gravação. */
const SAVE_DEBOUNCE_MS = 300

/** Vistas olhando cada arquivo: o observador do disco é um só, e sai com a última. */
const vistas = new Map<string, number>()

/** O mesmo bloco é desenhado de novo em cada tela extra do canvas. Devolve a saída desta vista. */
function observar(chave: string, ligar: () => unknown, desligar: () => unknown): () => void {
  vistas.set(chave, (vistas.get(chave) ?? 0) + 1)
  void ligar()
  return () => {
    const resta = (vistas.get(chave) ?? 1) - 1
    if (resta > 0) {
      vistas.set(chave, resta)
      return
    }
    vistas.delete(chave)
    void desligar()
  }
}

export type FileNodeDocument = {
  content: string
  /** `content` já é do arquivo atual, e não vazio de espera nem sobra do arquivo anterior. */
  loaded: boolean
  /** Caminho absoluto, para copiar e entregar a um agente. */
  absolutePath: string
  /** Mensagem quando o arquivo não pôde ser lido (sumiu, grande demais, sem permissão). */
  error: string
  /** Mensagem quando a última gravação não chegou ao disco; vazia se tudo gravou. */
  saveError: string
  /** Registra o texto novo na hora e agenda a gravação. */
  save: (next: string) => void
}

type Binding = {
  /** Arquivo da pasta do app. */
  fileName?: string
  /** Arquivo externo já autorizado. */
  filePath?: string
}

export function useFileNodeDocument({ fileName, filePath }: Binding): FileNodeDocument {
  const [content, setContent] = useState('')
  const [loadedSource, setLoadedSource] = useState('')
  /**
   * Só o arquivo da pasta do app precisa ser resolvido, e isso chega por IPC.
   * Um arquivo externo já *é* o caminho absoluto: guardá-lo em estado seria
   * copiar um dado que a prop já tem.
   */
  const [resolvedCanvasPath, setResolvedCanvasPath] = useState('')
  /**
   * O erro carrega de qual arquivo ele veio.
   *
   * Guardar só a mensagem obrigaria a limpá-la ao trocar de arquivo, e limpar
   * no corpo do efeito é justamente a renderização em cascata que a regra
   * `set-state-in-effect` evita. Amarrado à origem, o erro do arquivo anterior
   * simplesmente deixa de valer quando a origem muda.
   */
  const [error, setError] = useState<{ source: string; message: string } | null>(null)
  const source = filePath || fileName || ''
  const [saveError, setSaveError] = useState<{ source: string; message: string } | null>(null)

  /**
   * O que este bloco gravou por último.
   *
   * Gravar dispara o observador do próprio arquivo, que recarrega e reescreve o
   * estado — no meio de uma digitação isso devolve texto antigo e joga o cursor
   * para o fim. Comparar com o que acabamos de gravar distingue "o arquivo
   * mudou por fora" de "o arquivo mudou porque fomos nós".
   */
  const lastWrittenRef = useRef<string | null>(null)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Gravação pendente, para a saída do bloco não levar a última edição junto. */
  const pendingSaveRef = useRef<(() => void) | null>(null)

  const flushPendingSave = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    const pending = pendingSaveRef.current
    pendingSaveRef.current = null
    pending?.()
  }, [])

  useEffect(() => {
    const canvasFiles = window.felixo?.canvasFiles
    const textFiles = window.felixo?.textFiles
    let cancelled = false

    const applyContent = (next: string) => {
      if (cancelled) return
      setLoadedSource(filePath || fileName || '')
      // Eco da nossa própria gravação: o texto na tela já é este.
      if (lastWrittenRef.current !== null && next === lastWrittenRef.current) {
        return
      }
      lastWrittenRef.current = null
      setContent(next)
    }

    if (filePath && textFiles) {
      const load = () => {
        void textFiles.read({ path: filePath }).then((result) => {
          if (cancelled) return
          if (result?.ok) {
            applyContent(result.content ?? '')
            setError(null)
          } else {
            setError({
              source: filePath,
              message: result?.message ?? translate('blocos.arquivoBloco.falhaLer'),
            })
          }
        })
      }

      load()
      const parar = observar(`path:${filePath}`, () => textFiles.watch({ path: filePath }), () => textFiles.unwatch({ path: filePath }))
      const off = textFiles.onChanged((event) => {
        if (event.path === filePath) load()
      })

      return () => {
        cancelled = true
        off()
        parar()
      }
    }

    if (fileName && canvasFiles) {
      const load = () => {
        void canvasFiles.read({ name: fileName }).then((result) => {
          if (cancelled) return
          if (result?.ok) {
            applyContent(result.content ?? '')
            setError(null)
          } else {
            // Arquivo que ainda não existe volta ok com texto vazio; aqui é
            // falha de verdade (sem permissão, caminho inválido).
            setError({
              source: fileName,
              message: result?.message ?? translate('blocos.arquivoBloco.falhaLer'),
            })
          }
        })
      }

      load()
      void canvasFiles.resolve({ name: fileName }).then((result) => {
        if (!cancelled && result?.ok && result.path) setResolvedCanvasPath(result.path)
      })
      const parar = observar(`name:${fileName}`, () => canvasFiles.watch({ name: fileName }), () => canvasFiles.unwatch({ name: fileName }))
      const off = canvasFiles.onChanged((event) => {
        if (event.name === fileName) load()
      })

      return () => {
        cancelled = true
        off()
        parar()
      }
    }

    return () => {
      cancelled = true
    }
  }, [fileName, filePath])

  // Trocou ou soltou o arquivo: o conteúdo guardado deixa de valer até a próxima leitura.
  useEffect(() => () => setLoadedSource(''), [source])

  // Uma edição não gravada não pode morrer com o bloco: fechar, apagar ou
  // trocar o arquivo do bloco precisa levar a última tecla ao disco.
  useEffect(() => flushPendingSave, [flushPendingSave, fileName, filePath])

  const save = useCallback(
    (next: string) => {
      setContent(next)

      const write = () => {
        lastWrittenRef.current = next
        const target = filePath || fileName
        if (!target) return
        const key = `file:${target}`
        // Nunca dizer que gravou sem conferir: a falha fica ao lado do bloco e,
        // como o bloco pode fechar antes da resposta, também na barra de status.
        void writeFileNodeContent(window.felixo, { filePath, fileName }, next).then((outcome) => {
          if (outcome.ok) {
            clearPersistenceFailure(key)
            setSaveError(null)
            return
          }
          // O texto não chegou ao disco: um eco futuro não pode ser confundido com ele.
          if (lastWrittenRef.current === next) lastWrittenRef.current = null
          setSaveError({ source: target, message: translate('blocos.arquivoBloco.falhaSalvar', { motivo: outcome.message }) })
          reportPersistenceFailure(
            key,
            translate('blocos.arquivoBloco.falhaSalvarBloco', { motivo: outcome.message }),
          )
        })
      }

      // Agrupar as teclas evita gravar (e acordar o observador) a cada letra —
      // num arquivo de projeto de verdade isso é escrita real em disco.
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
      pendingSaveRef.current = write
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null
        pendingSaveRef.current = null
        write()
      }, SAVE_DEBOUNCE_MS)
    },
    [fileName, filePath],
  )

  return {
    content,
    loaded: source !== '' && loadedSource === source,
    absolutePath: filePath || resolvedCanvasPath,
    // Um erro de outro arquivo não fala sobre este.
    error: error && error.source === source ? error.message : '',
    saveError: saveError && saveError.source === source ? saveError.message : '',
    save,
  }
}

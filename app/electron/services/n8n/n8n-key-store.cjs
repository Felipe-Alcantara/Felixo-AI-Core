'use strict'

/**
 * @module n8n-key-store
 * Chave de API do n8n em `<userData>/addons/n8n/api-key.bin`, cifrada pelo `safeStorage`.
 *
 * A chave fica amarrada à URL em que foi salva: reconectar a adição a outro endereço nunca manda a
 * chave antiga para ele.
 */

const fs = require('node:fs')
const path = require('node:path')
const { cifraDisponivel, createEncryptedFile } = require('../../core/encrypted-file.cjs')

function createN8nKeyStore({ userData, safeStorage, fileSystem = fs }) {
  const arquivo = path.join(userData, 'addons', 'n8n', 'api-key.bin')
  const cofre = createEncryptedFile({ safeStorage, fileSystem, filePath: arquivo })
  const pronto = cofre.emFila(() => cofre.carregar()).catch(() => {})

  async function motivoSemCofre() {
    const backend = safeStorage?.getSelectedStorageBackend?.()
    if (backend === 'basic' || backend === 'basic_text') {
      return 'O chaveiro do sistema está indisponível. Desbloqueie o chaveiro para guardar a chave com segurança.'
    }
    if (!(await cifraDisponivel(safeStorage))) return 'O sistema não oferece armazenamento cifrado para a chave.'
    return null
  }

  return {
    pronto,
    ler(url) {
      try {
        const dados = JSON.parse(cofre.ler())
        return dados?.url === url && typeof dados.chave === 'string' ? dados.chave : null
      } catch {
        return null
      }
    },
    salvar(url, chave) {
      return cofre.emFila(async () => {
        const motivo = await motivoSemCofre()
        if (motivo) return { ok: false, message: motivo }
        fileSystem.mkdirSync(path.dirname(arquivo), { recursive: true })
        await cofre.gravar(JSON.stringify({ url, chave }), { mode: 0o600 })
        return { ok: true }
      })
    },
    apagar() {
      return cofre.emFila(() => {
        try {
          fileSystem.unlinkSync(arquivo)
        } catch (error) {
          if (error?.code !== 'ENOENT') throw error
        }
      })
    },
  }
}

module.exports = { createN8nKeyStore }

'use strict'

/**
 * Fachada do cofre de segredos (plano de Configurações, seção 4.2, item R2).
 *
 * Uma API só, com dois motores:
 * - o addon nativo `native/felixo-vault` (chaveiro do sistema, via `core/native-loader.cjs`),
 *   quando carrega; ou
 * - a reserva em JS: o `safeStorage` do Electron em arquivos `.bin` (um por área, JSON
 *   cifrado, gravação atômica, modo 0600), como os cofres do app já gravam hoje.
 *
 * API (tudo devolve promessa): `has(area, nome)`, `get(area, nome)` (`null` se ausente),
 * `set(area, nome, valor)`, `delete(area, nome)`, `list(area)` (só nomes, em ordem),
 * `status()` (backend e contagem por área, NUNCA valores). Áreas: `cli-accounts`, `notion`,
 * `mcp`, `speech`.
 *
 * Erros (`VaultError`, `error.code`), os mesmos nos dois motores. "Ilegível" nunca é vazio:
 * - `VAULT_AREA_INVALIDA`, `VAULT_NOME_INVALIDO`, `VAULT_VALOR_INVALIDO`, `VAULT_VALOR_GRANDE`
 *   (mais de 4096 bytes UTF-8): argumento recusado antes de tocar o armazenamento.
 * - `VAULT_ILEGIVEL`: existe e não abre (outro chaveiro, arquivo corrompido, não é UTF-8).
 *   Nada é gravado por cima.
 * - `VAULT_INDISPONIVEL`: o armazenamento não responde (chaveiro travado, sem Secret Service,
 *   sem `safeStorage`).
 * - `VAULT_LIMITE_DO_BACKEND`: só no addon (Windows: 2560 bytes por credencial). A fachada
 *   trata sozinha: o valor vai para a reserva (ver `set`).
 * - `VAULT_INTERNO`: panic capturado no Rust ou falha inesperada.
 *
 * Única diferença entre os motores: com o arquivo da área ilegível, a reserva não consegue
 * apagar UM nome (o arquivo é um bloco só) e lança `VAULT_ILEGIVEL`; o addon apaga o valor
 * mesmo com o índice de nomes corrompido.
 *
 * Nesta fase ninguém usa a fachada; os consumidores entram no R3. A reserva grava em
 * `<userData>/vault/<área>.bin` (opção `arquivos` troca o caminho de uma área), um mapa
 * `nome -> texto`, sem tocar os `.bin` dos cofres atuais.
 */

const fs = require('node:fs')
const path = require('node:path')
const { cifraDisponivel, createEncryptedFile } = require('../core/encrypted-file.cjs')

/** Contrato com `AREAS` e `LIMITE_VALOR_BYTES` em `native/felixo-vault/src/cofre.rs`. */
const AREAS = Object.freeze(['cli-accounts', 'notion', 'mcp', 'speech'])
const LIMITE_VALOR_BYTES = 4096
const LIMITE_NOME_CHARS = 128
const NOMES_RESERVADOS = Object.freeze(['__indice__', '__sonda__'])

const CODES = Object.freeze({
  AREA_INVALIDA: 'VAULT_AREA_INVALIDA',
  NOME_INVALIDO: 'VAULT_NOME_INVALIDO',
  VALOR_INVALIDO: 'VAULT_VALOR_INVALIDO',
  VALOR_GRANDE: 'VAULT_VALOR_GRANDE',
  ILEGIVEL: 'VAULT_ILEGIVEL',
  INDISPONIVEL: 'VAULT_INDISPONIVEL',
  LIMITE_DO_BACKEND: 'VAULT_LIMITE_DO_BACKEND',
  INTERNO: 'VAULT_INTERNO',
})
const CODIGOS_CONHECIDOS = new Set(Object.values(CODES))

class VaultError extends Error {
  constructor(code, message, options) {
    super(message, options)
    this.name = 'VaultError'
    this.code = code
  }
}

/** Erro do addon (já com `code` VAULT_*) passa como está; qualquer outra coisa vira `VAULT_INTERNO`. */
function normalizarErro(erro) {
  if (erro instanceof VaultError) return erro
  if (CODIGOS_CONHECIDOS.has(erro?.code)) return new VaultError(erro.code, erro.message, { cause: erro })
  const primeiraLinha = erro?.message ? String(erro.message).split('\n')[0] : String(erro)
  return new VaultError(CODES.INTERNO, `Falha inesperada no cofre: ${primeiraLinha}`, { cause: erro })
}

function textoBemFormado(texto) {
  return typeof texto.isWellFormed === 'function' ? texto.isWellFormed() : true
}

function validarArea(area) {
  if (typeof area !== 'string' || !AREAS.includes(area)) {
    throw new VaultError(CODES.AREA_INVALIDA, `Área desconhecida. Válidas: ${AREAS.join(', ')}.`)
  }
}

function validarNome(nome) {
  const invalido = (motivo) => new VaultError(CODES.NOME_INVALIDO, `Nome inválido: ${motivo}.`)
  if (typeof nome !== 'string' || nome === '') throw invalido('vazio')
  if (!textoBemFormado(nome)) throw invalido('texto malformado')
  if ([...nome].length > LIMITE_NOME_CHARS) throw invalido(`passa de ${LIMITE_NOME_CHARS} caracteres`)
  if (/\p{Cc}/u.test(nome)) throw invalido('tem caractere de controle')
  if (nome !== nome.trim()) throw invalido('tem espaço no começo ou no fim')
  if (NOMES_RESERVADOS.includes(nome)) throw invalido('nome reservado')
}

function validarValor(valor) {
  if (typeof valor !== 'string' || valor === '') {
    throw new VaultError(CODES.VALOR_INVALIDO, 'Valor vazio não é um segredo; use delete para apagar.')
  }
  if (!textoBemFormado(valor)) throw new VaultError(CODES.VALOR_INVALIDO, 'O valor tem texto malformado.')
  const bytes = Buffer.byteLength(valor, 'utf8')
  if (bytes > LIMITE_VALOR_BYTES) {
    throw new VaultError(CODES.VALOR_GRANDE, `O valor passa de ${LIMITE_VALOR_BYTES} bytes (${bytes} bytes).`)
  }
}

/** Mesma ordem do Rust: pelos bytes UTF-8 (`String::cmp`), não pelas unidades UTF-16 do `sort()`. */
function compararNomes(a, b) {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'))
}

/**
 * Reserva em JS: um arquivo `.bin` por área, JSON `{ nome: texto }` cifrado pelo `safeStorage`.
 * Arquivo ausente = área vazia; qualquer outra falha de leitura = `VAULT_ILEGIVEL`.
 */
function createReserva({ userData, safeStorage, fileSystem = fs, arquivos = {} } = {}) {
  if (typeof userData !== 'string' || !userData.trim()) throw new Error('createSecretVault requer userData.')

  const caminho = (area) => arquivos[area] ?? path.join(userData, 'vault', `${area}.bin`)
  const cofres = new Map()
  function cofre(area) {
    if (!cofres.has(area)) cofres.set(area, createEncryptedFile({ safeStorage, fileSystem, filePath: caminho(area) }))
    return cofres.get(area)
  }

  function backendSelecionado() {
    try {
      return safeStorage?.getSelectedStorageBackend?.() ?? null
    } catch {
      return null
    }
  }

  /** `null` se o `safeStorage` cifra de verdade; senão o motivo (nunca grava ou lê sem cifra). */
  async function motivoIndisponivel() {
    if (!safeStorage) return 'O sistema não oferece armazenamento cifrado (safeStorage ausente).'
    if (!(await cifraDisponivel(safeStorage))) return 'O sistema não oferece armazenamento cifrado.'
    // No Linux, `basic_text` só ofusca, não cifra: o chaveiro está fora do ar.
    if (backendSelecionado() === 'basic_text') return 'O chaveiro do sistema está indisponível (backend basic_text).'
    return null
  }

  async function exigirCifra() {
    const motivo = await motivoIndisponivel()
    if (motivo) throw new VaultError(CODES.INDISPONIVEL, motivo)
  }

  function ilegivel(area, causa) {
    return new VaultError(
      CODES.ILEGIVEL,
      `O arquivo de segredos da área '${area}' existe, mas não abre (outro chaveiro ou arquivo corrompido). Nada foi alterado.`,
      causa ? { cause: causa } : undefined,
    )
  }

  /** O mapa da área. Ausente = `{}`. Existe e não abre = `VAULT_ILEGIVEL` (nunca `{}`). */
  async function lerMapa(area) {
    try {
      fileSystem.readFileSync(caminho(area))
    } catch (erro) {
      if (erro?.code === 'ENOENT') return {}
      throw ilegivel(area, erro)
    }
    await exigirCifra()
    let mapa
    try {
      mapa = JSON.parse(await cofre(area).carregar())
    } catch (erro) {
      throw ilegivel(area, erro)
    }
    if (!mapa || typeof mapa !== 'object' || Array.isArray(mapa)) throw ilegivel(area)
    for (const [nome, valor] of Object.entries(mapa)) {
      if (typeof valor !== 'string') throw ilegivel(area)
      try {
        validarNome(nome)
      } catch {
        throw ilegivel(area)
      }
    }
    return mapa
  }

  async function gravarMapa(area, mapa) {
    await exigirCifra()
    try {
      await cofre(area).gravar(JSON.stringify(mapa), { mode: 0o600 })
    } catch (erro) {
      throw new VaultError(CODES.INDISPONIVEL, 'Não foi possível gravar o arquivo de segredos.', { cause: erro })
    }
  }

  const temNome = (mapa, nome) => Object.hasOwn(mapa, nome)

  return {
    async has(area, nome) {
      return temNome(await lerMapa(area), nome)
    },
    async get(area, nome) {
      const mapa = await lerMapa(area)
      return temNome(mapa, nome) ? mapa[nome] : null
    },
    set(area, nome, valor) {
      return cofre(area).emFila(async () => {
        // Lê antes de gravar: ilegível aborta sem sobrescrever os outros segredos da área.
        const mapa = await lerMapa(area)
        await gravarMapa(area, { ...mapa, [nome]: valor })
      })
    },
    delete(area, nome) {
      return cofre(area).emFila(async () => {
        const mapa = await lerMapa(area)
        if (!temNome(mapa, nome)) return
        const { [nome]: _removido, ...resto } = mapa
        if (Object.keys(resto).length === 0) {
          try {
            fileSystem.unlinkSync(caminho(area))
          } catch (erro) {
            if (erro?.code !== 'ENOENT') {
              throw new VaultError(CODES.INDISPONIVEL, 'Não foi possível apagar o arquivo de segredos.', { cause: erro })
            }
          }
          return
        }
        await gravarMapa(area, resto)
      })
    },
    async list(area) {
      return Object.keys(await lerMapa(area)).sort(compararNomes)
    },
    async status() {
      const motivo = await motivoIndisponivel()
      const backend = backendSelecionado()
      const areas = {}
      for (const area of AREAS) {
        try {
          areas[area] = motivo ? null : Object.keys(await lerMapa(area)).length
        } catch {
          areas[area] = null
        }
      }
      return {
        backend: backend ? `safestorage:${backend}` : 'safestorage',
        disponivel: !motivo,
        motivo: motivo ? CODES.INDISPONIVEL : null,
        limiteValorBytes: LIMITE_VALOR_BYTES,
        limiteDoBackendBytes: null,
        areas,
      }
    },
  }
}

/**
 * @param {object} opcoes
 * @param {string} opcoes.userData pasta de dados do app (a reserva grava em `<userData>/vault`)
 * @param {object} [opcoes.safeStorage] `safeStorage` do Electron (a reserva não funciona sem ele)
 * @param {object} [opcoes.fileSystem] `fs` (injetável em teste)
 * @param {Record<string,string>} [opcoes.arquivos] caminho do `.bin` por área, se não for o padrão
 * @param {() => { addon: object | null, motivo: string }} [opcoes.carregarAddon] por padrão,
 *   `obterCofreNativo` do `native-loader` (resolvido só na primeira chamada)
 */
function createSecretVault({ userData, safeStorage, fileSystem = fs, arquivos, carregarAddon } = {}) {
  const reserva = createReserva({ userData, safeStorage, fileSystem, arquivos })
  let nativo
  function motor() {
    if (!nativo) {
      const carregar = carregarAddon ?? require('../core/native-loader.cjs').obterCofreNativo
      const resultado = carregar()
      nativo = { addon: resultado.addon ?? null, motivo: resultado.motivo }
    }
    return nativo
  }

  const doAddon = (metodo, ...args) => {
    try {
      return motor().addon[metodo](...args)
    } catch (erro) {
      throw normalizarErro(erro)
    }
  }
  const usaAddon = () => Boolean(motor().addon)

  return {
    /** `'nativo'` (chaveiro do sistema) ou `'reserva'` (safeStorage em `.bin`). */
    get modo() {
      return usaAddon() ? 'nativo' : 'reserva'
    },

    async has(area, nome) {
      validarArea(area)
      validarNome(nome)
      if (!usaAddon()) return reserva.has(area, nome)
      return doAddon('has', area, nome) || reserva.has(area, nome)
    },

    async get(area, nome) {
      validarArea(area)
      validarNome(nome)
      if (!usaAddon()) return reserva.get(area, nome)
      // `null` do addon = ausente; só então olha o que a reserva guardou (valores grandes).
      return doAddon('get', area, nome) ?? reserva.get(area, nome)
    },

    async set(area, nome, valor) {
      validarArea(area)
      validarNome(nome)
      validarValor(valor)
      if (!usaAddon()) return reserva.set(area, nome, valor)
      try {
        doAddon('set', area, nome, valor)
      } catch (erro) {
        if (erro.code !== CODES.LIMITE_DO_BACKEND) throw erro
        // Passa do limite do chaveiro (Windows: 2560 bytes): fica na reserva. Grava antes de
        // tirar do addon, para o valor nunca ficar sem casa; e tira do addon para uma cópia
        // velha de lá não ganhar do valor novo no `get`.
        await reserva.set(area, nome, valor)
        doAddon('delete', area, nome)
        return undefined
      }
      // Valor que coube no chaveiro: apaga uma cópia grande antiga da reserva (melhor esforço;
      // o addon manda no `get`, então uma sobra só atrapalharia depois de um `delete`, que limpa os dois).
      try {
        await reserva.delete(area, nome)
      } catch {
        // Reserva ilegível ou indisponível não pode desfazer um `set` que o chaveiro aceitou.
      }
      return undefined
    },

    async delete(area, nome) {
      validarArea(area)
      validarNome(nome)
      if (!usaAddon()) return reserva.delete(area, nome)
      doAddon('delete', area, nome)
      return reserva.delete(area, nome)
    },

    async list(area) {
      validarArea(area)
      if (!usaAddon()) return reserva.list(area)
      const nomes = new Set([...doAddon('list', area), ...(await reserva.list(area))])
      return [...nomes].sort(compararNomes)
    },

    async status() {
      const { addon, motivo } = motor()
      if (!addon) return { ...(await reserva.status()), modo: 'reserva', motivoDaReserva: motivo }
      const status = doAddon('status')
      return { ...status, modo: 'nativo', motivoDaReserva: null }
    },
  }
}

module.exports = {
  AREAS,
  CODES,
  LIMITE_VALOR_BYTES,
  VaultError,
  createReserva,
  createSecretVault,
}

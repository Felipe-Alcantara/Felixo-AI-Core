'use strict'

const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { writeFileAtomically } = require('../../core/atomic-write.cjs')
const { cifraDisponivel, createEncryptedFile } = require('../../core/encrypted-file.cjs')
const { appText } = require('../../core/app-locale.cjs')

const CONFIG_FILE = 'speech-config.json'
const SECRET_FILE = 'speech-key.bin'

const DEFAULT_CONFIG = Object.freeze({
  baseUrl: 'https://api.openai.com/v1',
  // O modelo da OpenAI para áudio gravado; quem usar Groq/outro troca o modelo no campo.
  model: 'gpt-transcribe',
  language: 'pt',
})

// Modelos que a OpenAI desliga em 2027 (developers.openai.com/api/docs/deprecations, lida em 23/12/2026):
// o `-2025-03-20` em 20/01, os demais em 26/02. Em outro provedor o mesmo nome continua valendo.
const OPENAI_RETIRED_MODELS = new Set([
  'whisper-1',
  'gpt-4o-transcribe',
  'gpt-4o-mini-transcribe',
  'gpt-4o-mini-transcribe-2025-12-15',
  'gpt-4o-mini-transcribe-2025-03-20',
  'gpt-4o-transcribe-diarize',
])

const MODEL_MAX = 80
const LANGUAGE_PATTERN = /^([a-z]{2})(?:[-_][a-z]{2,4})?$/

/**
 * Só endereço seguro recebe a chave: https, ou http em loopback (servidor
 * local de transcrição). Qualquer outro esquema/host em texto puro mandaria a
 * chave e o áudio pela rede sem cifra.
 */
function normalizeBaseUrl(value) {
  if (typeof value !== 'string') return null
  let url
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) return null
  if (url.username || url.password) return null
  return url.toString().replace(/\/+$/, '')
}

/** O endereço aponta para esta própria máquina (servidor local de transcrição)? */
function isLoopbackBaseUrl(value) {
  const normalized = normalizeBaseUrl(value)
  if (!normalized) return false
  return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(normalized).hostname)
}

/**
 * Campo ausente usa o padrão; campo informado e inválido LANÇA erro com o
 * porquê (nada é gravado nem trocado em silêncio por outro valor).
 */
function normalizeConfig(value) {
  const raw = value && typeof value === 'object' ? value : {}
  let baseUrl = DEFAULT_CONFIG.baseUrl
  if (raw.baseUrl !== undefined && raw.baseUrl !== null) {
    baseUrl = normalizeBaseUrl(raw.baseUrl)
    if (!baseUrl) {
      throw new Error(
        appText('Endereço da API recusado: use https (ou http só em localhost/127.0.0.1), sem usuário nem senha no endereço. Endereços http de rede local ou internet mandariam a chave e o áudio sem cifra.', 'API address refused: use https (or http only on localhost/127.0.0.1), with no username or password in the address. Local network or internet http addresses would send the key and audio unencrypted.'),
      )
    }
  }
  let model = typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim().slice(0, MODEL_MAX) : DEFAULT_CONFIG.model
  // Vale na leitura (quem já salvou não para em 2027) e ao salvar, para a tela mostrar o que vai ser enviado.
  if (new URL(baseUrl).hostname === 'api.openai.com' && OPENAI_RETIRED_MODELS.has(model)) model = DEFAULT_CONFIG.model
  let language = DEFAULT_CONFIG.language
  if (raw.language !== undefined && raw.language !== null) {
    const typed = typeof raw.language === 'string' ? raw.language.trim().toLowerCase() : null
    // Vazio = automático (a API detecta o idioma). "pt-BR" vira "pt": a API pede o código ISO-639-1.
    const match = typed === '' ? [''] : typed === null ? null : LANGUAGE_PATTERN.exec(typed)
    if (!match) throw new Error(appText('Idioma inválido: use o código de 2 letras (pt, en, es…) ou deixe vazio para detectar automaticamente.', 'Invalid language: use the 2-letter code (pt, en, es…) or leave empty to detect automatically.'))
    language = match[1] ?? match[0]
  }
  return { baseUrl, model, language }
}

/**
 * Configuração do ditado por voz. A chave da API de transcrição fica cifrada
 * pelo `safeStorage` do sistema, em arquivo próprio: o renderer só descobre se
 * ela existe (`keyConfigured`) e nunca a recebe de volta. Sem cifra disponível
 * (ex.: Linux sem keyring) a chave NÃO é gravada em texto puro — o erro diz
 * por quê, em vez de guardar em silêncio algo inseguro.
 *
 * Com `addon` (cópia no cofre ligada, `vault-mirror.cjs`), a chave já copiada é usada dentro do Rust
 * e este processo não a decifra: nem ao abrir, nem para dizer que existe, nem para transcrever (R5).
 */
function createSpeechSettingsStore({ userData, safeStorage, fileSystem = fs, mirror = null, addon = null } = {}) {
  if (typeof userData !== 'string' || !userData.trim()) {
    throw new Error('createSpeechSettingsStore requer userData.')
  }
  const dir = path.join(userData, 'config')
  const configPath = path.join(dir, CONFIG_FILE)
  const secretPath = path.join(dir, SECRET_FILE)
  const cofre = createEncryptedFile({ safeStorage, fileSystem, filePath: secretPath })

  function readConfig() {
    try {
      return normalizeConfig(JSON.parse(fileSystem.readFileSync(configPath, 'utf8')))
    } catch {
      return { ...DEFAULT_CONFIG }
    }
  }

  function chmodPrivate(file) {
    try {
      fileSystem.chmodSync(file, 0o600)
    } catch {
      // Windows e alguns sistemas de arquivos não têm modo POSIX.
    }
  }

  function readKey() {
    if (!safeStorage) return ''
    try {
      return cofre.ler()
    } catch {
      return ''
    }
  }

  async function readKeyForRequest() {
    if (!safeStorage) return ''
    try {
      return await cofre.carregar()
    } catch {
      return ''
    }
  }

  const digitalDoArquivo = () => createHash('sha256').update(fileSystem.readFileSync(secretPath)).digest('hex')

  /** A digital do `.bin`, se a cópia no cofre do sistema é dele; senão `null` e vale o caminho em JS. */
  function origemNoCofre() {
    if (!addon) return null
    try {
      const origem = digitalDoArquivo()
      return addon.speechKeyReady(origem) ? origem : null
    } catch {
      return null
    }
  }

  // Com o addon, a cópia leva junto a digital do `.bin` de que saiu (`<digital>\n<chave>`, lida no Rust).
  const comoMapa = (chave) => (chave ? { apiKey: addon ? `${digitalDoArquivo()}\n${chave}` : chave } : {})

  async function copiar(anterior, chave) {
    await mirror?.(anterior, comoMapa(chave))
    // Cópia conferida: daqui em diante o JS não precisa mais do texto.
    if (origemNoCofre()) cofre.esquecer()
  }

  // Decifra a chave que já existe e, com a cópia ligada (vault-mirror.cjs), leva ao cofre do sistema.
  const pronto = cofre.emFila(async () => {
    if (!safeStorage || origemNoCofre()) return
    await cofre.carregar()
    if (mirror && readKey()) await copiar({}, readKey())
  }).catch(() => {})

  return {
    getConfig() {
      const config = readConfig()
      // Servidor local não exige chave; nuvem exige. É o que a tela e o
      // pré-teste do ditado usam para decidir se pedem a chave.
      const keyConfigured = Boolean(origemNoCofre() || readKey())
      return { ...config, keyConfigured, keyRequired: !isLoopbackBaseUrl(config.baseUrl) }
    },
    saveConfig(next) {
      const config = normalizeConfig(next)
      writeFileAtomically(fileSystem, configPath, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
      chmodPrivate(configPath)
      return config
    },
    pronto,
    setKey(key) {
      return cofre.emFila(async () => {
        const value = typeof key === 'string' ? key.trim() : ''
        if (!value || value.length > 4096) throw new Error(appText('Informe a chave da API de transcrição.', 'Enter the transcription API key.'))
        if (!(await cifraDisponivel(safeStorage))) {
          throw new Error(
            appText('Este sistema não oferece armazenamento cifrado (no Linux, um keyring como o GNOME Keyring ou o KWallet). Por segurança a chave não é gravada sem cifra.', 'This system doesn\'t offer encrypted storage (on Linux, a keyring such as GNOME Keyring or KWallet). For safety the key isn\'t written unencrypted.'),
          )
        }
        // Ao gravar, a cópia só apaga por nome: com o addon, nada a decifrar para isso.
        const anterior = mirror && !addon ? comoMapa(readKey()) : {}
        await cofre.gravar(value, { mode: 0o600 })
        chmodPrivate(secretPath)
        await copiar(anterior, value)
      })
    },
    clearKey() {
      // Na fila: um `setKey` ainda cifrando não pode regravar a chave depois de apagada.
      return cofre.emFila(async () => {
        const anterior = mirror && !addon ? readKey() : ''
        try {
          fileSystem.rmSync(secretPath, { force: true })
        } catch {
          // Nada a limpar.
          return
        }
        await mirror?.({ apiKey: anterior }, {})
      })
    },
    /** Só o processo principal chama isto, imediatamente antes da requisição. */
    readKeyForRequest,
    /** Com valor, o Rust pode enviar com a chave do cofre; `null`, o JS envia com `readKeyForRequest`. */
    origemNoCofre,
    readConfig,
  }
}

module.exports = {
  DEFAULT_CONFIG,
  createSpeechSettingsStore,
  isLoopbackBaseUrl,
  normalizeBaseUrl,
  normalizeConfig,
}

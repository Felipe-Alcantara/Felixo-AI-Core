'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { assincrono } = require('./safe-storage.cjs')
const { createAgentPermissions } = require('../services/agent-permissions.cjs')
const { CRACHA_ENV, lerCredencial } = require('../services/agent-request-credential.cjs')
const { criarRepositorioDePedidos } = require('../services/fetch-all/agent-requests.cjs')

/** Chaveiro falso que cifra de verdade o bastante para o teste: quem não o usa não grava nada que abra. */
const chaveiro = () =>
  assincrono({
    isEncryptionAvailable: () => true,
    encryptString: (texto) => `v11${Buffer.from(texto).toString('base64')}`,
    decryptString: (cifrado) => {
      const texto = cifrado.toString()
      if (!texto.startsWith('v11')) throw new Error('não abre')
      return Buffer.from(texto.slice(3), 'base64').toString('utf8')
    },
  })

/**
 * As permissões de verdade, com arquivo próprio, e a fila como o `felixo` de um terminal a vê.
 * `reabrir()` é o app abrindo de novo com o mesmo perfil.
 */
async function montarPermissoes(opcoes = {}) {
  const userData = opcoes.userData ?? fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-permissoes-'))
  const safeStorage = opcoes.safeStorage ?? chaveiro()
  const abrir = async () => {
    const permissoes = createAgentPermissions({ userData, safeStorage })
    await permissoes.carregar()
    return permissoes
  }
  const permissoes = await abrir()
  /** A fila do terminal `terminalId`, que roda `command`, com o crachá que o app deu a ele. */
  const filaDoTerminal = (pasta, terminalId, command, extras = {}) =>
    criarRepositorioDePedidos({
      pasta,
      credencial: lerCredencial({ FELIXO_TERMINAL_ID: terminalId, [CRACHA_ENV]: permissoes.crachaPara(terminalId, command) }),
      ...extras,
    })
  return { permissoes, userData, safeStorage, arquivo: path.join(userData, 'config', 'agent-permissions.bin'), reabrir: abrir, filaDoTerminal }
}

module.exports = { chaveiro, montarPermissoes }

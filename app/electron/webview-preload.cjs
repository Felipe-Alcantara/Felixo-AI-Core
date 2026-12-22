'use strict'

/**
 * Único preload dos blocos Página Web (fixado em `navigation-guard.cjs`). Serve
 * aos scripts de usuário: roda os de `document-start` antes do código da página
 * e abre a escrita de `GM_setValue`. Nada é exposto ao mundo da página, então o
 * site não alcança nenhuma destas pontes. Preload em sandbox não lê arquivos do
 * app: o número do mundo repete `MUNDO_ISOLADO_SCRIPTS` (há teste).
 */

const { contextBridge, ipcRenderer, webFrame } = require('electron')

const MUNDO_ISOLADO_SCRIPTS = 1158

contextBridge.exposeInIsolatedWorld(MUNDO_ISOLADO_SCRIPTS, 'felixoGM', {
  set: (id, chave, valor) => ipcRenderer.send('userscripts:set-value', { id, chave, valor }),
})

for (const { mundo, codigo } of ipcRenderer.sendSync('userscripts:document-start') ?? []) {
  if (mundo === 'isolado') void webFrame.executeJavaScriptInIsolatedWorld(MUNDO_ISOLADO_SCRIPTS, [{ code: codigo }])
  else void webFrame.executeJavaScript(codigo)
}

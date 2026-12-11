/** Estado da adição do n8n, como `electron/services/n8n/n8n-service.cjs` devolve. */
export type N8nStatus = {
  modo: 'nenhum' | 'local' | 'remoto'
  estado: 'sem-docker' | 'docker-parado' | 'nao-instalado' | 'parado' | 'ligando' | 'rodando' | 'com-erro' | 'sem-resposta'
  url: string
  imagem: { nome: string; versao: string; tamanhoMb: number }
  iniciaComComputador?: boolean
  imagemInstalada?: string
  detalhe?: string
}

export type N8nActionResult = { ok: boolean; message?: string; needsConfirmation?: boolean }

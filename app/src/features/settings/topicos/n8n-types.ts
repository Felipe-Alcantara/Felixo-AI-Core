/** Estado da adição do n8n, como `electron/services/n8n/n8n-service.cjs` devolve. */
export type N8nStatus = {
  modo: 'nenhum' | 'local' | 'remoto'
  estado: 'sem-docker' | 'docker-parado' | 'nao-instalado' | 'parado' | 'ligando' | 'rodando' | 'com-erro' | 'sem-resposta'
  url: string
  imagem: { nome: string; versao: string; tamanhoMb: number }
  iniciaComComputador?: boolean
  imagemInstalada?: string
  detalhe?: string
  /** Há chave de API salva para esta URL (a chave em si nunca vem para a tela). */
  temChave?: boolean
}

export type N8nActionResult = { ok: boolean; message?: string; needsConfirmation?: boolean }

/** Uma execução como o main devolve: só metadados e o erro já censurado. */
export type N8nExecution = {
  id: string
  workflowId: string
  workflowName: string
  status: string
  mode: string
  startedAt: string | null
  durationMs: number | null
  erro: string | null
}

export type N8nExecutionsResult = {
  ok: boolean
  message?: string
  /** Ausente só quando o pedido falhou antes de ler o estado. */
  estado?: N8nStatus['estado']
  modo?: N8nStatus['modo']
  semChave?: boolean
  chaveRecusada?: boolean
  execucoes?: N8nExecution[]
  workflows?: { id: string; name: string }[]
}

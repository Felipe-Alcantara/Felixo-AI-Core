/** Estado da adição do n8n, como `electron/services/n8n/n8n-service.cjs` devolve. */
export type N8nStatus = {
  modo: 'nenhum' | 'local' | 'remoto'
  estado: 'sem-docker' | 'docker-parado' | 'nao-instalado' | 'parado' | 'ligando' | 'rodando' | 'com-erro' | 'sem-resposta'
  url: string
  imagem: { nome: string; versao: string; tamanhoMb: number }
  iniciaComComputador?: boolean
  imagemInstalada?: string
  /** Versão do contêiner; `null` numa imagem que o app não pôs ali. */
  versaoInstalada?: string | null
  /** A instalação é de uma versão anterior à do app: a tela oferece atualizar. */
  podeAtualizar?: boolean
  detalhe?: string
  /** Os nós Code rodam num contêiner à parte (só na instância local; condição para os agentes criarem workflows). */
  runnersExternos?: boolean
  /** Há chave de API salva para esta URL (a chave em si nunca vem para a tela). */
  temChave?: boolean
  /** MCP do n8n para os agentes: há token guardado, e se o cadastro de edição existe. */
  mcp?: { configurado: boolean; edicao: boolean } | null
}

export type N8nActionResult = { ok: boolean; message?: string; needsConfirmation?: boolean }

/** Quanto das imagens (n8n e runner somados) já está neste computador, em MB comprimidos. */
export type N8nProgress = { baixadoMb: number; totalMb: number }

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

/** Uma falha como o aviso recebe: sem duração nem erro, que o bloco mostra. */
export type N8nFailure = Pick<N8nExecution, 'id' | 'workflowId' | 'workflowName' | 'status' | 'startedAt'>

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

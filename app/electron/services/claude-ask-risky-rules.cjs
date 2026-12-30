'use strict'

/**
 * Regras `permissions.ask` do Claude Code para o preset "Parar nas ações de risco": enviar ou
 * publicar código, mandar mensagem, apagar e gastar. Regra `ask` faz perguntar em qualquer modo,
 * inclusive no acesso total.
 *
 * shortcut: casa o texto do comando e o nome da ferramenta; `bash -c`, o caminho completo do
 * programa, um script ou o navegador passam direto. Barreira de verdade pede sandbox ou um
 * hook PreToolUse.
 */

// Valem para as ferramentas de terminal Bash e PowerShell.
const COMMANDS = [
  // Enviar código (`git -C pasta push` não casa com `git push *`).
  'git push *', 'git * push *', 'git * push',
  'gh pr create *', 'gh pr merge *', 'gh pr comment *', 'gh pr review *', 'gh pr close *',
  'gh issue create *', 'gh issue comment *', 'gh issue close *',
  'gh release *', 'gh repo create *', 'gh repo delete *', 'gh repo edit *',
  'gh gist create *', 'gh gist delete *', 'gh api *', 'gh workflow run *',
  // Publicar e implantar.
  'npm publish *', 'pnpm publish *', 'yarn publish *', 'cargo publish *', 'twine upload *', 'docker push *',
  'npm run deploy*', '* deploy', '* deploy *', 'vercel *', 'npx vercel *', 'railway up *',
  'terraform apply *', 'terraform destroy *', 'kubectl apply *', 'kubectl delete *', 'supabase db push *',
  // Apagar e descartar trabalho (`Remove-Item` também casa com del, rd, ri e rm no PowerShell).
  'rm *', 'rmdir *', 'Remove-Item *', 'find * -delete*', 'find * -exec rm *',
  'git clean *', 'git reset --hard *', 'git checkout -- *', 'git restore *', 'git branch -D *',
  'git stash drop *', 'git stash clear *',
]

// Pedaço do nome da ferramenta MCP, em qualquer servidor.
const MCP_ACTIONS = [
  // Mandar mensagem e publicar.
  'send', 'reply', 'forward', 'publish', 'posts_create', 'create_post', 'cross_post', 'post_message', 'schedule_message',
  'create*comment', 'add*comment',
  // Apagar (os nomes em português são do Felixo Notion MCP; `remover_coluna` já casa com `remove`).
  'delete', 'remove', 'trash', 'apagar', 'limpar', 'substituir_conteudo',
  // Código.
  'push', 'merge', 'create_pull_request', 'create_or_update_file',
  // Mudar DNS (Porkbun): um erro tira site e e-mail do ar. Os verbos separam da leitura (`list_dns_records`).
  'create_dns', 'update_dns', 'import_dns', 'restore_dns', 'update_nameservers', 'create_url_forward',
  'create_glue', 'update_glue', 'update_contacts', 'prepare_transfer', 'start_transfer',
  'create_cloudflare', 'edit_cloudflare', 'set_cloudflare', 'connect_domains', 'retry_cloudflare',
  'rollback_cloudflare', 'disconnect_cloudflare',
  // Jira e Confluence: mudar o trabalho dos outros e abrir página na internet.
  'editJiraIssue', 'transitionJiraIssue', 'updateConfluenceContent', 'enableConfluencePublicLink',
  // Gastar.
  'buy', 'purchase', 'refund', 'create_payment', 'create_invoice', 'generate', 'upscale',
  // Firecrawl: rastrear, acompanhar e navegar na nuvem gastam créditos (`*crawl*` pegaria o nome do servidor).
  'firecrawl_crawl', 'firecrawl_monitor_create', 'firecrawl_monitor_update', 'firecrawl_monitor_run', 'firecrawl_interact',
  // Stripe: uma ferramenta só faz reembolso, cobrança e cancelamento, e o nome dela não diz qual.
  'stripe_api_write', 'transfer_money', 'convert_currency',
  // Zapier: a escrita genérica e o agente dando a si mesmo uma ação nova.
  'execute_zapier_write_action', 'enable_zapier_action',
  // HubSpot (conector do claude.ai): todo `manage_*` grava no CRM, e o feedback manda texto para fora.
  'manage_', 'submit_feedback',
  // Shopify: o que escreve na loja sem ter "delete" ou "publish" no nome.
  'graphql_mutation', 'theme_bash', 'theme_commit', 'import_mock_shop', 'create_store', 'create-digital-product',
]

const RISKY_ASK_RULES = Object.freeze([
  ...['Bash', 'PowerShell'].flatMap((tool) => COMMANDS.map((command) => `${tool}(${command})`)),
  ...MCP_ACTIONS.map((action) => `mcp__*__*${action}*`),
  // `*deploy*` pegaria também as consultas (list_deployments).
  'mcp__*__deploy*', 'mcp__*__*deploy', 'mcp__*__create*deploy*',
  // Porta genérica de alguns servidores: chama qualquer ferramenta por nome (as duas últimas, Atlassian).
  'mcp__*__call_tool', 'mcp__*__call_operation', 'mcp__*__executeWrite', 'mcp__*__executeDestructive',
])

module.exports = { RISKY_ASK_RULES }

-- Cada linha de `agent_usage_accounts` passa a ser um LOGIN (a pasta de um perfil ou o login do sistema de
-- uma CLI), e a conta real é a identidade que a CLI informa nele. O índice único proibia dois logins da
-- mesma conta: o segundo ficava sem identidade e aparecia no painel como outra conta.
--
-- Nada de medição nem da cadeia de contas muda: os ids continuam os do perfil, e quem junta os logins da
-- mesma conta é a leitura (agent-usage-accounts.cjs). Rodar de novo não muda nada.
DROP INDEX IF EXISTS idx_agent_usage_accounts_identity;
CREATE INDEX IF NOT EXISTS idx_agent_usage_accounts_identity
  ON agent_usage_accounts(provider_id, identity_key)
  WHERE identity_key IS NOT NULL AND archived_at IS NULL;

-- O login sem identidade ganha a da última medição dele, que a própria CLI informou.
UPDATE agent_usage_accounts
SET identity_key = medida.observed_identity_key,
    identity_display = medida.observed_identity_display,
    identity_source = 'cli'
FROM (
  SELECT account_id, observed_identity_key, observed_identity_display,
         ROW_NUMBER() OVER (PARTITION BY account_id ORDER BY collected_at DESC, rowid DESC) AS ordem
  FROM agent_usage_samples
  WHERE observed_identity_key IS NOT NULL
    AND status IN ('current', 'stale')
    AND metrics_json != '[]'
) AS medida
WHERE medida.account_id = agent_usage_accounts.id
  AND medida.ordem = 1
  AND agent_usage_accounts.identity_key IS NULL;

-- Avisos que só existiam por causa da confusão acima, gravados como erro a cada rodada. Sem número
-- nenhum dentro: não são medição.
DELETE FROM agent_usage_samples
WHERE metrics_json = '[]'
  AND (error_message LIKE 'A CLI informou outra conta;%'
    OR error_message LIKE 'Há mais de uma conta sem identidade vinculada;%'
    OR error_message LIKE 'A fonte não informou uma identidade estável;%');

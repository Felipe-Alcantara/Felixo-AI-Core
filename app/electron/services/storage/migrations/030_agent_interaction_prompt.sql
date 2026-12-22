-- Identidade do prompt de cada interação (PromptInsertion), nunca o texto dele.
-- Interação digitada (kind = 'manual') fica com tudo nulo.
ALTER TABLE agent_interactions ADD COLUMN source TEXT;
ALTER TABLE agent_interactions ADD COLUMN prompt_id TEXT;
ALTER TABLE agent_interactions ADD COLUMN prompt_name TEXT;
-- Composição: nomes em JSON, na ordem em que foram juntados.
ALTER TABLE agent_interactions ADD COLUMN prompt_names TEXT;
ALTER TABLE agent_interactions ADD COLUMN auto_submit INTEGER;

-- O que a sessão entregou: assunto do último commit feito na pasta enquanto ela esteve aberta.
-- Nunca texto de prompt; nulo = sem resultado registrado.
ALTER TABLE agent_sessions ADD COLUMN result TEXT;

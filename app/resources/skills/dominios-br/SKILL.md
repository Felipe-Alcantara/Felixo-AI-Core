---
name: dominios-br
description: Consultar um domínio .br (quando vence, onde está o DNS, se alguém já registrou) com `felixo dominio`, e guiar a pessoa no painel do Registro.br para registrar, renovar ou mudar DNS. Use quando o assunto for domínio .br ou "meu site ou e-mail não abre".
---

# Domínios .br

```bash
felixo dominio nome.com.br          # texto curto
felixo dominio nome.com.br --json   # dominio, situacao, venceEm, servidores, dnssec, zona
```

Só lê, no serviço público do Registro.br. Não precisa de conta nem de chave.

## Como responder

- **Consulte antes de afirmar.** Vencimento e DNS saem do comando, não da memória.
- **Vencimento:** use a data de `venceEm` como está (AAAA-MM-DD), sem converter fuso.
- **Onde está o DNS:** diga o campo `zona`. `Registro.br` quer dizer que todo
  registro DNS se muda no painel do próprio Registro.br.
- **`nao-registrado` não é "está livre".** Quer dizer que ninguém registrou: o nome
  pode ser reservado ou estar em liberação. Peça para confirmar na busca do
  registro.br.
- **Não afirme preço.** Mande conferir no registro.br.
- Sem resposta do comando (sem internet, erro), diga isso. Não invente.
- Uma consulta por domínio que a pessoa citou: não varra listas de nomes nem
  copie os dados para fora (a política de uso do Registro.br proíbe).

## Registrar, renovar ou mudar DNS

Só o titular faz, no painel, com o login dele. Abra o painel e explique o passo:

```bash
felixo browser open https://registro.br --embedded
```

**Não** peça a senha, não digite login nem senha na página e não tente automatizar
o painel: a pessoa entra e clica.

Se ela quer que um agente mude o DNS sozinho, explique a alternativa: trocar os
servidores do domínio (no painel) para um provedor que tenha MCP, como a Vercel.
Avise antes que a troca move **site e e-mail** juntos: os registros atuais precisam
existir no provedor novo, senão os dois param.

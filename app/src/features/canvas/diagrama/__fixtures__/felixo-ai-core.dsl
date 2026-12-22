# Desenhado a partir do código do repositório Felixo AI Core.
# Fontes: app/src/features, app/electron (preload, services, cli).
titulo Felixo AI Core
direcao baixo

pessoa voce "Você"

grupo app "App de mesa (Electron)" {
  grupo janela "Janela (React)" {
    tela canvas "Canvas" "Terminais, notas, páginas web e grupos num quadro só"
    tela pedidos "Aprovações" "Mostra o que o agente pediu e espera o seu clique"
  }

  servico ponte "Preload" "A única passagem entre a janela e o sistema"

  grupo nucleo "Processo principal (Node)" {
    servico repositorios "Armazenamento" "Repositórios de dados e migrações"
    servico pty "Terminais" "Abre e mantém cada agente vivo"
    servico integracoes "Integrações" "Git, GitHub, Notion, n8n e MCPs"
    servico contas "Contas e limites" "Perfis, uso e troca de conta"
    servico vigia "Vigia de pedidos" "Percebe o que os agentes pediram"
  }
}

externo agentes "Agentes de IA" "Claude, Codex, Gemini e outras CLIs"
externo servicos "Serviços externos" "GitHub, Notion, n8n e servidores MCP"

grupo disco "No computador" {
  dados banco "SQLite" "Canvas, notas, automações e histórico"
  dados cofre "Cofre" "Chaves cifradas pelo sistema"
}

voce -> canvas : usa
voce -> pedidos : aprova
canvas -> ponte : pede uma ação
pedidos -> ponte : responde
ponte -> repositorios : salva o canvas
ponte -> pty : abre e digita
ponte -> integracoes : chama
repositorios -> banco : grava
pty -> contas : usa a conta certa
pty -> agentes : executa
integracoes -> servicos : consulta
integracoes -> cofre : lê chaves
contas -> cofre : guarda chaves
agentes -> vigia : pede com o comando felixo
vigia ..> pedidos : avisa a janela

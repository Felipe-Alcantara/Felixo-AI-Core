# Novidades

Resumo do que muda no Felixo AI Core, escrito para quem usa o app. Cada bloco cobre uma atualização publicada: o mais recente fica no topo e é o texto da release dessa versão. As notas técnicas de cada versão estão nas [Releases](https://github.com/Felipe-Alcantara/Felixo-AI-Core/releases), e o histórico completo está no `git log`.

## Atualização de 22 de dezembro de 2026 (reúne o que entrou desde 25/11)

### Novidades

- **Janelas:** o terminal, os painéis, os blocos e o canvas inteiro podem ir para outra janela ou outro monitor sem reiniciar o agente. Há também um modo picture-in-picture, sempre no topo. No Windows e no Linux, fechar a janela esconde o app na bandeja e os agentes seguem rodando.
- **Terminais lado a lado:** arraste o cabeçalho até a borda de outro painel para dividir a tela, use tela cheia e pule entre agentes com Alt+1 a Alt+9.
- **Configurações:** viraram um diálogo sobre o app, com busca e tópicos (Aparência, Agentes, Contas e limites, Integrações, Privacidade, Voz, Atalhos e outros).
- **MCP:** um catálogo instala e testa servidores sem terminal, com OBS, Zernio e GitHub, e você escolhe quais cada agente recebe.
- **n8n:** instale e ligue o n8n pelo app, veja as execuções recentes num bloco e deixe os agentes listarem, criarem e rodarem workflows.
- **Contas e modelos:** a lista de modelos é a da conta escolhida, com a versão real ao lado do apelido, e o app avisa quando um modelo vai sair de linha.
- **Limites e uso:** uma tela só diz qual conta usar agora, quanto falta e quem está gastando.
- **GitHub:** várias contas ao mesmo tempo, escolhidas por agente.
- **Presets:** levam prompts, campos para preencher na abertura e as ferramentas que exigem.
- **Pergunta rápida:** a caixa Perguntar consulta uma IA sem abrir terminal.
- **Tarefas Notion:** o Painel ganhou o botão "Abrir pasta" nos repositórios que têm pasta local.
- **Cofre:** chaves e tokens ganharam uma cópia no cofre do sistema operacional.
- **Também:** áudio e vídeo tocam no bloco de arquivo, um gerador monta prompts a partir do objetivo e do contexto, e a mesma mensagem pode ir para vários agentes de uma vez.

### Correções

- Uma nota editada logo antes de fechar o app não se perde mais.
- Se o terminal for encerrado no meio de um texto grande, o app não diz mais que o texto foi enviado. O aviso de "enviado sem o arquivo de contexto" também não aparece quando o terminal recusou o texto.
- Chaves, tokens e senhas são escondidos do mesmo jeito em todo o app, inclusive nos erros do Git e no que os agentes leem do canvas.
- Os menus "Ligar agente" e de cor da moldura não saem mais do bloco nem da janela.
- O Ctrl+K se apresenta como busca de blocos e, apertado de novo, volta o cursor ao campo.
- Um prompt do catálogo que você editou aparece uma vez só no Chat, com o botão "Restaurar padrão".
- As CLIs instaladas pelo app são consertadas na abertura quando ficam incompletas, e a versão anterior volta se a atualização falhar.
- As últimas colunas do terminal não saem mais cortadas, e a barra de rolagem aparece sozinha no Claude Code e no Codex.
- Recolher a gaveta do terminal não apaga mais o que você estava digitando.
- Com o canvas travado, os botões de remover aparecem desativados e dizem o motivo.
- Um preset recebido de outra pessoa chega sempre com o acesso total desligado, e o app avisa quais prompts faltam.
- Exportar um prompt em .md leva os campos do gerador, e ele continua com "Editar no gerador" depois de importado.
- O painel de aprovações mostra quando o Claude Code para pedindo permissão no terminal, com um botão para ir até ele, e os avisos de horário agendado.

Ficaram de fora os ajustes internos de testes, de integração contínua e de release. Estão no `git log`.

## Atualização de 25 de novembro de 2026 (reúne o que entrou desde 18/11)

### Novidades

- **Navegador:** o agente controla o bloco Página Web com rolagem, teclas e logs de console, navegação e rede. Qualquer modelo pode usar isso.
- **Scripts de página:** o bloco Página Web aceita scripts de usuário, no estilo do Tampermonkey.
- **Orquestrador:** um coordenador pede um agente por task, e o app abre os terminais depois que você aceita o plano, dentro dos limites. O painel também aceita um lote de tasks, com um grupo de terminais e o progresso de cada task no canvas.
- **Agentes:** o resultado do produtor só é liberado depois que o checador aprova, e as recusas ficam registradas.
- **Retomada:** um workflow multiagente interrompido guarda um ponto de salvamento por agente e ganha o botão Retomar workflow.
- **Prompts:** o app pode oferecer o WORKFLOW 3.0 no contexto inicial. A opção liga e desliga nas Configurações.
- **Terminais:** a leitura dos terminais reconhece o Gemini CLI. Um aviso no bloco do Gemini explica a recusa da conta pessoal e indica a Antigravity.
- **Esforço:** o rótulo do terminal mostra o esforço escolhido, depois do modelo.
- **Painel Notion:** a database de detalhes recarrega sozinha a cada 10 minutos, e o cartão mostra se o repositório tem pasta local.
- **Openia:** o app avisa quando o Openia instalado é anterior à versão 0.2.0.
- **Canvas:** a gaveta encolhe até 320 px em janela estreita, e uma dica ensina a fixar Prompts e Skills.
- **Performance:** quando o processo de GPU cai, o app recomenda o modo compatível.

### Correções

- Ações do canvas que falhavam sem aviso agora mostram a falha, em vez de sumir ou parecer bem-sucedidas.
- Uma falha ao carregar um bloco fica contida e não derruba o resto do canvas.
- O selo de plano do Codex mostra o plano da conta, não o nível do limite.
- O Codex sobe mesmo com uma pasta de perfil de caminho longo.
- Foco, teclado e nomes acessíveis em menus e painéis do canvas.

Ficaram de fora os ajustes internos de testes, de integração contínua e de release. Estão no `git log`.

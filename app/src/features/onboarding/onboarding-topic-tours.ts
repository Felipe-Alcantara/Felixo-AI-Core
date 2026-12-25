import type { AnchorId, CardSide, StepDef, StepTarget, TourDef } from './onboarding-catalog'
import type { MessageKey } from './onboarding-messages'

/**
 * Tours por assunto, abertos pela Ajuda: para que serve cada função e quando usar.
 * O tour inicial fica curto; o resto mora aqui. Como o inicial, só destacam e
 * explicam: não clicam, não abrem seção nem painel e não criam nada.
 *
 * Quando o controle está numa seção fechada (ou na sidebar recolhida), o card
 * aponta o que a abre, com o MESMO texto e uma linha (`hint`) dizendo o que abrir.
 */

/** Um controle sempre à vista (trilho e barra de cima). */
export function fixo(anchor: AnchorId, label: string, body: MessageKey, side: CardSide = 'direita'): StepTarget[] {
  return [{ anchor, body, label, side }]
}

/** Um controle dentro de uma seção da sidebar, que a pessoa pode ter fechado. */
function naSecao(secao: 'secao-criar' | 'secao-ferramentas', secaoLabel: string, dica: MessageKey) {
  return (anchor: AnchorId, label: string, body: MessageKey): StepTarget[] => [
    { anchor, body, label, side: 'direita' },
    { anchor: secao, body, hint: dica, label: secaoLabel, side: 'direita' },
    { anchor: 'rail-menu', body, hint: 'dica.menu', label: 'menu do canvas', side: 'direita' },
  ]
}

export const criar = naSecao('secao-criar', 'Criar', 'dica.criar')
export const ferramentas = naSecao('secao-ferramentas', 'Ferramentas', 'dica.ferramentas')

/** O cabeçalho de Organizar (seção aberta de fábrica); com a sidebar recolhida, o menu. */
export function organizar(body: MessageKey): StepTarget[] {
  return [
    { anchor: 'secao-organizar', body, label: 'Organizar', side: 'direita' },
    { anchor: 'rail-menu', body, hint: 'dica.menu', label: 'menu do canvas', side: 'direita' },
  ]
}

/** A lista Elementos, o botão dela quando recolhida, ou o canvas. */
export function elementos(body: MessageKey): StepTarget[] {
  return [
    { anchor: 'inspector-elementos', body, label: 'Elementos', side: 'esquerda' },
    { anchor: 'inspector-puck', body, hint: 'dica.puck', label: 'elementos', side: 'esquerda' },
    { anchor: 'canvas', body, hint: 'dica.canvas', label: 'canvas' },
  ]
}

function tour<Id extends string>(id: Id, title: MessageKey, steps: StepDef[]): TourDef & { id: Id } {
  return { id, version: 1, kind: 'assunto', title, steps }
}

const passo = (id: string, title: MessageKey, targets: StepTarget[]): StepDef => ({ id, title, targets })

export const TOPIC_TOURS = {
  'assunto-agentes': tour('assunto-agentes', 'tour.agentes.titulo', [
    passo('abrir', 'passo.agentes-abrir.titulo', criar('criar-agente', 'Agente', 'passo.agentes-abrir.corpo')),
    passo('permissoes', 'passo.agentes-permissoes.titulo', criar('criar-agente', 'Agente', 'passo.agentes-permissoes.corpo')),
    passo('varios', 'passo.agentes-varios.titulo', criar('criar-agente', 'Agente', 'passo.agentes-varios.corpo')),
    passo('falar', 'passo.agentes-falar.titulo', elementos('passo.agentes-falar.corpo')),
    passo('gaveta', 'passo.agentes-gaveta.titulo', elementos('passo.agentes-gaveta.corpo')),
    passo('avisos', 'passo.agentes-avisos.titulo', fixo('rail-notificacoes', 'Notificações', 'passo.agentes-avisos.corpo')),
    passo('voltar', 'passo.agentes-voltar.titulo', elementos('passo.agentes-voltar.corpo')),
  ]),
  'assunto-receitas': tour('assunto-receitas', 'tour.receitas.titulo', [
    passo('prompts', 'passo.receitas-prompts.titulo', ferramentas('tool-prompts', 'Prompts', 'passo.receitas-prompts.corpo')),
    passo('skills', 'passo.receitas-skills.titulo', ferramentas('tool-skills', 'Skills', 'passo.receitas-skills.corpo')),
    passo('presets', 'passo.receitas-presets.titulo', ferramentas('tool-agent-presets', 'Presets de agente', 'passo.receitas-presets.corpo')),
    passo('modelos', 'passo.receitas-modelos.titulo', ferramentas('tool-models', 'Modelos', 'passo.receitas-modelos.corpo')),
  ]),
  'assunto-notas': tour('assunto-notas', 'tour.notas.titulo', [
    passo('bloco', 'passo.notas-bloco.titulo', criar('criar-bloco', 'Novo bloco', 'passo.notas-bloco.corpo')),
    passo('ligar', 'passo.notas-ligar.titulo', criar('criar-bloco', 'Novo bloco', 'passo.notas-ligar.corpo')),
    passo('notas', 'passo.notas-notas.titulo', ferramentas('tool-notes', 'Notas', 'passo.notas-notas.corpo')),
    passo('imagem', 'passo.notas-imagem.titulo', criar('criar-abrir-imagem', 'Abrir imagem', 'passo.notas-imagem.corpo')),
    passo('gerar', 'passo.notas-gerar.titulo', criar('criar-imagem', 'Gerar imagem', 'passo.notas-gerar.corpo')),
    passo('pagina', 'passo.notas-pagina.titulo', criar('criar-pagina-web', 'Página Web', 'passo.notas-pagina.corpo')),
  ]),
  'assunto-organizar': tour('assunto-organizar', 'tour.organizar.titulo', [
    passo('arrumar', 'passo.organizar-arrumar.titulo', organizar('passo.organizar-arrumar.corpo')),
    passo('selecionar', 'passo.organizar-selecionar.titulo', organizar('passo.organizar-selecionar.corpo')),
    passo('grupos', 'passo.organizar-grupos.titulo', criar('criar-grupo', 'Grupo', 'passo.organizar-grupos.corpo')),
    passo('buscar', 'passo.organizar-buscar.titulo', fixo('topo-buscar', 'Buscar', 'passo.organizar-buscar.corpo', 'baixo')),
    passo('zoom', 'passo.organizar-zoom.titulo', [
      { anchor: 'canvas-zoom', body: 'passo.organizar-zoom.corpo', label: 'Zoom', side: 'cima' },
      { anchor: 'canvas', body: 'passo.organizar-zoom.corpo', hint: 'dica.zoom', label: 'canvas' },
    ]),
    passo('mapa', 'passo.organizar-mapa.titulo', [
      { anchor: 'canvas-minimapa', body: 'passo.organizar-mapa.corpo', label: 'Mini Map', side: 'esquerda' },
      { anchor: 'canvas', body: 'passo.organizar-mapa.corpo', hint: 'dica.minimapa', label: 'canvas' },
    ]),
    passo('telas', 'passo.organizar-telas.titulo', fixo('topo-telas', 'Telas', 'passo.organizar-telas.corpo', 'baixo')),
    passo('guardar', 'passo.organizar-guardar.titulo', ferramentas('tool-export', 'Exportar canvas', 'passo.organizar-guardar.corpo')),
  ]),
  // Source Control e Projetos: para que servem, sempre na entrada da sidebar (os painéis estão mudando).
  'assunto-git': tour('assunto-git', 'tour.git.titulo', [
    passo('mudancas', 'passo.git-mudancas.titulo', ferramentas('tool-git', 'Source Control', 'passo.git-mudancas.corpo')),
    passo('versoes', 'passo.git-versoes.titulo', ferramentas('tool-git', 'Source Control', 'passo.git-versoes.corpo')),
    passo('todos', 'passo.git-todos.titulo', ferramentas('tool-fetch-all', 'Fetch All', 'passo.git-todos.corpo')),
  ]),
  'assunto-projetos': tour('assunto-projetos', 'tour.projetos.titulo', [
    passo('pastas', 'passo.projetos-pastas.titulo', fixo('rail-projetos', 'Projetos', 'passo.projetos-pastas.corpo')),
    passo('arquivos', 'passo.projetos-arquivos.titulo', fixo('rail-projetos', 'Projetos', 'passo.projetos-arquivos.corpo')),
    passo('agentes', 'passo.projetos-agentes.titulo', fixo('rail-projetos', 'Projetos', 'passo.projetos-agentes.corpo')),
  ]),
  'assunto-operacao': tour('assunto-operacao', 'tour.operacao.titulo', [
    passo('notion', 'passo.operacao-notion.titulo', ferramentas('tool-notion-tasks', 'Tarefas Notion', 'passo.operacao-notion.corpo')),
    passo('n8n', 'passo.operacao-n8n.titulo', ferramentas('tool-n8n-executions', 'Execuções do n8n', 'passo.operacao-n8n.corpo')),
    passo('orquestrador', 'passo.operacao-orquestrador.titulo', ferramentas('tool-orchestrator', 'Orquestrador', 'passo.operacao-orquestrador.corpo')),
    passo('pedidos', 'passo.operacao-pedidos.titulo', ferramentas('tool-agent-canvas-write', 'Pedidos de escrita', 'passo.operacao-pedidos.corpo')),
    passo('plugins', 'passo.operacao-plugins.titulo', ferramentas('tool-cli-plugins', 'Plugins', 'passo.operacao-plugins.corpo')),
    passo('android', 'passo.operacao-android.titulo', ferramentas('tool-android-device', 'Celular Android', 'passo.operacao-android.corpo')),
    passo('qa', 'passo.operacao-qa.titulo', ferramentas('tool-qa-logger', 'QA Logger', 'passo.operacao-qa.corpo')),
  ]),
  'assunto-contas': tour('assunto-contas', 'tour.contas.titulo', [
    passo('uso', 'passo.contas-uso.titulo', ferramentas('tool-agent-usage', 'Limites e uso', 'passo.contas-uso.corpo')),
    passo('custo', 'passo.contas-custo.titulo', ferramentas('tool-agent-usage', 'Limites e uso', 'passo.contas-custo.corpo')),
    passo('contas', 'passo.contas-contas.titulo', fixo('rail-configuracoes', 'Configurações', 'passo.contas-contas.corpo')),
    passo('cadeia', 'passo.contas-cadeia.titulo', fixo('rail-configuracoes', 'Configurações', 'passo.contas-cadeia.corpo')),
  ]),
  'assunto-voz': tour('assunto-voz', 'tour.voz.titulo', [
    passo('ditado', 'passo.voz-ditado.titulo', fixo('topo-ditado', 'Ditar por voz', 'passo.voz-ditado.corpo', 'baixo')),
    passo('preparar', 'passo.voz-preparar.titulo', fixo('rail-configuracoes', 'Configurações', 'passo.voz-preparar.corpo')),
    passo('perguntar', 'passo.voz-perguntar.titulo', fixo('topo-perguntar', 'Perguntar', 'passo.voz-perguntar.corpo', 'baixo')),
    passo('chat', 'passo.voz-chat.titulo', fixo('rail-chat', 'Chat', 'passo.voz-chat.corpo')),
  ]),
  'assunto-config': tour('assunto-config', 'tour.config.titulo', [
    passo('onde', 'passo.config-onde.titulo', fixo('rail-configuracoes', 'Configurações', 'passo.config-onde.corpo')),
    passo('aparencia', 'passo.config-aparencia.titulo', fixo('rail-configuracoes', 'Configurações', 'passo.config-aparencia.corpo')),
    passo('integracoes', 'passo.config-integracoes.titulo', fixo('rail-configuracoes', 'Configurações', 'passo.config-integracoes.corpo')),
    passo('github', 'passo.config-github.titulo', fixo('rail-configuracoes', 'Configurações', 'passo.config-github.corpo')),
    passo('computador', 'passo.config-computador.titulo', fixo('rail-configuracoes', 'Configurações', 'passo.config-computador.corpo')),
    passo('avisos', 'passo.config-avisos.titulo', fixo('rail-configuracoes', 'Configurações', 'passo.config-avisos.corpo')),
    passo('atalhos', 'passo.config-atalhos.titulo', fixo('rail-atalhos', 'Atalhos', 'passo.config-atalhos.corpo')),
    passo('privacidade', 'passo.config-privacidade.titulo', fixo('rail-configuracoes', 'Configurações', 'passo.config-privacidade.corpo')),
  ]),
} as const

export type TopicTourId = keyof typeof TOPIC_TOURS

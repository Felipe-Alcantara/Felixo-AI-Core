import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import type { SettingsTopicId } from '../settings-registry'

/**
 * Conteúdo próprio de cada tópico (Fase 2 do plano das Configurações): uma linha
 * por tópico, `topico: lazy(() => import('./Topico').then(({ Topico }) => ({ default: Topico })))`.
 * Tópico fora deste mapa não aparece na lateral; o que ainda não migrou continua em "Todas".
 */
export const TOPIC_VIEWS: Partial<Record<SettingsTopicId, LazyExoticComponent<ComponentType>>> = {
  desempenho: lazy(() => import('./Desempenho').then(({ Desempenho }) => ({ default: Desempenho }))),
  agentes: lazy(() => import('./Agentes').then(({ Agentes }) => ({ default: Agentes }))),
  'terminal-claude': lazy(() => import('./TerminalClaude').then(({ TerminalClaude }) => ({ default: TerminalClaude }))),
  geral: lazy(() => import('./Geral').then(({ Geral }) => ({ default: Geral }))),
  aparencia: lazy(() => import('./Aparencia').then(({ Aparencia }) => ({ default: Aparencia }))),
  github: lazy(() => import('./GitHub').then(({ GitHub }) => ({ default: GitHub }))),
  'contas-e-limites': lazy(() => import('./ContasELimites').then(({ ContasELimites }) => ({ default: ContasELimites }))),
  integracoes: lazy(() => import('./Integracoes').then(({ Integracoes }) => ({ default: Integracoes }))),
  privacidade: lazy(() => import('./Privacidade').then(({ Privacidade }) => ({ default: Privacidade }))),
  voz: lazy(() => import('./Voz').then(({ Voz }) => ({ default: Voz }))),
  notificacoes: lazy(() => import('./Notificacoes').then(({ Notificacoes }) => ({ default: Notificacoes }))),
  atalhos: lazy(() => import('./Atalhos').then(({ Atalhos }) => ({ default: Atalhos }))),
  orquestrador: lazy(() => import('./Orquestrador').then(({ Orquestrador }) => ({ default: Orquestrador }))),
  navegador: lazy(() => import('./Navegador').then(({ Navegador }) => ({ default: Navegador }))),
}

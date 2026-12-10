import type { ComponentType, LazyExoticComponent } from 'react'
import type { SettingsTopicId } from '../settings-registry'

/**
 * Conteúdo próprio de cada tópico (Fase 2 do plano das Configurações): uma linha
 * por tópico, `topico: lazy(() => import('./Topico').then(({ Topico }) => ({ default: Topico })))`.
 * Tópico fora deste mapa não aparece na lateral; o que ainda não migrou continua em "Todas".
 */
export const TOPIC_VIEWS: Partial<Record<SettingsTopicId, LazyExoticComponent<ComponentType>>> = {}

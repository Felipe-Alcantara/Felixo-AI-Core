import { useEffect, useMemo, useRef, useState } from 'react'
import { defaultAutomations } from '../../shared/data/automations'
import { resolveVisiblePrompts } from '../../canvas/services/prompt-overrides'
import {
  createAutomationId,
  deleteAutomationFromBackend,
  loadAutomationsMigratingLocal,
  loadCustomAutomations,
  saveAutomationToBackend,
  saveCustomAutomations,
} from '../services/automation-storage'
import type { AutomationDefinition } from '../types'

/**
 * Owns custom automations: local-first state, the backend load (with the
 * legacy migration) and the add/remove mutations. Combines with the
 * built-in `defaultAutomations` to produce the full list shown in the UI.
 * Extracted from ChatWorkspace so migration bookkeeping doesn't sit
 * alongside chat streaming and UI state.
 */
export function useAutomations() {
  const [customAutomations, setCustomAutomations] = useState<AutomationDefinition[]>(
    () => loadCustomAutomations(),
  )
  const userEditedRef = useRef(false)

  // Um prompt do catálogo editado no canvas tem o id do original: entra no lugar dele.
  const automations = useMemo(
    () => resolveVisiblePrompts(defaultAutomations, customAutomations),
    [customAutomations],
  )

  useEffect(() => {
    let cancelled = false

    void loadAutomationsMigratingLocal().then((loaded) => {
      // Criou ou apagou antes de a lista chegar: ela já está velha, e a mudança foi gravada à parte.
      if (cancelled || loaded === null || userEditedRef.current) return
      setCustomAutomations(loaded)
    })

    return () => {
      cancelled = true
    }
  }, [])

  // Só a cópia local. No banco grava-se apenas o prompt que mudou: regravar a lista toda ressuscitava o que o canvas apagou.
  useEffect(() => {
    saveCustomAutomations(customAutomations)
  }, [customAutomations])

  function addCustomAutomation(
    automation: Pick<
      AutomationDefinition,
      'description' | 'name' | 'prompt' | 'scope'
    >,
  ) {
    const now = new Date().toISOString()
    const created: AutomationDefinition = {
      ...automation,
      id: createAutomationId(automation.name),
      createdAt: now,
      updatedAt: now,
    }
    userEditedRef.current = true
    void saveAutomationToBackend(created)
    setCustomAutomations((currentAutomations) => [created, ...currentAutomations])
  }

  function removeCustomAutomation(automationId: string) {
    userEditedRef.current = true
    void deleteAutomationFromBackend(automationId)
    setCustomAutomations((currentAutomations) =>
      currentAutomations.filter((automation) => automation.id !== automationId),
    )
  }

  return {
    automations,
    customAutomations,
    addCustomAutomation,
    removeCustomAutomation,
  }
}

import { useEffect, useMemo, useState } from 'react'
import type { Model } from '../../shared/types/models'

/** Os modelos cadastrados que o orquestrador pode usar. */
export function useOrchestratorModels(): Model[] {
  const [models, setModels] = useState<Model[]>([])
  useEffect(() => {
    let cancelled = false
    void window.felixo?.models?.list().then((result) => {
      if (!cancelled && result?.ok && Array.isArray(result.models)) {
        setModels(result.models as Model[])
      }
    })
    return () => {
      cancelled = true
    }
  }, [])
  return useMemo(() => models.filter((model) => model.cliType !== 'unknown'), [models])
}

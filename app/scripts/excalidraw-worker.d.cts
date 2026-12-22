// Tipos de `excalidraw-worker.cjs` para o `vite.config.ts`, o único consumidor
// TypeScript. O módulo continua CommonJS para o teste rodar no `node --test`.

export declare const EXCALIDRAW_CHUNK: RegExp
export declare function excalidrawWorkerChunkName(
  id: string,
  context: { getModuleInfo(id: string): { importers: readonly string[] } | null },
): string | null
export declare function findPageCodeInSubsetWorker(
  bundle: Record<string, { fileName: string; moduleIds?: readonly string[]; imports?: readonly string[] }>,
): string[] | null

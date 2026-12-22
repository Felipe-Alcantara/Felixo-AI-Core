import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeAll, describe, expect, it } from 'vitest'
import { defaultAutomations } from '../../shared/data/automations'
import { parseModuleFile, type ModuleCatalog } from './agent-module'
import { CATALOG_KEYS, checkModuleSignature, signModuleFile, type CatalogKey } from './agent-module-signature'

const require = createRequire(import.meta.url)
const { listAvailableSkills } = require('../../../../electron/services/skills/skills-catalog.cjs') as {
  listAvailableSkills: (options: { resolveBuiltinPath: (slug: string) => string }) => { id: string }[]
}
const catalog: ModuleCatalog = {
  skillIds: new Set(listAvailableSkills({ resolveBuiltinPath: (slug) => slug }).map((skill) => skill.id)),
  promptIds: new Set(defaultAutomations.map((prompt) => prompt.id)),
}

/** O piloto publicado em `docs/modulos/`, com o publicador que o catálogo exige. */
const PILOT = JSON.parse(readFileSync(new URL('../../../../../docs/modulos/imagem-para-redes-sociais.fxmodule', import.meta.url), 'utf8')) as object
const submitted = (extra: object = {}) => JSON.stringify({ ...PILOT, publisher: 'Alguém', ...extra })

let keys: CatalogKey[]
let privateKey: CryptoKey
let signed: string

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])
  privateKey = pair.privateKey
  keys = [{ id: 'teste', publicKey: (await crypto.subtle.exportKey('jwk', pair.publicKey)).x! }]
  signed = await signModuleFile(submitted(), catalog, 'teste', privateKey)
})

const refusal = async (content: string, trusted = keys) => {
  const result = await checkModuleSignature(content, trusted)
  return result.ok ? '' : result.message
}
const changed = (change: (data: Record<string, unknown>) => void) => {
  const data = JSON.parse(signed) as Record<string, unknown>
  change(data)
  return JSON.stringify(data)
}

describe('assinatura de módulo do catálogo', () => {
  it('o arquivo assinado continua sendo um módulo válido e confere, mesmo reindentado ou reordenado', async () => {
    expect(parseModuleFile(signed, catalog).ok).toBe(true)
    expect(await refusal(signed)).toBe('')
    const reordenado = Object.fromEntries(Object.entries(JSON.parse(signed) as object).reverse())
    expect(await refusal(JSON.stringify(reordenado))).toBe('')
  })

  it('recusa o arquivo alterado depois de publicado, inclusive campo a mais', async () => {
    for (const content of [
      signed.replace('US$ 1,00', 'US$ 9,00'),
      changed((data) => (data.publisher = 'Outra pessoa')),
      changed((data) => (data.permissions = { writesTo: ['canvas', 'disco'], folders: [], yolo: false })),
      changed((data) => (data.campoNovo = true)),
      signed.replace('{', '{"__proto__": {"campoNovo": true},'),
    ]) {
      expect(content).not.toBe(signed)
      expect(await refusal(content)).toContain('mudou depois de publicado')
    }
  })

  it('recusa chave desconhecida, assinatura em outro formato e módulo assinado sem publicador', async () => {
    expect(CATALOG_KEYS).toEqual([])
    expect(await refusal(signed, CATALOG_KEYS)).toContain('chave que este app não conhece (teste)')
    expect(await refusal(changed((data) => (data.signature = 'abc')))).toContain('formato que este app não entende')
    expect(await refusal(changed((data) => delete data.publisher))).toContain('não diz o publicador')
    expect(await refusal(signed, [{ id: 'teste', publicKey: 'torta' }])).toContain('Não foi possível conferir')
  })

  it('não assina módulo sem publicador, sem licença válida ou que o app recusaria', async () => {
    const sign = (content: string) => signModuleFile(content, catalog, 'teste', privateKey)
    await expect(sign(JSON.stringify(PILOT))).rejects.toThrow('sem "publisher" não entra no catálogo')
    await expect(sign(submitted({ license: 'Minha licença' }))).rejects.toThrow('SPDX')
    await expect(sign(submitted({ license: undefined }))).rejects.toThrow('license')
    await expect(sign(submitted({ prompts: ['default-sumido'] }))).rejects.toThrow('default-sumido')
  })
})

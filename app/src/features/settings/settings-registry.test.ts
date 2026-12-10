import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  ALL_TOPIC,
  SETTINGS_REGISTRY,
  SETTINGS_TOPIC_LABELS,
  SETTINGS_WHEN_LABELS,
  listSettingsTopics,
  searchSettings,
  type SettingsEntry,
} from './settings-registry'
import { TOPIC_VIEWS } from './topicos'

const APP_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const read = (file: string) => readFileSync(join(APP_ROOT, file), 'utf8')

/** Tudo o que o plano exige de uma entrada: tópico, quando vale, dono e texto para a busca. */
function problemsOf(entries: readonly SettingsEntry[]): string[] {
  const seen = new Set<string>()
  return entries.flatMap((entry) => {
    const found: string[] = []
    const at = (what: string) => found.push(`${entry.id || '(sem id)'}: ${what}`)
    if (!entry.id.trim()) at('sem id')
    if (seen.has(entry.id)) at('id repetido')
    seen.add(entry.id)
    if (!(entry.topico in SETTINGS_TOPIC_LABELS) || (entry.topico as string) === ALL_TOPIC) at(`sem tópico válido (${String(entry.topico)})`)
    if (!(entry.quandoVale in SETTINGS_WHEN_LABELS)) at(`sem quandoVale válido (${String(entry.quandoVale)})`)
    if (!entry.rotulo.trim() || !entry.descricao.trim()) at('sem rótulo ou descrição')
    if (entry.palavrasDeBusca.length === 0) at('sem palavras de busca')
    if (!entry.componente.trim() || !entry.dono.trim()) {
      at('sem dono (componente e arquivo)')
    } else if (!existsSync(join(APP_ROOT, entry.dono))) {
      at(`dono ${entry.dono} não existe`)
    } else if (!new RegExp(`(?:function|const|class)\\s+${entry.componente}\\b`).test(read(entry.dono))) {
      at(`${entry.dono} não declara ${entry.componente}`)
    }
    return found
  })
}

describe('registro de configurações', () => {
  it('toda entrada tem tópico, quandoVale, dono e texto de busca', () => {
    expect(problemsOf(SETTINGS_REGISTRY)).toEqual([])
  })

  it('reprova entrada sem tópico, sem quandoVale ou sem dono', () => {
    const base = SETTINGS_REGISTRY[0]
    const ruins = [
      { ...base, id: 'a', topico: '' },
      { ...base, id: 'b', quandoVale: undefined },
      { ...base, id: 'c', componente: '' },
      { ...base, id: 'd', dono: 'src/nao/existe.tsx' },
    ] as unknown as SettingsEntry[]
    const found = problemsOf(ruins)
    expect(found.filter((line) => line.startsWith('a:') && line.includes('tópico'))).toHaveLength(1)
    expect(found.filter((line) => line.startsWith('b:') && line.includes('quandoVale'))).toHaveLength(1)
    expect(found.filter((line) => line.startsWith('c:') && line.includes('dono'))).toHaveLength(1)
    expect(found.filter((line) => line.startsWith('d:') && line.includes('não existe'))).toHaveLength(1)
  })

  it('toda entrada tem uma seção (no SettingsPanel ou num tópico) com o componente dela, e nenhuma seção fica sem entrada', () => {
    // "Todas" (o que ainda não migrou), cada arquivo de `topicos/` e o componente que aninha a seção do Workflow.
    const files = [
      'src/features/settings/SettingsPanel.tsx',
      'src/features/settings/InstrucoesAgentes.tsx',
      ...readdirSync(join(APP_ROOT, 'src/features/settings/topicos'))
        .filter((name) => name.endsWith('.tsx') && !name.includes('.test.'))
        .map((name) => `src/features/settings/topicos/${name}`),
    ]
    const sections = files.flatMap((file) =>
      [...read(file).matchAll(/<(?:Topic|Settings)Section id="([^"]+)"|<SettingRow id="([^"]+)"/g)].map((match) => ({ id: match[1] ?? match[2], file })),
    )
    expect(sections.map((section) => section.id).sort()).toEqual(SETTINGS_REGISTRY.map((entry) => entry.id).sort())

    // Uma seção sem o componente do registro no mesmo arquivo não passaria pelo teste acima.
    const missing = SETTINGS_REGISTRY.flatMap((entry) => {
      const file = sections.find((section) => section.id === entry.id)?.file ?? ''
      return read(file).includes(`<${entry.componente}`) ? [] : [`${entry.id}: <${entry.componente}> não está em ${file}`]
    })
    expect(missing).toEqual([])
  })

  it('o que o plano manda para Agentes e Terminal do Claude está nesses tópicos, e o avançado fica separado', () => {
    const entry = (id: string) => SETTINGS_REGISTRY.find((item) => item.id === id)
    expect(['agentes-acesso-total', 'pergunta-rapida', 'padrao-de-qualidade', 'workflow', 'system-design'].map((id) => entry(id)?.topico)).toEqual(
      Array(5).fill('agentes'),
    )
    expect(['pergunta-rapida-modelo', 'instrucao-arquivo', 'instrucao-bootstrap'].map((id) => [entry(id)?.topico, entry(id)?.avancada])).toEqual(
      Array(3).fill(['agentes', true]),
    )
    expect(['rolagem-do-claude', 'padroes-do-claude'].map((id) => entry(id)?.topico)).toEqual(['terminal-claude', 'terminal-claude'])
  })

  it('o SettingsPanel guarda só o que ainda não migrou, e cada componente dele tem entrada', () => {
    const source = read('src/features/settings/SettingsPanel.tsx')
    const body = source.slice(source.indexOf('export function SettingsPanel()'))
    const panel = body.slice(0, body.search(/\r?\n}\r?\n/))
    const inPanel = [...panel.matchAll(/<SettingsSection id="([^"]+)"/g)].map((match) => match[1])
    // Seção de tópico que já migrou não pode continuar em "Todas" (nem faltar de lá enquanto o tópico não migrou).
    expect(inPanel.sort()).toEqual(SETTINGS_REGISTRY.filter((entry) => !(entry.topico in TOPIC_VIEWS)).map((entry) => entry.id).sort())

    // Uma seção nova sem `SettingsSection` ao redor não passaria pelo teste acima: conta os componentes do painel.
    const tags = [...panel.matchAll(/<([A-Z]\w*)/g)].map((match) => match[1]).filter((tag) => tag !== 'SettingsSection' && tag !== 'ReducedMotionNotice')
    const expected = SETTINGS_REGISTRY.filter((entry) => inPanel.includes(entry.id)).map((entry) => entry.componente).sort()
    expect(tags.sort()).toEqual(expected)
  })

  it('as seções em reabrir-app e terminais-novos são as que o plano lista', () => {
    const when = (kind: string) => SETTINGS_REGISTRY.filter((entry) => entry.quandoVale === kind).map((entry) => entry.id)
    // O tutorial abrir sozinho é lido uma vez, ao abrir o app: vale na próxima abertura.
    expect(when('reabrir-app')).toEqual(['renderizacao', 'tutorial-primeiro-uso'])
    expect(when('terminais-novos')).toEqual(
      expect.arrayContaining(['rolagem-do-claude', 'padroes-do-claude', 'mcp-catalogo', 'mcp-servidores', 'github']),
    )
  })

  it('a lateral nasce do registro: "Todas" e os tópicos que já têm conteúdo próprio, na ordem do plano', () => {
    const migrated = (Object.keys(SETTINGS_TOPIC_LABELS) as string[]).filter((id) => id in TOPIC_VIEWS)
    expect(listSettingsTopics()).toEqual([ALL_TOPIC, ...migrated])
    expect(migrated).toEqual(expect.arrayContaining(['geral', 'aparencia', 'desempenho', 'agentes', 'terminal-claude']))
  })

  it('Geral e Aparência têm as configurações da tabela 3.4', () => {
    const topic = (id: string) => SETTINGS_REGISTRY.filter((entry) => entry.topico === id).map((entry) => entry.id)
    expect(topic('aparencia')).toEqual(['tema'])
    expect(topic('geral').sort()).toEqual(
      [
        'iniciar-com-o-sistema',
        'ao-fechar-a-janela',
        'idioma',
        'tutorial-primeiro-uso',
        'tutorial-redefinir',
        'atualizacoes',
        'atualizacoes-baixar-sozinho',
      ].sort(),
    )
    // Baixar automaticamente é Avançado; o resto é visível.
    expect(SETTINGS_REGISTRY.filter((entry) => entry.topico === 'geral' && entry.avancada).map((entry) => entry.id)).toEqual([
      'atualizacoes-baixar-sozinho',
    ])
  })
})

describe('busca das configurações', () => {
  it('acha por rótulo, descrição e palavras de busca, sem diferenciar acento nem caixa', () => {
    const ids = (query: string) => searchSettings(query).map((entry) => entry.id)
    expect(ids('TEMA')).toContain('tema')
    expect(ids('placa de video')).toEqual(['renderizacao'])
    expect(ids('lingua')).toContain('idioma')
    expect(ids('transcricao')).toContain('ditado')
  })

  it('exige todas as palavras, põe o rótulo na frente e devolve vazio sem consulta ou sem resultado', () => {
    expect(searchSettings('mcp servidor').map((entry) => entry.id).sort()).toEqual(['mcp-catalogo', 'mcp-servidores'])
    expect(searchSettings('mcp')[0].rotulo).toMatch(/MCP/)
    expect(searchSettings('   ')).toEqual([])
    expect(searchSettings('zzzxyz')).toEqual([])
  })
})

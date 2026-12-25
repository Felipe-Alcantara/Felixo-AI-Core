import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ONBOARDING_TOURS, PERFIS, type Perfil, type StepDef, type TourDef } from './onboarding-catalog'
import { PT_BR, formatOnboardingMessage, type MessageKey } from './onboarding-messages'
import {
  applyOnboardingEvent,
  describeHelpEntries,
  normalizeOnboardingState,
  serializeOnboardingState,
} from './onboarding-state'
import { createOnboardingStore } from './onboarding-store'
import {
  BASE_CTX,
  FIRST_BOOT,
  available,
  createDisk,
  diskValue,
  fakeBackend,
  memoryStorage,
  type FakeDisk,
} from './onboarding-test-fixtures'
import { describeTourAnnouncement, describeTourCard } from './onboarding-ui-model'
import { OnboardingTourCard } from './OnboardingTourCard'

const tutorial: TourDef = ONBOARDING_TOURS.inicial
const perfis = tutorial.perfil!
const roteiro = (perfil: Perfil) => perfis.roteiros[perfil].map((step) => step.id)
const roteiroAtual = tutorial.steps.map((step) => step.id)
const allSteps: StepDef[] = [perfis.pergunta, ...PERFIS.flatMap((perfil) => [...perfis.roteiros[perfil]])]

async function windowStore(disk: FakeDisk = createDisk(), session = memoryStorage(), lang = 'pt-BR') {
  const store = createOnboardingStore({
    backend: fakeBackend(disk),
    session: () => session,
    now: () => BASE_CTX.now,
    bootSignals: () => FIRST_BOOT,
    clearFirstBootMarker: () => {},
    getLocale: () => lang,
    getActiveElement: () => null,
    schedule: () => {},
  })
  store.canvasReady(0)
  await store.settled()
  return { store, disk, session, tour: () => store.getSnapshot().tour }
}

const passos = (tour: { passos: readonly StepDef[] } | null) => tour?.passos.map((step) => step.id)
const gravado = (disk: FakeDisk) => diskValue(disk) as { perfil?: string; tours: { inicial: { step: string; status: string } } }

describe('tutorial por perfil: roteiros', () => {
  it('os cinco perfis têm roteiro curto, diferente entre si, que termina na Ajuda', () => {
    expect(Object.keys(perfis.roteiros).sort()).toEqual([...PERFIS].sort())
    for (const perfil of PERFIS) {
      const ids = roteiro(perfil)
      expect(ids.length, perfil).toBeLessThanOrEqual(roteiroAtual.length)
      expect(new Set(ids).size, perfil).toBe(ids.length)
      expect(ids.at(-1), perfil).toBe('ajuda')
    }
    const distintos = PERFIS.map((perfil) => JSON.stringify(perfis.roteiros[perfil].map((s) => [s.id, s.targets[0].body])))
    expect(new Set(distintos).size).toBe(PERFIS.length)
  })

  it('cada alvo cita o controle, cabe no orçamento de texto nos dois idiomas e não fala em chat', () => {
    for (const step of allSteps) {
      for (const locale of ['pt-BR', 'en']) {
        expect(formatOnboardingMessage(locale, step.title).length, step.title).toBeLessThanOrEqual(32)
      }
      for (const target of step.targets) {
        for (const key of [target.body, ...(target.hint ? [target.hint] : [])]) expect(Object.hasOwn(PT_BR, key)).toBe(true)
        const lido = [target.body, ...(target.hint ? [target.hint] : [])]
          .map((key) => formatOnboardingMessage('pt-BR', key))
          .join(' ')
        expect(lido.toLowerCase(), `${step.id} → ${target.anchor}`).toContain(target.label.toLowerCase())
        for (const locale of ['pt-BR', 'en']) {
          const texto = formatOnboardingMessage(locale, target.body)
          expect(texto.length, target.body).toBeLessThanOrEqual(240)
          expect(texto, target.body).not.toMatch(/chat/i)
        }
      }
    }
  })

  it('as opções não marcam gênero e existem nos dois idiomas', () => {
    const rotulos = (locale: string) => PERFIS.map((perfil) => formatOnboardingMessage(locale, `perfil.${perfil}` as MessageKey))
    expect(rotulos('pt-BR')).toEqual([
      'Eu programo',
      'Não sou da área',
      'Estou só conhecendo',
      'Uso por hobby',
      'Quero aprender sobre IA',
    ])
    expect(rotulos('en')).toHaveLength(5)
    expect(rotulos('en')).not.toEqual(rotulos('pt-BR'))
  })
})

describe('tutorial por perfil: estado persistido', () => {
  const aberto = applyOnboardingEvent(null, { tipo: 'REIVINDICAR_INICIAL' }, BASE_CTX)!
  const respondido = applyOnboardingEvent(aberto, { tipo: 'PERFIL', tourId: 'inicial', perfil: 'aprender' }, BASE_CTX)!
  const relido = (value: unknown) => {
    const leitura = normalizeOnboardingState(value)
    if (leitura.tipo !== 'valido') throw new Error(leitura.tipo)
    return leitura
  }

  it('o primeiro uso reivindica o tour parado na pergunta', () => {
    expect(aberto.tours.inicial.step).toBe('perfil')
    expect(aberto.perfil).toBeNull()
    expect(serializeOnboardingState(aberto)).not.toHaveProperty('perfil')
  })

  it('a resposta vai para o topo do estado, no mesmo schema, e o passo vira o primeiro do roteiro', () => {
    expect(respondido).toMatchObject({ schemaVersion: 1, perfil: 'aprender' })
    expect(respondido.tours.inicial.step).toBe(roteiro('aprender')[0])
    expect(relido(serializeOnboardingState(respondido))).toMatchObject({ reparado: false, state: { perfil: 'aprender' } })
  })

  it('pular a pergunta apaga a resposta anterior', () => {
    const pulado = applyOnboardingEvent(respondido, { tipo: 'PERFIL', tourId: 'inicial', perfil: null }, BASE_CTX)!
    expect(serializeOnboardingState(pulado)).not.toHaveProperty('perfil')
    expect(pulado.tours.inicial.step).toBe(roteiroAtual[0])
  })

  it('um perfil que este build não conhece é regravado intacto e cai no roteiro atual', () => {
    const futuro = { ...serializeOnboardingState(respondido), perfil: 'perfil-novo' }
    const { state } = relido(futuro)
    expect(serializeOnboardingState(state).perfil).toBe('perfil-novo')
    const [entrada] = describeHelpEntries(state, { live: null, availability: available })
    expect(entrada.totalPassos).toBe(roteiroAtual.length)
  })

  it('a Ajuda conta os passos do roteiro respondido; redefinir esquece a resposta', () => {
    const [entrada] = describeHelpEntries(respondido, { live: null, availability: available })
    expect(entrada.totalPassos).toBe(roteiro('aprender').length)
    expect(applyOnboardingEvent(respondido, { tipo: 'REDEFINIR' }, BASE_CTX)!.perfil).toBeNull()
  })
})

describe('tutorial por perfil: store', () => {
  it('o primeiro uso começa pela pergunta e a resposta troca o roteiro e é gravada', async () => {
    const h = await windowStore()
    expect(h.tour()).toMatchObject({ pergunta: true, stepIndex: 0, foco: 'mover' })
    expect(passos(h.tour())).toEqual(['perfil'])

    h.store.answer('programador')
    await h.store.settled()
    expect(h.tour()).toMatchObject({ pergunta: false, stepIndex: 0, perfil: 'programador' })
    expect(passos(h.tour())).toEqual(roteiro('programador'))
    expect(gravado(h.disk)).toMatchObject({ perfil: 'programador', tours: { inicial: { step: roteiro('programador')[0] } } })
  })

  it('pular a pergunta segue no roteiro atual', async () => {
    const h = await windowStore()
    h.store.answer(null)
    await h.store.settled()
    expect(passos(h.tour())).toEqual(roteiroAtual)
    expect(gravado(h.disk).perfil).toBeUndefined()
  })

  it('reabrir pela Ajuda pergunta de novo, marcando a resposta atual, e permite trocar', async () => {
    const h = await windowStore()
    h.store.answer('hobby')
    h.store.skip('botao')
    await h.store.settled()
    h.store.open('inicial', 'ajuda')
    await h.store.settled()
    expect(h.tour()).toMatchObject({ pergunta: true, perfil: 'hobby' })
    h.store.answer('curioso')
    await h.store.settled()
    expect(gravado(h.disk).perfil).toBe('curioso')
  })

  it('continuar de um passo não pergunta: usa a resposta guardada', async () => {
    const h = await windowStore()
    h.store.answer('programador')
    h.store.next()
    h.store.skip('botao')
    await h.store.settled()

    const depois = await windowStore(h.disk)
    depois.store.open('inicial', 'ajuda', { stepId: roteiro('programador')[1] })
    await depois.store.settled()
    expect(depois.tour()).toMatchObject({ pergunta: false, stepIndex: 1 })
    expect(passos(depois.tour())).toEqual(roteiro('programador'))
  })

  it('fechar na pergunta fica Pulado sem passo, e a Ajuda oferece recomeçar', async () => {
    const h = await windowStore()
    h.store.skip('esc')
    await h.store.settled()
    expect(gravado(h.disk).tours.inicial.status).toBe('dispensado')
    expect(h.store.getSnapshot().ajuda[0]).toMatchObject({ status: 'pulado', passoId: null })
  })

  it('reload retoma na pergunta, ou no passo do roteiro escolhido', async () => {
    const h = await windowStore()
    const naPergunta = await windowStore(h.disk, h.session)
    expect(naPergunta.tour()).toMatchObject({ pergunta: true, trigger: 'retomada', foco: 'manter' })

    naPergunta.store.answer('aprender')
    naPergunta.store.next()
    await naPergunta.store.settled()
    const noPasso = await windowStore(h.disk, h.session)
    expect(noPasso.tour()).toMatchObject({ pergunta: false, stepIndex: 1 })
    expect(passos(noPasso.tour())).toEqual(roteiro('aprender'))
  })

  it('o tour por assunto não pergunta nada', async () => {
    const h = await windowStore()
    h.store.open('assunto-git', 'ajuda')
    expect(h.tour()).toMatchObject({ pergunta: false })
  })
})

describe('tutorial por perfil: card', () => {
  const render = (tour: Parameters<typeof describeTourCard>[0]) =>
    renderToStaticMarkup(createElement(OnboardingTourCard, { model: describeTourCard(tour)! }))

  it('a pergunta é um grupo de cinco botões nomeado pelo título, sem Voltar nem Próximo', async () => {
    const h = await windowStore()
    const html = render(h.tour()!)
    const titulo = html.match(/<h2 id="([^"]+)"/)![1]
    expect(html).toContain(`role="group" aria-labelledby="${titulo}"`)
    expect(html.match(/data-felixo-onboarding-perfil="/g)).toHaveLength(5)
    expect(html).toContain('data-felixo-onboarding-action="pular-pergunta"')
    expect(html).toContain('data-felixo-onboarding-action="pular"')
    expect(html).not.toContain('data-felixo-onboarding-action="proximo"')
    expect(html).not.toContain('data-felixo-onboarding-action="voltar"')
    expect(html).not.toContain('Passo 1 de 1')
    expect(html).not.toContain('aria-current')
  })

  it('a resposta atual vem marcada para o leitor de tela e no texto, também em inglês', async () => {
    const h = await windowStore(createDisk(), memoryStorage(), 'en')
    h.store.answer('hobby')
    h.store.skip('botao')
    await h.store.settled()
    h.store.open('inicial', 'ajuda')
    const html = render(h.tour()!)
    expect(html).toMatch(/aria-current="true"[^>]*>I use it as a hobby \(current\)</)
    expect(html).toContain('Skip question')
  })

  it('o anúncio da pergunta não conta passos', async () => {
    const h = await windowStore()
    const { texto } = describeTourAnnouncement('aberto-sem-foco', h.tour()!)
    expect(texto).not.toMatch(/passo/i)
    expect(texto).toContain('Qual é o seu caso?')
  })
})

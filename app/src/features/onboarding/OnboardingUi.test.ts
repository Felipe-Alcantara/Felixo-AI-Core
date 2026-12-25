import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ONBOARDING_TOURS, type StepDef } from './onboarding-catalog'
import { helpButtonLabel, helpMenuControls } from './onboarding-help-label'
import { formatOnboardingMessage, type MessageKey } from './onboarding-messages'
import type { HelpEntry } from './onboarding-state'
import type { NoticeSession, TourSession } from './onboarding-store'
import {
  describeHelpMenu,
  describeNotice,
  describeNoticeAnnouncement,
  describeTourAnnouncement,
  describeTourCard,
  stepTargetFor,
} from './onboarding-ui-model'
import { OnboardingFocusHold } from './OnboardingFocusHold'
import { OnboardingHelpMenuContent } from './OnboardingHelpMenu'
import { OnboardingNotice } from './OnboardingNotice'
import { OnboardingTourCard } from './OnboardingTourCard'

/**
 * U-ui: marcação estática dos componentes apresentacionais (sem portal e sem
 * DOM), por passo e por locale. Nenhum assert depende de coordenada.
 */

const INITIAL_STEPS = ONBOARDING_TOURS.inicial.steps as readonly StepDef[]

function tourAt(stepIndex: number, lang = 'pt-BR', overrides: Partial<TourSession> = {}): TourSession {
  return {
    tourId: 'inicial',
    titulo: ONBOARDING_TOURS.inicial.title,
    tipo: 'primeiro-uso',
    lang,
    stepIndex,
    passos: INITIAL_STEPS,
    pergunta: false,
    perfil: null,
    trigger: 'ajuda',
    foco: 'mover',
    ancora: null,
    instancia: 7,
    falhaForcada: false,
    ...overrides,
  }
}

function renderCard(tour: TourSession): string {
  const model = describeTourCard(tour)
  if (!model) throw new Error('passo inexistente')
  return renderToStaticMarkup(createElement(OnboardingTourCard, { model }))
}

function attribute(html: string, name: string): string | null {
  return new RegExp(`${name}="([^"]*)"`).exec(html)?.[1] ?? null
}

function ids(html: string): Set<string> {
  return new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]))
}

describe('card do tutorial (por passo × locale)', () => {
  for (const lang of ['pt-BR', 'en-XA']) {
    INITIAL_STEPS.forEach((step, index) => {
      it(`${lang} · passo ${index + 1} (${step.id})`, () => {
        const html = renderCard(tourAt(index, lang))
        expect(attribute(html, 'role')).toBe('dialog')
        expect(attribute(html, 'aria-modal')).toBe('false')
        expect(attribute(html, 'lang')).toBe(lang)
        expect(attribute(html, 'tabindex')).toBe('-1')
        expect(attribute(html, 'class')).toContain('nokey')
        expect(attribute(html, 'data-felixo-popover-surface')).toBe('true')
        expect(attribute(html, 'data-felixo-onboarding')).toBe('card')
        expect(attribute(html, 'data-passo')).toBe(step.id)
        expect(attribute(html, 'data-instancia')).toBe('7')

        // labelledby e describedby apontam para ids que existem no próprio card.
        const present = ids(html)
        for (const reference of [
          ...(attribute(html, 'aria-labelledby') ?? '').split(' '),
          ...(attribute(html, 'aria-describedby') ?? '').split(' '),
        ]) {
          expect(present.has(reference)).toBe(true)
        }

        // Snapshot sem coordenadas: nenhuma posição inline; sem corte de texto.
        expect(html).not.toMatch(/style="[^"]*(top|left|transform)/)
        expect(html).not.toMatch(/truncate|line-clamp/)

        // Três botões, na ordem de foco: Pular, Voltar, Próximo/Concluir.
        const actions = [...html.matchAll(/data-felixo-onboarding-action="([^"]+)"/g)].map((match) => match[1])
        expect(actions).toEqual(['pular', 'voltar', index === INITIAL_STEPS.length - 1 ? 'concluir' : 'proximo'])
      })
    })
  }

  it('passo 1 de 6: contador, Voltar com aria-disabled e nunca fora do DOM', () => {
    const html = renderCard(tourAt(0))
    expect(html).toContain('Passo 1 de 6')
    expect(html).toMatch(/aria-disabled="true"[^>]*data-felixo-onboarding-action="voltar"|data-felixo-onboarding-action="voltar"[^>]*aria-disabled="true"/)
    expect(html).toContain('Voltar')
  })

  it('passos do meio: Voltar habilitado e Próximo', () => {
    const html = renderCard(tourAt(2))
    expect(html).toContain('Passo 3 de 6')
    expect(html).not.toContain('aria-disabled')
    expect(html).toContain('Próximo')
  })

  it('último passo: Concluir no mesmo botão', () => {
    const html = renderCard(tourAt(INITIAL_STEPS.length - 1))
    expect(html).toContain('Passo 6 de 6')
    expect(html).toContain('Concluir')
    expect(html).not.toContain('Próximo')
  })

  it('com um diálogo modal por cima, o card fica inerte no mesmo passo (fora do Tab e sem teclas)', () => {
    const model = describeTourCard(tourAt(2))
    if (!model) throw new Error('passo inexistente')
    const cedido = renderToStaticMarkup(createElement(OnboardingTourCard, { model, inert: true }))
    // O `inert` fica na raiz do card: vale para ele e para os três botões.
    expect(cedido).toMatch(/^<div[^>]*\sinert=""/)
    expect(attribute(cedido, 'data-passo')).toBe(INITIAL_STEPS[2].id)
    expect(cedido).toContain('Passo 3 de 6')
    const livre = renderToStaticMarkup(createElement(OnboardingTourCard, { model, inert: false }))
    expect(livre).not.toMatch(/\sinert/)
    expect(renderCard(tourAt(2))).not.toMatch(/\sinert/)
  })

  it('o título do tour e o do passo rotulam o diálogo', () => {
    const html = renderCard(tourAt(1))
    expect(html).toContain('Tutorial do canvas')
    expect(html).toMatch(/<h2[^>]*>Agente<\/h2>/)
  })

  it('o texto acompanha o alvo resolvido e cita o rótulo dele', () => {
    const step = INITIAL_STEPS[1]
    for (const target of step.targets) {
      const html = renderCard(tourAt(1, 'pt-BR', { ancora: target.anchor }))
      expect(attribute(html, 'data-ancora')).toBe(target.anchor)
      expect(html).toContain(target.label)
      expect(stepTargetFor(step, target.anchor)).toBe(target)
    }
    expect(stepTargetFor(step, null)).toBe(step.targets[0])
  })

  it('idioma sem catálogo cai inteiro em pt-BR, e o lang não mente', () => {
    const html = renderCard(tourAt(0, 'fr'))
    expect(attribute(html, 'lang')).toBe('pt-BR')
    expect(html).toContain('Passo 1 de 6')
  })

  it('en-XA expande o texto e mantém o card inteiro no mesmo idioma', () => {
    const model = describeTourCard(tourAt(0, 'en-XA'))
    expect(model?.lang).toBe('en-XA')
    for (const text of [model?.tourTitle, model?.stepTitle, model?.body, model?.counter, model?.skipLabel]) {
      expect(text?.startsWith('[')).toBe(true)
    }
  })

  it('mini-tour da novidade: um passo, Concluir direto', () => {
    const tour = tourAt(0, 'pt-BR', {
      tourId: 'novidade-ajuda',
      titulo: ONBOARDING_TOURS['novidade-ajuda'].title,
      passos: ONBOARDING_TOURS['novidade-ajuda'].steps as readonly StepDef[],
      trigger: 'novidade',
    })
    const html = renderCard(tour)
    expect(html).toContain('Novidade: Ajuda')
    expect(html).toContain('Passo 1 de 1')
    expect(html).toContain('Concluir')
  })

  it('tour por assunto: sai em vez de pular, e a seção fechada diz o que abrir', () => {
    const notas = ONBOARDING_TOURS['assunto-notas']
    const tour = tourAt(2, 'pt-BR', {
      tourId: notas.id,
      titulo: notas.title,
      tipo: 'assunto',
      passos: notas.steps,
      ancora: 'secao-ferramentas',
    })
    const html = renderCard(tour)
    expect(html).toContain('Sair do tour')
    expect(html).not.toContain('Pular tutorial')
    expect(html).toContain('Notas junta os lembretes')
    expect(html).toContain('Para ver o botão, abra a seção Ferramentas.')
    // O leitor de tela ouve a mesma coisa que o card mostra.
    expect(describeTourAnnouncement('passo', tour).texto).toContain('abra a seção Ferramentas')
    // No próprio botão não há o que abrir.
    expect(describeTourCard({ ...tour, ancora: 'tool-notes' })?.hint).toBeNull()
  })
})

describe('aviso de novidade', () => {
  const aviso: NoticeSession = {
    featureId: 'feature.ajuda',
    tourId: 'novidade-ajuda',
    titulo: 'novidade.ajuda.titulo' as MessageKey,
    lang: 'pt-BR',
  }

  it('region rotulada, com lang, sem foco automático e sem timer', () => {
    const html = renderToStaticMarkup(createElement(OnboardingNotice, { model: describeNotice(aviso) }))
    expect(attribute(html, 'role')).toBe('region')
    expect(attribute(html, 'aria-label')).toBe('Novidade')
    expect(attribute(html, 'lang')).toBe('pt-BR')
    expect(attribute(html, 'data-felixo-onboarding')).toBe('aviso')
    expect(html.toLowerCase()).not.toContain('autofocus')
    expect(html).toContain('Novidade: Ajuda')
    const actions = [...html.matchAll(/data-felixo-onboarding-action="([^"]+)"/g)].map((match) => match[1])
    expect(actions).toEqual(['ver', 'agora-nao'])
    expect(html).not.toMatch(/style="/)
  })

  it('com um diálogo modal por cima, o aviso fica inerte', () => {
    const model = describeNotice(aviso)
    expect(renderToStaticMarkup(createElement(OnboardingNotice, { model, inert: true }))).toMatch(/^<div[^>]*\sinert=""/)
    expect(renderToStaticMarkup(createElement(OnboardingNotice, { model }))).not.toMatch(/\sinert/)
  })

  it('em en-XA o aviso inteiro troca de idioma', () => {
    const model = describeNotice({ ...aviso, lang: 'en-XA' })
    expect(model.lang).toBe('en-XA')
    expect(model.titulo.startsWith('[')).toBe(true)
  })
})

describe('ponto de espera do foco (diálogo modal por cima do tour)', () => {
  const html = renderToStaticMarkup(createElement(OnboardingFocusHold))

  it('com `nokey`: o React Flow não apaga o bloco selecionado com Delete/Backspace', () => {
    expect(attribute(html, 'class')?.split(/\s+/)).toContain('nokey')
    expect(attribute(html, 'data-felixo-onboarding')).toBe('espera')
  })

  it('recebe foco só por código (fora do Tab), invisível e sem nada a anunciar', () => {
    expect(attribute(html, 'tabindex')).toBe('-1')
    expect(attribute(html, 'class')?.split(/\s+/)).toContain('sr-only')
    // Focável, então nunca aria-hidden; sem papel, nome nem texto por cima do diálogo.
    expect(html).not.toMatch(/aria-hidden|role=|aria-label|inert/)
    expect(html).toMatch(/^<div[^>]*><\/div>$/)
  })
})

describe('anúncios da região live', () => {
  it('troca de passo, abertura sem foco, retomada, conclusão e fechamento', () => {
    // Na troca de passo o foco fica no botão: título e texto do passo vão juntos.
    expect(describeTourAnnouncement('passo', tourAt(1))).toEqual({
      texto:
        'Passo 2 de 6: Agente. Em Criar, o botão Agente abre um terminal com a CLI escolhida. A seta ao lado configura CLI, modelo e projeto antes de abrir. O tutorial não abre nenhum agente.',
      lang: 'pt-BR',
    })
    // O texto é o do alvo que o card mostra (aqui, a barra lateral recolhida).
    expect(describeTourAnnouncement('passo', tourAt(1, 'pt-BR', { ancora: 'rail-menu' })).texto).toBe(
      'Passo 2 de 6: Agente. Abra o menu do canvas para ver Criar e o botão Agente.',
    )
    expect(describeTourAnnouncement('aberto-sem-foco', tourAt(0)).texto).toBe(
      'Tutorial do canvas aberto ao lado da barra lateral. Passo 1 de 6: Projeto.',
    )
    expect(describeTourAnnouncement('retomado', tourAt(2)).texto).toBe('Tutorial retomado no passo 3 de 6: Contexto.')
    expect(describeTourAnnouncement('concluido', tourAt(5)).texto).toBe('Tutorial concluído. Reabra em Ajuda.')
    expect(describeTourAnnouncement('fechado', tourAt(3)).texto).toBe('Tutorial fechado. Reabra em Ajuda.')
  })

  it('novidade anunciada com o título da feature', () => {
    const aviso: NoticeSession = {
      featureId: 'feature.ajuda',
      tourId: 'novidade-ajuda',
      titulo: 'novidade.ajuda.titulo' as MessageKey,
      lang: 'pt-BR',
    }
    expect(describeNoticeAnnouncement(aviso)).toEqual({ texto: 'Novidade em Ajuda: Ajuda.', lang: 'pt-BR' })
  })

  it('o anúncio em en-XA leva o lang do pseudo-locale', () => {
    expect(describeTourAnnouncement('passo', tourAt(1, 'en-XA')).lang).toBe('en-XA')
  })
})

// ---------------------------------------------------------------------------
// Botão e menu Ajuda
// ---------------------------------------------------------------------------

function entry(overrides: Partial<HelpEntry> = {}): HelpEntry {
  return {
    tourId: 'inicial',
    tipo: 'tutorial',
    titulo: 'tour.inicial.titulo',
    featureId: null,
    status: 'nao-visto',
    passo: null,
    passoId: null,
    totalPassos: 6,
    concluidoEm: null,
    ...overrides,
  }
}

const novelty = (overrides: Partial<HelpEntry> = {}) =>
  entry({
    tourId: 'novidade-ajuda',
    tipo: 'novidade',
    titulo: 'novidade.ajuda.titulo',
    featureId: 'feature.ajuda',
    status: 'novo',
    totalPassos: 1,
    ...overrides,
  })

function renderMenu(ajuda: HelpEntry[], options: { confirming?: boolean; persistencia?: 'ok' | 'sem-ponte' | 'indisponivel' | 'somente-leitura' } = {}) {
  const model = describeHelpMenu({ ajuda, persistencia: options.persistencia ?? 'ok', lang: 'pt-BR' })
  return renderToStaticMarkup(createElement(OnboardingHelpMenuContent, { model, confirming: options.confirming ?? false }))
}

function actionsOf(html: string): string[] {
  return [...html.matchAll(/data-felixo-onboarding-action="([^"]+)"/g)].map((match) => match[1])
}

describe('botão Ajuda', () => {
  it('rótulo com plural pela contagem de novidades, igual ao catálogo de textos', () => {
    expect(helpButtonLabel(0)).toBe('Ajuda')
    expect(helpButtonLabel(1)).toBe('Ajuda (1 novidade)')
    expect(helpButtonLabel(2)).toBe('Ajuda (2 novidades)')
    for (const n of [1, 2, 5]) {
      expect(helpButtonLabel(n)).toBe(formatOnboardingMessage('pt-BR', 'ajuda.botao-novidades', { n }))
    }
    expect(helpButtonLabel(Number.NaN)).toBe(formatOnboardingMessage('pt-BR', 'ajuda.botao'))
  })

  it('o rótulo nunca diz "Ferramentas" (o seletor da bancada de bundle procura esse título)', () => {
    expect(helpButtonLabel(3)).not.toMatch(/Ferramentas/)
  })
})

describe('menu Ajuda (todos os estados)', () => {
  it.each<[string, Partial<HelpEntry>, string, string[]]>([
    ['não visto', { status: 'nao-visto' }, 'Não visto', ['iniciar']],
    ['em andamento', { status: 'em-andamento', passo: 2, passoId: 'agente' }, 'Em andamento', ['recomecar']],
    [
      'interrompido',
      { status: 'interrompido', passo: 4, passoId: 'terminal' },
      'Interrompido no passo 4',
      ['continuar', 'recomecar'],
    ],
    ['pulado no meio', { status: 'pulado', passo: 2, passoId: 'agente' }, 'Pulado', ['continuar', 'recomecar']],
    ['pulado no primeiro passo', { status: 'pulado', passo: 1, passoId: 'projeto' }, 'Pulado', ['recomecar']],
    ['concluído', { status: 'concluido', concluidoEm: '2026-09-26T12:00:00.000Z' }, 'Concluído em ', ['rever']],
    ['atualizado', { status: 'atualizado', concluidoEm: '2026-09-26T12:00:00.000Z' }, 'Atualizado', ['rever']],
    ['indisponível', { status: 'indisponivel' }, 'Indisponível nesta versão', []],
  ])('tutorial %s', (_nome, overrides, status, actions) => {
    const html = renderMenu([entry(overrides)])
    expect(html).toContain('Tutorial do canvas')
    expect(html).toContain(status)
    expect(actionsOf(html)).toEqual([...actions, 'atalhos', 'redefinir'])
    expect(html).not.toMatch(/style="/)
  })

  it('"Continuar do passo n" reabre exatamente no passo onde a pessoa parou', () => {
    const model = describeHelpMenu({
      ajuda: [entry({ status: 'interrompido', passo: 4, passoId: 'terminal' })],
      persistencia: 'ok',
      lang: 'pt-BR',
    })
    expect(model.tutorial.itens[0].actions[0]).toMatchObject({
      id: 'continuar',
      label: 'Continuar do passo 4',
      tourId: 'inicial',
      stepId: 'terminal',
    })
    expect(model.tutorial.itens[0].actions[1]).toMatchObject({ id: 'recomecar', stepId: null })
  })

  it('concluído mostra a data no formato do locale', () => {
    const model = describeHelpMenu({
      ajuda: [entry({ status: 'concluido', concluidoEm: '2026-09-26T12:00:00.000Z' })],
      persistencia: 'ok',
      lang: 'pt-BR',
    })
    expect(model.tutorial.itens[0].status).toMatch(/^Concluído em \d{2}\/\d{2}\/\d{4}$/)
  })

  it('novidades: vazio, nova com "Ver" e indisponível sem ação', () => {
    expect(renderMenu([entry()])).toContain('Nenhuma novidade por enquanto.')
    const html = renderMenu([entry(), novelty()])
    expect(html).not.toContain('Nenhuma novidade por enquanto.')
    expect(html).toContain('Novo')
    expect(actionsOf(html)).toEqual(['iniciar', 'ver', 'atalhos', 'redefinir'])
    const unavailable = renderMenu([entry(), novelty({ status: 'indisponivel' })])
    expect(unavailable).toContain('Indisponível nesta versão')
    expect(actionsOf(unavailable)).toEqual(['iniciar', 'atalhos', 'redefinir'])
    expect(html).toMatch(/<a [^>]*href="[^"]*CHANGELOG\.md"[^>]*target="_blank"[^>]*rel="noreferrer"[^>]*>Ver todas as novidades<\/a>/)
  })

  it('tours por assunto: lista própria, com o estado e a ação de cada um', () => {
    const assunto = (overrides: Partial<HelpEntry>) =>
      entry({ tipo: 'assunto', tourId: 'assunto-notas', titulo: 'tour.notas.titulo', ...overrides })
    const html = renderMenu([
      entry(),
      assunto({ status: 'concluido', concluidoEm: '2026-09-26T12:00:00.000Z' }),
      assunto({ tourId: 'assunto-git', titulo: 'tour.git.titulo', status: 'interrompido', passo: 2, passoId: 'versoes' }),
    ])
    expect(html).toContain('Tours por assunto')
    expect(html).toContain('Notas e arquivos')
    expect(html).toContain('data-felixo-onboarding-status="concluido"')
    expect(html).toContain('data-felixo-onboarding-tour="assunto-git"')
    // O tutorial vem primeiro (é onde o foco entra), depois os assuntos.
    expect(actionsOf(html)).toEqual(['iniciar', 'rever', 'continuar', 'recomecar', 'atalhos', 'redefinir'])
  })

  it('redefinir pede confirmação na própria tela, em dois cliques', () => {
    const closed = renderMenu([entry()])
    expect(closed).toContain('Redefinir tutoriais')
    expect(closed).not.toContain('Redefinir o progresso de todos os tutoriais?')
    const confirming = renderMenu([entry()], { confirming: true })
    expect(confirming).toContain('Redefinir o progresso de todos os tutoriais?')
    // Cancelar recebe o foco e vem antes: o Tab chega a Redefinir sem sair do menu.
    expect(actionsOf(confirming)).toEqual(['iniciar', 'atalhos', 'cancelar-redefinir', 'confirmar-redefinir'])
    expect(confirming).toMatch(/role="group" aria-labelledby="[^"]+"/)
  })

  it('persistência indisponível, somente leitura ou sem ponte avisa que o progresso não será salvo', () => {
    expect(renderMenu([entry()], { persistencia: 'ok' })).not.toContain('não será salvo')
    for (const persistencia of ['indisponivel', 'somente-leitura', 'sem-ponte'] as const) {
      expect(renderMenu([entry()], { persistencia })).toContain('O progresso não será salvo nesta sessão.')
    }
  })

  it('os botões de ação são descritos pelo contexto (seção e estado, ou título da novidade)', () => {
    const html = renderMenu([entry(), novelty()])
    const present = ids(html)
    for (const match of html.matchAll(/aria-describedby="([^"]+)"/g)) {
      for (const reference of match[1].split(' ')) expect(present.has(reference)).toBe(true)
    }
  })

  it('o menu inteiro troca de idioma junto (tudo ou nada)', () => {
    const model = describeHelpMenu({ ajuda: [entry(), novelty()], persistencia: 'ok', lang: 'en-XA' })
    expect(model.lang).toBe('en-XA')
    for (const text of [model.rotulo, model.tutorial.titulo, model.novidades.titulo, model.atalhos, model.redefinir.label]) {
      expect(text.startsWith('[')).toBe(true)
    }
    expect(describeHelpMenu({ ajuda: [entry()], persistencia: 'ok', lang: 'fr' }).lang).toBe('pt-BR')
  })
})

describe('aria-controls do botão Ajuda', () => {
  it('só aponta para o menu quando ele está aberto (fechado, o id não existe no DOM)', () => {
    expect(helpMenuControls(true, 'menu-ajuda')).toEqual({ controls: 'menu-ajuda' })
    expect(helpMenuControls(false, 'menu-ajuda')).toEqual({})
  })
})

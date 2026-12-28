import { describe, expect, it } from 'vitest'
import { confirmou, escolherOpcao, lerComando } from './comandos'

describe('lerComando', () => {
  it.each([
    ['', { tipo: 'vazio' }],
    ['  Início ', { tipo: 'tela', tela: 'inicio' }],
    ['?', { tipo: 'tela', tela: 'ajuda' }],
    ['Configurações', { tipo: 'tela', tela: 'config' }],
    ['agente novo', { tipo: 'agente-novo' }],
    ['novo agente', { tipo: 'agente-novo' }],
    ['agent new', { tipo: 'agente-novo' }],
    ['agente 2', { tipo: 'agente', numero: 2, acao: 'ver', texto: '' }],
    ['agente #2 configurar', { tipo: 'agente', numero: 2, acao: 'configurar', texto: '' }],
    ['abrir 3', { tipo: 'agente', numero: 3, acao: 'abrir', texto: '' }],
    ['agente 1 dizer  Olá,  Mundo É', { tipo: 'agente', numero: 1, acao: 'dizer', texto: 'Olá,  Mundo É' }],
    ['dizer 1 rode os testes', { tipo: 'agente', numero: 1, acao: 'dizer', texto: 'rode os testes' }],
    ['agente novamente', { tipo: 'falta-numero', objeto: 'agente' }],
    ['remover', { tipo: 'falta-numero', objeto: 'agente' }],
    ['agente 1 voar', { tipo: 'desconhecido', texto: 'agente 1 voar' }],
    ['1', { tipo: 'agente', numero: 1, acao: 'conversar', texto: '' }],
    ['chat 2', { tipo: 'agente', numero: 2, acao: 'conversar', texto: '' }],
    ['agente 2 conversar', { tipo: 'agente', numero: 2, acao: 'conversar', texto: '' }],
    ['1 qualquer', { tipo: 'desconhecido', texto: '1 qualquer' }],
    ['limites', { tipo: 'tela', tela: 'uso' }],
    ['Continuar', { tipo: 'continuar' }],
    ['dispensar', { tipo: 'dispensar' }],
    ['nota nova Comprar Pão', { tipo: 'nota-nova', texto: 'Comprar Pão' }],
    ['bloco 4 escrever Mais', { tipo: 'bloco', numero: 4, acao: 'escrever', texto: 'Mais' }],
    ['bloco 4 remover', { tipo: 'bloco', numero: 4, acao: 'remover', texto: '' }],
    ['projeto 1 remover', { tipo: 'projeto-remover', numero: 1 }],
    ['projeto 1', { tipo: 'desconhecido', texto: 'projeto 1' }],
    ['conta nova claude Do Trabalho', { tipo: 'conta-nova', provedor: 'claude', nome: 'Do Trabalho' }],
    ['conta 2 renomear Casa', { tipo: 'conta', numero: 2, acao: 'renomear', texto: 'Casa' }],
    ['config tema escuro', { tipo: 'config', alvo: 'tema', valor: 'escuro' }],
    ['config full', { tipo: 'config-completas' }],
    ['modo gráfico', { tipo: 'grafico' }],
    ['qualquer coisa', { tipo: 'desconhecido', texto: 'qualquer coisa' }],
  ])('%s', (linha, esperado) => {
    expect(lerComando(linha)).toEqual(esperado)
  })
})

describe('respostas', () => {
  it('só um sim escrito confirma', () => {
    expect(['sim', ' S ', 'yes', 'Y'].map(confirmou)).toEqual([true, true, true, true])
    expect(['', 'n', 'não', 'ok', 'simm', '1'].map(confirmou)).toEqual([false, false, false, false, false, false])
  })

  it('escolhe pelo número, pelo nome, pelo valor ou por um começo sem ambiguidade', () => {
    const rotulos = ['Padrão', 'opus · Opus 5.5', 'sonnet', 'sonnet[1m]']
    const valores = ['', 'opus', 'sonnet', 'sonnet[1m]']
    expect(escolherOpcao('2', rotulos, valores)).toBe(1)
    expect(escolherOpcao('OPUS', rotulos, valores)).toBe(1)
    expect(escolherOpcao('sonnet', rotulos, valores)).toBe(2)
    expect(escolherOpcao('padrao', rotulos, valores)).toBe(0)
    expect(escolherOpcao('son', rotulos, valores)).toBeNull()
    expect(escolherOpcao('0', rotulos, valores)).toBeNull()
    expect(escolherOpcao('5', rotulos, valores)).toBeNull()
    expect(escolherOpcao('', rotulos, valores)).toBeNull()
  })
})

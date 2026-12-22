import { expect, it } from 'vitest'
import { changedTaskFields } from './notion-task-changes'

const original = { title: 'Loja', completed: false, status: 'Em breve', dueDate: '2026-01-15', priority: 'Alta', text: 'com negrito' }

it('manda só o campo que mudou, sem tocar no prazo nem na descrição', () => {
  expect(changedTaskFields(original, { ...original, title: 'Loja online' })).toEqual({ title: 'Loja online' })
})

it('apagar um campo é uma mudança', () => {
  expect(changedTaskFields(original, { ...original, dueDate: '' })).toEqual({ dueDate: '' })
})

it('sem mudança não há o que gravar', () => {
  expect(changedTaskFields(original, { ...original })).toEqual({})
})

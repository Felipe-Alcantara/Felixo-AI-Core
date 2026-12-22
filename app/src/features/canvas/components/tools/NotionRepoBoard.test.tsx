// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RepoCard } from '../../services/notion-repo-board'
import { NotionRepoBoard } from './NotionRepoBoard'

afterEach(cleanup)

function card(label: string, localPath?: string | null): RepoCard {
  return { key: label, label, total: 1, open: 1, done: 0, percent: 0, tags: [], link: null, archived: false, clickable: true, localPath }
}

describe('pasta local no cartão do Painel', () => {
  it('só o cartão com pasta local tem o botão, e o clique entrega o caminho sem abrir a tabela', () => {
    const onOpenFolder = vi.fn()
    const onOpenCard = vi.fn()
    render(
      <NotionRepoBoard
        cards={[card('com-pasta', '/repos/com-pasta'), card('sem-pasta', null), card('ainda-sem-lista')]}
        totalCards={3}
        ready
        taskCount={3}
        groupBy="Repositório"
        groupOptions={[]}
        detailsVia=""
        detailsOptions={[]}
        detailsLocked={false}
        details={{ details: null, status: 'idle', message: null }}
        tagCandidates={[]}
        tagProperties={[]}
        showEmpty={false}
        onOpenCard={onOpenCard}
        onOpenFolder={onOpenFolder}
        onChangeSettings={() => {}}
      />,
    )
    expect(screen.getAllByRole('button', { name: /^Abrir a pasta local de/ })).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Abrir a pasta local de com-pasta' }))
    expect(onOpenFolder).toHaveBeenCalledWith('/repos/com-pasta')
    expect(onOpenCard).not.toHaveBeenCalled()
  })
})

import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import EndOfGameModal from './EndOfGameModal'
import type { RoomData } from '../../protocol'

const mockDownload = vi.hoisted(() => vi.fn())
vi.mock('../ScoreChart', () => {
    mockDownload()
    throw new Error('Chunk indisponible')
})

const room: RoomData = {
    creator: 'Prof', roundDuration: 10, autoRun: false, hasAI: false,
    hasStarted: true, hasFinished: true, paused: false, timer: 0,
    roundId: 1, currentImage: null, history: [], rule: 'Les cartes rouges', users: {}
}

test('aucun téléchargement du graphique sans score', () => {
    render(<EndOfGameModal roomData={room} pseudo="Prof" onLeave={vi.fn()} />)
    expect(mockDownload).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.getByText('Aucun tour comptabilisé')).toBeVisible()
})

const history: RoomData['history'] = [{ image: 'a.png', label: 1 }, { image: 'b.png', label: -1 }]
function player(first: number, last: number) {
    return { lastScore: last, totalScore: first + last, allScores: [first, last] }
}

test('Le classement initial trie les totaux, partage les rangs et identifie l’élève', () => {
    const users = {
        Prof: player(100, 100), Sam: player(-50, 50), Lou: player(50, 100),
        Jade: player(0, -100), Noa: player(100, 50), Malo: player(-100, 0)
    }
    render(<EndOfGameModal roomData={{ ...room, history, users }} pseudo="Sam" onLeave={vi.fn()} />)
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Classement')
    expect(screen.getByRole('tabpanel', { name: 'Classement' })).toBeVisible()
    expect(mockDownload).not.toHaveBeenCalled()
    expect(screen.getByText('2 tours')).toBeVisible()
    const rows = within(screen.getByRole('table')).getAllByRole<HTMLTableRowElement>('row').slice(1)
    expect(rows.map(row => row.cells[0].textContent)).toEqual(['1er', '1er', '3e', '4e', '4e'])
    expect(rows.map(row => row.cells[3].textContent)).toEqual(['150 pts', '150 pts', '0 pts', '-100 pts', '-100 pts'])
    expect(screen.getAllByText('ex æquo')).toHaveLength(4)
    expect(rows[2]).toHaveAttribute('aria-current', 'true')
    expect(rows[2].cells[2]).toHaveTextContent('+50')
    expect(screen.queryByText('Prof')).toBeNull()
})

test.each([-50, 0])('Tous les premiers sont signalés à égalité, même à %i points', value => {
    const users = { Sam: player(value, 0), Lou: player(0, value) }
    render(<EndOfGameModal roomData={{ ...room, history, users }} pseudo="Prof" onLeave={vi.fn()} />)
    expect(screen.getAllByText('1er')).toHaveLength(2)
    expect(screen.getAllByText('ex æquo')).toHaveLength(2)
    expect(screen.queryByRole('row', { current: true })).toBeNull()
})

test('Le dernier tour comptabilisé reste affiché après une image passée, y compris pour l’IA', () => {
    const users = {
        Sam: { lastScore: null, totalScore: 50, allScores: [50] },
        'Eleus-IA': { lastScore: null, totalScore: 0, allScores: [null] }
    }
    render(<EndOfGameModal roomData={{ ...room, users, hasAI: true, roundId: 3, history: history.slice(0, 1) }}
        pseudo="Sam" onLeave={vi.fn()} />)
    expect(screen.getByText('1 tour')).toBeVisible()
    expect(screen.getByRole('row', { name: /Sam/ })).toHaveTextContent('+50')
    expect(screen.getByRole('row', { name: /Eleus-IA/ })).toHaveTextContent('0 pts')
})

test('Le clavier change de vue et déplace le focus entre les deux onglets', async () => {
    render(<EndOfGameModal roomData={{ ...room, history, users: { Sam: player(0, 10) } }}
        pseudo="Sam" onLeave={vi.fn()} />)
    const ranking = screen.getByRole('tab', { name: 'Classement' })
    const chart = screen.getByRole('tab', { name: 'Graphique' })
    fireEvent.keyDown(ranking, { key: 'ArrowRight' })
    expect(chart).toHaveFocus()
    expect(screen.getByRole('tabpanel', { name: 'Graphique' })).toBeVisible()
    await screen.findByText(/n’a pas pu être chargé/, {}, { timeout: 3000 })
    fireEvent.keyDown(chart, { key: 'Home' })
    expect(ranking).toHaveFocus()
    fireEvent.keyDown(ranking, { key: 'End' })
    expect(chart).toHaveFocus()
    fireEvent.keyDown(chart, { key: 'ArrowLeft' })
    expect(ranking).toHaveFocus()
    expect(screen.getByRole('table')).toBeVisible()
})

test('la règle et le retour restent accessibles pendant le téléchargement et après un échec', async () => {
    const leave = vi.fn()
    const users = { Ana: { lastScore: 50, totalScore: 50, allScores: [50] } }
    render(<EndOfGameModal roomData={{ ...room, users, history: history.slice(0, 1) }} pseudo="Ana" onLeave={leave} />)
    fireEvent.click(screen.getByRole('tab', { name: 'Graphique' }))
    expect(screen.getByText('Chargement du graphique…')).toBeVisible()
    expect(screen.getByText(room.rule)).toBeVisible()
    expect(await screen.findByText(/n’a pas pu être chargé/, {}, { timeout: 3000 })).toBeVisible()
    fireEvent.click(screen.getByRole('tab', { name: 'Classement' }))
    expect(screen.getByText('50 pts')).toBeVisible()
    expect(screen.getByText(room.rule)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /Revenir/ }))
    expect(leave).toHaveBeenCalledTimes(1)
})

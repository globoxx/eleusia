import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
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
})

test('la règle et le retour restent accessibles pendant le téléchargement et après un échec', async () => {
    const leave = vi.fn()
    const users = { Ana: { lastScore: 50, totalScore: 50, allScores: [50] } }
    render(<EndOfGameModal roomData={{ ...room, users }} pseudo="Ana" onLeave={leave} />)
    expect(screen.getByText('Chargement du graphique…')).toBeVisible()
    expect(screen.getByText(room.rule)).toBeVisible()
    expect(await screen.findByText(/n’a pas pu être chargé/)).toBeVisible()
    expect(screen.getByText(room.rule)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /Revenir/ }))
    expect(leave).toHaveBeenCalledTimes(1)
})

import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { GameSocket, RoomData } from '../protocol'
import MyModel from './AIModel'
import GameBoard from './GameBoard'

vi.mock('./AIModel', () => ({
    default: {
        initialize: vi.fn(),
        dispose: vi.fn(),
        trainModel: vi.fn(),
        predictImage: vi.fn(),
    },
}))

vi.mock('./ScoreChart', () => ({ default: () => null }))

const room: RoomData = {
    creator: 'Prof', roundDuration: 10, autoRun: false, hasAI: false,
    hasStarted: true, hasFinished: false, paused: false, timer: 10,
    roundId: 1, currentImage: 'first.png', history: [], rule: '',
    users: {
        Prof: { totalScore: 0, lastScore: null, allScores: [] },
        Alex: { totalScore: 0, lastScore: null, allScores: [] }
    }
}

function setup(pseudo = 'Alex', initial = room) {
    const emit = vi.fn()
    const socket = { connected: true, emit } as unknown as GameSocket
    const leave = vi.fn()
    const board = (data: RoomData) => (
        <GameBoard room="A" pseudo={pseudo} socket={socket} roomData={data} callbackLeaveRoom={leave} />
    )
    const { rerender, unmount } = render(board(initial))
    return { emit, leave, unmount, update: (data: RoomData) => rerender(board(data)) }
}

test('La pause bloque les choix, puis un vote verrouille la réponse uniquement pour cette manche', () => {
    const { emit, update } = setup()
    const slider = screen.getByRole('slider')
    const confirm = screen.getByRole('button', { name: 'Confirmer' })
    fireEvent.change(slider, { target: { value: '0.5' } })
    update({ ...room, paused: true, timer: 7 })
    expect(screen.getByRole('timer')).toHaveTextContent('7')
    expect(slider).toBeDisabled()
    expect(confirm).toBeDisabled()

    update({ ...room, timer: 6 })
    fireEvent.click(confirm)
    expect(emit).toHaveBeenCalledWith('vote', 'A', 1, 0.5, false, expect.any(Function))
    expect(slider).toBeDisabled()
    expect(confirm).toBeDisabled()

    update({
        ...room, roundId: 2, currentImage: 'next.png', history: [{ image: 'first.png', label: 1 }],
        users: { ...room.users, Alex: { totalScore: 50, lastScore: 50, allScores: [50] } }
    })
    expect(screen.getByRole('slider')).toHaveValue('0')
    expect(screen.getByRole('button', { name: 'Confirmer' })).toBeEnabled()
    expect(screen.getByRole('status')).toHaveTextContent('acceptée · +50 points')
    expect(screen.getByRole('img', { name: 'À classer' })).toHaveAttribute('src', 'next.png')
})

test('À zéro, seul le maître peut encore corriger', () => {
    const student = setup('Alex', { ...room, timer: 0 })
    expect(screen.getByRole('button', { name: 'Confirmer' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('En attente du maître')
    student.unmount()

    const host = setup('Prof', { ...room, timer: 0, paused: true })
    expect(screen.getByRole('button', { name: 'Accepter' })).toBeDisabled()
    host.update({ ...room, timer: 0 })
    fireEvent.click(screen.getByRole('button', { name: 'Accepter' }))
    expect(host.emit).toHaveBeenCalledWith('vote', 'A', 1, 1, false, expect.any(Function))
    expect(screen.getByRole('button', { name: 'Refuser' })).toBeDisabled()
})

test('Le bilan sans score permet de revenir à l’accueil sans recharger la page', () => {
    const { leave } = setup('Alex', { ...room, hasFinished: true, currentImage: null, rule: 'Les cartes rouges' })
    expect(screen.getByText('Les cartes rouges')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /Revenir/ }))
    expect(leave).toHaveBeenCalledTimes(1)
})

test('L’IA utilise la dernière correction, écarte une prédiction tardive et ne réentraîne pas au décompte', async () => {
    let finishPrediction!: (value: Float32Array) => void
    vi.mocked(MyModel.predictImage).mockResolvedValue(new Float32Array([0.2, 0.8])).mockImplementationOnce(() => new Promise(resolve => {
        finishPrediction = resolve
    }))
    const second: RoomData = {
        ...room, hasAI: true, roundId: 2, currentImage: 'second.png',
        history: [{ image: 'first.png', label: 1 }]
    }
    const { emit, update, unmount } = setup('Prof', second)
    await waitFor(() => expect(MyModel.predictImage).toHaveBeenCalledTimes(1))
    const third: RoomData = {
        ...second, roundId: 3, currentImage: 'third.png',
        history: [...second.history, { image: 'second.png', label: -1 }]
    }
    update(third)
    finishPrediction(new Float32Array([0.9, 0.1]))
    await waitFor(() => expect(emit).toHaveBeenCalledWith('vote', 'A', 3, 0.6, true, expect.any(Function)))
    update({ ...third, timer: 7 })
    expect(MyModel.trainModel).toHaveBeenLastCalledWith(['first.png', 'second.png'], [1, 0])
    expect(MyModel.predictImage).toHaveBeenLastCalledWith('third.png')
    expect(MyModel.trainModel).toHaveBeenCalledTimes(2)
    expect(emit).toHaveBeenCalledTimes(1)
    unmount()
    expect(MyModel.dispose).toHaveBeenCalledTimes(1)
})

test('L’attente réserve le démarrage au maître et garde les commandes accessibles en classe', () => {
    const users = Object.fromEntries(Array.from({ length: 25 }, (_, index) => [`Élève ${index + 1}`, room.users.Alex]))
    const lobby = { ...room, users: { ...users, Prof: room.users.Prof }, hasStarted: false, currentImage: null }
    const student = setup('Élève 1', lobby)
    expect(screen.getByText('25 joueurs')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Démarrer/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()
    student.unmount()

    const host = setup('Prof', lobby)
    fireEvent.click(screen.getByRole('button', { name: 'Démarrer la partie' }))
    expect(host.emit).toHaveBeenCalledWith('startGame', 'A')
    host.update({ ...room, users: lobby.users, autoRun: true })
    expect(screen.queryByRole('button', { name: 'Refuser' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Révéler la règle' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    expect(host.emit).toHaveBeenCalledWith('pause', 'A')
})

test('Le modèle reste inactif chez les élèves et dans les salles sans IA', async () => {
    const student = setup('Alex', { ...room, hasAI: true })
    const teacher = setup('Prof')
    await Promise.resolve()
    expect(MyModel.initialize).not.toHaveBeenCalled()
    student.unmount()
    teacher.unmount()
    expect(MyModel.dispose).not.toHaveBeenCalled()
})

test('les historiques affichent les dernières corrections en tête sans réordonner les données du modèle', () => {
    const history: RoomData['history'] = [
        { image: 'a.png', label: 1 },
        { image: 'b.png', label: -1 },
        { image: 'c.png', label: 1 },
        { image: 'd.png', label: -1 }
    ]
    const before = history.slice()
    setup('Alex', { ...room, history })
    const paths = (label: string) => screen.getAllByAltText(label).map(node => node.getAttribute('src'))
    expect(paths('Accepté')).toEqual(['c.png', 'a.png'])
    expect(paths('Refusé')).toEqual(['d.png', 'b.png'])
    expect(history).toEqual(before)
})

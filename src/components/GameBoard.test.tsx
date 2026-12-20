import React from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { GameSocket, RoomData } from '../protocol'
import MyModel from './AIModel'
import GameBoard from './GameBoard'

jest.mock('./AIModel', () => ({
    initialize: async () => ({}),
    dispose: jest.fn(),
    trainModel: jest.fn(),
    predictImage: jest.fn(),
}))

jest.mock('./ScoreChart', () => () => null)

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
    const emit = jest.fn()
    const socket = { connected: true, emit } as unknown as GameSocket
    const leave = jest.fn()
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
    expect(screen.getByRole('img', { name: 'Image à classer' })).toHaveAttribute('src', 'next.png')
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
    const imageLoader = jest.spyOn(window, 'Image').mockImplementation(() => {
        const image = document.createElement('img')
        queueMicrotask(() => image.dispatchEvent(new Event('load')))
        return image
    })
    try {
        let finishPrediction!: (value: Float32Array) => void
        jest.mocked(MyModel.predictImage).mockResolvedValue(new Float32Array([0.2, 0.8])).mockImplementationOnce(() => new Promise(resolve => {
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
        expect(MyModel.trainModel).toHaveBeenLastCalledWith(expect.any(Array), [1, 0])
        expect(MyModel.trainModel).toHaveBeenCalledTimes(2)
        expect(emit).toHaveBeenCalledTimes(1)
        unmount()
        expect(MyModel.dispose).toHaveBeenCalledTimes(1)
    } finally {
        imageLoader.mockRestore()
    }
})

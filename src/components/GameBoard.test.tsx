import { expect, test, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { GameSocket, RoomData } from '../protocol'
import MyModel from './AIModel'
import GameBoard from './GameBoard'

vi.mock('./AIModel', () => ({
    default: {
        initialize: vi.fn(),
        dispose: vi.fn(),
        trainModel: vi.fn().mockResolvedValue(true),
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

function loadImage(image: HTMLElement) {
    Object.defineProperty(image, 'naturalWidth', { value: 200 })
    fireEvent.load(image)
}

function setup(pseudo = 'Alex', initial = room, autoLoad = true) {
    const emit = vi.fn()
    const events = new EventEmitter()
    const socket = { connected: true, emit, on: events.on.bind(events), off: events.off.bind(events) } as unknown as GameSocket
    const leave = vi.fn()
    const board = (data: RoomData) => (
        <GameBoard room="A" pseudo={pseudo} socket={socket} roomData={data} callbackLeaveRoom={leave} />
    )
    const { rerender, unmount, container } = render(board(initial))
    const load = () => {
        const image = container.querySelector<HTMLElement>('.game-image img[hidden]')
        if (image && autoLoad) loadImage(image)
    }
    load()
    return { emit, events, leave, unmount, update: (data: RoomData) => {
        rerender(board(data))
        load()
    } }
}

const secondRound: RoomData = {
    ...room, roundId: 2, currentImage: 'second.png', history: [{ image: 'first.png', label: 1 }]
}

function simulateViewport() {
    const listeners = new Set<() => void>()
    const query = {
        matches: false,
        addListener: (notify: () => void) => listeners.add(notify),
        removeListener: (notify: () => void) => listeners.delete(notify)
    }
    vi.stubGlobal('matchMedia', () => query)
    return (compact: boolean) => act(() => {
        query.matches = compact
        listeners.forEach(notify => notify())
    })
}

test('Le passage au format compact conserve le choix, le vote et le classement en direct', async () => {
    const resize = simulateViewport()
    try {
        const { emit, update } = setup('Alex')
        const slider = screen.getByRole('slider')
        fireEvent.change(slider, { target: { value: '0.8' } })
        resize(true)
        expect(screen.queryByRole('table')).toBeNull()
        const ranking = screen.getByRole('button', { name: 'Classement' })
        expect(ranking).toHaveTextContent('0 pts')
        fireEvent.click(ranking)
        expect(screen.getByRole('dialog', { name: 'Classement' })).toBeVisible()
        expect(screen.getByRole('table', { name: 'Classement des joueurs' })).toHaveTextContent('Alex')
        update({ ...room, timer: 7 })
        expect(screen.getByRole('timer')).toHaveTextContent('7 s')
        fireEvent.click(screen.getByRole('button', { name: 'Fermer le classement' }))
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
        expect(slider).toHaveValue('0.8')
        fireEvent.click(screen.getByRole('button', { name: 'Confirmer' }))
        resize(false)
        expect(screen.getByRole('slider')).toBe(slider)
        expect(screen.getByRole('button', { name: 'Envoi…' })).toBeDisabled()
        expect(emit).toHaveBeenCalledExactlyOnceWith('vote', 'A', 1, 0.8, false, expect.any(Function))
        act(() => emit.mock.calls[0][5](true))
        resize(true)
        expect(screen.getByRole('button', { name: 'Réponse reçue' })).toBeDisabled()
    } finally {
        vi.unstubAllGlobals()
    }
})

test('Le déplacement des commandes du maître ne libère pas une pause encore en attente', () => {
    const resize = simulateViewport()
    try {
        const { emit, update } = setup('Prof')
        fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
        resize(true)
        expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled()
        resize(false)
        expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled()
        update({ ...room, paused: true })
        resize(true)
        expect(screen.getByRole('button', { name: 'Reprendre' })).toBeEnabled()
        fireEvent.click(screen.getByRole('button', { name: 'Terminer la partie' }))
        expect(screen.getByRole('dialog')).toHaveTextContent('Terminer et révéler')
        expect(emit).toHaveBeenCalledExactlyOnceWith('pause', 'A', true)
    } finally {
        vi.unstubAllGlobals()
    }
})

test('La fin du jeu remplace le classement compact ouvert par le bilan', () => {
    const resize = simulateViewport()
    try {
        resize(true)
        const { update } = setup('Alex')
        fireEvent.click(screen.getByRole('button', { name: 'Classement' }))
        expect(screen.getByRole('button', { name: 'Fermer le classement' })).toBeVisible()
        update({ ...room, hasFinished: true, currentImage: null, rule: 'Les cartes rouges' })
        expect(screen.getAllByRole('dialog')).toHaveLength(1)
        expect(screen.getByRole('dialog')).toHaveTextContent('Les cartes rouges')
        expect(screen.queryByRole('button', { name: 'Fermer le classement' })).toBeNull()
    } finally {
        vi.unstubAllGlobals()
    }
})

function pointerClick(name: string, timeStamp: number, clientX = 100) {
    const button = screen.getByRole('button', { name })
    const event = createEvent.click(button, { detail: 1, clientX, clientY: 80 })
    Object.defineProperty(event, 'timeStamp', { value: timeStamp })
    fireEvent(button, event)
}

test.each([
    ['Prof', 'Accepter', 1],
    ['Prof', 'Refuser', -1],
    ['Alex', 'Confirmer', 0]
] as const)('%s : un double clic sur %s ne répond pas au tour suivant', (pseudo, action, vote) => {
    const { emit, update } = setup(pseudo)
    pointerClick(action, 1000)
    update(secondRound)
    for (const interval of [0, 120, 190, 299]) pointerClick(action, 1000 + interval, 103)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: action })).toBeEnabled()
    pointerClick(action, 1300)
    expect(emit).toHaveBeenCalledTimes(2)
    expect(emit).toHaveBeenLastCalledWith('vote', 'A', 2, vote, false, expect.any(Function))
})

test('Le maître peut changer de décision ou viser un autre endroit immédiatement', () => {
    const { emit, update } = setup('Prof')
    pointerClick('Accepter', 1000)
    update(secondRound)
    pointerClick('Refuser', 1100)
    update({ ...secondRound, roundId: 3, currentImage: 'third.png' })
    pointerClick('Refuser', 1200, 130)
    expect(emit.mock.calls.map(args => args.slice(2, 4))).toEqual([[1, 1], [2, -1], [3, -1]])
})

test('Une nouvelle manipulation du curseur autorise la confirmation immédiate au même endroit', () => {
    const { emit, update } = setup()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '1' } })
    pointerClick('Confirmer', 1000)
    update(secondRound)
    pointerClick('Confirmer', 1120)
    expect(emit).toHaveBeenCalledTimes(1)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '-0.5' } })
    pointerClick('Confirmer', 1180)
    expect(emit).toHaveBeenLastCalledWith('vote', 'A', 2, -0.5, false, expect.any(Function))
})

test('Une activation au clavier reste possible après un clic', () => {
    const { emit, update } = setup()
    pointerClick('Confirmer', 1000, 0)
    update(secondRound)
    const button = screen.getByText('Confirmer')
    const event = createEvent.click(button, { detail: 0, clientY: 80 })
    Object.defineProperty(event, 'timeStamp', { value: 1050 })
    fireEvent(button, event)
    expect(emit).toHaveBeenCalledTimes(2)
})

test('Une réponse refusée par le serveur ne bloque pas le tour suivant', () => {
    const { emit, update } = setup()
    pointerClick('Confirmer', 1000)
    act(() => emit.mock.calls[0][5](false))
    update(secondRound)
    pointerClick('Confirmer', 1080)
    expect(emit).toHaveBeenCalledTimes(2)
})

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
    expect(screen.getByRole('status', { name: /image acceptée/ })).toHaveTextContent('+50 pts')
    expect(screen.getByRole('img', { name: 'À classer' })).toHaveAttribute('src', 'next.png')
})

const scoredRound: RoomData = {
    ...secondRound, users: { ...room.users, Alex: { totalScore: 50, lastScore: 50, allScores: [50] } }
}

test('La bulle expire à 3 secondes malgré le décompte, sans effacer les points ni la vignette', () => {
    vi.useFakeTimers()
    try {
        const { update } = setup()
        expect(screen.queryByRole('status')).toBeNull()
        update(scoredRound)
        act(() => vi.advanceTimersByTime(2000))
        update({ ...scoredRound, timer: 8 })
        act(() => vi.advanceTimersByTime(999))
        const feedback = screen.getByRole('status', { name: 'Tour précédent, image acceptée, +50 points' })
        expect(feedback.closest('section')).toContainElement(screen.getByAltText('Accepté'))
        expect(screen.getByRole('timer')).toHaveTextContent('8')
        act(() => vi.advanceTimersByTime(1))
        update({ ...scoredRound, timer: 7 })
        expect(screen.queryByRole('status')).toBeNull()
        expect(screen.getByText('50 pts')).toBeVisible()
        expect(screen.getByRole('cell', { name: '+50' })).toBeVisible()
        expect(screen.getByAltText('Accepté')).toBeVisible()
    } finally {
        vi.useRealTimers()
    }
})

test('Deux scores identiques de suite remplacent la bulle et relancent ses trois secondes', () => {
    vi.useFakeTimers()
    try {
        const { update } = setup('Alex', scoredRound)
        act(() => vi.advanceTimersByTime(1500))
        update({ ...scoredRound, roundId: 3, currentImage: 'third.png',
            history: [...scoredRound.history, { image: 'second.png', label: 1 }] })
        act(() => vi.advanceTimersByTime(2999))
        expect(screen.getByRole('status')).toHaveTextContent('+50 pts')
        act(() => vi.advanceTimersByTime(1))
        expect(screen.queryByRole('status')).toBeNull()
    } finally {
        vi.useRealTimers()
    }
})

test.each([[-50, '-50 pts'], [0, '0 pt'], [100, '+100 pts']] as const)(
    'Une image refusée affiche le score individuel %i dans la bonne catégorie, Échap ferme la bulle',
    (points, text) => {
        const { update } = setup('Alex', scoredRound)
        update({ ...scoredRound, roundId: 3, currentImage: 'third.png',
            history: [...scoredRound.history, { image: 'second.png', label: -1 }],
            users: { ...room.users, Alex: { totalScore: 50 + points, lastScore: points, allScores: [50, points] } } })
        const feedback = screen.getByRole('status')
        expect(feedback.closest('section')).toContainElement(screen.getByAltText('Refusé'))
        expect(feedback).toHaveTextContent(text)
        expect(feedback).toHaveAttribute('data-result', String(Math.sign(points)))
        fireEvent.keyDown(window, { key: 'Escape' })
        expect(screen.queryByRole('status')).toBeNull()
    }
)

test('La fermeture laisse passer le premier mouvement du curseur et le premier clic de vote', () => {
    const { emit, update } = setup('Alex', scoredRound)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '-0.5' } })
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.click(screen.getByText('Confirmer'))
    expect(emit).toHaveBeenCalledWith('vote', 'A', 2, -0.5, false, expect.any(Function))
    update({ ...scoredRound, roundId: 3, currentImage: 'third.png',
        history: [...scoredRound.history, { image: 'second.png', label: 1 }] })
    expect(screen.getByRole('status')).toBeVisible()
    fireEvent.click(screen.getByText('Confirmer'))
    expect(screen.queryByRole('status')).toBeNull()
    expect(emit).toHaveBeenLastCalledWith('vote', 'A', 3, 0, false, expect.any(Function))
})

test('Aucune bulle pour le maître, en l’absence de score ou pendant le bilan', () => {
    const host = setup('Prof', { ...scoredRound, users: { Prof: scoredRound.users.Alex } })
    expect(screen.queryByRole('status')).toBeNull()
    host.unmount()
    const { update } = setup('Alex', secondRound)
    expect(screen.queryByRole('status')).toBeNull()
    update(scoredRound)
    expect(screen.getByRole('status')).toBeVisible()
    update({ ...scoredRound, hasFinished: true, currentImage: null })
    expect(screen.queryByText('Tour précédent')).toBeNull()
})

test('À zéro, seul le maître peut encore corriger', () => {
    const student = setup('Alex', { ...room, timer: 0 })
    expect(screen.getByRole('button', { name: 'Temps écoulé' })).toBeDisabled()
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
    expect(MyModel.trainModel).toHaveBeenLastCalledWith(['first.png', 'second.png'], [1, 0], expect.any(Function))
    expect(MyModel.predictImage).toHaveBeenLastCalledWith('third.png')
    expect(MyModel.trainModel).toHaveBeenCalledTimes(2)
    expect(emit.mock.calls.filter(([event]) => event === 'vote')).toHaveLength(1)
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
    expect(screen.getByRole('button', { name: 'Terminer la partie' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    expect(host.emit).toHaveBeenCalledWith('pause', 'A', true)
})

test('La confirmation suit la partie sans la suspendre et peut être annulée au clavier', () => {
    const host = setup('Prof', { ...room, autoRun: true })
    const trigger = screen.getByRole('button', { name: 'Terminer la partie' })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = screen.getByRole('dialog', { name: 'Terminer la partie ?' })
    expect(screen.getByRole('button', { name: 'Annuler' })).toHaveFocus()
    expect(dialog).toHaveTextContent('Aucun tour terminé')
    expect(dialog).toHaveTextContent('Le tour 1 ne comptera pas')
    expect(dialog).toHaveTextContent('Le décompte continue')
    const next = { ...room, autoRun: true, roundId: 2, currentImage: 'second.png',
        history: [{ image: 'first.png', label: 1 as const }] }
    host.update(next)
    expect(dialog).toHaveTextContent('1 tour terminé et comptabilisé')
    expect(dialog).toHaveTextContent('Le tour 2 ne comptera pas')
    fireEvent.keyDown(screen.getByRole('button', { name: 'Annuler' }), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(host.emit).not.toHaveBeenCalled()
    expect(host.leave).not.toHaveBeenCalled()
    fireEvent.click(trigger)
    fireEvent.click(screen.getByRole('button', { name: 'Terminer et révéler' }))
    expect(host.emit.mock.calls).toEqual([['endGame', 'A']])
    expect(host.leave).not.toHaveBeenCalled()
})

test('Terminer pendant la pause garde la pause et ne compte que les tours clos', () => {
    const host = setup('Prof', { ...room, paused: true, roundId: 3,
        history: [{ image: 'a', label: 1 }, { image: 'b', label: -1 }] })
    fireEvent.click(screen.getByText('Terminer la partie'))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('2 tours terminés et comptabilisés')
    expect(dialog).toHaveTextContent('Le tour 3 ne comptera pas')
    expect(dialog).toHaveTextContent('La partie est en pause')
    fireEvent.click(screen.getByText('Annuler'))
    expect(screen.getByText('Reprendre')).toBeEnabled()
    expect(host.emit).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Terminer la partie'))
    fireEvent.click(screen.getByText('Terminer et révéler'))
    expect(host.emit.mock.calls).toEqual([['endGame', 'A']])
})

test.each([
    [{ hasStarted: false, currentImage: null }, 'Fermer la salle', 'La règle restera secrète'],
    [{ timer: 0 }, 'Quitter et terminer', 'Le temps de réponse est écoulé'],
    [{ autoRun: true }, 'Quitter et terminer', 'Les élèves verront la règle et le bilan.'],
    [{ autoRun: true, hasAI: true, paused: true, users: { ...room.users, 'Eleus-IA': room.users.Alex } },
        'Quitter et terminer', 'La partie est en pause.'],
    [{ autoRun: true, users: { Prof: room.users.Prof } }, 'Fermer la salle', 'sans afficher le bilan']
] as const)('Le départ du maître annonce ses conséquences (%s)', (options, action, warning) => {
    const host = setup('Prof', { ...room, ...options })
    fireEvent.click(screen.getByText('Quitter'))
    expect(screen.getByRole('dialog')).toHaveTextContent(warning)
    fireEvent.click(screen.getByText('Annuler'))
    expect(host.leave).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Quitter'))
    fireEvent.click(screen.getByRole('button', { name: action }))
    expect(host.leave).toHaveBeenCalledTimes(1)
    expect(host.emit).not.toHaveBeenCalled()
})

test('Le bilan naturel remplace une confirmation ouverte sans nouvelle demande de fin', () => {
    const host = setup('Prof', { ...room, autoRun: true })
    fireEvent.click(screen.getByText('Terminer la partie'))
    host.update({ ...room, autoRun: true, hasFinished: true, currentImage: null, rule: 'Rouge' })
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.getByRole('dialog')).toHaveTextContent('Rouge')
    expect(screen.queryByText('Terminer et révéler')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Revenir à l’accueil'))
    expect(host.leave).toHaveBeenCalledTimes(1)
    expect(host.emit).not.toHaveBeenCalled()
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

test('Le chargement bloque le vote, une relance réussie le rétablit sans relancer le décompte', () => {
    const { update, emit } = setup('Alex', room, false)
    const confirm = screen.getByText('Confirmer')
    expect(screen.getByRole('progressbar')).toBeVisible()
    expect(confirm).toBeDisabled()
    expect(screen.getByRole('slider')).toBeDisabled()
    const first = screen.getByAltText('À classer')
    fireEvent.error(first)
    expect(screen.getByRole('alert')).toHaveTextContent('Image indisponible')
    expect(screen.queryByText('Passer sans noter')).toBeNull()
    fireEvent.click(confirm)
    update({ ...room, timer: 6 })
    fireEvent.click(screen.getByText('Réessayer'))
    expect(screen.getByRole('timer')).toHaveTextContent('6')
    expect(screen.queryByRole('alert')).toBeNull()
    loadImage(first)
    expect(confirm).toBeDisabled()
    const retry = screen.getByAltText('À classer')
    expect(retry).toHaveAttribute('src', 'first.png?retry=1')
    loadImage(retry)
    expect(emit).not.toHaveBeenCalled()
    expect(confirm).toBeEnabled()
    fireEvent.click(confirm)
    expect(emit).toHaveBeenCalledWith('vote', 'A', 1, 0, false, expect.any(Function))
    update(secondRound)
    expect(screen.getByText('Confirmer')).toBeDisabled()
    expect(screen.getByAltText('À classer')).toHaveAttribute('src', 'second.png')
    update({ ...secondRound, timer: 0 })
    loadImage(screen.getByAltText('À classer'))
    expect(screen.getByText('Temps écoulé')).toBeDisabled()
})

test('Une image lente offre une relance après cinq secondes et peut arriver entre-temps', () => {
    vi.useFakeTimers()
    try {
        const { update } = setup('Prof', room, false)
        act(() => vi.advanceTimersByTime(4999))
        expect(screen.queryByText('Réessayer')).toBeNull()
        update({ ...room, timer: 5 })
        act(() => vi.advanceTimersByTime(1))
        expect(screen.getByText('Passer sans noter')).toBeEnabled()
        expect(screen.getByText('Accepter')).toBeDisabled()
        loadImage(screen.getByAltText('À classer'))
        expect(screen.queryByText('Réessayer')).toBeNull()
        expect(screen.queryByText('Passer sans noter')).toBeNull()
        expect(screen.getByText('Accepter')).toBeEnabled()
    } finally {
        vi.useRealTimers()
    }
})

test('Seul le maître en manuel peut passer une image indisponible, même à zéro et hors pause', () => {
    const { emit, update } = setup('Prof', room, false)
    expect(screen.queryByText('Passer sans noter')).toBeNull()
    fireEvent.error(screen.getByAltText('À classer'))
    expect(screen.getByText('Refuser')).toBeDisabled()
    expect(screen.getByText('Accepter')).toBeDisabled()
    update({ ...room, paused: true })
    expect(screen.getByText('Passer sans noter')).toBeDisabled()
    update({ ...room, timer: 0 })
    pointerClick('Passer sans noter', 1000)
    expect(emit).toHaveBeenCalledWith('skipRound', 'A', 1, expect.any(Function))
    expect(screen.getByText('Passer sans noter')).toBeDisabled()
    act(() => emit.mock.calls[0][3](false))
    expect(screen.getByText('Passer sans noter')).toBeEnabled()
    pointerClick('Passer sans noter', 1100)
    update({ ...room, roundId: 2, currentImage: 'second.png' })
    fireEvent.error(screen.getByAltText('À classer'))
    pointerClick('Passer sans noter', 1210)
    expect(emit).toHaveBeenCalledTimes(2)
    pointerClick('Passer sans noter', 1400)
    expect(emit).toHaveBeenLastCalledWith('skipRound', 'A', 2, expect.any(Function))
})

test('Le maître en mode préparé peut relancer le chargement, sans passer le tour', () => {
    setup('Prof', { ...room, autoRun: true }, false)
    fireEvent.error(screen.getByAltText('À classer'))
    expect(screen.getByText('Réessayer')).toBeEnabled()
    expect(screen.queryByText('Passer sans noter')).toBeNull()
})

test('Une image passée ne déclenche ni entraînement ni prédiction et reste absente des exemples', async () => {
    vi.mocked(MyModel.predictImage).mockResolvedValue(new Float32Array([0.2, 0.8]))
    const { update } = setup('Prof', { ...secondRound, hasAI: true }, false)
    const missing = screen.getByAltText('À classer')
    fireEvent.error(missing)
    await act(async () => {})
    expect(MyModel.trainModel).not.toHaveBeenCalled()
    expect(MyModel.predictImage).not.toHaveBeenCalled()
    update({ ...secondRound, roundId: 3, currentImage: 'third.png', hasAI: true })
    loadImage(missing)
    expect(screen.getByText('Accepter')).toBeDisabled()
    loadImage(screen.getByAltText('À classer'))
    await waitFor(() => expect(MyModel.predictImage).toHaveBeenCalledWith('third.png'))
    expect(MyModel.trainModel).toHaveBeenCalledTimes(1)
    expect(MyModel.trainModel).toHaveBeenCalledWith(['first.png'], [1], expect.any(Function))
})

const withAI: RoomData = { ...room, hasAI: true, users: { ...room.users, 'Eleus-IA': room.users.Alex } }
const afterObservation: RoomData = { ...withAI, ...secondRound, hasAI: true,
    users: { ...room.users, 'Eleus-IA': { totalScore: 0, lastScore: 0, allScores: [null] } } }

test('Le budget inclut le chargement de l’image, suit le serveur et se fige en pause', async () => {
    vi.mocked(MyModel.predictImage).mockResolvedValueOnce(new Float32Array([0.6, 0.4]))
    const now = vi.spyOn(performance, 'now').mockReturnValue(100)
    try {
        const { update, unmount } = setup('Prof', afterObservation, false)
        now.mockReturnValue(1600)
        loadImage(screen.getByAltText('À classer'))
        await waitFor(() => expect(MyModel.trainModel).toHaveBeenCalledOnce())
        const remaining = vi.mocked(MyModel.trainModel).mock.calls[0][2]!
        expect(remaining()).toBe(8500)
        update({ ...afterObservation, timer: 9 })
        expect(remaining()).toBe(8500)
        update({ ...afterObservation, timer: 6, paused: true })
        now.mockReturnValue(35000)
        expect(remaining()).toBe(6000)
        update({ ...afterObservation, timer: 6 })
        now.mockReturnValue(37000)
        expect(remaining()).toBe(4000)
        expect(MyModel.trainModel).toHaveBeenCalledOnce()
        unmount()
        expect(remaining()).toBe(0)
    } finally {
        now.mockRestore()
    }
})

test('Un chargement qui finit après la fin du tour ne retient pas les autres joueurs', async () => {
    let loaded!: () => void
    const loading = new Promise<Awaited<ReturnType<typeof MyModel.initialize>>>(resolve => {
        loaded = () => resolve({} as Awaited<ReturnType<typeof MyModel.initialize>>)
    })
    const init = vi.mocked(MyModel.initialize).mockReturnValue(loading)
    try {
        const { emit, update } = setup('Prof', afterObservation)
        await waitFor(() => expect(init).toHaveBeenCalled())
        update({ ...afterObservation, timer: 0 })
        await act(async () => loaded())
        expect(MyModel.trainModel).not.toHaveBeenCalled()
        expect(MyModel.predictImage).not.toHaveBeenCalled()
        expect(emit).not.toHaveBeenCalled()
    } finally {
        init.mockReset()
    }
})

test('Sans modèle déjà entraîné pendant la réserve, l’IA libère le tour sans voter', async () => {
    vi.mocked(MyModel.trainModel).mockResolvedValueOnce(false)
    const { emit } = setup('Prof', { ...afterObservation, timer: 2 })
    await screen.findByTitle('Sans prédiction ce tour')
    expect(MyModel.predictImage).not.toHaveBeenCalled()
    expect(emit.mock.calls).toEqual([['aiComputing', 'A', 2, true], ['aiComputing', 'A', 2, false]])
})

test('Un entraînement terminé après l’échéance ne lance pas de prédiction tardive', async () => {
    let finish!: (ready: boolean) => void
    vi.mocked(MyModel.trainModel).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const { emit, update } = setup('Prof', afterObservation)
    await waitFor(() => expect(MyModel.trainModel).toHaveBeenCalledOnce())
    update({ ...afterObservation, timer: 0 })
    await act(async () => finish(true))
    expect(MyModel.predictImage).not.toHaveBeenCalled()
    expect(emit.mock.calls.some(([event]) => event === 'vote')).toBe(false)
})

test('Observation puis chargement sans attente, le zéro reste dans le classement', async () => {
    let loaded!: () => void
    const loading = new Promise<Awaited<ReturnType<typeof MyModel.initialize>>>(resolve => {
        loaded = () => resolve({} as Awaited<ReturnType<typeof MyModel.initialize>>)
    })
    const init = vi.mocked(MyModel.initialize).mockReturnValue(loading)
    vi.mocked(MyModel.predictImage).mockResolvedValue(new Float32Array([0.5, 0.5]))
    const { emit, update } = setup('Prof', withAI)
    expect(screen.getByTitle('Observation')).toBeInTheDocument()
    await waitFor(() => expect(init).toHaveBeenCalled())
    update(afterObservation)
    expect(screen.getByTitle('Chargement')).toBeInTheDocument()
    const robot = screen.getByText('Eleus-IA').closest('tr')!
    expect(Array.from(robot.querySelectorAll('td'), cell => cell.textContent)).toEqual(['0', '0'])
    expect(emit).not.toHaveBeenCalled()
    await act(async () => loaded())
    expect(emit.mock.calls[0]).toEqual(['aiComputing', 'A', 2, true])
    expect(emit.mock.calls[1]).toEqual(['vote', 'A', 2, 0, true, expect.any(Function)])
    act(() => emit.mock.calls[1][5](true))
    expect(screen.getByTitle('Prédiction reçue')).toBeInTheDocument()
    init.mockReset()
})

test('Un échec libère le tour, puis la prédiction repart automatiquement sur l’image suivante', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
        vi.mocked(MyModel.trainModel).mockRejectedValueOnce(new Error('Panne simulée'))
        vi.mocked(MyModel.predictImage).mockResolvedValue(new Float32Array([0.3, 0.7]))
        const { emit, update } = setup('Prof', afterObservation)
        await screen.findByTitle('Sans prédiction ce tour')
        expect(screen.queryByText(/indisponible/i)).toBeNull()
        expect(emit.mock.calls).toEqual([['aiComputing', 'A', 2, true], ['aiComputing', 'A', 2, false]])
        update({ ...afterObservation, timer: 6 })
        expect(MyModel.trainModel).toHaveBeenCalledTimes(1)
        update({ ...afterObservation, roundId: 3, currentImage: 'third.png',
            history: [...afterObservation.history, { image: 'second.png', label: -1 }] })
        await waitFor(() => expect(emit).toHaveBeenCalledWith('vote', 'A', 3, 0.4, true, expect.any(Function)))
        expect(MyModel.trainModel).toHaveBeenCalledTimes(2)
    } finally {
        errors.mockRestore()
    }
})

test('Un résultat calculé pendant la pause est envoyé une seule fois à la reprise', async () => {
    let finish!: (value: Float32Array) => void
    vi.mocked(MyModel.predictImage).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const { emit, update } = setup('Prof', afterObservation)
    await waitFor(() => expect(MyModel.predictImage).toHaveBeenCalledOnce())
    expect(screen.getByTitle('Calcul en cours')).toBeInTheDocument()
    update({ ...afterObservation, paused: true })
    await act(async () => finish(new Float32Array([0.1, 0.9])))
    expect(emit.mock.calls).toEqual([['aiComputing', 'A', 2, true]])
    update(afterObservation)
    await waitFor(() => expect(emit).toHaveBeenCalledWith('vote', 'A', 2, 0.8, true, expect.any(Function)))
    expect(MyModel.trainModel).toHaveBeenCalledOnce()
    expect(emit).toHaveBeenCalledTimes(2)
})

test.each([true, false])('Après rechargement le maître restaure l’historique et respecte le vote IA reçu (%s)', async aiVoted => {
    vi.mocked(MyModel.predictImage).mockResolvedValue(new Float32Array([0.3, 0.7]))
    const emit = vi.fn()
    const socket = { connected: true, emit, id: 'reprise' } as unknown as GameSocket
    const restored = { roundId: 2, aiVoted, vote: null, completed: 1, connection: 'reprise' }
    const board = (paused: boolean) => <GameBoard socket={socket} pseudo="Prof" room="A" restored={restored}
        roomData={{ ...afterObservation, paused }} callbackLeaveRoom={vi.fn()} />
    const { rerender } = render(board(true))
    loadImage(screen.getByAltText('À classer'))
    await act(async () => {})
    expect(MyModel.trainModel).not.toHaveBeenCalled()
    await act(async () => rerender(board(false)))
    if (aiVoted) {
        expect(screen.getByTitle('Prédiction reçue')).toBeVisible()
        expect(emit).not.toHaveBeenCalled()
        expect(MyModel.trainModel).not.toHaveBeenCalled()
    } else {
        expect(MyModel.trainModel).toHaveBeenCalledWith(['first.png'], [1], expect.any(Function))
        expect(emit).toHaveBeenCalledWith('vote', 'A', 2, 0.4, true, expect.any(Function))
    }
})

test('Une demande de passage sans accusé ne bloque pas la relance après reconnexion du maître', () => {
    const socket = { connected: true, id: 'avant', emit: vi.fn() } as unknown as GameSocket
    const board = (paused: boolean) => <GameBoard socket={socket} pseudo="Prof" room="A"
        roomData={{ ...room, paused }} callbackLeaveRoom={vi.fn()} />
    const { rerender } = render(board(false))
    fireEvent.error(screen.getByAltText('À classer'))
    fireEvent.click(screen.getByText('Passer sans noter'))
    expect(screen.getByText('Réessayer')).toBeDisabled()
    socket.id = 'après'
    rerender(board(true))
    expect(screen.getByText('Réessayer')).toBeEnabled()
    expect(screen.getByText('Passer sans noter')).toBeDisabled()
    rerender(board(false))
    expect(screen.getByText('Passer sans noter')).toBeEnabled()
})

test.each([false, true])('La commande se verrouille avant la réponse et accepte immédiatement l’action inverse (pause : %s)', paused => {
    const { emit, update } = setup('Prof', { ...room, paused })
    const button = screen.getByRole('button', { name: paused ? 'Reprendre' : 'Pause' })
    fireEvent.click(button)
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    update({ ...room, paused, timer: 7 })
    fireEvent.click(button)
    expect(emit.mock.calls).toEqual([['pause', 'A', !paused]])
    update({ ...room, paused: !paused, timer: 7 })
    const inverse = screen.getByRole('button', { name: paused ? 'Pause' : 'Reprendre' })
    expect(inverse).toBeEnabled()
    expect(inverse).toHaveAttribute('aria-busy', 'false')
    fireEvent.click(inverse)
    expect(emit.mock.calls).toEqual([['pause', 'A', !paused], ['pause', 'A', paused]])
})

test('Une confirmation perdue déclenche une synchronisation sans nouvelle demande de pause', () => {
    vi.useFakeTimers()
    try {
        const { emit, events, unmount } = setup('Prof')
        const button = screen.getByRole('button', { name: 'Pause' })
        fireEvent.click(button)
        act(() => vi.advanceTimersByTime(2999))
        expect(emit).toHaveBeenCalledTimes(1)
        act(() => vi.advanceTimersByTime(1))
        expect(emit.mock.calls).toEqual([['pause', 'A', true], ['requestRoomData']])
        expect(button).toBeDisabled()
        act(() => { events.emit('updateRoomData', room) })
        expect(button).toBeEnabled()
        expect(events.listenerCount('updateRoomData')).toBe(0)
        fireEvent.click(button)
        act(() => vi.advanceTimersByTime(6000))
        expect(button).toBeEnabled()
        expect(emit.mock.calls).toEqual([['pause', 'A', true], ['requestRoomData'], ['pause', 'A', true], ['requestRoomData']])
        fireEvent.click(button)
        unmount()
        act(() => vi.advanceTimersByTime(6000))
        expect(emit).toHaveBeenCalledTimes(5)
        expect(events.listenerCount('updateRoomData')).toBe(0)
    } finally {
        vi.useRealTimers()
    }
})

test('Une coupure pendant la demande annule les délais et conserve la pause imposée par le serveur', () => {
    vi.useFakeTimers()
    try {
        const emit = vi.fn()
        const socket = { connected: true, emit, on: vi.fn(), off: vi.fn() } as unknown as GameSocket
        const board = (reconnecting: boolean, paused: boolean) => <GameBoard socket={socket} room="A"
            roomData={{ ...room, paused }} pseudo="Prof" reconnecting={reconnecting} callbackLeaveRoom={vi.fn()} />
        const { rerender } = render(board(false, false))
        fireEvent.click(screen.getByText('Pause'))
        rerender(board(true, false))
        expect(screen.getByText('Pause')).toBeDisabled()
        act(() => vi.advanceTimersByTime(6000))
        rerender(board(false, true))
        expect(screen.getByText('Reprendre')).toBeEnabled()
        expect(emit.mock.calls).toEqual([['pause', 'A', true]])
    } finally {
        vi.useRealTimers()
    }
})

const zeroRound: RoomData = {
    ...secondRound, users: { ...room.users, Alex: { totalScore: 0, lastScore: 0, allScores: [0] } }
}

test('Le vote passe de l’envoi à la réception et reste confirmé même à zéro seconde', () => {
    const { emit, update } = setup()
    const confirm = screen.getByRole('button', { name: 'Confirmer' })
    fireEvent.click(confirm)
    expect(screen.getByRole('button', { name: 'Envoi…' })).toBeDisabled()
    expect(confirm).toHaveAttribute('aria-busy', 'true')
    fireEvent.click(confirm)
    expect(emit).toHaveBeenCalledTimes(1)
    act(() => emit.mock.calls[0][5](true))
    expect(screen.getByRole('button', { name: 'Réponse reçue' })).toBeDisabled()
    expect(confirm).toHaveAttribute('aria-busy', 'false')
    update({ ...room, timer: 0 })
    expect(confirm).toHaveTextContent('Réponse reçue')
    update(zeroRound)
    expect(screen.getByRole('status')).toHaveTextContent('Aucune idée')
    expect(screen.getByRole('status')).toHaveTextContent('0 pt')
    expect(screen.getByRole('button', { name: 'Confirmer' })).toBeEnabled()
})

test('Le refus pendant une pause conserve la valeur et permet de reconfirmer uniquement à la reprise', () => {
    const { emit, update } = setup()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '0.6' } })
    fireEvent.click(screen.getByText('Confirmer'))
    update({ ...room, paused: true })
    act(() => emit.mock.calls[0][5](false))
    const retry = screen.getByRole('button', { name: 'Reconfirmer' })
    expect(retry).toBeDisabled()
    expect(screen.getByRole('slider')).toHaveValue('0.6')
    update(room)
    expect(retry).toBeEnabled()
    fireEvent.click(retry)
    expect(emit).toHaveBeenLastCalledWith('vote', 'A', 1, 0.6, false, expect.any(Function))
    act(() => emit.mock.calls[1][5](true))
    expect(screen.getByText('Réponse reçue')).toBeVisible()
    update(scoredRound)
    expect(screen.getByRole('status')).toHaveTextContent('Tour précédent')
})

test.each([false, true])('Une absence à l’échéance affiche Sans réponse, même après un refus (%s)', refused => {
    const { emit, update } = setup()
    if (refused) {
        fireEvent.click(screen.getByText('Confirmer'))
        act(() => emit.mock.calls[0][5](false))
    }
    update({ ...room, timer: 0 })
    expect(screen.getByText('Temps écoulé')).toBeDisabled()
    expect(screen.queryByText('Reconfirmer')).toBeNull()
    update(zeroRound)
    expect(screen.getByRole('status')).toHaveTextContent('Sans réponse')
    expect(screen.getByRole('status')).toHaveTextContent('0 pt')
})

test('La confirmation et le changement de tour simultanés préservent le choix du centre', () => {
    const { emit, update } = setup()
    fireEvent.click(screen.getByText('Confirmer'))
    act(() => {
        emit.mock.calls[0][5](true)
        update(zeroRound)
    })
    expect(screen.getByRole('status')).toHaveTextContent('Aucune idée')
    expect(emit).toHaveBeenCalledTimes(1)
})

test('Une confirmation perdue est vérifiée en privé sans voter deux fois', () => {
    vi.useFakeTimers()
    try {
        const { emit, update } = setup()
        fireEvent.click(screen.getByText('Confirmer'))
        act(() => vi.advanceTimersByTime(2999))
        expect(emit).toHaveBeenCalledTimes(1)
        act(() => vi.advanceTimersByTime(1))
        expect(emit).toHaveBeenLastCalledWith('voteReceipt', 'A', 1, expect.any(Function))
        act(() => emit.mock.calls[1][3](true))
        expect(screen.getByText('Réponse reçue')).toBeDisabled()
        update(zeroRound)
        expect(screen.getByRole('status')).toHaveTextContent('Aucune idée')
        expect(emit).toHaveBeenCalledTimes(2)
    } finally {
        vi.useRealTimers()
    }
})

test('La correction à zéro vérifie un envoi non confirmé sans verrouiller la nouvelle carte', () => {
    const { emit, update } = setup()
    fireEvent.click(screen.getByText('Confirmer'))
    update(zeroRound)
    expect(emit).toHaveBeenLastCalledWith('voteReceipt', 'A', 1, expect.any(Function))
    act(() => emit.mock.calls[1][3](false))
    expect(screen.getByRole('status')).toHaveTextContent('Sans réponse')
    fireEvent.click(screen.getByText('Confirmer'))
    act(() => emit.mock.calls[0][5](true))
    expect(screen.getByText('Envoi…')).toBeDisabled()
    act(() => emit.mock.calls[2][5](true))
    expect(screen.getByText('Réponse reçue')).toBeDisabled()
})

test('La progression reste réservée au maître et le compteur disparaît sans élève', () => {
    const socket = { connected: true, emit: vi.fn() } as unknown as GameSocket
    const board = (pseudo: string, expected: number, received: number, roundId = 1) => (
        <GameBoard room="A" pseudo={pseudo} socket={socket} roomData={room} callbackLeaveRoom={vi.fn()}
            progress={{ roundId, totalImages: 52, received, expected }} />
    )
    const { rerender } = render(board('Prof', 25, 17))
    expect(screen.getByText('Image 1/52')).toBeVisible()
    expect(screen.getByText('17/25 réponses')).toHaveAttribute('data-complete', 'false')
    rerender(board('Prof', 25, 25))
    expect(screen.getByText('25/25 réponses')).toHaveAttribute('data-complete', 'true')
    rerender(board('Prof', 1, 0))
    expect(screen.getByText('0/1 réponse')).toBeVisible()
    rerender(board('Prof', 0, 0))
    expect(screen.queryByText(/réponse/)).toBeNull()
    expect(screen.getByText('Image 1/52')).toBeVisible()
    rerender(board('Prof', 25, 25, 2))
    expect(screen.queryByText(/Image 2/)).toBeNull()
    rerender(board('Alex', 25, 17))
    expect(screen.queryByText('17/25 réponses')).toBeNull()
    expect(screen.queryByText('Image 1/52')).toBeNull()
})

test('Les 21 graduations indiquent une seule direction et les points en jeu, sans bulle', () => {
    const { emit } = setup()
    const slider = screen.getByRole('slider', { name: 'Prédiction' })
    const button = screen.getByRole('button', { name: 'Confirmer' })
    const control = button.closest('.game-prediction')!
    fireEvent.focus(slider)
    for (let step = -10; step <= 10; step++) {
        fireEvent.change(slider, { target: { value: String(step / 10) } })
        const direction = step < 0 ? 'Refuser' : step > 0 ? 'Accepter' : 'Aucune idée'
        const points = Math.abs(step) * 10
        const description = step ? direction + ', gain ou perte de ' + points + ' points' : 'Aucune idée, 0 point'
        expect(control.querySelectorAll('strong')).toHaveLength(1)
        expect(control.querySelector('strong')).toHaveTextContent(direction)
        expect(control.querySelector('.MuiSlider-valueLabel')).toBeNull()
        expect(slider).toHaveAttribute('aria-valuetext', description)
        expect(button).toHaveAccessibleDescription(description)
        expect(button).toHaveTextContent(points ? '±' + points + ' pts' : '0 pt')
    }
    expect(emit).not.toHaveBeenCalled()
})

test('Le sens de la prédiction est transmis intact et le bouton reprend ses états après confirmation', () => {
    const { emit, update } = setup()
    const slider = screen.getByRole('slider')
    const button = screen.getByRole('button', { name: 'Confirmer' })
    expect(button).toHaveTextContent('0 pt')
    fireEvent.change(slider, { target: { value: '-0.8' } })
    expect(button).toHaveTextContent('±80 pts')
    fireEvent.click(button)
    expect(emit).toHaveBeenCalledWith('vote', 'A', 1, -0.8, false, expect.any(Function))
    expect(button).toHaveTextContent(/^Envoi…$/)
    act(() => emit.mock.calls[0][5](false))
    expect(button).toHaveTextContent(/^Reconfirmer$/)
    expect(slider).toHaveValue('-0.8')
    fireEvent.change(slider, { target: { value: '0.8' } })
    expect(slider).toHaveAttribute('aria-valuetext', 'Accepter, gain ou perte de 80 points')
    fireEvent.click(button)
    expect(emit).toHaveBeenLastCalledWith('vote', 'A', 1, 0.8, false, expect.any(Function))
    act(() => emit.mock.calls[1][5](true))
    expect(button).toHaveTextContent(/^Réponse reçue$/)
    update(secondRound)
    expect(screen.getByRole('button', { name: 'Confirmer' })).toHaveTextContent('0 pt')
    expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', 'Aucune idée, 0 point')
    update({ ...secondRound, timer: 0 })
    expect(screen.getByRole('button', { name: 'Temps écoulé' })).not.toHaveTextContent('pt')
})

test.each(['Accepter', 'Refuser'])('Après %s, seul le bouton neutre est visible, y compris en pause', decision => {
    const { emit, update } = setup('Prof')
    fireEvent.click(screen.getByText(decision))
    expect(screen.queryByText('Modifier mon choix')).toBeNull()
    act(() => emit.mock.calls[0].at(-1)(true))
    expect(screen.queryByRole('button', { name: 'Accepter' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Refuser' })).toBeNull()
    const edit = screen.getByRole('button', { name: 'Modifier mon choix' })
    update({ ...room, paused: true })
    expect(edit).toBeDisabled()
    update(room)
    expect(edit).toBeEnabled()
    fireEvent.click(edit)
    expect(emit).toHaveBeenLastCalledWith('withdrawDecision', 'A', 1, expect.any(Function))
    expect(edit).toBeDisabled()
    fireEvent.click(edit)
    expect(emit).toHaveBeenCalledTimes(2)
    act(() => emit.mock.calls[1].at(-1)(true))
    expect(screen.getByText('Accepter')).toBeEnabled()
    expect(screen.getByText('Refuser')).toBeEnabled()
    update({ ...room, timer: 0 })
    fireEvent.click(screen.getByText('Accepter'))
    expect(emit).toHaveBeenLastCalledWith('vote', 'A', 1, 1, false, expect.any(Function))
})

test('Un double clic ne retire ni ne remplace le choix au même endroit', () => {
    const { emit } = setup('Prof')
    pointerClick('Refuser', 1000)
    act(() => emit.mock.calls[0].at(-1)(true))
    pointerClick('Modifier mon choix', 1150)
    expect(emit).toHaveBeenCalledTimes(1)
    pointerClick('Modifier mon choix', 1300)
    act(() => emit.mock.calls[1].at(-1)(true))
    pointerClick('Accepter', 1450)
    expect(emit).toHaveBeenCalledTimes(2)
    pointerClick('Accepter', 1600)
    expect(emit).toHaveBeenCalledTimes(3)
})

test('Un retrait refusé ne déverrouille pas les choix et un accusé tardif ne touche pas la carte suivante', () => {
    const { emit, update } = setup('Prof')
    fireEvent.click(screen.getByText('Refuser'))
    act(() => emit.mock.calls[0].at(-1)(true))
    fireEvent.click(screen.getByText('Modifier mon choix'))
    act(() => emit.mock.calls[1].at(-1)(false))
    expect(screen.getByText('Modifier mon choix')).toBeEnabled()
    fireEvent.click(screen.getByText('Modifier mon choix'))
    update(secondRound)
    act(() => emit.mock.calls[2].at(-1)(false))
    expect(screen.queryByText('Modifier mon choix')).toBeNull()
    expect(screen.getByText('Accepter')).toBeEnabled()
})

test('Un accusé de retrait perdu est vérifié sans soumettre une deuxième commande', () => {
    vi.useFakeTimers()
    try {
        const { emit } = setup('Prof')
        fireEvent.click(screen.getByText('Accepter'))
        act(() => vi.advanceTimersByTime(3000))
        expect(emit).toHaveBeenLastCalledWith('voteReceipt', 'A', 1, expect.any(Function))
        act(() => emit.mock.calls[1].at(-1)(true))
        fireEvent.click(screen.getByText('Modifier mon choix'))
        act(() => vi.advanceTimersByTime(3000))
        expect(emit).toHaveBeenLastCalledWith('voteReceipt', 'A', 1, expect.any(Function))
        act(() => emit.mock.calls[3].at(-1)(false))
        act(() => emit.mock.calls[0].at(-1)(true))
        expect(screen.getByText('Refuser')).toBeEnabled()
        expect(emit.mock.calls.map(([name]) => name)).toEqual(['vote', 'voteReceipt', 'withdrawDecision', 'voteReceipt'])
    } finally {
        vi.useRealTimers()
    }
})

test('Le second clic d’un retrait arrivé trop tard ne classe pas la nouvelle image', () => {
    const { emit, update } = setup('Prof')
    pointerClick('Accepter', 1000)
    act(() => emit.mock.calls[0].at(-1)(true))
    pointerClick('Modifier mon choix', 1800)
    update(secondRound)
    act(() => emit.mock.calls[1].at(-1)(false))
    pointerClick('Refuser', 1940)
    expect(emit).toHaveBeenCalledTimes(2)
    pointerClick('Refuser', 2100)
    expect(emit).toHaveBeenLastCalledWith('vote', 'A', 2, -1, false, expect.any(Function))
})

test.each(['Alex', 'Prof'])('Les règles du salon se ferment au départ et celles de la pause à la reprise (%s)', pseudo => {
    const { update, emit, leave } = setup(pseudo, { ...room, hasStarted: false, currentImage: null })
    const book = () => screen.getByRole('button', { name: 'Règles du jeu' })
    const rules = () => screen.queryByRole('dialog', { name: 'Règles du jeu' })
    fireEvent.click(book())
    expect(rules()).toHaveTextContent('50 points')
    expect(rules()).toHaveTextContent('Le maître classe les images à l’avance ou pendant la partie.')
    expect(rules()).toHaveTextContent('elle observe la première correction')
    update(room)
    expect(rules()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Règles du jeu' })).toBeNull()
    update({ ...room, paused: true, timer: 7 })
    expect(rules()).toBeNull()
    fireEvent.click(book())
    expect(rules()).toBeVisible()
    update({ ...room, timer: 7 })
    expect(rules()).toBeNull()
    expect(screen.getByRole('timer')).toHaveTextContent('7 s')
    expect(screen.getByText(pseudo === 'Prof' ? 'Accepter' : 'Confirmer')).toBeEnabled()
    update({ ...room, paused: true })
    expect(rules()).toBeNull()
    expect(book()).toBeVisible()
    expect(emit).not.toHaveBeenCalled()
    expect(leave).not.toHaveBeenCalled()
})

test('Les règles ne changent pas la prédiction et ne masquent pas le bilan si le maître ne revient pas', () => {
    const { update, emit } = setup()
    fireEvent.change(screen.getByRole('slider'), { target: { value: '-0.6' } })
    update({ ...room, paused: true, hostAwaySeconds: 120 })
    fireEvent.click(screen.getByText('Règles'))
    update({ ...room, paused: true, hostAwaySeconds: 90 })
    expect(screen.getByRole('dialog', { name: 'Règles du jeu' })).toBeVisible()
    update({ ...room, paused: false, hostAwaySeconds: 0 })
    expect(screen.getByRole('slider')).toHaveValue('-0.6')
    update({ ...room, paused: true })
    fireEvent.click(screen.getByText('Règles'))
    update({ ...room, hasFinished: true, currentImage: null, rule: 'Cartes rouges' })
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.getByRole('dialog')).toHaveTextContent('Cartes rouges')
    expect(screen.queryByText('Règles du jeu')).toBeNull()
    expect(emit).not.toHaveBeenCalled()
})

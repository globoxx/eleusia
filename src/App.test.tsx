import { afterEach, expect, test, vi } from 'vitest'
import { StrictMode } from 'react'
import { EventEmitter } from 'node:events'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { io } from 'socket.io-client'
import App from './App'
import { readSeat, saveSeat } from './seatRecovery'
import type { Admission, GameUpdate, RoomData } from './protocol'

vi.mock('socket.io-client', () => ({ io: vi.fn() }))

afterEach(() => {
  saveSeat()
  vi.useRealTimers()
})

const lobby: RoomData = {
  creator: 'Prof', roundDuration: 10, autoRun: false, hasAI: false,
  hasStarted: false, hasFinished: false, paused: false, timer: 10,
  roundId: 0, currentImage: null, history: [], rule: '',
  users: { Alex: { totalScore: 0, lastScore: null, allScores: [] } }
}

function mount(resume?: () => void) {
  const events = new EventEmitter()
  const socket = Object.assign(events, {
    id: 'connection-1', connected: true,
    connect() { events.emit('connect') },
    disconnect() { events.emit('disconnect') },
    timeout() { return this }
  })
  vi.mocked(io).mockReturnValue(socket as unknown as ReturnType<typeof io>)
  const requestImages = vi.fn()
  socket.on('requestImages', requestImages)
  if (resume) socket.on('resumeRoom', resume)
  const view = render(<StrictMode><App /></StrictMode>)
  return { socket, requestImages, unmount: view.unmount }
}

async function setup() {
  const { socket, unmount } = mount()
  let ack: (err: null, result: Admission) => void
  socket.on('joinRoom', (room, pseudo, callback) => {
    expect([room, pseudo]).toEqual(['702', 'Alex'])
    ack = callback
  })
  fireEvent.change(screen.getByRole('textbox', { name: /Pseudo/ }), { target: { value: ' Alex ' } })
  fireEvent.change(await screen.findByRole('textbox', { name: /Code de la salle/ }), { target: { value: ' 702 ' } })
  const join = screen.getByRole('button', { name: /Rejoindre la salle/ })
  fireEvent.click(join)
  return { socket, join, unmount, reply: (result: Admission) => act(() => ack(null, result)) }
}

test('attend la confirmation, permet une nouvelle tentative et quitte sans rechargement', async () => {
  const { socket, join, unmount, reply } = await setup()
  expect(join).toBeDisabled()
  expect(join).toHaveTextContent('Connexion…')
  expect(join).toHaveAttribute('aria-busy', 'true')
  for (const field of screen.getAllByRole('textbox')) expect(field).toBeDisabled()
  for (const name of ['Créer', 'Rejoindre']) expect(screen.getByRole('button', { name })).toBeDisabled()
  expect(screen.queryByText('Salle 702')).not.toBeInTheDocument()
  reply({ ok: false, error: 'Salle pleine' })
  expect(screen.getByText('Salle pleine')).toBeVisible()
  expect(join).toBeEnabled()
  expect(screen.getByLabelText('Pseudo')).toBeEnabled()
  expect(screen.getByLabelText('Code de la salle')).toBeEnabled()
  expect(screen.getByText('Créer')).toBeEnabled()
  fireEvent.click(join)
  reply({ ok: true, room: lobby })
  expect(screen.getByText('Salle 702')).toBeVisible()
  const left = vi.fn()
  socket.on('leaveRoom', left)
  fireEvent.click(screen.getByRole('button', { name: /Quitter/ }))
  expect(left).toHaveBeenCalledWith('702')
  expect(screen.getByText('Eleusia')).toBeVisible()
  expect(socket.listenerCount('updateRoomData')).toBe(1)
  unmount()
  expect(socket.listenerCount('updateRoomData')).toBe(0)
  expect(socket.listenerCount('gameUpdate')).toBe(0)
  expect(socket.listenerCount('timer')).toBe(0)
})

test('Entrée envoie le code une seule fois et le délai dépassé libère la saisie', () => {
  const { socket } = mount()
  const join = vi.fn()
  const leave = vi.fn()
  socket.on('joinRoom', join)
  socket.on('leaveRoom', leave)
  const code = screen.getByLabelText('Code de la salle')
  fireEvent.change(code, { target: { value: ' CA  09 ' } })
  fireEvent.keyDown(code, { key: 'Enter' })
  fireEvent.change(screen.getByLabelText('Pseudo'), { target: { value: 'Sam' } })
  fireEvent.keyDown(code, { key: 'Enter', repeat: true })
  fireEvent.keyDown(code, { key: 'Enter', isComposing: true })
  expect(join).not.toHaveBeenCalled()
  fireEvent.keyDown(code, { key: 'Enter' })
  fireEvent.keyDown(code, { key: 'Enter' })
  expect(join).toHaveBeenCalledExactlyOnceWith('CA 09', 'Sam', expect.any(Function))
  expect(code).toHaveValue('CA 09')
  expect(code).toBeDisabled()
  act(() => join.mock.calls[0][2](new Error('timeout')))
  expect(leave).toHaveBeenCalledWith('CA 09')
  expect(screen.getByText(/Le serveur ne répond pas/)).toBeVisible()
  expect(code).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Rejoindre la salle' })).toBeEnabled()
})

test.each([false, true])('La création verrouille les réglages puis les conserve après refus (préparée %s)', prepared => {
  const { socket } = mount()
  const create = vi.fn()
  socket.on('createRoom', create)
  fireEvent.click(screen.getByText('Créer'))
  act(() => { socket.emit('updateImages', { cards: ['a.png', 'b.png'] }) })
  for (const [field, value] of [['Pseudo', 'Prof'], ['Code de la salle', '702'], ['Durée du tour', '10'],
    ['Collection d’images', 'cards'], ['Règle d’acceptation', 'Rouge\nou noir']]) {
    fireEvent.change(screen.getByLabelText(field), { target: { value } })
  }
  if (prepared) {
    fireEvent.click(screen.getByLabelText(/Préparer les catégories/))
    fireEvent.click(screen.getByLabelText('a.png'))
    fireEvent.click(screen.getByRole('button', { name: /vers les images acceptées/ }))
  }
  const rule = screen.getByLabelText('Règle d’acceptation')
  fireEvent.keyDown(rule, { key: 'Enter' })
  fireEvent.keyDown(screen.getByLabelText('Code de la salle'), { key: 'Enter' })
  expect(create).not.toHaveBeenCalled()
  const submit = screen.getByRole('button', { name: prepared ? 'Préparer la salle' : 'Créer la salle' })
  fireEvent.click(submit)
  expect(submit).toBeDisabled()
  expect(submit).toHaveTextContent('Création…')
  expect(screen.getByText('Rejoindre')).toBeDisabled()
  for (const role of ['textbox', 'combobox', 'checkbox']) {
    for (const control of screen.getAllByRole(role)) expect(control).toBeDisabled()
  }
  act(() => create.mock.calls[0][1](null, { ok: false, error: 'Code déjà utilisé' }))
  expect(submit).toBeEnabled()
  expect(rule).toHaveValue('Rouge\nou noir')
  expect(rule).toBeEnabled()
  fireEvent.change(screen.getByLabelText('Code de la salle'), { target: { value: '703' } })
  fireEvent.click(submit)
  expect(create.mock.calls[1][0]).toMatchObject({ roomId: '703', acceptedImages: prepared ? ['a.png'] : [] })
})

test('Une coupure libère la saisie, efface l’avis au retour et invalide l’ancien accusé', async () => {
  const { socket, join, reply } = await setup()
  act(() => socket.disconnect())
  expect(screen.getByText('Connexion perdue.')).toBeVisible()
  expect(screen.getByLabelText('Pseudo')).toBeEnabled()
  expect(join).toBeDisabled()
  expect(join).toHaveTextContent('Rejoindre la salle')
  act(() => socket.emit('connect_error'))
  expect(screen.getByText('Impossible de se connecter au serveur.')).toBeVisible()
  socket.id = 'deuxième-connexion'
  act(() => socket.connect())
  expect(screen.queryByText(/Impossible de se connecter/)).toBeNull()
  expect(join).toBeEnabled()
  reply({ ok: true, room: lobby })
  expect(screen.queryByText('Salle 702')).toBeNull()
})

test.each([false, true])('Le pseudo réservé est refusé localement et peut être corrigé (création %s)', async create => {
  const { socket } = mount()
  const enter = vi.fn()
  socket.on(create ? 'createRoom' : 'joinRoom', enter)
  const fill = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } })
  if (create) {
    fireEvent.click(screen.getByText('Créer'))
    act(() => { socket.emit('updateImages', { cards: ['a.png'] }) })
    fill('Durée du tour', '10')
    fill('Collection d’images', 'cards')
    fill('Règle d’acceptation', 'Les cartes rouges')
  }
  fill('Pseudo', ' Eleus-IA ')
  fill('Code de la salle', '09')
  const submit = screen.getByRole('button', { name: create ? 'Créer la salle' : 'Rejoindre la salle' })
  fireEvent.click(submit)
  expect(await screen.findByRole('alert')).toHaveTextContent('Le pseudo « Eleus-IA » est réservé à l’IA.')
  expect(enter).not.toHaveBeenCalled()
  expect(submit).toBeEnabled()
  fill('Pseudo', 'Léa')
  fireEvent.click(submit)
  expect(enter).toHaveBeenCalledOnce()
})

test('le catalogue est demandé une fois par connexion seulement lors de la création', () => {
  const { socket, requestImages } = mount()
  expect(requestImages).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Créer'))
  expect(requestImages).toHaveBeenCalledTimes(1)
  act(() => { socket.emit('updateImages', { cards: ['a.png'] }) })
  fireEvent.click(screen.getByText('Rejoindre'))
  fireEvent.click(screen.getByText('Créer'))
  expect(requestImages).toHaveBeenCalledTimes(1)
  act(() => { socket.disconnect(); socket.connect() })
  expect(requestImages).toHaveBeenCalledTimes(2)
})

test('chaque manche est appliquée une fois, et une correction manquante demande un état complet', async () => {
  const { socket, reply } = await setup()
  reply({ ok: true, room: lobby })
  const first: RoomData = { ...lobby, hasStarted: true, roundId: 1, currentImage: 'one.png' }
  const second: GameUpdate = {
    completed: 1, roundId: 2, currentImage: 'two.png', timer: 10, label: 1,
    scores: { Alex: 50 }, rule: '', paused: false, hasAI: false, hasFinished: false
  }
  const refresh = vi.fn()
  socket.on('requestRoomData', refresh)
  act(() => {
    socket.emit('updateRoomData', first)
    socket.emit('gameUpdate', second)
    socket.emit('gameUpdate', second)
  })
  expect(screen.getByText('50 pts')).toBeVisible()
  expect(screen.getByAltText('Accepté')).toHaveAttribute('src', 'one.png')
  expect(refresh).not.toHaveBeenCalled()
  act(() => {
    socket.emit('gameUpdate', { ...second, completed: 3 })
    socket.emit('gameUpdate', { ...second, completed: 4 })
  })
  expect(refresh).toHaveBeenCalledTimes(1)
  expect(screen.getByText('50 pts')).toBeVisible()
  act(() => {
    socket.emit('updateRoomData', {
      ...first, roundId: 4, currentImage: 'four.png',
      history: ['one.png', 'two.png', 'three.png'].map(image => ({ image, label: 1 })),
      users: { Alex: { totalScore: 90, lastScore: 20, allScores: [50, 20, 20] } }
    })
    socket.emit('gameUpdate', { ...second, completed: 4, roundId: 5, currentImage: 'five.png' })
  })
  expect(screen.getByText('140 pts')).toBeVisible()
  expect(screen.getAllByAltText('Accepté')).toHaveLength(4)
})

test('une déconnexion retire le plateau même si la connexion revient', async () => {
  const { socket, reply } = await setup()
  reply({ ok: true, room: lobby })
  act(() => { socket.disconnect(); socket.connect() })
  expect(screen.getByText(/Connexion perdue/)).toBeVisible()
  expect(screen.queryByText('Salle 702')).not.toBeInTheDocument()
})

test('la fermeture de la salle avant démarrage libère la place de l’élève', async () => {
  const { socket, reply } = await setup()
  reply({ ok: true, room: lobby })
  const left = vi.fn()
  socket.on('leaveRoom', left)
  act(() => { socket.emit('updateRoomData', { ...lobby, hasFinished: true }) })
  expect(left).toHaveBeenCalledWith('702')
  expect(screen.getByText(/Le maître a quitté/)).toBeVisible()
  expect(screen.getByText('Eleusia')).toBeVisible()
})

test('une demande de resynchronisation ne bloque pas la salle suivante', async () => {
  const { socket, reply } = await setup()
  reply({ ok: true, room: lobby })
  const refresh = vi.fn()
  socket.on('requestRoomData', refresh)
  const update: GameUpdate = {
    completed: 1, roundId: 2, currentImage: 'next.png', timer: 10, label: 1,
    scores: { Alex: 50 }, rule: '', paused: false, hasAI: false, hasFinished: false
  }
  act(() => { socket.emit('gameUpdate', update) })
  expect(refresh).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: /Quitter/ }))
  fireEvent.change(screen.getByRole('textbox', { name: /Pseudo/ }), { target: { value: 'Alex' } })
  fireEvent.change(screen.getByRole('textbox', { name: /Code de la salle/ }), { target: { value: '702' } })
  fireEvent.click(screen.getByRole('button', { name: /Rejoindre la salle/ }))
  reply({ ok: true, room: lobby })
  act(() => {
    socket.emit('updateRoomData', { ...lobby, hasStarted: true, roundId: 1, currentImage: 'new.png' })
    socket.emit('gameUpdate', update)
  })
  expect(screen.getByText('50 pts')).toBeVisible()
  expect(screen.getByAltText('Accepté')).toHaveAttribute('src', 'new.png')
  expect(refresh).toHaveBeenCalledTimes(1)
})

test('Un saut de tour conserve les points et écarte une mise à jour tardive du tour passé', async () => {
  const { socket, reply } = await setup()
  reply({ ok: true, room: lobby })
  const initial: RoomData = {
    ...lobby, hasStarted: true, roundId: 2, currentImage: 'absente.png',
    history: [{ image: 'first.png', label: 1 }],
    users: { Alex: { totalScore: 50, lastScore: 50, allScores: [50] } }
  }
  const skipped: GameUpdate = {
    completed: 1, roundId: 3, currentImage: 'new.png', timer: 10, label: 1,
    scores: { Alex: null }, rule: '', paused: false, hasAI: false, hasFinished: false
  }
  const refresh = vi.fn()
  socket.on('requestRoomData', refresh)
  act(() => { socket.emit('updateRoomData', initial) })
  act(() => {
    socket.emit('gameUpdate', skipped)
    socket.emit('gameUpdate', { ...skipped, roundId: 2, currentImage: 'absente.png' })
    socket.emit('timer', 2, 0)
  })
  expect(screen.getByAltText('À classer')).toHaveAttribute('src', 'new.png')
  expect(screen.getByText('50 pts')).toBeVisible()
  expect(screen.getByText('—')).toBeVisible()
  expect(screen.getByRole('timer')).toHaveTextContent('10 s')
  expect(screen.queryByText('Tour précédent')).toBeNull()
  expect(refresh).not.toHaveBeenCalled()
  act(() => { socket.emit('gameUpdate', { ...skipped, completed: 2, roundId: 5, scores: { Alex: 10 } }) })
  expect(refresh).toHaveBeenCalledTimes(1)
  expect(screen.getAllByAltText('Accepté')).toHaveLength(1)
})

const ticket = { room: '702', pseudo: 'Alex', token: 'test-personnel' }

test('Le ticket relu utilise le code et le pseudo normalisés sans toucher au jeton de reprise', () => {
  saveSeat({ room: '  00A  09 ', pseudo: 'Le\u0301a  M.', token: 'Ab  c', host: true })
  expect(readSeat()?.ticket).toEqual({ room: '00A 09', pseudo: 'Léa M.', token: 'Ab  c', host: true })
})

const playing: RoomData = {
  ...lobby, hasStarted: true, currentImage: 'two.png', roundId: 2,
  history: [{ image: 'one.png', label: 1 }],
  users: { Alex: { totalScore: 100, lastScore: 100, allScores: [100] } }
}

async function startedStudent() {
  const view = await setup()
  view.reply({ ok: true, room: lobby, token: ticket.token })
  expect(readSeat()).toBeNull()
  act(() => { view.socket.emit('updateRoomData', playing) })
  expect(readSeat()?.ticket).toEqual(ticket)
  const image = screen.getByAltText('À classer')
  Object.defineProperty(image, 'naturalWidth', { value: 100 })
  fireEvent.load(image)
  return view
}

test('Une coupure conserve le plateau, puis reprend le vote confirmé sur le même tour', async () => {
  const { socket } = await startedStudent()
  const resume = vi.fn()
  socket.on('resumeRoom', resume)
  act(() => socket.disconnect())
  expect(screen.getByRole('status')).toHaveTextContent('Reconnexion…')
  expect(screen.getByText('100 pts')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Confirmer' })).toBeDisabled()
  expect(screen.queryByRole('timer')).toBeNull()
  socket.id = 'second'
  act(() => socket.connect())
  expect(resume).toHaveBeenCalledWith(ticket, expect.any(Function))
  expect(screen.getByRole('slider')).toBeDisabled()
  act(() => resume.mock.calls[0][1](null, { ok: true, room: { ...playing, timer: 6 }, vote: 0 }))
  expect(screen.queryByText('Reconnexion…')).toBeNull()
  expect(screen.getByRole('timer')).toHaveTextContent('6 s')
  expect(screen.getByRole('slider')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Réponse reçue' })).toBeDisabled()
  expect(screen.queryByText('Tour précédent')).toBeNull()
  act(() => {
    socket.emit('gameUpdate', { completed: 2, roundId: 3, currentImage: 'three.png', timer: 10,
      paused: false, hasAI: false, hasFinished: false, label: 1, rule: '', scores: { Alex: 0 } })
  })
  const image = screen.getByAltText('À classer')
  Object.defineProperty(image, 'naturalWidth', { value: 200 })
  fireEvent.load(image)
  expect(screen.getByRole('slider')).toBeEnabled()
  expect(screen.getByRole('status')).toHaveTextContent('Aucune idée')
  fireEvent.click(screen.getByText('Quitter'))
  expect(readSeat()).toBeNull()
})

test('Une actualisation reprend automatiquement la place du même onglet et restaure le curseur', async () => {
  const { unmount } = await startedStudent()
  unmount()
  const resume = vi.fn()
  mount(resume)
  expect(resume).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('status')).toHaveTextContent('Reconnexion…')
  act(() => resume.mock.calls[0][1](null, { ok: true, room: playing, vote: -0.7 }))
  expect(screen.getByText('Salle 702')).toBeVisible()
  expect(screen.getByRole('slider')).toHaveValue('-0.7')
  expect(screen.queryByText('Tour précédent')).toBeNull()
})

test('Sans accusé avant la coupure, la réponse du serveur fait foi et le vote peut être soumis', async () => {
  const { socket } = await startedStudent()
  fireEvent.click(screen.getByText('Confirmer'))
  expect(screen.getByRole('slider')).toBeDisabled()
  const resume = vi.fn()
  socket.on('resumeRoom', resume)
  act(() => socket.disconnect())
  socket.id = 'second'
  act(() => socket.connect())
  act(() => resume.mock.calls[0][1](null, { ok: true, room: playing, vote: null }))
  expect(screen.getByRole('slider')).toBeEnabled()
})

test('Une reconnexion interrompue ne prolonge pas la fenêtre de 120 secondes', () => {
  vi.useFakeTimers()
  saveSeat(ticket)
  const resume = vi.fn()
  const { socket } = mount(resume)
  act(() => resume.mock.calls[0][1](null, { ok: false, busy: true }))
  act(() => vi.advanceTimersByTime(1000))
  expect(resume).toHaveBeenCalledTimes(2)
  act(() => socket.disconnect())
  act(() => vi.advanceTimersByTime(118999))
  expect(screen.getByText('Reconnexion…')).toBeVisible()
  act(() => vi.advanceTimersByTime(1))
  expect(screen.queryByText('Reconnexion…')).toBeNull()
  expect(screen.getByText('Impossible de reprendre la partie.')).toBeVisible()
  expect(readSeat()).toBeNull()
  act(() => resume.mock.calls[1][1](null, { ok: true, room: playing, vote: null }))
  expect(screen.queryByText('Salle 702')).toBeNull()
})

test('Quitter pendant la coupure annule toute reprise', async () => {
  const { socket } = await startedStudent()
  const resume = vi.fn()
  const leave = vi.fn()
  socket.on('resumeRoom', resume)
  socket.on('leaveRoom', leave)
  act(() => socket.disconnect())
  fireEvent.click(screen.getByText('Quitter'))
  act(() => socket.connect())
  expect(leave).toHaveBeenCalledWith('702', ticket)
  expect(resume).not.toHaveBeenCalled()
  expect(readSeat()).toBeNull()
})

test('La fin de partie pendant la coupure restaure le classement et efface la reprise', () => {
  saveSeat(ticket)
  const resume = vi.fn()
  mount(resume)
  const end = { ...playing, currentImage: null, hasFinished: true, rule: 'Rouge' }
  act(() => resume.mock.calls[0][1](null, { ok: true, room: end, vote: null }))
  expect(screen.getByRole('table', { name: 'Classement final' })).toHaveTextContent('100 pts')
  expect(readSeat()).toBeNull()
})

test('Les élèves voient le délai de retour du maître, puis la pause avec le temps du tour intact', async () => {
  const { socket } = await startedStudent()
  const pause: GameUpdate = {
    roundId: 2, timer: 6, currentImage: 'two.png', completed: 1, hasAI: false, hostAwaySeconds: 120,
    label: 1, scores: { Alex: 100 }, paused: true, hasFinished: false, rule: ''
  }
  act(() => { socket.emit('gameUpdate', pause) })
  expect(screen.getByRole('timer')).toHaveTextContent('Maître déconnecté · Bilan dans 2:00')
  expect(screen.getByText('Confirmer')).toBeDisabled()
  act(() => { socket.emit('hostTimer', 2, 65) })
  expect(screen.getByRole('timer')).toHaveTextContent('1:05')
  act(() => {
    socket.emit('gameUpdate', { ...pause, hostAwaySeconds: 0 })
    socket.emit('hostTimer', 2, 64)
  })
  expect(screen.getByRole('timer')).toHaveTextContent('6 s')
  expect(screen.getByText('Partie en pause')).toBeVisible()
  expect(screen.getByText('Confirmer')).toBeDisabled()
  act(() => { socket.emit('gameUpdate', { ...pause, hostAwaySeconds: 0, paused: false }) })
  expect(screen.getByText('Confirmer')).toBeEnabled()
})

test('La place du maître est mémorisée au démarrage, avec retour en pause et décision verrouillée', () => {
  const { socket } = mount()
  const host = { room: '702', pseudo: 'Prof', token: 'test-maitre', host: true }
  const users = { ...lobby.users, Prof: lobby.users.Alex }
  socket.on('createRoom', (_, ack) => ack(null, { ok: true, room: { ...lobby, users }, token: host.token }))
  fireEvent.click(screen.getByText('Créer'))
  act(() => { socket.emit('updateImages', { cards: ['one.png', 'two.png'] }) })
  for (const [field, value] of [['Pseudo', 'Prof'], ['Code de la salle', '702'], ['Durée du tour', '10'],
    ['Collection d’images', 'cards'], ['Règle d’acceptation', 'Rouge']]) {
    fireEvent.change(screen.getByLabelText(field), { target: { value } })
  }
  fireEvent.click(screen.getByRole('button', { name: 'Créer la salle' }))
  const progress = { roundId: 0, totalImages: 2, received: 0, expected: 1 }
  act(() => { socket.emit('hostProgress', progress) })
  expect(screen.getByText('2 images · 10 s par image · Correction manuelle')).toBeVisible()
  expect(screen.getByText(/Les inscriptions ferment au démarrage/)).toBeVisible()
  expect(readSeat()).toBeNull()
  act(() => {
    socket.emit('updateRoomData', { ...playing, users })
    socket.emit('hostProgress', { ...progress, roundId: 2, received: 1 })
    socket.emit('hostProgress', { ...progress, roundId: 1 })
  })
  expect(screen.getByText('Image 2/2')).toBeVisible()
  expect(screen.getByText('1/1 réponse')).toBeVisible()
  expect(readSeat()?.ticket).toEqual(host)
  const resume = vi.fn()
  socket.on('resumeRoom', resume)
  const command = vi.fn()
  socket.on('pause', command)
  act(() => socket.disconnect())
  expect(screen.getByText('Pause')).toBeDisabled()
  expect(screen.getByText('Terminer la partie')).toBeDisabled()
  socket.id = 'nouvelle-connexion'
  act(() => socket.connect())
  expect(resume).toHaveBeenCalledWith(host, expect.any(Function))
  act(() => resume.mock.calls[0][1](null, { ok: true, room: { ...playing, users, paused: true }, vote: -1 }))
  expect(screen.getByText('Reprendre')).toBeEnabled()
  expect(screen.getByText('Modifier mon choix')).toBeDisabled()
  expect(screen.queryByText('Refuser')).toBeNull()
  expect(command).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Reprendre'))
  expect(command).toHaveBeenCalledWith('702', false)
  act(() => { socket.emit('updateRoomData', { ...playing, users, hasFinished: true, currentImage: null }) })
  expect(readSeat()).toBeNull()
})

import { expect, test, vi } from 'vitest'
import { StrictMode } from 'react'
import { EventEmitter } from 'node:events'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { io } from 'socket.io-client'
import App from './App'
import type { Admission, GameUpdate, RoomData } from './protocol'

vi.mock('socket.io-client', () => ({ io: vi.fn() }))

const lobby: RoomData = {
  creator: 'Prof', roundDuration: 10, autoRun: false, hasAI: false,
  hasStarted: false, hasFinished: false, paused: false, timer: 10,
  roundId: 0, currentImage: null, history: [], rule: '',
  users: { Alex: { totalScore: 0, lastScore: null, allScores: [] } }
}

function mount() {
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
  expect(screen.queryByText('Salle 702')).not.toBeInTheDocument()
  reply({ ok: false, error: 'Salle pleine' })
  expect(screen.getByText('Salle pleine')).toBeVisible()
  expect(join).toBeEnabled()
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

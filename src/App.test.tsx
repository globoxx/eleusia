import React from 'react'
import { EventEmitter } from 'events'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { io } from 'socket.io-client'
import App from './App'
import type { Admission, RoomData } from './protocol'

jest.mock('socket.io-client', () => ({ io: jest.fn() }))
jest.mock('./components/AIModel', () => ({}))

const lobby: RoomData = {
  creator: 'Prof', roundDuration: 10, autoRun: false, hasAI: false,
  hasStarted: false, hasFinished: false, paused: false, timer: 10,
  roundId: 0, currentImage: null, history: [], rule: '',
  users: { Alex: { totalScore: 0, lastScore: null, allScores: [] } }
}

async function setup() {
  const events = new EventEmitter()
  const socket = Object.assign(events, {
    id: 'connection-1', connected: true,
    connect() { events.emit('connect') },
    disconnect() { events.emit('disconnect') },
    timeout() { return this }
  })
  let ack: (err: null, result: Admission) => void
  socket.on('joinRoom', (room, pseudo, callback) => {
    expect([room, pseudo]).toEqual(['702', 'Alex'])
    ack = callback
  })
  jest.mocked(io).mockReturnValue(socket as unknown as ReturnType<typeof io>)
  const view = render(<React.StrictMode><App /></React.StrictMode>)
  fireEvent.change(screen.getByRole('textbox', { name: /Pseudo/ }), { target: { value: ' Alex ' } })
  fireEvent.click(screen.getByRole('button', { name: /Rejoindre une room/ }))
  fireEvent.change(await screen.findByRole('textbox', { name: /Room code/ }), { target: { value: ' 702 ' } })
  const join = screen.getByRole('button', { name: /Rejoindre la room/ })
  fireEvent.click(join)
  return { socket, join, unmount: view.unmount, reply: (result: Admission) => act(() => ack(null, result)) }
}

test('attend la confirmation, permet une nouvelle tentative et quitte sans rechargement', async () => {
  const { socket, join, unmount, reply } = await setup()
  expect(join).toBeDisabled()
  expect(screen.queryByText('Room 702')).not.toBeInTheDocument()
  reply({ ok: false, error: 'Salle pleine' })
  expect(screen.getByText('Salle pleine')).toBeVisible()
  expect(join).toBeEnabled()
  fireEvent.click(join)
  reply({ ok: true, room: lobby })
  expect(screen.getByText('Room 702')).toBeVisible()
  const left = jest.fn()
  socket.on('leaveRoom', left)
  fireEvent.click(screen.getByRole('button', { name: /Quitter/ }))
  expect(left).toHaveBeenCalledWith('702')
  expect(screen.getByText('ELEUS-IA')).toBeVisible()
  expect(socket.listenerCount('updateRoomData')).toBe(1)
  unmount()
  expect(socket.listenerCount('updateRoomData')).toBe(0)
  expect(socket.listenerCount('timer')).toBe(0)
})

test('une déconnexion retire le plateau même si la connexion revient', async () => {
  const { socket, reply } = await setup()
  reply({ ok: true, room: lobby })
  act(() => { socket.disconnect(); socket.connect() })
  expect(screen.getByText(/Connexion perdue/)).toBeVisible()
  expect(screen.queryByText('Room 702')).not.toBeInTheDocument()
})

test('la fermeture de la salle avant démarrage libère la place de l’élève', async () => {
  const { socket, reply } = await setup()
  reply({ ok: true, room: lobby })
  const left = jest.fn()
  socket.on('leaveRoom', left)
  act(() => { socket.emit('updateRoomData', { ...lobby, hasFinished: true }) })
  expect(left).toHaveBeenCalledWith('702')
  expect(screen.getByText(/Le maître a quitté/)).toBeVisible()
  expect(screen.getByText('ELEUS-IA')).toBeVisible()
})

import type { Socket } from 'socket.io-client'

export type ImageSets = Record<string, string[]>

export interface User {
  totalScore: number
  lastScore: number | null
  allScores: number[]
}

export type Users = Record<string, User>

export interface RoomData {
  creator: string
  roundDuration: number
  autoRun: boolean
  hasAI: boolean
  hasStarted: boolean
  hasFinished: boolean
  paused: boolean
  timer: number
  roundId: number
  currentImage: string | null
  history: { image: string, label: 1 | -1 }[]
  rule: string
  users: Users
}

// After the start snapshot, a transition adds at most one correction. The
// score keys are also the current roster, including the host (score null).
export type GameUpdate = Pick<RoomData, 'roundId' | 'currentImage' | 'timer' | 'paused' |
  'hasAI' | 'hasFinished' | 'rule'> & {
  completed: number
  label: 1 | -1 | null
  scores: Record<string, number | null>
}

export function applyGameUpdate(room: RoomData, update: GameUpdate): RoomData {
  const { completed, scores, label, ...state } = update
  const previous = room.history.length
  if (!room.hasStarted || room.hasFinished || completed < previous || completed > previous + 1) return room

  // A pause or departure may also end a round. Only append scores once.
  const scored = completed > previous
  let history = room.history
  if (scored) {
    if (!room.currentImage || label === null) return room
    history = [...history, { image: room.currentImage, label }]
  }

  let users = room.users
  if (scored || Object.keys(scores).length !== Object.keys(users).length) {
    users = Object.fromEntries(Object.entries(scores).map(([name, points]) => {
      const user = room.users[name]
      if (!scored || points === null) return [name, user]
      return [name, {
        totalScore: user.totalScore + points,
        lastScore: points,
        allScores: [...user.allScores, points]
      }]
    }))
  }
  return { ...room, ...state, history, users }
}

export interface CreateRoom {
  roomId: string
  pseudo: string
  roundDuration: number
  imageSet: string
  rule: string
  autoRun: boolean
  hasAI: boolean
  sizeLimit: number
  acceptedImages: string[]
}

export type Admission = { ok: true, room: RoomData } | { ok: false, error: string }
export type Admit = (result: Admission) => void

export interface ClientEvents {
  requestImages: () => void
  requestRoomData: () => void
  createRoom: (options: CreateRoom, ack: Admit) => void
  joinRoom: (roomId: string, pseudo: string, ack: Admit) => void
  leaveRoom: (roomId: string) => void
  startGame: (roomId: string) => void
  vote: (roomId: string, roundId: number, value: number, ai: boolean, ack: (accepted: boolean) => void) => void
  pause: (roomId: string) => void
  endGame: (roomId: string) => void
}

export interface ServerEvents {
  updateImages: (sets: ImageSets) => void
  updateRoomData: (room: RoomData) => void
  gameUpdate: (update: GameUpdate) => void
  timer: (roundId: number, seconds: number) => void
}

export type GameSocket = Socket<ServerEvents, ClientEvents>

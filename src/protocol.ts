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
  timer: (roundId: number, seconds: number) => void
}

export type GameSocket = Socket<ServerEvents, ClientEvents>

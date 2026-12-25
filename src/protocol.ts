import type { Socket } from 'socket.io-client'

export type ImageSets = Record<string, string[]>
export const AI = 'Eleus-IA'
export const resumeWindowMs = 120_000
export const maxPseudoLength = 15

// Room codes and player names must round-trip through the text displayed in
// the lobby. Keep case, accents and leading zeroes significant.
export function normalizeIdentity(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ').normalize('NFC') : ''
}

// Only human admissions go through this check, after identity normalization.
export function pseudoError(pseudo: string): string | undefined {
  if (pseudo === AI) return `Le pseudo « ${AI} » est réservé à l’IA.`
  if (!pseudo || pseudo.length > maxPseudoLength) return `Choisissez un pseudo de 1 à ${maxPseudoLength} caractères.`
}

export interface User {
  totalScore: number
  lastScore: number | null
  // A missing AI prediction is a gap on the chart, even though it earns zero.
  allScores: (number | null)[]
}

export type Users = Record<string, User>

// Sent only to the host, separately from the shared roster and scores.
export type HostProgress = {
  roundId: number
  totalImages: number
  received: number
  expected: number
}

export interface RoomData {
  creator: string
  roundDuration: number
  autoRun: boolean
  hasAI: boolean
  hasStarted: boolean
  hasFinished: boolean
  paused: boolean
  hostAwaySeconds?: number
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
  'hasAI' | 'hasFinished' | 'rule' | 'hostAwaySeconds'> & {
  completed: number
  label: 1 | -1 | null
  scores: Record<string, number | null>
  aiMissed?: boolean
}

export function applyGameUpdate(room: RoomData, update: GameUpdate): RoomData {
  const { completed, scores, label, aiMissed, ...state } = update
  const previous = room.history.length
  if (!room.hasStarted || room.hasFinished || state.roundId < room.roundId ||
      completed < previous || completed > previous + 1) return room

  // A pause or departure may also end a round. Only append scores once.
  const scored = completed > previous
  let history = room.history
  if (scored) {
    if (!room.currentImage || label === null) return room
    history = [...history, { image: room.currentImage, label }]
  }

  let users = room.users
  // Skipping advances the image without adding a score, including on the last image.
  if (scored || state.roundId !== room.roundId || state.hasFinished || Object.keys(scores).length !== Object.keys(users).length) {
    users = Object.fromEntries(Object.entries(scores).map(([name, points]) => {
      const user = room.users[name]
      if (!scored || points === null) return [name, points === user.lastScore ? user : { ...user, lastScore: points }]
      return [name, {
        totalScore: user.totalScore + points,
        lastScore: points,
        allScores: [...user.allScores, state.hasAI && name === AI && aiMissed ? null : points]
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

export type Admission = { ok: true, room: RoomData, token?: string } | { ok: false, error: string }
export type Admit = (result: Admission) => void
export type SeatTicket = { room: string, pseudo: string, token: string, host?: boolean }
export type ResumeResult = { ok: true, room: RoomData, vote: number | null, aiVoted?: boolean } | { ok: false, busy?: boolean }

export interface ClientEvents {
  requestImages: () => void
  requestRoomData: () => void
  createRoom: (options: CreateRoom, ack: Admit) => void
  joinRoom: (roomId: string, pseudo: string, ack: Admit) => void
  resumeRoom: (ticket: SeatTicket, ack: (result: ResumeResult) => void) => void
  leaveRoom: (roomId: string, ticket?: SeatTicket) => void
  startGame: (roomId: string) => void
  aiComputing: (roomId: string, roundId: number, computing: boolean) => void
  vote: (roomId: string, roundId: number, value: number, ai: boolean, ack: (accepted: boolean) => void) => void
  voteReceipt: (roomId: string, roundId: number, ack: (received: boolean) => void) => void
  withdrawDecision: (roomId: string, roundId: number, ack: (withdrawn: boolean) => void) => void
  pause: (roomId: string, paused: boolean) => void
  endGame: (roomId: string) => void
  skipRound: (roomId: string, roundId: number, ack: (accepted: boolean) => void) => void
}

export interface ServerEvents {
  hostProgress: (progress: HostProgress) => void
  updateImages: (sets: ImageSets) => void
  updateRoomData: (room: RoomData) => void
  gameUpdate: (update: GameUpdate) => void
  timer: (roundId: number, seconds: number) => void
  hostTimer: (roundId: number, seconds: number) => void
}

export type GameSocket = Socket<ServerEvents, ClientEvents>

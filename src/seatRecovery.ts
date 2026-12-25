import { normalizeIdentity, resumeWindowMs, type SeatTicket } from './protocol'

const key = 'eleusia.seat'
export type Recovery = { ticket: SeatTicket, until: number }
export type RestoredRound = { roundId: number, vote: number | null, completed: number, connection: string, aiVoted?: boolean }

// Only the private seat identity is persisted in this tab. The server always
// decides whether the seat is still reserved and supplies the scores and vote.
export function saveSeat(ticket?: SeatTicket, until?: number) {
  try {
    if (ticket) sessionStorage.setItem(key, JSON.stringify({ ticket, until }))
    else sessionStorage.removeItem(key)
  } catch {
    // With storage disabled a live page can still recover from a network loss.
  }
}

export function readSeat(): Recovery | null {
  try {
    const value = sessionStorage.getItem(key)
    if (!value) return null
    const { ticket, until } = JSON.parse(value)
    if (typeof ticket?.token === 'string' && typeof ticket.room === 'string' && typeof ticket.pseudo === 'string') {
      ticket.room = normalizeIdentity(ticket.room)
      ticket.pseudo = normalizeIdentity(ticket.pseudo)
      return { ticket, until: Number.isFinite(until) ? until : Date.now() + resumeWindowMs }
    }
  } catch {
    // Ignore invalid or inaccessible tab storage.
  }
  saveSeat()
  return null
}

import { useCallback, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { applyGameUpdate, pseudoError, resumeWindowMs } from './protocol'
import type { Admission, CreateRoom, GameSocket, GameUpdate, HostProgress, ImageSets, RoomData, SeatTicket } from './protocol'
import { readSeat, saveSeat, type Recovery, type RestoredRound } from './seatRecovery'

type Session = {
  room: string, pseudo: string, data: RoomData
  restored?: RestoredRound
  progress?: HostProgress
}
type Membership = {
  room: string, completed: number | null, roundId: number, awaitingSnapshot: boolean, ticket?: SeatTicket
}

const admissionTimeout = 10_000
const connectionFailed = 'Impossible de se connecter au serveur.'
const connectionLost = 'Connexion perdue.'

export default function useGameSession() {
  const [socket] = useState<GameSocket>(() => io({ autoConnect: false }))
  const [session, setSession] = useState<Session | null>(null)
  const [images, setImages] = useState<ImageSets>({})
  const [connection, setConnection] = useState<string>()
  const connected = !!connection
  const [recovery, setRecovery] = useState(readSeat)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const requestedImages = useRef(false)
  // Socket events may arrive in a single React render. Keep the cursor bound
  // to this membership so a missed update cannot affect the next room.
  const membership = useRef<Membership | null>(null)
  const recovering = useRef<Recovery | null>(recovery)

  const stopRecovery = useCallback(() => {
    recovering.current = null
    setRecovery(null)
    saveSeat()
  }, [])

  const requestImages = useCallback(() => {
    if (!socket.connected || requestedImages.current) return
    requestedImages.current = true
    socket.emit('requestImages')
  }, [socket])

  const leave = useCallback(() => {
    if (membership.current && socket.connected) socket.emit('leaveRoom', membership.current.room)
    const ticket = recovering.current?.ticket
    if (ticket) socket.emit('leaveRoom', ticket.room, ticket)
    stopRecovery()
    membership.current = null
    setSession(null)
    setMessage('')
  }, [socket, stopRecovery])

  useEffect(() => {
    if (!recovery) return
    const { ticket, until } = recovery
    const { room, pseudo } = ticket
    let retry: number | undefined
    let active = true
    function fail() {
      if (!active || recovering.current !== recovery) return
      // Only release this socket's seat if the server bound it but the ack was lost.
      // Never send a ticket that could cancel another tab's reservation here.
      if (socket.connected) socket.emit('leaveRoom', room)
      stopRecovery()
      setSession(null)
      setMessage('Impossible de reprendre la partie.')
    }
    function resume() {
      if (!active || !connection || !socket.connected || socket.id !== connection || recovering.current !== recovery) return
      socket.timeout(admissionTimeout).emit('resumeRoom', ticket, (error, result) => {
        if (!active || !socket.connected || socket.id !== connection || recovering.current !== recovery) return
        // A reload may reconnect before the old transport's disconnect is detected.
        if (error || (!result.ok && result.busy)) {
          retry = window.setTimeout(resume, 1000)
          return
        }
        if (!result.ok) return fail()
        const data = result.room
        const completed = data.history.length
        const roundId = data.roundId
        membership.current = { room, completed, roundId, awaitingSnapshot: false, ticket: data.hasFinished ? undefined : ticket }
        stopRecovery()
        if (!data.hasFinished) saveSeat(ticket)
        setSession({ room, pseudo, data, restored: { roundId, completed, vote: result.vote, connection, aiVoted: result.aiVoted } })
        setMessage('')
      })
    }
    const remaining = until - Date.now()
    if (remaining <= 0) return fail()
    const deadline = window.setTimeout(fail, remaining)
    if (connection) resume()
    return () => {
      active = false
      window.clearTimeout(retry)
      window.clearTimeout(deadline)
    }
  }, [connection, recovery, socket, stopRecovery])

  useEffect(() => {
    const onConnect = () => {
      setConnection(socket.id)
      // Clear only transient network warnings, not a refusal or a lost seat.
      setMessage(previous => previous === connectionFailed || previous === connectionLost ? '' : previous)
    }
    const onError = () => {
      if (!recovering.current) setMessage(connectionFailed)
    }
    const onDisconnect = () => {
      setConnection(undefined)
      setPending(false)
      requestedImages.current = false
      setImages({})
      const current = membership.current
      membership.current = null
      if (recovering.current) return
      if (current?.ticket && current.completed !== null) {
        const next = { ticket: current.ticket, until: Date.now() + resumeWindowMs }
        saveSeat(next.ticket, next.until)
        recovering.current = next
        setRecovery(next)
        setMessage('')
        return
      }
      setMessage(current ? 'Connexion perdue. Vous avez quitté la salle.' : connectionLost)
      setSession(null)
    }
    const onRoom = (data: RoomData) => {
      const current = membership.current
      if (!current) return
      if (data.hasFinished && !data.hasStarted) {
        leave()
        setMessage('Le maître a quitté la salle avant le démarrage.')
        return
      }
      current.completed = data.hasStarted ? data.history.length : null
      current.roundId = data.roundId
      current.awaitingSnapshot = false
      if (current.ticket && data.hasStarted) {
        if (data.hasFinished) current.ticket = undefined
        saveSeat(current.ticket)
      }
      setSession(previous => previous && { ...previous, data })
    }
    const onGameUpdate = (update: GameUpdate) => {
      const current = membership.current
      if (!current || current.awaitingSnapshot) return
      // A missed skip leaves the correction count unchanged. Never attach the
      // next score to the missing image. A final update keeps its round id.
      if (current.completed === null || update.completed > current.completed + 1 ||
          update.roundId > current.roundId + (update.hasFinished ? 0 : 1)) {
        current.awaitingSnapshot = true
        socket.emit('requestRoomData')
        return
      }
      if (update.completed < current.completed || update.roundId < current.roundId) return
      current.completed = update.completed
      current.roundId = update.roundId
      if (update.hasFinished && current.ticket) {
        current.ticket = undefined
        saveSeat()
      }
      setSession(previous => previous && { ...previous, data: applyGameUpdate(previous.data, update) })
    }
    const onProgress = (progress: HostProgress) => {
      setSession(previous => {
        if (!previous || previous.pseudo !== previous.data.creator || previous.data.hasFinished ||
            previous.data.roundId !== progress.roundId) return previous
        return { ...previous, progress }
      })
    }
    const onTimer = (roundId: number, timer: number) => {
      setSession(previous => {
        if (!previous || previous.data.roundId !== roundId ||
            previous.data.hasFinished || previous.data.paused) return previous
        return { ...previous, data: { ...previous.data, timer } }
      })
    }
    const onHostTimer = (roundId: number, hostAwaySeconds: number) => {
      setSession(previous => {
        if (!previous || previous.data.roundId !== roundId || !previous.data.hostAwaySeconds) return previous
        return { ...previous, data: { ...previous.data, hostAwaySeconds } }
      })
    }
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('connect_error', onError)
    socket.on('updateImages', setImages)
    socket.on('updateRoomData', onRoom)
    socket.on('gameUpdate', onGameUpdate)
    socket.on('hostProgress', onProgress)
    socket.on('timer', onTimer)
    socket.on('hostTimer', onHostTimer)
    socket.connect()
    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('connect_error', onError)
      socket.off('updateImages', setImages)
      socket.off('updateRoomData', onRoom)
      socket.off('gameUpdate', onGameUpdate)
      socket.off('hostProgress', onProgress)
      socket.off('timer', onTimer)
      socket.off('hostTimer', onHostTimer)
      socket.disconnect()
    }
  }, [socket, leave])

  const enter = (room: string, pseudo: string, options?: CreateRoom) => {
    if (pending || recovering.current || !socket.connected) return
    const error = pseudoError(pseudo)
    if (error) return setMessage(error)
    setPending(true)
    setMessage('')
    const connection = socket.id
    const admitted = (err: Error | null, result: Admission) => {
      if (!socket.connected || connection !== socket.id) return
      setPending(false)
      if (err) {
        // A lost acknowledgement may still have created a membership.
        socket.emit('leaveRoom', room)
        setMessage('Le serveur ne répond pas. Veuillez réessayer.')
      } else if (!result.ok) {
        setMessage(result.error)
      } else {
        const ticket = result.token ? { room, pseudo, token: result.token, ...(options && { host: true }) } : undefined
        membership.current = { room, ticket, completed: null, roundId: 0, awaitingSnapshot: false }
        setSession({ room, pseudo, data: result.room })
      }
    }
    if (options) socket.timeout(admissionTimeout).emit('createRoom', options, admitted)
    else socket.timeout(admissionTimeout).emit('joinRoom', room, pseudo, admitted)
  }

  return {
    socket, session, images, requestImages, enter, leave,
    reconnecting: !!recovery, recoveringHost: recovery?.ticket.host,
    pending, disabled: !connected || !!recovery, message, dismiss: () => setMessage('')
  }
}

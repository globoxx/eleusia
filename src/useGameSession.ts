import { useCallback, useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { applyGameUpdate } from './protocol'
import type { Admission, CreateRoom, GameSocket, GameUpdate, ImageSets, RoomData } from './protocol'

type Session = { room: string, pseudo: string, data: RoomData }
type Membership = { room: string, completed: number | null, awaitingSnapshot: boolean }

const admissionTimeout = 10_000

export default function useGameSession() {
  const [socket] = useState<GameSocket>(() => io({ autoConnect: false }))
  const [session, setSession] = useState<Session | null>(null)
  const [images, setImages] = useState<ImageSets>({})
  const [connected, setConnected] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const requestedImages = useRef(false)
  // Socket events may arrive in a single React render. Keep the cursor bound
  // to this membership so a missed update cannot affect the next room.
  const membership = useRef<Membership | null>(null)

  const requestImages = useCallback(() => {
    if (!socket.connected || requestedImages.current) return
    requestedImages.current = true
    socket.emit('requestImages')
  }, [socket])

  const leave = useCallback(() => {
    if (membership.current && socket.connected) socket.emit('leaveRoom', membership.current.room)
    membership.current = null
    setSession(null)
  }, [socket])

  useEffect(() => {
    const onConnect = () => setConnected(true)
    const onError = () => setMessage('Impossible de se connecter au serveur.')
    const onDisconnect = () => {
      setConnected(false)
      setPending(false)
      requestedImages.current = false
      setImages({})
      setMessage(membership.current ? 'Connexion perdue. Vous avez quitté la salle.' : 'Connexion perdue.')
      membership.current = null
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
      current.awaitingSnapshot = false
      setSession(previous => previous && { ...previous, data })
    }
    const onGameUpdate = (update: GameUpdate) => {
      const current = membership.current
      if (!current || current.awaitingSnapshot) return
      if (current.completed === null || update.completed > current.completed + 1) {
        current.awaitingSnapshot = true
        socket.emit('requestRoomData')
        return
      }
      if (update.completed < current.completed) return
      current.completed = update.completed
      setSession(previous => previous && { ...previous, data: applyGameUpdate(previous.data, update) })
    }
    const onTimer = (roundId: number, timer: number) => {
      setSession(previous => {
        if (!previous || previous.data.roundId !== roundId ||
            previous.data.hasFinished || previous.data.paused) return previous
        return { ...previous, data: { ...previous.data, timer } }
      })
    }
    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('connect_error', onError)
    socket.on('updateImages', setImages)
    socket.on('updateRoomData', onRoom)
    socket.on('gameUpdate', onGameUpdate)
    socket.on('timer', onTimer)
    socket.connect()
    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('connect_error', onError)
      socket.off('updateImages', setImages)
      socket.off('updateRoomData', onRoom)
      socket.off('gameUpdate', onGameUpdate)
      socket.off('timer', onTimer)
      socket.disconnect()
    }
  }, [socket, leave])

  const enter = (room: string, pseudo: string, options?: CreateRoom) => {
    if (pending || !socket.connected) return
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
        membership.current = { room, completed: null, awaitingSnapshot: false }
        setSession({ room, pseudo, data: result.room })
      }
    }
    if (options) socket.timeout(admissionTimeout).emit('createRoom', options, admitted)
    else socket.timeout(admissionTimeout).emit('joinRoom', room, pseudo, admitted)
  }

  return {
    socket, session, images, requestImages, enter, leave,
    disabled: !connected || pending, message, dismiss: () => setMessage('')
  }
}

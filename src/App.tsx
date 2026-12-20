import React, { useCallback, useEffect, useState } from 'react'
import { io } from 'socket.io-client'
import Alert from '@mui/material/Alert'
import Snackbar from '@mui/material/Snackbar'
import GameBoard from './components/GameBoard'
import Home from './components/Home'
import { applyGameUpdate } from './protocol'
import type { Admission, CreateRoom, GameSocket, GameUpdate, ImageSets, RoomData } from './protocol'

type Session = { room: string, pseudo: string, data: RoomData }

function App() {
  const [socket] = useState<GameSocket>(() => io({ autoConnect: false }))
  const activeRoom = React.useRef('')
  const [session, setSession] = useState<Session | null>(null)
  const [images, setImages] = useState<ImageSets>({})
  const requestedImages = React.useRef(false)
  const [connected, setConnected] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')

  const requestImages = useCallback(() => {
    if (!socket.connected || requestedImages.current) return
    requestedImages.current = true
    socket.emit('requestImages')
  }, [socket])

  useEffect(() => {
    let completed: number | null = null
    let awaitingSnapshot = false
    const onConnect = () => setConnected(true)
    const onError = () => setMessage('Impossible de se connecter au serveur.')
    const onDisconnect = () => {
      setConnected(false)
      setPending(false)
      requestedImages.current = false
      setImages({})
      setSession(null)
      setMessage(activeRoom.current ? 'Connexion perdue. Vous avez quitté la salle.' : 'Connexion perdue.')
      activeRoom.current = ''
    }
    const onRoom = (data: RoomData) => {
      if (!activeRoom.current) return
      completed = data.hasStarted ? data.history.length : null
      awaitingSnapshot = false
      if (data.hasFinished && !data.hasStarted) {
        socket.emit('leaveRoom', activeRoom.current)
        activeRoom.current = ''
        setSession(null)
        setMessage('Le maître a quitté la salle avant le démarrage.')
        return
      }
      setSession(previous => previous && { ...previous, data })
    }
    const onGameUpdate = (update: GameUpdate) => {
      if (!activeRoom.current || awaitingSnapshot) return
      // A missing correction cannot be reconstructed from the latest points.
      if (completed === null || update.completed > completed + 1) {
        awaitingSnapshot = true
        socket.emit('requestRoomData')
        return
      }
      if (update.completed < completed) return
      completed = update.completed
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
  }, [socket])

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
      } else if (result.ok === false) {
        setMessage(result.error)
      } else {
        activeRoom.current = room
        setSession({ room, pseudo, data: result.room })
      }
    }
    if (options) socket.timeout(10000).emit('createRoom', options, admitted)
    else socket.timeout(10000).emit('joinRoom', room, pseudo, admitted)
  }

  const leave = () => {
    if (session && socket.connected) socket.emit('leaveRoom', session.room)
    activeRoom.current = ''
    setSession(null)
  }

  return (
    <>
      {session
        ? <GameBoard socket={socket} pseudo={session.pseudo} room={session.room}
            roomData={session.data} callbackLeaveRoom={leave} />
        : <Home allImages={images} disabled={!connected || pending} onEnter={enter} onRequestImages={requestImages} />
      }
      <Snackbar open={!!message} autoHideDuration={6000} onClose={() => setMessage('')}>
        <Alert className="app-alert" closeText="Fermer" onClose={() => setMessage('')} severity="error">{message}</Alert>
      </Snackbar>
    </>
  )
}

export default App

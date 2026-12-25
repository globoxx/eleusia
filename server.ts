import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import { AI, normalizeIdentity, pseudoError, type Admit, type ClientEvents, type ImageSets, type ServerEvents } from './src/protocol'
import { GameRoom } from './server/GameRoom'
import { createHttpApp, readImages } from './server/resources'

// Socket.IO already joins every client to a private channel named after its id.
function channel(id: string) {
  return `game:${id}`
}

function hostChannel(id: string) {
  return `host:${id}`
}

interface ServerOptions {
  images?: ImageSets
  now?: () => number
  intervalMs?: number
}

export function createGameServer({ images = readImages(), now = () => performance.now(), intervalMs = 100 }: ServerOptions = {}) {
  const httpServer = createServer(createHttpApp())
  const io = new Server<ClientEvents, ServerEvents>(httpServer)
  const rooms = new Map<string, GameRoom>()

  function sendProgress(id: string, room: GameRoom) {
    if (!room.state.hasFinished) io.to(hostChannel(id)).emit('hostProgress', room.hostProgress())
  }

  function advance(id: string, room: GameRoom, time: number, studentsChanged = false) {
    const finished = room.state.hasFinished
    const expired = room.expireSeats(time)
    if (expired && room.empty) {
      rooms.delete(id)
      return
    }
    const change = room.tick(time)
    if (change === 'round' || (expired && !finished)) io.to(channel(id)).emit('gameUpdate', room.update())
    else if (change === 'timer') io.to(channel(id)).emit('timer', room.state.roundId, room.state.timer)
    else if (change === 'hostTimer') io.to(channel(id)).emit('hostTimer', room.state.roundId, room.state.hostAwaySeconds ?? 0)
    if (studentsChanged || expired || change === 'round') sendProgress(id, room)
  }

  function tick() {
    const time = now()
    for (const [id, room] of rooms) advance(id, room, time)
  }

  if (intervalMs > 0) {
    const interval = setInterval(tick, intervalMs).unref()
    httpServer.once('close', () => clearInterval(interval))
  }

  io.on('connection', socket => {
    socket.on('requestImages', () => socket.emit('updateImages', images))

    let seat: { id: string, pseudo: string, room: GameRoom, token: string } | undefined

    socket.on('requestRoomData', () => {
      if (!seat) return
      socket.emit('updateRoomData', seat.room.state)
      if (seat.pseudo === seat.room.state.creator) sendProgress(seat.id, seat.room)
    })

    function admit(id: string, pseudo: string, room: GameRoom, ack: Admit, token: string) {
      seat = { id, pseudo, room, token }
      socket.join(channel(id))
      if (pseudo === room.state.creator) socket.join(hostChannel(id))
      ack({ ok: true, room: room.state, token })
      socket.to(channel(id)).emit('updateRoomData', room.state)
      if (pseudo === room.state.creator) sendProgress(id, room)
    }

    socket.on('createRoom', (options, ack) => {
      if (typeof ack !== 'function') return
      if (seat) return ack({ ok: false, error: 'Vous êtes déjà dans une salle.' })
      const id = normalizeIdentity(options?.roomId)
      if (rooms.has(id)) return ack({ ok: false, error: 'Ce code de salle est déjà utilisé.' })
      const rule = typeof options?.rule === 'string' ? options.rule.trim() : ''
      const config = { ...options, roomId: id, pseudo: normalizeIdentity(options?.pseudo), rule }
      const token = randomUUID()
      const room = GameRoom.create(config, images, token)
      if (!room) return ack({ ok: false, error: pseudoError(config.pseudo) ?? 'Paramètres de partie invalides.' })
      rooms.set(id, room)
      admit(id, config.pseudo, room, ack, token)
    })

    socket.on('joinRoom', (roomId, name, ack) => {
      if (typeof ack !== 'function') return
      if (seat) return ack({ ok: false, error: 'Vous êtes déjà dans une salle.' })
      const id = normalizeIdentity(roomId)
      const room = rooms.get(id)
      if (!room) return ack({ ok: false, error: "Cette salle n'existe pas." })
      const pseudo = normalizeIdentity(name)
      const token = randomUUID()
      const error = room.join(pseudo, token)
      if (error) return ack({ ok: false, error })
      admit(id, pseudo, room, ack, token)
    })

    socket.on('resumeRoom', (ticket, ack) => {
      if (typeof ack !== 'function') return
      if (!ticket || typeof ticket.token !== 'string') return ack({ ok: false })
      const id = normalizeIdentity(ticket.room)
      const pseudo = normalizeIdentity(ticket.pseudo)
      const { token } = ticket
      const room = rooms.get(id)
      if (!room) return ack({ ok: false })
      if (seat) {
        // The acknowledgement may have been lost on this very connection.
        if (seat.room !== room || seat.pseudo !== pseudo || seat.token !== token) return ack({ ok: false })
      } else {
        const time = now()
        advance(id, room, time)
        const result = room.resume(pseudo, token, time)
        if (result !== 'ok') return ack({ ok: false, busy: result === 'busy' })
        seat = { id, pseudo, room, token }
        socket.join(channel(id))
        if (pseudo === room.state.creator) {
          socket.join(hostChannel(id))
          socket.to(channel(id)).emit('gameUpdate', room.update())
        }
      }
      const aiVoted = pseudo === room.state.creator && room.state.hasAI && room.currentVote(AI) !== null
      ack({ ok: true, room: room.state, vote: room.currentVote(pseudo), aiVoted })
      sendProgress(id, room)
    })

    function depart(id: string, room: GameRoom, pseudo: string) {
      const finished = room.state.hasFinished
      room.leave(pseudo, now())
      if (room.empty) rooms.delete(id)
      else if (!finished) {
        if (room.state.hasStarted) {
          io.to(channel(id)).emit('gameUpdate', room.update())
          sendProgress(id, room)
        } else io.to(channel(id)).emit('updateRoomData', room.state)
      }
    }

    function leave(interrupted: boolean) {
      if (!seat) return
      const { id, room, pseudo } = seat
      seat = undefined
      socket.leave(channel(id))
      if (pseudo === room.state.creator) socket.leave(hostChannel(id))
      const time = now()
      if (!interrupted || !room.suspend(pseudo, time)) return depart(id, room, pseudo)
      if (pseudo === room.state.creator) io.to(channel(id)).emit('gameUpdate', room.update())
      else advance(id, room, time, true)
    }

    socket.on('leaveRoom', (roomId, ticket) => {
      const id = normalizeIdentity(roomId)
      if (seat && seat.id === id && (!ticket || ticket.token === seat.token)) return leave(false)
      // A participant can explicitly quit while the transport is reconnecting.
      const room = rooms.get(id)
      if (!seat && ticket && normalizeIdentity(ticket.room) === id) {
        const pseudo = normalizeIdentity(ticket.pseudo)
        if (room?.resume(pseudo, ticket.token, now()) === 'ok') depart(id, room, pseudo)
      }
    })
    socket.on('disconnect', () => leave(true))

    function hostedRoom(id: string) {
      if (!seat || seat.id !== id || seat.pseudo !== seat.room.state.creator) return
      return seat.room
    }

    socket.on('startGame', roomId => {
      const id = normalizeIdentity(roomId)
      const room = hostedRoom(id)
      if (!room?.start(now())) return
      io.to(channel(id)).emit('updateRoomData', room.state)
      sendProgress(id, room)
    })

    socket.on('pause', (roomId, paused) => {
      const id = normalizeIdentity(roomId)
      const room = hostedRoom(id)
      if (!room || !room.state.hasStarted || room.state.hasFinished || typeof paused !== 'boolean') return
      const roundId = room.state.roundId
      if (room.setPaused(paused, now())) io.to(channel(id)).emit('gameUpdate', room.update())
      else socket.emit('gameUpdate', room.update()) // Confirm a repeated request only to the host.
      if (room.state.roundId !== roundId) sendProgress(id, room)
    })

    socket.on('endGame', roomId => {
      const id = normalizeIdentity(roomId)
      const room = hostedRoom(id)
      if (!room?.state.hasStarted || room.state.hasFinished) return
      room.finish()
      io.to(channel(id)).emit('gameUpdate', room.update())
    })

    socket.on('skipRound', (roomId, roundId, ack) => {
      const id = normalizeIdentity(roomId)
      if (typeof ack !== 'function') return
      const room = hostedRoom(id)
      if (!room?.skipRound(roundId, now())) return ack(false)
      io.to(channel(id)).emit('gameUpdate', room.update())
      sendProgress(id, room)
      ack(true)
    })

    socket.on('aiComputing', (roomId, roundId, computing) => {
      const id = normalizeIdentity(roomId)
      const room = hostedRoom(id)
      if (room?.setAIComputing(roundId, computing) && !computing) advance(id, room, now())
    })

    socket.on('voteReceipt', (roomId, roundId, ack) => {
      const id = normalizeIdentity(roomId)
      if (typeof ack !== 'function') return
      ack(!!seat && seat.id === id && seat.room.receivedVote(seat.pseudo, roundId))
    })

    socket.on('withdrawDecision', (roomId, roundId, ack) => {
      const id = normalizeIdentity(roomId)
      if (typeof ack !== 'function') return
      const room = hostedRoom(id)
      if (!room || room.state.autoRun || room.state.roundId !== roundId) return ack(false)
      const time = now()
      // Close any round already due, even between two clock ticks. The
      // round check in withdrawDecision also protects the next image.
      advance(id, room, time)
      ack(room.withdrawDecision(roundId, time))
    })

    socket.on('vote', (roomId, roundId, value, ai, ack) => {
      const id = normalizeIdentity(roomId)
      if (typeof ack !== 'function') return
      if (!seat || seat.id !== id) return ack(false)
      const time = now()
      const { room, pseudo } = seat
      const accepted = room.vote(pseudo, roundId, value, ai, time)
      // When the host is last, publish before acknowledging the decision so
      // their client never offers an edit for an already completed round.
      if (!ai && pseudo === room.state.creator) {
        advance(id, room, time)
        return ack(accepted)
      }
      ack(accepted)
      advance(id, room, time, accepted && !ai)
    })
  })

  return { httpServer, io, tick }
}

export function startServer() {
  const port = Number(process.env.PORT || 5000)
  const { httpServer } = createGameServer()
  httpServer.listen(port, () => console.log(`Listening on port ${port}`))
}

if (require.main === module) startServer()

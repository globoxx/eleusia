import express from 'express'
import cors from 'cors'
import { createServer } from 'http'
import { Server } from 'socket.io'
import path from 'path'
import { readdirSync } from 'fs'
import type { Admit, ClientEvents, CreateRoom, ImageSets, ServerEvents } from './src/protocol'
import { AI, GameRoom, validName } from './server/GameRoom'

const compression: () => express.RequestHandler = require('compression')
const buildFolder = path.join(__dirname, 'build')
const imagesFolder = path.join(__dirname, 'public', 'images')

function readImages(): ImageSets {
  const sets: ImageSets = {}
  for (const folder of readdirSync(imagesFolder, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue
    sets[folder.name] = readdirSync(path.join(imagesFolder, folder.name))
      .filter(file => /\.(png|jpg)$/i.test(file))
      .map(file => path.posix.join('images', folder.name, file))
  }
  return sets
}

function clean(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

// Socket.IO already joins every client to a private channel named after its id.
function channel(id: string) {
  return `game:${id}`
}

function validOptions(options: CreateRoom, images: string[]) {
  const { roundDuration, sizeLimit, acceptedImages, hasAI, autoRun } = options
  if (!options.roomId || !options.rule || !validName(options.pseudo)) return false
  if (typeof hasAI !== 'boolean' || typeof autoRun !== 'boolean') return false
  if (hasAI && options.pseudo === AI) return false
  if (!Number.isSafeInteger(roundDuration) || roundDuration < 1) return false
  if (!Number.isSafeInteger(sizeLimit) || sizeLimit < 1) return false
  if (!Array.isArray(images) || !images.length || !Array.isArray(acceptedImages)) return false
  if (!autoRun) return true
  const accepted = new Set(acceptedImages)
  return accepted.size > 0 && accepted.size < images.length && acceptedImages.every(image => images.includes(image))
}

interface ServerOptions {
  images?: ImageSets
  now?: () => number
  intervalMs?: number
}

export function createGameServer({ images = readImages(), now = () => performance.now(), intervalMs = 100 }: ServerOptions = {}) {
  const app = express()
  app.use(cors())
  // Only CRA's content-hashed files can safely be cached across deployments.
  const originals = express.static(imagesFolder, { maxAge: '1h' })
  app.use('/images', originals)
  app.use('/thumbnails', express.static(path.join(buildFolder, 'thumbnails'), { maxAge: '1h' }), originals)
  app.use(compression())
  app.use('/static', express.static(path.join(buildFolder, 'static'), { immutable: true, maxAge: '1y' }))
  app.use(express.static(buildFolder))
  const httpServer = createServer(app)
  const io = new Server<ClientEvents, ServerEvents>(httpServer)
  const rooms = new Map<string, GameRoom>()

  function advance(id: string, room: GameRoom, time: number) {
    const change = room.tick(time)
    if (change === 'round') io.to(channel(id)).emit('gameUpdate', room.update())
    if (change === 'timer') io.to(channel(id)).emit('timer', room.state.roundId, room.state.timer)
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

    // Bind each connection to one seat. Exit and disconnect share the same cleanup.
    let seat: { id: string, pseudo: string, room: GameRoom } | undefined

    socket.on('requestRoomData', () => {
      if (seat) socket.emit('updateRoomData', seat.room.state)
    })

    function admit(id: string, pseudo: string, room: GameRoom, ack: Admit) {
      seat = { id, pseudo, room }
      socket.join(channel(id))
      ack({ ok: true, room: room.state })
      socket.to(channel(id)).emit('updateRoomData', room.state)
    }

    socket.on('createRoom', (options, ack) => {
      if (typeof ack !== 'function') return
      if (seat) return ack({ ok: false, error: 'Vous êtes déjà dans une salle.' })
      const id = clean(options?.roomId)
      if (rooms.has(id)) return ack({ ok: false, error: 'Ce code de salle est déjà utilisé.' })
      const config = { ...options, roomId: id, pseudo: clean(options?.pseudo), rule: clean(options?.rule) }
      const deck = images[config.imageSet]
      if (!validOptions(config, deck)) return ack({ ok: false, error: 'Paramètres de partie invalides.' })
      const room = new GameRoom(config, deck)
      rooms.set(id, room)
      admit(id, config.pseudo, room, ack)
    })

    socket.on('joinRoom', (roomId, name, ack) => {
      if (typeof ack !== 'function') return
      if (seat) return ack({ ok: false, error: 'Vous êtes déjà dans une salle.' })
      const id = clean(roomId)
      const room = rooms.get(id)
      if (!room) return ack({ ok: false, error: "Cette salle n'existe pas." })
      const pseudo = clean(name)
      const error = room.join(pseudo)
      if (error) return ack({ ok: false, error })
      admit(id, pseudo, room, ack)
    })

    function leave() {
      if (!seat) return
      const { id, room, pseudo } = seat
      seat = undefined
      socket.leave(channel(id))
      const finished = room.state.hasFinished
      room.leave(pseudo, now())
      if (room.empty) {
        rooms.delete(id)
      } else if (!finished) {
        // Keep the final scoreboard unchanged as participants return home.
        if (room.state.hasStarted) io.to(channel(id)).emit('gameUpdate', room.update())
        else io.to(channel(id)).emit('updateRoomData', room.state)
      }
    }

    socket.on('leaveRoom', id => {
      if (seat?.id === id) leave()
    })
    socket.on('disconnect', leave)

    function hostedRoom(id: string) {
      if (!seat || seat.id !== id || seat.pseudo !== seat.room.state.creator) return
      return seat.room
    }

    socket.on('startGame', id => {
      const room = hostedRoom(id)
      if (room?.start(now())) io.to(channel(id)).emit('updateRoomData', room.state)
    })

    socket.on('pause', id => {
      const room = hostedRoom(id)
      if (room?.togglePause(now())) io.to(channel(id)).emit('gameUpdate', room.update())
    })

    socket.on('endGame', id => {
      const room = hostedRoom(id)
      if (!room?.state.hasStarted || room.state.hasFinished) return
      room.finish()
      io.to(channel(id)).emit('gameUpdate', room.update())
    })

    socket.on('vote', (id, roundId, value, ai, ack) => {
      if (typeof ack !== 'function') return
      if (!seat || seat.id !== id) return ack(false)
      const time = now()
      const { room, pseudo } = seat
      ack(room.vote(pseudo, roundId, value, ai, time))
      advance(id, room, time)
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

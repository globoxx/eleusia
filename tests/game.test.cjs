const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter, once } = require('node:events')
const { io } = require('socket.io-client')
const { createGameServer } = require('../server.ts')
const { applyGameUpdate } = require('../src/protocol.ts')

const cards = ['red.png', 'black.png', 'blue.png']
const config = {
  roomId: 'A', pseudo: 'Prof', roundDuration: 10, imageSet: 'cards',
  rule: 'Rouge', sizeLimit: 30, autoRun: false, hasAI: false, acceptedImages: []
}

// Real transport, manual clock. No sleeps or assumptions about the random draw.
async function classroom(t, deck = cards) {
  let now = 1000
  const server = createGameServer({ images: { cards: deck }, now: () => now, intervalMs: 0 })
  const clients = []
  t.after(async () => {
    for (const socket of clients) socket.disconnect()
    await new Promise(resolve => server.io.close(resolve))
  })
  server.httpServer.listen(0, '127.0.0.1')
  await once(server.httpServer, 'listening')
  const connect = async () => {
    const s = io('http://127.0.0.1:' + server.httpServer.address().port, {
      transports: ['websocket'], reconnection: false, forceNew: true
    })
    clients.push(s)
    const changes = new EventEmitter()
    let room
    function publish(snapshot) {
      room = snapshot
      changes.emit('state', room)
    }
    s.changes = changes
    s.on('updateRoomData', publish)
    s.on('gameUpdate', update => publish(applyGameUpdate(room, update)))
    s.catalogues = []
    s.on('updateImages', sets => s.catalogues.push(sets))
    await receive(s, 'connect')
    return s
  }
  const create = async (options = {}) => {
    const host = await connect()
    const result = await request(host, 'createRoom', { ...config, ...options })
    assert.equal(result.ok, true, result.error)
    assert.equal(result.room.rule, '')
    return host
  }
  const join = async (pseudo = 'Alex', id = 'A') => {
    const player = await connect()
    const result = await request(player, 'joinRoom', id, pseudo)
    assert.equal(result.ok, true, result.error)
    return player
  }
  return { connect, create, join, advance(ms, tick = true) { now += ms; if (tick) server.tick() } }
}

function receive(socket, event = 'updateRoomData', matches = () => true) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off(event, onEvent)
      reject(new Error('Événement manquant : ' + event))
    }, 3000)
    function onEvent(...args) {
      if (!matches(args[0])) return
      clearTimeout(timeout)
      socket.off(event, onEvent)
      resolve(args.length === 1 ? args[0] : args)
    }
    socket.on(event, onEvent)
  })
}

const change = (s, predicate) => receive(s.changes, 'state', predicate)
const request = (s, event, ...args) => s.timeout(3000).emitWithAck(event, ...args)
const vote = (s, round, value, ai = false, id = 'A') => request(s, 'vote', id, round, value, ai)
function start(host, player, id = 'A') {
  const state = change(player, data => data.hasStarted)
  host.emit('startGame', id)
  return state
}

test('le catalogue est transmis uniquement sur demande à la préparation', async t => {
  const { create, join } = await classroom(t)
  const host = await create()
  const student = await join()
  assert.deepEqual(host.catalogues, [])
  assert.deepEqual(student.catalogues, [])
  const response = receive(host, 'updateImages')
  host.emit('requestImages')
  assert.deepEqual(await response, { cards })
  await start(host, student)
  assert.deepEqual(student.catalogues, [])
})

test('le départ d’un homonyme est limité à sa salle et à sa connexion', async t => {
  const { create, join } = await classroom(t)
  const a = await create()
  const b = await create({ roomId: 'B' })
  const first = await join()
  const second = await join('Alex', 'B')
  const departed = change(a, data => !data.users.Alex)
  first.emit('leaveRoom', 'A')
  assert.deepEqual(Object.keys((await departed).users), ['Prof'])
  const state = await start(b, second, 'B')
  assert.ok(state.users.Alex)
  assert.ok(await vote(second, state.roundId, 1, false, 'B'))
  assert.equal(await vote(first, state.roundId, 1, false, 'B'), false)
})

test('salle vide, maître déconnecté avant démarrage et réutilisation du code avec IA', async t => {
  const { create, join } = await classroom(t)
  const host = await create({ hasAI: true })
  const player = await join()
  const ended = change(player, state => state.hasFinished)
  host.disconnect()
  const state = await ended
  assert.equal(state.rule, '')
  assert.equal(state.hasStarted, false)
  player.emit('leaveRoom', 'A')
  assert.ok((await request(player, 'createRoom', config)).ok)
  player.emit('leaveRoom', 'A')
  assert.ok((await request(player, 'createRoom', config)).ok)
})

test('validation des paramètres, des pseudos, de la capacité et des entrées tardives', async t => {
  const { create, join, connect } = await classroom(t)
  const other = await connect()
  for (const invalid of [
    { sizeLimit: 0 }, { sizeLimit: 1.2 }, { roundDuration: -1 },
    { imageSet: 'absent' }, { imageSet: ['cards'] }, { rule: '   ' }, { pseudo: '' },
    { pseudo: 'Eleus-IA', hasAI: true }, { hasAI: 'true' }, { autoRun: true },
    { autoRun: true, acceptedImages: cards }, { autoRun: true, acceptedImages: ['unknown.png'] }
  ]) {
    assert.equal((await request(other, 'createRoom', { ...config, ...invalid })).ok, false)
  }
  const host = await create({ hasAI: true, sizeLimit: 2 })
  const player = await join()
  assert.equal((await request(other, 'createRoom', config)).ok, false)
  const error = async pseudo => {
    const response = await request(other, 'joinRoom', 'A', pseudo)
    assert.equal(response.ok, false)
    return response.error
  }
  assert.match(await error(' Alex '), /pseudo/i)
  assert.match(await error('Sam'), /pleine/i)
  await start(host, player)
  assert.match(await error('Sam'), /commencé/i)
  const finished = change(player, state => state.hasFinished)
  host.emit('endGame', 'A')
  assert.equal((await finished).rule, config.rule)
  assert.match(await error('Sam'), /terminée/i)
})

test('pause, échéance serveur, attente à zéro, correction tardive et vote obsolète', async t => {
  const { create, join, advance } = await classroom(t)
  const host = await create()
  const player = await join()
  const first = await start(host, player)
  const tick = receive(player, 'timer')
  advance(3100)
  assert.deepEqual(await tick, [first.roundId, 7])
  host.emit('startGame', 'A')
  const paused = change(player, s => s.paused)
  host.emit('pause', 'A')
  assert.equal((await paused).roundId, first.roundId)
  advance(30000)
  assert.equal(await vote(player, first.roundId, 1), false)
  assert.equal(await vote(host, first.roundId, -1), false)
  const resumed = change(player, s => !s.paused)
  host.emit('pause', 'A')
  assert.equal((await resumed).timer, 7)
  const expired = receive(player, 'timer')
  advance(6900)
  assert.deepEqual(await expired, [first.roundId, 0])
  advance(5000)
  assert.equal(await vote(player, first.roundId, 1), false)
  const next = change(player, s => s.roundId > first.roundId)
  assert.ok(await vote(host, first.roundId, -1))
  const second = await next
  assert.equal(second.timer, 10)
  assert.equal(second.users.Alex.lastScore, 0)
  assert.deepEqual(second.history, [{ image: first.currentImage, label: -1 }])
  assert.equal(await vote(player, first.roundId, 1), false)
  assert.equal(await vote(player, second.roundId, 1.1), false)
  assert.ok(await vote(player, second.roundId, -0.5))
  assert.equal(await vote(player, second.roundId, 0.2), false)
  const ended = change(player, s => s.hasFinished)
  host.disconnect()
  assert.equal((await ended).history.length, 1)
})

test('les catégories préparées survivent au départ du maître en pause et le tirage est sans remise', async t => {
  const { create, join } = await classroom(t)
  const host = await create({ autoRun: true, acceptedImages: [cards[0]], hasAI: true })
  const player = await join()
  const initial = await start(host, player)
  const paused = change(player, s => s.paused)
  host.emit('pause', 'A')
  await paused
  const resumed = change(player, s => !s.paused && !s.users.Prof)
  host.disconnect()
  let state = await resumed
  assert.equal(state.currentImage, initial.currentImage)
  assert.equal(state.hasAI, false)
  for (let i = 0; i < cards.length; i++) {
    const label = state.currentImage === cards[0] ? 1 : -1
    const after = change(player, s => s.history.length === i + 1)
    assert.ok(await vote(player, state.roundId, label))
    state = await after
    assert.equal(state.history[i].label, label)
  }
  assert.ok(state.hasFinished)
  assert.deepEqual(state.history.map(h => h.image).sort(), [...cards].sort())
  assert.equal(state.users.Alex.totalScore, 300)
  assert.equal(state.rule, config.rule)
  assert.equal(await vote(player, state.roundId, -1), false)
})

test('une prédiction IA appartient à un seul tour', async t => {
  const { create, join, advance } = await classroom(t)
  const host = await create({ hasAI: true })
  const player = await join()
  const first = await start(host, player)
  assert.ok(await vote(host, first.roundId, 1))
  const next = change(player, s => s.history.length === 1)
  advance(10000)
  const second = await next
  assert.equal(await vote(host, first.roundId, 1, true), false)
  assert.ok(await vote(host, second.roundId, -0.75, true))
  assert.ok(await vote(player, second.roundId, 0))
  const result = change(player, s => s.history.length === 2)
  assert.ok(await vote(host, second.roundId, -1))
  assert.deepEqual((await result).users['Eleus-IA'].allScores, [0, 75])
})

test('30 élèves, barème signé, aucun envoi complet par vote, bilan identique pour tous', async t => {
  const { create, join } = await classroom(t)
  const host = await create()
  const players = await Promise.all(Array.from({ length: 30 }, (_, i) => join('E' + i)))
  const snapshots = []
  const updates = []
  const scores = [-100, -50, 0, 50, 100]
  const all = [host, ...players]
  const ready = all.map(s => change(s, data => data.hasStarted))
  host.emit('startGame', 'A')
  const [first] = await Promise.all(ready)
  for (const s of all) {
    s.on('updateRoomData', data => snapshots.push(data))
    s.on('gameUpdate', data => updates.push(data))
  }
  const results = all.map(s => change(s, data => data.history.length > 0))
  const accepted = await Promise.all(players.map((s, i) => vote(s, first.roundId, scores[i % 5] / 100)))
  assert.ok(accepted.every(Boolean))
  assert.ok(await vote(host, first.roundId, 1))
  const [second, ...others] = await Promise.all(results)
  assert.equal(snapshots.length, 0)
  assert.equal(updates.length, 31)
  for (const other of others) assert.deepEqual(other, second)
  for (const [i] of players.entries()) {
    const expected = scores[i % 5]
    assert.deepEqual(second.users['E' + i], { totalScore: expected, lastScore: expected, allScores: [expected] })
  }
})

test('une pause à la frontière de deux tours fige le nouveau tour sans compter deux fois', async t => {
  const { create, join, advance } = await classroom(t)
  const host = await create()
  const player = await join()
  const first = await start(host, player)
  assert.ok(await vote(host, first.roundId, 1))
  advance(10000, false)
  const paused = change(player, state => state.paused)
  host.emit('pause', 'A')
  const state = await paused
  assert.equal(state.history.length, 1)
  assert.equal(state.timer, 10)
  advance(25000)
  assert.equal(await vote(player, state.roundId, 1), false)
  const resumed = change(player, s => !s.paused)
  host.emit('pause', 'A')
  assert.deepEqual((await resumed).users.Alex.allScores, [0])
  const closed = change(player, s => s.hasFinished)
  host.emit('endGame', 'A')
  assert.equal((await closed).history.length, 1)
  player.emit('leaveRoom', 'A')
  host.emit('leaveRoom', 'A')
  // Wait for each socket to process its own leave before reusing the code.
  assert.equal(await vote(player, state.roundId, 1), false)
  assert.ok((await request(host, 'createRoom', config)).ok)
})

test('198 tours sans renvoi des historiques, avec bilan identique à une resynchronisation', async t => {
  const deck = Array.from({ length: 198 }, (_, i) => `image-${i}.jpg`)
  const { create, join } = await classroom(t, deck)
  const host = await create({ autoRun: true, acceptedImages: deck.slice(0, 80) })
  const player = await join()
  let state = await start(host, player)
  const updates = []
  player.on('gameUpdate', data => updates.push(data))
  for (let i = 0; i < deck.length; i++) {
    const next = change(player, room => room.history.length === i + 1)
    assert.ok(await vote(player, state.roundId, 1))
    state = await next
  }
  assert.equal(updates.length, deck.length)
  for (const update of updates) {
    assert.ok(!('history' in update))
    assert.ok(!('users' in update))
    assert.equal(typeof update.scores.Alex, 'number')
  }
  assert.ok(state.hasFinished)
  assert.equal(state.history.length, deck.length)
  assert.equal(new Set(state.history.map(turn => turn.image)).size, deck.length)
  assert.equal(state.users.Alex.allScores.length, deck.length)
  assert.equal(state.users.Alex.totalScore, (80 - 118) * 100)
  const snapshot = receive(player, 'updateRoomData')
  player.emit('requestRoomData')
  assert.deepEqual(await snapshot, state)
})

test('un départ peut clôturer la manche et retire le joueur des scores de tous', async t => {
  const { create, join } = await classroom(t)
  const host = await create()
  const alex = await join()
  const sam = await join('Sam')
  const first = await start(host, alex)
  assert.ok(await vote(host, first.roundId, 1))
  assert.ok(await vote(alex, first.roundId, -0.7))
  const next = change(alex, state => state.history.length === 1)
  sam.disconnect()
  const second = await next
  assert.equal(second.users.Sam, undefined)
  assert.deepEqual(second.users.Alex.allScores, [-70])
  const paused = change(alex, state => state.paused)
  host.emit('pause', 'A')
  const frozen = await paused
  assert.equal(frozen.users, second.users)
  assert.equal(frozen.history, second.history)
})

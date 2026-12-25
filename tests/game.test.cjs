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
    s.interrupt = async () => {
      const closed = receive(server.io.sockets.sockets.get(s.id), 'disconnect')
      s.disconnect()
      await closed
    }
    s.resume = async ticket => {
      const result = await request(s, 'resumeRoom', ticket)
      if (result.ok) publish(result.room)
      return result
    }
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
    host.ticket = { room: options.roomId ?? config.roomId, pseudo: options.pseudo ?? config.pseudo, token: result.token }
    return host
  }
  const join = async (pseudo = 'Alex', id = 'A') => {
    const player = await connect()
    const result = await request(player, 'joinRoom', id, pseudo)
    assert.equal(result.ok, true, result.error)
    player.ticket = { room: id, pseudo, token: result.token }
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

test('les codes et pseudos équivalents ciblent la même salle et la même identité', async t => {
  const { create, connect } = await classroom(t)
  await create({ roomId: ' 00E\u0301  09 ', pseudo: ' Mai\u0302tre  A ' })
  const client = await connect()
  const duplicate = await request(client, 'createRoom', { ...config, roomId: '00É 09' })
  assert.equal(duplicate.error, 'Ce code de salle est déjà utilisé.')
  for (const id of ['00é 09', '00E 09', 'É 09', '00É09']) {
    assert.equal((await request(client, 'joinRoom', id, 'Sam')).ok, false)
  }
  const result = await request(client, 'joinRoom', '00É 09', '  Le\u0301a\u00a0  12345678901 ')
  assert.equal(result.ok, true)
  assert.equal(result.room.creator, 'Maître A')
  assert.deepEqual(Object.keys(result.room.users), ['Maître A', 'Léa 12345678901'])
  const other = await connect()
  for (const pseudo of ['Léa 12345678901', 'Maître A']) {
    const conflict = await request(other, 'joinRoom', '00É\t09', pseudo)
    assert.equal(conflict.error, 'Ce pseudo existe déjà dans cette salle.')
  }
  for (const pseudo of ['   ', null, 'Léa 123456789012']) {
    assert.equal((await request(other, 'joinRoom', '00É 09', pseudo)).ok, false)
  }
  assert.ok((await request(other, 'joinRoom', '00É 09', 'Lea 12345678901')).ok)
})

test('la reprise et la notation conservent les identités normalisées sans modifier la règle', async t => {
  const { create, join, connect } = await classroom(t)
  const host = await create({ roomId: ' CA  09 ', pseudo: ' Rene\u0301 ', rule: '  Lettre  E\u0301  ' })
  const player = await join('Le\u0301a  B', 'CA 09')
  const started = await start(host, player, 'CA  09')
  assert.equal(started.creator, 'René')
  assert.ok(await vote(player, 1, 1, false, 'CA\u00a009'))
  await player.interrupt()
  const back = await connect()
  const ticket = { ...player.ticket, room: 'CA   09' }
  assert.equal((await back.resume({ ...ticket, token: ' ' + ticket.token })).ok, false)
  const resumed = await back.resume(ticket)
  assert.equal(resumed.vote, 1)
  const points = change(back, state => state.roundId === 2)
  assert.ok(await vote(host, 1, 1, false, 'CA 09'))
  assert.equal((await points).users['Léa B'].totalScore, 100)
  const end = change(back, state => state.hasFinished)
  host.emit('endGame', 'CA    09')
  assert.equal((await end).rule, 'Lettre  E\u0301')
})

test('un départ hors ligne retrouve la place réservée avec un code et un pseudo équivalents', async t => {
  const { create, join, connect } = await classroom(t)
  const host = await create({ roomId: 'CA 09' })
  const player = await join('Le\u0301a', 'CA  09')
  await start(host, player, 'CA 09')
  await player.interrupt()
  const back = await connect()
  const left = change(host, state => !state.users['Léa'])
  back.emit('leaveRoom', 'CA 09', player.ticket)
  await left
  assert.equal((await back.resume(player.ticket)).ok, false)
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
  host.emit('pause', 'A', true)
  assert.equal((await paused).roundId, first.roundId)
  advance(30000)
  assert.equal(await vote(player, first.roundId, 1), false)
  assert.equal(await vote(host, first.roundId, -1), false)
  const resumed = change(player, s => !s.paused)
  host.emit('pause', 'A', false)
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
  host.emit('leaveRoom', 'A')
  assert.equal((await ended).history.length, 1)
})

test('les catégories préparées survivent à la coupure en pause et le tirage reste sans remise', async t => {
  const { create, join, connect, advance } = await classroom(t)
  const host = await create({ autoRun: true, acceptedImages: [cards[0]], hasAI: true })
  const player = await join()
  const initial = await start(host, player)
  const paused = change(player, s => s.paused)
  host.emit('pause', 'A', true)
  await paused
  const disconnected = change(player, s => s.hostAwaySeconds === 120)
  await host.interrupt()
  assert.equal((await disconnected).paused, true)
  advance(60000)
  const back = await connect()
  const result = await back.resume(host.ticket)
  assert.ok(result.ok)
  assert.equal(result.room.paused, true)
  const resumed = change(player, s => !s.paused)
  back.emit('pause', 'A', false)
  let state = await resumed
  assert.equal(state.currentImage, initial.currentImage)
  assert.equal(state.hasAI, true)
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
  assert.deepEqual((await result).users['Eleus-IA'].allScores, [null, 75])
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
  host.emit('pause', 'A', true)
  const state = await paused
  assert.equal(state.history.length, 1)
  assert.equal(state.timer, 10)
  advance(25000)
  assert.equal(await vote(player, state.roundId, 1), false)
  const resumed = change(player, s => !s.paused)
  host.emit('pause', 'A', false)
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
  sam.emit('leaveRoom', 'A')
  const second = await next
  assert.equal(second.users.Sam, undefined)
  assert.deepEqual(second.users.Alex.allScores, [-70])
  const paused = change(alex, state => state.paused)
  host.emit('pause', 'A', true)
  const frozen = await paused
  assert.equal(frozen.users, second.users)
  assert.equal(frozen.history, second.history)
})

const skip = (socket, round, id = 'A') => request(socket, 'skipRound', id, round)

test('passer écarte les votes de la classe et de l’IA sans ajouter de point ni de correction', async t => {
  const { create, join, advance } = await classroom(t)
  const host = await create({ hasAI: true })
  const alex = await join()
  const lea = await join('Léa')
  const first = await start(host, alex)
  const scored = change(alex, s => s.history.length === 1)
  assert.ok(await vote(alex, 1, 1))
  assert.ok(await vote(lea, 1, -1))
  assert.equal(await vote(host, 1, 0.5, true), false)
  assert.ok(await vote(host, 1, 1))
  const second = await scored
  assert.equal(second.users.Alex.totalScore, 100)
  assert.ok(await vote(alex, 2, -1))
  assert.ok(await vote(lea, 2, 0.5))
  assert.ok(await vote(host, 2, 1, true))
  advance(11000)
  const next = [host, alex, lea].map(s => change(s, r => r.roundId === 3))
  assert.ok(await skip(host, 2))
  const states = await Promise.all(next)
  const third = states[0]
  for (const state of states) assert.deepEqual(state, third)
  assert.equal(third.timer, 10)
  assert.notEqual(third.currentImage, second.currentImage)
  assert.deepEqual(third.history, [{ image: first.currentImage, label: 1 }])
  for (const name of ['Alex', 'Léa', 'Eleus-IA']) {
    assert.deepEqual(third.users[name], { ...second.users[name], lastScore: null })
  }
  const snapshot = receive(alex)
  alex.emit('requestRoomData')
  assert.deepEqual(await snapshot, third)
  assert.equal(await skip(host, 2), false)
  assert.equal(await vote(alex, 2, -1), false)
  assert.ok(await vote(alex, 3, 1))
  assert.ok(await vote(lea, 3, 1))
  assert.ok(await vote(host, 3, -1, true))
  const finished = change(alex, s => s.hasFinished)
  assert.ok(await vote(host, 3, -1))
  const end = await finished
  assert.deepEqual(end.users.Alex.allScores, [100, -100])
  assert.deepEqual(end.users['Eleus-IA'].allScores, [null, 100])
  assert.deepEqual(end.history.map(h => h.image), [first.currentImage, third.currentImage])
})

test('seul le maître de la salle peut passer un tour manuel ouvert, sans décision et hors pause', async t => {
  const { create, join } = await classroom(t)
  const host = await create()
  const alex = await join()
  const other = await create({ roomId: 'B', autoRun: true, acceptedImages: [cards[0]] })
  assert.equal(await skip(host, 0), false)
  await start(host, alex)
  await start(other, other, 'B')
  assert.equal(await skip(other, 1, 'B'), false)
  assert.equal(await skip(other, 1), false)
  assert.equal(await skip(alex, 1), false)
  assert.equal(await skip(host, 2), false)
  const paused = change(host, s => s.paused)
  host.emit('pause', 'A', true)
  await paused
  assert.equal(await skip(host, 1), false)
  const resumed = change(host, s => !s.paused)
  host.emit('pause', 'A', false)
  await resumed
  assert.ok(await vote(host, 1, 1))
  assert.equal(await skip(host, 1), false)
  const result = change(alex, s => s.roundId === 2)
  assert.ok(await vote(alex, 1, 1))
  assert.equal((await result).users.Alex.totalScore, 100)
})

test('passer la dernière image ouvre le bilan, même sans aucune correction', async t => {
  const { create, join } = await classroom(t, ['seule.png'])
  const host = await create()
  const student = await join()
  await start(host, student)
  assert.ok(await vote(student, 1, 1))
  const result = change(student, s => s.hasFinished)
  assert.ok(await skip(host, 1))
  const end = await result
  assert.deepEqual(end.history, [])
  assert.deepEqual(end.users.Alex, { totalScore: 0, allScores: [], lastScore: null })
  assert.equal(end.currentImage, null)
  assert.equal(end.rule, config.rule)
  assert.equal(await skip(host, 1), false)
})

test('IA en observation ou en chargement : les humains terminent aussitôt, sans faux vote', async t => {
  const { create, join } = await classroom(t)
  const host = await create({ hasAI: true })
  const player = await join()
  await start(host, player)
  host.emit('aiComputing', 'A', 1, true)
  assert.equal(await vote(host, 1, -1, true), false)
  for (const round of [1, 2]) {
    const next = change(player, s => s.roundId === round + 1)
    player.emit('aiComputing', 'A', round, true)
    assert.ok(await vote(player, round, -1))
    assert.ok(await vote(host, round, 1))
    const state = await next
    assert.deepEqual(state.users['Eleus-IA'], { lastScore: 0, totalScore: 0, allScores: Array(round).fill(null) })
    assert.equal(state.users.Alex.totalScore, -100 * round)
    const sync = receive(player)
    player.emit('requestRoomData')
    assert.deepEqual(await sync, state)
  }
  const end = change(player, s => s.hasFinished)
  host.emit('aiComputing', 'A', 3, true)
  assert.ok(await vote(player, 3, 1))
  assert.ok(await vote(host, 3, 1))
  assert.ok(await vote(host, 3, 0, true))
  assert.deepEqual((await end).users['Eleus-IA'].allScores, [null, null, 0])
})

test('IA en calcul : seul le maître peut lever l’attente du bon tour, même après une pause', async t => {
  const { create, join } = await classroom(t)
  const host = await create({ hasAI: true, autoRun: true, acceptedImages: [cards[0]] })
  const player = await join()
  await start(host, player)
  const second = change(player, s => s.roundId === 2)
  assert.ok(await vote(player, 1, 1))
  await second
  host.emit('aiComputing', 'A', 2, true)
  const sync = receive(host)
  host.emit('requestRoomData')
  await sync
  assert.ok(await vote(player, 2, 0))
  player.emit('aiComputing', 'A', 2, false)
  host.emit('aiComputing', 'A', 1, false)
  host.emit('aiComputing', 'A', 2, 'false')
  const paused = change(player, s => s.paused)
  host.emit('pause', 'A', true)
  assert.equal((await paused).roundId, 2)
  const resumed = change(player, s => !s.paused)
  host.emit('pause', 'A', false)
  assert.equal((await resumed).roundId, 2)
  const next = change(player, s => s.roundId === 3)
  host.emit('aiComputing', 'A', 2, false)
  assert.deepEqual((await next).users['Eleus-IA'].allScores, [null, null])
  assert.equal(await vote(host, 2, 1, true), false)
})

test('Un calcul tardif expire sans effacer les points acquis ni prolonger le décompte', async t => {
  const { create, join, advance } = await classroom(t)
  const host = await create({ hasAI: true })
  const player = await join()
  await start(host, player)
  for (const round of [1, 2]) {
    const next = change(player, s => s.roundId === round + 1)
    if (round === 2) assert.ok(await vote(host, round, 0.6, true))
    assert.ok(await vote(host, round, 1))
    assert.ok(await vote(player, round, 0))
    await next
  }
  host.emit('aiComputing', 'A', 3, true)
  assert.ok(await vote(host, 3, 1))
  assert.ok(await vote(player, 3, 0))
  const timer = receive(player, 'timer')
  advance(9999)
  assert.deepEqual(await timer, [3, 1])
  const final = change(player, s => s.hasFinished)
  advance(1)
  const end = await final
  assert.deepEqual(end.users['Eleus-IA'], { totalScore: 60, lastScore: 0, allScores: [null, 60, null] })
  assert.equal(await vote(host, 3, 1, true), false)
  const snapshot = receive(player)
  player.emit('requestRoomData')
  assert.deepEqual(await snapshot, end)
})

for (const hasAI of [false, true]) {
  test(`Eleus-IA est réservé à la création et à l’entrée, IA activée : ${hasAI}`, async t => {
    const { connect } = await classroom(t)
    const host = await connect()
    const student = await connect()
    const refused = { ok: false, error: 'Le pseudo « Eleus-IA » est réservé à l’IA.' }
    const options = { ...config, hasAI, roomId: 'Eleus-IA', sizeLimit: 2 }
    for (const pseudo of ['Eleus-IA', '  Eleus-IA\u00a0']) {
      assert.deepEqual(await request(host, 'createRoom', { ...options, pseudo }), refused)
    }
    const created = await request(host, 'createRoom', options)
    assert.ok(created.ok)
    assert.equal(Object.hasOwn(created.room.users, 'Eleus-IA'), hasAI)
    for (const pseudo of ['Eleus-IA', '  Eleus-IA\u00a0']) {
      assert.deepEqual(await request(student, 'joinRoom', options.roomId, pseudo), refused)
    }
    const joined = await request(student, 'joinRoom', options.roomId, 'Eleus-IA2')
    assert.ok(joined.ok)
    assert.equal(Object.keys(joined.room.users).length, hasAI ? 3 : 2)
  })
}

test('Une variante de casse reste un pseudo humain et conserve ses scores', async t => {
  const { create, join } = await classroom(t)
  const host = await create()
  const student = await join('eleus-ia')
  await start(host, student)
  const next = change(student, s => s.roundId === 2)
  assert.ok(await vote(host, 1, 1))
  assert.ok(await vote(student, 1, 0))
  assert.deepEqual((await next).users['eleus-ia'].allScores, [0])
})

test('La démonstration préparée sans élève ne défile pas à vide', async t => {
  const { create, advance } = await classroom(t)
  const host = await create({ hasAI: true, autoRun: true, acceptedImages: [cards[0]] })
  await start(host, host)
  const timer = receive(host, 'timer')
  advance(9000)
  assert.deepEqual(await timer, [1, 1])
  const next = change(host, s => s.roundId === 2)
  advance(1000)
  await next
  const third = change(host, s => s.roundId === 3)
  assert.ok(await vote(host, 2, 0.5, true))
  assert.equal((await third).history.length, 2)
})

test('une place reste réservée 119 999 ms, sans attendre le vote absent ni perdre les gains', async t => {
  const { create, join, connect, advance } = await classroom(t, [...cards, 'four.png'])
  const host = await create({ roundDuration: 150 })
  const alex = await join()
  const sam = await join('Sam')
  const first = await start(host, alex)
  assert.ok(alex.ticket.token)
  assert.ok(!JSON.stringify(first).includes(alex.ticket.token))
  assert.notEqual(alex.ticket.token, sam.ticket.token)
  const second = change(host, s => s.roundId === 2)
  await vote(host, 1, 1)
  await vote(alex, 1, 1)
  await vote(sam, 1, 0)
  await second
  await alex.interrupt()
  const third = change(host, s => s.roundId === 3)
  await vote(sam, 2, 1)
  await vote(host, 2, -1)
  assert.deepEqual((await third).users.Alex.allScores, [100, 0])
  advance(119999)
  const back = await connect()
  const state = await back.resume(alex.ticket)
  assert.equal(state.ok, true)
  assert.equal(state.vote, null)
  assert.equal(state.room.timer, 31)
  assert.equal(state.room.users.Alex.totalScore, 100)
  assert.equal(await vote(back, 2, -1), false)
  const last = change(back, s => s.roundId === 4)
  await vote(host, 3, 1)
  await vote(sam, 3, 1)
  assert.ok(await vote(back, 3, 0.5))
  assert.deepEqual((await last).users.Alex.allScores, [100, 0, 50])
})

test('une réponse acceptée reste privée et verrouillée après deux coupures, même en pause', async t => {
  const { create, join, connect, advance } = await classroom(t)
  const host = await create()
  const student = await join()
  await start(host, student)
  assert.ok(await vote(student, 1, -0.7))
  const paused = change(host, s => s.paused)
  host.emit('pause', 'A', true)
  await paused
  await student.interrupt()
  let back
  for (let i=0; i<2; i++) {
    advance(119000)
    back = await connect()
    const result = await back.resume(student.ticket)
    assert.equal(result.ok, true)
    assert.equal(result.vote, -0.7)
    assert.equal(result.room.paused, true)
    assert.ok(!JSON.stringify(result.room).includes('-0.7'))
    assert.equal((await back.resume(student.ticket)).vote, -0.7)
    if (!i) await back.interrupt()
  }
  const running = change(back, s => !s.paused)
  host.emit('pause', 'A', false)
  await running
  assert.equal(await vote(back, 1, 1), false)
  const next = change(back, s => s.roundId === 2)
  await vote(host, 1, -1)
  assert.deepEqual((await next).users.Alex.allScores, [70])
})

test('à 120 secondes la réservation expire, y compris en pause et avant le tick suivant', async t => {
  const { create, join, connect, advance } = await classroom(t)
  const host = await create()
  const student = await join()
  await start(host, student)
  const paused = change(host, s => s.paused)
  host.emit('pause', 'A', true)
  await paused
  await student.interrupt()
  const removed = change(host, s => !s.users.Alex)
  advance(120000, false)
  const back = await connect()
  assert.equal((await back.resume(student.ticket)).ok, false)
  assert.equal((await removed).paused, true)
  assert.equal(await vote(back, 1, 1), false)
})

test('le titre de reprise ne permet ni double connexion, ni changement de salle ou de rôle', async t => {
  const { create, join, connect } = await classroom(t)
  const host = await create()
  const secondHost = await create({ roomId: 'B' })
  const a = await join()
  const b = await join('Alex', 'B')
  const back = await connect()
  await start(host, a)
  await start(secondHost, b, 'B')
  assert.deepEqual(await back.resume(a.ticket), { ok: false, busy: true })
  await a.interrupt()
  await b.interrupt()
  for (const invalid of [null, {}, { ...a.ticket, token: 'faux' }, { ...a.ticket, pseudo: 'Prof' },
    { ...a.ticket, room: 'B' }, { ...a.ticket, token: b.ticket.token }]) {
    assert.equal((await back.resume(invalid)).ok, false)
  }
  assert.equal((await request(back, 'joinRoom', 'A', 'Alex')).ok, false)
  const other = await connect()
  const results = await Promise.all([back.resume(a.ticket), other.resume(a.ticket)])
  assert.equal(results.filter(r => r.ok).length, 1)
  const winner = results[0].ok ? back : other
  assert.equal(await skip(winner, 1), false)
  assert.equal(await vote(winner, 1, 1, true), false)
  assert.ok(await vote(winner, 1, 0))
})

test('un vote à zéro est conservé et le bilan reste accessible si la partie finit pendant la coupure', async t => {
  const { create, join, connect } = await classroom(t, ['last.png'])
  const host = await create()
  const alex = await join()
  const sam = await join('Sam')
  await start(host, alex)
  await vote(alex, 1, 0)
  await alex.interrupt()
  const end = change(host, s => s.hasFinished)
  await vote(sam, 1, 1)
  await vote(host, 1, 1)
  const final = await end
  await sam.interrupt()
  await host.interrupt()
  const back = await connect()
  const result = await back.resume(alex.ticket)
  assert.equal(result.ok, true)
  assert.equal(result.room.hasFinished, true)
  assert.deepEqual(result.room.users.Alex.allScores, [0])
  assert.deepEqual(result.room.users.Sam, final.users.Sam)
  assert.equal(result.room.rule, config.rule)
  assert.equal(await vote(back, 1, 1), false)
})

test('quitter annule la reprise et une salle recréée ne restaure jamais un ancien élève', async t => {
  const { create, join, connect } = await classroom(t)
  const host = await create()
  const alex = await join()
  await start(host, alex)
  const removed = change(host, s => !s.users.Alex)
  alex.emit('leaveRoom', 'A')
  await removed
  assert.equal((await alex.resume(alex.ticket)).ok, false)
  host.emit('leaveRoom', 'A')
  assert.equal(await vote(host, 1, 1), false)
  const host2 = await create()
  const next = await join()
  await start(host2, next)
  await next.interrupt()
  const back = await connect()
  assert.equal((await back.resume(alex.ticket)).ok, false)
  const gone = change(host2, s => !s.users.Alex)
  back.emit('leaveRoom', 'A', next.ticket)
  await gone
  assert.equal((await back.resume(next.ticket)).ok, false)
})

test('une salle préparée sans poste restant est libérée à l’expiration', async t => {
  const { create, join, advance } = await classroom(t)
  const host = await create({ autoRun: true, acceptedImages: [cards[0]] })
  const alex = await join()
  await start(host, alex)
  await alex.interrupt()
  await host.interrupt()
  advance(120000)
  await create()
})

for (const autoRun of [false, true]) {
  const mode = autoRun ? 'préparé' : 'manuel'
  const options = { autoRun, acceptedImages: autoRun ? [cards[0]] : [] }

  test(mode + ' : le retour du maître à 119 999 ms restaure les votes et impose une reprise explicite', async t => {
    const { create, join, connect, advance } = await classroom(t)
    const host = await create(options)
    const alex = await join()
    const sam = await join('Sam')
    const initial = await start(host, alex)
    const label = initial.currentImage === cards[0] ? 1 : -1
    assert.ok(host.ticket.token)
    assert.notEqual(host.ticket.token, alex.ticket.token)
    assert.ok(!JSON.stringify(initial).includes(host.ticket.token))
    if (!autoRun) assert.ok(await vote(host, 1, label))
    assert.ok(await vote(alex, 1, label))
    advance(3250)
    const waiting = change(alex, s => s.hostAwaySeconds === 120)
    await host.interrupt()
    const frozen = await waiting
    assert.equal(frozen.paused, true)
    assert.equal(frozen.timer, 7)
    assert.equal(frozen.rule, '')
    assert.equal(await vote(sam, 1, 1), false)
    const countdown = receive(alex, 'hostTimer')
    advance(119999)
    assert.deepEqual(await countdown, [1, 1])
    const other = await connect()
    assert.equal((await other.resume({ ...host.ticket, token: sam.ticket.token })).ok, false)
    sam.emit('pause', 'A', false)
    sam.emit('endGame', 'A')
    const resumed = change(alex, s => s.hostAwaySeconds === 0)
    const back = await connect()
    const result = await back.resume(host.ticket)
    assert.ok(result.ok)
    assert.deepEqual(await resumed, result.room)
    assert.equal(result.room.paused, true)
    assert.equal(result.room.timer, 7)
    assert.equal(result.room.currentImage, initial.currentImage)
    assert.equal(result.vote, autoRun ? null : label)
    assert.equal((await other.resume(host.ticket)).ok, false)
    advance(200000)
    const active = change(alex, s => !s.paused)
    back.emit('pause', 'A', false)
    assert.equal((await active).timer, 7)
    assert.equal(await vote(alex, 1, -label), false)
    if (!autoRun) assert.equal(await vote(back, 1, -label), false)
    const lastSecond = receive(alex, 'timer')
    advance(6749)
    assert.deepEqual(await lastSecond, [1, 1])
    const scored = change(alex, s => s.roundId === 2)
    advance(1)
    const second = await scored
    assert.deepEqual(second.users.Alex.allScores, [100])
    assert.deepEqual(second.users.Sam.allScores, [0])
  })

  test(mode + ' : à 120 secondes le bilan exclut le tour ouvert et conserve les scores IA', async t => {
    const { create, join, connect, advance } = await classroom(t)
    const host = await create({ ...options, hasAI: true })
    const student = await join()
    const initial = await start(host, student)
    const label = initial.currentImage === cards[0] ? 1 : -1
    const scored = change(student, s => s.roundId === 2)
    if (!autoRun) await vote(host, 1, label)
    await vote(student, 1, label)
    const second = await scored
    host.emit('aiComputing', 'A', 2, true)
    assert.ok(await vote(host, 2, 1, true))
    const hold = change(student, s => s.hostAwaySeconds === 120)
    await host.interrupt()
    await hold
    advance(119999)
    const snapshot = receive(student)
    student.emit('requestRoomData')
    const before = await snapshot
    assert.equal(before.rule, '')
    assert.equal(before.hostAwaySeconds, 1)
    assert.equal(before.hasFinished, false)
    const end = change(student, s => s.hasFinished)
    advance(1)
    const result = await end
    assert.equal(result.rule, config.rule)
    assert.equal(result.timer, 0)
    assert.equal(result.hostAwaySeconds, 0)
    assert.equal(result.currentImage, null)
    assert.deepEqual(result.history, second.history)
    assert.deepEqual(result.users.Alex, second.users.Alex)
    assert.deepEqual(result.users['Eleus-IA'], second.users['Eleus-IA'])
    const late = await connect()
    assert.equal((await late.resume(host.ticket)).ok, false)
  })

  test(mode + ' : quitter volontairement en pause publie le bilan sans délai', async t => {
    const { create, join, connect } = await classroom(t)
    const host = await create(options)
    const student = await join()
    await start(host, student)
    const hold = change(student, s => s.paused)
    host.emit('pause', 'A', true)
    await hold
    const end = change(student, s => s.hasFinished)
    host.emit('leaveRoom', 'A')
    const result = await end
    assert.equal(result.rule, config.rule)
    assert.deepEqual(result.history, [])
    assert.equal(result.hostAwaySeconds, 0)
    assert.equal((await (await connect()).resume(host.ticket)).ok, false)
  })
}

test('Le maître retrouve son vote IA déjà accepté, même si sa valeur est zéro', async t => {
  const { create, join, connect } = await classroom(t)
  const host = await create({ hasAI: true })
  const alex = await join()
  await start(host, alex)
  const next = change(alex, s => s.roundId === 2)
  await vote(alex, 1, 1)
  await vote(host, 1, 1)
  await next
  assert.ok(await vote(host, 2, 0, true))
  await host.interrupt()
  const back = await connect()
  const result = await back.resume(host.ticket)
  assert.equal(result.aiVoted, true)
  const running = change(alex, s => !s.paused)
  back.emit('pause', 'A', false)
  await running
  assert.equal(await vote(back, 2, 0.9, true), false)
  const scored = change(alex, s => s.roundId === 3)
  await vote(alex, 2, 1)
  await vote(back, 2, -1)
  assert.deepEqual((await scored).users['Eleus-IA'].allScores, [null, 0])
})

test('Une pause antérieure à la coupure conserve la fraction de seconde restante', async t => {
  const { create, join, connect, advance } = await classroom(t)
  const host = await create()
  const alex = await join()
  await start(host, alex)
  advance(9999)
  const hold = change(alex, s => s.paused)
  host.emit('pause', 'A', true)
  await hold
  advance(5000)
  await host.interrupt()
  advance(119999)
  const back = await connect()
  assert.ok((await back.resume(host.ticket)).ok)
  const running = change(alex, s => !s.paused)
  back.emit('pause', 'A', false)
  assert.equal((await running).timer, 1)
  const expired = receive(alex, 'timer')
  advance(1)
  assert.deepEqual(await expired, [1, 0])
})

for (const autoRun of [false, true]) {
  test('les demandes de pause et de reprise répétées gardent leur état et leur échéance (préparé : '+autoRun+')', async t => {
    const { create, join, advance } = await classroom(t)
    const host = await create({ autoRun, acceptedImages: autoRun ? [cards[0]] : [] })
    const student = await join()
    await start(host, student)
    const changes = []
    student.on('gameUpdate', update => changes.push(update.paused))
    async function command(target) {
      const result = receive(host, 'gameUpdate')
      host.emit('pause', 'A', target)
      return result
    }
    advance(2500)
    const paused = change(student, s => s.paused)
    const first = await command(true)
    assert.equal((await paused).timer, 8)
    advance(6000)
    assert.deepEqual(await command(true), first)
    advance(5000)
    const resumed = change(student, s => !s.paused)
    const second = await command(false)
    assert.equal((await resumed).timer, 8)
    assert.deepEqual(await command(false), second)
    const last = receive(student, 'timer')
    advance(7499)
    assert.deepEqual(await last, [1, 1])
    assert.deepEqual(changes, [true, false])
    advance(1)
    assert.equal(await vote(student, 1, 1), false)
  })
}

test('une commande de pause incomplète ou non autorisée ne change pas le jeu', async t => {
  const { create, join } = await classroom(t)
  const host = await create()
  const student = await join()
  await start(host, student)
  const changes = []
  student.on('gameUpdate', update => changes.push(update.paused))
  student.emit('pause', 'A', true)
  assert.ok(await vote(student, 1, 1))
  host.emit('pause', 'B', true)
  host.emit('pause', 'A')
  for (const value of [0, 1, 'true', null, {}]) host.emit('pause', 'A', value)
  const snapshot = receive(host)
  host.emit('requestRoomData')
  assert.equal((await snapshot).paused, false)
  assert.deepEqual(changes, [])
})

test('La vérification privée distingue le centre du silence sans modifier les zéros du classement', async t => {
  const { create, join, advance } = await classroom(t)
  const host = await create()
  const student = await join()
  const silent = await join('Sam')
  const receipt = (s, round) => request(s, 'voteReceipt', 'A', round)
  await start(host, student)
  assert.equal(await receipt(student, 1), false)
  assert.ok(await vote(student, 1, 0))
  assert.equal(await receipt(student, 1), true)
  assert.equal(await receipt(silent, 1), false)
  assert.equal(await receipt(host, 1), false)
  assert.equal(await request(student, 'voteReceipt', 'B', 1), false)
  assert.equal(await receipt(student, '1'), false)
  const scored = change(host, s => s.history.length === 1)
  await vote(host, 1, 1)
  advance(10000)
  const result = await scored
  assert.deepEqual(result.users.Alex, result.users.Sam)
  assert.equal(result.users.Alex.lastScore, 0)
  assert.equal(await receipt(student, 1), true)
  assert.equal(await receipt(silent, 1), false)
  assert.equal(await receipt(student, 2), false)
  assert.equal(await vote(silent, 1, 1), false)
  assert.equal(await receipt(silent, 1), false)
})

const progress = (host, roundId, received, expected) => receive(host, 'hostProgress',
  p => p.roundId === roundId && p.received === received && p.expected === expected)

test('25 élèves : seul le maître reçoit les compteurs, sans identités, votes ni instantané supplémentaire', async t => {
  const { create, join } = await classroom(t)
  const host = await create({ hasAI: true })
  const students = await Promise.all(Array.from({ length: 25 }, (_, i) => join('J' + i)))
  const seen = [], leaks = []
  host.on('hostProgress', p => seen.push(p))
  for (const s of students) s.on('hostProgress', p => leaks.push(p))
  const initial = progress(host, 1, 0, 25)
  await start(host, students[0])
  assert.deepEqual(await initial, { roundId: 1, totalImages: 3, received: 0, expected: 25 })
  const snapshots = []
  host.on('updateRoomData', s => snapshots.push(s))
  host.on('gameUpdate', s => snapshots.push(s))
  const partial = progress(host, 1, 17, 25)
  for (const student of students.slice(0, 17)) assert.ok(await vote(student, 1, 0))
  await partial
  assert.equal(await vote(students[0], 1, -1), false)
  const full = progress(host, 1, 25, 25)
  await Promise.all(students.slice(17).map(s => vote(s, 1, 0.7)))
  await full
  assert.deepEqual(seen, Array.from({ length: 26 }, (_, received) => ({
    roundId: 1, totalImages: 3, received, expected: 25
  })))
  assert.equal(snapshots.length, 0)
  const fresh = progress(host, 2, 0, 25)
  await vote(host, 1, 1)
  await fresh
  assert.ok(await vote(host, 2, -0.75, true))
  assert.ok(await vote(host, 2, 1))
  const onlyOne = progress(host, 2, 1, 25)
  assert.ok(await vote(students[0], 2, 0))
  await onlyOne
  assert.equal(seen.length, 28)
  assert.deepEqual(leaks, [])
})

test('Le compteur suit coupures, retours, votes conservés, départs et image passée', async t => {
  const { create, join, connect } = await classroom(t)
  const host = await create()
  const sam = await join('Sam')
  const alex = await join()
  await start(host, sam)
  const one = progress(host, 1, 1, 2)
  await vote(sam, 1, 0)
  await one
  const retained = progress(host, 1, 1, 2)
  await sam.interrupt()
  await retained
  const alone = progress(host, 1, 1, 1)
  await alex.interrupt()
  await alone
  const both = progress(host, 1, 1, 2)
  const alexBack = await connect()
  assert.ok((await alexBack.resume(alex.ticket)).ok)
  await both
  const next = progress(host, 2, 0, 1)
  assert.ok(await skip(host, 1))
  await next
  const pause = change(alexBack, r => r.paused)
  await host.interrupt()
  await pause
  const hostBack = await connect()
  const frozen = progress(hostBack, 2, 0, 1)
  assert.ok((await hostBack.resume(host.ticket)).ok)
  await frozen
  const none = progress(hostBack, 2, 0, 0)
  alexBack.emit('leaveRoom', 'A')
  await none
  const samBack = await connect()
  const connected = progress(hostBack, 2, 0, 1)
  assert.ok((await samBack.resume(sam.ticket)).ok)
  await connected
  const snapshot = progress(hostBack, 2, 0, 1)
  hostBack.emit('requestRoomData')
  assert.equal((await snapshot).totalImages, 3)
})

test('Une correction automatique, une échéance ou une pause à la frontière changent le numéro et réinitialisent le compteur', async t => {
  const { create, join, advance } = await classroom(t, [...cards, 'four.png'])
  const host = await create({ autoRun: true, acceptedImages: [cards[0]] })
  const s = await join('Eleus-IA2')
  await start(host, s)
  const second = progress(host, 2, 0, 1)
  assert.ok(await vote(s, 1, 0))
  await second
  const third = progress(host, 3, 0, 1)
  advance(10000)
  await third
  const last = progress(host, 4, 0, 1)
  advance(10000, false)
  host.emit('pause', 'A', true)
  assert.equal((await last).totalImages, 4)
  assert.equal(await vote(s, 4, 1), false)
})

const withdraw = (s, roundId, roomId = 'A') => request(s, 'withdrawDecision', roomId, roundId)

test('Retirer le choix conserve les votes humains et IA et ne publie que la décision finale', async t => {
  const { create, join, advance } = await classroom(t)
  const host = await create({ hasAI: true })
  const sam = await join('Sam')
  const lou = await join('Lou')
  await start(host, sam)
  const second = change(sam, r => r.roundId === 2)
  await vote(host, 1, 1)
  await vote(sam, 1, 0)
  await vote(lou, 1, 0)
  const before = await second
  const updates = []
  sam.on('gameUpdate', u => updates.push(u))
  assert.ok(await vote(host, 2, 0.5, true))
  assert.ok(await vote(sam, 2, 1))
  assert.ok(await vote(host, 2, -1))
  assert.equal(await vote(host, 2, 1), false)
  assert.ok(await request(host, 'voteReceipt', 'A', 2))
  advance(2500)
  assert.ok(await withdraw(host, 2))
  assert.equal(await request(host, 'voteReceipt', 'A', 2), false)
  assert.equal(await withdraw(host, 2), false)
  assert.equal(await vote(sam, 2, -1), false)
  assert.equal(await vote(host, 2, -1, true), false)
  assert.ok(await vote(lou, 2, 1))
  const snapshot = receive(sam)
  sam.emit('requestRoomData')
  const open = await snapshot
  assert.equal(open.timer, 8)
  assert.equal(open.currentImage, before.currentImage)
  assert.deepEqual(open.history, before.history)
  assert.deepEqual(open.users, before.users)
  assert.equal(updates.length, 0)
  const published = change(sam, r => r.roundId === 3)
  assert.ok(await vote(host, 2, 1))
  const after = await published
  assert.equal(updates.length, 1)
  assert.deepEqual(after.history[1], { image: before.currentImage, label: 1 })
  assert.deepEqual(after.users.Sam.allScores, [0, 100])
  assert.deepEqual(after.users.Lou.allScores, [0, 100])
  assert.deepEqual(after.users['Eleus-IA'].allScores, [null, 50])
})

test('Un retrait juste avant zéro laisse le maître corriger après le délai sans rouvrir les votes', async t => {
  const { create, join, advance } = await classroom(t)
  const host = await create()
  const player = await join()
  await start(host, player)
  assert.ok(await vote(host, 1, -1))
  advance(9999, false)
  const lastSecond = receive(player, 'timer')
  assert.ok(await withdraw(host, 1))
  assert.deepEqual(await lastSecond, [1, 1])
  const expired = receive(player, 'timer')
  advance(1)
  assert.deepEqual(await expired, [1, 0])
  assert.equal(await vote(player, 1, 1), false)
  const next = change(player, r => r.roundId === 2)
  assert.ok(await vote(host, 1, 1))
  assert.equal((await next).history[0].label, 1)
})

test('À l’échéance, la publication précède un retrait même avant le prochain tick', async t => {
  const { create, join, advance } = await classroom(t)
  const host = await create()
  const student = await join()
  await start(host, student)
  assert.ok(await vote(host, 1, -1))
  advance(10000, false)
  const published = change(student, r => r.roundId === 2)
  assert.equal(await withdraw(host, 1), false)
  assert.equal((await published).history[0].label, -1)
  assert.ok(await vote(host, 2, 1))
  assert.equal(await withdraw(host, 1), false)
  assert.equal(await vote(host, 2, -1), false)
})

test('Une dernière réponse reçue avant le retrait clôt définitivement le tour et protège le suivant', async t => {
  const { create, join } = await classroom(t, cards.slice(0, 2))
  const host = await create()
  const student = await join()
  await start(host, student)
  for (const id of [1, 2]) {
    const closed = change(student, r => r.history.length === id)
    assert.ok(await vote(host, id, 1))
    if (id === 2) assert.equal(await withdraw(host, 1), false)
    assert.ok(await vote(student, id, 1))
    assert.equal(await withdraw(host, id), false)
    const result = await closed
    assert.equal(result.users.Alex.totalScore, 100 * id)
    assert.equal(result.hasFinished, id === 2)
  }
})

test('Seul le maître actif peut retirer sa décision manuelle sur le tour ouvert', async t => {
  const { create, join, connect } = await classroom(t)
  const host = await create()
  const student = await join()
  const prepared = await create({ roomId: 'B', autoRun: true, acceptedImages: [cards[0]] })
  const other = await join('Sam', 'B')
  assert.equal(await withdraw(host, 0), false)
  await start(host, student)
  await start(prepared, other, 'B')
  assert.equal(await withdraw(host, 1), false)
  assert.ok(await vote(host, 1, 1))
  assert.equal(await withdraw(student, 1), false)
  assert.equal(await withdraw(prepared, 1), false)
  assert.equal(await withdraw(prepared, 1, 'B'), false)
  assert.equal(await withdraw(host, 2), false)
  assert.equal(await withdraw(host, '1'), false)
  const pause = change(student, r => r.paused)
  host.emit('pause', 'A', true)
  await pause
  assert.equal(await withdraw(host, 1), false)
  await host.interrupt()
  const back = await connect()
  assert.equal((await back.resume(host.ticket)).vote, 1)
  const resumed = change(student, r => !r.paused)
  back.emit('pause', 'A', false)
  await resumed
  assert.ok(await withdraw(back, 1))
  await back.interrupt()
  const again = await connect()
  assert.equal((await again.resume(host.ticket)).vote, null)
})

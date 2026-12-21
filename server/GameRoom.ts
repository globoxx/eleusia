import type { CreateRoom, GameUpdate, ImageSets, RoomData, User } from '../src/protocol'

const AI = 'Eleus-IA'

function newUser(): User {
  return { totalScore: 0, lastScore: null, allScores: [] }
}

function validName(pseudo: string): boolean {
  return pseudo.length > 0 && pseudo.length <= 15
}

// The deck, votes and unannounced labels stay on the server. Only state is published.
export class GameRoom {
  readonly state: RoomData
  private readonly deck: string[]
  private readonly accepted: Set<string>
  private readonly votes = new Map<string, number>()
  private readonly rule: string
  private readonly sizeLimit: number
  private deadline = 0
  private pausedAt = 0
  private players: string[] = []

  static create(options: CreateRoom, sets: ImageSets): GameRoom | undefined {
    const { roomId, rule, pseudo, roundDuration, sizeLimit, imageSet, acceptedImages, hasAI, autoRun } = options
    if (!roomId || !rule || !validName(pseudo)) return
    if (typeof hasAI !== 'boolean' || typeof autoRun !== 'boolean') return
    if (hasAI && pseudo === AI) return
    if (!Number.isSafeInteger(roundDuration) || roundDuration < 1) return
    if (!Number.isSafeInteger(sizeLimit) || sizeLimit < 1) return
    if (typeof imageSet !== 'string' || !Array.isArray(acceptedImages)) return

    const images = sets[imageSet]
    if (!Array.isArray(images) || !images.length) return
    if (autoRun) {
      const accepted = new Set(acceptedImages)
      if (!accepted.size || accepted.size >= images.length) return
      const available = new Set(images)
      if (!acceptedImages.every(image => available.has(image))) return
    }
    return new GameRoom(options, images)
  }

  private constructor(options: CreateRoom, images: string[]) {
    const { pseudo, roundDuration, autoRun, hasAI } = options
    this.deck = [...images]
    this.accepted = new Set(options.acceptedImages)
    this.rule = options.rule
    this.sizeLimit = options.sizeLimit
    const users: RoomData['users'] = Object.create(null)
    users[pseudo] = newUser()
    if (hasAI) users[AI] = newUser()

    this.state = {
      creator: pseudo, roundDuration, autoRun, hasAI, users,
      hasStarted: false, hasFinished: false, paused: false,
      timer: roundDuration, roundId: 0, currentImage: null, history: [], rule: ''
    }
  }

  get empty() {
    return !Object.keys(this.state.users).some(name => !this.state.hasAI || name !== AI)
  }

  update(): GameUpdate {
    const { roundId, currentImage, timer, paused, hasAI, hasFinished, rule, history, users } = this.state
    return {
      roundId, currentImage, timer, paused, hasAI, hasFinished, rule,
      completed: history.length,
      label: history.at(-1)?.label ?? null,
      scores: Object.fromEntries(Object.entries(users).map(([name, user]) => [name, user.lastScore]))
    }
  }

  join(pseudo: string): string | undefined {
    const { hasStarted, hasFinished, users } = this.state
    if (hasStarted || hasFinished) return 'Cette salle a déjà commencé ou est terminée.'
    if (!validName(pseudo)) return 'Choisissez un pseudo de 1 à 15 caractères.'
    if (users[pseudo]) return 'Ce pseudo existe déjà dans cette salle.'
    if (Object.keys(users).length - 1 >= this.sizeLimit) return 'Cette salle est déjà pleine.'
    users[pseudo] = newUser()
  }

  leave(pseudo: string, now: number) {
    const state = this.state
    delete state.users[pseudo]
    this.votes.delete(pseudo)
    if (state.hasFinished) return

    if (pseudo === state.creator) {
      if (!state.hasStarted || !state.autoRun) {
        this.finish()
        return
      }
      // The prepared labels survive the host, but the AI runs in their browser.
      if (state.hasAI) {
        delete state.users[AI]
        this.votes.delete(AI)
        state.hasAI = false
      }
      if (state.paused) this.togglePause(now)
    }
    this.players = this.players.filter(name => state.users[name])
    this.tick(now)
  }

  start(now: number) {
    if (this.state.hasStarted || this.state.hasFinished) return false
    this.state.hasStarted = true
    this.players = Object.keys(this.state.users).filter(name => name !== this.state.creator)
    this.nextImage(now)
    return true
  }

  finish() {
    const state = this.state
    state.hasFinished = true
    state.paused = false
    state.currentImage = null
    state.timer = 0
    state.rule = state.hasStarted ? this.rule : ''
  }

  private nextImage(now: number) {
    if (!this.deck.length) {
      this.finish()
      return
    }
    const state = this.state
    const index = Math.floor(Math.random() * this.deck.length)
    state.currentImage = this.deck.splice(index, 1)[0]
    state.roundId++
    state.timer = state.roundDuration
    this.deadline = now + state.roundDuration * 1000
    this.votes.clear()
  }

  togglePause(now: number) {
    const state = this.state
    if (!state.hasStarted || state.hasFinished) return false
    if (state.paused) {
      this.deadline += now - this.pausedAt
    } else {
      // A pause can arrive just after the deadline but before the clock's next tick.
      if (now >= this.deadline) {
        this.tick(now)
        if (state.hasFinished) return true
      }
      this.pausedAt = now
      state.timer = this.secondsLeft(now)
    }
    state.paused = !state.paused
    return true
  }

  vote(pseudo: string, roundId: number, value: number, ai: boolean, now: number) {
    const state = this.state
    if (!state.hasStarted || state.hasFinished || state.paused || roundId !== state.roundId) return false
    if (!Number.isFinite(value) || Math.abs(value) > 1 || typeof ai !== 'boolean') return false

    const correction = !ai && pseudo === state.creator
    if (ai && (pseudo !== state.creator || !state.hasAI)) return false
    if (correction && (state.autoRun || Math.abs(value) !== 1)) return false
    if (!correction && now >= this.deadline) return false

    const voter = ai ? AI : pseudo
    if (this.votes.has(voter)) return false
    this.votes.set(voter, value)
    return true
  }

  private secondsLeft(now: number) {
    return Math.max(0, Math.ceil((this.deadline - now) / 1000))
  }

  tick(now: number): 'round' | 'timer' | undefined {
    const state = this.state
    if (!state.currentImage || state.paused || state.hasFinished) return

    const previous = state.timer
    state.timer = this.secondsLeft(now)
    const label = state.autoRun
      ? (this.accepted.has(state.currentImage) ? 1 : -1)
      : this.votes.get(state.creator)

    // The host may still classify the image after the students' deadline.
    // An empty prepared game must not consume its entire deck on successive ticks.
    const expected = this.players.length + (state.autoRun ? 0 : 1)
    const allVoted = expected > 0 && this.votes.size === expected
    if ((label !== 1 && label !== -1) || (state.timer > 0 && !allVoted)) {
      return previous !== state.timer ? 'timer' : undefined
    }

    for (const pseudo of this.players) {
      const user = state.users[pseudo]
      const prediction = this.votes.get(pseudo) ?? 0
      const points = Math.round((1 - Math.abs(label - prediction)) * 100)
      user.totalScore += points
      user.lastScore = points
      user.allScores.push(points)
    }
    state.history.push({ image: state.currentImage, label })
    this.nextImage(now)
    return 'round'
  }
}

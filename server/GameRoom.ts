import { AI, pseudoError, resumeWindowMs, type CreateRoom, type GameUpdate, type HostProgress, type ImageSets, type RoomData, type User } from '../src/protocol'

function newUser(): User {
  return { totalScore: 0, lastScore: null, allScores: [] }
}

// The deck, votes and unannounced labels stay on the server. Only state is published.
export class GameRoom {
  readonly state: RoomData
  private readonly deck: string[]
  private readonly accepted: Set<string>
  private readonly votes = new Map<string, number>()
  // A lost acknowledgement can be checked even if the vote closed the round.
  private readonly lastVoteRound = new Map<string, number>()
  // Neither credentials nor uncorrected votes belong in a broadcast snapshot.
  private readonly tickets = new Map<string, string>()
  private readonly away = new Map<string, number>()
  private aiComputing = false
  private readonly rule: string
  private readonly sizeLimit: number
  private deadline = 0
  private pausedAt = 0
  private players: string[] = []

  static create(options: CreateRoom, sets: ImageSets, hostToken: string): GameRoom | undefined {
    const { roomId, rule, pseudo, roundDuration, sizeLimit, imageSet, acceptedImages, hasAI, autoRun } = options
    if (!roomId || !rule || pseudoError(pseudo)) return
    if (typeof hasAI !== 'boolean' || typeof autoRun !== 'boolean') return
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
    return new GameRoom(options, images, hostToken)
  }

  private constructor(options: CreateRoom, images: string[], hostToken: string) {
    const { pseudo, roundDuration, autoRun, hasAI } = options
    this.deck = [...images]
    this.accepted = new Set(options.acceptedImages)
    this.rule = options.rule
    this.sizeLimit = options.sizeLimit
    const users: RoomData['users'] = Object.create(null)
    users[pseudo] = newUser()
    this.tickets.set(pseudo, hostToken)
    if (hasAI) users[AI] = newUser()

    this.state = {
      creator: pseudo, roundDuration, autoRun, hasAI, users,
      hasStarted: false, hasFinished: false, paused: false, hostAwaySeconds: 0,
      timer: roundDuration, roundId: 0, currentImage: null, history: [], rule: ''
    }
  }

  get empty() {
    return !this.tickets.size
  }

  private expectedStudents() {
    // A vote made before disconnection still counts. Don't wait for an
    // absent student who has not voted for the current image.
    let count = this.tickets.size - 1
    for (const name of this.away.keys()) {
      if (name !== this.state.creator && !this.votes.has(name)) count--
    }
    return count
  }

  hostProgress(): HostProgress {
    const { creator, hasAI, roundId } = this.state
    return {
      roundId,
      totalImages: roundId + this.deck.length,
      received: this.votes.size - Number(this.votes.has(creator)) - Number(hasAI && this.votes.has(AI)),
      expected: this.expectedStudents()
    }
  }

  update(): GameUpdate {
    const { roundId, currentImage, timer, paused, hasAI, hasFinished, rule, history, users } = this.state
    return {
      roundId, currentImage, timer, paused, hasAI, hasFinished, rule,
      hostAwaySeconds: this.state.hostAwaySeconds,
      completed: history.length,
      label: history.at(-1)?.label ?? null,
      aiMissed: hasAI && users[AI].allScores.at(-1) === null,
      scores: Object.fromEntries(Object.entries(users).map(([name, user]) => [name, user.lastScore]))
    }
  }

  join(pseudo: string, token: string): string | undefined {
    const { hasStarted, hasFinished, users } = this.state
    if (hasStarted || hasFinished) return 'Cette salle a déjà commencé ou est terminée.'
    const error = pseudoError(pseudo)
    if (error) return error
    if (users[pseudo]) return 'Ce pseudo existe déjà dans cette salle.'
    if (Object.keys(users).length - 1 >= this.sizeLimit) return 'Cette salle est déjà pleine.'
    users[pseudo] = newUser()
    this.tickets.set(pseudo, token)
  }

  suspend(pseudo: string, now: number) {
    if (!this.state.hasStarted || this.state.hasFinished || !this.tickets.has(pseudo)) return false
    if (pseudo === this.state.creator) {
      // Preserve the original pause instant, including sub-second round time.
      this.setPaused(true, now)
      if (!this.state.hasFinished) this.state.hostAwaySeconds = resumeWindowMs / 1000
      this.aiComputing = false
    }
    this.away.set(pseudo, now + resumeWindowMs)
    return true
  }

  resume(pseudo: string, token: string, now: number) {
    if (typeof token !== 'string' || this.tickets.get(pseudo) !== token) return 'denied'
    const deadline = this.away.get(pseudo)
    if (deadline === undefined) return 'busy'
    if (now >= deadline) return 'denied'
    this.away.delete(pseudo)
    if (pseudo === this.state.creator) this.state.hostAwaySeconds = 0
    return 'ok'
  }

  currentVote(pseudo: string) {
    return this.state.hasFinished ? null : this.votes.get(pseudo) ?? null
  }

  receivedVote(pseudo: string, roundId: number) {
    if (pseudo === this.state.creator) {
      return this.state.roundId === roundId && this.currentVote(pseudo) !== null
    }
    return Number.isSafeInteger(roundId) && this.lastVoteRound.get(pseudo) === roundId
  }

  withdrawDecision(roundId: number, now: number) {
    const state = this.state
    if (!state.currentImage || state.autoRun || state.paused || state.roundId !== roundId ||
        now >= this.deadline) return false
    return this.votes.delete(state.creator)
  }

  expireSeats(now: number) {
    let changed = false
    for (const [pseudo, deadline] of this.away) {
      if (now < deadline) continue
      this.remove(pseudo)
      if (pseudo === this.state.creator) this.finish()
      changed = true
    }
    if (changed) this.players = this.players.filter(name => this.state.users[name])
    return changed
  }

  private remove(pseudo: string) {
    this.away.delete(pseudo)
    this.tickets.delete(pseudo)
    this.votes.delete(pseudo)
    this.lastVoteRound.delete(pseudo)
    // A student returning to a finished game must see the same final ranking.
    if (!this.state.hasFinished || pseudo === this.state.creator) delete this.state.users[pseudo]
  }

  leave(pseudo: string, now: number) {
    const state = this.state
    this.remove(pseudo)
    if (state.hasFinished) return

    if (pseudo === state.creator) return this.finish()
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
    state.hostAwaySeconds = 0
    state.currentImage = null
    state.timer = 0
    state.rule = state.hasStarted ? this.rule : ''
  }

  private nextImage(now: number) {
    this.votes.clear()
    this.aiComputing = false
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
  }

  skipRound(roundId: number, now: number) {
    const state = this.state
    if (!state.currentImage || state.roundId !== roundId || state.autoRun || state.paused ||
        this.votes.has(state.creator)) return false

    // Leave the history, totals and chart untouched. The Tour column has no result.
    for (const pseudo of this.players) state.users[pseudo].lastScore = null
    this.nextImage(now)
    return true
  }

  setPaused(paused: boolean, now: number) {
    const state = this.state
    if (typeof paused !== 'boolean' || paused === state.paused ||
        !state.hasStarted || state.hasFinished || this.away.has(state.creator)) return false
    if (!paused) {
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
    state.paused = paused
    return true
  }

  setAIComputing(roundId: number, computing: boolean) {
    const state = this.state
    if (!state.hasAI || !state.currentImage || !state.history.length || state.roundId !== roundId ||
        typeof computing !== 'boolean' || this.votes.has(AI)) return false
    this.aiComputing = computing
    return true
  }

  vote(pseudo: string, roundId: number, value: number, ai: boolean, now: number) {
    const state = this.state
    if (!state.hasStarted || state.hasFinished || state.paused || roundId !== state.roundId) return false
    if (!Number.isFinite(value) || Math.abs(value) > 1 || typeof ai !== 'boolean') return false

    const correction = !ai && pseudo === state.creator
    if (ai && (pseudo !== state.creator || !state.hasAI || !state.history.length)) return false
    if (correction && (state.autoRun || Math.abs(value) !== 1)) return false
    if (!correction && now >= this.deadline) return false

    const voter = ai ? AI : pseudo
    if (this.votes.has(voter)) return false
    this.votes.set(voter, value)
    if (!ai && !correction) this.lastVoteRound.set(voter, roundId)
    return true
  }

  private secondsLeft(now: number) {
    return Math.max(0, Math.ceil((this.deadline - now) / 1000))
  }

  tick(now: number): 'round' | 'timer' | 'hostTimer' | undefined {
    const state = this.state
    const until = this.away.get(state.creator)
    if (until !== undefined && !state.hasFinished) {
      const remaining = Math.max(0, Math.ceil((until - now) / 1000))
      if (state.hostAwaySeconds === remaining) return
      state.hostAwaySeconds = remaining
      return 'hostTimer'
    }
    if (!state.currentImage || state.paused || state.hasFinished) return

    const previous = state.timer
    state.timer = this.secondsLeft(now)
    const label = state.autoRun
      ? (this.accepted.has(state.currentImage) ? 1 : -1)
      : this.votes.get(state.creator)

    // The host may still classify the image after the students' deadline.
    // An empty prepared game must not consume its entire deck on successive ticks.
    // Only wait for an actual computation. Observation, downloads and failures
    // must not extend a round once all humans have answered.
    const includeAI = state.hasAI && (this.aiComputing || this.votes.has(AI))
    const expected = this.expectedStudents() + Number(!state.autoRun) + Number(includeAI)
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
      user.allScores.push(state.hasAI && pseudo === AI && !this.votes.has(AI) ? null : points)
    }
    state.history.push({ image: state.currentImage, label })
    this.nextImage(now)
    return 'round'
  }
}

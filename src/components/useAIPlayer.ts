import { useEffect, useRef, useState } from 'react'
import type { GameSocket, RoomData } from '../protocol'
import type { RestoredRound } from '../seatRecovery'
import type AIModel from './AIModel'
import { moduleLoader } from './moduleLoader'

type Round = Pick<RoomData, 'roundId' | 'currentImage' | 'history' | 'paused' | 'timer'>
export type AIStatus = 'observing' | 'loading' | 'computing' | 'voted' | 'missed'
type PendingPrediction = {
    roundId: number
    computing?: boolean
    result: Promise<number | undefined>
}

const importModel = moduleLoader('AIModel', () => import('./AIModel'))

export default function useAIPlayer(socket: GameSocket, room: string, enabled: boolean, roomData: Round,
    imageReady: boolean, restored?: RestoredRound) {
    const { roundId, currentImage, history, paused, timer } = roomData
    const alreadyVoted = restored?.roundId === roundId && restored.aiVoted
    const open = enabled && imageReady && !paused && timer > 0 && !alreadyVoted
    const suspended = paused || !socket.connected
    const pending = useRef<PendingPrediction | undefined>(undefined)
    const sent = useRef<{ roundId: number, connection?: string } | undefined>(undefined)
    const moduleRef = useRef<ReturnType<typeof importModel> | undefined>(undefined)
    const clock = useRef<{ roundId: number, remainingMs: () => number } | undefined>(undefined)
    const [activity, setActivity] = useState<{ roundId: number, status: AIStatus }>()

    // Count image loading, model warm-up and any earlier fit against this
    // round. Coarse timer updates must not give a running clock extra time.
    useEffect(() => {
        if (!enabled) return
        const previous = clock.current
        const remaining = previous?.roundId === roundId
            ? Math.min(previous.remainingMs(), timer * 1000) : timer * 1000
        const deadline = performance.now() + remaining
        clock.current = { roundId, remainingMs: suspended ? () => remaining : () => deadline - performance.now() }
    }, [enabled, room, roundId, timer, suspended])

    useEffect(() => {
        if (!enabled) return
        let active = true
        let model: typeof AIModel | undefined
        // One pair of download attempts per game, independent of the number
        // of rounds. Model initialization can still recover on a later round.
        moduleRef.current = importModel()
        moduleRef.current.then(module => {
            if (!active) return
            model = module.default
            return model.initialize()
        }).catch(error => console.error('Error initializing model:', error))
        return () => {
            active = false
            clock.current = undefined
            pending.current = undefined
            sent.current = undefined
            void model?.dispose()
            moduleRef.current = undefined
        }
    }, [enabled, room])

    useEffect(() => {
        if (!open || !currentImage || !history.length) return
        if (sent.current?.roundId === roundId && sent.current.connection === socket.id) return

        // One training run per image, even if the room pauses or participants leave.
        // Queue it behind the previous fit, which cannot be interrupted mid-epoch.
        if (pending.current?.roundId !== roundId) {
            const previous = pending.current?.result ?? Promise.resolve()
            const remainingMs = () => clock.current?.roundId === roundId ? clock.current.remainingMs() : 0
            const result = previous.then(async () => {
                if (remainingMs() <= 0) return
                if (!moduleRef.current) return
                const { default: model } = await moduleRef.current
                if (remainingMs() <= 0) return
                await model.initialize()
                if (pending.current?.roundId !== roundId || remainingMs() <= 0) return
                // Do not reserve time for the network download or an earlier fit.
                setActivity({ roundId, status: 'computing' })
                pending.current.computing = true
                if (socket.connected) socket.emit('aiComputing', room, roundId, true)
                const trained = await model.trainModel(
                    history.map(turn => turn.image),
                    history.map(turn => turn.label === 1 ? 1 : 0),
                    remainingMs
                )
                if (!trained || remainingMs() <= 0) return
                const prediction = await model.predictImage(currentImage)
                if (remainingMs() <= 0) return
                const value = Number((prediction[1] * 2 - 1).toFixed(2))
                if (!Number.isFinite(value) || Math.abs(value) > 1) throw new Error('Prédiction invalide')
                return value
            }).catch(error => {
                console.error('Error predicting image:', error)
                return undefined
            })
            pending.current = { roundId, result }
        } else if (pending.current.computing && restored?.roundId === roundId && socket.connected) {
            // Re-establish the wait for a computation that survived the interruption.
            socket.emit('aiComputing', room, roundId, true)
        }

        // A paused round can reuse its prediction on resume. Expired rounds cannot vote.
        let active = true
        pending.current.result.then(value => {
            if (!active || !socket.connected) return
            if (value === undefined) {
                setActivity({ roundId, status: 'missed' })
                socket.emit('aiComputing', room, roundId, false)
                return
            }
            const submission = { roundId, connection: socket.id }
            sent.current = submission
            socket.emit('vote', room, roundId, value, true, accepted => {
                if (sent.current !== submission) return
                if (!accepted) sent.current = undefined
                if (active) setActivity({ roundId, status: accepted ? 'voted' : 'missed' })
            })
        })
        return () => { active = false }
    }, [open, currentImage, history, roundId, room, socket, restored])

    if (!enabled) return
    if (!history.length) return 'observing'
    if (alreadyVoted || (activity?.roundId === roundId && activity.status === 'voted')) return 'voted'
    if (!timer) return 'missed'
    return activity?.roundId === roundId ? activity.status : 'loading'
}

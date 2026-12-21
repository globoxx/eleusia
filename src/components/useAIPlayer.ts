import { useEffect, useRef } from 'react'
import type { GameSocket, RoomData } from '../protocol'
import type AIModel from './AIModel'

type Round = Pick<RoomData, 'roundId' | 'currentImage' | 'history' | 'paused' | 'timer'>
type PendingPrediction = {
    roundId: number
    result: Promise<number | undefined>
}

// Coalesce simultaneous warm-up and prediction requests. A failed chunk
// download can still be retried on the next round.
let modulePromise: Promise<typeof AIModel> | undefined
function loadModel() {
    modulePromise ??= import('./AIModel').then(module => module.default).catch(error => {
        modulePromise = undefined
        throw error
    })
    return modulePromise
}

export default function useAIPlayer(socket: GameSocket, room: string, enabled: boolean, roomData: Round) {
    const { roundId, currentImage, history, paused, timer } = roomData
    const open = enabled && !paused && timer > 0
    const pending = useRef<PendingPrediction | undefined>(undefined)
    const sent = useRef<number | undefined>(undefined)
    const modelRef = useRef<typeof AIModel | undefined>(undefined)

    useEffect(() => {
        if (!enabled) return
        let active = true
        loadModel().then(model => {
            if (!active) return
            modelRef.current = model
            return modelRef.current.initialize()
        }).catch(error => console.error('Error initializing model:', error))
        return () => {
            active = false
            pending.current = undefined
            sent.current = undefined
            void modelRef.current?.dispose()
            modelRef.current = undefined
        }
    }, [enabled, room])

    useEffect(() => {
        if (!open || !currentImage || !history.length || sent.current === roundId) return

        // One training run per image, even if the room pauses or participants leave.
        // Queue it behind the previous fit, which cannot be interrupted mid-epoch.
        if (pending.current?.roundId !== roundId) {
            const previous = pending.current?.result ?? Promise.resolve()
            const result = previous.then(async () => {
                if (pending.current?.roundId !== roundId) return
                const model = modelRef.current ?? await loadModel()
                if (pending.current?.roundId !== roundId) return
                modelRef.current = model
                await model.initialize()
                if (pending.current?.roundId !== roundId) return
                await model.trainModel(
                    history.map(turn => turn.image),
                    history.map(turn => turn.label === 1 ? 1 : 0)
                )
                if (pending.current?.roundId !== roundId) return
                const prediction = await model.predictImage(currentImage)
                return Number((prediction[1] * 2 - 1).toFixed(2))
            }).catch(error => {
                console.error('Error predicting image:', error)
                return undefined
            })
            pending.current = { roundId, result }
        }

        // A paused round can reuse its prediction on resume. Expired rounds cannot vote.
        let active = true
        pending.current.result.then(value => {
            if (!active || value === undefined || !socket.connected) return
            sent.current = roundId
            socket.emit('vote', room, roundId, value, true, accepted => {
                if (!accepted && sent.current === roundId) sent.current = undefined
            })
        })
        return () => { active = false }
    }, [open, currentImage, history, roundId, room, socket])
}

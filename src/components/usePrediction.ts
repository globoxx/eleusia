import { useEffect, useState } from 'react'
import type { GameSocket } from '../protocol'
import type { RestoredRound } from '../seatRecovery'
import type { LastClick } from './roundClick'

type Receipt = {
    roundId: number
    connection?: string
    value: number
    status: 'pending' | 'received' | 'rejected'
}

// Keep the receipt across the image change. The correction can arrive in the
// same render as the acknowledgement, or while that acknowledgement is lost.
export default function usePrediction(socket: GameSocket, room: string, roundId: number,
    lastClick: LastClick, zeroPoints: boolean, restored?: RestoredRound) {
    const [receipt, setReceipt] = useState<Receipt>()
    const active = receipt?.connection === socket.id ? receipt : undefined

    function settle(request: Receipt, received: boolean) {
        setReceipt(current => current === request
            ? { ...request, status: received ? 'received' : 'rejected' } : current)
    }

    function sendPrediction(value: number) {
        const request: Receipt = { roundId, connection: socket.id, value, status: 'pending' }
        const click = lastClick.current
        setReceipt(request)
        socket.emit('vote', room, roundId, value, false, received => {
            if (!received && lastClick.current === click) lastClick.current = null
            settle(request, received)
        })
    }

    useEffect(() => {
        if (active?.status !== 'pending' || !socket.connected) return
        const check = () => {
            if (socket.connected && socket.id === active.connection) {
                socket.emit('voteReceipt', room, active.roundId, received => settle(active, received))
            }
        }
        if (roundId !== active.roundId) {
            if (zeroPoints && active.roundId === roundId - 1) check()
            return
        }
        const timer = window.setTimeout(check, 3000)
        return () => window.clearTimeout(timer)
    }, [active, room, roundId, socket, zeroPoints])

    function zeroLabel() {
        const previous = roundId - 1
        if (restored?.roundId === previous && restored.vote === 0) return 'Aucune idée'
        if (active?.roundId !== previous || active.status === 'rejected') return 'Sans réponse'
        if (active.status === 'received' && active.value === 0) return 'Aucune idée'
        // Don't guess if the server hasn't confirmed the result yet.
        return undefined
    }

    return {
        sendPrediction,
        status: active?.roundId === roundId ? active.status : undefined,
        zeroLabel: zeroPoints ? zeroLabel() : undefined
    }
}

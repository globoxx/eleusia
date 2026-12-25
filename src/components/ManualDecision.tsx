import { useEffect, useState, type MouseEvent } from 'react'
import CheckRounded from '@mui/icons-material/CheckRounded'
import CloseRounded from '@mui/icons-material/CloseRounded'
import EditOutlined from '@mui/icons-material/EditOutlined'
import type { GameSocket } from '../protocol'
import { beginClick, type LastClick } from './roundClick'

type Props = {
    socket: GameSocket
    room: string
    roundId: number
    disabled: boolean
    lastClick: LastClick
    initialVote?: number | null
}

// The parent keys this control by round and connection. Keep the chosen
// direction private, including while waiting for the server's acknowledgement.
export default function ManualDecision({ socket, room, roundId, disabled, lastClick, initialVote }: Props) {
    const [state, setState] = useState({ recorded: initialVote != null, pending: false })
    const locked = disabled || state.pending

    useEffect(() => {
        if (!state.pending) return
        // Reconcile a lost acknowledgement without replaying either command.
        const timer = window.setTimeout(() => {
            if (!socket.connected) return
            socket.emit('voteReceipt', room, roundId, recorded => {
                setState(current => current === state ? { recorded, pending: false } : current)
            })
        }, 3000)
        return () => window.clearTimeout(timer)
    }, [state, socket, room, roundId])

    function request(event: MouseEvent<HTMLButtonElement>, action: -1 | 1 | 'edit') {
        if (locked || !socket.connected || !beginClick(lastClick, event, roundId, action)) return
        const click = lastClick.current
        const pending = { recorded: state.recorded, pending: true }
        setState(pending)
        function acknowledge(accepted: boolean) {
            // A late edit can be refused because the next image is already
            // visible. Keep the pointer guard for that image in this case.
            if (!accepted && action !== 'edit' && lastClick.current === click) lastClick.current = null
            const recorded = accepted ? action !== 'edit' : state.recorded
            setState(current => current === pending ? { recorded, pending: false } : current)
        }
        if (action === 'edit') socket.emit('withdrawDecision', room, roundId, acknowledge)
        else socket.emit('vote', room, roundId, action, false, acknowledge)
    }

    return (
        <div className="game-decisions" aria-busy={state.pending}>
            {state.recorded ? (
                <button className="btn game-edit" disabled={locked} onClick={e => request(e, 'edit')}>
                    {state.pending ? <span className="game-spinner" aria-hidden="true" /> : <EditOutlined />}
                    Modifier mon choix
                </button>
            ) : (
                <>
                    <button className="btn game-no" onClick={e => request(e, -1)} disabled={locked}>
                        <CloseRounded />Refuser
                    </button>
                    <button className="btn game-yes" onClick={e => request(e, 1)} disabled={locked}>
                        <CheckRounded />Accepter
                    </button>
                </>
            )}
        </div>
    )
}

import { useEffect, useState, type MouseEvent } from 'react'
import { beginClick, type LastClick } from './roundClick'
import BrokenImageOutlined from '@mui/icons-material/BrokenImageOutlined'
import RefreshRounded from '@mui/icons-material/RefreshRounded'
import type { GameSocket } from '../protocol'

type Props = {
    image: string
    ready: boolean
    reconnecting?: boolean
    onReady: () => void
    skip?: { socket: GameSocket, room: string, roundId: number, paused: boolean, lastClick: LastClick }
}

// A slow request can still succeed while the recovery buttons are visible.
const recoveryDelay = 5000

export default function RoundImage({ image, ready, onReady, skip, reconnecting }: Props) {
    const [attempt, setAttempt] = useState(0)
    const [failed, setFailed] = useState(false)
    // A disconnect can lose the acknowledgement. Only lock the original socket.
    const [request, setRequest] = useState<{ connection?: string }>()
    const skipping = !!request && request.connection === skip?.socket.id

    useEffect(() => {
        if (ready || failed) return
        const timeout = window.setTimeout(() => setFailed(true), recoveryDelay)
        return () => window.clearTimeout(timeout)
    }, [attempt, ready, failed])

    function retry() {
        setFailed(false)
        setAttempt(n => n + 1)
    }

    function pass(event: MouseEvent<HTMLButtonElement>) {
        if (!skip || skip.paused || skipping || !skip.socket.connected) return
        if (!beginClick(skip.lastClick, event, skip.roundId, 'skip')) return
        const click = skip.lastClick.current
        setRequest({ connection: skip.socket.id })
        skip.socket.emit('skipRound', skip.room, skip.roundId, accepted => {
            if (!accepted) {
                if (skip.lastClick.current === click) skip.lastClick.current = null
                setRequest(undefined)
            }
        })
    }

    return (
        <div className="game-image">
            <img key={attempt} src={attempt ? image + '?retry=' + attempt : image}
                hidden={!ready} alt="À classer" onError={() => setFailed(true)}
                onLoad={event => {
                    if (event.currentTarget.naturalWidth > 0) onReady()
                    else setFailed(true)
                }} />
            {!ready && (failed ? (
                <div className="game-image-error">
                    <BrokenImageOutlined aria-hidden="true" />
                    <h2><span role="alert">Image indisponible</span></h2>
                    <button className="btn primary" disabled={skipping || reconnecting} onClick={retry}>
                        <RefreshRounded />Réessayer
                    </button>
                    {skip && (
                        <button className="btn" disabled={skipping || skip.paused} onClick={pass}>
                            Passer sans noter
                        </button>
                    )}
                </div>
            ) : (
                <div className="game-image-loading" role="progressbar" aria-label="Chargement de l’image" />
            ))}
        </div>
    )
}

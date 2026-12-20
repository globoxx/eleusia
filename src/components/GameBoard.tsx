import PhotoStrip from './PhotoStrip'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import Slider from '@mui/material/Slider'
import CheckRounded from '@mui/icons-material/CheckRounded'
import CloseRounded from '@mui/icons-material/CloseRounded'
import PauseRounded from '@mui/icons-material/PauseRounded'
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded'
import VisibilityRounded from '@mui/icons-material/VisibilityRounded'
import Header from './Header'
import './GameBoard.css'
import type { GameSocket, RoomData } from '../protocol'
import ImagesContainer from './ImagesContainer'
import UsersTable from './UsersTable'
import PointsFeedback from './Modals/PointsModal'
import Timer from './Timer'
import EndOfGameModal from './Modals/EndOfGameModal'
import type MyModel from './AIModel'

const marks = [
    { value: -1, label: 'Refuser' },
    { value: -0.5 },
    { value: 0, label: 'Aucune idée' },
    { value: 0.5 },
    { value: 1, label: 'Accepter' }
]

function useAIPlayer(socket: GameSocket, room: string, enabled: boolean, roomData: RoomData) {
    const { roundId, currentImage, history, paused, timer } = roomData
    const open = enabled && !paused && timer > 0
    const pending = useRef<{ roundId: number, result: Promise<number | undefined> }>()
    const sent = useRef<number>()
    const modelRef = useRef<typeof MyModel>()

    useEffect(() => {
        if (!enabled) return
        let active = true
        import('./AIModel').then(module => {
            if (!active) return
            modelRef.current = module.default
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
                // Retry a failed chunk request when a new round starts.
                const model = modelRef.current ?? (await import('./AIModel')).default
                if (pending.current?.roundId !== roundId) return
                modelRef.current = model
                await model.initialize()
                if (pending.current?.roundId !== roundId) return
                await model.trainModel(history.map(turn => turn.image), history.map(turn => turn.label === 1 ? 1 : 0))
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

type GameBoardProps = {
    socket: GameSocket
    pseudo: string
    room: string
    roomData: RoomData
    callbackLeaveRoom: () => void
}

type VoteProps = Pick<GameBoardProps, 'socket' | 'room'> & {
    roundId: number
    isCreator: boolean
    disabled: boolean
}

// The round key resets both the slider and submission lock before rendering a new image.
function RoundVote({ socket, room, roundId, isCreator, disabled }: VoteProps) {
    const [value, setValue] = useState(0)
    const [submitted, setSubmitted] = useState<number | null>(null)
    const locked = disabled || submitted !== null

    function submit(vote: number) {
        if (locked || !socket.connected) return
        setSubmitted(vote)
        socket.emit('vote', room, roundId, vote, false, accepted => {
            if (!accepted) setSubmitted(null)
        })
    }

    if (isCreator) {
        return (
            <div className="game-decisions">
                <button className="btn game-no" aria-pressed={submitted === -1} onClick={() => submit(-1)} disabled={locked}>
                    <CloseRounded />Refuser
                </button>
                <button className="btn game-yes" aria-pressed={submitted === 1} onClick={() => submit(1)} disabled={locked}>
                    <CheckRounded />Accepter
                </button>
            </div>
        )
    }

    return (
        <div className="game-prediction">
            <Slider
                aria-label="Prédiction"
                valueLabelDisplay="auto"
                disabled={locked}
                value={value}
                step={0.1}
                min={-1}
                max={1}
                marks={marks}
                track={false}
                onChange={(_, next) => { if (!locked && typeof next === 'number') setValue(next) }}
            />
            <button className="btn primary" onClick={() => submit(value)} disabled={locked}>
                Confirmer
            </button>
        </div>
    )
}

function Lobby({ socket, room, pseudo, roomData }: Omit<GameBoardProps, 'callbackLeaveRoom'>) {
    const { creator, users, autoRun, roundDuration } = roomData
    const isCreator = creator === pseudo
    return (
        <main className="game-board game-lobby">
            <section className="panel game-welcome">
                <div className="game-instructions">
                    <h2>{isCreator ? 'La salle est prête !' : 'En attendant le départ…'}</h2>
                    <p>
                        {isCreator
                            ? 'Partagez le code de la salle avec les joueurs. Démarrez la partie une fois tout le monde connecté.'
                            : 'Le maître du jeu va lancer la partie. Vous aurez ' + roundDuration + ' secondes pour classer chaque image.'}
                    </p>
                    {isCreator && (
                        <p className="game-duration">
                            {roundDuration} s par image · {autoRun ? 'Correction automatique' : 'Correction manuelle'}
                        </p>
                    )}
                </div>
                <PhotoStrip />
            </section>
            <aside className="game-side">
                {isCreator && (
                    <button className="btn primary" onClick={() => socket.emit('startGame', room)}>
                        <PlayArrowRounded />Démarrer la partie
                    </button>
                )}
                <UsersTable creator={creator} hasStarted={false} users={users} pseudo={pseudo} />
            </aside>
        </main>
    )
}

function GameBoard({ socket, pseudo, room, roomData, callbackLeaveRoom }: GameBoardProps) {
    const { creator, users, history, roundId, currentImage, paused, timer, hasStarted, hasFinished, autoRun } = roomData
    const isCreator = pseudo === creator
    const waiting = hasStarted && !hasFinished && timer === 0
    const last = history[history.length - 1]
    const player = users[pseudo]
    const accepted = useMemo(() => history.filter(turn => turn.label === 1).map(turn => turn.image).reverse(), [history])
    const refused = useMemo(() => history.filter(turn => turn.label === -1).map(turn => turn.image).reverse(), [history])

    useAIPlayer(socket, room, isCreator && roomData.hasAI && !hasFinished, roomData)

    const header = <Header room={room} onLeave={callbackLeaveRoom} />
    if (!hasStarted) {
        return (
            <>
                {header}
                <Lobby socket={socket} room={room} pseudo={pseudo} roomData={roomData} />
            </>
        )
    }

    return (
        <>
            {header}
            <main className="game-board">
                <div className="game-history-column" style={{
                    gridTemplateRows: [refused, accepted].map(images =>
                        `minmax(20%, ${Math.max(6, images.length)}fr)`
                    ).join(' ')
                }}>
                    <ImagesContainer images={refused} accepted={false} />
                    <ImagesContainer images={accepted} accepted />
                </div>
                <section className="panel game-round" aria-label="Image et prédiction">
                    <div className="game-round-meta">
                        <Timer remainingTime={timer} />
                        {(paused || waiting) && (
                            <div className="game-status" role="status">
                                {paused ? 'Partie en pause' : isCreator ? 'En attente de votre décision' : 'En attente du maître du jeu'}
                            </div>
                        )}
                    </div>
                    <div className="game-image">
                        {currentImage && <img key={roundId} src={currentImage} alt="À classer" />}
                    </div>
                    {isCreator && autoRun ? (
                        <p className="game-automatic">Les images sont classées automatiquement.</p>
                    ) : !hasFinished && (
                        <RoundVote
                            key={roundId}
                            socket={socket}
                            room={room}
                            roundId={roundId}
                            isCreator={isCreator}
                            disabled={paused || !currentImage || (waiting && !isCreator)}
                        />
                    )}
                </section>
                <aside className="game-side">
                    {isCreator ? !hasFinished && (
                        <div className="game-controls">
                            <button className="btn" onClick={() => socket.emit('pause', room)}>
                                {paused ? <><PlayArrowRounded />Reprendre</> : <><PauseRounded />Pause</>}
                            </button>
                            <button className="btn primary" onClick={() => socket.emit('endGame', room)}>
                                <VisibilityRounded />Révéler la règle
                            </button>
                        </div>
                    ) : (
                        <section className="panel game-result">
                            {last && player?.lastScore != null && (
                                <PointsFeedback key={history.length} points={player.lastScore} accepted={last.label === 1} />
                            )}
                            <div className="game-score">
                                Mon score <strong>{player?.totalScore ?? 0} pts</strong>
                            </div>
                        </section>
                    )}
                    <UsersTable creator={creator} hasStarted users={users} pseudo={pseudo} />
                </aside>
            </main>
            {hasFinished && <EndOfGameModal roomData={roomData} pseudo={pseudo} onLeave={callbackLeaveRoom} />}
        </>
    )
}

export default GameBoard

import { useMemo, useState } from 'react'
import Slider from '@mui/material/Slider'
import CheckRounded from '@mui/icons-material/CheckRounded'
import CloseRounded from '@mui/icons-material/CloseRounded'
import PauseRounded from '@mui/icons-material/PauseRounded'
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded'
import VisibilityRounded from '@mui/icons-material/VisibilityRounded'
import type { GameSocket, RoomData } from '../protocol'
import Header from './Header'
import PhotoStrip from './PhotoStrip'
import ImagesContainer from './ImagesContainer'
import UsersTable from './UsersTable'
import PointsFeedback from './PointsFeedback'
import Timer from './Timer'
import EndOfGameModal from './Modals/EndOfGameModal'
import useAIPlayer from './useAIPlayer'
import './GameBoard.css'

const marks = [
    { value: -1, label: 'Refuser' },
    { value: -0.5 },
    { value: 0, label: 'Aucune idée' },
    { value: 0.5 },
    { value: 1, label: 'Accepter' }
]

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

// Both histories are displayed newest first, without reordering the source
// used by the classifier and the score chart.
function groupCorrections(history: RoomData['history']) {
    const accepted: string[] = []
    const refused: string[] = []
    for (let i = history.length - 1; i >= 0; i--) {
        const { image, label } = history[i]
        const group = label === 1 ? accepted : refused
        group.push(image)
    }
    return { accepted, refused }
}

export default function GameBoard({ socket, pseudo, room, roomData, callbackLeaveRoom }: GameBoardProps) {
    const { creator, users, history, roundId, currentImage, paused, timer, hasStarted, hasFinished, autoRun } = roomData
    const isCreator = pseudo === creator
    const waiting = hasStarted && !hasFinished && timer === 0
    const last = history[history.length - 1]
    const player = users[pseudo]
    const { accepted, refused } = useMemo(() => groupCorrections(history), [history])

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

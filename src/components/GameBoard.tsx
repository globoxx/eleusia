import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import useMediaQuery from '@mui/material/useMediaQuery'
import Slider from '@mui/material/Slider'
import CheckRounded from '@mui/icons-material/CheckRounded'
import RefreshRounded from '@mui/icons-material/RefreshRounded'
import AccessTimeRounded from '@mui/icons-material/AccessTimeRounded'
import ManualDecision from './ManualDecision'
import PauseRounded from '@mui/icons-material/PauseRounded'
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded'
import OutlinedFlagRounded from '@mui/icons-material/OutlinedFlagRounded'
import WifiOffRounded from '@mui/icons-material/WifiOffRounded'
import PeopleOutlined from '@mui/icons-material/PeopleOutlined'
import type { GameSocket, HostProgress, RoomData } from '../protocol'
import type { RestoredRound } from '../seatRecovery'
import Header from './Header'
import PhotoStrip from './PhotoStrip'
import ImagesContainer from './ImagesContainer'
import { beginClick, type LastClick } from './roundClick'
import RoundImage from './RoundImage'
import UsersTable from './UsersTable'
import Timer from './Timer'
import EndOfGameModal from './Modals/EndOfGameModal'
import CompactRanking from './Modals/CompactRanking'
import HostConfirmation, { type HostAction } from './Modals/HostConfirmation'
import useAIPlayer from './useAIPlayer'
import usePrediction from './usePrediction'
import './GameBoard.css'

const refuse = { value: -1, label: 'Refuser' }
const neutral = { value: 0, label: 'Aucune idée' }
const accept = { value: 1, label: 'Accepter' }
const marks = [refuse, { value: -0.5 }, neutral, { value: 0.5 }, accept]

type GameBoardProps = {
    socket: GameSocket
    pseudo: string
    room: string
    roomData: RoomData
    callbackLeaveRoom: () => void
    reconnecting?: boolean
    restored?: RestoredRound
    progress?: HostProgress
}

type VoteProps = Pick<GameBoardProps, 'socket' | 'room'> & {
    roundId: number
    isCreator: boolean
    disabled: boolean
    lastClick: LastClick
    initialVote?: number | null
    expired: boolean
    prediction: ReturnType<typeof usePrediction>
}

const pauseTimeout = 3000

// Keep the lock on the board when resizing moves the button to the header.
function usePause(socket: GameSocket, room: string, paused: boolean, unavailable: boolean) {
    const [requested, setRequested] = useState<boolean | null>(null)
    const pending = requested !== null && requested !== paused && !unavailable
    if (requested !== null && !pending) setRequested(null)

    useEffect(() => {
        if (!pending) return
        const unlock = () => setRequested(null)
        const refresh = window.setTimeout(() => {
            if (socket.connected) socket.emit('requestRoomData')
        }, pauseTimeout)
        // If even the snapshot is lost, retrying the same target is safe.
        const fallback = window.setTimeout(unlock, pauseTimeout * 2)
        socket.on('updateRoomData', unlock)
        return () => {
            window.clearTimeout(refresh)
            window.clearTimeout(fallback)
            socket.off('updateRoomData', unlock)
        }
    }, [pending, socket])

    function request() {
        if (pending || unavailable || !socket.connected) return
        setRequested(!paused)
        socket.emit('pause', room, !paused)
    }

    return { pending, request }
}

// The round key resets both the slider and submission lock before rendering a new image.
function RoundVote({ socket, room, roundId, isCreator, disabled, lastClick, initialVote = null,
    expired, prediction }: VoteProps) {
    const [value, setValue] = useState(initialVote ?? 0)
    const received = initialVote !== null || prediction.status === 'received'
    const pending = prediction.status === 'pending'
    const locked = disabled || received || pending

    function submit(event: MouseEvent<HTMLButtonElement>, vote: number) {
        if (locked || !socket.connected) return
        if (beginClick(lastClick, event, roundId, 'confirm')) prediction.sendPrediction(vote)
    }

    if (isCreator) {
        return <ManualDecision socket={socket} room={room} roundId={roundId} lastClick={lastClick}
            initialVote={initialVote} disabled={disabled} />
    }

    const choice = value < 0 ? refuse : value > 0 ? accept : neutral
    const points = Math.round(Math.abs(value) * 100)
    const description = points === 0 ? 'Aucune idée, 0 point' : `${choice.label}, gain ou perte de ${points} points`

    return (
        <div className="game-prediction">
            <Slider
                aria-label="Prédiction"
                aria-valuetext={description}
                valueLabelDisplay="off"
                disabled={locked}
                value={value}
                step={0.1}
                min={-1}
                max={1}
                marks={marks.map(mark => mark === choice
                    ? { ...mark, label: <strong>{choice.label}</strong> }
                    : mark)}
                track={false}
                onChange={(_, next) => {
                    if (locked || typeof next !== 'number') return
                    lastClick.current = null
                    setValue(next)
                }}
            />
            <button className="btn primary" onClick={e => submit(e, value)} disabled={locked}
                aria-describedby={!received && !pending && !expired ? 'prediction-description' : undefined}
                aria-live="polite" aria-busy={pending} data-received={received}>
                {received ? <><CheckRounded />Réponse reçue</>
                    : pending ? <><span className="game-spinner" aria-hidden="true" />Envoi…</>
                    : expired ? <><AccessTimeRounded />Temps écoulé</>
                    : prediction.status === 'rejected' ? <><RefreshRounded />Reconfirmer</>
                    : <>Confirmer <span className="prediction-separator" aria-hidden="true">·</span>
                        <span className="prediction-points" aria-hidden="true">{points ? `±${points} pts` : '0 pt'}</span></>}
            </button>
            <span id="prediction-description" hidden>{description}</span>
        </div>
    )
}

function Lobby({ socket, room, pseudo, roomData, progress }: Omit<GameBoardProps, 'callbackLeaveRoom'>) {
    const { creator, users, autoRun, roundDuration } = roomData
    const isCreator = creator === pseudo
    return (
        <main className="game-board game-lobby">
            <section className="panel game-welcome">
                <div className="game-instructions">
                    <h2>{isCreator ? 'La salle est prête !' : 'En attendant le départ…'}</h2>
                    <p>
                        {isCreator
                            ? 'Partagez le code de la salle. Les inscriptions ferment au démarrage.'
                            : 'Le maître du jeu va lancer la partie. Vous aurez ' + roundDuration + ' secondes pour classer chaque image.'}
                    </p>
                    {isCreator && (
                        <p className="game-duration">
                            {progress && `${progress.totalImages} image${progress.totalImages > 1 ? 's' : ''} · `}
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

function Progress({ roundId, totalImages, received, expected }: HostProgress) {
    const complete = received === expected
    return (
        <div className="game-progress">
            <span>Image {roundId}/{totalImages}</span>
            {expected > 0 && (
                <span className="game-replies" data-complete={complete}>
                    {complete ? <CheckRounded /> : <PeopleOutlined />}
                    {received}/{expected} réponse{expected > 1 ? 's' : ''}
                </span>
            )}
        </div>
    )
}

export default function GameBoard({ socket, pseudo, room, roomData, callbackLeaveRoom, reconnecting, restored, progress }: GameBoardProps) {
    const { creator, users, history, roundId, currentImage, paused, timer, hasStarted, hasFinished, autoRun } = roomData
    const isCreator = pseudo === creator
    const waiting = hasStarted && !hasFinished && timer === 0
    const last = history[history.length - 1]
    const player = users[pseudo]
    const points = !isCreator && !hasFinished && !reconnecting && restored?.completed !== history.length
        ? player?.lastScore : null
    const [confirmation, setConfirmation] = useState<HostAction | null>(null)
    const [loadedRound, setLoadedRound] = useState<number | null>(null)
    const imageReady = !!currentImage && loadedRound === roundId
    // Keep the gesture across round changes, but never across sessions.
    const lastClick: LastClick = useRef(null)
    const prediction = usePrediction(socket, room, roundId, lastClick, points === 0, restored)
    const { accepted, refused } = useMemo(() => groupCorrections(history), [history])

    const aiStatus = useAIPlayer(socket, room, isCreator && roomData.hasAI && !hasFinished, roomData,
        imageReady && !reconnecting, restored)
    const away = roomData.hostAwaySeconds ?? 0
    const compact = useMediaQuery('(max-width: 799px), (max-height: 579px)') && hasStarted
    const pause = usePause(socket, room, paused, !!reconnecting || hasFinished)
    const pauseLabel = paused ? 'Reprendre' : 'Pause'
    const controls = isCreator && !hasFinished && (
        <div className="game-controls">
            <button className="btn" disabled={pause.pending || reconnecting} aria-busy={pause.pending}
                onClick={pause.request} aria-label={pauseLabel}>
                {pause.pending ? <span className="game-spinner" aria-hidden="true" />
                    : paused ? <PlayArrowRounded /> : <PauseRounded />}
                {compact ? <span className="control-label">{pauseLabel}</span> : pauseLabel}
            </button>
            <button className="btn game-finish" disabled={reconnecting} onClick={() => setConfirmation('finish')}
                aria-label="Terminer la partie">
                <OutlinedFlagRounded />{compact ? <span className="control-label">Terminer</span> : 'Terminer la partie'}
            </button>
        </div>
    )
    const ranking = <UsersTable creator={creator} hasStarted users={users} pseudo={pseudo} aiStatus={aiStatus} />

    const header = (
        <>
            <Header room={room} showRules={!hasFinished && (!hasStarted || paused)}
                actions={compact && !hasFinished && <>
                    {controls}
                    <CompactRanking score={isCreator ? undefined : player?.totalScore ?? 0} timer={timer} paused={paused}>
                        {ranking}
                    </CompactRanking>
                </>}
                onLeave={isCreator && !hasFinished ? () => setConfirmation('leave') : callbackLeaveRoom} />
            {isCreator && !hasFinished && confirmation && (
                <HostConfirmation action={confirmation} room={roomData} reconnecting={reconnecting}
                    onCancel={() => setConfirmation(null)}
                    onConfirm={() => {
                        setConfirmation(null)
                        if (confirmation === 'leave') callbackLeaveRoom()
                        else socket.emit('endGame', room)
                    }} />
            )}
        </>
    )
    if (!hasStarted) {
        return (
            <>
                {header}
                <Lobby socket={socket} room={room} pseudo={pseudo} roomData={roomData} progress={progress} />
            </>
        )
    }

    return (
        <>
            {header}
            <main className="game-board" data-compact={compact}>
                <div className="game-history-column" style={{
                    gridTemplateRows: compact ? undefined : [refused, accepted].map(images =>
                        `minmax(20%, ${Math.max(6, images.length)}fr)`
                    ).join(' ')
                }}>
                    <ImagesContainer compact={compact} images={refused} accepted={false} points={last?.label === -1 ? points : null}
                        zeroLabel={prediction.zeroLabel} />
                    <ImagesContainer compact={compact} images={accepted} accepted points={last?.label === 1 ? points : null}
                        zeroLabel={prediction.zeroLabel} />
                </div>
                <section className="panel game-round" aria-label="Image et prédiction">
                    <div className="game-round-meta">
                        {reconnecting ? (
                            <span className="game-reconnecting" role="status"><WifiOffRounded />Reconnexion…</span>
                        ) : away > 0 ? (
                            <span className="game-reconnecting game-host-away" role="timer">
                                <PauseRounded />Maître déconnecté · Bilan dans {Math.floor(away / 60)}:{String(away % 60).padStart(2, '0')}
                            </span>
                        ) : <Timer remainingTime={timer} />}
                        {isCreator && !reconnecting && !hasFinished && progress?.roundId === roundId && (
                            <Progress {...progress} />
                        )}
                        {!reconnecting && !away && (paused || waiting) && (
                            <div className="game-status" role="status">
                                {paused ? 'Partie en pause' : isCreator ? 'En attente de votre décision' : 'En attente du maître du jeu'}
                            </div>
                        )}
                    </div>
                    {currentImage && (
                        <RoundImage key={'image-' + roundId} image={currentImage} ready={imageReady} reconnecting={reconnecting}
                            onReady={() => setLoadedRound(roundId)}
                            skip={isCreator && !autoRun ? { socket, room, roundId, paused: paused || !!reconnecting, lastClick } : undefined} />
                    )}
                    {isCreator && autoRun ? (
                        <p className="game-automatic">Les images sont classées automatiquement.</p>
                    ) : !hasFinished && (
                        <RoundVote
                            key={`vote-${roundId}-${restored?.connection ?? ''}`}
                            initialVote={restored?.roundId === roundId ? restored.vote : null}
                            prediction={prediction}
                            expired={waiting}
                            lastClick={lastClick}
                            socket={socket}
                            room={room}
                            roundId={roundId}
                            isCreator={isCreator}
                            disabled={!!reconnecting || paused || !imageReady || (waiting && !isCreator)}
                        />
                    )}
                </section>
                {!compact && <aside className="game-side">
                    {isCreator ? controls : (
                        <section className="panel game-result">
                            <div className="game-score">
                                Mon score <strong>{player?.totalScore ?? 0} pts</strong>
                            </div>
                        </section>
                    )}
                    {ranking}
                </aside>}
            </main>
            {hasFinished && <EndOfGameModal roomData={roomData} pseudo={pseudo} onLeave={callbackLeaveRoom} />}
        </>
    )
}

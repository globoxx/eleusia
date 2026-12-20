import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Button, Grid, Paper, Slider, Stack, Typography } from '@mui/material'
import { Image as MuiImage } from 'mui-image'
import LogoutIcon from '@mui/icons-material/Logout'
import PauseIcon from '@mui/icons-material/Pause'
import PlayCircleFilledIcon from '@mui/icons-material/PlayCircleFilled'
import type { GameSocket, RoomData } from '../protocol'
import ImagesContainer from './ImagesContainer'
import UsersTable from './UsersTable'
import PointsFeedback from './Modals/PointsModal'
import Timer from './Timer'
import EndOfGameModal from './Modals/EndOfGameModal'
import MyModel from './AIModel'

const marks = [
    { value: -1, label: 'Refuser' },
    { value: -0.5 },
    { value: 0, label: 'Aucune idée' },
    { value: 0.5 },
    { value: 1, label: 'Accepter' }
]

function loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image()
        img.onload = () => resolve(img)
        img.onerror = reject
        img.src = url
    })
}

function useAIPlayer(socket: GameSocket, room: string, enabled: boolean, roomData: RoomData) {
    const { roundId, currentImage, history, paused, timer } = roomData
    const open = enabled && !paused && timer > 0
    const pending = useRef<{ roundId: number, result: Promise<number | undefined> }>()
    const sent = useRef<number>()

    useEffect(() => {
        if (!enabled) return
        MyModel.initialize().catch(error => console.error('Error initializing model:', error))
        return () => {
            pending.current = undefined
            MyModel.dispose()
        }
    }, [enabled])

    useEffect(() => {
        if (!open || !currentImage || !history.length || sent.current === roundId) return

        // One training run per image, even if the room pauses or participants leave.
        // Queue it behind the previous fit, which cannot be interrupted mid-epoch.
        if (pending.current?.roundId !== roundId) {
            const previous = pending.current?.result ?? Promise.resolve()
            const result = previous.then(async () => {
                if (pending.current?.roundId !== roundId) return
                await MyModel.initialize()
                const images = await Promise.all(history.map(turn => loadImage(turn.image)))
                if (pending.current?.roundId !== roundId) return
                await MyModel.trainModel(images, history.map(turn => turn.label === 1 ? 1 : 0))
                if (pending.current?.roundId !== roundId) return
                const image = await loadImage(currentImage)
                if (pending.current?.roundId !== roundId) return
                const prediction = await MyModel.predictImage(image)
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
    const [submitted, setSubmitted] = useState(false)
    const locked = disabled || submitted

    function submit(vote: number) {
        if (locked || !socket.connected) return
        setSubmitted(true)
        socket.emit('vote', room, roundId, vote, false, accepted => {
            if (!accepted) setSubmitted(false)
        })
    }

    if (isCreator) {
        return (
            <>
                <Grid item xs={6}>
                    <Button variant="contained" onClick={() => submit(-1)} disabled={locked}>Refuser</Button>
                </Grid>
                <Grid item xs={6}>
                    <Button variant="contained" onClick={() => submit(1)} disabled={locked}>Accepter</Button>
                </Grid>
            </>
        )
    }

    return (
        <>
            <Grid item xs={12}>
                <Slider
                    sx={{ width: 0.8 }}
                    aria-label="Prédiction"
                    valueLabelDisplay="auto"
                    disabled={locked}
                    value={value}
                    step={0.1}
                    min={-1}
                    max={1}
                    marks={marks}
                    onChange={(_, next) => { if (!locked && typeof next === 'number') setValue(next) }}
                />
            </Grid>
            <Grid item xs={12}>
                <Button variant="contained" onClick={() => submit(value)} disabled={locked}>Confirmer</Button>
            </Grid>
        </>
    )
}

const History = React.memo(ImagesContainer)

function GameBoard({ socket, pseudo, room, roomData, callbackLeaveRoom }: GameBoardProps) {
    const { creator, users, history, roundId, currentImage, paused, timer, hasStarted, hasFinished, autoRun } = roomData
    const isCreator = pseudo === creator
    const waiting = hasStarted && !hasFinished && timer === 0
    const last = history[history.length - 1]
    const player = users[pseudo]
    const accepted = useMemo(() => history.filter(turn => turn.label === 1).map(turn => turn.image), [history])
    const refused = useMemo(() => history.filter(turn => turn.label === -1).map(turn => turn.image), [history])

    useAIPlayer(socket, room, isCreator && roomData.hasAI && !hasFinished, roomData)

    return (
        <>
            <Grid container justifyContent="space-evenly" alignContent="flex-start" spacing={2}>
                <Grid item textAlign="center" xs={12}>
                    <Button variant="outlined" color="error" endIcon={<LogoutIcon />} onClick={callbackLeaveRoom} style={{ position: 'absolute', left: 20 }}>
                        Quitter la partie
                    </Button>
                    <Typography variant="h3">Room {room}</Typography>
                </Grid>
                <Grid container item textAlign="center" alignItems="center" direction="column" xs={8} spacing={2}>
                    <Grid container item justifyContent="space-evenly" alignItems="center" spacing={2}>
                        <Grid item xs={6}>
                            <Typography variant="h6">Images refusées par le maître</Typography>
                            <Paper sx={{ height: 200 }} elevation={3}>
                                <History images={refused} category="Refusé" />
                            </Paper>
                        </Grid>
                        <Grid item xs={6}>
                            <Typography variant="h6">Images acceptées par le maître</Typography>
                            <Paper sx={{ height: 200 }} elevation={3}>
                                <History images={accepted} category="Accepté" />
                            </Paper>
                        </Grid>
                    </Grid>
                    <Grid container item alignItems="center" justifyContent="center">
                        <Box sx={{ height: 200, maxWidth: '100%' }}>
                            {currentImage && <MuiImage key={roundId} src={currentImage} alt="Image à classer" fit="contain" duration={0} height={200} />}
                        </Box>
                    </Grid>
                    <Grid container item justifyContent="center" alignItems="center">
                        {isCreator && autoRun && (
                            <Typography variant="h5">{hasStarted ? 'Les labels sont déjà prêts !' : "Vous n'avez plus qu'à démarrer la partie quand vous êtes prêt !"}</Typography>
                        )}
                        {!isCreator && !hasStarted && <Typography variant="h5">Le maître du jeu n'a pas encore démarré la partie !</Typography>}
                        {hasStarted && !hasFinished && !(isCreator && autoRun) && (
                            <RoundVote
                                key={roundId}
                                socket={socket}
                                room={room}
                                roundId={roundId}
                                isCreator={isCreator}
                                disabled={paused || !currentImage || (waiting && !isCreator)}
                            />
                        )}
                    </Grid>
                </Grid>
                <Grid item alignSelf="flex-start" xs={4}>
                    <Stack alignItems="center" spacing={2}>
                        <Timer roundDuration={roomData.roundDuration} remainingTime={timer} />
                        {(paused || waiting) && (
                            <Typography role="status" variant="h6">
                                {paused ? 'Partie en pause' : isCreator ? 'En attente de votre décision' : 'En attente du maître du jeu'}
                            </Typography>
                        )}
                        {!isCreator && (
                            <Box textAlign="center">
                                <Typography variant="h6">Score : {player?.totalScore ?? 0}</Typography>
                                {last && player?.lastScore != null && (
                                    <PointsFeedback key={history.length} points={player.lastScore} accepted={last.label === 1} />
                                )}
                            </Box>
                        )}
                        {isCreator && !hasStarted && (
                            <Button variant="contained" onClick={() => socket.emit('startGame', room)}>Démarrer la partie</Button>
                        )}
                        {isCreator && hasStarted && !hasFinished && (
                            <Stack direction="row" spacing={2}>
                                <Button startIcon={paused ? <PlayCircleFilledIcon /> : <PauseIcon />} variant="outlined" onClick={() => socket.emit('pause', room)}>
                                    {paused ? 'Reprendre' : 'Pause'}
                                </Button>
                                <Button variant="contained" color="error" onClick={() => socket.emit('endGame', room)}>Révéler la règle</Button>
                            </Stack>
                        )}
                        <Box sx={{ border: 1, maxWidth: '100%' }}>
                            <UsersTable creator={creator} hasStarted={hasStarted} users={users} pseudo={pseudo} />
                        </Box>
                    </Stack>
                </Grid>
            </Grid>
            {hasFinished && <EndOfGameModal roomData={roomData} pseudo={pseudo} onLeave={callbackLeaveRoom} />}
        </>
    )
}

export default GameBoard

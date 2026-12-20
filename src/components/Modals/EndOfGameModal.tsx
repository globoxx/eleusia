import { Modal, Box, Typography, Backdrop, Fade, Button } from '@mui/material'
import { HomeOutlined } from '@mui/icons-material'
import React from 'react'
import ScoreChart from '../ScoreChart'
import type { RoomData } from '../../protocol'

const style = {
    position: 'absolute' as 'absolute',
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
    width: 800,
    maxWidth: '90vw',
    maxHeight: '90vh',
    overflow: 'auto',
    bgcolor: 'background.paper',
    border: '2px solid #000',
    boxShadow: 24,
    p: 4,
}

type EndOfGameProps = {
    roomData: RoomData
    pseudo: string
    onLeave: () => void
}

function EndOfGameModal({ roomData, pseudo, onLeave }: EndOfGameProps) {
    const { users, creator, history, rule } = roomData
    const scores = Object.fromEntries(Object.entries(users)
        .filter(([name, user]) => name !== creator && user.allScores.length > 0)
        .map(([name, user]) => [name, user.allScores]))

    return (
        <Modal
            open
            aria-labelledby="end-title"
            aria-describedby="end-rule"
            closeAfterTransition
            slots={{ backdrop: Backdrop }}
            slotProps={{ backdrop: { timeout: 500 } }}
        >
            <Fade in>
                <Box sx={style}>
                    <Button sx={{ marginBottom: 5 }} startIcon={<HomeOutlined />} variant="contained" color="success" onClick={onLeave}>
                        Revenir à l'accueil
                    </Button>
                    <Typography variant="h3" component="h2" id="end-title">
                        La partie est terminée !
                    </Typography>
                    <Typography marginTop={5} sx={{ marginBottom: 2 }} id="end-rule">
                        La règle était : <b>{rule}</b>
                    </Typography>
                    <div>
                        {Object.keys(scores).length > 0 && (
                            <ScoreChart
                                scores={scores}
                                pseudo={pseudo}
                                isCreator={pseudo === creator}
                                allImages={history.map(turn => turn.image)}
                                allLabels={history.map(turn => turn.label === 1 ? 'Accepté' : 'Refusé')}
                            />
                        )}
                    </div>
                </Box>
            </Fade>
        </Modal>
    )
}

export default EndOfGameModal

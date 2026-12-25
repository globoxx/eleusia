import { useState, type ReactNode } from 'react'
import Dialog from '@mui/material/Dialog'
import CloseRounded from '@mui/icons-material/CloseRounded'
import Timer from '../Timer'
import './Dialogs.css'

type Props = { score?: number, timer: number, paused: boolean, children: ReactNode }

export default function CompactRanking({ score, timer, paused, children }: Props) {
    const [open, setOpen] = useState(false)
    const close = () => setOpen(false)
    return (
        <>
            <button type="button" className="btn ranking-btn" aria-label="Classement" aria-haspopup="dialog"
                aria-describedby={score != null ? 'compact-score' : undefined}
                aria-expanded={open} onClick={() => setOpen(true)}>
                <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" stroke="currentColor"
                    strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M7 3h10v6a5 5 0 1 1-10 0zM7 5H3v2a5 5 0 0 0 5 5M17 5h4v2a5 5 0 0 1-5 5M12 14v5M8 21h8M10 19h4" />
                </svg>
                {score != null && <span id="compact-score">{score} pts</span>}
            </button>
            <Dialog className="game-dialog" open={open} onClose={close} maxWidth={false}
                PaperProps={{ className: 'panel game-dialog-body ranking-dialog', 'aria-label': 'Classement' }}>
                {children}
                <div className="ranking-actions">
                    {paused ? <span>Pause</span> : <Timer remainingTime={timer} />}
                    <button type="button" className="btn" aria-label="Fermer le classement" onClick={close}>
                        <CloseRounded />
                    </button>
                </div>
            </Dialog>
        </>
    )
}

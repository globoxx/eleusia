import React, { lazy, Suspense, useState } from 'react'
import Dialog from '@mui/material/Dialog'
import type { RoomData } from '../../protocol'
import './Dialogs.css'

type EndOfGameProps = {
    roomData: RoomData
    pseudo: string
    onLeave: () => void
}

function loadScoreChart() {
    return import('../ScoreChart').catch(() => ({
        default: () => <p role="status">Le graphique n’a pas pu être chargé.</p>
    }))
}

export default function EndOfGameModal({ roomData, pseudo, onLeave }: EndOfGameProps) {
    // Scope the lazy loader to this result so a failed download can retry next game.
    const [ScoreChart] = useState(() => lazy(loadScoreChart))
    const { users, creator, history, rule } = roomData
    const scores = Object.fromEntries(Object.entries(users)
        .filter(([name, user]) => name !== creator && user.allScores.length > 0)
        .map(([name, user]) => [name, user.allScores]))

    return (
        <Dialog
            className="game-dialog"
            open
            maxWidth={false}
            PaperProps={{ className: 'panel game-dialog-body results-dialog' }}
            aria-labelledby="end-title"
            aria-describedby="end-rule"
        >
            <div className="dialog-heading">
                <h2 id="end-title">La partie est terminée !</h2>
                <button type="button" className="btn primary results-home" onClick={onLeave}>
                    <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinejoin="round" strokeLinecap="round">
                        <path d="M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-8H9v8H4a1 1 0 0 1-1-1Z" />
                    </svg>
                    Revenir à l’accueil
                </button>
            </div>
            <div id="end-rule">
                <span>La règle secrète</span>
                <strong>{rule}</strong>
            </div>
            {Object.keys(scores).length > 0 && (
                <Suspense fallback={<p className="chart-plot" role="status">Chargement du graphique…</p>}>
                    <ScoreChart scores={scores} pseudo={pseudo} isCreator={pseudo === creator} history={history} />
                </Suspense>
            )}
        </Dialog>
    )
}

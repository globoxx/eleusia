import React from 'react'
import './Timer.css'

export default function Timer({ remainingTime }: { remainingTime: number }) {
    return (
        <div className="game-timer" role="timer" aria-label="Temps restant en secondes"
            data-urgent={remainingTime <= 3}>
            {remainingTime} s
        </div>
    )
}

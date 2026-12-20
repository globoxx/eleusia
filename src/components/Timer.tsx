import React from 'react'
import { CountdownCircleTimer } from 'react-countdown-circle-timer'
import './Timer.css'

type TimerProps = {
    roundDuration: number
    remainingTime: number
}

export default function Timer({ roundDuration, remainingTime }: TimerProps) {
    // Only the server advances the clock. The ring is a static view of its latest tick.
    return (
        <div className="timer-wrapper" role="timer" aria-label="Temps restant en secondes">
            <CountdownCircleTimer
                key={remainingTime}
                isPlaying={false}
                initialRemainingTime={remainingTime}
                duration={roundDuration}
                colors={['#004777', '#F7B801', '#A30000', '#A30000']}
                colorsTime={[roundDuration, roundDuration * 0.66, roundDuration * 0.33, 0]}
            >
                {() => <div className="time-wrapper"><div className="time">{remainingTime}</div></div>}
            </CountdownCircleTimer>
        </div>
    )
}

import React from 'react'

type PointsFeedbackProps = {
    points: number
    accepted: boolean
}

export default function PointsFeedback({ points, accepted }: PointsFeedbackProps) {
    return (
        <div className="game-feedback" role="status" data-result={Math.sign(points)}>
            Image {accepted ? 'acceptée' : 'refusée'} · {points > 0 ? '+' : ''}{points} {Math.abs(points) > 1 ? 'points' : 'point'}
        </div>
    )
}

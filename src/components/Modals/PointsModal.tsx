import React from 'react'
import { Typography } from '@mui/material'

type PointsFeedbackProps = {
    points: number
    accepted: boolean
}

export default function PointsFeedback({ points, accepted }: PointsFeedbackProps) {
    return (
        <Typography role="status" color={points > 0 ? 'success.main' : points < 0 ? 'error.main' : 'text.primary'}>
            Image précédente {accepted ? 'acceptée' : 'refusée'} · {points > 0 ? '+' : ''}{points} {Math.abs(points) > 1 ? 'points' : 'point'}
        </Typography>
    )
}

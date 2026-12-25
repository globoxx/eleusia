import { useEffect, useState } from 'react'

const duration = 3000

type PointsFeedbackProps = {
    points: number
    accepted: boolean
    zeroLabel?: string
}

export default function PointsFeedback({ points, accepted, zeroLabel }: PointsFeedbackProps) {
    const [visible, setVisible] = useState(true)

    useEffect(() => {
        if (!visible) return
        const dismiss = () => setVisible(false)
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') dismiss()
        }
        const onChange = (event: Event) => {
            if (event.target instanceof HTMLInputElement && event.target.type === 'range') dismiss()
        }
        const timeout = window.setTimeout(dismiss, duration)
        window.addEventListener('pointerdown', dismiss)
        window.addEventListener('click', dismiss)
        window.addEventListener('keydown', onKey)
        window.addEventListener('change', onChange)
        return () => {
            window.clearTimeout(timeout)
            window.removeEventListener('pointerdown', dismiss)
            window.removeEventListener('click', dismiss)
            window.removeEventListener('keydown', onKey)
            window.removeEventListener('change', onChange)
        }
    }, [visible])

    if (!visible) return null
    const score = (points > 0 ? '+' : '') + points
    const plural = Math.abs(points) > 1 ? 's' : ''
    return (
        <div className="game-feedback" role="status" data-result={Math.sign(points)}
            aria-label={`Tour précédent, image ${accepted ? 'acceptée' : 'refusée'}, ${zeroLabel ? zeroLabel + ', ' : ''}${score} point${plural}`}>
            <span>{zeroLabel ?? 'Tour précédent'}</span>
            <strong>{score} pt{plural}</strong>
            <div className="game-feedback-progress" style={{ animationDuration: duration + 'ms' }} />
        </div>
    )
}

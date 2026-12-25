import type { MouseEvent, MutableRefObject } from 'react'

const doubleClickMs = 300
const pointerTolerance = 8 // CSS pixels of drift between clicks
type Decision = number | 'confirm' | 'skip' | 'edit'
type Gesture = { roundId: number, time: number, x: number, y: number, decision: Decision }
export type LastClick = MutableRefObject<Gesture | null>

// Keyboard/assistive activations have detail 0. A remounted button can
// report detail 1 even on the second click of the same pointer gesture.
export function beginClick(last: LastClick, event: MouseEvent<HTMLButtonElement>, roundId: number, decision: Decision) {
    const { timeStamp: time, clientX: x, clientY: y } = event
    const previous = last.current
    if (event.detail > 0 && previous && time - previous.time < doubleClickMs &&
        Math.hypot(x - previous.x, y - previous.y) <= pointerTolerance) {
        const nextRound = previous.roundId + 1 === roundId
        if (nextRound && previous.decision === decision) return false
        // The edit button occupies the same space as both decisions.
        if ((nextRound || previous.roundId === roundId) &&
            (previous.decision === 'edit' || decision === 'edit')) return false
    }

    last.current = event.detail > 0 ? { roundId, time, x, y, decision } : null
    return true
}

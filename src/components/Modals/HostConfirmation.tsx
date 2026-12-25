import Dialog from '@mui/material/Dialog'
import OutlinedFlagRounded from '@mui/icons-material/OutlinedFlagRounded'
import CheckRounded from '@mui/icons-material/CheckRounded'
import CloseRounded from '@mui/icons-material/CloseRounded'
import type { RoomData } from '../../protocol'
import './Dialogs.css'

export type HostAction = 'finish' | 'leave'

type Props = {
    action: HostAction
    room: RoomData
    reconnecting?: boolean
    onCancel: () => void
    onConfirm: () => void
}

function message(action: HostAction, room: RoomData) {
    if (action === 'finish') return {
        title: 'Terminer la partie ?',
        description: 'Toute la classe verra la règle secrète et le bilan. Vous ne pourrez plus reprendre la partie.',
        confirm: 'Terminer et révéler'
    }
    if (!room.hasStarted) return {
        title: 'Fermer la salle ?',
        description: 'Tous les joueurs reviendront à l’accueil. La règle restera secrète et la préparation sera perdue.',
        confirm: 'Fermer la salle'
    }
    const hasStudents = Object.keys(room.users).length > (room.hasAI ? 2 : 1)
    if (!hasStudents) return {
        title: 'Fermer la salle ?',
        description: 'Aucun élève ne reste dans la salle. Si vous quittez, la partie prendra fin sans afficher le bilan.',
        confirm: 'Fermer la salle'
    }
    return {
        title: 'Quitter et terminer la partie ?',
        description: 'Les élèves verront la règle et le bilan. Vous reviendrez à l’accueil.',
        confirm: 'Quitter et terminer'
    }
}

export default function HostConfirmation({ action, room, onCancel, onConfirm, reconnecting }: Props) {
    const { title, description, confirm } = message(action, room)
    const count = room.history.length
    return (
        <Dialog open onClose={onCancel} className="game-dialog" maxWidth={false}
            PaperProps={{ className: 'panel game-dialog-body host-confirmation' }}
            aria-labelledby="host-action-title" aria-describedby="host-action-details">
            <div className="dialog-heading">
                <span className="host-action-icon"><OutlinedFlagRounded /></span>
                <h2 id="host-action-title">{title}</h2>
            </div>
            <div id="host-action-details" aria-live="polite">
                <p>{description}</p>
                {room.hasStarted && (
                    <div className="host-action-rounds">
                        <div><CheckRounded />{count === 0 ? 'Aucun tour terminé' : count === 1
                            ? '1 tour terminé et comptabilisé' : `${count} tours terminés et comptabilisés`}</div>
                        <div><CloseRounded />Le tour {room.roundId} ne comptera pas si vous terminez maintenant.</div>
                    </div>
                )}
                {room.hasStarted && (
                    <p className="host-action-time">{reconnecting ? 'Reconnexion…' : room.paused ? 'La partie est en pause.'
                        : room.timer === 0 ? 'Le temps de réponse est écoulé.'
                        : 'Le décompte continue pendant votre choix.'}</p>
                )}
            </div>
            <div className="host-action-buttons">
                <button type="button" autoFocus className="btn" onClick={onCancel}>Annuler</button>
                <button type="button" className="btn" disabled={reconnecting && action === 'finish'} onClick={onConfirm}>{confirm}</button>
            </div>
        </Dialog>
    )
}

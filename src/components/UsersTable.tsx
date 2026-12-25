import { memo } from 'react'
import GroupsRounded from '@mui/icons-material/GroupsRounded'
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined'
import HourglassEmptyRounded from '@mui/icons-material/HourglassEmptyRounded'
import MemoryRounded from '@mui/icons-material/MemoryRounded'
import CheckRounded from '@mui/icons-material/CheckRounded'
import RemoveCircleOutlineRounded from '@mui/icons-material/RemoveCircleOutlineRounded'
import { AI, type RoomData } from '../protocol'
import type { AIStatus } from './useAIPlayer'

type UsersTableProps = Pick<RoomData, 'users' | 'creator' | 'hasStarted'> & { pseudo: string, aiStatus?: AIStatus }

const indicators = {
    observing: [VisibilityOutlined, 'Observation'],
    loading: [HourglassEmptyRounded, 'Chargement'],
    computing: [MemoryRounded, 'Calcul en cours'],
    voted: [CheckRounded, 'Prédiction reçue'],
    missed: [RemoveCircleOutlineRounded, 'Sans prédiction ce tour']
} as const

function AIIndicator({ status }: { status: AIStatus }) {
    const [Icon, label] = indicators[status]
    return <span className="game-ai-status" role="img" aria-label={label} title={label}><Icon /></span>
}

function UsersTable({ users, creator, hasStarted, pseudo, aiStatus }: UsersTableProps) {
    const players = Object.entries(users)
        .filter(([name]) => name !== creator)
        .sort(([, a], [, b]) => b.totalScore - a.totalScore)

    return (
        <section className="panel game-ranking">
            {hasStarted ? (
                <h2>Classement</h2>
            ) : (
                <h2><GroupsRounded />{players.length} {players.length > 1 ? 'joueurs' : 'joueur'}</h2>
            )}
            {players.length ? (
                <div className="game-ranking-scroll" tabIndex={0}>
                    <table aria-label={hasStarted ? 'Classement des joueurs' : 'Joueurs dans la salle'}>
                        <thead>
                            <tr>
                                <th scope="col">Joueur</th>
                                <th scope="col" title="Dernier score">Tour</th>
                                <th scope="col">Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            {players.map(([name, user]) => (
                                <tr key={name} aria-current={pseudo === name ? 'true' : undefined}>
                                    <th scope="row" title={name}>
                                        {name}
                                        {name === AI && aiStatus && <AIIndicator status={aiStatus} />}
                                    </th>
                                    <td>{user.lastScore != null && user.lastScore > 0 ? '+' : ''}{user.lastScore ?? '—'}</td>
                                    <td>{user.totalScore}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <p className="game-empty">
                    {hasStarted ? 'Aucun joueur en lice' : 'En attente des joueurs…'}
                </p>
            )}
        </section>
    )
}

export default memo(UsersTable)

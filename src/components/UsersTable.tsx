import React from 'react'
import type { RoomData } from '../protocol'
import GroupsRounded from '@mui/icons-material/GroupsRounded'

type UsersTableProps = Pick<RoomData, 'users' | 'creator' | 'hasStarted'> & { pseudo: string }

function UsersTable({ users, creator, hasStarted, pseudo }: UsersTableProps) {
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
                                    <th scope="row" title={name}>{name}</th>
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

export default React.memo(UsersTable)

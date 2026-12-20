import React from 'react'
import {
    Paper, Table, TableBody, TableCell, TableContainer, TableFooter, TableHead, TableRow, Typography
} from '@mui/material'
import type { RoomData } from '../protocol'

type UsersTableProps = Pick<RoomData, 'users' | 'creator' | 'hasStarted'> & { pseudo: string }

function UsersTable({ users, creator, hasStarted, pseudo }: UsersTableProps) {
    const players = Object.entries(users)
        .filter(([name]) => name !== creator)
        .sort(([, a], [, b]) => b.totalScore - a.totalScore)

    return (
        <TableContainer component={Paper} sx={{ maxHeight: 'min(45vh, 400px)' }}>
            <Table stickyHeader aria-label="Classement des joueurs">
                <TableHead>
                    <TableRow>
                        <TableCell>Joueur</TableCell>
                        <TableCell>Dernier score</TableCell>
                        <TableCell>Score total</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {players.map(([name, user]) => (
                        <TableRow key={name} sx={{ backgroundColor: pseudo === name ? '#e0e0e0' : undefined }}>
                            <TableCell component="th" scope="row">{name}</TableCell>
                            <TableCell align="center">{user.lastScore ?? '-'}</TableCell>
                            <TableCell align="center">{user.totalScore}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
                {!hasStarted && (
                    <TableFooter>
                        <TableRow>
                            <TableCell align="center" colSpan={3} sx={{ position: 'sticky', bottom: 0, bgcolor: 'background.paper' }}>
                                <Typography variant="h6">Nombre de joueurs : {players.length}</Typography>
                            </TableCell>
                        </TableRow>
                    </TableFooter>
                )}
            </Table>
        </TableContainer>
    )
}

export default React.memo(UsersTable)

import { lazy, Suspense, useRef, useState, type KeyboardEvent } from 'react'
import Dialog from '@mui/material/Dialog'
import FormatListBulletedRounded from '@mui/icons-material/FormatListBulletedRounded'
import ShowChartRounded from '@mui/icons-material/ShowChartRounded'
import type { RoomData, User } from '../../protocol'
import { moduleLoader } from '../moduleLoader'
import './Dialogs.css'

type EndOfGameProps = {
    roomData: RoomData
    pseudo: string
    onLeave: () => void
}

const importChart = moduleLoader('ScoreChart', () => import('../ScoreChart'))

function loadScoreChart() {
    return importChart().catch(() => ({
        default: () => <p role="status">Le graphique n’a pas pu être chargé.</p>
    }))
}

type Player = [string, User]

function FinalRanking({ players, pseudo }: { players: Player[], pseudo: string }) {
    // Sort a copy so the graph keeps the same legend order and colours.
    const ordered = [...players].sort(([, a], [, b]) => b.totalScore - a.totalScore)
    let rank = 0
    return (
        <table aria-label="Classement final">
            <thead>
                <tr>
                    <th scope="col">Rang</th>
                    <th scope="col">Joueur</th>
                    <th scope="col">Dernier tour</th>
                    <th scope="col">Total</th>
                </tr>
            </thead>
            <tbody>
                {ordered.map(([name, user], index) => {
                    const total = user.totalScore
                    const sameAsPrevious = ordered[index - 1]?.[1].totalScore === total
                    const tied = sameAsPrevious || ordered[index + 1]?.[1].totalScore === total
                    if (!sameAsPrevious) rank = index + 1
                    // A skipped final image clears lastScore without adding a turn.
                    const last = user.allScores.at(-1) ?? 0
                    return (
                        <tr key={name} aria-current={name === pseudo ? true : undefined}>
                            <td><span className={rank === 1 ? 'results-first' : undefined}>{rank === 1 ? '1er' : rank + 'e'}</span></td>
                            <th scope="row">{name}{tied && <small>ex æquo</small>}</th>
                            <td data-sign={Math.sign(last)}>{last > 0 ? '+' : ''}{last}</td>
                            <td>{total} pts</td>
                        </tr>
                    )
                })}
            </tbody>
        </table>
    )
}

const tabs = [
    { id: 'ranking', label: 'Classement', Icon: FormatListBulletedRounded },
    { id: 'chart', label: 'Graphique', Icon: ShowChartRounded }
] as const

export default function EndOfGameModal({ roomData, pseudo, onLeave }: EndOfGameProps) {
    // Scope the lazy loader to this result so a failed download can retry next game.
    const [ScoreChart] = useState(() => lazy(loadScoreChart))
    const [selected, setSelected] = useState(0)
    const [chartRequested, setChartRequested] = useState(false)
    const buttons = useRef<(HTMLButtonElement | null)[]>([])
    const { users, creator, history, rule } = roomData
    const players = Object.entries(users).filter(([name, user]) => name !== creator && user.allScores.length > 0)
    const turns = history.length

    function select(index: number) {
        setSelected(index)
        if (tabs[index].id === 'chart') setChartRequested(true)
    }

    function navigate(event: KeyboardEvent) {
        let next
        switch (event.key) {
            case 'Home': next = 0; break
            case 'End': next = tabs.length - 1; break
            case 'ArrowLeft': next = (selected + tabs.length - 1) % tabs.length; break
            case 'ArrowRight': next = (selected + 1) % tabs.length; break
            default: return
        }
        event.preventDefault()
        select(next)
        buttons.current[next]?.focus()
    }

    return (
        <Dialog
            className="game-dialog"
            open
            maxWidth={false}
            PaperProps={{ className: 'panel game-dialog-body results-dialog' }}
            aria-labelledby="end-title"
            aria-describedby="end-rule"
        >
            <div className="dialog-heading">
                <h2 id="end-title">La partie est terminée !</h2>
                <button type="button" className="btn primary results-home" onClick={onLeave}>
                    <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinejoin="round" strokeLinecap="round">
                        <path d="M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-8H9v8H4a1 1 0 0 1-1-1Z" />
                    </svg>
                    Revenir à l’accueil
                </button>
            </div>
            <div id="end-rule">
                <span>La règle secrète</span>
                <strong>{rule}</strong>
            </div>
            {players.length > 0 ? (
                <>
                    <div className="results-bar">
                        <div role="tablist" aria-label="Résultats" onKeyDown={navigate}>
                            {tabs.map(({ id, label, Icon }, i) => (
                                <button key={id} ref={button => { buttons.current[i] = button }}
                                    type="button" role="tab" id={`tab-${id}`} aria-controls={`panel-${id}`}
                                    aria-selected={selected === i} tabIndex={selected === i ? 0 : -1}
                                    onClick={() => select(i)}>
                                    <Icon />{label}
                                </button>
                            ))}
                        </div>
                        <span>{turns} tour{turns > 1 ? 's' : ''}</span>
                    </div>
                    <div role="tabpanel" id="panel-ranking" aria-labelledby="tab-ranking"
                        className="results-ranking" tabIndex={0} hidden={selected !== 0}>
                        <FinalRanking players={players} pseudo={pseudo} />
                    </div>
                    <div role="tabpanel" id="panel-chart" aria-labelledby="tab-chart" hidden={selected !== 1}>
                        {chartRequested && (
                            <Suspense fallback={<p className="chart-plot" role="status">Chargement du graphique…</p>}>
                                <ScoreChart scores={Object.fromEntries(players.map(([name, user]) => [name, user.allScores]))}
                                    pseudo={pseudo} isCreator={pseudo === creator} history={history} hasAI={roomData.hasAI} />
                            </Suspense>
                        )}
                    </div>
                </>
            ) : (
                <p>{turns ? 'Aucun joueur à classer' : 'Aucun tour comptabilisé'}</p>
            )}
        </Dialog>
    )
}

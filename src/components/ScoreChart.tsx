import { useEffect, useRef, useState } from 'react'
import { CategoryScale, Chart, LineElement, LinearScale, PointElement, Tooltip } from 'chart.js'
import type { ChartOptions } from 'chart.js'
import { Line } from 'react-chartjs-2'
import { AI, type RoomData, type User } from '../protocol'

Chart.register(CategoryScale, LinearScale, LineElement, PointElement, Tooltip)

const colors = ['#5b40b2', '#197c61', '#c24b3e', '#2175cd', '#c47b00', '#bc3e93', '#008492', '#754233']
const patterns = [[], [7, 4], [2, 3], [8, 3, 2, 3]]
const font = { family: '"DM Sans", sans-serif', size: 13, weight: 550 }
const ticks = { color: '#514c62', font, precision: 0 }
const title = { display: true, color: '#201b2e', font: { ...font, weight: 700 } }

function SeriesMark({ borderColor, borderDash }: { borderColor: string, borderDash: number[] }) {
    return (
        <svg aria-hidden="true" viewBox="0 0 30 6" width="30" height="6">
            <path d="M0 3H30" stroke={borderColor} strokeDasharray={borderDash.join(' ')} strokeWidth="3" />
            <circle fill={borderColor} cx="15" cy="3" r="3" />
        </svg>
    )
}

function cumulativeSum(points: User['allScores']) {
    let total = 0
    return [0, ...points.map(score => {
        if (score === null) return null
        total += score
        return total
    })]
}

type ScoreChartProps = {
    scores: Record<string, User['allScores']>
    pseudo: string
    isCreator: boolean
    hasAI?: boolean
    history: RoomData['history']
}

export default function ScoreChart({ scores, pseudo, isCreator, history, hasAI }: ScoreChartProps) {
    const [cumulative, setCumulative] = useState(false)
    const [visible, setVisible] = useState(() => new Set(isCreator ? Object.keys(scores) : [pseudo]))
    const tooltipBox = useRef<HTMLDivElement>(null)
    const tooltipScore = useRef<HTMLElement>(null)
    const tooltipPlayers = useRef<HTMLDivElement>(null)
    const tooltipImage = useRef<HTMLImageElement>(null)
    const tooltipCaption = useRef<HTMLDivElement>(null)
    const heading = cumulative ? 'Évolution du score total' : 'Points par prédiction'
    const labels = history.map((_, i) => i + 1)
    if (cumulative) labels.unshift(0)

    // Keep legend colours stable while Chart.js only parses the selected players.
    const legend = Object.keys(scores).map((label, index) => ({
        label,
        borderColor: colors[index % colors.length],
        borderDash: patterns[Math.floor(index / colors.length) % patterns.length]
    }))
    const predictions = hasAI ? scores[AI]?.filter(score => score !== null).length : undefined
    const datasets = legend.filter(player => visible.has(player.label) &&
        !(player.label === AI && predictions === 0)).map(player => ({
        ...player,
        data: cumulative ? cumulativeSum(scores[player.label]) : scores[player.label],
        backgroundColor: player.borderColor,
        borderWidth: 2.5,
        pointRadius: labels.length <= 30 ? 4 : player.label === AI && hasAI ? 2 : 0,
        pointHoverRadius: 6
    }))

    // Only change the order of the legend, not the series or their styles.
    const ownIndex = isCreator ? -1 : legend.findIndex(player => player.label === pseudo)
    if (ownIndex > 0) legend.unshift(...legend.splice(ownIndex, 1))

    // Keep the pointer on the point while scrolling a long list of tied names.
    useEffect(() => {
        const box = tooltipBox.current
        const players = tooltipPlayers.current
        const plot = box?.parentElement
        if (!box || !players || !plot) return
        const scroll = (event: WheelEvent) => {
            if (box.hidden || players.hidden || event.ctrlKey || !event.deltaY) return
            const before = players.scrollTop
            const unit = event.deltaMode === 2 ? players.clientHeight : event.deltaMode === 1 ? 18 : 1
            players.scrollTop += event.deltaY * unit
            if (players.scrollTop !== before) event.preventDefault()
        }
        plot.addEventListener('wheel', scroll, { passive: false })
        return () => plot.removeEventListener('wheel', scroll)
    }, [])

    const options: ChartOptions<'line'> = {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        normalized: true,
        interaction: { mode: 'nearest', intersect: false },
        scales: {
            x: { title: { ...title, text: 'Prédiction' }, ticks: { ...ticks, maxTicksLimit: 16 }, grid: { display: false } },
            y: {
                title: { ...title, text: 'Points' },
                ticks: { ...ticks, maxTicksLimit: 7 },
                grid: { color: context => context.tick.value === 0 ? '#888195' : '#eae7ef' },
                beginAtZero: true,
                suggestedMin: cumulative ? undefined : -100,
                suggestedMax: cumulative ? undefined : 100
            }
        },
        plugins: {
            legend: { display: false },
            tooltip: {
                enabled: false,
                external: ({ chart, tooltip }) => {
                    const box = tooltipBox.current
                    const score = tooltipScore.current
                    const players = tooltipPlayers.current
                    const image = tooltipImage.current
                    const caption = tooltipCaption.current
                    if (!box || !score || !players || !image || !caption) return
                    const point = tooltip.dataPoints?.[0]
                    if (!tooltip.opacity || !point) {
                        box.hidden = true
                        return
                    }

                    // The cumulative series starts at zero, before the first image.
                    const turn = history[point.dataIndex - Number(cumulative)]
                    // Equal distance from the pointer does not imply a tie.
                    // Compare the actual plotted values, including in cumulative mode.
                    let count = 0
                    datasets.forEach(({ data }, index) => {
                        const tied = point.raw != null && data[point.dataIndex] === point.raw
                        if (tied) count++
                        const name = players.children.item(index)
                        if (name instanceof HTMLElement && name.hidden === tied) name.hidden = !tied
                    })
                    players.hidden = count < 2
                    if (count > 1) players.scrollTop = 0
                    const text = (count > 1 ? '' : point.dataset.label + ' · ') + point.formattedValue + ' pts'
                    if (score.textContent !== text) score.textContent = text
                    const description = turn ? `Image ${point.label} ${turn.label === 1 ? 'acceptée' : 'refusée'}` : ''
                    if (caption.textContent !== description) {
                        caption.textContent = description
                        image.style.display = turn ? 'block' : 'none'
                    }
                    if (turn && image.getAttribute('src') !== turn.image) image.src = turn.image
                    if (box.hidden) box.hidden = false
                    // Keep the image next to the point and fully inside the graph.
                    const left = tooltip.caretX > chart.width / 2 ? tooltip.caretX - box.offsetWidth - 12 : tooltip.caretX + 12
                    box.style.left = `${Math.max(0, Math.min(left, chart.width - box.offsetWidth))}px`
                    box.style.top = `${Math.max(0, Math.min(tooltip.caretY - box.offsetHeight / 2, chart.height - box.offsetHeight))}px`
                }
            }
        }
    }

    function togglePlayer(name: string) {
        const next = new Set(visible)
        if (next.has(name)) next.delete(name)
        else next.add(name)
        setVisible(next)
    }

    return (
        <section className="results-chart" aria-labelledby="chart-title">
            <div className="chart-heading">
                <h3 id="chart-title">{heading}</h3>
                <label className="score-toggle">
                    <input type="checkbox" checked={cumulative} onChange={event => setCumulative(event.target.checked)} />
                    Afficher le score total
                </label>
            </div>
            <div className="chart-legend" role="group" aria-label="Joueurs visibles">
                {legend.map(({ label, borderColor, borderDash }) => label === AI && predictions === 0 ? (
                    <span className="chart-no-predictions" key={label}>{label} · 0 prédiction</span>
                ) : (
                    <button type="button" key={label} onClick={() => togglePlayer(label)} aria-pressed={visible.has(label)}>
                        <SeriesMark borderColor={borderColor} borderDash={borderDash} />
                        {label}
                        {label === AI && predictions != null && ` · ${predictions} prédiction${predictions > 1 ? 's' : ''}`}
                    </button>
                ))}
            </div>
            <div className="chart-plot">
                <Line data={{ labels, datasets }} options={options} aria-label={heading} />
                <div hidden className="chart-tip" aria-hidden="true" ref={tooltipBox}>
                    <strong ref={tooltipScore} />
                    <div className="chart-tip-players" ref={tooltipPlayers} hidden>
                        {datasets.map(player => (
                            <span key={player.label}><SeriesMark {...player} />{player.label}</span>
                        ))}
                    </div>
                    <img ref={tooltipImage} alt="" style={{ display: 'none' }} />
                    <div ref={tooltipCaption} />
                </div>
            </div>
        </section>
    )
}

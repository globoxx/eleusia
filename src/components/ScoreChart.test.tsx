import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Line } from 'react-chartjs-2'
import type { Chart, ChartData, TooltipModel } from 'chart.js'
import ScoreChart from './ScoreChart'
import type { RoomData } from '../protocol'

vi.mock('react-chartjs-2', () => ({ Line: vi.fn(() => null) }))

const scores = { Ana: [50, -20], Bob: [0, 100] }
const history: RoomData['history'] = [{ image: 'first.png', label: 1 }, { image: 'second.png', label: -1 }]
const plot = () => vi.mocked(Line).mock.calls.at(-1)![0]

function hover(dataIndex: number, datasetIndex = 0) {
    const chart = { width: 800, height: 400 } as Chart<'line'>
    const { labels, datasets } = plot().data as ChartData<'line'>
    const dataset = datasets[datasetIndex]
    const raw = dataset.data[dataIndex]
    const tooltip = {
        opacity: 1, caretX: 30, caretY: 30,
        dataPoints: [{ dataIndex, dataset, raw, label: String(labels![dataIndex]), formattedValue: String(raw) }]
    } as TooltipModel<'line'>
    plot().options!.plugins!.tooltip!.external!.call(tooltip, { chart, tooltip })
}

const tiedNames = () => Array.from(document.querySelectorAll('.chart-tip-players:not([hidden]) span:not([hidden])'),
    element => element.textContent)

test('Le pseudo de l’élève passe en tête sans changer les couleurs, les motifs ou l’ordre des autres', () => {
    const names = Array.from({ length: 20 }, (_, i) => 'Atelier ' + (i + 1))
    const results = Object.fromEntries(names.map(name => [name, [0, 50]]))
    const teacher = render(<ScoreChart scores={results} pseudo="Prof" history={history} isCreator />)
    const order = () => screen.getAllByRole('button').map(b => b.textContent)
    const style = () => screen.getByRole('button', { name: 'Atelier 20' }).querySelector('svg')!.outerHTML
    const original = style()
    expect(order()).toEqual(names)
    teacher.unmount()
    render(<ScoreChart scores={results} pseudo="Atelier 20" history={history} isCreator={false} />)
    expect(order()).toEqual(['Atelier 20', ...names.slice(0, -1)])
    expect(screen.getAllByRole('button', { pressed: true })[0]).toHaveTextContent('Atelier 20')
    expect(style()).toBe(original)
    fireEvent.click(screen.getByRole('button', { name: 'Atelier 20' }))
    expect(order()[0]).toBe('Atelier 20')
})

test('L’infobulle réunit les joueurs visibles au même tour et au même score, avec leurs repères', () => {
    const results = { Lin: [50, 35], Sam: [50, 20], Lou: [49, 50] }
    render(<ScoreChart scores={results} pseudo="Prof" history={history} isCreator />)
    hover(0, 1)
    expect(screen.getByText('50 pts')).toBeVisible()
    expect(tiedNames()).toEqual(['Lin', 'Sam'])
    const marks = document.querySelectorAll('.chart-tip-players span:not([hidden]) svg')
    for (const [i, label] of ['Lin', 'Sam'].entries()) {
        expect(marks[i].outerHTML).toBe(screen.getByRole('button', { name: label }).querySelector('svg')!.outerHTML)
    }
    hover(1)
    expect(tiedNames()).toEqual([])
    expect(screen.getByText('Lin · 35 pts')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Lin' }))
    hover(0)
    expect(tiedNames()).toEqual([])
    expect(screen.getByText('Sam · 50 pts')).toBeVisible()
})

test('Le cumul regroupe les totaux identiques et distingue les absences IA des vrais zéros', () => {
    const results = { Ana: [10, -10], Bob: [0, 0], 'Eleus-IA': [null, 0] }
    render(<ScoreChart scores={results} pseudo="Prof" history={history} isCreator hasAI />)
    hover(0, 1)
    expect(tiedNames()).toEqual([])
    hover(1, 1)
    expect(tiedNames()).toEqual(['Bob', 'Eleus-IA'])
    fireEvent.click(screen.getByRole('checkbox'))
    hover(0)
    expect(screen.getByAltText('')).not.toBeVisible()
    expect(tiedNames()).toEqual(Object.keys(results))
    hover(1, 1)
    expect(tiedNames()).toEqual([])
    hover(2)
    expect(tiedNames()).toEqual(Object.keys(results))
    expect(screen.getByText('Image 2 refusée')).toBeVisible()
})

test('seules les courbes sélectionnées sont envoyées au graphique, même en mode cumulé', () => {
    render(<ScoreChart scores={scores} pseudo="Bob" history={history} isCreator={false} />)
    const initial = plot().data.datasets
    expect(initial).toHaveLength(1)
    expect(initial[0]).toMatchObject({ label: 'Bob', data: [0, 100] })
    fireEvent.click(screen.getByRole('button', { name: 'Ana' }))
    fireEvent.click(screen.getByRole('checkbox'))
    expect(plot().data.datasets.map(dataset => dataset.data)).toEqual([[0, 50, 30], [0, 0, 100]])
    expect(plot().data.datasets[1].borderColor).toBe(initial[0].borderColor)
})

test('l’infobulle réutilise son image et respecte le décalage du cumul', () => {
    render(<ScoreChart scores={scores} pseudo="Prof" history={history} isCreator />)
    expect(plot().data.datasets).toHaveLength(2)
    hover(0)
    const image = screen.getByAltText('')
    expect(image).toHaveAttribute('src', 'first.png')
    hover(1)
    expect(image).toHaveAttribute('src', 'second.png')
    fireEvent.click(screen.getByRole('checkbox'))
    hover(0)
    expect(image).not.toBeVisible()
    hover(1)
    expect(image).toBeVisible()
    expect(image).toHaveAttribute('src', 'first.png')
})

test('La courbe de l’IA préserve les absences et les vrais zéros, y compris en cumul', () => {
    const ai = { 'Eleus-IA': [null, 50, null, 0, -20] }
    render(<ScoreChart scores={ai} pseudo="Prof" history={[...history, ...history, history[0]]} isCreator hasAI />)
    expect(screen.getByRole('button', { name: 'Eleus-IA · 3 prédictions' })).toBeVisible()
    expect(plot().data.datasets[0].data).toEqual([null, 50, null, 0, -20])
    fireEvent.click(screen.getByRole('checkbox'))
    expect(plot().data.datasets[0].data).toEqual([0, null, 50, null, 50, 30])
})

test('Sans prédiction, le bilan indique le compte sans dessiner de courbe à zéro', () => {
    const result = { ...scores, 'Eleus-IA': [null, null] }
    render(<ScoreChart scores={result} pseudo="Prof" history={history} isCreator hasAI />)
    expect(screen.getByText('Eleus-IA · 0 prédiction')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Eleus-IA/ })).toBeNull()
    expect(plot().data.datasets.map(dataset => dataset.label)).toEqual(['Ana', 'Bob'])
    fireEvent.click(screen.getByRole('checkbox'))
    expect(plot().data.datasets).toHaveLength(2)
})

test('Le compteur de prédictions est réservé au robot', () => {
    render(<ScoreChart scores={{ 'Eleus-IA': [0, 0] }} pseudo="Prof" history={history} isCreator />)
    expect(screen.getByRole('button', { name: 'Eleus-IA' })).toBeVisible()
    expect(plot().data.datasets[0].data).toEqual([0, 0])
})

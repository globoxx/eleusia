import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Line } from 'react-chartjs-2'
import type { Chart, TooltipModel } from 'chart.js'
import ScoreChart from './ScoreChart'
import type { RoomData } from '../protocol'

vi.mock('react-chartjs-2', () => ({ Line: vi.fn(() => null) }))

const scores = { Ana: [50, -20], Bob: [0, 100] }
const history: RoomData['history'] = [{ image: 'first.png', label: 1 }, { image: 'second.png', label: -1 }]
const plot = () => vi.mocked(Line).mock.calls.at(-1)![0]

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
    const hover = (dataIndex: number) => {
        const chart = { width: 800, height: 400 } as Chart<'line'>
        const tooltip = {
            opacity: 1, caretX: 30, caretY: 30,
            dataPoints: [{ dataIndex, dataset: { label: 'Ana' }, label: '1', formattedValue: '50' }]
        } as TooltipModel<'line'>
        plot().options!.plugins!.tooltip!.external!.call(tooltip, { chart, tooltip })
    }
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

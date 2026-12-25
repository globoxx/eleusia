import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { moduleLoader } from './moduleLoader'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

test('Un module chargé reste disponible et une demande simultanée partage le téléchargement', async () => {
    const initial = vi.fn().mockResolvedValue('chargé')
    const load = moduleLoader('AIModel', initial)
    const first = load()
    expect(load()).toBe(first)
    await expect(first).resolves.toBe('chargé')
    expect(load()).toBe(first)
    expect(initial).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
})

test('Une panne déclenche une seule relance après une seconde, partagée entre les demandes', async () => {
    const initial = vi.fn().mockRejectedValueOnce(new Error('503')).mockResolvedValue('chargé')
    const load = moduleLoader('ScoreChart', initial)
    const first = load()
    await vi.advanceTimersByTimeAsync(999)
    expect(initial).toHaveBeenCalledOnce()
    expect(load()).toBe(first)
    await vi.advanceTimersByTimeAsync(1)
    await expect(first).resolves.toBe('chargé')
    await vi.runAllTimersAsync()
    expect(initial).toHaveBeenCalledTimes(2)
    expect(load()).toBe(first)
})

test('Après deux échecs le chargeur s’arrête et une nouvelle partie peut réessayer', async () => {
    const initial = vi.fn().mockRejectedValue(new Error('503'))
    const load = moduleLoader('AIModel', initial)
    const failure = expect(load()).rejects.toThrow('503')
    await vi.advanceTimersByTimeAsync(10000)
    await failure
    expect(initial).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
    initial.mockResolvedValue('chargé')
    await expect(load()).resolves.toBe('chargé')
    expect(initial).toHaveBeenCalledTimes(3)
})

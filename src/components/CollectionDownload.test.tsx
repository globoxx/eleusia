import { Blob } from 'node:buffer'
import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import Home from './Home'

const cards = ['a.png', 'b.png']
const words = readdirSync('public/images/words').filter(name => name.endsWith('.png'))
const data = new Blob([readFileSync('public/images_to_download/words.zip')])
const valid = { status: 200, blob: async () => data }

function prepare() {
  const get = vi.fn()
  vi.stubGlobal('fetch', get)
  const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const url = vi.fn(() => 'blob:collection')
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = url
    static revokeObjectURL = vi.fn()
  })
  render(<Home allImages={{ cards, words }} disabled={false} onEnter={vi.fn()} />)
  fireEvent.click(screen.getByText('Créer'))
  const select = screen.getByLabelText('Collection d’images')
  const download = () => screen.getByRole('button', { name: 'Télécharger la collection' })
  expect(download()).toBeDisabled()
  fireEvent.change(select, { target: { value: 'words' } })
  return { get, save, url, select, button: download() }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

test('la relance conserve le tri, télécharge le fichier validé une seule fois et reste silencieuse', async () => {
  const { get, save, url, button } = prepare()
  const rule = screen.getByLabelText('Règle d’acceptation')
  fireEvent.change(rule, { target: { value: 'Les mots courts' } })
  fireEvent.click(screen.getByLabelText(/Préparer les catégories/))
  fireEvent.click(screen.getByLabelText(words[0]))
  fireEvent.click(screen.getByRole('button', { name: /vers les images acceptées/ }))
  get.mockResolvedValueOnce({ status: 503 }).mockResolvedValueOnce(valid)
  fireEvent.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent('Téléchargement impossible.')
  expect(save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }))
  expect(button).toBeDisabled()
  expect(button).toHaveAttribute('aria-busy', 'true')
  fireEvent.click(button)
  await waitFor(() => expect(button).toBeEnabled())
  expect(get).toHaveBeenCalledTimes(2)
  expect(url).toHaveBeenCalledExactlyOnceWith(data)
  expect(save).toHaveBeenCalledOnce()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByRole('status')).toBeNull()
  expect(rule).toHaveValue('Les mots courts')
  expect(screen.getByRole('region', { name: 'Acceptées' })).toContainElement(screen.getByLabelText(words[0]))
})

test.each([
  ['erreur HTTP', { ...valid, status: 404 }],
  ['réponse partielle', { ...valid, status: 206 }],
  ['page HTML', { status: 200, blob: async () => new Blob(['<html>Erreur du serveur</html>']) }],
  ['fausse signature', { status: 200, blob: async () => new Blob(['PK\x03\x04' + 'x'.repeat(120)]) }]
])('aucun fichier enregistré après une %s', async (_, response) => {
  const { get, button, save, select } = prepare()
  get.mockResolvedValue(response)
  fireEvent.click(button)
  await screen.findByRole('alert')
  expect(save).not.toHaveBeenCalled()
  fireEvent.change(select, { target: { value: 'cards' } })
  expect(screen.queryByRole('alert')).toBeNull()
})

test('une coupure permet de réessayer, puis un changement de collection annule la demande tardive', async () => {
  const { get, save, button, select } = prepare()
  let complete!: (value: typeof valid) => void
  get.mockRejectedValueOnce(new TypeError('Réseau')).mockReturnValueOnce(new Promise(resolve => { complete = resolve }))
  fireEvent.click(button)
  fireEvent.click(await screen.findByRole('button', { name: 'Réessayer' }))
  const signal = get.mock.calls[1][1].signal
  fireEvent.change(select, { target: { value: 'cards' } })
  expect(signal.aborted).toBe(true)
  await act(async () => complete(valid))
  expect(save).not.toHaveBeenCalled()
  expect(screen.queryByRole('alert')).toBeNull()
})

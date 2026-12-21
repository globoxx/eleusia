import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import Home from './Home'

const images = { cards: ['coeur.png', 'pique.png'], shapes: ['carre.png', 'cercle.png'] }

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

test('la création conserve les réglages et les codes propres à chaque mode', () => {
  const enter = vi.fn()
  render(<Home allImages={images} disabled={false} onEnter={enter} />)
  fill('Pseudo', 'Alice')
  fill('Code de la salle', '702')
  fireEvent.click(screen.getByText('Créer'))
  fill('Code de la salle', '703')
  fill('Durée du tour', '15')
  fill('Collection d’images', 'cards')
  fill('Règle d’acceptation', 'Les cartes rouges')
  fireEvent.click(screen.getByLabelText('Limiter le nombre de joueurs'))
  const submit = screen.getByRole('button', { name: 'Créer la salle' })
  fill('Nombre de joueurs', '2.5')
  expect(submit).toBeDisabled()
  fill('Nombre de joueurs', '20')
  fireEvent.click(screen.getByText('Rejoindre'))
  expect(screen.getByLabelText('Code de la salle')).toHaveValue('702')
  fireEvent.click(screen.getByText('Créer'))
  fireEvent.click(submit)
  expect(enter).toHaveBeenCalledWith('703', 'Alice', {
    pseudo: 'Alice', roomId: '703', roundDuration: 15, imageSet: 'cards', sizeLimit: 20,
    rule: 'Les cartes rouges', autoRun: false, hasAI: false, acceptedImages: []
  })
})

test('la préparation exige deux catégories et ne mélange pas les collections', () => {
  const enter = vi.fn()
  render(<Home allImages={images} disabled={false} onEnter={enter} />)
  fireEvent.click(screen.getByText('Créer'))
  fill('Pseudo', 'Alice')
  fill('Code de la salle', '703')
  fill('Durée du tour', '10')
  fill('Collection d’images', 'cards')
  fill('Règle d’acceptation', 'Les cartes rouges')
  fireEvent.click(screen.getByLabelText(/Préparer les catégories/))
  const submit = screen.getByRole('button', { name: 'Préparer la salle' })
  expect(submit).toBeDisabled()
  fireEvent.click(screen.getByLabelText('coeur.png'))
  fireEvent.click(screen.getByRole('button', { name: /vers les images acceptées/ }))
  fireEvent.click(submit)
  expect(enter).toHaveBeenCalledWith('703', 'Alice', expect.objectContaining({
    autoRun: true, acceptedImages: ['coeur.png']
  }))
  fill('Collection d’images', 'shapes')
  expect(submit).toBeDisabled()
  expect(screen.queryByLabelText('coeur.png')).not.toBeInTheDocument()
})

test('les deux vues de préparation utilisent les miniatures et la partie conserve le fichier d’origine', () => {
  const enter = vi.fn()
  const source = 'images/objects/objet.png'
  render(
    <Home allImages={{ objects: [source, 'images/objects/autre.png'] }} disabled={false} onEnter={enter} />
  )
  fireEvent.click(screen.getByText('Créer'))
  fill('Pseudo', 'Alice')
  fill('Code de la salle', '704')
  fill('Durée du tour', '10')
  fill('Collection d’images', 'objects')
  fill('Règle d’acceptation', 'Objet rouge')
  fireEvent.click(screen.getByLabelText(/Préparer les catégories/))
  const paths = screen.getAllByAltText('').map(element => element.getAttribute('src'))
  expect(paths.filter(url => url === '/thumbnails/objects/objet.png')).toHaveLength(2)
  expect(paths).not.toContain(source)
  fireEvent.click(screen.getByLabelText(source))
  fireEvent.click(screen.getByRole('button', { name: /vers les images acceptées/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Préparer la salle' }))
  expect(enter).toHaveBeenCalledWith('704', 'Alice', expect.objectContaining({ acceptedImages: [source] }))
})

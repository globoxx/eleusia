import { expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import Home from './Home'

const images = { cards: ['coeur.png', 'pique.png'], shapes: ['carre.png', 'cercle.png'] }

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

test('La création et la connexion conservent accents, majuscules et zéros après normalisation', () => {
  const enter = vi.fn()
  render(<Home allImages={images} disabled={false} onEnter={enter} />)
  fill('Pseudo', '  Le\u0301a  M. ')
  fill('Code de la salle', '  00E\u0301\u00a0 09  ')
  fireEvent.click(screen.getByRole('button', { name: 'Rejoindre la salle' }))
  expect(enter).toHaveBeenCalledWith('00É 09', 'Léa M.')
  fireEvent.blur(screen.getByLabelText('Pseudo'))
  expect(screen.getByLabelText('Pseudo')).toHaveValue('Léa M.')
  fireEvent.click(screen.getByText('Créer'))
  fill('Code de la salle', '  00E\u0301  09 ')
  fireEvent.blur(screen.getByLabelText('Code de la salle'))
  expect(screen.getByLabelText('Code de la salle')).toHaveValue('00É 09')
  fill('Durée du tour', '10')
  fill('Collection d’images', 'cards')
  fill('Règle d’acceptation', 'Les  rouges')
  fireEvent.click(screen.getByRole('button', { name: 'Créer la salle' }))
  expect(enter).toHaveBeenLastCalledWith('00É 09', 'Léa M.', expect.objectContaining({
    pseudo: 'Léa M.', roomId: '00É 09', rule: 'Les  rouges'
  }))
})

test('Un pseudo de 15 caractères après normalisation conserve sa dernière lettre', () => {
  const enter = vi.fn()
  render(<Home allImages={images} disabled={false} onEnter={enter} />)
  fill('Pseudo', ' Le\u0301a   12345678901 ')
  fill('Code de la salle', '09')
  fireEvent.click(screen.getByRole('button', { name: 'Rejoindre la salle' }))
  expect(enter).toHaveBeenCalledWith('09', 'Léa 12345678901')
  fill('Pseudo', '12345678901234🌈')
  expect(screen.getByLabelText('Pseudo')).toHaveValue('12345678901234')
  fill('Pseudo', '  \u00a0 ')
  expect(screen.getByRole('button', { name: 'Rejoindre la salle' })).toBeDisabled()
})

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

test('L’aperçu utilise toute la collection et recalcule le décompte à chaque sélection', () => {
  const cards = Array.from({ length: 52 }, (_, i) => i + '.png')
  const animals = Array.from({ length: 198 }, (_, i) => i + '.jpg')
  render(<Home allImages={{ cards, animals, shapes: ['forme.png'] }} disabled={false}
    onEnter={vi.fn()} onRequestImages={vi.fn()} />)
  fireEvent.click(screen.getByText('Créer'))
  fill('Collection d’images', 'cards')
  expect(screen.getByText('Aperçu · 52 images')).toBeVisible()
  expect(screen.queryByText(/décompte max/)).toBeNull()
  fill('Durée du tour', '10')
  expect(screen.getByText('8 min 40 s de décompte max.')).toBeVisible()
  fill('Durée du tour', '30')
  expect(screen.getByText('26 min de décompte max.')).toBeVisible()
  fill('Collection d’images', 'animals')
  expect(screen.getByText('99 min de décompte max.')).toBeVisible()
  fill('Collection d’images', 'shapes')
  expect(screen.getByText('Aperçu · 1 image')).toBeVisible()
  expect(screen.getByText('30 s de décompte max.')).toBeVisible()
  fill('Collection d’images', '')
  expect(screen.queryByText(/décompte max/)).toBeNull()
})

test('Les règles restent accessibles depuis l’accueil et l’aide de préparation distingue le rôle de MobileNet', async () => {
  const enter = vi.fn()
  render(<Home allImages={images} disabled={false} onEnter={enter} />)
  fireEvent.click(screen.getByRole('button', { name: 'Règles du jeu' }))
  expect(screen.getByRole('dialog')).toHaveTextContent('C’est l’apprentissage supervisé.')
  fireEvent.click(screen.getByRole('button', { name: 'Fermer les règles' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Créer' }))
  fireEvent.mouseOver(screen.getByRole('button', { name: 'Aide sur le joueur IA' }))
  expect(await screen.findByRole('tooltip')).toHaveTextContent('MobileNet V3 repère les caractéristiques visuelles des images.')
  expect(screen.getByRole('tooltip')).toHaveTextContent('le joueur IA apprend à les classer')
  expect(enter).not.toHaveBeenCalled()
})

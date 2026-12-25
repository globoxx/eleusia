import { expect, test } from 'vitest'
import { createEvent, fireEvent, render, screen, within } from '@testing-library/react'
import ImagesContainer, { historyGrid } from './ImagesContainer'

test('les 197 exemples précédents restent répartis sur des lignes complètes avant la dernière image', () => {
    for (const [width, height] of [[360, 200], [480, 230], [710, 350]]) {
        for (const aspect of [0.69, 1, 4 / 3]) {
            for (let count = 1; count <= 197; count++) {
                const { columns, rows, gap } = historyGrid(count, width, height, aspect)
                expect(columns * rows).toBeGreaterThanOrEqual(count)
                expect((rows - 1) * columns).toBeLessThan(count)
                expect(Math.min(width / columns, height / rows) - gap).toBeGreaterThan(0)
            }
        }
    }
})

test('la grille utilise le format des images et les dimensions disponibles', () => {
    const square = historyGrid(24, 450, 230, 1)
    const portrait = historyGrid(24, 450, 230, 0.69)
    expect(square).toMatchObject({ columns: 6, rows: 4 })
    expect(portrait).toMatchObject({ columns: 8, rows: 3 })
    expect(historyGrid(24, 230, 450, 1).rows).toBeGreaterThan(square.rows)
})

test('aucun exemple n’est retiré de la liste au fil des corrections', () => {
    const images = Array.from({ length: 197 }, (_, i) => `carte-${i}.png`)
    const { rerender } = render(<ImagesContainer images={[]} accepted />)
    expect(screen.getByText('Aucune image acceptée')).toBeVisible()
    rerender(<ImagesContainer images={images} accepted />)
    const list = screen.getByRole('list', { name: 'Images acceptées' })
    expect(within(list).getAllByRole('img').map(img => img.getAttribute('src'))).toEqual(images)
})

test('la grille des mots alloue plus de largeur au texte que pour une photo carrée', () => {
    const images = Array.from({ length: 50 }, (_, i) => `images/words/${i}.png`)
    render(<ImagesContainer images={images} accepted={false} />)
    const list = screen.getByRole('list', { name: 'Images refusées' })
    expect(list).toHaveAttribute('data-words', 'true')
    expect(historyGrid(50, 480, 240, 360 / (270 * 0.16)).columns)
        .toBeLessThan(historyGrid(50, 480, 240, 1).columns)
})

test.each([true, false])('le survol agrandit uniquement la vignette visée et préserve la grille (acceptée = %s)', accepted => {
    const images = Array.from({ length: 99 }, (_, i) => `images/animals/${i}.jpg`)
    const { container } = render(<ImagesContainer images={images} accepted={accepted} />)
    const list = screen.getByRole('list')
    const tiles = within(list).getAllByRole('listitem')
    const preview = () => container.querySelector('.history-preview')
    expect(preview()).toBeNull()
    fireEvent.mouseEnter(tiles[0])
    expect(preview()).toHaveTextContent(accepted ? 'Acceptée' : 'Refusée')
    expect(preview()?.querySelector('img')).toHaveAttribute('src', images[0])
    fireEvent.mouseLeave(tiles[0])
    fireEvent.mouseEnter(tiles[98])
    expect(preview()?.querySelector('img')).toHaveAttribute('src', images[98])
    expect(list.children).toHaveLength(99)
    fireEvent.mouseLeave(tiles[98])
    expect(preview()).toBeNull()
})

test('un aperçu de mot peut être fermé avec Échap ou en quittant la fenêtre', () => {
    const { container } = render(<ImagesContainer images={['images/words/texte.png']} accepted />)
    const tile = screen.getByRole('listitem')
    fireEvent.mouseEnter(tile)
    expect(container.querySelector('.history-preview')).toHaveAttribute('data-words', 'true')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(container.querySelector('.history-preview')).toBeNull()
    fireEvent.mouseLeave(tile)
    fireEvent.mouseEnter(tile)
    fireEvent.blur(window)
    expect(container.querySelector('.history-preview')).toBeNull()
})

test('L’aperçu tactile survit aux événements souris synthétiques et se ferme au toucher extérieur', () => {
    const { container } = render(<ImagesContainer compact images={['carte.png']} accepted />)
    const tile = screen.getByRole('listitem')
    const tap = createEvent.pointerUp(tile)
    Object.defineProperty(tap, 'pointerType', { value: 'touch' })
    fireEvent(tile, tap)
    fireEvent.mouseEnter(tile)
    fireEvent.mouseLeave(tile)
    fireEvent.scroll(screen.getByRole('list'))
    expect(container.querySelector('.history-preview img')).toHaveAttribute('src', 'carte.png')
    fireEvent.pointerDown(document.body)
    expect(container.querySelector('.history-preview')).toBeNull()
})

test('Le format compact garde toutes les images et une hauteur minimale pour le toucher', () => {
    const images = Array.from({ length: 197 }, (_, i) => `image-${i}.jpg`)
    const { rerender } = render(<ImagesContainer compact images={images} accepted />)
    const list = screen.getByRole('list')
    expect(list.style.gridTemplateRows).toContain('44px')
    expect(list.children).toHaveLength(197)
    rerender(<ImagesContainer images={images} accepted />)
    expect(list.style.gridTemplateRows).not.toContain('44px')
})

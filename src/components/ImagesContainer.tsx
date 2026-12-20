import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import CheckRounded from '@mui/icons-material/CheckRounded'
import CloseRounded from '@mui/icons-material/CloseRounded'

type HistoryProps = { images: string[], accepted: boolean }

// Maximise the size of a complete image, accounting for the last, possibly partial row.
export function historyGrid(count: number, width: number, height: number, aspect: number) {
    const gap = count > 48 ? 2 : count > 18 ? 4 : 6
    let columns = 1
    let bestHeight = 0
    for (let cols = columns; cols <= count; cols++) {
        const rows = Math.ceil(count / cols)
        const cellWidth = (width - (cols - 1) * gap) / cols
        const cellHeight = (height - (rows - 1) * gap) / rows
        const imageHeight = Math.min(cellWidth / aspect, cellHeight)
        if (imageHeight > bestHeight) {
            bestHeight = imageHeight
            columns = cols
        }
    }
    return { columns, rows: Math.ceil(count / columns), gap }
}

type Preview = { src: string, above: boolean } | null

// Pointer changes update only the floating preview. Keep the grid and its
// ResizeObserver independent of mouse movement, including on the last round.
const Thumbnails = React.memo(function Thumbnails({ images, accepted, setPreview }: HistoryProps & {
    setPreview: (preview: Preview) => void
}) {
    const list = useRef<HTMLUListElement>(null)
    const [size, setSize] = useState({ width: 0, height: 0 })
    const [aspect, setAspect] = useState(1)
    const words = images[0].startsWith('images/words/')
    // The words occupy the middle 16% band of each 360 × 270 slide (see CSS).
    const tileAspect = words ? 360 / (270 * 0.16) : aspect

    function showPreview(tile: HTMLLIElement, src: string) {
        const column = tile.closest('.game-history-column')?.getBoundingClientRect()
        const rect = tile.getBoundingClientRect()
        const middle = column ? column.top + column.height / 2 : window.innerHeight / 2
        setPreview({ src, above: rect.top + rect.height / 2 > middle })
    }

    useLayoutEffect(() => {
        const element = list.current
        if (!element) return
        const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight })
        measure()
        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', measure)
            return () => window.removeEventListener('resize', measure)
        }
        const observer = new ResizeObserver(measure)
        observer.observe(element)
        return () => observer.disconnect()
    }, [])

    const { columns, rows, gap } = historyGrid(images.length, size.width, size.height, tileAspect)
    return (
        <ul ref={list} className="game-thumbs" data-words={words} aria-label={accepted ? 'Images acceptées' : 'Images refusées'}
            style={{
                gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
                gap
            }}>
            {images.map((image, index) => (
                <li key={image}
                    onMouseEnter={event => showPreview(event.currentTarget, image)}
                    onMouseLeave={() => setPreview(null)}>
                    <img decoding="async" src={image} alt={accepted ? 'Accepté' : 'Refusé'}
                        onLoad={!words && index === images.length - 1 ? event => {
                            // Use the first correction as a stable reference for the collection's format.
                            const { naturalWidth, naturalHeight } = event.currentTarget
                            setAspect(naturalWidth / naturalHeight)
                        } : undefined} />
                </li>
            ))}
        </ul>
    )
})

function ImagesContainer({ images, accepted }: HistoryProps) {
    const [preview, setPreview] = useState<Preview>(null)

    useEffect(() => {
        if (!preview) return
        const dismiss = () => setPreview(null)
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') dismiss()
        }
        window.addEventListener('keydown', onKey)
        window.addEventListener('blur', dismiss)
        return () => {
            window.removeEventListener('keydown', onKey)
            window.removeEventListener('blur', dismiss)
        }
    }, [preview])

    return (
        <section className="panel game-history">
            <h2>
                <span className={accepted ? 'game-yes' : 'game-no'}>
                    {accepted ? <CheckRounded /> : <CloseRounded />}
                </span>
                {accepted ? 'Acceptées' : 'Refusées'}
            </h2>
            {images.length ? (
                <Thumbnails images={images} accepted={accepted} setPreview={setPreview} />
            ) : (
                <p className="game-empty">Aucune image {accepted ? 'acceptée' : 'refusée'}</p>
            )}
            {preview && (
                <div className="history-preview" aria-hidden="true"
                    data-above={preview.above} data-words={preview.src.startsWith('images/words/')}>
                    <span className={accepted ? 'game-yes' : 'game-no'}>
                        {accepted ? <CheckRounded /> : <CloseRounded />}
                        {accepted ? 'Acceptée' : 'Refusée'}
                    </span>
                    <img key={preview.src} src={preview.src} alt="" />
                </div>
            )}
        </section>
    )
}

export default React.memo(ImagesContainer)

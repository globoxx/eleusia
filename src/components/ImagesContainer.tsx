import { memo, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import CheckRounded from '@mui/icons-material/CheckRounded'
import CloseRounded from '@mui/icons-material/CloseRounded'
import PointsFeedback from './PointsFeedback'

type HistoryProps = { images: string[], accepted: boolean, compact?: boolean }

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

type Preview = { src: string, above: boolean, touch: boolean } | null

// Pointer changes update only the floating preview. Keep the grid and its
// ResizeObserver independent of mouse movement, including on the last round.
const Thumbnails = memo(function Thumbnails({ images, accepted, compact, setPreview }: HistoryProps & {
    setPreview: Dispatch<SetStateAction<Preview>>
}) {
    const list = useRef<HTMLUListElement>(null)
    const [size, setSize] = useState({ width: 0, height: 0 })
    const [aspect, setAspect] = useState(1)
    const words = images[0].startsWith('images/words/')
    // The words occupy the middle 16% band of each 360 × 270 slide (see CSS).
    const tileAspect = words ? 360 / (270 * 0.16) : aspect

    function showPreview(tile: HTMLLIElement, src: string, touch = false) {
        const column = tile.closest('.game-history-column')?.getBoundingClientRect()
        const rect = tile.getBoundingClientRect()
        const middle = column ? column.top + column.height / 2 : window.innerHeight / 2
        const next = { src, above: rect.top + rect.height / 2 > middle, touch }
        setPreview(previous => previous?.touch && !touch ? previous : next)
    }

    // A tap also fires compatibility mouse events and dismisses the previous
    // score, which may scroll the list. Only the next press closes a touch preview.
    function dismissHover() {
        setPreview(previous => previous?.touch ? previous : null)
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

    // On a phone, keep a usable tap target even late in a long game.
    // Let the history scroll instead of shrinking every example to a few pixels.
    useLayoutEffect(() => {
        if (compact && list.current) list.current.scrollTop = 0
    }, [compact, images])
    const grid = historyGrid(images.length, size.width, size.height, tileAspect)
    const gap = compact ? Math.max(grid.gap, 4) : grid.gap
    const columns = compact
        ? Math.min(grid.columns, Math.max(1, Math.floor((size.width + gap) / ((words ? 128 : 44) + gap))))
        : grid.columns
    const rows = Math.ceil(images.length / columns)
    return (
        <ul ref={list} className="game-thumbs" data-words={words} aria-label={accepted ? 'Images acceptées' : 'Images refusées'}
            onScroll={dismissHover}
            style={{
                gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${rows}, minmax(${compact ? '44px' : '0'}, 1fr))`,
                gap
            }}>
            {images.map((image, index) => (
                <li key={image}
                    onPointerUp={event => {
                        if (event.pointerType === 'touch') showPreview(event.currentTarget, image, true)
                    }}
                    onMouseEnter={event => showPreview(event.currentTarget, image)}
                    onMouseLeave={dismissHover}>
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

function ImagesContainer({ images, accepted, compact, points, zeroLabel }: HistoryProps & { points?: number | null, zeroLabel?: string }) {
    const [preview, setPreview] = useState<Preview>(null)

    useEffect(() => {
        if (!preview) return
        const dismiss = () => setPreview(null)
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') dismiss()
        }
        window.addEventListener('keydown', onKey)
        window.addEventListener('blur', dismiss)
        window.addEventListener('pointerdown', dismiss, true)
        return () => {
            window.removeEventListener('keydown', onKey)
            window.removeEventListener('blur', dismiss)
            window.removeEventListener('pointerdown', dismiss, true)
        }
    }, [preview])

    return (
        <section className="panel game-history">
            <div className="game-history-heading">
                <h2>
                    <span className={accepted ? 'game-yes' : 'game-no'}>
                        {accepted ? <CheckRounded /> : <CloseRounded />}
                    </span>
                    {accepted ? 'Acceptées' : 'Refusées'}
                </h2>
                {points != null && (
                    <PointsFeedback key={images.length} points={points} accepted={accepted} zeroLabel={zeroLabel} />
                )}
            </div>
            {images.length ? (
                <Thumbnails images={images} accepted={accepted} compact={compact} setPreview={setPreview} />
            ) : (
                <p className="game-empty">Aucune image {accepted ? 'acceptée' : 'refusée'}</p>
            )}
            {preview && (
                <div className="history-preview" aria-hidden="true" data-touch={preview.touch}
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

export default memo(ImagesContainer)

import { memo, useState, type ReactNode } from 'react'
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded'
import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded'
import CheckRounded from '@mui/icons-material/CheckRounded'
import CloseRounded from '@mui/icons-material/CloseRounded'
import CollectionThumbnail from './CollectionThumbnail'

type TransferProps = {
  visible: boolean
  images: string[]
  accepted: string[]
  onChange: (images: string[]) => void
}

function TransferImage({ visible, images, accepted, onChange }: TransferProps) {
  const [selected, setSelected] = useState(new Set<string>())
  if (!visible || !images.length) return null

  const acceptedSet = new Set(accepted)
  const refused = images.filter(image => !acceptedSet.has(image))
  const toAccept = refused.filter(image => selected.has(image))
  const toRefuse = accepted.filter(image => selected.has(image))

  function select(items: string[], checked: boolean) {
    const next = new Set(selected)
    for (const item of items) {
      if (checked) next.add(item)
      else next.delete(item)
    }
    setSelected(next)
  }

  function category(title: string, items: string[], checked: string[], icon: ReactNode) {
    return (
      <section className="transfer-category" aria-label={title}>
        <div className="transfer-heading">
          {icon}
          <h3>{title}</h3>
          <label>
            {checked.length} / {items.length}
            <input type="checkbox" aria-label={`Tout sélectionner dans « ${title} »`}
              ref={input => {
                if (input) input.indeterminate = checked.length > 0 && checked.length < items.length
              }}
              checked={items.length > 0 && checked.length === items.length} disabled={!items.length}
              onChange={e => select(items, e.target.checked)} />
          </label>
        </div>
        <div className="transfer-images">
          {items.length ? items.map(image => (
            <label key={image}>
              <input type="checkbox" checked={selected.has(image)} aria-label={image}
                onChange={e => select([image], e.target.checked)} />
              <CollectionThumbnail image={image} />
            </label>
          )) : <p>Déplacez au moins une image ici.</p>}
        </div>
      </section>
    )
  }

  return (
    <div className="settings-transfer">
      <p>Sélectionnez les images et déplacez-les avec les flèches. Chaque catégorie doit contenir au moins une image.</p>
      <div className="transfer-columns">
        {category('Refusées', refused, toAccept, <CloseRounded />)}
        <div className="transfer-arrows">
          <button type="button" className="btn" aria-label="Déplacer vers les images acceptées"
            title="Accepter les images sélectionnées" disabled={!toAccept.length}
            onClick={() => { onChange([...accepted, ...toAccept]); select(toAccept, false) }}>
            <ArrowForwardRounded />
          </button>
          <button type="button" className="btn" aria-label="Déplacer vers les images refusées"
            title="Refuser les images sélectionnées" disabled={!toRefuse.length}
            onClick={() => { onChange(accepted.filter(item => !selected.has(item))); select(toRefuse, false) }}>
            <ArrowBackRounded />
          </button>
        </div>
        {category('Acceptées', accepted, toRefuse, <CheckRounded />)}
      </div>
    </div>
  )
}

export default memo(TransferImage)

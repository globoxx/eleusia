import { useState } from 'react'
import Tooltip from '@mui/material/Tooltip'
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded'
import ExpandMoreRounded from '@mui/icons-material/ExpandMoreRounded'
import HelpOutlineRounded from '@mui/icons-material/HelpOutlineRounded'
import PhotoLibraryOutlined from '@mui/icons-material/PhotoLibraryOutlined'
import ScheduleRounded from '@mui/icons-material/ScheduleRounded'
import type { CreateRoom, ImageSets } from '../protocol'
import CollectionThumbnail from './CollectionThumbnail'
import CollectionDownload from './CollectionDownload'
import TransferImage from './TransferImage'
import './RoomSettings.css'

type RoomSettingsProps = {
  allImages: ImageSets
  active: boolean
  disabled: boolean
  pending: boolean
  onCreate: (options: Omit<CreateRoom, 'pseudo' | 'roomId'>) => void
}

const collections = {
  cards: 'Cartes', shapes: 'Formes', faces: 'Visages', cars: 'Voitures',
  animals: 'Animaux', abstract: 'Art abstrait', objects: 'Objets', words: 'Mots'
}

function countdownDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return [minutes && `${minutes} min`, rest && `${rest} s`].filter(Boolean).join(' ')
}

function Hint({ title, text }: { title: string, text: string }) {
  return (
    <Tooltip title={text} placement="top" describeChild arrow>
      <button type="button" className="settings-hint" aria-label={title}>
        <HelpOutlineRounded fontSize="small" />
      </button>
    </Tooltip>
  )
}

export default function RoomSettings({ allImages, active, disabled, pending, onCreate }: RoomSettingsProps) {
  const [duration, setDuration] = useState('')
  const [imageSet, setImageSet] = useState('')
  const [rule, setRule] = useState('')
  const [autoRun, setAutoRun] = useState(false)
  const [accepted, setAccepted] = useState<string[]>([])
  const [hasAI, setHasAI] = useState(false)
  const [limited, setLimited] = useState(false)
  const [limit, setLimit] = useState('')

  const images = allImages[imageSet] ?? []
  const sizeLimit = limited ? Number(limit) : 1000
  const invalidLimit = !Number.isSafeInteger(sizeLimit) || sizeLimit < 1
  const canCreate = !disabled && !!duration && !!rule.trim() && images.length > 0 && !invalidLimit &&
    (!autoRun || (accepted.length > 0 && accepted.length < images.length))

  function create() {
    onCreate({
      roundDuration: Number(duration), imageSet, rule: rule.trim(), hasAI, sizeLimit,
      autoRun, acceptedImages: autoRun ? accepted : []
    })
  }

  return (
    <fieldset className="room-settings" hidden={!active} disabled={!active || pending}>
      <div className="settings-fields">
        <div>
          <label className="field-label" htmlFor="round-duration">Durée du tour</label>
          <div className="settings-select">
            <ScheduleRounded />
            <select className="field-control" id="round-duration" required
              value={duration} onChange={e => setDuration(e.target.value)}>
              <option value="">Choisissez une durée</option>
              {[10, 15, 20, 30].map(seconds => (
                <option key={seconds} value={seconds}>{seconds} secondes</option>
              ))}
            </select>
            <ExpandMoreRounded />
          </div>
        </div>
        <div>
          <label className="field-label" htmlFor="image-set">Collection d’images</label>
          <div className="settings-collection">
            <div className="settings-select">
              <PhotoLibraryOutlined />
              <select className="field-control" id="image-set" required value={imageSet}
                onChange={e => { setImageSet(e.target.value); setAccepted([]) }}>
                <option value="">Choisissez une collection</option>
                {Object.entries(collections).map(([value, name]) => (
                  <option key={value} value={value}>{name}</option>
                ))}
              </select>
              <ExpandMoreRounded />
            </div>
            {active && <CollectionDownload key={imageSet} collection={imageSet} images={images} />}
          </div>
        </div>
        <div>
          <label className="field-label" htmlFor="game-rule">Règle d’acceptation</label>
          <textarea className="field-control" id="game-rule" required value={rule}
            placeholder="Décrivez les images à accepter. La règle sera révélée en fin de partie."
            onChange={e => setRule(e.target.value)} />
        </div>
        <div>
          <div className="field-label settings-preview-label">
            {images.length ? `Aperçu · ${images.length} image${images.length > 1 ? 's' : ''}` : 'Aperçu de la collection'}
            {images.length > 0 && duration && (
              <span>{countdownDuration(images.length * Number(duration))} de décompte max.</span>
            )}
          </div>
          <div className="settings-preview" key={imageSet}>
            {images.length ? images.slice(0, 50).map(image => (
              <CollectionThumbnail key={image} image={image} />
            )) : <span>Choisissez une collection pour voir ses images.</span>}
          </div>
        </div>
      </div>

      <div className="settings-options">
        <div className="settings-option">
          <label>
            <input type="checkbox" checked={autoRun} onChange={e => setAutoRun(e.target.checked)} />
            Préparer les catégories à l’avance
          </label>
          <Hint title="Aide sur la préparation"
            text="Classez les images avant la partie. Sinon, vous devrez les accepter ou les refuser à chaque tour." />
        </div>
        <div className="settings-option">
          <label>
            <input type="checkbox" checked={hasAI} onChange={e => setHasAI(e.target.checked)} />
            Ajouter une IA comme joueur (bêta)
          </label>
          <Hint title="Aide sur le joueur IA"
            text="MobileNet V3 repère les caractéristiques visuelles des images. À partir de vos corrections, le joueur IA apprend à les classer." />
        </div>
        <div className="settings-option">
          <label>
            <input type="checkbox" checked={limited}
              onChange={e => { setLimited(e.target.checked); setLimit('') }} />
            Limiter le nombre de joueurs
          </label>
          {limited && (
            <input className="field-control settings-limit" type="number" min="1" step="1"
              aria-label="Nombre de joueurs" aria-invalid={!!limit && invalidLimit}
              value={limit} onChange={e => setLimit(e.target.value)} />
          )}
        </div>
      </div>
      {limited && (invalidLimit || hasAI) && (
        <p className="settings-limit-help" role="status">
          {invalidLimit && 'Indiquez un nombre entier positif. '}
          {hasAI && 'L’IA compte comme un joueur.'}
        </p>
      )}

      <TransferImage key={imageSet} visible={autoRun} images={images}
        accepted={accepted} onChange={setAccepted} />
      <button type="button" className="btn primary settings-submit" disabled={!canCreate} aria-busy={pending} onClick={create}>
        {pending ? <><span className="game-spinner" aria-hidden="true" />Création…</>
          : <>{autoRun ? 'Préparer la salle' : 'Créer la salle'}<ArrowForwardRounded /></>}
      </button>
    </fieldset>
  )
}

import PhotoStrip from './PhotoStrip'
import { useEffect, useState } from 'react'
import { maxPseudoLength, normalizeIdentity, type CreateRoom, type ImageSets } from '../protocol'
import Header from './Header'
import RoomSettings from './RoomSettings'
import './Home.css'

type HomeProps = {
  allImages: ImageSets
  onRequestImages?: () => void
  disabled: boolean
  pending?: boolean
  onEnter: (room: string, pseudo: string, options?: CreateRoom) => void
}

const icons = {
  person: 'M20 21v-1a7 6 0 0 0-7-6h-2a7 6 0 0 0-7 6v1M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  hash: 'M10 3 6 21m12-18-4 18M4 9h17M3 15h17',
  arrow: 'M3 12h17M13 5l7 7-7 7'
}

// Apply the existing length limit after normalization. Native maxLength
// would cut pasted text before composing accents or collapsing whitespace.
function limitPseudo(value: string) {
  const normalized = normalizeIdentity(value)
  if (normalized.length <= maxPseudoLength) return value
  // Do not leave half a surrogate pair at the end of a truncated paste.
  return normalized.slice(0, maxPseudoLength).replace(/[\uD800-\uDBFF]$/u, '')
}

function HomeIcon({ name }: {name: keyof typeof icons}) {
  return <svg aria-hidden="true" width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth={name === "arrow" ? 2.2 : 1.55} strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[name]} />
  </svg>
}

export default function Home({ allImages, disabled, pending = false, onEnter, onRequestImages }: HomeProps) {
  const [create, setCreate] = useState(false)
  const [settingsMounted, setSettingsMounted] = useState(false)
  useEffect(() => {
    if (create && !disabled && !Object.keys(allImages).length) onRequestImages?.()
  }, [allImages, create, disabled, onRequestImages])

  const [pseudo, setPseudo] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [createCode, setCreateCode] = useState('')
  const code = create ? createCode : joinCode
  const roomId = normalizeIdentity(code)
  const name = normalizeIdentity(pseudo)
  const setCode = create ? setCreateCode : setJoinCode
  const unavailable = disabled || pending || !roomId || !name

  function join() {
    if (create || unavailable) return
    setJoinCode(roomId)
    onEnter(roomId, name)
  }

  return (
    <>
      <Header />
      <main className={create ? 'home-create' : 'home-join'}>
        {!create && <section className="home-intro">
          <h1>Dans la peau<br /> d’une <span>IA</span></h1>
          <p>Classez les images et découvrez la règle secrète du maître du jeu.</p>
          <PhotoStrip />
        </section>}
        <section className="panel home-form" aria-label={create ? 'Créer une salle' : 'Rejoindre une salle'}>
          <div className="home-switch" role="group" aria-label="Mode de jeu">
            <button type="button" disabled={pending} aria-pressed={!create} onClick={() => setCreate(false)}>Rejoindre</button>
            <button type="button" disabled={pending} aria-pressed={create} onClick={() => { setSettingsMounted(true); setCreate(true) }}>Créer</button>
          </div>
          <div className="home-fields">
            <label>
              <span className="field-label">Pseudo</span>
              <span className="home-input">
                <HomeIcon name="person" />
                <input className="field-control" required disabled={pending} value={pseudo} onBlur={() => setPseudo(name)}
                  onChange={e => setPseudo(limitPseudo(e.target.value))} />
              </span>
            </label>
            <label>
              <span className="field-label">Code de la salle</span>
              <span className="home-input">
                <HomeIcon name="hash" />
                <input className="field-control" required disabled={pending} value={code} onChange={e => setCode(e.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !event.repeat && !event.nativeEvent.isComposing) join()
                  }}
                  onBlur={() => setCode(roomId)} />
              </span>
            </label>
          </div>
          {settingsMounted && <RoomSettings allImages={allImages} active={create} disabled={unavailable} pending={create && pending}
            onCreate={settings => onEnter(roomId, name, { ...settings, roomId, pseudo: name })} />}
          {!create && <button type="button" className="btn primary join-button" disabled={unavailable}
              aria-busy={pending} onClick={join}>
            {pending ? <><span className="game-spinner" aria-hidden="true" />Connexion…</>
              : <>Rejoindre la salle <HomeIcon name="arrow" /></>}
          </button>}
        </section>
      </main>
    </>
  )
}

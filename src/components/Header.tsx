import type { ReactNode } from 'react'
import { RulesButton } from './Modals/RulesModal'

type HeaderProps = { room: string, onLeave: () => void, showRules: boolean, actions?: ReactNode } | { room?: never }

export default function Header(props: HeaderProps) {
  return (
    <header className="site-header">
      <div className="site-brand"><img src="/icon.svg" alt="" />Eleusia</div>
      {props.room === undefined ? <RulesButton /> : (
        <>
          <h1 className="site-title" title={props.room}>Salle {props.room}</h1>
          <div className="room-actions">
            {props.actions}
            {props.showRules && <RulesButton compact />}
            <button type="button" className="btn quit" aria-label="Quitter" onClick={props.onLeave}>
              <svg width="1.3em" height="1.3em" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M14 7V5Q14 3 12 3H5Q3 3 3 5V19Q3 21 5 21H12Q14 21 14 19V17M10 12H22M18 8L22 12L18 16"/>
              </svg>
              <span>Quitter</span>
            </button>
          </div>
        </>
      )}
    </header>
  )
}

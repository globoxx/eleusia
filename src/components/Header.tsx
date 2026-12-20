export function BookIcon() {
  return <svg width="1.4em" height="1.4em" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 6Q8 3 2 4.5V19Q8 17 12 20Q16 17 22 19V4.5Q16 3 12 6ZM12 6V20" />
  </svg>
}

type HeaderProps = { room: string, onLeave: () => void } | { onRules: () => void }

export default function Header(props: HeaderProps) {
  return (
    <header className="site-header">
      <div className="site-brand"><img src="/icon.svg" alt="" />Eleusia</div>
      {'onRules' in props
        ? <button className="btn" type="button" onClick={props.onRules}><BookIcon />Règles du jeu</button>
        : <>
          <h1 className="site-title" title={props.room}>Salle {props.room}</h1>
          <button type="button" className="btn quit" onClick={props.onLeave}>
            <svg width="1.3em" height="1.3em" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 7V5Q14 3 12 3H5Q3 3 3 5V19Q3 21 5 21H12Q14 21 14 19V17M10 12H22M18 8L22 12L18 16"/>
            </svg>
            Quitter
          </button>
        </>}
    </header>
  )
}

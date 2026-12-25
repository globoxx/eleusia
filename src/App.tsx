import Alert from '@mui/material/Alert'
import Snackbar from '@mui/material/Snackbar'
import GameBoard from './components/GameBoard'
import Home from './components/Home'
import useGameSession from './useGameSession'

export default function App() {
  const { socket, session, images, disabled, pending, requestImages, enter, leave, message, dismiss, reconnecting, recoveringHost } = useGameSession()

  return (
    <>
      {session
        ? <GameBoard socket={socket} pseudo={session.pseudo} room={session.room}
            roomData={session.data} callbackLeaveRoom={leave} reconnecting={reconnecting} restored={session.restored}
            progress={session.progress} />
        : reconnecting
          ? <main className="game-recovery">
              <strong role="status">Reconnexion…</strong>
              {!recoveringHost && <button className="btn" onClick={leave}>Quitter</button>}
            </main>
          : <Home allImages={images} disabled={disabled} pending={pending} onEnter={enter} onRequestImages={requestImages} />
      }
      <Snackbar open={!!message} autoHideDuration={6000} onClose={dismiss}>
        <Alert className="app-alert" closeText="Fermer" onClose={dismiss} severity="error">{message}</Alert>
      </Snackbar>
    </>
  )
}

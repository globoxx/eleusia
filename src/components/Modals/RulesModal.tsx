import Dialog from '@mui/material/Dialog'
import { useState } from 'react'
import './Dialogs.css'

function BookIcon() {
  return <svg width="1.4em" height="1.4em" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 6Q8 3 2 4.5V19Q8 17 12 20Q16 17 22 19V4.5Q16 3 12 6ZM12 6V20" />
  </svg>
}

export function RulesButton({ compact = false }: { compact?: boolean }) {
    const [open, setOpen] = useState(false)
    return (
        <>
            <button type="button" className="btn rules-button" aria-haspopup="dialog"
                aria-label="Règles du jeu" onClick={() => setOpen(true)}>
                <BookIcon /><span>{compact ? 'Règles' : 'Règles du jeu'}</span>
            </button>
            <RulesModal open={open} handleClose={() => setOpen(false)} />
        </>
    )
}

type RulesProps = { open: boolean, handleClose: () => void }

export default function RulesModal({ open, handleClose }: RulesProps) {
    return (
        <Dialog
            className="game-dialog"
            open={open}
            onClose={handleClose}
            maxWidth={false}
            PaperProps={{ className: 'panel game-dialog-body rules-dialog' }}
            aria-labelledby="rules-title"
            aria-describedby="rules-goal"
        >
            <div className="dialog-heading">
                <span className="rules-icon" aria-hidden="true"><BookIcon /></span>
                <h2 id="rules-title">Règles du jeu</h2>
                <button className="btn rules-close" type="button" aria-label="Fermer les règles" onClick={handleClose}>
                    <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                        <path d="M5 5l14 14M19 5 5 19" />
                    </svg>
                </button>
            </div>
            <p id="rules-goal">Découvrez la règle secrète qui permet au maître du jeu de classer les images.</p>
            <ol className="rules-steps">
                <li>
                    <h3>Observez l’image</h3>
                    <p>Comparez-la aux images déjà classées. Que partagent les images acceptées ?</p>
                </li>
                <li>
                    <h3>Faites votre prédiction</h3>
                    <p>Déplacez le curseur vers « Refuser » ou « Accepter ». Plus vous l’éloignez du centre, plus vous pouvez gagner ou perdre de points. Confirmez avant la fin du décompte.</p>
                </li>
                <li>
                    <h3>Apprenez de la correction</h3>
                    <p>Après chaque tour, vérifiez la réponse du maître et ajustez votre hypothèse. À la fin, la règle est révélée. Le meilleur score l’emporte !</p>
                </li>
            </ol>
            <p className="rules-example">
                <strong>Exemple</strong> À mi-chemin vers « Accepter », vous gagnez <b>50 points</b> si l’image est acceptée et en perdez <b>50</b> si elle est refusée. Au centre ou sans réponse, vous marquez <b>0 point</b>.
            </p>
            <section className="rules-learning">
                <h3>Et le lien avec l’IA ?</h3>
                <p>Le maître classe les images à l’avance ou pendant la partie. Si l’IA participe, elle observe la première correction, puis apprend à classer les images à partir des exemples du maître. C’est l’apprentissage supervisé.</p>
            </section>
            <footer className="rules-credits">
                <span>Mémoire HEP de Vincent Gürtler · Images de l’auteur et de <a href="https://www.kaggle.com/">Kaggle</a></span>
                <a href="https://github.com/globoxx/eleusia">Code source</a>
                <a href="mailto:vincent.gurtler@eduvaud.ch">vincent.gurtler@eduvaud.ch</a>
            </footer>
        </Dialog>
    )
}

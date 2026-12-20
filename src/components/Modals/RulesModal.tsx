import React from 'react'
import Dialog from '@mui/material/Dialog'
import { BookIcon } from '../Header'
import './Dialogs.css'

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
                <p>Vous apprenez à partir d’exemples corrigés. C’est l’apprentissage supervisé. Comme pour une IA, le nombre et la diversité des exemples influencent vos prédictions. Si une IA joue aussi, comparez vos résultats et cherchez ses biais.</p>
            </section>
            <footer className="rules-credits">
                <span>Mémoire HEP de Vincent Gürtler · Images de l’auteur et de <a href="https://www.kaggle.com/">Kaggle</a></span>
                <a href="https://github.com/globoxx/eleusia">Code source</a>
                <a href="mailto:vincent.gurtler@eduvaud.ch">vincent.gurtler@eduvaud.ch</a>
            </footer>
        </Dialog>
    )
}

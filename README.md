# Eleusia

Eleusia est un jeu pédagogique d’apprentissage supervisé pour ordinateur, tablette et téléphone. Le maître du jeu choisit une règle de classification binaire. Les élèves rejoignent sa salle et déduisent la règle à partir des corrections successives.

## Première installation et lancement

La version de référence est Node.js 24.18.0 avec npm 11.16.0. Si vous utilisez nvm, exécutez `nvm install` à la racine pour installer la version de `.nvmrc`.

```sh
npm ci
npm run build
npm run server
```

Ouvrez [Eleusia](http://localhost:5000/) et créez une salle. Un autre onglet avec un autre pseudo suffit pour jouer en local. Depuis un autre ordinateur, utilisez l’adresse du serveur de la classe. Le serveur écoute sur le port 5000 par défaut, configurable avec `PORT`.

Si le jeu tarde à démarrer, le logo et un indicateur de chargement apparaissent après 500 ms. À 5 secondes, « Réessayer » permet de recharger la page. Si le chargement aboutit entre-temps, l’accueil s’affiche automatiquement.

Git conserve les sources, les collections pédagogiques et le verrou npm. `node_modules/` et `build/` sont générés localement et ignorés. Lors du passage depuis une ancienne version qui suivait ces dossiers, réinstallez les dépendances avec `npm ci` et reconstruisez le client avec `npm run build`.

## Développement

Après `npm ci`, démarrez `npm run server` dans un terminal, puis `npm start` dans un autre. Ouvrez [le client Vite](http://localhost:3000/). Ce mode fonctionne aussi sans compilation préalable. Vite recharge le client et transmet les requêtes Socket.IO et les demandes de miniatures au serveur local sur le port 5000. Redémarrez le serveur après une modification de son code.

| Emplacement | Rôle |
| --- | --- |
| `src/App.tsx`, `src/useGameSession.ts` | Affichage et gestion de la connexion à la salle |
| `src/components/` | Accueil, préparation, plateau, historiques et bilan |
| `src/components/useAIPlayer.ts`, `src/components/AIModel.ts` | Coordination des tours de l’IA et modèle TensorFlow.js |
| `src/protocol.ts` | Types d’événements et reconstruction des mises à jour de la partie |
| `server.ts`, `server/GameRoom.ts`, `server/resources.ts` | Transport Socket.IO, règles du jeu et service HTTP |
| `public/images/`, `public/images_to_download/` | Originaux et archives ZIP par collection |
| `scripts/thumbnails.cjs` | Production des vignettes après la compilation Vite |
| `src/collectionArchive.ts`, `src/components/CollectionDownload.tsx` | Vérification et téléchargement des archives depuis la préparation |

## Vérifications

```sh
npm run verify
```

Cette commande lance ESLint, les contrôles TypeScript stricts, la compilation, la génération des miniatures et les tests. Le workflow GitHub Actions dans `.github/workflows/verify.yml` reprend cette séquence sur une installation vierge. Il ne déploie rien.

- `npm run lint` vérifie le code et les règles des hooks React.
- `npm run typecheck` contrôle le client et le serveur sans générer de JavaScript.
- `npm test` exécute les tests du serveur avec Node et ceux du client avec Vitest. Utilisez `npm run test:server` ou `npm run test:client` pour les lancer séparément. Les contrôles du manifeste Vite sont ignorés si le client n’a pas encore été construit.

Les tests serveur signalent les fichiers identiques octet par octet dans une même collection, même si leurs noms diffèrent. Après une modification de `public/images/`, mettez aussi à jour le ZIP correspondant dans `public/images_to_download/`. Les tests vérifient la structure du ZIP et la correspondance des noms avec le catalogue.

## Production

Construisez le client avec les dépendances de développement installées. Reconstruisez-le après une modification du client, du protocole ou des collections. Vite génère `build/` et Sharp crée les miniatures dans `build/thumbnails/`. Pour Mots, la compilation conserve les dimensions des PNG et applique un fond blanc opaque aux vignettes pour éviter les cases vides dans WebKit. Les autres miniatures sont limitées à 224 pixels sur leur plus grand côté et conservées uniquement si elles sont plus légères. Le serveur utilise l’original en l’absence de vignette.

Sur une machine qui reçoit le client **déjà compilé**, copiez `build/`, `public/`, `server/`, `server.js`, `server.ts`, `src/protocol.ts`, `tsconfig.json`, `package.json` et `package-lock.json`, en conservant cette arborescence. Une installation réduite suffit alors.

```sh
npm ci --omit=dev
npm run server
```

Le lanceur JavaScript exécute le serveur TypeScript avec ts-node. Le navigateur du maître charge TensorFlow.js à l’activation de l’IA et a besoin d’un accès réseau pour télécharger MobileNet. Les exemples sont analysés une seule fois par partie. Le graphique est chargé à la première ouverture de son onglet dans le bilan.

Si le chargement du module local de l’IA ou du graphique échoue, le navigateur attend une seconde et réessaie une fois avec une URL distincte. Après deux échecs, la partie continue et le classement reste accessible. Le module peut être demandé à nouveau lors de la partie suivante, sans actualiser la page. Le téléchargement distant de MobileNet reste indépendant.

Les parties résident en mémoire. Un redémarrage du serveur les interrompt. Déployez le serveur et le client ensemble entre deux séances, puis rechargez les onglets. Les fichiers dont le nom contient une empreinte sont mis en cache pendant un an. Après le remplacement d’une image sous le même nom, le navigateur peut conserver sa copie pendant une heure.

## Comportement des parties

- Pendant la préparation, le bouton de téléchargement affiche une animation pendant le transfert. Le jeu vérifie la réponse HTTP, la structure du ZIP et les noms des images avant de transmettre `images.zip` au navigateur. La réussite reste silencieuse. En cas d’échec, « Réessayer » conserve le tri et les paramètres. Changer de collection annule le transfert précédent.
- Le plateau passe en mode compact sous 800 pixels de largeur ou 580 pixels de hauteur. Le trophée ouvre le classement en direct sans suspendre le tour. Le score de l’élève et les commandes du maître se trouvent dans l’en-tête. Une rotation conserve le choix en cours et les réponses envoyées.
- Sur un téléphone en portrait, les exemples refusés et acceptés sont côte à côte au-dessus de l’image à classer. Les historiques longs défilent séparément. Touchez un exemple pour l’agrandir puis touchez à nouveau pour fermer l’aperçu. Dans le tri vertical de préparation, les flèches déplacent les images vers la catégorie du haut ou du bas.
- Dans « Rejoindre », la touche Entrée dans le champ du code envoie la demande. Pendant une connexion ou une création de salle, le formulaire conserve les valeurs envoyées et se verrouille jusqu’à la réponse, une coupure ou l’expiration du délai de 10 secondes. Après un refus, les réglages et le tri restent disponibles. Les alertes de connexion temporaires disparaissent au retour du réseau.
- Le pseudo exact « Eleus-IA » est réservé au robot, même lorsqu’il est désactivé. Cette restriction vaut pour le maître et les élèves, et ne concerne pas les codes de salle.
- Le navigateur et le serveur appliquent la même normalisation aux codes de salle et aux pseudos. Ils retirent les espaces en début et fin de saisie, remplacent les suites d’espaces par un espace simple et utilisent la forme Unicode NFC. Les accents, la casse et les zéros initiaux restent significatifs. La limite de 15 caractères du pseudo s’applique après normalisation.
- Le maître et les élèves peuvent consulter les règles à l’accueil, dans le salon et pendant les pauses. La fiche se ferme automatiquement au démarrage, à la reprise ou à la fin de la partie, sans modifier le choix du joueur.
- Pendant la préparation, le maître voit le nombre total d’images et le temps cumulé des décomptes si chaque image va jusqu’à zéro. Les pauses et l’attente de la correction manuelle peuvent prolonger la séance. Le salon récapitule la collection, le temps par image et le mode de correction.
- Seul le maître reçoit la progression de la partie. Le numéro d’image inclut les images passées sans notation. Le compteur agrège les réponses validées des élèves, y compris « Aucune idée », sans compter le maître ni l’IA. Un élève déconnecté sans réponse sort du dénominateur jusqu’à son retour. Un vote reçu avant la coupure reste compté. Sans élève attendu, le compteur de réponses disparaît.
- « Terminer la partie » demande au maître de confirmer la révélation de la règle. Seuls les tours déjà terminés sont comptés. Le décompte continue pendant le choix, sauf si la partie est en pause. Échap annule la demande.
- « Quitter » prévient le maître des conséquences de son départ avant de le confirmer. Les élèves et les participants au bilan peuvent sortir directement.
- En mode manuel, « Modifier mon choix » retire la décision du maître si la correction est encore ouverte. Le serveur conserve les prédictions et le décompte continue. Si le temps expire après le retrait, la classe attend la nouvelle décision. Une correction publiée reste définitive.
- En correction manuelle, à zéro, seul le maître peut encore répondre. Une pause suspend les réponses et le décompte.
- « Pause » et « Reprendre » demandent un état précis. La commande se désactive pendant la confirmation du serveur. Sans réponse après 3 secondes, le navigateur redemande l’état de la salle. Si cette demande reste aussi sans réponse, le bouton permet de réessayer après 6 secondes au total.
- Les choix restent désactivés jusqu’au chargement de l’image sur chaque poste. En cas d’erreur ou après cinq secondes d’attente, « Réessayer » relance le chargement local. Le décompte collectif continue. En mode manuel, le maître peut aussi choisir « Passer sans noter » hors pause. Le serveur écarte alors toutes les réponses du tour, sans modifier les totaux, le graphique ni l’historique d’apprentissage.
- Le curseur met en évidence « Refuser », « Aucune idée » ou « Accepter ». Le bouton « Confirmer » indique les points en jeu. Par exemple, à −0,8, le choix est « Refuser » et la mise est de ±80 points. Au centre, elle vaut 0 point.
- Lors d’un vote, le bouton indique « Envoi… » puis « Réponse reçue ». Si la confirmation tarde trois secondes, le navigateur vérifie la réception auprès du serveur sans renvoyer le vote. Après un refus, « Reconfirmer » conserve la valeur du curseur. Une échéance sans vote affiche « Temps écoulé ».
- La bulle personnelle distingue « Aucune idée » (centre confirmé) et « Sans réponse » (vote absent). Les deux rapportent 0 point.
- Entre deux tours, les élèves voient leurs points pendant trois secondes dans la catégorie de l’image corrigée. Un clic, Échap ou le déplacement du curseur ferme la bulle. Le classement conserve les points du tour.
- Si le maître quitte avant le lancement, la salle ferme. En mode manuel comme en mode préparé, « Quitter et terminer » le ramène à l’accueil et affiche la règle et le bilan aux élèves. Le tour ouvert ne compte pas.
- Pendant la partie, le serveur réserve la place de chaque participant déconnecté pendant 120 secondes, même en pause. Le même onglet peut reprendre automatiquement après une coupure ou une actualisation. Seuls l’identifiant privé de la place et le contexte de reprise sont conservés dans le stockage de session. Si le navigateur désactive ce stockage, la reprise reste possible sans recharger la page.
- Dès que le serveur détecte la déconnexion du maître, il suspend la partie. Les élèves voient le délai avant le bilan. Le maître retrouve l’image, les votes et le temps restant, puis choisit « Reprendre ». L’IA conserve ses scores et utilise les corrections précédentes pour se réentraîner après une actualisation. Sans retour du maître dans les 120 secondes, le serveur affiche la règle et le bilan des tours terminés.
- La classe continue sans attendre les élèves absents. Un vote déjà reçu reste validé. Un tour manqué rapporte zéro. Au retour, l’élève retrouve les scores, le tour en cours ou le bilan si la partie est terminée. « Quitter » annule la reprise. Si un participant quitte hors ligne, le navigateur signale son départ au rétablissement de la connexion. Sans retour du réseau, la réservation expire au bout de 120 secondes.
- Dans le salon, une déconnexion libère la place. Le maître conserve les règles de départ ci-dessus. Le code redevient disponible une fois la dernière place libérée. Les nouveaux participants ne peuvent entrer qu’avant le premier tour. La limite de joueurs inclut l’IA et exclut le maître.
- Le jeu, l’historique, le survol et l’IA utilisent les images originales. Les miniatures servent à la préparation de la salle.
- Avant l’analyse par MobileNet, le navigateur du maître compose les PNG sur fond blanc à leur taille d’origine. Les JPEG, déjà opaques, sont lus directement. Les fichiers de la collection restent intacts.
- Le serveur attend l’IA pendant un calcul, dans la limite du décompte. Dès que les humains ont répondu, il peut clore le tour si l’IA observe son premier exemple, charge le modèle ou a échoué. En mode préparé sans élève, le décompte reste actif pour éviter un défilement automatique à vide.
- L’IA effectue jusqu’à dix passages sur toutes les corrections. Après chaque passage, elle utilise sa durée pour estimer si le suivant laissera deux secondes pour prédire et envoyer le vote. Le chargement et les calculs précédents consomment aussi le temps du tour. Si la réserve est déjà atteinte, l’IA réutilise le modèle entraîné dans cette partie ou s’abstient si elle n’a encore rien appris. Un passage commencé peut durer plus longtemps que prévu. Le serveur garde la même échéance pour tous.
- Le maître peut survoler l’icône près d’Eleus-IA pour connaître son état. Une absence de prédiction rapporte 0 point au classement et laisse un vide dans le graphique. Une prédiction acceptée qui rapporte 0 compte bien dans la légende et sur la courbe.
- Le bilan s’ouvre sur « Classement ». Les joueurs à égalité partagent le même rang (1er, 1er, 3e). Les flèches gauche et droite permettent de changer d’onglet. Le classement reste accessible si le graphique ne se charge pas.
- Dans le graphique, chaque élève retrouve son pseudo en tête de sa légende. Les couleurs et les motifs restent les mêmes sur tous les postes. Au survol, les courbes visibles à égalité au même tour partagent une infobulle. Si la liste est longue, la molette la fait défiler en gardant le pointeur sur le point.

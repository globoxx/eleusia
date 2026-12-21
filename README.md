# Eleusia

Eleusia est un jeu pédagogique d’apprentissage supervisé pour ordinateur. Le maître du jeu choisit une règle de classification binaire. Les élèves rejoignent sa salle et déduisent la règle à partir des corrections successives.

## Première installation et lancement

La version de référence est Node.js 24.18.0 avec npm 11.16.0. Si vous utilisez nvm, exécutez `nvm install` à la racine pour installer la version de `.nvmrc`.

```sh
npm ci
npm run build
npm run server
```

Ouvrez [Eleusia](http://localhost:5000/) et créez une salle. Un autre onglet avec un autre pseudo suffit pour jouer en local. Depuis un autre ordinateur, utilisez l’adresse du serveur de la classe. Le serveur écoute sur le port 5000 par défaut, configurable avec `PORT`.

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

## Vérifications

```sh
npm run verify
```

Cette commande lance ESLint, les contrôles TypeScript stricts, la compilation, la génération des miniatures et les tests. Le workflow GitHub Actions dans `.github/workflows/verify.yml` reprend cette séquence sur une installation vierge. Il ne déploie rien.

- `npm run lint` vérifie le code et les règles des hooks React.
- `npm run typecheck` contrôle le client et le serveur sans générer de JavaScript.
- `npm test` exécute les tests du serveur avec Node et ceux du client avec Vitest. Utilisez `npm run test:server` ou `npm run test:client` pour les lancer séparément. Les contrôles du manifeste Vite sont ignorés si le client n’a pas encore été construit.

## Production

Construisez le client avec les dépendances de développement installées. Reconstruisez-le après une modification du client, du protocole ou des collections. Vite génère `build/` et Sharp crée les miniatures utiles dans `build/thumbnails/`. Les vignettes sont limitées à 224 pixels sur leur plus grand côté. Le serveur utilise l’original si aucune miniature plus légère n’est disponible.

Sur une machine qui reçoit le client **déjà compilé**, copiez `build/`, `public/`, `server/`, `server.js`, `server.ts`, `src/protocol.ts`, `tsconfig.json`, `package.json` et `package-lock.json`, en conservant cette arborescence. Une installation réduite suffit alors.

```sh
npm ci --omit=dev
npm run server
```

Le lanceur JavaScript exécute le serveur TypeScript avec ts-node. Le navigateur du maître charge TensorFlow.js à l’activation de l’IA et a besoin d’un accès réseau pour télécharger MobileNet. Les exemples sont analysés une seule fois par partie. Le graphique est chargé au bilan si des scores existent.

Les parties résident en mémoire. Un redémarrage du serveur les interrompt. Déployez le serveur et le client ensemble entre deux séances, puis rechargez les onglets. Les fichiers dont le nom contient une empreinte sont mis en cache pendant un an. Après le remplacement d’une image sous le même nom, le navigateur peut conserver sa copie pendant une heure.

## Comportement des parties

- En correction manuelle, à zéro, seul le maître peut encore répondre. Une pause suspend les réponses et le décompte.
- Si le maître quitte avant le lancement, la salle ferme. Son départ en cours de partie manuelle termine la partie. En mode préparé, le serveur conserve les catégories, reprend le décompte et continue avec les élèves restants. Le joueur IA quitte avec le maître.
- Une déconnexion fait quitter la salle. Le code redevient disponible quand la dernière personne est partie. Les participants ne peuvent entrer qu’avant le premier tour. La limite de joueurs inclut l’IA et exclut le maître.
- Le jeu, l’historique, le survol et l’IA utilisent les images originales. Les miniatures servent à la préparation de la salle.

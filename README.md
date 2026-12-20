# Eleusia

Eleusia est un jeu pédagogique d’apprentissage supervisé pour ordinateur. Le maître du jeu choisit une règle de classification binaire. Les élèves rejoignent sa salle et déduisent la règle à partir des corrections successives.

## Installation

La configuration de référence utilise Node.js 24.18.0 et npm 11.16.0. Avec `nvm`, lancer `nvm install` à la racine pour utiliser la version indiquée dans `.nvmrc`.

Dans une copie de travail propre, installer les dépendances verrouillées.

```sh
npm ci
```

Le dépôt contient encore des fichiers suivis dans `node_modules/` et `build/`. Une installation ou une compilation peut donc produire beaucoup de différences dans Git. Éviter de les inclure dans les modifications du code source.

## Lancer une partie

```sh
npm run build
npm run server
```

Ouvrir [Eleusia sur le port 5000](http://localhost:5000/). Créer une salle, puis l’ouvrir dans un autre onglet avec un deuxième pseudo pour jouer en local. Les élèves sur d’autres postes utilisent l’adresse du serveur de la classe.

Reconstruire le client avant le premier lancement et après une modification du protocole partagé. Le serveur Express sert le client de `build/`. Le lanceur `server.js` charge `server.ts` avec `ts-node`. Conserver les sources du serveur, les dépendances, `tsconfig.json` et le catalogue de `public/images/` avec le client compilé.

Les parties sont en mémoire. Redémarrer le serveur les interrompt.

## Développer sur ordinateur

Démarrer `npm run server` dans un premier terminal puis `npm start` dans un second. Ouvrir [le client de développement sur le port 3000](http://localhost:3000/). Create React App recharge le client et transmet les requêtes Socket.IO au serveur sur le port 5000 via le proxy de `package.json`. Redémarrer le serveur après une modification de son code.

## Vérifications

```sh
npm run typecheck
npm test
npm run build
```

- `npm run typecheck` contrôle le serveur avec `tsconfig.server.json` en mode strict, puis le client avec `tsconfig.json`, sans produire de JavaScript.
- `npm test` exécute les deux suites une fois. Pour les lancer séparément, utiliser `npm run test:server` pour les tests Node de `tests/*.test.cjs` et `npm run test:client` pour Jest et React Testing Library dans `src/`.
- `npm run build` vérifie le serveur puis génère le client de production dans `build/`.

## Comportement des parties

- Le maître corrige les manches manuelles. À zéro, les élèves ne peuvent plus voter et le maître peut encore corriger. Une pause suspend les réponses et le décompte.
- Si le maître quitte avant le lancement, la salle ferme. En cours de partie manuelle, son départ termine la partie. En mode préparé, le serveur conserve les catégories, reprend le décompte et continue avec les élèves restants. Le joueur IA, exécuté chez le maître, quitte avec lui.
- Une déconnexion fait quitter la salle. Le code redevient disponible quand la dernière personne est partie. Les participants ne peuvent entrer qu’avant le premier tour. La limite de joueurs inclut l’IA et exclut le maître.

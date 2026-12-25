# MathViz

Une application Next.js pour visualiser, analyser et partager des fonctions mathématiques.

## Fonctionnalités

- **Visualisation 2D/3D** — tracé de fonctions avec zoom, réinitialisation, export PNG et historique persistant (par navigateur).
- **Analyse de fonctions** (`/analyse`) — dérivées, points critiques (recherche numérique sur une plage configurable) et intégrale définie (méthode des trapèzes).
- **Fonctions avancées** (`/fonctions-avancees`) — statistiques (min/max/moyenne, intervalles de croissance, points d'inflexion), comparaison de fonctions, tangentes, tableau de valeurs.
- **Visualisation N-dimensions** (`/dimensions`) — tranches, couleur comme dimension, animation, projection/isosurfaces pour des fonctions à plus de 3 variables.
- **Objet 3D** (`/objet-3d`) — importe un maillage (`.obj`/`.stl`) ou un nuage de points (`.csv`/`.json`), avec bascule solide/filaire, réinitialisation de la caméra et un cube d'exemple.
- **Traitement d'image** (`/image`) — importe une image et applique l'algorithme choisi, entièrement dans le navigateur (images réduites à 1024 px max). Couleur : niveaux de gris, négatif, sépia, luminosité/contraste, gamma, posterisation, pixelisation, égalisation d'histogramme. Seuillage : manuel ou automatique (Otsu). Filtres : flou gaussien, médian, netteté (masque flou), relief. Contours : Sobel, Laplacien. Morphologie : dilatation, érosion. Fréquences : passe-bas / passe-haut par transformée de Fourier 2D (par canal RVB, masque gaussien). Les calculs tournent dans un Web Worker. Les algorithmes à réglage ont un curseur, et un histogramme de luminance compare l'original au résultat. Pour en ajouter un, déclarer une entrée dans `ALGOS` (`lib/image-algos.ts`).
- **Traitement audio** (`/audio`) — importe un son et applique l'algorithme choisi, entièrement dans le navigateur (30 premières secondes, en mono) : volume, normalisation, fondu, lecture inversée, vitesse, écho, écrêtage, quantification, sous-échantillonnage, trémolo, modulation en anneau, porte de bruit, compresseur, flanger, chorus, réverbération de Schroeder, égaliseur 3 bandes, passe-bas / passe-haut / passe-bande / coupe-bande par transformée de Fourier, réduction de bruit par soustraction spectrale, changement de hauteur ou de durée par vocodeur de phase, vibrato, wah-wah, saturation douce, suppression des silences, biquad IIR résonant (avec sa réponse en fréquence), réverbération par convolution (réponse impulsionnelle importée ou synthétique), robotisation, chuchotement, auto-tune (PSOLA), auto-wah, harmoniseur, FIR par fenêtrage (comparé au biquad), filtre de Wiener, compression DCT, débruitage par ondelettes, filtre adaptatif LMS, vocodeur à canaux, phaser, limiteur, décalage de fréquence (Hilbert), radio AM et FM (modulation et démodulation), codage µ-law, stéganographie. Détection des touches DTMF (Goertzel) et des accords (chromagramme), transformée à Q constant, série de Fourier animée. Comparaison de fenêtres, scalogramme en ondelettes. Générateur de signaux (sinus, carré, dent de scie, bruit, synthèse additive, FM, Karplus-Strong), tempo, MFCC, cepstre, enveloppe LPC et formants. Écoute avant/après, forme d'onde, spectre, spectrogramme et hauteur détectée par autocorrélation, répartis en onglets. Les calculs tournent dans un Web Worker, la page reste réactive. Pour en ajouter un, déclarer une entrée dans `ALGOS` (`lib/audio-algos.ts`).
- **Référencement** — titre, description et URL canonique par page, `robots.txt`, `sitemap.xml`, image d'aperçu avec le logo pour les liens partagés. Les graphiques partagés ne sont pas indexés.
- **Partage** (`/partage`) — aperçu en direct de la fonction, puis génération d'un lien de partage persistant en base de données (voir ci-dessous). Seules les expressions mathématiques simples sont acceptées (sin, cos, sqrt, etc. avec la variable `x`), avec des limites de taille sur le titre, la description et l'expression. La création de liens est limitée à 10 par minute et par adresse IP (compteur en mémoire, propre à chaque instance).

Les champs de plage (min/max) acceptent n'importe quel nombre, positif ou négatif, avec point ou virgule. Si min est supérieur à max, les bornes sont triées au tracé.

Le thème clair/sombre suit le bouton de la barre de navigation (classe `.dark`), et l'interface est utilisable sur mobile.

## Stack technique

- [Next.js](https://nextjs.org) (App Router) + React + TypeScript
- [Tailwind CSS v4](https://tailwindcss.com)
- [Plotly.js](https://plotly.com/javascript/) pour les graphiques, en version allégée (`lib/plotly-lite.ts`) : seuls les tracés `scatter`, `heatmap`, `scatter3d`, `surface` et `mesh3d` sont inclus. Pour utiliser un autre type de tracé (`bar`, `pie`…), l'ajouter dans ce fichier.
- [mathjs](https://mathjs.org) pour le calcul symbolique/numérique
- [Turso](https://turso.tech) (libSQL) pour la persistance des liens de partage

## Démarrer en local

```bash
npm install
npm run dev
```

Ouvre [http://localhost:3000](http://localhost:3000).

### Base de données (liens de partage)

Par défaut, l'app utilise un fichier SQLite local (`local.db`) — aucune configuration requise en dev. Pour utiliser une vraie base Turso en production, définis ces variables d'environnement :

```bash
TURSO_DATABASE_URL=libsql://<ta-base>.turso.io
TURSO_AUTH_TOKEN=<ton-token>
```

Sur Vercel, `TURSO_DATABASE_URL` est obligatoire : sans elle, le partage renvoie une erreur.

Sur un serveur avec disque persistant (par exemple Coolify), tu peux aussi garder SQLite : monte un volume (ex. `/data`) et pointe `TURSO_DATABASE_URL` vers un fichier dessus, comme `file:/data/local.db`. Sans volume, les liens sont perdus à chaque redéploiement. Pense à sauvegarder ce fichier.

### Adresse publique du site

L'aperçu des liens partagés et le sitemap ont besoin de l'adresse publique, lue au moment du build. Coolify (`COOLIFY_URL`) et Vercel (`VERCEL_PROJECT_PRODUCTION_URL`) la fournissent. Ailleurs, ou pour la forcer :

```bash
SITE_URL=https://<ton-domaine>
```

### Déploiement

Le dépôt se déploie tel quel (Next.js, `npm run build` puis `npm run start`). En production, un push sur `master` déclenche le redéploiement via un webhook GitHub.

### Où trouver des fichiers 3D gratuits

Pour tester `/objet-3d`, voici des sources de modèles gratuits (formats supportés : `.obj`, `.stl`) :

- [sketchfab.com](https://sketchfab.com) — filtrer par "Downloadable", export `.obj` souvent disponible.
- [polyhaven.com](https://polyhaven.com) — modèles CC0 (domaine public), `.obj` disponible directement.
- [free3d.com](https://free3d.com) — catalogue gratuit varié, plusieurs formats dont `.obj`.
- [thingiverse.com](https://thingiverse.com) — pensé pour l'impression 3D, principalement `.stl`.
- [nasa3d.arc.nasa.gov](https://nasa3d.arc.nasa.gov) — modèles NASA (vaisseaux, planètes), plusieurs formats dont `.obj`.
- [3d.si.edu](https://3d.si.edu) — collection Smithsonian, export possible selon les objets.

## Scripts

- `npm run dev` — serveur de développement
- `npm run build` — build de production
- `npm run start` — démarre le build de production
- `npm run lint` — lint du projet
- `npm test` — tests unitaires (audio, analyse de fonctions, image, parseurs de maillage, validation et limite des partages)

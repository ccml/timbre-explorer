# CLAUDE.md — TimbreExplorer

**TimbreExplorer** est un éditeur (ou explorateur) de **timbre** : on part du
son d'un instrument, on voit de quoi son timbre est fait, on le modifie et on
entend aussitôt le résultat. C'est au timbre ce qu'un synthétiseur est au son.
L'application est une **PWA Angular** installable, qui fonctionne **entièrement
hors ligne** une fois chargée. Interface en **français**.

## Périmètre

Décidé :

- Éditer le timbre du son d'un instrument, et l'écouter pendant l'édition.
- Site web PWA, utilisable hors ligne.
- Modèle de timbre : **synthèse additive**. Un son est une somme de partiels,
  dont on règle l'amplitude et l'évolution dans le temps. Pas de synthèse
  soustractive (oscillateur + filtre) : `../ccsynth` la couvre déjà.
- Première version : timbres fournis décrits par leurs partiels (harmoniques ou
  non, comme la cloche), une barre par partiel, une enveloppe globale, la forme
  d'onde, le jeu à la souris, au toucher et au clavier d'ordinateur.
- Nombre de partiels réglable de 1 à 32. Un partiel ajouté prolonge la série et
  démarre muet ; un partiel retiré puis rajouté retrouve ses réglages.
- Fréquence de chaque partiel modifiable en tapant dans le nombre sous sa barre
  (`timbre/ratio.ts`, × 0,1 à × 64). Les barres gardent leur ordre. Non modifiable dans
  le parcours et le défi.
- Jeu sur un clavier MIDI (`core/midi/`) : notes, force de frappe et pédale forte,
  branchement à chaud. Pas de molettes ni de potentiomètres.
- Enveloppe par partiel : des **facteurs** relatifs à l'enveloppe globale (durées
  × 1/8 à × 8, part du maintien de 0 à 100 %), réglés avec les mêmes barres que
  les niveaux.
- Part de bruit : un **choc** au début de la note (marteau, médiator) et un
  **souffle** continu qui suit l'enveloppe globale. Chacun a un niveau et une
  couleur (fréquence fixe) ; le choc a aussi une durée.
- Import d'un fichier audio contenant **une seule note** : l'analyse en tire les
  partiels, leurs enveloppes et le bruit. Un seul timbre importé est conservé, avec le son
  d'origine (12 s au plus).
- Enregistrement d'une note au micro (`import/microphone.service.ts`), analysé comme
  un fichier importé : il remplace le timbre importé. 15 s au plus, arrêt à la main,
  vu-mètre et alerte de saturation. Écho, réduction de bruit et gain automatique
  coupés ; le micro n'est pas envoyé aux haut-parleurs (larsen).
- Comparaison A/B pour tous les timbres : la version éditée face au son importé, ou
  au timbre de départ s'il n'y a pas d'enregistrement.
- Trente-deux timbres fournis, rangés par famille (`presets.ts`). Vingt-deux
  viennent d'enregistrements du domaine public et sont générés par
  `node scripts/generate-presets.mjs` (`recorded-presets.ts`, à ne pas modifier à
  la main) ; les autres sont écrits à la main, dont les percussions à lames ou à
  tubes et le kalimba, aux partiels non harmoniques que l'analyse ne rend pas. Les
  sons sources sont dans `samples/` et dans MyPianoTool : l'application ne les
  contient pas.
- Parcours « Découvrir » : sept étapes pour comprendre le timbre (écouter, agir,
  puis lire l'explication), et un lexique ouvert d'un clic sur les mots techniques.
- Boutons « Rendre plus » brillant, doux, creux, nasillard, percussif, soufflé
  (`timbre/tweaks.ts`) : ils bougent les réglages, jouent le résultat et disent
  pourquoi. À énergie égale, avec une limite, et annulables pas à pas.
- Spectrogramme en direct de ce qu'on entend, en onglet avec la forme d'onde
  (`dsp/spectrogram.ts`) : axe des fréquences logarithmique de 50 Hz à 12 kHz,
  4 s visibles, la dernière note reste affichée. Le choisir replie le panneau
  Enveloppe/Bruit (rouvert d'un clic) pour lui laisser de la hauteur. Le parcours et
  le défi n'affichent que la forme d'onde.
- Défi « Retrouve le timbre » : un mystère à reproduire à l'oreille en réglant les
  niveaux des partiels, de 3 partiels à un instrument. Le score ignore le volume ; la
  forme d'onde reste cachée jusqu'à la réponse.

- Morphing (`timbre/morph.ts`, `morph/morph.service.ts`) : un curseur va de votre
  timbre à un timbre choisi, dans le bac à sable. Chaque réglage glisse sur l'échelle
  de son curseur (décibels, durées et fréquences en proportions) ; les partiels sont
  associés par rang, ceux en trop apparaissent ou s'effacent. Niveaux, fréquences,
  enveloppes et bruit se cochent un à un. Écoute du départ, du mélange, de l'arrivée,
  balayage d'une note tenue ; « Garder » est annulable comme « Rendre plus ».

Pistes **à confirmer avec l'utilisateur** avant de les développer :

- Bibliothèque locale de timbres, export WAV et export/import du timbre en JSON.

## Vocabulaire

- **Partiel** : composante sinusoïdale d'un son. **Harmonique** : partiel dont
  la fréquence est un multiple entier de la **fondamentale**.
- **Inharmonicité** : écart entre les partiels et ces multiples (piano, cloche).
- **Enveloppe** : évolution dans le temps d'une amplitude (globale ou par partiel).
- **Formant** : zone du spectre renforcée, à fréquence fixe quelle que soit la note.

## Stack technique

Même stack que `../ccsynth`, **projet de référence** (audio, MIDI, PWA, Docker) ;
aligner les versions sur son `package.json`. L'application est à la racine du
dépôt, sans dossier `frontend/`.

- **Angular 22** : composants standalone, zoneless, signals, SCSS, TypeScript strict.
- **Web Audio API** et **AudioWorklet**, sans bibliothèque audio.
- **Tests** : Vitest via `ng test`. **Formatage** : Prettier (`printWidth` 100,
  guillemets simples).
- **PWA** : `@angular/service-worker` (`ngsw-config.json`) et
  `public/manifest.webmanifest`.
- **Stockage local** : IndexedDB pour les timbres et les sons importés ;
  `localStorage` pour les petites préférences, clés préfixées `timbreexplorer.`.
- **Ni backend, ni authentification** : les sons de l'utilisateur ne quittent
  pas l'appareil.

À réutiliser plutôt que réinventer :

| Besoin                                      | Où regarder                                                                 |
| ------------------------------------------- | --------------------------------------------------------------------------- |
| Contexte audio partagé, démarrage, limiteur | `../ccsynth/src/app/core/audio/audio-context.service.ts`                    |
| Paramètres déclaratifs (UI, moteur, MIDI)   | `../ccsynth/src/app/core/synth/synth-params.ts`                             |
| Potentiomètre SVG, clavier multi-touch      | `../ccsynth/src/app/flat/`                                                  |
| Entrées MIDI, clavier d'ordinateur          | `../ccsynth/src/app/core/midi/`, `core/input/`                              |
| Entrée micro / carte son                    | `../ccsynth/src/app/core/audio/audio-input.service.ts`                      |
| Mise à jour de la PWA                       | `../ccsynth/src/app/core/pwa/app-update.service.ts`                         |
| Échantillons d'instruments                  | `../site_music/mypianotool/scripts/` et `src/assets/` (vérifier la licence) |
| Programmes enregistrés en IndexedDB         | `../cclogo/frontend/src/app/programs/`                                      |

Copier et adapter le code utile : pas d'import entre projets.

## Architecture

```
src/app/
  core/
    timbre/       Modèle de timbre, timbres fournis — TypeScript pur
    dsp/          Analyse d'une note, niveaux en dB, forme d'onde — TypeScript pur
    import/       Fichier audio ou micro -> timbre : décodage, Web Worker d'analyse
    audio/        AudioEngine : AudioContext unique, volume, limiteur
    lessons/      Parcours « Découvrir » : étapes, lexique ; défi : tirage et score
    morph/        Morphing : curseur, écoute, balayage, « Garder »
    storage/      TimbreStore (timbre en cours, signals) et brouillon IndexedDB
    input/        Sources de notes (pointeur, clavier d'ordinateur) et pédale
    midi/         Web MIDI : accès, claviers branchés, décodage des messages
    pwa/          Mises à jour de l'application
  editor/         Barres de partiels, enveloppe, forme d'onde, spectrogramme, clavier
  learn/          Panneaux du parcours et du défi, mots du lexique
public/worklets/  Processeurs AudioWorklet (JavaScript)
```

- `timbre/` et `dsp/` n'importent **ni Angular, ni le DOM, ni Web Audio** : ils
  se testent avec Vitest et peuvent tourner dans un Web Worker.
- Le **modèle de timbre est la source unique** : l'interface le modifie, le
  moteur audio et les visualisations en découlent. Il est sérialisable en JSON,
  avec un numéro de version du format. Tout changement de format incrémente
  `TIMBRE_VERSION` et complète `migrate()` (`timbre.ts`) : un timbre déjà
  enregistré chez l'utilisateur doit rester lisible.
- Chaque paramètre est **décrit une seule fois** (bornes, courbe, unité, valeur
  par défaut).
- La synthèse est dans `public/worklets/additive-processor.js` (12 voix, 32
  partiels). `MAX_PARTIALS` y est répété : le garder égal à celui de `timbre.ts`.
  Le processeur est testé par `core/audio/additive-processor.spec.ts`.
- L'enregistrement passe par `public/worklets/recorder-processor.js`, qui réserve
  sa mémoire d'avance et la transfère à l'arrêt (`recorder-processor.spec.ts`).
- Le processeur reçoit des durées déjà calculées par `partialEnvelope()` : il ne
  connaît pas les facteurs.
- Un nouveau réglage par partiel se déclare dans `timbre/partial-params.ts` ;
  `PartialBars` l'affiche sans modification.
- Le parcours, le défi et le morphing travaillent dans le **bac à sable** de `TimbreStore`
  (`openSandbox`) : rien n'y est enregistré, le timbre de l'utilisateur est rendu
  intact. Une étape se déclare dans `lessons/lessons.ts` ; ce que son texte affirme
  du son est vérifié avec le vrai processeur (`lessons.spec.ts`).
- Les composants passent par les services, jamais directement par un `AudioNode`.

## Analyse d'une note

`dsp/analyze-note.ts` : hauteur (`pitch.ts`, YIN), partiels (`spectrum.ts`), puis
enveloppe de chacun par moindres carrés, et bruit (`noise.ts`).

- Prévue pour les sons harmoniques ou presque (corde raide). Une cloche ou une
  percussion n'est pas bien rendue ; un accord est refusé ou mal analysé.
- Les partiels suivent une **loi commune** (échelle et raideur) estimée par
  médianes : ne pas revenir aux fréquences mesurées une à une, que des anches
  désaccordées faussent. Un étirement n'est retenu que si trois partiels nets
  (à -40 dB du plus fort au plus) le montrent : un son presque pur reste harmonique.
- Le **bruit** est lu entre les partiels, après avoir retranché ce qu'y étale la
  reconstitution des partiels seuls (sinon toute attaque franche passe pour du
  bruit). Le choc des notes graves reste le moins sûr. Le filtre du processeur
  (`NoiseFilter`) est répété dans `filterPower()` : les modifier ensemble.
- Le relâchement n'est mesuré que si le fichier le contient ; sinon 200 ms.
- Tests aller-retour : le vrai processeur joue un timbre connu, l'analyse doit le
  retrouver (`additive-processor.testing.ts`). Les compléter par un essai sur de
  vrais enregistrements (`../site_music/mypianotool/src/assets/`, numéro MIDI dans
  le nom) : ils révèlent des défauts que les sons de synthèse cachent.
- Comparaison (`audio/comparison.service.ts`) : mêmes hauteur, durée et niveau
  moyen (RMS), sinon l'oreille préfère le plus fort. `dsp/loudness.ts` prédit le
  niveau du processeur ; le timbre de départ est joué par un second processeur
  (`AudioEngine.playReference`) ; `VOICE_GAIN` y est répété, un test vérifie l'accord.

## Règles audio

- L'`AudioContext` ne démarre qu'**après un geste de l'utilisateur**.
- Une touche MIDI n'est pas un geste : avant le premier clic, on demande d'en faire un.
- Toute modification s'entend sans clic : rampes (`setTargetAtTime`…) ou fondu
  enchaîné, jamais de saut brutal de gain.
- Limiteur en sortie : ajouter des partiels ne doit ni saturer ni surprendre
  l'oreille.
- Aucun partiel au-dessus de la fréquence de Nyquist (repliement).
- `PeriodicWave` normalise l'amplitude par défaut : modifier un partiel change
  alors le niveau des autres. Choisir `disableNormalization` en connaissance de cause.
- Aucune allocation dans `process()` d'un worklet. Une analyse longue va dans un
  Web Worker, pas sur le thread principal.
- Ne jamais supposer 44,1 kHz : lire `sampleRate`. `decodeAudioData`
  rééchantillonne à la fréquence du contexte.

## Hors ligne (PWA)

- Aucun CDN, police distante ou API externe : tout est embarqué.
- Tout est préchargé (`installMode: prefetch`), **y compris `/worklets/*.js` et
  les fichiers audio** : les ajouter explicitement à `ngsw-config.json`. Si les
  sons deviennent lourds, en discuter avant de passer en chargement à la demande.
- Une nouvelle version est signalée avec un bouton « Recharger » ; jamais de
  rechargement forcé, qui couperait le son ou perdrait un timbre en cours.
- Le timbre en cours d'édition est sauvegardé automatiquement.
- Le service worker n'existe qu'en build de production : tester le hors ligne
  avec le build servi en statique, recharger une fois, couper le serveur, recharger.

## Commandes

Port 4220, pour cohabiter avec `ccsynth` (4200) et `cclogo` (4210) :

```bash
npm install
npm start                        # http://localhost:4220, sans service worker
npm test -- --watch=false        # tous les tests
npm test -- --watch=false --include='app/core/dsp/**/*.spec.ts'   # une partie
npm run build                    # production, service worker inclus
npx prettier --write .
python3 -m http.server 4320 -d dist/timbreexplorer/browser   # tester le hors ligne
```

## Déploiement

Sur le modèle de `../ccsynth` (`Dockerfile`, `nginx.conf`) : tests et build
Angular, puis Nginx non privilégié sur le port 8080, derrière
nginx-proxy-manager sur `apps-network`. Image `ccmlits/timbreexplorer`, pour
`linux/amd64` et `linux/arm64`. HTTPS obligatoire : service worker, AudioWorklet,
micro et MIDI exigent un contexte sécurisé. Ne publier une image que sur demande.

## Conventions

- Code et identifiants en **anglais** ; textes affichés, commentaires et
  documentation en **français**.
- Pas de `any`, pas de NgModules.
- Tests `*.spec.ts` à côté du code. Tout calcul de `timbre/` et `dsp/` est testé
  sur des signaux synthétiques au résultat connu (ex. : une sinusoïde de 440 Hz
  donne un seul partiel à 440 Hz), avec une tolérance explicite.
- Interface pour **ordinateur et tablette** : souris, toucher et clavier.
  L'information ne passe jamais par la couleur seule.

## Workflow

- Avant de déclarer une tâche terminée : tests et build passent. Pour un
  changement audible, dire ce qui n'a pas pu être vérifié à l'oreille.
- **Ne pas s'occuper de git** : ni commit, ni branche, ni push, et ne pas le
  proposer. L'utilisateur gère git lui-même.
- Demander avant d'ajouter un backend, un service externe ou une grosse dépendance.
- Tenir ce fichier à jour quand une piste est tranchée ou que l'architecture change.

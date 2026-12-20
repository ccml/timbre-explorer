import { PRESETS } from '../timbre/presets';
import { NEUTRAL_FACTORS, NO_NOISE, TIMBRE_VERSION, Timbre } from '../timbre/timbre';

/** Son proposé par une étape : un clic affiche sa recette et le joue. */
export interface LessonSound {
  readonly id: string;
  readonly label: string;
  readonly timbre: Timbre;
}

/** Étape du parcours « Découvrir » : on écoute, on agit, puis on lit l'explication. */
export interface Lesson {
  readonly id: string;
  readonly title: string;
  /** Textes : « [mots affichés|terme] » renvoie au lexique. */
  readonly intro: string;
  readonly task: string;
  readonly explanation: string;
  /** Timbre à l'ouverture de l'étape. */
  readonly start: Timbre;
  readonly sounds: readonly LessonSound[];
  /** Seul réglage utile à l'étape ; absent s'il suffit d'écouter. */
  readonly edit?: 'bars' | 'envelope' | 'noise';
  /** @param heard sons de l'étape déjà écoutés. */
  isDone(timbre: Timbre, heard: ReadonlySet<string>): boolean;
}

/** En dessous (−34 dB), un partiel ne compte plus : inutile d'exiger zéro. */
const FAINT = 0.02;
/** Au-dessus (−30 dB), un partiel s'entend. */
const AUDIBLE = 0.03;

const preset = (id: string): Timbre => PRESETS.find((p) => p.id === id)!.timbre;

/** Son tenu, sans bruit, aux harmoniques 1, 2, 3… */
const steady = (name: string, levels: readonly number[]): Timbre => ({
  version: TIMBRE_VERSION,
  name,
  partials: levels.map((level, i) => ({ ratio: i + 1, level, factors: NEUTRAL_FACTORS })),
  envelope: { attack: 0.02, decay: 0.2, sustain: 1, release: 0.15 },
  noise: NO_NOISE,
});

const level = (timbre: Timbre, ratio: number): number =>
  timbre.partials.find((p) => p.ratio === ratio)?.level ?? 0;

const heardAll = (sounds: readonly LessonSound[]) => (_: Timbre, heard: ReadonlySet<string>) =>
  sounds.every(({ id }) => heard.has(id));

const COUNT = 8;
const series = (value: (n: number) => number) =>
  Array.from({ length: COUNT }, (_, i) => value(i + 1));

const PURE = steady(
  'Son pur',
  series((n) => (n === 1 ? 1 : 0)),
);
const SERIES = steady(
  'Série complète',
  series((n) => 1 / n),
);
const ODD = steady(
  'Impairs seuls',
  series((n) => (n % 2 ? 1 / n : 0)),
);
/** Partiels presque aussi forts que la fondamentale : on peut se passer d'elle. */
const RICH = steady(
  'Son complet',
  series((n) => 1 / Math.sqrt(n)),
);
const without = (timbre: Timbre, name: string, removed: (ratio: number) => boolean): Timbre => ({
  ...timbre,
  name,
  partials: timbre.partials.map((p) => (removed(p.ratio) ? { ...p, level: 0 } : p)),
});

/** Tous les partiels tiennent autant : seul le réglage global fait durer le son. */
const PIANO: Timbre = {
  ...preset('piano'),
  partials: preset('piano').partials.map((p) => ({
    ...p,
    factors: { ...p.factors, sustain: 1 },
  })),
};
const HELD_PIANO: Timbre = {
  ...PIANO,
  name: 'Piano tenu',
  envelope: { ...preset('orgue').envelope, attack: PIANO.envelope.attack },
};

const withoutNoise = (timbre: Timbre): Timbre => ({
  ...timbre,
  noise: { ...timbre.noise, attackLevel: 0, breathLevel: 0 },
});
/** Souffle grossi, pour qu'on l'entende aussi sur un petit haut-parleur. */
const BREATHY_FLUTE: Timbre = {
  ...preset('flute'),
  noise: { ...preset('flute').noise, breathLevel: 0.1 },
};

const BELL = preset('cloche');
/** Mêmes partiels, aux multiples entiers de la note. */
const ALIGNED_BELL: Timbre = {
  ...BELL,
  name: 'Cloche remise en série',
  partials: BELL.partials.map((p, i) => ({ ...p, ratio: i + 1 })),
};

const INSTRUMENTS: readonly LessonSound[] = [
  { id: 'flute', label: 'Flûte', timbre: preset('flute') },
  { id: 'violon', label: 'Violon', timbre: preset('violon') },
  { id: 'piano', label: 'Piano', timbre: preset('piano') },
];
const BELLS: readonly LessonSound[] = [
  { id: 'orgue', label: 'Orgue', timbre: preset('orgue') },
  { id: 'cloche', label: 'Cloche', timbre: BELL },
  { id: 'serie', label: 'Cloche remise en série', timbre: ALIGNED_BELL },
];

export const LESSONS: readonly Lesson[] = [
  {
    id: 'timbre',
    title: 'Même note, autre son',
    intro: 'Voici trois instruments : même note, même durée, même volume.',
    task: 'Écoutez-les tous les trois. Qu’est-ce qui change ?',
    explanation:
      'Ce qui les distingue encore, c’est leur [timbre|timbre], la couleur du son. Regardez les barres : chaque instrument a son propre dessin.',
    start: INSTRUMENTS[0].timbre,
    sounds: INSTRUMENTS,
    isDone: heardAll(INSTRUMENTS),
  },
  {
    id: 'partiels',
    title: 'Le son le plus simple',
    intro:
      'Une seule barre, un seul [partiel|partiel] : c’est un son pur, proche d’un sifflement ou d’un diapason.',
    task: 'Tenez la note, puis montez les barres 2, 3 et 4, une à une.',
    explanation:
      'On n’entend pas plusieurs notes, mais une seule qui s’enrichit. Un son est une addition de partiels, que l’oreille fond ensemble.',
    start: PURE,
    sounds: [
      { id: 'pur', label: 'Son pur', timbre: PURE },
      { id: 'riche', label: 'Montrez-moi', timbre: { ...SERIES, name: 'Son enrichi' } },
    ],
    edit: 'bars',
    isDone: (timbre) => [1, 2, 3, 4].every((n) => level(timbre, n) > AUDIBLE),
  },
  {
    id: 'recette',
    title: 'La recette',
    intro:
      'Ces partiels vibrent 1, 2, 3… fois plus vite que la note : ce sont des [harmoniques|harmonique].',
    task: 'Tenez la note, puis descendez tout en bas les barres paires : 2, 4, 6 et 8.',
    explanation:
      'Le son devient creux, un peu comme une clarinette, où les harmoniques impairs dominent dans le grave. Le dosage des partiels fait la couleur.',
    start: SERIES,
    sounds: [
      { id: 'serie', label: 'Série complète', timbre: SERIES },
      { id: 'impairs', label: 'Montrez-moi', timbre: ODD },
      { id: 'clarinette', label: 'Clarinette', timbre: preset('clarinette') },
    ],
    edit: 'bars',
    isDone: (timbre) =>
      [1, 3, 5].every((n) => level(timbre, n) > AUDIBLE) &&
      [2, 4, 6, 8].every((n) => level(timbre, n) < FAINT),
  },
  {
    id: 'fantome',
    title: 'La note fantôme',
    intro: 'Le partiel 1, la [fondamentale|fondamentale], a la fréquence de la note.',
    task: 'Tenez la note, puis descendez la barre 1 tout en bas. La note change-t-elle ?',
    explanation:
      'La note reste la même : l’oreille la devine d’après l’écart entre les autres partiels. Avec les pairs seuls, cet écart double, et la note monte d’une octave.',
    start: RICH,
    sounds: [
      { id: 'complet', label: 'Son complet', timbre: RICH },
      {
        id: 'sans-1',
        label: 'Montrez-moi',
        timbre: without(RICH, 'Sans fondamentale', (n) => n === 1),
      },
      {
        id: 'pairs',
        label: 'Pairs seuls',
        timbre: without(RICH, 'Pairs seuls', (n) => n % 2 === 1),
      },
    ],
    edit: 'bars',
    isDone: (timbre) =>
      level(timbre, 1) < FAINT && [2, 3, 4].every((n) => level(timbre, n) > AUDIBLE),
  },
  {
    id: 'temps',
    title: 'Le temps compte',
    intro:
      'Un piano frappe, puis s’éteint : c’est son [enveloppe|enveloppe]. Un orgue, lui, tient la note.',
    task: 'Montez « Maintien » tout à droite, puis rejouez la note.',
    explanation:
      'La recette de départ est la même, mais on ne reconnaît plus vraiment le piano. L’évolution du son compte autant que ses partiels. Essayez aussi une attaque plus longue.',
    start: PIANO,
    sounds: [
      { id: 'piano', label: 'Piano', timbre: PIANO },
      { id: 'tenu', label: 'Montrez-moi', timbre: HELD_PIANO },
      { id: 'orgue', label: 'Orgue', timbre: preset('orgue') },
    ],
    edit: 'envelope',
    isDone: ({ envelope, noise }) =>
      // Le bruit du piano le distingue de l'orgue, qui tient déjà la note.
      envelope.sustain >= 0.9 && noise.attackLevel === PIANO.noise.attackLevel,
  },
  {
    id: 'bruit',
    title: 'Le bruit',
    intro:
      'Le marteau du piano et le souffle du flûtiste ajoutent du [bruit|bruit] à la note. Celui de la flûte est grossi ici.',
    task: 'Sous « Choc du début », descendez le niveau à zéro, puis rejouez. Comparez aussi les flûtes.',
    explanation:
      'Sans ces bruits, le son devient plus lisse, presque électronique. Ils n’ont pas de hauteur, mais ils rendent l’instrument vivant.',
    start: preset('piano'),
    sounds: [
      { id: 'piano', label: 'Piano', timbre: preset('piano') },
      { id: 'piano-lisse', label: 'Montrez-moi', timbre: withoutNoise(preset('piano')) },
      { id: 'flute', label: 'Flûte soufflée', timbre: BREATHY_FLUTE },
      { id: 'flute-lisse', label: 'Flûte sans souffle', timbre: withoutNoise(BREATHY_FLUTE) },
    ],
    edit: 'noise',
    isDone: ({ noise }) => noise.attackLevel < 0.005,
  },
  {
    id: 'cloche',
    title: 'Hors de la série',
    intro:
      'Sous les barres d’une cloche, les nombres ne se suivent plus : 1,2 ou 2,67 fois la note, par exemple.',
    task: 'Écoutez l’orgue, la cloche, puis la même cloche aux partiels remis en série.',
    explanation:
      'Des partiels hors de la série donnent un son métallique, à la note incertaine. Remis en série, ils se fondent en une note claire. Vous avez fait le tour : partiels, enveloppe et bruit font un timbre.',
    start: BELLS[0].timbre,
    sounds: BELLS,
    isDone: heardAll(BELLS),
  },
];

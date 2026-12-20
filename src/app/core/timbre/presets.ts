import {
  Envelope,
  EnvelopeFactors,
  NEUTRAL_FACTORS,
  NO_NOISE,
  Noise,
  TIMBRE_VERSION,
  Timbre,
} from './timbre';
import { RECORDED_PRESETS } from './recorded-presets';

/**
 * Timbres de départ. Ceux de ce fichier sont des approximations écrites à la main
 * d'après les traits connus de chaque instrument ; ceux de recorded-presets.ts
 * viennent de l'analyse d'enregistrements.
 */
export interface Preset {
  readonly id: string;
  readonly timbre: Timbre;
}

const HARMONICS = 24;

const round = (value: number) => Math.round(value * 100) / 100;

/** Instruments à vent : les aigus arrivent après la fondamentale et partent avant. */
const wind = (n: number): EnvelopeFactors => ({
  ...NEUTRAL_FACTORS,
  attack: round(Math.min(3, 1 + 0.15 * (n - 1))),
  release: round(Math.max(0.4, 1 - 0.06 * (n - 1))),
});

/** Cloche : plus un partiel est aigu, plus il s'éteint vite ; le bourdon reste. */
const bellPartial = (ratio: number, level: number) => {
  const time = round(Math.max(0.15, 1.2 / ratio));
  return { ratio, level, factors: { ...NEUTRAL_FACTORS, decay: time, release: time } };
};

/** Lame frappée : quelques partiels très écartés, les aigus s'éteignent vite. */
const barPartial = (ratio: number, level: number, time = 1) => ({
  ratio,
  level,
  factors: { ...NEUTRAL_FACTORS, decay: time, release: time },
});

/** Harmoniques 1..24 ; les niveaux absents valent 0. */
function harmonic(
  id: string,
  name: string,
  levels: readonly number[],
  envelope: Envelope,
  factors: (harmonic: number) => EnvelopeFactors = () => NEUTRAL_FACTORS,
  noise: Noise = NO_NOISE,
): Preset {
  const partials = Array.from({ length: HARMONICS }, (_, i) => ({
    ratio: i + 1,
    level: levels[i] ?? 0,
    factors: factors(i + 1),
  }));
  return { id, timbre: { version: TIMBRE_VERSION, name, partials, envelope, noise } };
}

const HANDMADE: readonly Preset[] = [
  // Jeux d'orgue : fondamentale, octaves et quintes.
  harmonic(
    'orgue',
    'Orgue',
    [0.9, 0.8, 0.5, 0.6, 0, 0.35, 0, 0.4, 0, 0, 0, 0.12, 0, 0, 0, 0.15],
    {
      attack: 0.01,
      decay: 0.1,
      sustain: 1,
      release: 0.08,
    },
    undefined,
    {
      attackLevel: 0.04,
      attackDuration: 0.05,
      attackColor: 1500,
      breathLevel: 0.004,
      breathColor: 2000,
    },
  ),
  {
    id: 'cloche',
    timbre: {
      version: TIMBRE_VERSION,
      name: 'Cloche',
      // Partiels d'une cloche d'église : bourdon, prime, tierce mineure,
      // quinte, nominal, puis partiels supérieurs non harmoniques.
      partials: [
        bellPartial(0.5, 0.5),
        bellPartial(1, 0.6),
        bellPartial(1.2, 0.7),
        bellPartial(1.5, 0.25),
        bellPartial(2, 0.8),
        bellPartial(2.5, 0.2),
        bellPartial(2.67, 0.2),
        bellPartial(3, 0.35),
        bellPartial(4, 0.25),
        bellPartial(5.33, 0.15),
        bellPartial(6.67, 0.08),
        bellPartial(8.1, 0.04),
      ],
      envelope: { attack: 0.002, decay: 5, sustain: 0, release: 2.5 },
      // Coup du battant.
      noise: { ...NO_NOISE, attackLevel: 0.2, attackDuration: 0.03, attackColor: 3000 },
    },
  },
  {
    id: 'cloches-tubulaires',
    timbre: {
      version: TIMBRE_VERSION,
      name: 'Cloches tubulaires',
      // Tube libre aux deux bouts : ses partiels suivent les carrés 5², 7², 9², 11²…
      // Ceux à × 2 ; × 2,99 ; × 4,17 sonnent presque comme les harmoniques 2, 3 et 4
      // d'une fondamentale absente : l'oreille entend la note (× 1) sans qu'aucun
      // partiel n'y soit. Plus ils sont aigus, plus ils s'éteignent vite.
      partials: [
        barPartial(0.62, 0.1),
        barPartial(1.21, 0.3),
        barPartial(2, 1),
        barPartial(2.99, 0.8, 0.7),
        barPartial(4.17, 0.6, 0.5),
        barPartial(5.56, 0.3, 0.3),
        barPartial(7.14, 0.15, 0.2),
      ],
      // Le tube sonne longtemps ; la pédale d'étouffoir l'arrête quand on lâche.
      envelope: { attack: 0.002, decay: 8, sustain: 0, release: 1.5 },
      // Coup du maillet de cuir sur le haut du tube.
      noise: { ...NO_NOISE, attackLevel: 0.15, attackDuration: 0.02, attackColor: 2500 },
    },
  },
  // L'éclat des cuivres vient des harmoniques aigus, qui arrivent en dernier.
  harmonic(
    'cor',
    'Cor',
    [1, 0.9, 0.5, 0.3, 0.15, 0.08, 0.05, 0.03, 0.015, 0.01],
    { attack: 0.06, decay: 0.3, sustain: 0.85, release: 0.15 },
    wind,
    {
      attackLevel: 0.03,
      attackDuration: 0.05,
      attackColor: 600,
      breathLevel: 0.004,
      breathColor: 1500,
    },
  ),
  {
    id: 'vibraphone',
    timbre: {
      version: TIMBRE_VERSION,
      name: 'Vibraphone',
      // Rapports, niveaux et durées relevés sur un enregistrement de VCSL : le
      // deuxième partiel sonne deux octaves plus haut.
      partials: [barPartial(1, 1), barPartial(4, 0.2, 0.125), barPartial(10, 0.015, 0.125)],
      envelope: { attack: 0.003, decay: 10, sustain: 0, release: 0.6 },
      noise: { ...NO_NOISE, attackLevel: 0.08, attackDuration: 0.02, attackColor: 800 },
    },
  },
  {
    id: 'marimba',
    timbre: {
      version: TIMBRE_VERSION,
      name: 'Marimba',
      // Lame de bois creusée en dessous pour accorder ses partiels deux octaves, puis
      // trois octaves et une tierce au-dessus, comme le vibraphone ; mais le bois
      // s'éteint vite, et la mailloche molle et le tube résonateur laissent dominer
      // la fondamentale.
      partials: [barPartial(1, 1), barPartial(4, 0.12, 0.2), barPartial(10, 0.03, 0.125)],
      envelope: { attack: 0.003, decay: 2.5, sustain: 0, release: 0.4 },
      // Mailloche entourée de laine : un choc faible et sourd.
      noise: { ...NO_NOISE, attackLevel: 0.05, attackDuration: 0.015, attackColor: 500 },
    },
  },
  {
    id: 'glockenspiel',
    timbre: {
      version: TIMBRE_VERSION,
      name: 'Glockenspiel',
      // Lame d'acier droite, non creusée : ses partiels sont ceux d'une barre libre
      // (× 2,76 ; × 5,40 ; × 8,93), d'où le son métallique. La mailloche dure les
      // fait sonner fort ; plus ils sont aigus, plus ils s'éteignent vite.
      partials: [
        barPartial(1, 1),
        barPartial(2.76, 0.5, 0.4),
        barPartial(5.4, 0.25, 0.2),
        barPartial(8.93, 0.1, 0.125),
      ],
      // Sans étouffoir, la lame résonne encore après la touche lâchée.
      envelope: { attack: 0.002, decay: 4, sustain: 0, release: 1.5 },
      noise: { ...NO_NOISE, attackLevel: 0.15, attackDuration: 0.01, attackColor: 5000 },
    },
  },
  {
    id: 'kalimba',
    timbre: {
      version: TIMBRE_VERSION,
      name: 'Kalimba',
      // Lamelle de métal tenue à un bout : ses partiels sont ceux d'une barre
      // encastrée (× 6,27 ; × 17,55), très loin de la note. Ils tintent au moment
      // du pincement puis disparaissent : la fondamentale reste presque seule.
      partials: [barPartial(1, 1), barPartial(6.27, 0.3, 0.125), barPartial(17.55, 0.08, 0.125)],
      // Rien n'étouffe la lamelle quand le pouce la quitte.
      envelope: { attack: 0.003, decay: 3, sustain: 0, release: 1 },
      // Le pouce ou l'ongle qui lâche la lamelle.
      noise: { ...NO_NOISE, attackLevel: 0.06, attackDuration: 0.01, attackColor: 1500 },
    },
  },
  {
    id: 'xylophone',
    timbre: {
      version: TIMBRE_VERSION,
      name: 'Xylophone',
      // Relevé sur un enregistrement de VCSL : un partiel très aigu, aussi fort que
      // la note mais éteint cinq fois plus vite.
      partials: [barPartial(1, 1), barPartial(3, 0.08, 0.25), barPartial(6.66, 0.9, 0.19)],
      envelope: { attack: 0.002, decay: 1.5, sustain: 0, release: 0.3 },
      noise: { ...NO_NOISE, attackLevel: 0.3, attackDuration: 0.02, attackColor: 2000 },
    },
  },
  // Point de départ pour construire un timbre de zéro.
  harmonic('son-pur', 'Son pur', [1], { attack: 0.02, decay: 0.2, sustain: 1, release: 0.15 }),
];

const FAMILIES: readonly { name: string; ids: readonly string[] }[] = [
  {
    name: 'Vents',
    ids: [
      'flute',
      'piccolo',
      'flute-a-bec',
      'ocarina',
      'clarinette',
      'hautbois',
      'basson',
      'saxophone',
      'harmonica',
      'trompette',
      'cor',
      'trombone',
      'tuba',
    ],
  },
  { name: 'Cordes', ids: ['violon', 'violoncelle', 'contrebasse', 'guitare', 'harpe'] },
  {
    name: 'Claviers',
    ids: ['piano', 'piano-droit', 'piano-fm', 'clavecin', 'orgue', 'accordeon'],
  },
  {
    name: 'Percussions',
    ids: [
      'cloche',
      'cloches-tubulaires',
      'glockenspiel',
      'vibraphone',
      'marimba',
      'xylophone',
      'kalimba',
    ],
  },
  { name: 'Synthèse', ids: ['son-pur'] },
];

/** Timbres fournis, rangés comme dans le menu. */
export const PRESET_FAMILIES = FAMILIES.map(({ name, ids }) => ({
  name,
  presets: ids.map((id) => [...HANDMADE, ...RECORDED_PRESETS].find((p) => p.id === id)!),
}));

export const PRESETS: readonly Preset[] = PRESET_FAMILIES.flatMap(({ presets }) => presets);

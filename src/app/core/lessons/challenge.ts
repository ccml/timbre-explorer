import { PRESETS } from '../timbre/presets';
import { NEUTRAL_FACTORS, NO_NOISE, Partial, TIMBRE_VERSION, Timbre } from '../timbre/timbre';

/** Niveau du défi « Retrouve le timbre ». */
export interface ChallengeLevel {
  readonly id: string;
  readonly label: string;
  readonly partials: number;
  /** Le mystère est un instrument fourni, réduit à ses premiers partiels. */
  readonly instrument?: boolean;
}

export const CHALLENGE_LEVELS: readonly ChallengeLevel[] = [
  { id: '3', label: '3 partiels', partials: 3 },
  { id: '5', label: '5 partiels', partials: 5 },
  { id: '8', label: '8 partiels', partials: 8 },
  { id: 'instrument', label: 'Instrument', partials: 10, instrument: true },
];

/**
 * Instruments dont les partiels forment une série : l'oreille peut les démêler.
 * Piccolo et ocarina sont presque des sons purs : le départ serait déjà la réponse.
 */
const INSTRUMENTS = PRESETS.filter(
  ({ id }) =>
    ![
      'cloche',
      'cloches-tubulaires',
      'glockenspiel',
      'vibraphone',
      'marimba',
      'xylophone',
      'kalimba',
      'piccolo',
      'ocarina',
      'son-pur',
    ].includes(id),
);

export interface Challenge {
  readonly target: Timbre;
  /** Même son, réduit à son premier partiel : seuls les niveaux sont à trouver. */
  readonly start: Timbre;
}

/** @param random nombre dans [0, 1[, comme Math.random. */
export function createChallenge(
  level: ChallengeLevel,
  random: () => number,
  previous?: string,
): Challenge {
  const target = level.instrument
    ? pickInstrument(level.partials, random, previous)
    : mystery(level.partials, random);
  return {
    target,
    start: {
      ...target,
      name: 'Votre version',
      partials: target.partials.map((p, i) => ({ ...p, level: i === 0 ? 1 : 0 })),
    },
  };
}

function pickInstrument(count: number, random: () => number, previous?: string): Timbre {
  const choices = INSTRUMENTS.filter(({ timbre }) => timbre.name !== previous);
  const { timbre } = choices[Math.floor(random() * choices.length)];
  return { ...timbre, partials: timbre.partials.slice(0, count) };
}

function mystery(count: number, random: () => number): Timbre {
  const decibels = Array.from({ length: count }, (_, i) => {
    // Le 2 est toujours là : sinon le mystère pourrait n'être que le son pur de départ.
    const silent = i > 1 && random() < 0.25;
    const range = i < 2 ? 12 : 30;
    return silent ? -Infinity : -5 * Math.floor((random() * range) / 5);
  });
  const loudest = Math.max(...decibels);
  return {
    version: TIMBRE_VERSION,
    name: 'Mystère',
    partials: decibels.map((db, i) => ({
      ratio: i + 1,
      level: 10 ** ((db - loudest) / 20),
      factors: NEUTRAL_FACTORS,
    })),
    envelope: { attack: 0.02, decay: 0.2, sustain: 1, release: 0.15 },
    noise: NO_NOISE,
  };
}

/** Plus bas, un partiel est couvert par les autres : son niveau exact ne compte plus. */
const RANGE_DB = 40;
/** Écart que l'on n'entend guère. */
const TOLERANCE_DB = 1;
/** Écart moyen qui donne zéro. */
const WORST_DB = 15;

export interface Evaluation {
  /** 0..100 */
  readonly score: number;
  /** Partiel le plus loin du compte (à partir de 1) ; absent si tout est proche. */
  readonly furthest?: { readonly partial: number; readonly tooLoud: boolean };
}

const energy = (partials: readonly Partial[]) => partials.reduce((sum, p) => sum + p.level ** 2, 0);

/** Niveaux en décibels, à énergie égale : on juge le dosage, pas le volume. */
function relativeDb(partials: readonly Partial[]): readonly number[] {
  const total = Math.sqrt(energy(partials));
  return partials.map(({ level }) =>
    level > 0 ? Math.max(-RANGE_DB, 20 * Math.log10(level / total)) : -RANGE_DB,
  );
}

/** Compare deux timbres aux mêmes partiels ; les plus forts comptent le plus. */
export function evaluate(version: Timbre, target: Timbre): Evaluation {
  const mine = relativeDb(version.partials);
  const goal = relativeDb(target.partials);
  const gaps = goal.map((db, i) => {
    const gap = mine[i] - db;
    const weight = RANGE_DB + Math.max(mine[i], db);
    return { gap, weight, cost: Math.abs(gap) * weight };
  });
  const weights = gaps.reduce((sum, g) => sum + g.weight, 0);
  const mean = gaps.reduce((sum, g) => sum + g.cost, 0) / weights;
  const score = Math.round(100 * (1 - (mean - TOLERANCE_DB) / (WORST_DB - TOLERANCE_DB)));
  const worst = gaps.reduce((a, b) => (b.cost > a.cost ? b : a));
  return {
    score: energy(version.partials) === 0 ? 0 : Math.min(100, Math.max(0, score)),
    furthest:
      Math.abs(worst.gap) > 2 * TOLERANCE_DB
        ? { partial: gaps.indexOf(worst) + 1, tooLoud: worst.gap > 0 }
        : undefined,
  };
}

/** Partiels du mystère au même volume que la version, pour les superposer. */
export function alignedTarget(version: Timbre, target: Timbre): readonly Partial[] {
  const loudest = Math.max(...target.partials.map((p) => p.level));
  const ratio = Math.sqrt(energy(version.partials) / energy(target.partials));
  const scale = Math.min(ratio || 1, 1 / loudest);
  return target.partials.map((p) => ({ ...p, level: p.level * scale }));
}

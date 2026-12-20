import { NoiseParam, Partial, Timbre, sameSound } from './timbre';

/**
 * « Rendre le son plus… » : un mot courant traduit en réglages. Un nouvel appui
 * va plus loin, jusqu'à une limite où le timbre ne change plus.
 */
export interface Tweak {
  readonly id: string;
  readonly label: string;
  /** Ce qui a changé, et pourquoi on l'entend ainsi. */
  readonly explanation: string;
  /** Réglage à montrer : c'est lui qui bouge. */
  readonly show: 'level' | 'envelope' | NoiseParam['group'];
  /** Renvoie le timbre reçu, inchangé, si la limite est atteinte. */
  apply(timbre: Timbre): Timbre;
}

/** −60 dB, le bas des barres : en dessous, le partiel est muet. */
const FLOOR = 0.001;
/** Écart de niveau trop petit pour compter comme un changement. */
const NEGLIGIBLE = 0.002;

const round = (value: number) => Math.round(value * 1e4) / 1e4;
const energy = (levels: readonly number[]) => levels.reduce((sum, v) => sum + v * v, 0);

/**
 * Rang d'un partiel dans la série. Une corde raide l'étire (le 20e sonne à × 21) :
 * on se fie alors à sa place. Cloche et lames : l'entier voisin, s'il y en a un.
 */
function ranks(partials: readonly Partial[]): readonly number[] {
  const isSeries = partials.every(({ ratio }, i) => ratio >= i + 1 && ratio < 1.35 * (i + 1));
  return partials.map(({ ratio }, i) => {
    if (isSeries) {
      return i + 1;
    }
    const nearest = Math.round(ratio);
    return Math.abs(ratio - nearest) < 0.1 ? nearest : NaN;
  });
}

/** Remplace les niveaux, à énergie égale : le son change de couleur, pas de volume. */
function withLevels(timbre: Timbre, levels: readonly number[]): Timbre {
  const before = timbre.partials.map((p) => p.level);
  const loudest = Math.max(...levels);
  if (loudest === 0) {
    return timbre;
  }
  const scale = Math.min(1 / loudest, Math.sqrt(energy(before) / energy(levels)));
  const after = levels.map((v) => (v * scale < FLOOR ? 0 : round(v * scale)));
  return after.every((v, i) => Math.abs(v - before[i]) < NEGLIGIBLE)
    ? timbre
    : { ...timbre, partials: timbre.partials.map((p, i) => ({ ...p, level: after[i] })) };
}

const orSame = (before: Timbre, after: Timbre) => (sameSound(before, after) ? before : after);

/** 3 dB par octave, à partir du partiel audible le plus grave. */
const tilt = (partials: readonly Partial[]): readonly number[] => {
  const lowest = Math.min(...partials.filter((p) => p.level > 0).map((p) => p.ratio));
  return partials.map((p) => Math.sqrt(Math.max(1, p.ratio / lowest)));
};

function brighter(timbre: Timbre): Timbre {
  const { partials } = timbre;
  const levels = partials.map((p) => p.level);
  const loudest = Math.max(...levels);
  const gains = tilt(partials);
  // Un son pur, ou presque (rien au-dessus du premier partiel à plus de −40 dB),
  // n'a pas d'aigus assez forts à monter : on prolonge sa série après ce partiel.
  const nearlyPure = levels.findLastIndex((v) => v >= 0.01 * loudest) === 0;
  const last = nearlyPure ? 0 : levels.findLastIndex((v) => v > 0);
  if (last < 0) {
    return timbre;
  }
  return withLevels(
    timbre,
    levels.map((level, i) => {
      const source = i > last && i <= last + 2 ? Math.max(level, levels[last] / 2) : level;
      return Math.min(loudest, source * gains[i]);
    }),
  );
}

function softer(timbre: Timbre): Timbre {
  const gains = tilt(timbre.partials);
  return withLevels(
    timbre,
    timbre.partials.map((p, i) => p.level / gains[i]),
  );
}

function hollower(timbre: Timbre): Timbre {
  const rank = ranks(timbre.partials);
  const first = timbre.partials[rank.indexOf(1)]?.level ?? 0;
  return withLevels(
    timbre,
    timbre.partials.map(({ level }, i) => {
      if (rank[i] % 2 === 0) {
        return level * 0.4;
      }
      // Sans impairs, baisser les pairs ne laisserait qu'un son pur.
      return [3, 5, 7].includes(rank[i]) ? Math.max(level, first / (2 * rank[i])) : level;
    }),
  );
}

function moreNasal(timbre: Timbre): Timbre {
  const { partials } = timbre;
  const loudest = Math.max(...partials.map((p) => p.level));
  const inBand = ({ ratio }: Partial) => ratio > 2.5 && ratio < 7.5;
  if (!partials.some(inBand)) {
    return timbre;
  }
  return withLevels(
    timbre,
    partials.map((p) => {
      if (inBand(p)) {
        return Math.min(loudest, Math.max(p.level, 0.15 * loudest) * 1.8);
      }
      return p.ratio < 2.5 ? Math.max(Math.min(p.level, 0.2 * loudest), p.level * 0.7) : p.level;
    }),
  );
}

function morePercussive(timbre: Timbre): Timbre {
  const { envelope, noise } = timbre;
  const sustain = round(envelope.sustain * 0.4);
  return orSame(timbre, {
    ...timbre,
    envelope: {
      ...envelope,
      attack: Math.max(0.002, envelope.attack / 2),
      decay: Math.min(envelope.decay, Math.max(0.15, Math.min(1, envelope.decay * 0.6))),
      sustain: sustain < 0.02 ? 0 : sustain,
    },
    noise: {
      ...noise,
      attackLevel: Math.max(
        noise.attackLevel,
        Math.min(0.5, Math.max(0.05, noise.attackLevel * 1.5)),
      ),
    },
  });
}

function breathier(timbre: Timbre): Timbre {
  const { noise } = timbre;
  return orSame(timbre, {
    ...timbre,
    noise: {
      ...noise,
      breathLevel: Math.max(
        noise.breathLevel,
        Math.min(0.3, Math.max(0.03, noise.breathLevel * 1.6)),
      ),
      // Trop grave, ce serait un grondement plutôt qu'un souffle.
      breathColor: Math.max(1500, noise.breathColor),
    },
  });
}

export const TWEAKS: readonly Tweak[] = [
  {
    id: 'bright',
    label: 'Brillant',
    explanation: 'Plus brillant : j’ai monté les partiels aigus, ceux de droite.',
    show: 'level',
    apply: brighter,
  },
  {
    id: 'soft',
    label: 'Doux',
    explanation: 'Plus doux : j’ai baissé les partiels aigus, au profit des premiers.',
    show: 'level',
    apply: softer,
  },
  {
    id: 'hollow',
    label: 'Creux',
    explanation:
      'Plus creux : j’ai baissé les partiels pairs (2, 4, 6…) au profit des impairs, comme une clarinette.',
    show: 'level',
    apply: hollower,
  },
  {
    id: 'nasal',
    label: 'Nasillard',
    explanation:
      'Plus nasillard : j’ai fait ressortir les partiels 3 à 7 face aux premiers, comme un hautbois.',
    show: 'level',
    apply: moreNasal,
  },
  {
    id: 'percussive',
    label: 'Percussif',
    explanation:
      'Plus percussif : le son démarre et retombe plus vite, avec un choc plus fort au début.',
    show: 'envelope',
    apply: morePercussive,
  },
  {
    id: 'breathy',
    label: 'Soufflé',
    explanation: 'Plus soufflé : j’ai renforcé le souffle, ce bruit continu qui suit la note.',
    show: 'breath',
    apply: breathier,
  },
];

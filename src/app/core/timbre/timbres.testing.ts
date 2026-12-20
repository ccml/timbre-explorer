import { NEUTRAL_FACTORS, Noise, TIMBRE_VERSION, Timbre } from './timbre';

/**
 * Timbres simples au contenu connu, pour les tests : 24 harmoniques, dont les aigus
 * arrivent après la fondamentale et partent avant, comme dans un instrument à vent.
 */
const wind = (
  name: string,
  levels: readonly number[],
  envelope: Timbre['envelope'],
  noise: Noise,
): Timbre => ({
  version: TIMBRE_VERSION,
  name,
  partials: Array.from({ length: 24 }, (_, i) => ({
    ratio: i + 1,
    level: levels[i] ?? 0,
    factors: {
      ...NEUTRAL_FACTORS,
      attack: round(Math.min(3, 1 + 0.15 * i)),
      release: round(Math.max(0.4, 1 - 0.06 * i)),
    },
  })),
  envelope,
  noise,
});

const round = (value: number) => Math.round(value * 100) / 100;

/** Fondamentale dominante, peu d'harmoniques. */
export const SIMPLE_FLUTE = wind(
  'Flûte simple',
  [1, 0.35, 0.14, 0.05, 0.025, 0.012, 0.006],
  { attack: 0.08, decay: 0.3, sustain: 0.85, release: 0.15 },
  {
    attackLevel: 0.05,
    attackDuration: 0.08,
    attackColor: 2500,
    breathLevel: 0.025,
    breathColor: 3000,
  },
);

/** Harmoniques impairs dominants. */
export const SIMPLE_CLARINET = wind(
  'Clarinette simple',
  [1, 0.03, 0.6, 0.04, 0.35, 0.06, 0.2, 0.07, 0.12, 0.06, 0.08, 0.04, 0.05, 0.02, 0.03],
  { attack: 0.04, decay: 0.2, sustain: 0.9, release: 0.1 },
  {
    attackLevel: 0.02,
    attackDuration: 0.04,
    attackColor: 1500,
    breathLevel: 0.006,
    breathColor: 2500,
  },
);

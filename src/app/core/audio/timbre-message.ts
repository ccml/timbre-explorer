import { NEUTRAL_FACTORS, Timbre, partialEnvelope } from '../timbre/timbre';

/** Timbre tel que l'attend le processeur : durées déjà calculées. */
export const timbreMessage = ({ partials, envelope, noise }: Timbre) => ({
  type: 'timbre',
  partials: partials.map(({ ratio, level, factors }) => ({
    ratio,
    level,
    ...partialEnvelope(envelope, factors),
  })),
  attackNoise: {
    level: noise.attackLevel,
    duration: noise.attackDuration,
    color: noise.attackColor,
  },
  breath: {
    level: noise.breathLevel,
    color: noise.breathColor,
    ...partialEnvelope(envelope, NEUTRAL_FACTORS),
  },
});

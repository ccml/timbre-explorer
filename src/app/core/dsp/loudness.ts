import { Envelope, NEUTRAL_FACTORS, Timbre, partialEnvelope } from '../timbre/timbre';

/** Doit rester égal à VOICE_GAIN dans public/worklets/additive-processor.js. */
const VOICE_GAIN = 0.2;
/** Vitesse d'approche du processeur : 99 % de la cible en une durée. */
const RATE = 4.6;
const STEPS = 400;

/** Niveau moyen (RMS) d'un enregistrement sur ses `seconds` premières secondes. */
export function sampleRms(samples: Float32Array, sampleRate: number, seconds: number): number {
  const length = Math.min(samples.length, Math.max(1, Math.round(seconds * sampleRate)));
  let sum = 0;
  for (let i = 0; i < length; i++) {
    sum += samples[i] ** 2;
  }
  return Math.sqrt(sum / length);
}

/** Enveloppe d'une note tenue, `t` secondes après son début. */
export const envelopeAt = ({ attack, decay, sustain }: Envelope, t: number): number =>
  t < attack
    ? Math.max(0, t / attack)
    : sustain + (1 - sustain) * Math.exp((-RATE * (t - attack)) / decay);

/** Niveau moyen (RMS) que donnera le moteur pour une note tenue `seconds`. */
export function timbreRms(
  { partials, envelope, noise }: Timbre,
  frequency: number,
  velocity: number,
  sampleRate: number,
  seconds: number,
): number {
  const meanSquare = (gainAt: (t: number) => number) => {
    let sum = 0;
    for (let i = 0; i < STEPS; i++) {
      sum += gainAt(((i + 0.5) * seconds) / STEPS) ** 2;
    }
    return sum / STEPS;
  };
  // Choc : intégrale exacte, il est trop bref pour les pas ci-dessus.
  const fade = (2 * RATE) / noise.attackDuration;
  let power = (noise.attackLevel ** 2 * (1 - Math.exp(-fade * seconds))) / (fade * seconds);
  const breath = partialEnvelope(envelope, NEUTRAL_FACTORS);
  power += noise.breathLevel ** 2 * meanSquare((t) => envelopeAt(breath, t));
  for (const { ratio, level, factors } of partials) {
    if (level === 0 || frequency * ratio >= sampleRate / 2) {
      continue;
    }
    const own = partialEnvelope(envelope, factors);
    // Puissance d'une sinusoïde : la moitié du carré de son amplitude.
    power += (level ** 2 / 2) * meanSquare((t) => envelopeAt(own, t));
  }
  return VOICE_GAIN * velocity * Math.sqrt(power);
}

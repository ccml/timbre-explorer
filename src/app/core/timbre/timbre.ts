import { heightToLevel, levelToHeight } from '../dsp/levels';

/**
 * Modèle de timbre additif : un son est une somme de partiels, plus une part de
 * bruit. L'enveloppe globale donne l'allure du son ; chaque partiel s'en écarte
 * par des facteurs. Source unique pour l'interface, le moteur audio et les
 * visualisations ; sérialisable en JSON.
 */

/** À augmenter si le format JSON change de façon incompatible. */
export const TIMBRE_VERSION = 3;

/** Doit rester égal à MAX_PARTIALS dans public/worklets/additive-processor.js. */
export const MAX_PARTIALS = 32;

/** Facteurs appliqués à l'enveloppe globale (1 = la suivre telle quelle). */
export interface EnvelopeFactors {
  readonly attack: number;
  readonly decay: number;
  /** 0..1 : un partiel ne tient jamais plus fort que l'enveloppe globale. */
  readonly sustain: number;
  readonly release: number;
}

/** Les durées d'un partiel vont de 1/8 à 8 fois celles de l'enveloppe globale. */
export const MAX_TIME_FACTOR = 8;

export const NEUTRAL_FACTORS: EnvelopeFactors = { attack: 1, decay: 1, sustain: 1, release: 1 };

export interface Partial {
  /** Fréquence, en multiple de la fondamentale (entier = harmonique). */
  readonly ratio: number;
  /** Amplitude linéaire, 0..1. */
  readonly level: number;
  readonly factors: EnvelopeFactors;
}

export interface Envelope {
  /** Durées en secondes. */
  readonly attack: number;
  readonly decay: number;
  /** Niveau tenu, 0..1. */
  readonly sustain: number;
  readonly release: number;
}

/**
 * Part du son qui n'a pas de hauteur. Les niveaux sont des moyennes (RMS), à la
 * même échelle que l'amplitude des partiels. Les couleurs sont des fréquences
 * fixes : elles ne suivent pas la note, comme la caisse ou l'embouchure.
 */
export interface Noise {
  /** Choc du début : marteau, médiator, langue. */
  readonly attackLevel: number;
  /** Temps pour perdre 40 dB, en secondes. */
  readonly attackDuration: number;
  /** Fréquence la plus présente, en hertz. */
  readonly attackColor: number;
  /** Souffle continu ; il suit l'enveloppe globale. */
  readonly breathLevel: number;
  readonly breathColor: number;
}

export const NO_NOISE: Noise = {
  attackLevel: 0,
  attackDuration: 0.04,
  attackColor: 1500,
  breathLevel: 0,
  breathColor: 2000,
};

export interface Timbre {
  readonly version: typeof TIMBRE_VERSION;
  readonly name: string;
  readonly partials: readonly Partial[];
  readonly envelope: Envelope;
  readonly noise: Noise;
}

/** Réglage décrit une seule fois : bornes, courbe du curseur, unité. */
export interface Param<K extends string> {
  readonly key: K;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  /** 'exponential' exige min > 0 ; 'decibel' va de 0 (muet) à 1, comme les barres. */
  readonly curve: 'linear' | 'exponential' | 'decibel';
  readonly unit: 's' | '%' | 'dB' | 'Hz';
}

export type EnvelopeParam = Param<keyof Envelope>;
export interface NoiseParam extends Param<keyof Noise> {
  readonly group: 'attack' | 'breath';
}

export const ENVELOPE_PARAMS: readonly EnvelopeParam[] = [
  { key: 'attack', label: 'Attaque', min: 0.002, max: 3, curve: 'exponential', unit: 's' },
  { key: 'decay', label: 'Déclin', min: 0.01, max: 10, curve: 'exponential', unit: 's' },
  { key: 'sustain', label: 'Maintien', min: 0, max: 1, curve: 'linear', unit: '%' },
  { key: 'release', label: 'Relâchement', min: 0.01, max: 6, curve: 'exponential', unit: 's' },
];

const LEVEL = { min: 0, max: 1, curve: 'decibel', unit: 'dB' } as const;
const COLOR = { min: 100, max: 10000, curve: 'exponential', unit: 'Hz' } as const;

export const NOISE_PARAMS: readonly NoiseParam[] = [
  { key: 'attackLevel', group: 'attack', label: 'Niveau', ...LEVEL },
  {
    key: 'attackDuration',
    group: 'attack',
    label: 'Durée',
    min: 0.005,
    max: 0.5,
    curve: 'exponential',
    unit: 's',
  },
  { key: 'attackColor', group: 'attack', label: 'Couleur', ...COLOR },
  { key: 'breathLevel', group: 'breath', label: 'Niveau', ...LEVEL },
  { key: 'breathColor', group: 'breath', label: 'Couleur', ...COLOR },
];

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Valeur -> position de curseur 0..1. */
export function toPosition(param: Param<string>, value: number): number {
  const v = clamp(value, param.min, param.max);
  if (param.curve === 'decibel') {
    return levelToHeight(v);
  }
  return param.curve === 'exponential'
    ? Math.log(v / param.min) / Math.log(param.max / param.min)
    : (v - param.min) / (param.max - param.min);
}

/** Position de curseur 0..1 -> valeur. */
export function fromPosition(param: Param<string>, position: number): number {
  const p = clamp(position, 0, 1);
  if (param.curve === 'decibel') {
    return heightToLevel(p);
  }
  return param.curve === 'exponential'
    ? param.min * Math.pow(param.max / param.min, p)
    : param.min + p * (param.max - param.min);
}

export function withPartial(timbre: Timbre, index: number, partial: Partial): Timbre {
  return { ...timbre, partials: timbre.partials.map((p, i) => (i === index ? partial : p)) };
}

/**
 * Fréquence du partiel qui suit : la série se prolonge, étirée comme ses
 * prédécesseurs (corde raide). Sans série (cloche, lames), l'entier après le plus aigu.
 */
function nextRatio(partials: readonly Partial[]): number {
  const n = partials.length;
  const last = partials[n - 1].ratio;
  const isSeries = partials.every(({ ratio }, i) => ratio >= i + 1 && ratio < 1.35 * (i + 1));
  if (!isSeries || partials[0].ratio !== 1 || n === 1) {
    return Math.floor(Math.max(...partials.map((p) => p.ratio))) + 1;
  }
  // ratio = k · √((1 + raideur · k²) / (1 + raideur)), raideur tirée du dernier.
  const stretch = (last / n) ** 2;
  const stiffness = Math.max(0, (stretch - 1) / (n * n - stretch));
  const k = n + 1;
  return Math.round(k * Math.sqrt((1 + stiffness * k * k) / (1 + stiffness)) * 1e4) / 1e4;
}

/**
 * Change le nombre de partiels (1 à MAX_PARTIALS). Les nouveaux sont repris de
 * `spare`, sinon muets : en ajouter ne change pas le son. Renvoie aussi les
 * partiels retirés, à redonner pour les retrouver.
 */
export function withPartialCount(
  timbre: Timbre,
  count: number,
  spare: readonly Partial[] = [],
): { timbre: Timbre; spare: readonly Partial[] } {
  const target = clamp(Math.round(count), 1, MAX_PARTIALS);
  const all = [...timbre.partials, ...spare];
  while (all.length < target) {
    all.push({ ratio: nextRatio(all), level: 0, factors: NEUTRAL_FACTORS });
  }
  return { timbre: { ...timbre, partials: all.slice(0, target) }, spare: all.slice(target) };
}

/** Enveloppe réellement suivie par un partiel. */
export function partialEnvelope(envelope: Envelope, factors: EnvelopeFactors): Envelope {
  const [attack, decay, , release] = ENVELOPE_PARAMS;
  return {
    // Les minimums évitent qu'un facteur court ne produise un clic.
    attack: Math.max(attack.min, envelope.attack * factors.attack),
    decay: Math.max(decay.min, envelope.decay * factors.decay),
    sustain: envelope.sustain * factors.sustain,
    release: Math.max(release.min, envelope.release * factors.release),
  };
}

export function withEnvelope(timbre: Timbre, param: EnvelopeParam, value: number): Timbre {
  return {
    ...timbre,
    envelope: { ...timbre.envelope, [param.key]: clamp(value, param.min, param.max) },
  };
}

export function withNoise(timbre: Timbre, param: NoiseParam, value: number): Timbre {
  return {
    ...timbre,
    noise: { ...timbre.noise, [param.key]: clamp(value, param.min, param.max) },
  };
}

export function sameSound(a: Timbre, b: Timbre): boolean {
  return (
    a.partials.length === b.partials.length &&
    a.partials.every((p, i) => {
      const q = b.partials[i];
      return (
        p.ratio === q.ratio &&
        p.level === q.level &&
        ENVELOPE_PARAMS.every(({ key }) => p.factors[key] === q.factors[key])
      );
    }) &&
    ENVELOPE_PARAMS.every(({ key }) => a.envelope[key] === b.envelope[key]) &&
    NOISE_PARAMS.every(({ key }) => a.noise[key] === b.noise[key])
  );
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && value >= min && value <= max;

const isTimeFactor = (value: unknown) => inRange(value, 1 / MAX_TIME_FACTOR, MAX_TIME_FACTOR);

const isFactors = (value: unknown): value is EnvelopeFactors =>
  isRecord(value) &&
  isTimeFactor(value['attack']) &&
  isTimeFactor(value['decay']) &&
  isTimeFactor(value['release']) &&
  inRange(value['sustain'], 0, 1);

/** Amène un timbre enregistré à la version actuelle, une version après l'autre. */
function migrate(data: Record<string, unknown>): Record<string, unknown> {
  let current = data;
  // Version 1 : pas de facteurs, tous les partiels suivaient l'enveloppe globale.
  if (current['version'] === 1 && Array.isArray(current['partials'])) {
    current = {
      ...current,
      version: 2,
      partials: current['partials'].map((p: unknown) =>
        isRecord(p) ? { ...p, factors: NEUTRAL_FACTORS } : p,
      ),
    };
  }
  // Version 2 : pas de bruit.
  if (current['version'] === 2) {
    current = { ...current, version: 3, noise: NO_NOISE };
  }
  return current;
}

/** Valide une donnée relue du stockage ; undefined si elle est inutilisable. */
export function parseTimbre(stored: unknown): Timbre | undefined {
  if (!isRecord(stored)) {
    return undefined;
  }
  const data = migrate(stored);
  const { version, name, partials, envelope, noise } = data;
  if (
    version !== TIMBRE_VERSION ||
    typeof name !== 'string' ||
    !Array.isArray(partials) ||
    partials.length === 0 ||
    partials.length > MAX_PARTIALS ||
    !partials.every(
      (p: unknown) =>
        isRecord(p) &&
        inRange(p['ratio'], 0.01, 1000) &&
        inRange(p['level'], 0, 1) &&
        isFactors(p['factors']),
    ) ||
    !isRecord(envelope) ||
    !ENVELOPE_PARAMS.every(({ key, min, max }) => inRange(envelope[key], min, max)) ||
    !isRecord(noise) ||
    !NOISE_PARAMS.every(({ key, min, max }) => inRange(noise[key], min, max))
  ) {
    return undefined;
  }
  return data as unknown as Timbre;
}

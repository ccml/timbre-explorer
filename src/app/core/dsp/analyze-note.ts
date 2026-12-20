import {
  ENVELOPE_PARAMS,
  Envelope,
  EnvelopeFactors,
  MAX_PARTIALS,
  MAX_TIME_FACTOR,
  NEUTRAL_FACTORS,
  Noise,
  Partial,
  clamp,
  partialEnvelope,
} from '../timbre/timbre';
import { measureNoise } from './noise';
import { detectPitch } from './pitch';
import { SpectralProbe, findPartials } from './spectrum';

/**
 * Analyse d'une note isolée : hauteur, partiels, puis enveloppe de chacun,
 * ramenés au modèle de timbre. Prévue pour les sons (presque) harmoniques.
 */

export type AnalysisFailure = 'silence' | 'too-short' | 'no-pitch';

export type NoteAnalysis =
  | {
      readonly ok: true;
      /** Fondamentale de la note d'origine, en hertz. */
      readonly frequency: number;
      readonly partials: readonly Partial[];
      readonly envelope: Envelope;
      readonly noise: Noise;
      /** Faux si le fichier ne contient pas la fin de la note (valeur par défaut). */
      readonly releaseMeasured: boolean;
      /** Partie utile du fichier, en échantillons. */
      readonly start: number;
      readonly end: number;
      /** Durée de la note avant son relâchement (ou la fin du fichier), en secondes. */
      readonly held: number;
    }
  | { readonly ok: false; readonly reason: AnalysisFailure };

const MAX_DURATION = 12;
const MIN_DURATION = 0.08;
const SILENCE = 1e-3;
const DEFAULT_RELEASE = 0.2;
const DEFAULT_DECAY = 0.2;
/** Le moteur atteint 99 % de la cible en une durée : exp(-4,6), soit 40 dB. */
const RATE = 4.6;
const DB_PER_DURATION = 40;
/** Sous ce niveau (-50 dB), l'enveloppe mesurée n'est plus que du bruit. */
const WEAK_LEVEL = 0.00316;

const toDb = (value: number) => 20 * Math.log10(Math.max(value, 1e-9));

export function analyzeNote(samples: Float32Array, sampleRate: number): NoteAnalysis {
  const range = trim(samples, sampleRate);
  if (!range) {
    return { ok: false, reason: 'silence' };
  }
  const sound = samples.slice(range.start, range.end);
  if (sound.length < MIN_DURATION * sampleRate) {
    return { ok: false, reason: 'too-short' };
  }
  const pitch = detectPitch(sound, sampleRate);
  if (!pitch) {
    return { ok: false, reason: 'no-pitch' };
  }
  const found = findPartials(sound, sampleRate, pitch, MAX_PARTIALS);
  if (!found) {
    return { ok: false, reason: 'no-pitch' };
  }

  // Cinq périodes : assez long pour séparer deux partiels voisins, assez court
  // pour suivre l'attaque.
  const probe = new SpectralProbe(
    sound,
    Math.round(sampleRate * Math.max(0.01, 5 / found.frequency)),
  );
  const window = probe.length / sampleRate;
  const hop = Math.max(0.005, window / 8);
  const first = -window;
  const frames = Math.floor((sound.length / sampleRate - first) / hop);
  const curves = found.partials.map(({ frequency, audible }) => {
    const curve = new Float64Array(frames);
    if (audible) {
      for (let i = 0; i < frames; i++) {
        const center = Math.round((first + i * hop) * sampleRate);
        curve[i] = probe.amplitude(center, frequency / sampleRate);
      }
    }
    return curve;
  });

  const total = Float64Array.from({ length: frames }, (_, i) =>
    Math.sqrt(curves.reduce((sum, curve) => sum + curve[i] ** 2, 0)),
  );
  const release = findRelease(total, hop);
  const heldEnd = release ?? lastAbove(total, 0.005 * maxOf(total, total.length));
  const top = firstPeak(total, heldEnd, hop);
  const t10 = firstAbove(total, 0.1 * top);
  const t90 = firstAbove(total, 0.9 * top);
  const onset = t10 - (t90 - t10) / 8;

  const fits = curves.map((curve) => fitCurve(curve, { hop, window, onset, heldEnd, release }));
  const loudest = Math.max(...fits.map((fit) => fit.level));
  const { partials, envelope } = combine(
    fits.map((fit) => ({ ...fit, level: fit.level / loudest })),
    found.partials.map((p) => p.ratio),
  );
  const noise = measureNoise({
    samples: sound,
    sampleRate,
    series: found.series,
    tones: partials.map(({ ratio, level, factors }) => ({
      frequency: found.frequency * ratio,
      level: level * loudest,
      envelope: partialEnvelope(envelope, factors),
    })),
    envelope,
    onset: first + onset * hop,
    heldEnd: Math.min(sound.length / sampleRate, first + heldEnd * hop),
  });
  return {
    ok: true,
    frequency: found.frequency,
    partials,
    envelope,
    noise: {
      ...noise,
      attackLevel: noiseLevel(noise.attackLevel / loudest),
      breathLevel: noiseLevel(noise.breathLevel / loudest),
    },
    releaseMeasured: release !== undefined,
    ...range,
    held:
      release === undefined
        ? sound.length / sampleRate
        : clamp(first + release * hop, MIN_DURATION / 2, sound.length / sampleRate),
  };
}

/** Repère le son sans ses silences, et borne la durée ; undefined si tout est muet. */
function trim(
  samples: Float32Array,
  sampleRate: number,
): { start: number; end: number } | undefined {
  let top = 0;
  for (const value of samples) {
    top = Math.max(top, Math.abs(value));
  }
  if (!(top > SILENCE)) {
    return undefined;
  }
  const start = samples.findIndex((value) => Math.abs(value) > top * 0.01);
  const end = samples.findLastIndex((value) => Math.abs(value) > top * 0.002) + 1;
  return { start, end: Math.min(end, start + MAX_DURATION * sampleRate) };
}

const maxOf = (curve: Float64Array, end: number) => {
  let max = 0;
  for (let i = 0; i < end; i++) {
    max = Math.max(max, curve[i]);
  }
  return max;
};

/**
 * Premier sommet franc : la fin de l'attaque. Un son tenu qui enfle ou qui
 * tremble peut atteindre son maximum bien plus tard.
 */
function firstPeak(curve: Float64Array, end: number, hop: number): number {
  const floor = 0.7 * maxOf(curve, end);
  const reach = Math.ceil(0.05 / hop);
  for (let i = 0; i < end; i++) {
    if (curve[i] >= floor && curve[i] >= maxOf(curve.subarray(i, end), Math.min(reach, end - i))) {
      return curve[i];
    }
  }
  return maxOf(curve, end);
}

/** Instant (en trames, interpolé) où la courbe atteint `value`. */
function firstAbove(curve: Float64Array, value: number): number {
  const i = curve.findIndex((v) => v >= value);
  if (i <= 0) {
    return 0;
  }
  return i - 1 + (value - curve[i - 1]) / (curve[i] - curve[i - 1]);
}

const lastAbove = (curve: Float64Array, value: number) =>
  Math.max(1, curve.findLastIndex((v) => v >= value) + 1);

/**
 * Trame où la note est relâchée : le point qui coupe le mieux la courbe (en
 * décibels) en deux droites, si la seconde tombe nettement plus vite.
 */
function findRelease(total: Float64Array, hop: number): number | undefined {
  const top = maxOf(total, total.length);
  const start = Math.ceil(firstAbove(total, 0.9 * top));
  const end = lastAbove(total, 0.005 * top);
  const n = end - start;
  if (n < 8) {
    return undefined;
  }
  // Sommes cumulées : chaque régression se calcule en temps constant.
  const sums = [0, 1, 2, 3, 4].map(() => new Float64Array(n + 1));
  const [sx, sy, sxx, sxy, syy] = sums;
  for (let i = 0; i < n; i++) {
    const x = i * hop;
    const y = toDb(total[start + i]);
    [x, y, x * x, x * y, y * y].forEach((v, k) => (sums[k][i + 1] = sums[k][i] + v));
  }
  const line = (a: number, b: number) => {
    const count = b - a;
    const mx = (sx[b] - sx[a]) / count;
    const my = (sy[b] - sy[a]) / count;
    const vx = sxx[b] - sxx[a] - count * mx * mx;
    const cov = sxy[b] - sxy[a] - count * mx * my;
    const vy = syy[b] - syy[a] - count * my * my;
    const slope = vx > 0 ? cov / vx : 0;
    return { slope, error: vy - slope * cov };
  };
  let best = { error: Infinity, at: 0, before: 0, after: 0 };
  for (let at = 3; at <= n - 3; at++) {
    const a = line(0, at);
    const b = line(at, n);
    if (a.error + b.error < best.error) {
      best = { error: a.error + b.error, at, before: a.slope, after: b.slope };
    }
  }
  const drop = -best.after * (n - best.at) * hop;
  const steeper = best.after < 3 * Math.min(0, best.before) - 10;
  return steeper && drop > 15 ? start + best.at : undefined;
}

interface CurveContext {
  readonly hop: number;
  readonly window: number;
  /** En trames. */
  readonly onset: number;
  readonly heldEnd: number;
  readonly release: number | undefined;
}

/** Durées absentes quand le son ne permet pas de les mesurer. */
interface CurveFit {
  readonly level: number;
  readonly attack?: number;
  readonly decay?: number;
  readonly sustain: number;
  readonly release?: number;
}

function fitCurve(curve: Float64Array, context: CurveContext): CurveFit {
  const { hop, window, onset, heldEnd, release } = context;
  const top = firstPeak(curve, heldEnd, hop);
  if (top === 0) {
    return { level: 0, sustain: 1 };
  }
  const t90 = firstAbove(curve, 0.9 * top);
  // La fenêtre d'analyse étale l'attaque : on retire sa propre durée.
  const rise = ((t90 - onset) * hop) / 0.9;
  const attack = Math.sqrt(Math.max(0, rise * Math.abs(rise) - (0.42 * window) ** 2));

  const start = Math.ceil(t90);
  // Loin du relâchement, que la fenêtre fait déborder sur la tenue.
  const margin = release === undefined ? 0 : Math.ceil(window / 2 / hop);
  const held = fitDecay(curve.subarray(start, Math.max(start, heldEnd - margin)), hop);
  return {
    level: held?.level ?? top,
    attack,
    decay: held?.decay,
    sustain: held?.sustain ?? 1,
    release: release === undefined ? undefined : fitRelease(curve, release, hop, window),
  };
}

/** Ajuste s + a·exp(-4,6 t / d) : moindres carrés en (a, s) pour chaque d essayé. */
function fitDecay(
  y: Float64Array,
  hop: number,
): { level: number; sustain: number; decay?: number } | undefined {
  const n = y.length;
  if (n < 4) {
    return undefined;
  }
  // Au-delà de six fois la durée entendue, un déclin ne se distingue plus.
  const longest = 6 * n * hop;
  const shortest = Math.min(0.02, longest / 2);
  const STEPS = 48;
  const mean = y.reduce((sum, v) => sum + v, 0) / n;
  const spread = y.reduce((sum, v) => sum + (v - mean) ** 2, 0);
  let best = { error: Infinity, a: 0, s: mean, d: longest };
  for (let k = 0; k <= STEPS; k++) {
    const d = shortest * Math.pow(longest / shortest, k / STEPS);
    let se = 0;
    let see = 0;
    let sye = 0;
    for (let i = 0; i < n; i++) {
      const e = Math.exp((-RATE * i * hop) / d);
      se += e;
      see += e * e;
      sye += y[i] * e;
    }
    const det = n * see - se * se;
    let a = det > 1e-12 ? (n * sye - se * mean * n) / det : 0;
    let s = mean - (a * se) / n;
    if (s < 0) {
      s = 0;
      a = sye / see;
    }
    if (a < 0) {
      a = 0;
      s = mean;
    }
    let error = 0;
    for (let i = 0; i < n; i++) {
      error += (y[i] - s - a * Math.exp((-RATE * i * hop) / d)) ** 2;
    }
    if (error < best.error) {
      best = { error, a, s, d };
    }
  }
  // Un tremblement n'est pas un déclin : il faut que la courbe explique
  // l'essentiel des variations.
  if (best.error > 0.5 * spread) {
    return { level: mean, sustain: 1 };
  }
  const level = best.a + best.s;
  const sustain = best.s / level;
  // Son tenu : la part qui décline est trop faible pour donner une durée.
  return { level, sustain, decay: sustain > 0.9 ? undefined : best.d };
}

/** Pente (en décibels) de la chute après le relâchement. */
function fitRelease(
  curve: Float64Array,
  release: number,
  hop: number,
  window: number,
): number | undefined {
  const from = toDb(curve[release]);
  let n = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = release; i < curve.length && toDb(curve[i]) > from - 30; i++) {
    const x = (i - release) * hop;
    const y = toDb(curve[i]);
    n++;
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const slope = n >= 3 ? (n * sxy - sx * sy) / (n * sxx - sx * sx) : -Infinity;
  if (slope >= 0) {
    return undefined;
  }
  const duration = -DB_PER_DURATION / slope;
  return Math.sqrt(Math.max(0, duration ** 2 - (0.5 * window) ** 2));
}

/**
 * Répartit les enveloppes mesurées entre l'enveloppe globale (moyenne pondérée
 * par l'énergie des partiels) et les facteurs de chaque partiel.
 */
function combine(
  fits: readonly CurveFit[],
  ratios: readonly number[],
): { partials: Partial[]; envelope: Envelope } {
  const strong = fits.filter((fit) => fit.level > WEAK_LEVEL);
  const average = (key: 'attack' | 'decay' | 'release', fallback: number) => {
    const { min, max } = ENVELOPE_PARAMS.find((p) => p.key === key)!;
    let weight = 0;
    let sum = 0;
    for (const fit of strong) {
      const value = fit[key];
      if (value !== undefined) {
        weight += fit.level ** 2;
        sum += fit.level ** 2 * Math.log(Math.max(min, value));
      }
    }
    return clamp(weight > 0 ? Math.exp(sum / weight) : fallback, min, max);
  };
  const envelope: Envelope = {
    attack: average('attack', 0.01),
    decay: average('decay', DEFAULT_DECAY),
    // Les facteurs ne font que réduire le maintien : on part du plus tenu des
    // partiels qui comptent.
    sustain: Math.max(...fits.filter((f) => f.level > 0.1).map((f) => f.sustain)),
    release: average('release', DEFAULT_RELEASE),
  };

  const factorsOf = (fit: CurveFit): EnvelopeFactors => {
    if (fit.level <= WEAK_LEVEL) {
      return NEUTRAL_FACTORS;
    }
    const time = (key: 'attack' | 'decay' | 'release') => {
      const value = fit[key];
      const { min } = ENVELOPE_PARAMS.find((p) => p.key === key)!;
      const factor = value === undefined ? 1 : Math.max(min, value) / envelope[key];
      return round(clamp(factor, 1 / MAX_TIME_FACTOR, MAX_TIME_FACTOR));
    };
    return {
      attack: time('attack'),
      decay: time('decay'),
      sustain: envelope.sustain > 0 ? round(Math.min(1, fit.sustain / envelope.sustain)) : 1,
      release: time('release'),
    };
  };

  const partials = fits.map((fit, i) => ({
    ratio: ratios[i],
    level: fit.level < 0.001 ? 0 : fit.level,
    factors: factorsOf(fit),
  }));
  // Les derniers partiels muets n'apportent rien.
  const count = Math.max(1, partials.findLastIndex((p) => p.level > 0) + 1);
  return { partials: partials.slice(0, count), envelope };
}

/** Sous le bas de l'échelle (-60 dB), le bruit est franchement muet. */
const noiseLevel = (level: number) => (level < 0.001 ? 0 : Math.min(1, level));

const round = (value: number) => Math.round(value * 1000) / 1000;

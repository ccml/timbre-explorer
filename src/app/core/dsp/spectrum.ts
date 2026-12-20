import { loudestPosition } from './pitch';

/** Coefficients de cosinus des fenêtres. */
export const HANN = [0.5, 0.5] as const;
/** Lobe deux fois plus large, mais presque aucune fuite au-delà (-92 dB). */
export const BLACKMAN_HARRIS = [0.35875, 0.48829, 0.14128, 0.01168] as const;

/** Mesure l'amplitude d'un signal à une fréquence précise. */
export class SpectralProbe {
  readonly window: Float64Array;
  private readonly sum: number;

  constructor(
    private readonly samples: Float32Array,
    readonly length: number,
    shape: readonly number[] = HANN,
  ) {
    this.window = Float64Array.from({ length }, (_, i) =>
      shape.reduce(
        (sum, a, k) => sum + (-1) ** k * a * Math.cos((2 * Math.PI * k * (i + 0.5)) / length),
        0,
      ),
    );
    this.sum = this.window.reduce((a, b) => a + b, 0);
  }

  /** @param frequency en cycles par échantillon. Hors du signal : silence. */
  amplitude(center: number, frequency: number): number {
    const { samples, window } = this;
    const start = center - (this.length >> 1);
    const from = Math.max(0, -start);
    const to = Math.min(this.length, samples.length - start);
    // Rotation par récurrence : évite un sinus et un cosinus par échantillon.
    const angle = 2 * Math.PI * frequency;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    let c = 1;
    let s = 0;
    let re = 0;
    let im = 0;
    for (let i = from; i < to; i++) {
      const value = samples[start + i] * window[i];
      re += value * c;
      im += value * s;
      const next = c * cos - s * sin;
      s = s * cos + c * sin;
      c = next;
    }
    return (2 * Math.hypot(re, im)) / this.sum;
  }
}

export interface FoundPartial {
  readonly ratio: number;
  readonly frequency: number;
  /** Faux si rien ne dépasse du bruit à cet endroit. */
  readonly audible: boolean;
}

/** Raideur maximale admise ; un piano reste bien en dessous. */
const MAX_STIFFNESS = 0.01;
/**
 * Plus faible (-40 dB du plus fort), un partiel est trop mal mesuré pour prouver
 * un étirement : il en faut au moins MIN_STRETCHED_PARTIALS au-dessus.
 */
const LAW_FLOOR = 0.01;
const MIN_STRETCHED_PARTIALS = 3;
/** Étirement du dernier partiel sous lequel le son est tenu pour harmonique. */
const HARMONIC_TOLERANCE = 0.002;

/** Fréquence du rang k : scale · k · √(1 + stiffness · k²) (corde raide). */
export interface Series {
  readonly scale: number;
  readonly stiffness: number;
}

export const stretch = (k: number, { scale, stiffness }: Series) =>
  scale * k * Math.sqrt(1 + stiffness * k * k);

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1];

/**
 * Loi suivie par les partiels mesurés, par médianes (Theil-Sen) : quelques
 * mesures aberrantes, comme celles d'anches désaccordées, ne la dévient pas.
 */
function fitSeries(points: readonly { k: number; ratio: number }[]): Series {
  // (ratio / k)² est une droite en k².
  const line = points.map(({ k, ratio }) => ({ x: k * k, y: (ratio / k) ** 2 }));
  const slopes = line.flatMap((a, i) => line.slice(i + 1).map((b) => (b.y - a.y) / (b.x - a.x)));
  const slope = slopes.length >= 3 ? Math.max(0, median(slopes)) : 0;
  const origin = median(line.map(({ x, y }) => y - slope * x));
  return { scale: Math.sqrt(origin), stiffness: Math.min(MAX_STIFFNESS, slope / origin) };
}

/**
 * Cherche les partiels près des multiples de la fondamentale. Les premiers
 * trouvés servent à prédire les suivants : sur une corde raide, l'écart avec
 * les harmoniques grandit avec le rang.
 */
export function findPartials(
  samples: Float32Array,
  sampleRate: number,
  pitch: number,
  max: number,
): { frequency: number; partials: FoundPartial[]; series: Series } | undefined {
  const start = loudestPosition(samples, sampleRate);
  const length = Math.min(
    samples.length - start,
    Math.round(sampleRate * Math.max(0.35, 12 / pitch)),
  );
  const probe = new SpectralProbe(samples, length);
  const center = start + (length >> 1);
  const measure = (frequency: number) => probe.amplitude(center, frequency / sampleRate);
  const step = (0.5 * sampleRate) / length;

  const peakNear = (frequency: number) => {
    const reach = Math.ceil((0.25 * pitch) / step);
    let best = 0;
    let amplitude = -1;
    for (let i = -reach; i <= reach; i++) {
      const value = measure(frequency + i * step);
      if (value > amplitude) {
        amplitude = value;
        best = i;
      }
    }
    const at = frequency + best * step;
    // Sommet de la parabole passant par les trois points, en logarithme.
    const [l, m, r] = [measure(at - step), amplitude, measure(at + step)].map((v) =>
      Math.log(Math.max(v, 1e-12)),
    );
    const curvature = l - 2 * m + r;
    const shift = curvature < 0 ? clampUnit((l - r) / (2 * curvature)) : 0;
    return { frequency: at + shift * step, amplitude };
  };

  // Fondamentale : d'après le premier partiel, ou le plus fort si elle est faible.
  const limit = 0.48 * sampleRate;
  const low = [1, 2, 3, 4, 5]
    .filter((k) => k * pitch < limit)
    .map((k) => ({ k, ...peakNear(k * pitch) }));
  if (low.length === 0) {
    return undefined;
  }
  const strongest = low.reduce((a, b) => (b.amplitude > a.amplitude ? b : a));
  const reference = low[0].amplitude > 0.03 * strongest.amplitude ? low[0] : strongest;
  const base = reference.frequency / reference.k;

  const found: { frequency: number; audible: boolean }[] = [];
  const points: { k: number; ratio: number }[] = [];
  let series: Series = { scale: 1, stiffness: 0 };
  let strong = 0;
  for (let k = 1; k <= max; k++) {
    const expected = base * stretch(k, series);
    if (expected + base / 2 > limit) {
      break;
    }
    const peak = peakNear(expected);
    const noise = (measure(expected - base / 2) + measure(expected + base / 2)) / 2;
    const audible = peak.amplitude > 1.5 * noise && peak.amplitude > 0.0005 * strongest.amplitude;
    if (audible && peak.amplitude > 4 * noise) {
      points.push({ k, ratio: peak.frequency / base });
      strong += peak.amplitude > LAW_FLOOR * strongest.amplitude ? 1 : 0;
      series = fitSeries(points);
    }
    found.push({ frequency: audible ? peak.frequency : expected, audible });
  }
  if (found.length === 0) {
    return undefined;
  }
  const { stiffness } = series;
  // Jugé sur le dernier partiel net : au-delà, la loi n'est qu'extrapolée.
  const last = points.at(-1)?.k ?? 1;
  // Un son presque pur (ocarina) n'a que des partiels faibles à part le premier.
  const harmonic =
    strong < MIN_STRETCHED_PARTIALS ||
    Math.sqrt(1 + stiffness * last ** 2) - 1 < HARMONIC_TOLERANCE;
  const law: Series = { scale: 1, stiffness: harmonic ? 0 : stiffness };
  // Le premier partiel vaut toujours 1 : c'est lui qui donne la note.
  const first = stretch(1, law);
  return {
    frequency: base * series.scale * first,
    series: { scale: base * series.scale, stiffness: law.stiffness },
    partials: found.map((partial, i) => ({
      ...partial,
      ratio: Math.round((stretch(i + 1, law) / first) * 1e4) / 1e4,
    })),
  };
}

const clampUnit = (value: number) => Math.max(-1, Math.min(1, value));

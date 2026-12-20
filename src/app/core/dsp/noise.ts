import { Envelope, NOISE_PARAMS, NO_NOISE, Noise } from '../timbre/timbre';
import { envelopeAt } from './loudness';
import { BLACKMAN_HARRIS, Series, SpectralProbe, stretch } from './spectrum';

/**
 * Mesure de la part de bruit d'une note : ce que l'on entend entre ses partiels.
 * On retranche ce que les partiels y étalent eux-mêmes, surtout à l'attaque, en
 * mesurant de la même façon leur reconstitution.
 */

export interface TonalPart {
  readonly frequency: number;
  readonly level: number;
  readonly envelope: Envelope;
}

export interface NoiseContext {
  readonly samples: Float32Array;
  readonly sampleRate: number;
  readonly series: Series;
  /** Partiels mesurés, niveaux absolus. */
  readonly tones: readonly TonalPart[];
  /** Enveloppe globale, que suivra le souffle. */
  readonly envelope: Envelope;
  /** Début et fin de la note tenue, en secondes. */
  readonly onset: number;
  readonly heldEnd: number;
}

const MAX_FREQUENCY = 10000;
/** Au-delà de ce rang, la loi des partiels est trop extrapolée pour s'y fier. */
const MAX_RANK = 48;
/** Demi-largeur du lobe de la fenêtre, en multiples de 1 / durée. */
const LOBE = 4;
/** Partie du son examinée. */
const BURST_SECONDS = 0.35;
const BREATH_SECONDS = 2.5;
const MAX_BURST = 0.25;
const RATE = 4.6;
/** Une bande compte si le son y dépasse d'autant ce qu'expliquent les partiels. */
const EXCESS = 3;

interface Band {
  readonly frequency: number;
  /** Largeur représentée, en hertz. */
  readonly width: number;
  /** Rang du partiel juste en dessous. */
  readonly gap: number;
}

/** Densité de puissance par bande ; NaN là où les partiels masquent le bruit. */
type Spectrum = Float64Array;

export function measureNoise(context: NoiseContext): Noise {
  const { samples, sampleRate, series, envelope, onset, heldEnd } = context;
  const pitch = stretch(1, series);
  const end = Math.min(heldEnd, onset + BREATH_SECONDS);
  const tones = renderTones(context, end);
  const breathAt = (t: number) => envelopeAt(envelope, t);
  const meter = (periods: number) =>
    new NoiseMeter(samples, tones, sampleRate, series, Math.max(0.02, periods / pitch));

  // Choc : fenêtre aussi courte que le permet l'écart entre les partiels.
  const short = meter(10);
  const { window, bands } = short;
  const burstEnd = Math.min(end, onset + BURST_SECONDS);
  if (bands.length < 3 || end - onset < 1.5 * window) {
    return NO_NOISE;
  }
  const settled = onset + Math.min(BURST_SECONDS, (end - onset) / 3) + window / 2;

  // Souffle : après l'attaque. Une fenêtre plus longue s'écarte davantage des
  // partiels, que leurs fluctuations élargissent.
  const long = meter(Math.min(30, Math.max(10, (end - settled) * pitch * 0.5)));
  const breathTimes = range(
    settled + long.window / 2 - window / 2,
    end - long.window / 2,
    long.window / 2,
  );
  const breath = quietestInGaps(
    long.average(
      breathTimes,
      breathTimes.reduce((sum, t) => sum + long.seen(t - onset, breathAt), 0),
    ),
    long.bands,
  );
  const steady = fitColor(breath, long.bands, sampleRate);

  // Tout ce qui dure, bruit ou non, est retiré du choc.
  const lateTimes = range(settled, Math.min(end - window / 2, settled + 1), window / 2);
  const lateWeight = lateTimes.reduce((sum, t) => sum + short.seen(t - onset, breathAt), 0);
  const late = new Float64Array(bands.length);
  for (const { noise, leak } of lateTimes.map((t) => short.frame(t))) {
    noise.forEach((value, b) => (late[b] += Math.max(0, value - leak[b]) / lateWeight));
  }
  const frames = range(onset - window / 2, burstEnd, Math.max(0.0025, window / 8)).map((time) => ({
    ...short.frame(time),
    time,
    held: short.seen(time - onset, breathAt),
  }));
  // Bandes où le choc se distingue des partiels.
  const early = frames.filter(({ time }) => time < onset + window / 2 + 0.03);
  const excess: Spectrum = new Float64Array(bands.length);
  for (let b = 0; b < bands.length; b++) {
    const noise = early.reduce((sum, f) => sum + f.noise[b], 0);
    const other = early.reduce((sum, f) => sum + f.leak[b] + late[b] * f.held, 0);
    excess[b] = noise > EXCESS * other ? noise - other : NaN;
  }
  const curve = frames.map(({ time, noise, leak, held }) => ({
    time: time - onset,
    held,
    power: bands.reduce(
      (sum, { width }, b) =>
        Number.isNaN(excess[b]) ? sum : sum + width * (noise[b] - leak[b] - late[b] * held),
      0,
    ),
  }));
  const strike = fitColor(excess, bands, sampleRate);
  const burst = fitBurst(curve, short);
  return {
    attackLevel: strike.power > 0 ? Math.sqrt(burst.power * strike.coverage) : 0,
    attackDuration: burst.duration,
    attackColor: strike.color,
    breathLevel: Math.sqrt(steady.power),
    breathColor: steady.color,
  };
}

/** Lit le bruit entre les partiels, et ce que les partiels seuls y étalent. */
class NoiseMeter {
  readonly bands: readonly Band[];
  private readonly real: SpectralProbe;
  private readonly tonal: SpectralProbe;
  /** Amplitude lue par la sonde (au carré) -> densité de puissance par hertz. */
  private readonly density: number;

  constructor(
    samples: Float32Array,
    tones: Float32Array,
    private readonly sampleRate: number,
    series: Series,
    /** Durée de la fenêtre, en secondes. */
    readonly window: number,
  ) {
    const length = Math.round(window * sampleRate);
    this.real = new SpectralProbe(samples, length, BLACKMAN_HARRIS);
    this.tonal = new SpectralProbe(tones, length, BLACKMAN_HARRIS);
    this.bands = bandsBetweenPartials(series, window, sampleRate);
    const sum = this.real.window.reduce((a, b) => a + b, 0);
    const squares = this.real.window.reduce((a, b) => a + b * b, 0);
    this.density = sum ** 2 / (2 * sampleRate * squares);
  }

  frame(time: number): { noise: Float64Array; leak: Float64Array } {
    const center = Math.round(time * this.sampleRate);
    const read = (probe: SpectralProbe) =>
      Float64Array.from(
        this.bands,
        ({ frequency }) => this.density * probe.amplitude(center, frequency / this.sampleRate) ** 2,
      );
    return { noise: read(this.real), leak: read(this.tonal) };
  }

  /** Spectre moyen sur plusieurs instants, partiels retirés. */
  average(times: readonly number[], weight: number): Spectrum {
    const noise = new Float64Array(this.bands.length);
    const leak = new Float64Array(this.bands.length);
    for (const time of times) {
      const frame = this.frame(time);
      for (let b = 0; b < noise.length; b++) {
        noise[b] += frame.noise[b];
        leak[b] += frame.leak[b];
      }
    }
    return noise.map((value, b) =>
      weight > 0 && value > EXCESS * leak[b] ? (value - leak[b]) / weight : NaN,
    );
  }

  /** Énergie d'une enveloppe telle que la voit la fenêtre centrée sur `time`. */
  seen(time: number, gainAt: (t: number) => number): number {
    const STEPS = 64;
    const { window } = this.real;
    let total = 0;
    let weight = 0;
    for (let i = 0; i < STEPS; i++) {
      const w = window[Math.floor(((i + 0.5) * window.length) / STEPS)] ** 2;
      total += w * gainAt(time + ((i + 0.5) / STEPS - 0.5) * this.window) ** 2;
      weight += w;
    }
    return total / weight;
  }
}

/** Points de mesure, à l'écart de chaque partiel d'au moins un lobe de fenêtre. */
function bandsBetweenPartials(series: Series, window: number, sampleRate: number): Band[] {
  const guard = LOBE / window;
  const limit = Math.min(MAX_FREQUENCY, 0.45 * sampleRate);
  const bands: Band[] = [];
  for (let gap = 0; gap <= MAX_RANK && stretch(gap, series) < limit; gap++) {
    const from = stretch(gap, series);
    const to = stretch(gap + 1, series);
    const low = from + guard;
    const high = to - guard;
    const count = Math.max(1, Math.floor(((high - low) * window) / 2) + 1);
    for (let i = 0; i < count; i++) {
      const frequency = count === 1 ? (low + high) / 2 : low + ((high - low) * i) / (count - 1);
      bands.push({ frequency, width: (to - from) / count, gap });
    }
  }
  return bands;
}

/**
 * Entre deux partiels, garde les bandes les plus calmes : un vrai souffle les
 * remplit toutes, pas les anches désaccordées ni les cordes voisines.
 */
function quietestInGaps(spectrum: Spectrum, bands: readonly Band[]): Spectrum {
  const gaps = new Map<number, number[]>();
  bands.forEach(({ gap }, b) => {
    const values = gaps.get(gap) ?? [];
    values.push(spectrum[b]);
    gaps.set(gap, values);
  });
  const quiet = new Map<number, number>();
  for (const [gap, values] of gaps) {
    const heard = values.filter((v) => !Number.isNaN(v)).sort((a, b) => a - b);
    quiet.set(gap, heard.length > values.length / 2 ? heard[heard.length >> 2] : NaN);
  }
  return Float64Array.from(bands, ({ gap }) => quiet.get(gap)!);
}

/** Les partiels seuls, tels que le moteur les jouera. */
function renderTones(
  { samples, sampleRate, tones, onset }: NoiseContext,
  end: number,
): Float32Array {
  const out = new Float32Array(Math.min(samples.length, Math.ceil(end * sampleRate)));
  const start = Math.round(onset * sampleRate);
  for (const { frequency, level, envelope } of tones) {
    const step = (2 * Math.PI * frequency) / sampleRate;
    for (let i = Math.max(0, start); level > 0 && i < out.length; i++) {
      const n = i - start;
      out[i] += level * envelopeAt(envelope, n / sampleRate) * Math.sin(step * n);
    }
  }
  return out;
}

/**
 * Puissance et durée du choc qui expliquent le mieux la courbe mesurée. Un fond
 * qui suit la note est ajusté en même temps, pour ne pas le compter dans le choc.
 */
function fitBurst(
  curve: readonly { time: number; held: number; power: number }[],
  meter: NoiseMeter,
): { power: number; duration: number } {
  const { min } = NOISE_PARAMS.find((p) => p.key === 'attackDuration')!;
  // Plus court, rien ne le distingue plus dans la fenêtre.
  const shortest = Math.max(min, meter.window / 5);
  const dot = (a: readonly number[], b: readonly number[]) =>
    a.reduce((sum, value, i) => sum + value * b[i], 0);
  const power = curve.map((point) => point.power);
  const held = curve.map((point) => point.held);
  const [hh, hp] = [dot(held, held), dot(held, power)];
  let best = { error: Infinity, power: 0, duration: NO_NOISE.attackDuration };
  const STEPS = 16;
  for (let k = 0; k <= STEPS; k++) {
    const duration = shortest * Math.pow(Math.max(1, MAX_BURST / shortest), k / STEPS);
    // Le choc précède un peu les partiels, ou les suit.
    for (const shift of [-0.02, -0.01, 0, 0.01]) {
      const model = curve.map(({ time }) =>
        meter.seen(time, (t) => (t < shift ? 0 : Math.exp((-RATE * (t - shift)) / duration))),
      );
      const [mm, mh, mp] = [dot(model, model), dot(model, held), dot(model, power)];
      const det = mm * hh - mh * mh;
      let floor = det > 1e-9 * mm * hh ? (hp * mm - mp * mh) / det : 0;
      floor = Math.max(0, floor);
      const level = mm > 0 ? Math.max(0, (mp - floor * mh) / mm) : 0;
      const error = power.reduce(
        (sum, p, i) => sum + (p - level * model[i] - floor * held[i]) ** 2,
        0,
      );
      if (error < best.error) {
        best = { error, power: level, duration };
      }
    }
  }
  return best;
}

/** Part d'un bruit blanc que laisse passer NoiseFilter, dans le processeur. */
function filterPower(frequency: number, color: number, sampleRate: number): number {
  const x = Math.tan((Math.PI * frequency) / sampleRate) / Math.tan((Math.PI * color) / sampleRate);
  return ((2 * x) / (1 + x * x)) ** 2 / (1 + (x / 2) ** 2);
}

/**
 * Couleur du filtre la plus proche du spectre, comparé en amplitude et par
 * octave, comme l'oreille. `coverage` complète la puissance des bandes masquées
 * ou hors de portée ; s'il en manque trop, le bruit est tenu pour absent.
 */
function fitColor(
  spectrum: Spectrum,
  bands: readonly Band[],
  sampleRate: number,
): { color: number; power: number; coverage: number } {
  const { min, max } = NOISE_PARAMS.find((p) => p.key === 'attackColor')!;
  const heard = bands
    .map((band, b) => ({ ...band, density: spectrum[b] }))
    .filter(({ density }) => !Number.isNaN(density));
  const none = { color: NO_NOISE.attackColor, power: 0, coverage: 1 };
  if (heard.length < Math.max(3, 0.15 * bands.length)) {
    return none;
  }
  let best = { error: Infinity, color: none.color };
  for (let k = 0; k <= 48; k++) {
    const color = min * Math.pow(max / min, k / 48);
    let cross = 0;
    let square = 0;
    let own = 0;
    for (const { frequency, width, density } of heard) {
      const octave = width / frequency;
      const measured = Math.sqrt(density * frequency);
      const model = Math.sqrt(filterPower(frequency, color, sampleRate) * frequency);
      cross += octave * measured * model;
      square += octave * model * model;
      own += octave * measured * measured;
    }
    const error = own - cross ** 2 / square;
    if (error < best.error) {
      best = { error, color };
    }
  }
  const { color } = best;
  const visible = heard.reduce(
    (sum, { frequency, width }) => sum + width * filterPower(frequency, color, sampleRate),
    0,
  );
  const STEPS = 2000;
  let whole = 0;
  for (let i = 0; i < STEPS; i++) {
    whole += filterPower(((i + 0.5) * sampleRate) / 2 / STEPS, color, sampleRate);
  }
  const coverage = Math.max(1, (whole * sampleRate) / 2 / STEPS / visible);
  if (coverage > 5) {
    return none;
  }
  const power = heard.reduce((sum, { width, density }) => sum + width * density, 0);
  return { color, power: power * coverage, coverage };
}

function range(from: number, to: number, step: number): number[] {
  return Array.from(
    { length: Math.max(0, Math.floor((to - from) / step) + 1) },
    (_, i) => from + i * step,
  );
}

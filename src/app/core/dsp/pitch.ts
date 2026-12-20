const MIN_FREQUENCY = 27;
const MAX_FREQUENCY = 4300;
const THRESHOLD = 0.15;
/** Au-dessus, le son n'a pas de hauteur nette. */
const MAX_APERIODICITY = 0.35;
const FRAMES = 7;
/** Une période multiple l'emporte si le son s'y répète nettement mieux. */
const MULTIPLE_GAIN = 0.3;
const MAX_MULTIPLE = 5;

/**
 * Hauteur d'une note (méthode YIN) : médiane sur quelques trames prises après
 * le moment le plus fort. undefined si le son n'a pas de hauteur claire.
 */
export function detectPitch(samples: Float32Array, sampleRate: number): number | undefined {
  // Second essai sans les aigus : sur une corde grave, ils sont trop étirés
  // pour que le son se répète exactement.
  return pitchOf(samples, sampleRate) ?? pitchOf(lowPass(samples, 150 / sampleRate), sampleRate);
}

/** Deux filtres du premier ordre en cascade. @param cutoff en cycles par échantillon. */
function lowPass(samples: Float32Array, cutoff: number): Float32Array {
  const coef = 1 - Math.exp(-2 * Math.PI * cutoff);
  let a = 0;
  let b = 0;
  return samples.map((value) => {
    a += (value - a) * coef;
    b += (a - b) * coef;
    return b;
  });
}

function pitchOf(samples: Float32Array, sampleRate: number): number | undefined {
  const start = loudestPosition(samples, sampleRate);
  const available = samples.length - start;
  const maxLag = Math.min(Math.floor(sampleRate / MIN_FREQUENCY), Math.floor(available / 3));
  const size = 2 * maxLag;
  const spread = Math.min(available - size - maxLag, 0.5 * sampleRate);
  const found: number[] = [];
  for (let i = 0; i < FRAMES; i++) {
    const at = start + Math.floor((spread * i) / (FRAMES - 1));
    const lag = period(samples, at, size, Math.floor(sampleRate / MAX_FREQUENCY), maxLag);
    if (lag !== undefined) {
      found.push(sampleRate / lag);
    }
  }
  if (found.length < FRAMES / 2) {
    return undefined;
  }
  return found.sort((a, b) => a - b)[Math.floor(found.length / 2)];
}

/** Début du bloc de 10 ms le plus fort, en laissant de quoi analyser après. */
export function loudestPosition(samples: Float32Array, sampleRate: number): number {
  const block = Math.max(1, Math.round(sampleRate / 100));
  const last = Math.max(0, samples.length - Math.min(samples.length / 2, 0.15 * sampleRate));
  let best = 0;
  let energy = -1;
  for (let at = 0; at <= last; at += block) {
    let sum = 0;
    for (let i = at; i < Math.min(at + block, samples.length); i++) {
      sum += samples[i] ** 2;
    }
    if (sum > energy) {
      energy = sum;
      best = at;
    }
  }
  return best;
}

/** Période en échantillons (interpolée) ; undefined si la trame n'est pas périodique. */
function period(
  x: Float32Array,
  at: number,
  size: number,
  minLag: number,
  maxLag: number,
): number | undefined {
  // Différence cumulée normalisée : 0 = parfaitement périodique.
  const d = new Float64Array(maxLag + 1).fill(1);
  let sum = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    let diff = 0;
    for (let i = at; i < at + size; i++) {
      const delta = x[i] - x[i + lag];
      diff += delta * delta;
    }
    sum += diff;
    d[lag] = sum > 0 ? (diff * lag) / sum : 1;
  }
  let best = minLag;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (d[lag] < THRESHOLD) {
      while (lag < maxLag && d[lag + 1] < d[lag]) {
        lag++;
      }
      best = lag;
      break;
    }
    if (d[lag] < d[best]) {
      best = lag;
    }
  }
  // Un harmonique bien plus fort que la fondamentale (hautbois, basson) suffit à
  // passer sous le seuil : la vraie période est alors un multiple.
  const first = best;
  for (let k = 2; k <= MAX_MULTIPLE && best === first && d[first] > 0.02; k++) {
    const reach = Math.max(1, Math.round(0.03 * k * first));
    let lowest = k * first - reach;
    for (let lag = lowest; lag <= Math.min(maxLag, k * first + reach); lag++) {
      lowest = d[lag] < d[lowest] ? lag : lowest;
    }
    if (d[lowest] < MULTIPLE_GAIN * d[first]) {
      best = lowest;
    }
  }
  if (d[best] > MAX_APERIODICITY || best <= minLag || best >= maxLag) {
    return undefined;
  }
  const curvature = d[best - 1] - 2 * d[best] + d[best + 1];
  return best + (curvature > 0 ? (d[best - 1] - d[best + 1]) / (2 * curvature) : 0);
}

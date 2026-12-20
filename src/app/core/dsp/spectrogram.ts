/**
 * Spectrogramme : une colonne par instant, les fréquences en hauteur. L'axe est
 * logarithmique, comme l'oreille : chaque octave a la même hauteur.
 */
export interface FrequencyAxis {
  /** Bas de l'axe, en hertz. */
  readonly low: number;
  /** Haut de l'axe, en hertz. */
  readonly high: number;
}

export const SPECTROGRAM_AXIS: FrequencyAxis = { low: 50, high: 12000 };

/** Plage d'intensité affichée, en décibels du spectre : en dessous, noir. */
export const SPECTROGRAM_FLOOR_DB = -95;
export const SPECTROGRAM_CEILING_DB = -25;

/** Position d'une fréquence : 0 en haut de l'axe, 1 en bas. */
export function frequencyPosition(frequency: number, { low, high }: FrequencyAxis): number {
  return Math.log(high / frequency) / Math.log(high / low);
}

/** Fréquence à une position (0 en haut, 1 en bas). */
export function positionFrequency(position: number, { low, high }: FrequencyAxis): number {
  return high * (low / high) ** position;
}

/**
 * Cases du spectre couvertes par chaque ligne (0 en haut) : première et dernière,
 * incluses, à la suite. Une ligne plus étroite qu'une case prend la plus proche.
 * @param binCount nombre de cases, de 0 à la moitié de `sampleRate`.
 */
export function rowBins(
  rows: number,
  binCount: number,
  sampleRate: number,
  axis: FrequencyAxis = SPECTROGRAM_AXIS,
): Int32Array {
  const binHz = sampleRate / 2 / binCount;
  const clampBin = (bin: number) => Math.min(binCount - 1, Math.max(0, bin));
  const bins = new Int32Array(rows * 2);
  for (let row = 0; row < rows; row++) {
    // Cases dont le centre tombe dans [bas, haut[ : chacune n'appartient qu'à une ligne.
    const first = Math.ceil(positionFrequency((row + 1) / rows, axis) / binHz);
    const last = Math.ceil(positionFrequency(row / rows, axis) / binHz) - 1;
    const nearest = Math.round(positionFrequency((row + 0.5) / rows, axis) / binHz);
    bins[row * 2] = clampBin(last < first ? nearest : first);
    bins[row * 2 + 1] = clampBin(last < first ? nearest : last);
  }
  return bins;
}

/**
 * Intensité de chaque ligne, de 0 (sous le plancher) à 1 (au plafond) : la plus
 * forte des cases couvertes, pour qu'un partiel reste un trait net. N'alloue rien.
 * @param spectrum en décibels, comme AnalyserNode.getFloatFrequencyData.
 */
export function fillColumn(
  spectrum: ArrayLike<number>,
  bins: Int32Array,
  out: Float32Array,
  floorDb = SPECTROGRAM_FLOOR_DB,
  ceilingDb = SPECTROGRAM_CEILING_DB,
): void {
  const span = ceilingDb - floorDb;
  for (let row = 0; row < out.length; row++) {
    let loudest = -Infinity;
    for (let b = bins[row * 2]; b <= bins[row * 2 + 1]; b++) {
      loudest = Math.max(loudest, spectrum[b]);
    }
    out[row] = Math.min(1, Math.max(0, (loudest - floorDb) / span));
  }
}

/** Graduations de l'axe, en hertz. */
export const SPECTROGRAM_TICKS: readonly number[] = [100, 200, 500, 1000, 2000, 5000, 10000];

/** « 100 Hz », « 2 kHz ». */
export function formatFrequency(frequency: number): string {
  return frequency >= 1000 ? `${frequency / 1000} kHz` : `${frequency} Hz`;
}

import { describe, expect, it } from 'vitest';
import {
  SPECTROGRAM_AXIS,
  fillColumn,
  formatFrequency,
  frequencyPosition,
  positionFrequency,
  rowBins,
} from './spectrogram';

const SAMPLE_RATE = 48000;
/** Comme un AnalyserNode de 4096 points : cases de 11,7 Hz. */
const BINS = 2048;
const BIN_HZ = SAMPLE_RATE / 2 / BINS;
const ROWS = 300;

/** Spectre d'une somme de sinusoïdes, en décibels : un pic par fréquence. */
function spectrum(peaks: Record<number, number>): Float32Array {
  const db = new Float32Array(BINS).fill(-140);
  for (const [frequency, level] of Object.entries(peaks)) {
    db[Math.round(Number(frequency) / BIN_HZ)] = level;
  }
  return db;
}

function column(db: Float32Array): Float32Array {
  const out = new Float32Array(ROWS);
  fillColumn(db, rowBins(ROWS, BINS, SAMPLE_RATE), out);
  return out;
}

/** Ligne attendue pour une fréquence, à une ligne près. */
const rowOf = (frequency: number) => frequencyPosition(frequency, SPECTROGRAM_AXIS) * ROWS;

describe('spectrogramme', () => {
  it('donne la même hauteur à chaque octave', () => {
    const octave = (f: number) =>
      frequencyPosition(f, SPECTROGRAM_AXIS) - frequencyPosition(2 * f, SPECTROGRAM_AXIS);
    expect(octave(100)).toBeCloseTo(octave(1000), 10);
    expect(frequencyPosition(SPECTROGRAM_AXIS.high, SPECTROGRAM_AXIS)).toBe(0);
    expect(frequencyPosition(SPECTROGRAM_AXIS.low, SPECTROGRAM_AXIS)).toBeCloseTo(1, 10);
    expect(
      positionFrequency(frequencyPosition(440, SPECTROGRAM_AXIS), SPECTROGRAM_AXIS),
    ).toBeCloseTo(440, 6);
  });

  it('allume une seule ligne pour une sinusoïde aiguë', () => {
    const out = column(spectrum({ 1000: -25 }));
    const lit = [...out.keys()].filter((row) => out[row] > 0);
    expect(lit).toHaveLength(1);
    expect(Math.abs(lit[0] - rowOf(1000))).toBeLessThan(1.5);
    expect(out[lit[0]]).toBe(1);
  });

  it('place chaque partiel d’une note à sa hauteur', () => {
    const out = column(spectrum({ 220: -25, 440: -45, 660: -60 }));
    for (const [frequency, level] of [
      [220, 1],
      [440, 50 / 70],
      [660, 35 / 70],
    ]) {
      const row = Math.round(rowOf(frequency));
      const near = Math.max(...out.subarray(row - 2, row + 3));
      expect(near, `${frequency} Hz`).toBeCloseTo(level, 2);
    }
    // Entre deux partiels, rien.
    expect(out[Math.round(rowOf(330))]).toBe(0);
  });

  it('ne lit que des cases du spectre', () => {
    const bins = rowBins(ROWS, BINS, SAMPLE_RATE);
    expect(Math.min(...bins)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...bins)).toBeLessThan(BINS);
    for (let row = 0; row < ROWS; row++) {
      expect(bins[row * 2]).toBeLessThanOrEqual(bins[row * 2 + 1]);
    }
  });

  it('écrit les graduations', () => {
    expect(formatFrequency(200)).toBe('200 Hz');
    expect(formatFrequency(2000)).toBe('2 kHz');
  });
});

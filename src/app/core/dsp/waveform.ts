import { Partial } from '../timbre/timbre';

export const midiToFrequency = (note: number): number => 440 * Math.pow(2, (note - 69) / 12);

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** Nom de la note la plus proche, comme sur le clavier (la 440 = A4). */
export function noteName(frequency: number): string {
  const note = Math.round(69 + 12 * Math.log2(frequency / 440));
  return `${NOTE_NAMES[((note % 12) + 12) % 12]}${Math.floor(note / 12) - 1}`;
}

/** Somme des partiels sur `periods` périodes de la fondamentale. */
export function renderWaveform(
  partials: readonly Pick<Partial, 'ratio' | 'level'>[],
  samples: number,
  periods: number,
): Float32Array {
  const out = new Float32Array(samples);
  for (const { ratio, level } of partials) {
    if (level > 0) {
      const step = (2 * Math.PI * ratio * periods) / samples;
      for (let i = 0; i < samples; i++) {
        out[i] += level * Math.sin(step * i);
      }
    }
  }
  return out;
}

/**
 * Premier passage par zéro en montant, dans la première moitié du signal :
 * garde l'oscilloscope immobile. 0 s'il n'y en a pas.
 */
export function findTrigger(signal: Float32Array): number {
  for (let i = 1; i < signal.length / 2; i++) {
    if (signal[i - 1] < 0 && signal[i] >= 0) {
      return i;
    }
  }
  return 0;
}

export function peak(signal: Float32Array): number {
  let max = 0;
  for (const value of signal) {
    max = Math.max(max, Math.abs(value));
  }
  return max;
}

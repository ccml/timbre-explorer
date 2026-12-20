import { describe, expect, it } from 'vitest';
import { formatLevel, heightToLevel, levelToHeight } from './levels';
import { findTrigger, midiToFrequency, peak, renderWaveform } from './waveform';

describe('niveaux', () => {
  it('suit une échelle en décibels', () => {
    expect(levelToHeight(1)).toBe(1);
    expect(levelToHeight(0)).toBe(0);
    expect(levelToHeight(0.0316228)).toBeCloseTo(0.5, 5); // -30 dB
    expect(heightToLevel(0)).toBe(0);
    expect(heightToLevel(levelToHeight(0.2))).toBeCloseTo(0.2, 10);
  });

  it('affiche les niveaux', () => {
    expect(formatLevel(1)).toBe('0 dB');
    expect(formatLevel(0.1)).toBe('−20 dB');
    expect(formatLevel(0)).toBe('muet');
  });
});

describe('forme d’onde', () => {
  it('donne la fréquence des notes', () => {
    expect(midiToFrequency(69)).toBe(440);
    expect(midiToFrequency(60)).toBeCloseTo(261.626, 3);
  });

  it('dessine une sinusoïde pour un partiel seul', () => {
    const wave = renderWaveform([{ ratio: 1, level: 0.5 }], 400, 2);
    expect(wave[50]).toBeCloseTo(0.5, 5);
    expect(wave[150]).toBeCloseTo(-0.5, 5);
    expect(peak(wave)).toBeCloseTo(0.5, 5);
  });

  it('se cale sur un passage par zéro montant', () => {
    const signal = Float32Array.from({ length: 400 }, (_, i) => Math.cos((2 * Math.PI * i) / 100));
    expect(findTrigger(signal)).toBeGreaterThanOrEqual(75);
    expect(findTrigger(signal)).toBeLessThanOrEqual(76);
    expect(findTrigger(new Float32Array(100))).toBe(0);
  });
});

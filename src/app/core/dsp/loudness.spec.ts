import { beforeAll, describe, expect, it } from 'vitest';
import { SAMPLE_RATE, createTimbre, loadProcessor } from '../audio/additive-processor.testing';
import { PRESETS } from '../timbre/presets';
import { NO_NOISE } from '../timbre/timbre';
import { sampleRms, timbreRms } from './loudness';

beforeAll(loadProcessor);

describe('niveau moyen', () => {
  it('mesure une sinusoïde', () => {
    const sine = Float32Array.from({ length: SAMPLE_RATE }, (_, i) =>
      Math.sin((2 * Math.PI * 100 * i) / SAMPLE_RATE),
    );
    expect(sampleRms(sine, SAMPLE_RATE, 1)).toBeCloseTo(Math.SQRT1_2, 4);
  });

  it('compte le bruit', () => {
    const { timbre } = PRESETS.find((p) => p.id === 'son-pur')!;
    const noisy = {
      ...timbre,
      partials: timbre.partials.map((p) => ({ ...p, level: 0 })),
      noise: { ...NO_NOISE, attackLevel: 0.8, attackDuration: 0.2, breathLevel: 0.3 },
    };
    const synth = createTimbre(noisy);
    synth.noteOn(60, 220);
    const played = sampleRms(synth.render(2), SAMPLE_RATE, 2);
    const ratio = timbreRms(noisy, 220, 1, SAMPLE_RATE, 2) / played;
    expect(ratio).toBeGreaterThan(0.95);
    expect(ratio).toBeLessThan(1.05);
  });

  it.each(PRESETS)('prédit le niveau du processeur : $id', ({ timbre }) => {
    for (const seconds of [0.3, 2]) {
      const synth = createTimbre(timbre);
      synth.noteOn(60, 220);
      const played = sampleRms(synth.render(seconds), SAMPLE_RATE, seconds);
      const predicted = timbreRms(timbre, 220, 1, SAMPLE_RATE, seconds);
      expect(predicted / played).toBeGreaterThan(0.95);
      expect(predicted / played).toBeLessThan(1.05);
    }
  });
});

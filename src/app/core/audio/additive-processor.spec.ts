import { beforeAll, describe, expect, it } from 'vitest';
import { PRESETS } from '../timbre/presets';
import { NO_NOISE, Noise, Timbre } from '../timbre/timbre';
import {
  ORGAN,
  SAMPLE_RATE,
  create,
  createTimbre,
  loadProcessor,
} from './additive-processor.testing';
import { timbreMessage } from './timbre-message';

beforeAll(loadProcessor);

/** Amplitude du signal à une fréquence (projection sur sinus et cosinus). */
function amplitudeAt(signal: Float32Array, frequency: number): number {
  let re = 0;
  let im = 0;
  signal.forEach((value, i) => {
    const angle = (2 * Math.PI * frequency * i) / SAMPLE_RATE;
    re += value * Math.cos(angle);
    im += value * Math.sin(angle);
  });
  return (2 * Math.hypot(re, im)) / signal.length;
}

const maxAbs = (s: Float32Array) => s.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const maxStep = (s: Float32Array) =>
  s.reduce((m, v, i) => (i ? Math.max(m, Math.abs(v - s[i - 1])) : 0), 0);

/** Une seconde exactement : les fréquences entières sont orthogonales. */
const steady = (synth: ReturnType<typeof create>) => {
  synth.render(0.2);
  return synth.render(1).subarray(0, SAMPLE_RATE);
};

describe('processeur additif', () => {
  it('produit un seul partiel à 440 Hz pour un son pur', () => {
    const synth = create([{ ratio: 1, level: 1 }]);
    synth.noteOn(69, 440);
    const signal = steady(synth);
    expect(amplitudeAt(signal, 440)).toBeCloseTo(0.2, 4);
    expect(amplitudeAt(signal, 880)).toBeLessThan(1e-5);
  });

  it('respecte le rapport et le niveau de chaque partiel', () => {
    const synth = create([
      { ratio: 1, level: 1 },
      { ratio: 2.5, level: 0.25 },
    ]);
    synth.noteOn(69, 440);
    const signal = steady(synth);
    expect(amplitudeAt(signal, 1100) / amplitudeAt(signal, 440)).toBeCloseTo(0.25, 3);
  });

  it('tait les partiels au-dessus de Nyquist', () => {
    const synth = create([
      { ratio: 1, level: 0 },
      { ratio: 3, level: 1 },
    ]);
    synth.noteOn(100, 10000);
    expect(maxAbs(synth.render(0.2))).toBe(0);
  });

  it('change de niveau pendant une note, sans saut', () => {
    const synth = create([{ ratio: 1, level: 1 }]);
    synth.noteOn(69, 440);
    const before = maxStep(steady(synth));
    synth.send({ type: 'timbre', partials: [{ ratio: 1, level: 0, ...ORGAN }] });
    const change = synth.render(0.5);
    expect(maxStep(change)).toBeLessThan(before * 1.2);
    expect(maxAbs(change.subarray(SAMPLE_RATE / 4))).toBe(0);
  });

  it('change de fréquence pendant une note, sans clic', () => {
    const synth = create([{ ratio: 1, level: 1 }]);
    synth.noteOn(69, 440);
    synth.render(0.2);
    synth.send({ type: 'timbre', partials: [{ ...ORGAN, ratio: 1.5, level: 1 }] });
    const signal = synth.render(1).subarray(0, SAMPLE_RATE);
    // Pas plus raide que la pente d'une sinusoïde de 660 Hz.
    expect(maxStep(signal)).toBeLessThan(((2 * Math.PI * 660) / SAMPLE_RATE) * 0.2 * 1.02);
    expect(amplitudeAt(signal, 660)).toBeCloseTo(0.2, 3);
    expect(amplitudeAt(signal, 440)).toBeLessThan(1e-3);
  });

  it('s’éteint après le relâchement, et avec un maintien nul', () => {
    const synth = create([{ ratio: 1, level: 1 }]);
    synth.noteOn(69, 440);
    synth.render(0.1);
    synth.send({ type: 'noteOff', note: 69 });
    synth.render(0.3);
    expect(maxAbs(synth.render(0.05))).toBe(0);

    const plucked = create([{ ratio: 1, level: 1 }], { ...ORGAN, decay: 0.05, sustain: 0 });
    plucked.noteOn(69, 440);
    plucked.render(0.4);
    expect(maxAbs(plucked.render(0.05))).toBe(0);
  });

  it('éteint chaque partiel selon son propre déclin', () => {
    const synth = create([
      { ratio: 1, level: 1, decay: 4, sustain: 0 },
      { ratio: 2, level: 1, decay: 0.2, sustain: 0 },
    ]);
    synth.noteOn(69, 440);
    expect(amplitudeAt(synth.render(0.02), 880)).toBeGreaterThan(0.1);
    synth.render(0.5);
    const late = synth.render(0.1);
    expect(amplitudeAt(late, 440)).toBeGreaterThan(0.08);
    expect(amplitudeAt(late, 880)).toBeLessThan(0.001);
  });

  it('fait apparaître chaque partiel selon sa propre attaque', () => {
    const synth = create([
      { ratio: 1, level: 1 },
      { ratio: 2, level: 1, attack: 1 },
    ]);
    synth.noteOn(69, 440);
    synth.render(0.45);
    // Attaque linéaire d'une seconde : autour de 0,5 s, la moitié du niveau.
    expect(amplitudeAt(synth.render(0.1), 880)).toBeCloseTo(0.1, 2);
    synth.render(0.6);
    expect(amplitudeAt(synth.render(0.1), 880)).toBeCloseTo(0.2, 2);
  });

  it('relâche chaque partiel à son rythme', () => {
    const synth = create([
      { ratio: 1, level: 1, release: 2 },
      { ratio: 2, level: 1, release: 0.05 },
    ]);
    synth.noteOn(69, 440);
    synth.render(0.1);
    synth.send({ type: 'noteOff', note: 69 });
    synth.render(0.2);
    const tail = synth.render(0.1);
    expect(amplitudeAt(tail, 440)).toBeGreaterThan(0.08);
    expect(amplitudeAt(tail, 880)).toBeLessThan(0.001);
  });

  it('entend un partiel muet monté pendant la note', () => {
    const partials = [
      { ratio: 1, level: 1 },
      { ratio: 2, level: 0 },
    ];
    const synth = create(partials);
    synth.noteOn(69, 440);
    expect(amplitudeAt(steady(synth), 880)).toBeLessThan(1e-5);
    synth.send({ type: 'timbre', partials: partials.map((p) => ({ ...p, level: 1, ...ORGAN })) });
    expect(amplitudeAt(steady(synth), 880)).toBeCloseTo(0.2, 3);
  });

  it('coupe une seule note sans attendre son relâchement', () => {
    const synth = create([{ ratio: 1, level: 1, release: 5 }]);
    synth.noteOn(69, 440);
    synth.noteOn(1000, 1000);
    const before = maxStep(steady(synth));
    synth.send({ type: 'cut', note: 1000 });
    expect(maxStep(synth.render(0.05))).toBeLessThan(before * 1.2);
    const after = steady(synth);
    expect(amplitudeAt(after, 1000)).toBeLessThan(1e-5);
    expect(amplitudeAt(after, 440)).toBeCloseTo(0.2, 3);
  });

  it('vole une voix sans clic quand toutes sont prises', () => {
    const synth = create([{ ratio: 1, level: 1 }]);
    for (let n = 0; n < 12; n++) {
      synth.noteOn(n, 200);
    }
    const before = maxStep(steady(synth));
    synth.noteOn(50, 333);
    expect(maxStep(synth.render(0.1))).toBeLessThan(before * 1.2);
    expect(amplitudeAt(steady(synth), 333)).toBeCloseTo(0.2, 3);
  });

  it('joue tous les timbres fournis', () => {
    for (const { id, timbre } of PRESETS) {
      const synth = createTimbre(timbre);
      synth.noteOn(60, 261.63);
      const level = maxAbs(synth.render(0.5));
      expect(level, id).toBeGreaterThan(0.05);
      expect(level, id).toBeLessThan(1);
    }
  });
});

describe('bruit', () => {
  const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);
  /** Bruit seul : tous les partiels sont muets. */
  const noisy = (noise: { [K in keyof Noise]?: number }): Timbre => {
    const { timbre } = PRESETS.find((p) => p.id === 'son-pur')!;
    return {
      ...timbre,
      partials: timbre.partials.map((p) => ({ ...p, level: 0 })),
      noise: { ...NO_NOISE, ...noise },
    };
  };
  /** Puissance moyenne dans une plage de fréquences. */
  const powerAround = (signal: Float32Array, frequency: number) =>
    Array.from(
      { length: 40 },
      (_, i) => amplitudeAt(signal, frequency * (0.9 + i * 0.005)) ** 2,
    ).reduce((a, b) => a + b, 0) / 40;

  it('donne au souffle le niveau demandé, quelle que soit sa couleur', () => {
    for (const breathColor of [200, 1000, 5000]) {
      const synth = createTimbre(noisy({ breathLevel: 0.5, breathColor }));
      synth.noteOn(60, 220);
      synth.render(0.3);
      expect(rms(synth.render(2)) / 0.2, `${breathColor} Hz`).toBeCloseTo(0.5, 1);
    }
  });

  it('colore le bruit autour de la fréquence choisie', () => {
    const synth = createTimbre(noisy({ breathLevel: 1, breathColor: 1000 }));
    synth.noteOn(60, 220);
    const signal = steady(synth);
    expect(powerAround(signal, 1000)).toBeGreaterThan(5 * powerAround(signal, 100));
    expect(powerAround(signal, 1000)).toBeGreaterThan(50 * powerAround(signal, 8000));
  });

  it('limite le choc au début de la note', () => {
    const synth = createTimbre(noisy({ attackLevel: 1, attackDuration: 0.05 }));
    synth.noteOn(60, 220);
    expect(rms(synth.render(0.01))).toBeGreaterThan(0.08);
    synth.render(0.15);
    expect(maxAbs(synth.render(0.1))).toBeLessThan(1e-4);
    // Rejouée avant son relâchement, la note frappe à nouveau.
    synth.noteOn(60, 220);
    expect(rms(synth.render(0.01))).toBeGreaterThan(0.08);
  });

  it('s’éteint avec la note, et à la demande', () => {
    for (const type of ['noteOff', 'cut']) {
      const synth = createTimbre(noisy({ breathLevel: 1, attackLevel: 1, attackDuration: 0.3 }));
      synth.noteOn(60, 220);
      synth.render(0.1);
      synth.send({ type, note: 60 });
      synth.render(type === 'cut' ? 0.02 : 1);
      expect(maxAbs(synth.render(0.1)), type).toBe(0);
    }
  });

  it('s’entend quand on le monte pendant la note', () => {
    const synth = createTimbre(noisy({}));
    synth.noteOn(60, 220);
    expect(maxAbs(synth.render(0.5))).toBe(0);
    synth.send(timbreMessage(noisy({ breathLevel: 0.5 })));
    synth.render(0.1);
    expect(rms(synth.render(1)) / 0.2).toBeCloseTo(0.5, 1);
  });
});

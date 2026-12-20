import { beforeAll, describe, expect, it } from 'vitest';
import {
  SAMPLE_RATE,
  create,
  createTimbre,
  loadProcessor,
} from '../audio/additive-processor.testing';
import { PRESETS } from '../timbre/presets';
import { SIMPLE_CLARINET, SIMPLE_FLUTE } from '../timbre/timbres.testing';
import { Timbre, parseTimbre, partialEnvelope } from '../timbre/timbre';
import { NoteAnalysis, analyzeNote } from './analyze-note';
import { levelToHeight } from './levels';

beforeAll(loadProcessor);

type Success = Extract<NoteAnalysis, { ok: true }>;

const preset = (id: string) => PRESETS.find((p) => p.id === id)!.timbre;
const KNOWN = { flute: SIMPLE_FLUTE, clarinette: SIMPLE_CLARINET, orgue: preset('orgue') };

const absolute = (timbre: Timbre) =>
  timbre.partials.map(({ ratio, level, factors }) => ({
    ratio,
    level,
    ...partialEnvelope(timbre.envelope, factors),
  }));

function concat(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
}

/** Joue une note avec le moteur réel : silence, tenue, puis relâchement. */
const play = (
  partials: Parameters<typeof create>[0],
  frequency: number,
  held?: number,
  tail?: number,
) => record(create(partials), frequency, held, tail);

function record(synth: ReturnType<typeof create>, frequency: number, held = 1.5, tail = 1) {
  const silence = synth.render(0.1);
  synth.noteOn(60, frequency);
  const note = synth.render(held);
  synth.send({ type: 'noteOff', note: 60 });
  return concat(silence, note, synth.render(tail));
}

function analyze(samples: Float32Array): Success {
  const result = analyzeNote(samples, SAMPLE_RATE);
  if (!result.ok) {
    throw new Error(result.reason);
  }
  return result;
}

/** Durée retrouvée à un facteur près. */
const within = (value: number, expected: number, factor: number, label: string) => {
  expect(value, label).toBeGreaterThan(expected / factor);
  expect(value, label).toBeLessThan(expected * factor);
};

describe('analyse d’une note', () => {
  it.each(Object.entries(KNOWN))('retrouve le timbre qui a produit le son : %s', (id, source) => {
    for (const frequency of [110, 261.63, 700]) {
      const result = analyze(play(absolute(source), frequency));
      expect(result.frequency / frequency).toBeCloseTo(1, 3);
      expect(result.releaseMeasured).toBe(true);
      // Silence de 0,1 s, puis 1,5 s de note tenue.
      expect(result.start / SAMPLE_RATE).toBeCloseTo(0.1, 1);
      expect(result.held, `${frequency} Hz, durée`).toBeGreaterThan(1.4);
      expect(result.held, `${frequency} Hz, durée`).toBeLessThan(1.65);
      expect(parseTimbre({ ...source, ...result }), 'timbre enregistrable').toBeDefined();
      const loudest = Math.max(...source.partials.map((p) => p.level));
      source.partials.slice(0, 16).forEach((p, i) => {
        const expected = levelToHeight(p.level / loudest) * 60;
        if (expected > 20) {
          const found = result.partials[i];
          expect(found.ratio, `${frequency} Hz, partiel ${i + 1}`).toBe(p.ratio);
          const db = levelToHeight(found.level) * 60;
          expect(Math.abs(db - expected), `${frequency} Hz, partiel ${i + 1}`).toBeLessThan(1.5);
        }
      });
      const own = partialEnvelope(result.envelope, result.partials[0].factors);
      const wanted = partialEnvelope(source.envelope, source.partials[0].factors);
      expect(own.sustain, `${frequency} Hz`).toBeCloseTo(wanted.sustain, 1);
      within(own.release, wanted.release, 1.5, `${id} ${frequency} Hz, relâchement`);
      if (wanted.attack > 0.03) {
        within(own.attack, wanted.attack, 1.4, `${id} ${frequency} Hz, attaque`);
      }
    }
  });

  it('mesure le déclin propre à chaque partiel d’une corde pincée', () => {
    const decays = [4, 2, 1, 0.5];
    const partials = decays.map((decay, i) => ({
      ratio: i + 1,
      level: 1 / (i + 1),
      attack: 0.003,
      decay,
      sustain: 0,
      release: 0.2,
    }));
    // Fichier qui s'arrête pendant la note : pas de relâchement à mesurer.
    const result = analyze(play(partials, 196, 3, 0));
    expect(result.releaseMeasured).toBe(false);
    decays.forEach((decay, i) => {
      const own = partialEnvelope(result.envelope, result.partials[i].factors);
      within(own.decay, decay, 1.15, `partiel ${i + 1}`);
      expect(own.sustain).toBeLessThan(0.05);
      expect(result.partials[i].level).toBeCloseTo(1 / (i + 1), 1);
    });
  });

  it('suit les partiels étirés d’une corde raide', () => {
    const ratio = (k: number) => k * Math.sqrt(1 + 0.0005 * k * k);
    const partials = Array.from({ length: 16 }, (_, i) => ({
      ratio: ratio(i + 1),
      level: 1 / (i + 1),
    }));
    const result = analyze(play(partials, 110));
    const first = result.partials[0].ratio;
    for (const k of [2, 8, 16]) {
      expect(result.partials[k - 1].ratio / first / (ratio(k) / ratio(1))).toBeCloseTo(1, 2);
    }
  });

  it('ne tire pas d’étirement de partiels presque muets', () => {
    // Ocarina : un son presque pur ; à -50 dB, la fréquence d'un partiel est mal mesurée.
    const ratio = (k: number) => k * Math.sqrt(1 + 0.005 * k * k);
    const partials = [
      { ratio: 1, level: 1 },
      ...[2, 3, 4, 5, 6].map((k) => ({ ratio: ratio(k), level: 0.003 })),
    ];
    const result = analyze(play(partials, 440));
    result.partials.forEach(({ ratio }, i) => expect(ratio, `${i + 1}`).toBe(i + 1));
  });

  it('ne prend pas un tremblement pour un déclin', () => {
    // Deux anches désaccordées : 4 battements par seconde sur la fondamentale.
    const result = analyze(
      play(
        [
          { ratio: 1, level: 1 },
          { ratio: 1.01, level: 0.3 },
          { ratio: 2, level: 0.5 },
          { ratio: 3.03, level: 0.3 },
          { ratio: 4, level: 0.2 },
          { ratio: 5, level: 0.1 },
        ],
        400,
        2,
        0.5,
      ),
    );
    expect(result.partials.slice(0, 5).map((p) => p.ratio)).toEqual([1, 2, 3, 4, 5]);
    expect(result.envelope.sustain * result.partials[0].factors.sustain).toBeGreaterThan(0.8);
    expect(result.envelope.attack).toBeLessThan(0.05);
  });

  it('trouve la hauteur d’une corde très grave et très raide', () => {
    const partials = Array.from({ length: 30 }, (_, i) => ({
      ratio: (i + 1) * Math.sqrt(1 + 0.0004 * (i + 1) ** 2),
      level: i < 2 ? 0.1 : 0.4,
    }));
    const result = analyze(play(partials, 32.7));
    expect(1200 * Math.abs(Math.log2(result.frequency / 32.7))).toBeLessThan(10);
  });

  it('retrouve la hauteur quand la fondamentale manque', () => {
    const result = analyze(
      play(
        [2, 3, 4, 5].map((k) => ({ ratio: k, level: 0.5 })),
        120,
      ),
    );
    expect(result.frequency).toBeCloseTo(120, 0);
    expect(result.partials[0].level).toBeLessThan(0.01);
  });

  it('n’entend pas de bruit là où il n’y en a pas', () => {
    for (const [id, source] of Object.entries({ ...KNOWN, 'son-pur': preset('son-pur') })) {
      for (const frequency of [110, 261.63, 700]) {
        const { noise } = analyze(play(absolute(source), frequency));
        expect(noise.attackLevel, `${id} ${frequency} Hz, choc`).toBeLessThan(0.005);
        expect(noise.breathLevel, `${id} ${frequency} Hz, souffle`).toBeLessThan(0.002);
      }
    }
  });

  it('retrouve le souffle et le choc', () => {
    const noise = {
      attackLevel: 0.1,
      attackDuration: 0.05,
      attackColor: 1500,
      breathLevel: 0.02,
      breathColor: 3000,
    };
    const db = (a: number, b: number) => Math.abs(20 * Math.log10(a / b));
    for (const frequency of [220, 440, 880]) {
      const source = { ...preset('son-pur'), noise };
      const found = analyze(record(createTimbre(source), frequency)).noise;
      expect(db(found.breathLevel, 0.02), `${frequency} Hz, souffle`).toBeLessThan(3);
      within(found.breathColor, 3000, 1.3, `${frequency} Hz, couleur du souffle`);
      // Niveau et durée du choc se compensent : c'est l'énergie qui compte.
      const energy = found.attackLevel * Math.sqrt(found.attackDuration);
      expect(db(energy, 0.1 * Math.sqrt(0.05)), `${frequency} Hz, choc`).toBeLessThan(5);
      within(found.attackColor, 1500, 1.8, `${frequency} Hz, couleur du choc`);
    }
  });

  it('ne prend pas des anches désaccordées pour un souffle', () => {
    const reeds = Array.from({ length: 20 }, (_, i) => i + 1).flatMap((k) => [
      { ratio: k, level: 0.5 / k },
      { ratio: k * 1.008, level: 0.4 / k },
    ]);
    const { noise } = analyze(play(reeds.slice(0, 32), 220, 2));
    expect(noise.breathLevel).toBeLessThan(0.01);
  });

  it('ne prend pas un harmonique dominant pour la note', () => {
    // Niveaux relevés sur un hautbois : le troisième partiel écrase les autres.
    const levels = [0.2, 0.31, 1, 0.09, 0.02, 0.1];
    for (const frequency of [233, 466]) {
      const partials = levels.map((level, i) => ({ ratio: i + 1, level }));
      const result = analyze(play(partials, frequency));
      expect(result.frequency / frequency).toBeCloseTo(1, 2);
    }
  });

  it('refuse ce qui n’est pas une note', () => {
    expect(analyzeNote(new Float32Array(48000), SAMPLE_RATE)).toEqual({
      ok: false,
      reason: 'silence',
    });
    const note = play([{ ratio: 1, level: 1 }], 440);
    expect(analyzeNote(note.subarray(4800, 6000), SAMPLE_RATE)).toEqual({
      ok: false,
      reason: 'too-short',
    });
    let seed = 1;
    const noise = Float32Array.from({ length: 48000 }, () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 1073741824 - 1;
    });
    expect(analyzeNote(noise, SAMPLE_RATE)).toEqual({ ok: false, reason: 'no-pitch' });
  });
});

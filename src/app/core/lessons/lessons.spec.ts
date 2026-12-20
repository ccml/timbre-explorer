import { beforeAll, describe, expect, it } from 'vitest';
import { SAMPLE_RATE, createTimbre, loadProcessor } from '../audio/additive-processor.testing';
import { detectPitch } from '../dsp/pitch';
import { Timbre, parseTimbre } from '../timbre/timbre';
import { LESSONS } from './lessons';
import { parseRichText } from './rich-text';

const lesson = (id: string) => LESSONS.find((l) => l.id === id)!;
const sound = (id: string, soundId: string) =>
  lesson(id).sounds.find((s) => s.id === soundId)!.timbre;
const nothing = new Set<string>();

describe('étapes du parcours', () => {
  beforeAll(loadProcessor);

  const render = (timbre: Timbre, seconds = 1) => {
    const processor = createTimbre(timbre);
    processor.noteOn(60, 261.63);
    return processor.render(seconds);
  };
  const rms = (samples: Float32Array) =>
    Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);

  it('compte sept étapes aux textes valides', () => {
    expect(LESSONS).toHaveLength(7);
    expect(new Set(LESSONS.map((l) => l.id)).size).toBe(7);
    for (const { intro, task, explanation } of LESSONS) {
      for (const text of [intro, explanation]) {
        expect(() => parseRichText(text)).not.toThrow();
      }
      expect(task).not.toContain('[');
    }
  });

  it('n’utilise que des timbres valides', () => {
    for (const { start, sounds } of LESSONS) {
      for (const timbre of [start, ...sounds.map((s) => s.timbre)]) {
        expect(parseTimbre(timbre), timbre.name).toEqual(timbre);
      }
    }
  });

  it('ne donne jamais l’explication d’entrée', () => {
    for (const { id, start, isDone } of LESSONS) {
      expect(isDone(start, nothing), id).toBe(false);
    }
  });

  it('réussit l’étape quand on demande à voir, et seulement là', () => {
    for (const { id, sounds, isDone, edit } of LESSONS) {
      if (edit) {
        const solutions = sounds.filter((s) => isDone(s.timbre, nothing)).map((s) => s.label);
        expect(solutions, id).toContain('Montrez-moi');
        expect(solutions, id).not.toContain('Orgue');
        expect(solutions, id).not.toContain('Clarinette');
      } else {
        expect(isDone(sounds[0].timbre, new Set(sounds.map((s) => s.id))), id).toBe(true);
      }
    }
  });

  it('garde la note sans fondamentale, et monte d’une octave avec les pairs', () => {
    const pitch = (id: string) => detectPitch(render(sound('fantome', id)), SAMPLE_RATE)!;
    expect(pitch('complet') / 261.63).toBeCloseTo(1, 2);
    expect(pitch('sans-1') / 261.63).toBeCloseTo(1, 2);
    expect(pitch('pairs') / 261.63).toBeCloseTo(2, 2);
  });

  it('fait durer le piano tenu, pas le piano', () => {
    const fading = (id: string) => {
      const samples = render(sound('temps', id), 3);
      return rms(samples.subarray(-24000)) / rms(samples.subarray(4800, 28800));
    };
    expect(fading('piano')).toBeLessThan(0.2);
    expect(fading('tenu')).toBeGreaterThan(0.7);
  });
});

describe('textes liés au lexique', () => {
  it('sépare les mots expliqués du reste', () => {
    expect(parseRichText('Des [partiels|partiel].')).toEqual([
      { text: 'Des ' },
      { text: 'partiels', term: 'partiel' },
      { text: '.' },
    ]);
  });

  it('refuse un mot absent du lexique', () => {
    expect(() => parseRichText('[x|inconnu]')).toThrow();
  });
});

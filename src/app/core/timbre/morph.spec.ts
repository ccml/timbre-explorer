import { describe, expect, it } from 'vitest';
import { ALL_ASPECTS, morphTimbre } from './morph';
import { PRESETS } from './presets';
import { NEUTRAL_FACTORS, NO_NOISE, Partial, TIMBRE_VERSION, Timbre, sameSound } from './timbre';
import { SIMPLE_CLARINET, SIMPLE_FLUTE } from './timbres.testing';

const partial = (ratio: number, level: number, attack = 1): Partial => ({
  ratio,
  level,
  factors: { ...NEUTRAL_FACTORS, attack },
});

const timbre = (partials: Partial[], envelope: Timbre['envelope'], noise = NO_NOISE): Timbre => ({
  version: TIMBRE_VERSION,
  name: 'essai',
  partials,
  envelope,
  noise,
});

const A = timbre([partial(1, 1, 1), partial(2, 0.5), partial(3, 0.25)], {
  attack: 0.01,
  decay: 0.5,
  sustain: 0.2,
  release: 0.1,
});
const B = timbre(
  [partial(1, 0.01, 4), partial(8, 0.5), partial(9, 0.5), partial(10, 0.5), partial(11, 0.5)],
  { attack: 1, decay: 0.5, sustain: 0.8, release: 0.1 },
  { ...NO_NOISE, breathLevel: 0.1, breathColor: 400 },
);

const db = (level: number) => 20 * Math.log10(level);

describe('morphTimbre', () => {
  it('rend A au départ et B à l’arrivée, exactement', () => {
    expect(morphTimbre(A, B, 0, ALL_ASPECTS)).toBe(A);
    expect(sameSound(morphTimbre(A, B, 1, ALL_ASPECTS), B)).toBe(true);
    expect(
      sameSound(morphTimbre(SIMPLE_FLUTE, SIMPLE_CLARINET, 1, ALL_ASPECTS), SIMPLE_CLARINET),
    ).toBe(true);
  });

  it('glisse à mi-chemin pour l’oreille : décibels et proportions', () => {
    const half = morphTimbre(A, B, 0.5, ALL_ASPECTS);
    // 0 dB et −40 dB : −20 dB (tolérance 0,1 dB).
    expect(db(half.partials[0].level)).toBeCloseTo(-20, 1);
    // × 2 et × 8 : × 4.
    expect(half.partials[1].ratio).toBeCloseTo(4, 6);
    // Facteur d'attaque × 1 et × 4 : × 2.
    expect(half.partials[0].factors.attack).toBeCloseTo(2, 3);
    // Attaque de 10 ms et 1 s : 100 ms ; maintien 20 % et 80 % : 50 %.
    expect(half.envelope.attack).toBeCloseTo(0.1, 6);
    expect(half.envelope.sustain).toBeCloseTo(0.5, 6);
    // Couleur du souffle 2000 Hz et 400 Hz : moyenne géométrique.
    expect(half.noise.breathColor).toBeCloseTo(Math.sqrt(2000 * 400), 3);
  });

  it('fait apparaître les partiels que seul B possède', () => {
    const levels = [0.25, 0.5, 0.75, 1].map(
      (t) => morphTimbre(A, B, t, ALL_ASPECTS).partials[4]?.level ?? 0,
    );
    expect(morphTimbre(A, B, 0.5, ALL_ASPECTS).partials).toHaveLength(5);
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]).toBeGreaterThan(levels[i - 1]);
    }
    expect(levels[3]).toBe(0.5);
    // Et s'effacer ceux que seul A possède.
    const back = morphTimbre(B, A, 0.999, ALL_ASPECTS);
    expect(back.partials).toHaveLength(5);
    expect(db(back.partials[4].level)).toBeLessThan(-55);
    expect(morphTimbre(B, A, 1, ALL_ASPECTS).partials).toHaveLength(3);
  });

  it('laisse à A les aspects non cochés', () => {
    const levelsOnly = morphTimbre(A, B, 1, {
      ...ALL_ASPECTS,
      ratios: false,
      envelopes: false,
      noise: false,
    });
    expect(levelsOnly.partials.map((p) => p.level)).toEqual(B.partials.map((p) => p.level));
    expect(levelsOnly.partials.slice(0, 3).map((p) => p.ratio)).toEqual([1, 2, 3]);
    expect(levelsOnly.partials[0].factors).toEqual(A.partials[0].factors);
    expect(levelsOnly.envelope).toBe(A.envelope);
    expect(levelsOnly.noise).toBe(A.noise);

    const noLevels = morphTimbre(A, B, 1, { ...ALL_ASPECTS, levels: false });
    expect(noLevels.partials.map((p) => p.level)).toEqual([1, 0.5, 0.25]);
    expect(noLevels.partials.map((p) => p.ratio)).toEqual([1, 8, 9]);
    expect(noLevels.envelope).toEqual(B.envelope);
  });

  it('garde les partiels dans l’ordre, entre tous les timbres fournis', () => {
    for (const a of PRESETS) {
      for (const b of PRESETS) {
        for (const t of [0.25, 0.5, 0.75]) {
          const { partials } = morphTimbre(a.timbre, b.timbre, t, ALL_ASPECTS);
          for (let i = 1; i < partials.length; i++) {
            expect(partials[i].ratio, `${a.id} → ${b.id} à ${t}`).toBeGreaterThan(
              partials[i - 1].ratio,
            );
          }
        }
      }
    }
  });

  it('ne change rien entre un timbre et lui-même', () => {
    for (const t of [0.3, 0.7]) {
      expect(sameSound(morphTimbre(SIMPLE_FLUTE, SIMPLE_FLUTE, t, ALL_ASPECTS), SIMPLE_FLUTE)).toBe(
        true,
      );
    }
  });
});

import { describe, expect, it } from 'vitest';
import { PRESETS } from './presets';
import { MAX_RATIO, MIN_RATIO, limitRatio, parseRatio, ratioLabel, withRatio } from './ratio';
import { labelStep, labelWidth } from './ratio';
import { MAX_PARTIALS, parseTimbre, sameSound, withPartialCount } from './timbre';
import { SIMPLE_FLUTE } from './timbres.testing';

const flute = SIMPLE_FLUTE;

describe('fréquence des partiels', () => {
  it('lit les nombres à la française ou non', () => {
    expect(parseRatio('2,76')).toBe(2.76);
    expect(parseRatio(' × 2.5 ')).toBe(2.5);
    expect(parseRatio('3')).toBe(3);
    expect(parseRatio('0,5')).toBe(0.5);
  });

  it('refuse ce qui n’est pas une fréquence', () => {
    for (const text of ['', 'abc', '-2', '0', '1,2,3', '1e3', ',']) {
      expect(parseRatio(text), text).toBeUndefined();
    }
  });

  it('reste dans les bornes, sans erreurs d’arrondi', () => {
    expect(parseRatio('0,0001')).toBe(MIN_RATIO);
    expect(parseRatio('5000')).toBe(MAX_RATIO);
    let ratio = 2;
    for (let i = 0; i < 10; i++) {
      ratio = limitRatio(ratio + 0.1);
    }
    expect(ratio).toBe(3);
  });

  it('ne change que le partiel visé, et garde un timbre valide', () => {
    const edited = withRatio(flute, 2, 2.76);
    expect(edited.partials[2]).toEqual({ ...flute.partials[2], ratio: 2.76 });
    expect(edited.partials[1]).toBe(flute.partials[1]);
    expect(sameSound(edited, flute)).toBe(false);
    expect(parseTimbre(edited)).toEqual(edited);
    expect(withRatio(flute, 99, 2)).toBe(flute);
  });

  it('rend la fréquence exacte quand on annule', () => {
    const piano = PRESETS.find((p) => p.id === 'piano')!.timbre;
    const { ratio } = piano.partials[1];
    expect(sameSound(withRatio(withRatio(piano, 1, 2.5), 1, ratio), piano)).toBe(true);
  });

  it('montre qu’un nombre n’est pas entier, même avec 32 barres', () => {
    expect(ratioLabel(2.76, 8)).toBe('2,76');
    expect(ratioLabel(2.76, 32)).toBe('2,8');
    expect(ratioLabel(7, 32)).toBe('7');
  });

  it('ajoute toujours un partiel au-dessus du plus aigu', () => {
    const { timbre } = withPartialCount(withRatio(flute, 23, 2.5), 25);
    expect(timbre.partials[24].ratio).toBe(24);
    const full = withPartialCount(withRatio(flute, 23, MAX_RATIO), MAX_PARTIALS).timbre;
    expect(Math.max(...full.partials.map((p) => p.ratio))).toBeLessThan(80);
    expect(parseTimbre(full)).toEqual(full);
  });
});

describe('labelStep', () => {
  it('montre tous les nombres quand ils tiennent', () => {
    expect(labelStep([7, 7, 7], 20)).toBe(1);
  });

  it('en saute un sur deux, puis sur quatre, quand ils se chevaucheraient', () => {
    // 32 nombres de 20 px sous des barres de 14 px : 20 + 4 > 14, mais pas > 28.
    expect(labelStep(Array(32).fill(20), 14)).toBe(2);
    expect(labelStep(Array(32).fill(40), 14)).toBe(4);
  });

  it('estime la largeur d’après le nombre de caractères', () => {
    expect(labelWidth('10,4', 10)).toBeCloseTo(24.8, 6);
  });
});

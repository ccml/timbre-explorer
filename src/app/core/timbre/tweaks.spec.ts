import { describe, expect, it } from 'vitest';
import { PRESETS } from './presets';
import { Timbre, parseTimbre } from './timbre';
import { TWEAKS } from './tweaks';

const preset = (id: string) => PRESETS.find((p) => p.id === id)!.timbre;
const apply = (id: string, timbre: Timbre, times = 1): Timbre => {
  const tweak = TWEAKS.find((t) => t.id === id)!;
  return Array.from({ length: times }).reduce<Timbre>((t) => tweak.apply(t), timbre);
};
const energy = ({ partials }: Timbre) => partials.reduce((sum, p) => sum + p.level ** 2, 0);
/** Part de l'énergie portée par les partiels retenus. */
const share = (timbre: Timbre, keep: (ratio: number) => boolean) =>
  timbre.partials.filter((p) => keep(p.ratio)).reduce((sum, p) => sum + p.level ** 2, 0) /
  energy(timbre);
/** Centre de gravité du spectre, en multiple de la note. */
const brightness = ({ partials }: Timbre) =>
  partials.reduce((sum, p) => sum + p.ratio * p.level, 0) /
  partials.reduce((sum, p) => sum + p.level, 0);

describe('« Rendre le son plus… »', () => {
  it('éclaircit ou adoucit tous les timbres, sans monter le volume', () => {
    for (const { id, timbre } of PRESETS) {
      const bright = apply('bright', timbre);
      expect(brightness(bright), id).toBeGreaterThan(brightness(timbre));
      expect(energy(bright), id).toBeLessThan(energy(timbre) * 1.01);
      // Sons purs ou presque : pas d'aigus à baisser, ils sont déjà doux.
      if (!['son-pur', 'ocarina'].includes(id)) {
        expect(brightness(apply('soft', timbre)), id).toBeLessThan(brightness(timbre));
      }
    }
  });

  it('creuse : la part des pairs diminue', () => {
    const even = (ratio: number) => Math.round(ratio) % 2 === 0;
    for (const id of ['flute', 'violon', 'saxophone', 'orgue']) {
      const timbre = preset(id);
      expect(share(apply('hollow', timbre), even), id).toBeLessThan(0.5 * share(timbre, even));
    }
    expect(apply('hollow', preset('son-pur')).partials[2].level).toBeGreaterThan(0.1);
  });

  it('suit la place des partiels sur une corde raide', () => {
    // Le 20e partiel du piano sonne à × 20,9 : il est pair, pas impair.
    const piano = preset('piano');
    const hollow = apply('hollow', piano);
    const change = (i: number) => hollow.partials[i].level / piano.partials[i].level;
    expect(change(19)).toBeLessThan(0.6 * change(20));
  });

  it('rend nasillard : les partiels 3 à 7 ressortent', () => {
    const band = (ratio: number) => ratio > 2.5 && ratio < 7.5;
    for (const id of ['flute', 'violon', 'piano', 'son-pur']) {
      const timbre = preset(id);
      expect(share(apply('nasal', timbre), band), id).toBeGreaterThan(share(timbre, band));
    }
  });

  it('rend percussif un son tenu', () => {
    const { envelope, noise } = apply('percussive', preset('saxophone'));
    const before = preset('saxophone');
    expect(envelope.attack).toBeLessThan(before.envelope.attack);
    expect(envelope.decay).toBeLessThanOrEqual(1);
    expect(envelope.sustain).toBeLessThan(0.5);
    expect(noise.attackLevel).toBeGreaterThan(before.noise.attackLevel);
  });

  it('ajoute un souffle, jamais un grondement', () => {
    const { noise } = apply('breathy', preset('piano'));
    expect(noise.breathLevel).toBeGreaterThanOrEqual(0.03);
    expect(noise.breathColor).toBeGreaterThanOrEqual(1500);
  });

  it('s’arrête à une limite, avec un timbre encore valable et audible', () => {
    for (const { id, timbre } of PRESETS) {
      for (const tweak of TWEAKS) {
        const limit = apply(tweak.id, timbre, 60);
        const name = `${id} ${tweak.id}`;
        expect(tweak.apply(limit), name).toBe(limit);
        expect(parseTimbre(limit), name).toEqual(limit);
        // Un partiel seul, au maximum, a une énergie de 1.
        expect(energy(limit), name).toBeGreaterThan(Math.min(0.95, 0.3 * energy(timbre)));
      }
    }
  });

  it('laisse un timbre muet tel quel', () => {
    const flute = preset('flute');
    const mute = { ...flute, partials: flute.partials.map((p) => ({ ...p, level: 0 })) };
    for (const id of ['bright', 'soft', 'hollow', 'nasal']) {
      expect(apply(id, mute), id).toBe(mute);
    }
  });
});

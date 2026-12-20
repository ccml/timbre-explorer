import { describe, expect, it } from 'vitest';
import { Timbre, parseTimbre } from '../timbre/timbre';
import { CHALLENGE_LEVELS, alignedTarget, createChallenge, evaluate } from './challenge';

/** Suite pseudo-aléatoire reproductible. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}

const change = (timbre: Timbre, edit: (level: number, i: number) => number): Timbre => ({
  ...timbre,
  partials: timbre.partials.map((p, i) => ({ ...p, level: edit(p.level, i) })),
});
const db = (value: number) => 10 ** (value / 20);

describe('défi « Retrouve le timbre »', () => {
  const draws = CHALLENGE_LEVELS.flatMap((level) =>
    Array.from({ length: 60 }, (_, i) => ({
      level,
      ...createChallenge(level, seeded(1000 + 77 * i)),
    })),
  );

  it('tire des timbres valides, de la taille du niveau', () => {
    for (const { level, target, start } of draws) {
      expect(parseTimbre(target)).toEqual(target);
      expect(parseTimbre(start)).toEqual(start);
      expect(target.partials).toHaveLength(level.partials);
    }
  });

  it('part loin du compte, et donne 100 à la bonne recette', () => {
    for (const { target, start, level } of draws) {
      const name = `${level.id} ${target.name}`;
      expect(evaluate(target, target), name).toEqual({ score: 100, furthest: undefined });
      expect(evaluate(start, target).score, name).toBeLessThan(60);
    }
    const mean = draws.reduce((sum, d) => sum + evaluate(d.start, d.target).score, 0);
    expect(mean / draws.length).toBeLessThan(25);
  });

  it('ne juge pas le volume', () => {
    for (const { target } of draws) {
      expect(
        evaluate(
          change(target, (v) => v * 0.5),
          target,
        ).score,
      ).toBe(100);
    }
  });

  it('note selon l’écart', () => {
    for (const { target } of draws) {
      const off = (gap: number) =>
        evaluate(
          change(target, (v, i) => v * db(i % 2 ? gap : -gap) * 0.3),
          target,
        ).score;
      expect(off(2)).toBeGreaterThanOrEqual(80);
      expect(off(8)).toBeLessThan(off(2));
    }
  });

  it('désigne le partiel fautif, dans le bon sens', () => {
    const { target } = createChallenge(CHALLENGE_LEVELS[1], seeded(5));
    const flat = change(target, () => 0.3);
    expect(
      evaluate(
        change(flat, (v, i) => (i === 3 ? v * db(10) : v)),
        flat,
      ).furthest,
    ).toEqual({
      partial: 4,
      tooLoud: true,
    });
    expect(
      evaluate(
        change(flat, (v, i) => (i === 1 ? 0 : v)),
        flat,
      ).furthest,
    ).toEqual({
      partial: 2,
      tooLoud: false,
    });
  });

  it('donne zéro à une version muette', () => {
    const { target } = createChallenge(CHALLENGE_LEVELS[0], seeded(3));
    const mute = change(target, () => 0);
    expect(evaluate(mute, target).score).toBe(0);
    expect(alignedTarget(mute, target).every((p) => Number.isFinite(p.level))).toBe(true);
  });

  it('superpose la bonne recette exactement, même jouée moins fort', () => {
    const { target } = createChallenge(CHALLENGE_LEVELS[2], seeded(9));
    const quiet = change(target, (v) => v * 0.5);
    alignedTarget(quiet, target).forEach((p, i) =>
      expect(p.level).toBeCloseTo(quiet.partials[i].level, 10),
    );
  });

  it('ne propose pas deux fois de suite le même instrument', () => {
    const level = CHALLENGE_LEVELS[3];
    for (let seed = 1; seed < 60; seed++) {
      expect(createChallenge(level, seeded(seed * 991), 'Flûte').target.name).not.toBe('Flûte');
    }
  });
});

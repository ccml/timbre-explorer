import { describe, expect, it } from 'vitest';
import { PARTIAL_PARAMS } from './partial-params';
import { PRESETS } from './presets';
import {
  ENVELOPE_PARAMS,
  MAX_PARTIALS,
  MAX_TIME_FACTOR,
  NEUTRAL_FACTORS,
  NOISE_PARAMS,
  NO_NOISE,
  fromPosition,
  parseTimbre,
  partialEnvelope,
  sameSound,
  toPosition,
  withEnvelope,
  withNoise,
  withPartial,
  withPartialCount,
} from './timbre';

const flute = PRESETS[0].timbre;

describe('modèle de timbre', () => {
  it('modifie un seul partiel, sans toucher à l’original', () => {
    const edited = withPartial(flute, 2, { ...flute.partials[2], level: 0.5 });
    expect(edited.partials[2].level).toBe(0.5);
    expect(edited.partials[1]).toEqual(flute.partials[1]);
    expect(sameSound(flute, edited)).toBe(false);
    expect(sameSound(flute, withPartial(edited, 2, flute.partials[2]))).toBe(true);
  });

  it('voit un changement de facteur', () => {
    const factors = { ...flute.partials[0].factors, decay: 2 };
    expect(sameSound(flute, withPartial(flute, 0, { ...flute.partials[0], factors }))).toBe(false);
  });

  it('applique les facteurs à l’enveloppe globale', () => {
    const envelope = { attack: 0.1, decay: 2, sustain: 0.8, release: 1 };
    expect(partialEnvelope(envelope, NEUTRAL_FACTORS)).toEqual(envelope);
    const own = partialEnvelope(envelope, { attack: 2, decay: 0.25, sustain: 0.5, release: 3 });
    expect(own).toEqual({ attack: 0.2, decay: 0.5, sustain: 0.4, release: 3 });
    const short = partialEnvelope(
      { ...envelope, attack: 0.002 },
      { ...NEUTRAL_FACTORS, attack: 0.125 },
    );
    expect(short.attack).toBe(0.002);
  });

  it('voit un changement de bruit, et le borne', () => {
    const [level] = NOISE_PARAMS;
    const edited = withNoise(flute, level, 3);
    expect(edited.noise).toEqual({ ...flute.noise, attackLevel: 1 });
    expect(sameSound(flute, edited)).toBe(false);
  });

  it('borne l’enveloppe', () => {
    const attack = ENVELOPE_PARAMS[0];
    expect(withEnvelope(flute, attack, 0).envelope.attack).toBe(attack.min);
  });

  it('convertit position et valeur dans les deux sens', () => {
    for (const param of [...ENVELOPE_PARAMS, ...NOISE_PARAMS]) {
      for (const position of [0, 0.3, 1]) {
        expect(toPosition(param, fromPosition(param, position))).toBeCloseTo(position, 10);
      }
    }
  });
});

describe('nombre de partiels', () => {
  const preset = (id: string) => PRESETS.find((p) => p.id === id)!.timbre;

  it('retire les derniers, et les rend tels quels', () => {
    const less = withPartialCount(flute, 3);
    expect(less.timbre.partials).toEqual(flute.partials.slice(0, 3));
    expect(sameSound(flute, less.timbre)).toBe(false);
    const back = withPartialCount(less.timbre, flute.partials.length, less.spare);
    expect(back.timbre).toEqual(flute);
    expect(back.spare).toEqual([]);
  });

  it('ajoute des partiels muets qui prolongent la série', () => {
    const { timbre } = withPartialCount(flute, 26);
    expect(timbre.partials[25]).toEqual({ ratio: 26, level: 0, factors: NEUTRAL_FACTORS });
    expect(parseTimbre(timbre)).toEqual(timbre);
  });

  it('garde l’étirement d’une corde raide', () => {
    const ratio = (k: number) => k * Math.sqrt((1 + 0.001 * k * k) / 1.001);
    const partials = Array.from({ length: 10 }, (_, i) => ({
      ...flute.partials[0],
      ratio: ratio(i + 1),
    }));
    const { timbre } = withPartialCount({ ...flute, partials }, 14);
    expect(timbre.partials[13].ratio).toBeCloseTo(ratio(14), 2);
  });

  it('ajoute au-dessus des partiels d’une cloche ou d’une lame', () => {
    for (const [id, expected] of [
      ['cloche', 9],
      ['vibraphone', 11],
      ['xylophone', 7],
      ['marimba', 11],
      ['glockenspiel', 9],
      ['kalimba', 18],
      ['cloches-tubulaires', 8],
    ] as const) {
      const source = preset(id);
      const { timbre } = withPartialCount(source, source.partials.length + 1);
      expect(timbre.partials.at(-1)!.ratio, id).toBe(expected);
    }
  });

  it('reste entre 1 et 32', () => {
    expect(withPartialCount(flute, 0).timbre.partials).toHaveLength(1);
    const full = withPartialCount(flute, 100).timbre;
    expect(full.partials).toHaveLength(MAX_PARTIALS);
    expect(parseTimbre(full)).toEqual(full);
  });
});

describe('réglages par partiel', () => {
  const partial = { ratio: 2, level: 0.1, factors: NEUTRAL_FACTORS };

  it('relit la position écrite', () => {
    for (const param of PARTIAL_PARAMS) {
      for (const position of [0.25, 0.5, 1]) {
        const read = param.position(param.withPosition(partial, position));
        expect(read, param.id).toBeCloseTo(position, 3);
      }
    }
  });

  it('donne × 1 au milieu, × 8 en haut, 1/8 en bas', () => {
    const decay = PARTIAL_PARAMS.find((p) => p.id === 'decay')!;
    expect(decay.position(partial)).toBe(0.5);
    expect(decay.withPosition(partial, 0.5).factors.decay).toBe(1);
    expect(decay.withPosition(partial, 5).factors.decay).toBe(MAX_TIME_FACTOR);
    expect(decay.withPosition(partial, -1).factors.decay).toBe(1 / MAX_TIME_FACTOR);
  });
});

describe('parseTimbre', () => {
  it('relit chaque timbre fourni après un passage en JSON', () => {
    for (const { timbre } of PRESETS) {
      expect(parseTimbre(JSON.parse(JSON.stringify(timbre)))).toEqual(timbre);
    }
  });

  it('range tous les timbres fournis, sans doublon', () => {
    expect(PRESETS).toHaveLength(32);
    expect(PRESETS.every(Boolean)).toBe(true);
    expect(new Set(PRESETS.map(({ id }) => id)).size).toBe(PRESETS.length);
  });

  it('convertit un timbre enregistré en version 1', () => {
    const old = {
      ...flute,
      version: 1,
      partials: flute.partials.map(({ ratio, level }) => ({ ratio, level })),
    };
    const migrated = parseTimbre(old)!;
    expect(migrated.version).toBe(3);
    expect(migrated.noise).toEqual(NO_NOISE);
    expect(migrated.partials[3]).toEqual({
      ratio: 4,
      level: flute.partials[3].level,
      factors: NEUTRAL_FACTORS,
    });
  });

  it('convertit un timbre enregistré en version 2, sans lui ajouter de bruit', () => {
    const { noise: _, ...old } = flute;
    expect(parseTimbre({ ...old, version: 2 })).toEqual({ ...flute, noise: NO_NOISE });
  });

  it('refuse les données invalides', () => {
    expect(parseTimbre({ ...flute, noise: { ...flute.noise, breathColor: 5 } })).toBeUndefined();
    expect(parseTimbre(null)).toBeUndefined();
    expect(parseTimbre({ ...flute, version: 99 })).toBeUndefined();
    expect(parseTimbre({ ...flute, partials: [] })).toBeUndefined();
    expect(parseTimbre({ ...flute, partials: [{ ratio: 1, level: NaN }] })).toBeUndefined();
    const factors = { ...NEUTRAL_FACTORS, decay: 100 };
    expect(parseTimbre({ ...flute, partials: [{ ratio: 1, level: 1, factors }] })).toBeUndefined();
    expect(parseTimbre({ ...flute, envelope: { attack: 1 } })).toBeUndefined();
  });
});

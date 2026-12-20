import { PARTIAL_PARAMS } from './partial-params';
import {
  ENVELOPE_PARAMS,
  Envelope,
  NOISE_PARAMS,
  Noise,
  Param,
  Partial,
  Timbre,
  fromPosition,
  toPosition,
} from './timbre';

/**
 * Morphing : passage progressif d'un timbre A à un timbre B. Chaque réglage glisse
 * sur l'échelle de son curseur (décibels, durées en proportions), comme l'oreille
 * l'entend : à mi-course, on est à mi-chemin pour l'oreille, pas pour le calcul.
 */

/** Aspects du son qui glissent vers B ; les autres restent ceux de A. */
export interface MorphAspects {
  /** Niveau de chaque partiel, et leur nombre. */
  readonly levels: boolean;
  /** Fréquence de chaque partiel. */
  readonly ratios: boolean;
  /** Enveloppe globale et facteurs de chaque partiel. */
  readonly envelopes: boolean;
  readonly noise: boolean;
}

export const ALL_ASPECTS: MorphAspects = {
  levels: true,
  ratios: true,
  envelopes: true,
  noise: true,
};

export const MORPH_ASPECTS: readonly {
  readonly key: keyof MorphAspects;
  readonly label: string;
}[] = [
  { key: 'levels', label: 'Niveaux' },
  { key: 'ratios', label: 'Fréquences' },
  { key: 'envelopes', label: 'Enveloppes' },
  { key: 'noise', label: 'Bruit' },
];

/** Glisse de a (t = 0) à b (t = 1) sur l'échelle donnée ; les bouts sont exacts. */
function glide(
  a: number,
  b: number,
  t: number,
  position: (v: number) => number,
  value: (p: number) => number,
): number {
  if (t <= 0 || a === b) {
    return a;
  }
  if (t >= 1) {
    return b;
  }
  return value(position(a) + (position(b) - position(a)) * t);
}

const glideParam = (param: Param<string>, a: number, b: number, t: number): number =>
  glide(
    a,
    b,
    t,
    (v) => toPosition(param, v),
    (p) => fromPosition(param, p),
  );

/** Les fréquences glissent en proportions : à mi-course, × 2 et × 8 donnent × 4. */
const glideRatio = (a: number, b: number, t: number): number => glide(a, b, t, Math.log, Math.exp);

/**
 * Prolonge une série de partiels jusqu'à `count`, avec des partiels muets. Leurs
 * fréquences continuent la série par les proportions de l'autre timbre : les deux
 * restent dans l'ordre, et leur mélange aussi.
 */
function extend(partials: readonly Partial[], other: readonly Partial[], count: number): Partial[] {
  const result = [...partials];
  const last = partials.length - 1;
  for (let i = partials.length; i < count; i++) {
    const model = other[i];
    result.push({
      ratio: (partials[last].ratio * model.ratio) / other[last].ratio,
      level: 0,
      factors: model.factors,
    });
  }
  return result;
}

function morphPartial(a: Partial, b: Partial, t: number, aspects: MorphAspects): Partial {
  let partial: Partial = {
    ...a,
    ratio: aspects.ratios ? glideRatio(a.ratio, b.ratio, t) : a.ratio,
  };
  for (const param of PARTIAL_PARAMS) {
    if (!(param.id === 'level' ? aspects.levels : aspects.envelopes)) {
      continue;
    }
    const from = param.position(a);
    const to = param.position(b);
    if (t >= 1) {
      partial = copyParam(partial, b, param.id);
    } else if (from !== to) {
      // Les barres sont déjà à l'échelle de l'oreille : leurs positions glissent droit.
      partial = param.withPosition(partial, from + (to - from) * t);
    }
  }
  return partial;
}

/** Recopie exactement un réglage de b : une position ne refait pas toujours la même valeur. */
function copyParam(
  partial: Partial,
  b: Partial,
  id: (typeof PARTIAL_PARAMS)[number]['id'],
): Partial {
  return id === 'level'
    ? { ...partial, level: b.level }
    : { ...partial, factors: { ...partial.factors, [id]: b.factors[id] } };
}

/** Timbre à la position t (0 = A, 1 = B) du morphing, pour les aspects choisis. */
export function morphTimbre(a: Timbre, b: Timbre, t: number, aspects: MorphAspects): Timbre {
  if (t <= 0) {
    return a;
  }
  // Les partiels en trop d'un côté y sont muets : ils apparaissent ou s'effacent.
  const count = !aspects.levels
    ? a.partials.length
    : t >= 1
      ? b.partials.length
      : Math.max(a.partials.length, b.partials.length);
  const fromA = extend(a.partials, b.partials, count);
  const fromB = extend(b.partials, a.partials, count);
  const partials = fromA.slice(0, count).map((p, i) => morphPartial(p, fromB[i], t, aspects));

  let envelope: Envelope = a.envelope;
  if (aspects.envelopes) {
    envelope = { ...a.envelope };
    for (const param of ENVELOPE_PARAMS) {
      envelope = {
        ...envelope,
        [param.key]: glideParam(param, a.envelope[param.key], b.envelope[param.key], t),
      };
    }
  }
  let noise: Noise = a.noise;
  if (aspects.noise) {
    for (const param of NOISE_PARAMS) {
      noise = {
        ...noise,
        [param.key]: glideParam(param, a.noise[param.key], b.noise[param.key], t),
      };
    }
  }
  return { ...a, partials, envelope, noise };
}

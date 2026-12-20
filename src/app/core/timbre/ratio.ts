import { Partial, Timbre, clamp, withPartial } from './timbre';

/** Fréquence d'un partiel, en multiple de la note. */
export const MIN_RATIO = 0.1;
export const MAX_RATIO = 64;

const FULL = new Intl.NumberFormat('fr', { maximumFractionDigits: 3, useGrouping: false });
const SHORT = new Intl.NumberFormat('fr', { maximumFractionDigits: 1, useGrouping: false });
const PRECISE = new Intl.NumberFormat('fr', { maximumFractionDigits: 2, useGrouping: false });
/** Au-delà, les décimales se chevaucheraient sous les barres. */
const MAX_PRECISE_LABELS = 12;

export const formatRatio = (ratio: number): string => FULL.format(ratio);

/** Nombre affiché sous une barre, raccourci quand elles sont nombreuses. */
export const ratioLabel = (ratio: number, count: number): string =>
  (count > MAX_PRECISE_LABELS ? SHORT : PRECISE).format(ratio);

/** Lit « 2,5 », « 2.5 » ou « ×2,5 » ; undefined si ce n'est pas une fréquence. */
export function parseRatio(text: string): number | undefined {
  const cleaned = text.replace(/[×x\s]/gi, '').replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(cleaned)) {
    return undefined;
  }
  const value = Number(cleaned);
  return value > 0 ? limitRatio(value) : undefined;
}

/** Borne et arrondit : 0,1 ajouté dix fois doit donner 1 tout rond. */
export const limitRatio = (value: number): number =>
  Math.round(clamp(value, MIN_RATIO, MAX_RATIO) * 1000) / 1000;

/** Sans arrondi : annuler une saisie doit rendre la fréquence exacte (× 2,0007 au piano). */
export function withRatio(timbre: Timbre, index: number, ratio: number): Timbre {
  const partial: Partial | undefined = timbre.partials[index];
  return partial
    ? withPartial(timbre, index, { ...partial, ratio: clamp(ratio, MIN_RATIO, MAX_RATIO) })
    : timbre;
}

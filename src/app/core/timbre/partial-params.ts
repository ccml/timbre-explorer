import { FLOOR_DB, formatLevel, heightToLevel, levelToHeight } from '../dsp/levels';
import { EnvelopeFactors, MAX_TIME_FACTOR, Partial, clamp } from './timbre';

/** Réglage propre à chaque partiel, affiché et modifié sous forme de barres. */
export interface PartialParam {
  readonly id: 'level' | keyof EnvelopeFactors;
  readonly label: string;
  readonly hint: string;
  /** Position d'où partent les barres : 0 = bas, 0,5 = milieu (×1). */
  readonly origin: 0 | 0.5;
  /** Nombre d'intervalles du quadrillage. */
  readonly divisions: number;
  /** Pas du clavier (flèches, puis Page ↑/↓), en position. */
  readonly step: number;
  readonly pageStep: number;
  /** Position de la barre, 0..1. */
  position(partial: Partial): number;
  withPosition(partial: Partial, position: number): Partial;
  text(partial: Partial): string;
}

const FACTOR = new Intl.NumberFormat('fr', { maximumSignificantDigits: 2 });
const OCTAVES = 2 * Math.log2(MAX_TIME_FACTOR);

function timeParam(
  id: 'attack' | 'decay' | 'release',
  label: string,
  effect: string,
): PartialParam {
  return {
    id,
    label,
    hint: `${effect} Au milieu (× 1), le partiel suit l’enveloppe globale ; chaque trait double ou divise la durée par deux.`,
    origin: 0.5,
    divisions: OCTAVES,
    step: 1 / (4 * OCTAVES),
    pageStep: 1 / OCTAVES,
    position: ({ factors }) => 0.5 + Math.log2(factors[id]) / OCTAVES,
    withPosition: (partial, position) => {
      const factor = Math.pow(2, (clamp(position, 0, 1) - 0.5) * OCTAVES);
      // Arrondi : revenir au milieu doit redonner exactement × 1.
      return withFactor(partial, id, Math.round(factor * 1e4) / 1e4);
    },
    text: ({ factors }) => `× ${FACTOR.format(factors[id])}`,
  };
}

const withFactor = (partial: Partial, key: keyof EnvelopeFactors, value: number): Partial => ({
  ...partial,
  factors: { ...partial.factors, [key]: value },
});

const DB_STEP = 1 / -FLOOR_DB;

export const PARTIAL_PARAMS: readonly PartialParam[] = [
  {
    id: 'level',
    label: 'Niveau',
    hint: 'Force de chaque partiel. Un trait tous les 20 dB.',
    origin: 0,
    divisions: -FLOOR_DB / 20,
    step: DB_STEP,
    pageStep: 6 * DB_STEP,
    position: ({ level }) => levelToHeight(level),
    // Sous un demi-décibel du plancher, le partiel est franchement muet.
    withPosition: (partial, position) => ({
      ...partial,
      level: position < DB_STEP / 2 ? 0 : heightToLevel(position),
    }),
    text: ({ level }) => formatLevel(level),
  },
  timeParam('attack', 'Attaque', 'Temps que met le partiel à apparaître.'),
  timeParam('decay', 'Déclin', 'Temps que met le partiel à faiblir pendant la note.'),
  {
    id: 'sustain',
    label: 'Maintien',
    hint: 'Part du maintien global que garde le partiel. Un trait tous les 25 %.',
    origin: 0,
    divisions: 4,
    step: 0.01,
    pageStep: 0.1,
    position: ({ factors }) => factors.sustain,
    withPosition: (partial, position) =>
      withFactor(partial, 'sustain', Math.round(clamp(position, 0, 1) * 100) / 100),
    text: ({ factors }) => `${Math.round(factors.sustain * 100)} %`,
  },
  timeParam('release', 'Relâchement', 'Temps que met le partiel à s’éteindre après la note.'),
];

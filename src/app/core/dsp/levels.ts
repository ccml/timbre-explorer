/** Bas de l'échelle des barres : en dessous, le partiel est muet. */
export const FLOOR_DB = -60;

/** Amplitude linéaire -> hauteur de barre 0..1 (échelle en décibels). */
export function levelToHeight(level: number): number {
  if (level <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, 1 - (20 * Math.log10(level)) / FLOOR_DB));
}

/** Hauteur de barre 0..1 -> amplitude linéaire. */
export function heightToLevel(height: number): number {
  return height <= 0 ? 0 : Math.pow(10, ((1 - Math.min(1, height)) * FLOOR_DB) / 20);
}

export function formatLevel(level: number): string {
  if (levelToHeight(level) === 0) {
    return 'muet';
  }
  const db = Math.round(20 * Math.log10(level));
  return `${db === 0 ? 0 : `−${Math.abs(db)}`} dB`;
}

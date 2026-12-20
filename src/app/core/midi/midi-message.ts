/** Messages MIDI utiles ici : notes, pédale et arrêts d'urgence. */
export type MidiMessage =
  | { readonly type: 'noteOn'; readonly note: number; readonly velocity: number }
  | { readonly type: 'noteOff'; readonly note: number }
  | { readonly type: 'controlChange'; readonly controller: number; readonly value: number };

export const CC = { SUSTAIN: 64, ALL_SOUND_OFF: 120, ALL_NOTES_OFF: 123 } as const;

/** Décode un message brut, quel que soit son canal ; undefined pour tout le reste. */
export function parseMidiMessage(
  data: ArrayLike<number> | null | undefined,
): MidiMessage | undefined {
  if (!data || data.length < 3) {
    return undefined;
  }
  const first = data[1] & 0x7f;
  const second = data[2] & 0x7f;
  switch (data[0] & 0xf0) {
    case 0x90:
      // Beaucoup de claviers relâchent une note par un Note On de force nulle.
      return second === 0
        ? { type: 'noteOff', note: first }
        : { type: 'noteOn', note: first, velocity: second / 127 };
    case 0x80:
      return { type: 'noteOff', note: first };
    case 0xb0:
      return { type: 'controlChange', controller: first, value: second };
    default:
      return undefined;
  }
}

import { describe, expect, it } from 'vitest';
import { parseMidiMessage } from './midi-message';

describe('parseMidiMessage', () => {
  it('décode les notes, sur tous les canaux', () => {
    expect(parseMidiMessage([0x90, 60, 127])).toEqual({ type: 'noteOn', note: 60, velocity: 1 });
    expect(parseMidiMessage([0x9f, 60, 127])).toEqual({ type: 'noteOn', note: 60, velocity: 1 });
    expect(parseMidiMessage([0x83, 64, 12])).toEqual({ type: 'noteOff', note: 64 });
  });

  it('prend une force nulle pour un relâchement', () => {
    expect(parseMidiMessage([0x90, 64, 0])).toEqual({ type: 'noteOff', note: 64 });
  });

  it('décode la pédale', () => {
    expect(parseMidiMessage([0xb0, 64, 127])).toEqual({
      type: 'controlChange',
      controller: 64,
      value: 127,
    });
  });

  it('ignore les messages système, inutiles ou incomplets', () => {
    for (const data of [[0xf8], [0xfe], [0xc0, 5], [0xe0, 0, 64], [0x90, 60], [], null]) {
      expect(parseMidiMessage(data)).toBeUndefined();
    }
  });
});

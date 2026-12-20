import { describe, expect, it } from 'vitest';
import { noteName } from '../dsp/waveform';
import { NEUTRAL_FACTORS, NO_NOISE, parseTimbre } from '../timbre/timbre';
import {
  FAILURE_MESSAGES,
  microphoneError,
  nameFromFile,
  recordingName,
  toMono,
  toTimbre,
} from './imported-timbre';

describe('import d’un son', () => {
  it('nomme le timbre d’après le fichier', () => {
    expect(nameFromFile('Flûte la3.wav')).toBe('Flûte la3');
    expect(nameFromFile('.wav')).toBe('Son importé');
    expect(nameFromFile(`${'a'.repeat(80)}.mp3`)).toHaveLength(40);
  });

  it('nomme un enregistrement d’après l’heure', () => {
    expect(recordingName(new Date(2026, 11, 20, 21, 5))).toBe('Micro 21 h 05');
    expect(recordingName(new Date(2026, 11, 20, 9, 30))).toBe('Micro 9 h 30');
  });

  it('ne parle pas de fichier pour un enregistrement', () => {
    for (const text of Object.values(FAILURE_MESSAGES.microphone)) {
      expect(text).not.toMatch(/fichier/);
    }
  });

  it('explique pourquoi le micro ne s’ouvre pas', () => {
    expect(microphoneError('NotAllowedError', false)).toMatch(/refusé/);
    expect(microphoneError('NotAllowedError', true)).toMatch(/serveur/);
    expect(microphoneError('NotFoundError', false)).toMatch(/Aucun micro/);
    expect(microphoneError(undefined, false)).toMatch(/pas pu être ouvert/);
  });

  it('nomme la note la plus proche', () => {
    expect(noteName(440)).toBe('A4');
    expect(noteName(259)).toBe('C4');
  });

  it('mélange les voies', () => {
    const mono = toMono([Float32Array.of(1, 0), Float32Array.of(0, -1)]);
    expect([...mono]).toEqual([0.5, -0.5]);
  });

  it('produit un timbre que le stockage accepte', () => {
    const timbre = toTimbre('Essai', {
      ok: true,
      frequency: 220,
      partials: [{ ratio: 1, level: 1, factors: NEUTRAL_FACTORS }],
      envelope: { attack: 0.01, decay: 1, sustain: 0, release: 0.2 },
      noise: { ...NO_NOISE, breathLevel: 0.02 },
      releaseMeasured: true,
      start: 0,
      end: 48000,
      held: 1,
    });
    expect(parseTimbre(timbre)).toEqual(timbre);
  });
});

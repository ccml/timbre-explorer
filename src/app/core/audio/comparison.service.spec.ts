import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImportedSound } from '../storage/draft-repository';
import { TimbreStore } from '../storage/timbre-store.service';
import { PRESETS } from '../timbre/presets';
import { Timbre } from '../timbre/timbre';
import { AudioEngine } from './audio-engine.service';
import { ComparisonService } from './comparison.service';

const SOUND: ImportedSound = {
  samples: new Float32Array(48000).fill(0.5),
  sampleRate: 48000,
  frequency: 220,
  held: 1,
};

describe('ComparisonService', () => {
  const original = signal<ImportedSound | undefined>(SOUND);
  const origin = signal<Timbre>(PRESETS[0].timbre);
  let log: string[];
  let levels: number[];

  const create = () => {
    const engine = {
      sampleRate: 48000,
      frequency: () => 330,
      whenReady: async () => true,
      playFrequency: (_id: number, frequency: number) => log.push(`version ${frequency}`),
      noteOff: () => log.push('relâche'),
      cut: () => log.push('éteint'),
      playReference: (timbre: Timbre, frequency: number, velocity: number) => {
        log.push(`départ ${timbre.name} ${frequency}`);
        levels.push(velocity);
        return {
          release: () => log.push('départ relâché'),
          cut: () => log.push('départ éteint'),
        };
      },
      playSample: (_s: Float32Array, _r: number, f: number, level: number, seconds: number) => {
        log.push(`original ${f} ${seconds}s`);
        levels.push(level);
        let end: () => void = () => undefined;
        const ended = new Promise<void>((resolve) => (end = resolve));
        const timer = setTimeout(end, seconds * 1000);
        const stop = () => {
          clearTimeout(timer);
          log.push('coupe');
          end();
        };
        return { ended, stop };
      },
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AudioEngine, useValue: engine },
        { provide: TimbreStore, useValue: { original, origin, timbre: signal(PRESETS[0].timbre) } },
      ],
    });
    const service = TestBed.inject(ComparisonService);
    TestBed.tick();
    return service;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    original.set(SOUND);
    origin.set(PRESETS[0].timbre);
    log = [];
    levels = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('joue le son d’origine puis la version, à la même hauteur', async () => {
    const service = create();
    service.toggle('both');
    await vi.advanceTimersByTimeAsync(500);
    expect(service.playing()).toBe('original');
    await vi.advanceTimersByTimeAsync(1000);
    expect(service.playing()).toBe('version');
    await vi.advanceTimersByTimeAsync(3000);
    expect(log).toEqual(['original 220 1s', 'version 220', 'relâche', 'éteint']);
    expect(service.mode()).toBeUndefined();
    expect(levels[0]).toBeGreaterThan(0);
    expect(levels[0]).toBeLessThan(1);
  });

  it('s’arrête au second clic, sans enchaîner', async () => {
    const service = create();
    service.toggle('both');
    await vi.advanceTimersByTimeAsync(200);
    service.toggle('both');
    await vi.advanceTimersByTimeAsync(5000);
    expect(log).toEqual(['original 220 1s', 'coupe']);
    expect(service.playing()).toBeUndefined();
  });

  it('passe directement d’un son à l’autre', async () => {
    const service = create();
    service.toggle('version');
    await vi.advanceTimersByTimeAsync(200);
    service.toggle('original');
    await vi.advanceTimersByTimeAsync(200);
    expect(service.playing()).toBe('original');
    expect(log).toEqual(['version 220', 'éteint', 'original 220 1s']);
  });

  it('écourte les longues notes', async () => {
    original.set({ ...SOUND, held: 10 });
    create().toggle('original');
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toEqual(['original 220 4s']);
  });

  it('joue le timbre de départ quand il n’y a pas d’enregistrement', async () => {
    original.set(undefined);
    const service = create();
    service.toggle('both');
    await vi.advanceTimersByTimeAsync(10000);
    expect(log).toEqual([
      'départ Flûte 330',
      'départ relâché',
      'départ éteint',
      'version 330',
      'relâche',
      'éteint',
    ]);
    // Timbre non modifié : les deux notes ont exactement la même force.
    expect(levels[0]).toBeCloseTo(0.8, 10);
    expect(service.mode()).toBeUndefined();
  });

  it('s’arrête quand on choisit un autre timbre fourni', async () => {
    original.set(undefined);
    const service = create();
    service.toggle('original');
    await vi.advanceTimersByTimeAsync(200);
    origin.set(PRESETS[1].timbre);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(service.mode()).toBeUndefined();
    expect(log).toEqual(['départ Flûte 330', 'départ éteint']);
  });

  it('s’arrête quand on quitte le timbre importé', async () => {
    const service = create();
    service.toggle('original');
    await vi.advanceTimersByTimeAsync(200);
    original.set(undefined);
    TestBed.tick();
    expect(service.mode()).toBeUndefined();
    expect(log).toEqual(['original 220 1s', 'coupe']);
  });
});

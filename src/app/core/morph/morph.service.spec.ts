import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../audio/audio-engine.service';
import { ComparisonService } from '../audio/comparison.service';
import { HELD, NotePlayer } from '../audio/note-player.service';
import { TimbreStore } from '../storage/timbre-store.service';
import { TweakService } from '../storage/tweak.service';
import { PRESETS } from '../timbre/presets';
import { Timbre, sameSound } from '../timbre/timbre';
import { MIX, MorphService, SWEEP_SECONDS } from './morph.service';

describe('MorphService', () => {
  let played: Timbre[];
  let service: MorphService;
  let store: TimbreStore;

  beforeEach(() => {
    vi.useFakeTimers();
    played = [];
    const engine = {
      sampleRate: 48000,
      whenReady: async () => true,
      playReference: (timbre: Timbre) => {
        played.push(timbre);
        return { release: () => undefined, cut: () => undefined };
      },
      playFrequency: () => undefined,
      cut: () => undefined,
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AudioEngine, useValue: engine },
        { provide: ComparisonService, useValue: { stop: () => undefined } },
      ],
    });
    service = TestBed.inject(MorphService);
    store = TestBed.inject(TimbreStore);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  const target = (id: string) => PRESETS.find((p) => p.id === id)!.timbre;

  it('part de votre timbre vers un autre, sans rien enregistrer', () => {
    const mine = store.timbre();
    service.open();
    expect(service.target().id).not.toBe(store.presetId());
    expect(store.timbre()).toBe(mine);
    service.setTarget('hautbois');
    service.setPosition(1);
    expect(sameSound(store.timbre(), target('hautbois'))).toBe(true);
    service.close();
    expect(store.timbre()).toBe(mine);
    expect(store.modified()).toBe(false);
  });

  it('garde le mélange, et « Annuler » rend le timbre d’avant', () => {
    const mine = store.timbre();
    const tweaker = TestBed.inject(TweakService);
    service.open();
    service.setTarget('hautbois');
    service.setPosition(0.4);
    const mixed = store.timbre();
    service.keep();
    expect(service.active()).toBe(false);
    expect(store.timbre()).toBe(mixed);
    expect(tweaker.message()).toContain('40 %');
    tweaker.undo();
    expect(store.timbre()).toBe(mine);
  });

  it('ne garde rien au départ du curseur', () => {
    const tweaker = TestBed.inject(TweakService);
    service.open();
    service.keep();
    expect(store.modified()).toBe(false);
    expect(tweaker.canUndo()).toBe(false);
  });

  it('laisse les aspects décochés à votre timbre', () => {
    const mine = store.timbre();
    service.open();
    service.setTarget('hautbois');
    service.toggleAspect('envelopes');
    service.setPosition(1);
    expect(store.timbre().envelope).toBe(mine.envelope);
    expect(store.timbre().partials.map((p) => p.level)).toEqual(
      target('hautbois').partials.map((p) => p.level),
    );
  });

  it('fait entendre le mélange au même niveau que les deux timbres', async () => {
    service.open();
    service.setPosition(0.5);
    service.listen('mix');
    await vi.advanceTimersByTimeAsync(100);
    expect(TestBed.inject(NotePlayer).playing()).toBe(MIX);
    expect(played).toEqual([store.timbre()]);
  });

  it('balaie de A à B en tenant la note, puis s’arrête', async () => {
    const player = TestBed.inject(NotePlayer);
    service.open();
    service.toggleSweep();
    expect(player.playing()).toBe(HELD);
    await vi.advanceTimersByTimeAsync((SWEEP_SECONDS * 1000) / 2);
    expect(service.position()).toBeGreaterThan(0.4);
    expect(service.position()).toBeLessThan(0.6);
    await vi.advanceTimersByTimeAsync((SWEEP_SECONDS * 1000) / 2 + 100);
    expect(service.position()).toBe(1);
    expect(service.sweeping()).toBe(false);
    expect(player.playing()).toBeUndefined();
  });
});

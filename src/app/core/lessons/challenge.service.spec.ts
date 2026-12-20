import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../audio/audio-engine.service';
import { ComparisonService } from '../audio/comparison.service';
import { NotePlayer } from '../audio/note-player.service';
import { TimbreStore } from '../storage/timbre-store.service';
import { Timbre } from '../timbre/timbre';
import { ChallengeService, HINT_COST, MYSTERY, VERSION } from './challenge.service';

describe('ChallengeService', () => {
  let played: Timbre[];
  let service: ChallengeService;
  let store: TimbreStore;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    played = [];
    const engine = {
      sampleRate: 48000,
      whenReady: async () => true,
      playReference: (timbre: Timbre) => {
        played.push(timbre);
        return { release: () => undefined, cut: () => undefined };
      },
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AudioEngine, useValue: engine },
        { provide: ComparisonService, useValue: { stop: () => undefined } },
      ],
    });
    service = TestBed.inject(ChallengeService);
    store = TestBed.inject(TimbreStore);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it('joue le mystère puis la version, sans dévoiler la recette', async () => {
    const { playing } = TestBed.inject(NotePlayer);
    service.start();
    const start = store.timbre();
    service.listen('both');
    await vi.advanceTimersByTimeAsync(500);
    expect(playing()).toBe(MYSTERY);
    expect(store.timbre()).toBe(start);
    await vi.advanceTimersByTimeAsync(2200);
    expect(playing()).toBe(VERSION);
    await vi.advanceTimersByTimeAsync(5000);
    expect(playing()).toBeUndefined();
    expect(played).toHaveLength(2);
    expect(played[1]).toBe(start);
  });

  it('retire les indices du score, et garde le meilleur', async () => {
    service.start();
    service.askHint();
    expect(service.hint()).toHaveProperty('partial');
    service.listen('mystery');
    await vi.advanceTimersByTimeAsync(100);
    store.replaceTimbre(played[0]);
    service.askHint();
    expect(service.hint()).toBe('close');
    expect(service.hints()).toBe(1);
    service.submit();
    expect(service.result()?.score).toBe(100 - HINT_COST);
    service.start();
    service.submit();
    expect(service.best()).toEqual({ 3: 100 - HINT_COST });
    expect(JSON.parse(localStorage.getItem('timbreexplorer.challenge')!)).toEqual(service.best());
  });

  it('rend le timbre de l’utilisateur en sortant', () => {
    const mine = store.timbre();
    service.start(service.levels[3]);
    expect(store.timbre()).not.toBe(mine);
    service.quit();
    expect(store.timbre()).toBe(mine);
    expect(service.active()).toBe(false);
  });
});

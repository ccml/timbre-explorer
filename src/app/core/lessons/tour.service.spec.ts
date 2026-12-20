import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../audio/audio-engine.service';
import { ComparisonService } from '../audio/comparison.service';
import { timbreRms } from '../dsp/loudness';
import { TimbreStore } from '../storage/timbre-store.service';
import { PARTIAL_PARAMS } from '../timbre/partial-params';
import { Timbre } from '../timbre/timbre';
import { LESSONS } from './lessons';
import { TourService } from './tour.service';

describe('TourService', () => {
  let log: string[];
  let levels: number[];
  let tour: TourService;
  let store: TimbreStore;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    log = [];
    levels = [];
    const engine = {
      sampleRate: 48000,
      whenReady: async () => true,
      playFrequency: () => log.push('tient'),
      cut: () => log.push('lâche'),
      playReference: (timbre: Timbre, frequency: number, velocity: number) => {
        log.push(timbre.name);
        levels.push(timbreRms(timbre, frequency, velocity, 48000, 2));
        return { release: () => undefined, cut: () => log.push('éteint') };
      },
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AudioEngine, useValue: engine },
        { provide: ComparisonService, useValue: { stop: () => undefined } },
      ],
    });
    tour = TestBed.inject(TourService);
    store = TestBed.inject(TimbreStore);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it('rend le timbre de l’utilisateur intact', () => {
    store.loadPreset('saxophone');
    store.setPartialParam(PARTIAL_PARAMS[0], 2, 0.3);
    const mine = store.timbre();
    tour.start();
    expect(store.timbre()).toBe(LESSONS[0].start);
    tour.goTo(1);
    store.setPartialParam(PARTIAL_PARAMS[0], 1, 1);
    expect(store.timbre().partials[1].level).toBe(1);
    tour.quit();
    expect(store.timbre()).toBe(mine);
    expect(store.presetId()).toBe('saxophone');
  });

  it('explique après l’écoute des trois instruments, joués au même niveau', async () => {
    tour.start();
    for (const sound of LESSONS[0].sounds) {
      TestBed.tick();
      expect(tour.done()).toBe(false);
      tour.listen(sound);
      await vi.advanceTimersByTimeAsync(5000);
    }
    TestBed.tick();
    expect(tour.done()).toBe(true);
    expect(tour.playing()).toBeUndefined();
    expect(levels).toHaveLength(3);
    for (const level of levels) {
      expect(level).toBeCloseTo(levels[0], 6);
    }
  });

  it('joue tous les sons du parcours au même niveau', async () => {
    for (const [index, { sounds }] of LESSONS.entries()) {
      tour.goTo(index);
      for (const sound of sounds) {
        tour.listen(sound);
        await vi.advanceTimersByTimeAsync(5000);
        expect(levels.at(-1), sound.timbre.name).toBeCloseTo(0.06, 6);
      }
    }
  });

  it('explique dès que le réglage est fait, et ne le retire plus', () => {
    tour.goTo(3);
    tour.toggleHeld();
    store.setPartialParam(PARTIAL_PARAMS[0], 0, 0);
    TestBed.tick();
    expect(tour.done()).toBe(true);
    store.setPartialParam(PARTIAL_PARAMS[0], 0, 1);
    TestBed.tick();
    expect(tour.done()).toBe(true);
    expect(log).toEqual(['tient']);
  });

  it('coupe le son en changeant d’étape', async () => {
    tour.goTo(1);
    tour.toggleHeld();
    tour.goTo(0);
    tour.listen(LESSONS[0].sounds[0]);
    await vi.advanceTimersByTimeAsync(100);
    tour.goTo(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toEqual(['tient', 'lâche', 'Flûte', 'éteint']);
    expect(tour.playing()).toBeUndefined();
  });

  it('reprend où on l’avait quitté, et au début une fois terminé', () => {
    tour.goTo(4);
    tour.quit();
    expect(tour.lesson()).toBeUndefined();
    tour.start();
    expect(tour.index()).toBe(4);
    tour.goTo(6);
    tour.finish();
    tour.start();
    expect(tour.index()).toBe(0);
  });
});

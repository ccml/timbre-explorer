import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { PARTIAL_PARAMS } from '../timbre/partial-params';
import { TWEAKS } from '../timbre/tweaks';
import { TimbreStore } from './timbre-store.service';
import { TweakService } from './tweak.service';

describe('TweakService', () => {
  const [bright, soft] = TWEAKS;
  let store: TimbreStore;
  let service: TweakService;

  beforeEach(() => {
    store = TestBed.inject(TimbreStore);
    service = TestBed.inject(TweakService);
  });

  it('explique, puis annule pas à pas', () => {
    const start = store.timbre();
    service.apply(bright);
    const once = store.timbre();
    service.apply(soft);
    expect(service.message()).toBe(soft.explanation);
    service.undo();
    expect(store.timbre()).toBe(once);
    expect(service.message()).toBe(bright.explanation);
    service.undo();
    expect(store.timbre()).toBe(start);
    expect(service.message()).toBe('');
    expect(service.canUndo()).toBe(false);
  });

  it('se tait dès que l’utilisateur modifie le timbre lui-même', () => {
    service.apply(bright);
    store.setPartialParam(PARTIAL_PARAMS[0], 0, 0.5);
    const mine = store.timbre();
    expect(service.message()).toBe('');
    service.undo();
    expect(store.timbre()).toBe(mine);
  });

  it('le dit quand la limite est atteinte', () => {
    store.loadPreset('son-pur');
    const start = store.timbre();
    service.apply(soft);
    expect(store.timbre()).toBe(start);
    expect(service.message()).toContain('plus loin');
    expect(service.canUndo()).toBe(false);
  });
});

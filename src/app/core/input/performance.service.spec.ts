import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { AudioEngine } from '../audio/audio-engine.service';
import { PerformanceService } from './performance.service';

describe('PerformanceService', () => {
  let log: string[];
  let service: PerformanceService;

  beforeEach(() => {
    log = [];
    const engine = {
      noteOn: (note: number) => log.push(`+${note}`),
      noteOff: (note: number) => log.push(`-${note}`),
      panic: () => log.push('coupe'),
    };
    TestBed.configureTestingModule({ providers: [{ provide: AudioEngine, useValue: engine }] });
    service = TestBed.inject(PerformanceService);
  });

  it('garde une note tenue par deux sources jusqu’au dernier relâchement', () => {
    service.noteOn(60, 1, 'pointer');
    service.noteOn(60, 1, 'midi:a');
    service.noteOff(60, 'pointer');
    expect(log).toEqual(['+60', '+60']);
    service.noteOff(60, 'midi:a');
    expect(log.at(-1)).toBe('-60');
  });

  it('n’applique la pédale qu’à son clavier', () => {
    service.setPedal(true, 'midi:a');
    service.noteOn(60, 1, 'pointer');
    service.noteOff(60, 'pointer');
    expect(log).toEqual(['+60', '-60']);
  });

  it('ne coupe pas une note rejouée et encore tenue quand la pédale se lève', () => {
    service.setPedal(true, 'midi:a');
    service.noteOn(60, 1, 'midi:a');
    service.noteOff(60, 'midi:a');
    service.noteOn(60, 1, 'midi:a');
    service.setPedal(false, 'midi:a');
    expect(log).toEqual(['+60', '+60']);
    service.noteOff(60, 'midi:a');
    expect(log.at(-1)).toBe('-60');
  });

  it('« Couper le son » oublie les notes, mais pas la pédale encore enfoncée', () => {
    service.setPedal(true, 'midi:a');
    service.noteOn(60, 1, 'midi:a');
    service.noteOff(60, 'midi:a');
    service.panic();
    expect(service.activeNotes().size).toBe(0);
    service.noteOn(62, 1, 'midi:a');
    service.noteOff(62, 'midi:a');
    expect(service.activeNotes().has(62)).toBe(true);
    service.setPedal(false, 'midi:a');
    expect(log).toEqual(['+60', 'coupe', '+62', '-62']);
  });
});

import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../audio/audio-engine.service';
import { PerformanceService } from '../input/performance.service';
import { MidiInputService } from './midi-input.service';

interface FakeInput {
  id: string;
  name: string;
  state: string;
  onmidimessage?: (event: { data: number[] }) => void;
}

describe('MidiInputService', () => {
  let log: string[];
  let inputs: Map<string, FakeInput>;
  let access: { inputs: Map<string, FakeInput>; onstatechange?: () => void };
  let permission: string;
  let activation: { hasBeenActive: boolean };
  let request: () => Promise<unknown>;

  const create = (midi = true) => {
    vi.stubGlobal('navigator', {
      ...(midi ? { requestMIDIAccess: () => request() } : {}),
      permissions: { query: async () => ({ state: permission }) },
      userActivation: activation,
    });
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AudioEngine,
          useValue: {
            whenReady: async () => true,
            noteOn: (note: number, velocity: number) =>
              log.push(`joue ${note} ${velocity.toFixed(2)}`),
            noteOff: (note: number) => log.push(`relâche ${note}`),
          },
        },
      ],
    });
    return TestBed.inject(MidiInputService);
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  const play = (...data: number[]) => inputs.get('a')!.onmidimessage!({ data });

  beforeEach(() => {
    log = [];
    inputs = new Map([['a', { id: 'a', name: 'Clavier A', state: 'connected' }]]);
    access = { inputs };
    permission = 'prompt';
    activation = { hasBeenActive: true };
    request = async () => access;
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
  });

  it('attend un clic, puis joue selon la force de frappe', async () => {
    const service = create();
    await settle();
    expect(service.status()).toBe('idle');
    await service.connect();
    expect(service.status()).toBe('ready');
    expect(service.inputs()).toEqual([{ id: 'a', name: 'Clavier A' }]);
    play(0x90, 60, 127);
    play(0x90, 64, 32);
    play(0x80, 60, 0);
    play(0x90, 64, 0);
    expect(log).toEqual(['joue 60 1.00', 'joue 64 0.25', 'relâche 60', 'relâche 64']);
  });

  it('se reconnecte seul si l’accès est déjà accordé', async () => {
    permission = 'granted';
    const service = create();
    await settle();
    expect(service.status()).toBe('ready');
  });

  it('demande un clic si une note arrive avant tout geste', async () => {
    permission = 'granted';
    activation.hasBeenActive = false;
    const service = create();
    await settle();
    play(0x90, 60, 100);
    expect(service.needsGesture()).toBe(true);
    expect(log).toEqual([]);
    activation.hasBeenActive = true;
    play(0x90, 62, 127);
    expect(service.needsGesture()).toBe(false);
    expect(log).toEqual(['joue 62 1.00']);
  });

  it('tient les notes tant que la pédale est enfoncée', async () => {
    await create().connect();
    play(0xb0, 64, 127);
    play(0x90, 60, 127);
    play(0x80, 60, 0);
    expect(log).toEqual(['joue 60 1.00']);
    play(0xb0, 64, 0);
    expect(log).toEqual(['joue 60 1.00', 'relâche 60']);
  });

  it('relâche les notes d’un clavier débranché, et prend celui qu’on branche', async () => {
    const service = create();
    await service.connect();
    play(0x90, 60, 127);
    inputs.get('a')!.state = 'disconnected';
    inputs.set('b', { id: 'b', name: '', state: 'connected' });
    access.onstatechange!();
    expect(log).toEqual(['joue 60 1.00', 'relâche 60']);
    expect(service.inputs()).toEqual([{ id: 'b', name: 'clavier sans nom' }]);
    expect(TestBed.inject(PerformanceService).activeNotes().size).toBe(0);
  });

  it('signale un refus, et permet de réessayer', async () => {
    const working = request;
    request = () => Promise.reject(new Error('refusé'));
    const service = create();
    await service.connect();
    expect(service.status()).toBe('denied');
    request = working;
    await service.connect();
    expect(service.status()).toBe('ready');
  });

  it('le dit quand le navigateur ne gère pas le MIDI', () => {
    expect(create(false).status()).toBe('unsupported');
  });
});

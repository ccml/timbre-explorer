import { Injectable, inject, signal } from '@angular/core';
import { AudioEngine } from '../audio/audio-engine.service';
import { NoteSource, PerformanceService } from '../input/performance.service';
import { CC, MidiMessage, parseMidiMessage } from './midi-message';

export type MidiStatus = 'idle' | 'pending' | 'ready' | 'denied' | 'unsupported';

const sourceOf = (inputId: string): NoteSource => `midi:${inputId}`;

/**
 * Claviers MIDI (Web MIDI) : tous ceux qui sont branchés jouent, et on peut en
 * brancher ou en débrancher à tout moment.
 */
@Injectable({ providedIn: 'root' })
export class MidiInputService {
  private readonly performance = inject(PerformanceService);
  private readonly engine = inject(AudioEngine);
  private access?: MIDIAccess;

  private readonly _status = signal<MidiStatus>(
    'requestMIDIAccess' in navigator ? 'idle' : 'unsupported',
  );
  readonly status = this._status.asReadonly();
  private readonly _inputs = signal<readonly { readonly id: string; readonly name: string }[]>([]);
  /** Claviers branchés. */
  readonly inputs = this._inputs.asReadonly();
  private readonly _needsGesture = signal(false);
  /** Une note est arrivée avant tout clic : le navigateur interdit encore le son. */
  readonly needsGesture = this._needsGesture.asReadonly();

  constructor() {
    void this.reconnect();
  }

  /** Demande l'accès au MIDI. À appeler sur un clic, qui autorise aussi le son. */
  async connect(): Promise<void> {
    const sound = this.engine.whenReady();
    await Promise.all([this.open(), sound]);
  }

  /** Accès déjà accordé lors d'une visite précédente : pas besoin de redemander. */
  private async reconnect(): Promise<void> {
    if (this._status() === 'unsupported') {
      return;
    }
    try {
      const { state } = await navigator.permissions.query({ name: 'midi' as PermissionName });
      if (state === 'granted') {
        await this.open();
      }
    } catch {
      /* permission non interrogeable : le bouton reste là */
    }
  }

  private async open(): Promise<void> {
    if (['unsupported', 'pending', 'ready'].includes(this._status())) {
      return;
    }
    this._status.set('pending');
    try {
      this.access = await navigator.requestMIDIAccess();
      this.access.onstatechange = () => this.refresh();
      this._status.set('ready');
      this.refresh();
    } catch {
      this._status.set('denied');
    }
  }

  private refresh(): void {
    const connected = [...(this.access?.inputs.values() ?? [])].filter(
      (input) => input.state === 'connected',
    );
    for (const input of connected) {
      input.onmidimessage = ({ data }) => {
        const message = parseMidiMessage(data);
        if (message) {
          this.handle(message, sourceOf(input.id));
        }
      };
    }
    // Un clavier débranché n'enverra jamais ses relâchements.
    for (const { id } of this._inputs()) {
      if (!connected.some((input) => input.id === id)) {
        this.performance.releaseSource(sourceOf(id));
      }
    }
    this._inputs.set(connected.map(({ id, name }) => ({ id, name: name || 'clavier sans nom' })));
  }

  private handle(message: MidiMessage, source: NoteSource): void {
    switch (message.type) {
      case 'noteOn': {
        // Une touche MIDI ne compte pas comme un geste dans la page.
        const blocked = navigator.userActivation?.hasBeenActive === false;
        this._needsGesture.set(blocked);
        if (!blocked) {
          this.performance.noteOn(message.note, message.velocity, source);
        }
        break;
      }
      case 'noteOff':
        this.performance.noteOff(message.note, source);
        break;
      case 'controlChange':
        if (message.controller === CC.SUSTAIN) {
          this.performance.setPedal(message.value >= 64, source);
        } else if (
          message.controller === CC.ALL_NOTES_OFF ||
          message.controller === CC.ALL_SOUND_OFF
        ) {
          this.performance.releaseSource(source);
        }
        break;
    }
  }
}

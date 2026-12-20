import { Injectable, inject, signal } from '@angular/core';
import { AudioEngine } from '../audio/audio-engine.service';

/** Une note tenue par plusieurs sources ne s'arrête qu'au dernier relâchement. */
export type NoteSource = 'computer' | 'pointer' | `midi:${string}`;

/** Agrège les sources de notes et pilote le moteur audio. */
@Injectable({ providedIn: 'root' })
export class PerformanceService {
  private readonly engine = inject(AudioEngine);
  private readonly holders = new Map<number, Set<NoteSource>>();
  /** Notes relâchées mais tenues par la pédale, pour chaque source dont la pédale est enfoncée. */
  private readonly pedals = new Map<NoteSource, Set<number>>();
  private readonly _activeNotes = signal<ReadonlySet<number>>(new Set());
  readonly activeNotes = this._activeNotes.asReadonly();

  noteOn(note: number, velocity: number, source: NoteSource): void {
    this.pedals.get(source)?.delete(note);
    const sources = this.holders.get(note) ?? new Set<NoteSource>();
    sources.add(source);
    this.holders.set(note, sources);
    this.engine.noteOn(note, velocity);
    this.publish();
  }

  noteOff(note: number, source: NoteSource): void {
    const sources = this.holders.get(note);
    const sustained = this.pedals.get(source);
    if (sustained && sources?.has(source)) {
      sustained.add(note);
      return;
    }
    if (!sources?.delete(source)) {
      return;
    }
    if (sources.size === 0) {
      this.holders.delete(note);
      this.engine.noteOff(note);
    }
    this.publish();
  }

  /** Pédale forte : les notes relâchées durent jusqu'à ce qu'on la lève. */
  setPedal(down: boolean, source: NoteSource): void {
    const sustained = this.pedals.get(source);
    if (down) {
      if (!sustained) {
        this.pedals.set(source, new Set());
      }
      return;
    }
    this.pedals.delete(source);
    for (const note of sustained ?? []) {
      this.noteOff(note, source);
    }
  }

  /** Relâche toutes les notes d'une source, pédale comprise. */
  releaseSource(source: NoteSource): void {
    this.setPedal(false, source);
    for (const note of [...this.holders.keys()]) {
      this.noteOff(note, source);
    }
  }

  /** Coupe tout, y compris les longs relâchements. */
  panic(): void {
    this.holders.clear();
    for (const sustained of this.pedals.values()) {
      sustained.clear();
    }
    this.engine.panic();
    this.publish();
  }

  private publish(): void {
    this._activeNotes.set(new Set(this.holders.keys()));
  }
}

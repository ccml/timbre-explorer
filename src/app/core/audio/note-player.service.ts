import { Injectable, inject, signal } from '@angular/core';
import { timbreRms } from '../dsp/loudness';
import { midiToFrequency } from '../dsp/waveform';
import { Timbre } from '../timbre/timbre';
import { AudioEngine } from './audio-engine.service';
import { releaseSeconds, wait } from './playback';

/** Do du milieu du clavier : tous les sons du parcours et du défi sont à cette hauteur. */
export const GUIDED_NOTE = 60;
const FREQUENCY = midiToFrequency(GUIDED_NOTE);
/** Hors du clavier MIDI, et distinct de la comparaison. */
const HELD_ID = 1001;
const HELD_VELOCITY = 0.8;
const SECONDS = 2;
const PAUSE = 0.3;
/**
 * Même niveau moyen pour tous les sons, sinon le plus fort semble meilleur.
 * Assez bas pour que ceux qui s'éteignent (piano, cloche) l'atteignent aussi.
 */
const TARGET_RMS = 0.06;
/** Un son très bref n'est pas renforcé au-delà. */
const MAX_VELOCITY = 2;

/** Écoute en cours quand on tient la note de l'utilisateur. */
export const HELD = 'held';

export interface PlayItem {
  readonly id: string;
  readonly timbre: Timbre;
}

/** Joue des timbres dans les mêmes conditions : même note, même durée, même niveau. */
@Injectable({ providedIn: 'root' })
export class NotePlayer {
  private readonly engine = inject(AudioEngine);
  private readonly _playing = signal<string | undefined>(undefined);
  /** Identifiant du son que l'on entend, ou HELD. */
  readonly playing = this._playing.asReadonly();
  private cancel?: () => void;

  /**
   * Joue les sons l'un après l'autre ; relancer celui que l'on entend l'arrête.
   * @returns vrai si le premier s'est fait entendre, même interrompu.
   */
  async toggle(...items: readonly PlayItem[]): Promise<boolean> {
    const same = items.length === 1 && this._playing() === items[0].id;
    this.stop();
    if (same) {
      return false;
    }
    const abort = new AbortController();
    const { signal: aborted } = abort;
    this.cancel = () => abort.abort();
    this._playing.set(items[0].id);
    const ready = await this.engine.whenReady();
    const heard = ready && !aborted.aborted;
    if (ready) {
      for (const [i, { id, timbre }] of items.entries()) {
        if (i > 0) {
          await wait(PAUSE, aborted);
        }
        if (aborted.aborted) {
          break;
        }
        this._playing.set(id);
        await this.play(timbre, aborted);
      }
    }
    if (!aborted.aborted) {
      this.stop();
    }
    return heard;
  }

  /** Tient le timbre en cours : les réglages s'entendent aussitôt. */
  toggleHeld(): void {
    const same = this._playing() === HELD;
    this.stop();
    if (!same) {
      this.engine.playFrequency(HELD_ID, FREQUENCY, HELD_VELOCITY);
      this._playing.set(HELD);
      this.cancel = () => this.engine.cut(HELD_ID);
    }
  }

  stop(): void {
    this.cancel?.();
    this.cancel = undefined;
    this._playing.set(undefined);
  }

  private async play(timbre: Timbre, aborted: AbortSignal): Promise<void> {
    const rms = timbreRms(timbre, FREQUENCY, 1, this.engine.sampleRate, SECONDS);
    const velocity = rms > 0 ? Math.min(MAX_VELOCITY, TARGET_RMS / rms) : 1;
    const note = this.engine.playReference(timbre, FREQUENCY, velocity);
    await wait(SECONDS, aborted);
    if (!aborted.aborted) {
      note.release();
      await wait(releaseSeconds(timbre), aborted);
    }
    note.cut();
  }
}

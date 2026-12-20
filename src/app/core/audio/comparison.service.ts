import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { sampleRms, timbreRms } from '../dsp/loudness';
import { ImportedSound } from '../storage/draft-repository';
import { TimbreStore } from '../storage/timbre-store.service';
import { Timbre } from '../timbre/timbre';
import { AudioEngine } from './audio-engine.service';
import { releaseSeconds, wait } from './playback';

export type ComparisonMode = 'original' | 'version' | 'both';

/** Hors du clavier MIDI : ne se confond avec aucune note jouée. */
const NOTE_ID = 1000;
const VELOCITY = 0.8;
/** Au-delà, on a oublié le premier son en écoutant le second. */
const MAX_SECONDS = 4;
/** Durée de note quand aucun enregistrement n'en impose une. */
const TIMBRE_SECONDS = 2;
const PAUSE = 0.3;
/** Niveau de repli quand la version éditée est muette. */
const DEFAULT_RMS = 0.05;

/**
 * Joue l'original et la version éditée dans les mêmes conditions : même hauteur,
 * même durée, même niveau moyen (sinon le plus fort semble meilleur). L'original
 * est l'enregistrement importé s'il existe, sinon le timbre de départ.
 */
@Injectable({ providedIn: 'root' })
export class ComparisonService {
  private readonly engine = inject(AudioEngine);
  private readonly store = inject(TimbreStore);

  private readonly _mode = signal<ComparisonMode | undefined>(undefined);
  /** Écoute demandée. */
  readonly mode = this._mode.asReadonly();
  private readonly _playing = signal<'original' | 'version' | undefined>(undefined);
  /** Son que l'on entend en ce moment. */
  readonly playing = this._playing.asReadonly();

  /** Interrompt l'écoute en cours. */
  private cancel?: () => void;

  constructor() {
    // Autre timbre ou autre import : la comparaison n'a plus d'objet.
    effect(() => {
      this.store.origin();
      this.store.original();
      untracked(() => this.stop());
    });
  }

  /** Lance une écoute, ou l'arrête si c'est elle qui est en cours. */
  toggle(mode: ComparisonMode): void {
    const same = this._mode() === mode;
    this.stop();
    if (!same) {
      void this.run(mode);
    }
  }

  /** Fait entendre la version éditée, depuis le début. */
  playVersionNow(): void {
    this.stop();
    void this.run('version');
  }

  stop(): void {
    this.cancel?.();
    this.cancel = undefined;
    this._mode.set(undefined);
    this._playing.set(undefined);
  }

  private async run(mode: ComparisonMode): Promise<void> {
    const sound = this.store.original();
    const origin = this.store.origin();
    // Sans enregistrement : à la hauteur de la dernière note jouée.
    const frequency = sound?.frequency ?? this.engine.frequency();
    const held = sound ? Math.min(sound.held, MAX_SECONDS) : TIMBRE_SECONDS;
    const abort = new AbortController();
    const { signal: aborted } = abort;
    this.cancel = () => abort.abort();
    this._mode.set(mode);
    if (!(await this.engine.whenReady())) {
      if (!aborted.aborted) {
        this.stop();
      }
      return;
    }
    if (mode !== 'version' && !aborted.aborted) {
      this._playing.set('original');
      await (sound
        ? this.playSound(sound, held, aborted)
        : this.playOrigin(origin, frequency, held, aborted));
    }
    if (mode === 'both' && !aborted.aborted) {
      this._playing.set(undefined);
      await wait(PAUSE, aborted);
    }
    if (mode !== 'original' && !aborted.aborted) {
      this._playing.set('version');
      await this.playVersion(frequency, held, aborted);
    }
    if (!aborted.aborted) {
      this.stop();
    }
  }

  private async playSound(sound: ImportedSound, held: number, aborted: AbortSignal): Promise<void> {
    const { samples, sampleRate, frequency } = sound;
    const target = this.rms(this.store.timbre(), frequency, held) || DEFAULT_RMS;
    const level = target / (sampleRms(samples, sampleRate, held) || 1);
    // Note écourtée : on s'arrête là, sinon on laisse entendre son relâchement.
    const seconds = held < sound.held ? held : samples.length / sampleRate;
    const playing = this.engine.playSample(samples, sampleRate, frequency, level, seconds);
    const stop = () => playing.stop();
    aborted.addEventListener('abort', stop);
    await playing.ended;
    aborted.removeEventListener('abort', stop);
  }

  private async playOrigin(
    origin: Timbre,
    frequency: number,
    held: number,
    aborted: AbortSignal,
  ): Promise<void> {
    const target = this.rms(this.store.timbre(), frequency, held) || DEFAULT_RMS;
    const level = target / (this.rms(origin, frequency, held) || 1);
    const note = this.engine.playReference(origin, frequency, VELOCITY * level);
    await wait(held, aborted);
    if (!aborted.aborted) {
      note.release();
      await wait(releaseSeconds(origin), aborted);
    }
    note.cut();
  }

  private async playVersion(frequency: number, held: number, aborted: AbortSignal): Promise<void> {
    this.engine.playFrequency(NOTE_ID, frequency, VELOCITY);
    await wait(held, aborted);
    if (!aborted.aborted) {
      this.engine.noteOff(NOTE_ID);
      await wait(releaseSeconds(this.store.timbre()), aborted);
    }
    this.engine.cut(NOTE_ID);
  }

  private rms(timbre: Timbre, frequency: number, held: number): number {
    return timbreRms(timbre, frequency, VELOCITY, this.engine.sampleRate, held);
  }
}

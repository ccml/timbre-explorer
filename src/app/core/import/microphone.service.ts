import { Injectable, inject, signal } from '@angular/core';
import { AudioEngine, Capture } from '../audio/audio-engine.service';
import { ImportService } from './import.service';
import { microphoneError, recordingName } from './imported-timbre';

export type RecordingState = 'idle' | 'asking' | 'recording';

/** L'analyse garde 12 s ; la marge laisse le temps de se préparer. */
export const MAX_RECORDING_SECONDS = 15;
/** Période du vu-mètre, en millisecondes. */
const METER_MS = 50;
/** Crête à partir de laquelle le son est tenu pour saturé. */
const CLIP = 0.99;

/**
 * Enregistre une note au micro, puis la confie à l'import. Rien ne quitte
 * l'appareil. Les traitements pensés pour la voix en visio (annulation d'écho,
 * réduction de bruit, gain automatique) sont coupés : ils abîmeraient le timbre.
 */
@Injectable({ providedIn: 'root' })
export class MicrophoneService {
  private readonly engine = inject(AudioEngine);
  private readonly importer = inject(ImportService);
  private stream?: MediaStream;
  private capture?: Capture;
  private meter?: ReturnType<typeof setInterval>;
  private cancelled = false;

  /** Absent hors contexte sécurisé (HTTPS) ou sur un navigateur trop ancien. */
  readonly supported = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  private readonly _state = signal<RecordingState>('idle');
  readonly state = this._state.asReadonly();
  private readonly _level = signal(0);
  /** Crête récente de l'entrée, de 0 à 1, retombant doucement. */
  readonly level = this._level.asReadonly();
  private readonly _clipped = signal(false);
  /** Le son a saturé pendant cet enregistrement. */
  readonly clipped = this._clipped.asReadonly();
  private readonly _seconds = signal(0);
  readonly seconds = this._seconds.asReadonly();

  /** À appeler dans le geste de l'utilisateur (clic). */
  async start(): Promise<void> {
    if (!this.supported || this._state() !== 'idle' || this.importer.busy()) {
      return;
    }
    this.importer.dismiss();
    this.cancelled = false;
    this._clipped.set(false);
    this._seconds.set(0);
    this._level.set(0);
    this._state.set('asking');
    // Son et micro demandés tout de suite, encore dans le geste : sur mobile, une
    // demande qui ne le suit pas directement peut être refusée sans rien afficher.
    const ready = this.engine.whenReady();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: { ideal: 1 },
        },
      });
    } catch (error) {
      this._state.set('idle');
      this.importer.fail(microphoneError((error as DOMException)?.name, forbiddenByPolicy()));
      return;
    }
    await ready;
    let capture: Capture | undefined;
    try {
      capture = await this.engine.capture(stream, MAX_RECORDING_SECONDS);
    } catch (error) {
      console.error('Enregistrement impossible', error);
    }
    if (!capture || this.cancelled) {
      stopTracks(stream);
      this._state.set('idle');
      if (!capture && !this.cancelled) {
        this.importer.fail('Le son n’a pas pu démarrer : l’enregistrement est impossible.');
      }
      return;
    }
    this.stream = stream;
    this.capture = capture;
    // Micro débranché : on garde ce qui a été enregistré.
    stream.getAudioTracks()[0]?.addEventListener('ended', () => this.stop());
    const started = performance.now();
    this.meter = setInterval(() => {
      const peak = capture.peak();
      this._level.set(Math.max(peak, this._level() * 0.8));
      if (peak >= CLIP) {
        this._clipped.set(true);
      }
      this._seconds.set(Math.min(MAX_RECORDING_SECONDS, (performance.now() - started) / 1000));
    }, METER_MS);
    this._state.set('recording');
    void capture.recorded.then((samples) => this.finish(samples, capture.sampleRate));
  }

  /** Arrête et analyse ce qui a été enregistré. */
  stop(): void {
    this.capture?.stop();
  }

  /** Arrête sans rien garder. */
  cancel(): void {
    this.cancelled = true;
    this.capture?.stop();
  }

  private finish(samples: Float32Array, sampleRate: number): void {
    clearInterval(this.meter);
    if (this.stream) {
      stopTracks(this.stream);
    }
    this.stream = undefined;
    this.capture = undefined;
    this._level.set(0);
    this._state.set('idle');
    if (!this.cancelled) {
      void this.importer.importRecording(recordingName(new Date()), samples, sampleRate);
    }
  }
}

/** Libère le micro : son témoin s'éteint dans le navigateur. */
function stopTracks(stream: MediaStream): void {
  stream.getTracks().forEach((track) => track.stop());
}

/** Le micro est-il interdit par la politique du site (en-tête du serveur) ? */
function forbiddenByPolicy(): boolean {
  const policy = (
    document as Document & { featurePolicy?: { allowsFeature(feature: string): boolean } }
  ).featurePolicy;
  return policy ? !policy.allowsFeature('microphone') : false;
}

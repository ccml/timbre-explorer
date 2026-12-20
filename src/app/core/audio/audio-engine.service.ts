import { Injectable, effect, inject, signal } from '@angular/core';
import { midiToFrequency } from '../dsp/waveform';
import { TimbreStore } from '../storage/timbre-store.service';
import { Timbre, clamp } from '../timbre/timbre';
import { timbreMessage } from './timbre-message';

const WORKLET_URL = 'worklets/additive-processor.js';
const RECORDER_URL = 'worklets/recorder-processor.js';
const VOLUME_KEY = 'timbreexplorer.volume';
const DEFAULT_VOLUME = 0.7;
/** Cases du spectre (la moitié de la taille de la FFT) : 11,7 Hz chacune à 48 kHz. */
const SPECTRUM_BINS = 2048;
/** Fondu de fin d'un enregistrement, en secondes. */
const FADE = 0.06;

interface Graph {
  readonly ctx: AudioContext;
  readonly node: AudioWorkletNode;
  /** Second processeur : joue le timbre de départ pendant la comparaison. */
  readonly reference: AudioWorkletNode;
  readonly volume: GainNode;
  readonly analyser: AnalyserNode;
}

/** Message de public/worklets/recorder-processor.js. */
interface RecorderMessage {
  readonly type: 'done';
  readonly samples: Float32Array;
  readonly length: number;
}

type EngineMessage =
  | { type: 'noteOn'; note: number; frequency: number; velocity: number }
  | { type: 'noteOff'; note: number }
  | { type: 'cut'; note: number }
  | { type: 'panic' };

/** Enregistrement en cours depuis une entrée (micro). */
export interface Capture {
  readonly sampleRate: number;
  /** Le son, rendu à l'arrêt ou quand la durée maximale est atteinte. */
  readonly recorded: Promise<Float32Array>;
  /** Crête actuelle de l'entrée, de 0 à 1. */
  peak(): number;
  stop(): void;
}

/** Enregistrement en cours de lecture. */
export interface PlayingSample {
  readonly ended: Promise<void>;
  stop(): void;
}

/**
 * Moteur de lecture : un processeur additif, le volume puis un limiteur.
 * Le contexte est créé à la première note, qui vient toujours d'un geste.
 */
@Injectable({ providedIn: 'root' })
export class AudioEngine {
  private readonly store = inject(TimbreStore);
  private graph?: Graph;
  /** Dernier timbre transmis au processeur. */
  private sent?: Timbre;
  private starting?: Promise<void>;
  private recorderLoaded?: Promise<void>;
  /** Messages reçus pendant le chargement du processeur. */
  private queue: EngineMessage[] = [];

  private readonly _failed = signal(false);
  /** Le son n'a pas pu démarrer. */
  readonly failed = this._failed.asReadonly();

  private readonly _frequency = signal(midiToFrequency(60));
  /** Dernière fréquence jouée : règle la largeur de l'oscilloscope. */
  readonly frequency = this._frequency.asReadonly();

  private readonly _volume = signal(readVolume());
  readonly volume = this._volume.asReadonly();

  constructor() {
    effect(() => {
      this.store.timbre();
      this.sendTimbre();
    });
  }

  noteOn(note: number, velocity: number): void {
    this.playFrequency(note, midiToFrequency(note), velocity);
  }

  /** @param id numéro à rappeler dans noteOff ; hors de 0..127 pour une note hors clavier. */
  playFrequency(id: number, frequency: number, velocity: number): void {
    this.start();
    // Un timbre modifié dans le même geste doit arriver avant la note.
    this.sendTimbre();
    this._frequency.set(frequency);
    this.send({ type: 'noteOn', note: id, frequency, velocity });
  }

  /** Démarre le son si besoin ; false s'il n'a pas pu l'être. */
  async whenReady(): Promise<boolean> {
    this.start();
    await this.starting;
    await this.graph?.ctx.resume();
    return this.graph !== undefined;
  }

  /**
   * Enregistre une entrée, au plus `seconds`. Elle n'est pas envoyée aux
   * haut-parleurs : avec un micro, ce serait un larsen. Undefined si le son n'a
   * pas pu démarrer.
   */
  async capture(stream: MediaStream, seconds: number): Promise<Capture | undefined> {
    if (!(await this.whenReady())) {
      return undefined;
    }
    const { ctx } = this.graph!;
    this.recorderLoaded ??= ctx.audioWorklet.addModule(RECORDER_URL).catch((error: unknown) => {
      this.recorderLoaded = undefined;
      throw error;
    });
    await this.recorderLoaded;
    const source = new MediaStreamAudioSourceNode(ctx, { mediaStream: stream });
    const recorder = new AudioWorkletNode(ctx, 'recorder-processor', {
      outputChannelCount: [1],
      processorOptions: { seconds },
    });
    // Sortie muette : un nœud relié à la destination est sûr d'être traité.
    const mute = new GainNode(ctx, { gain: 0 });
    const analyser = new AnalyserNode(ctx, { fftSize: 2048 });
    source.connect(recorder).connect(mute).connect(ctx.destination);
    source.connect(analyser);
    const probe = new Float32Array(analyser.fftSize);
    const recorded = new Promise<Float32Array>((resolve) => {
      recorder.port.onmessage = ({ data }: MessageEvent<RecorderMessage>) => {
        source.disconnect();
        recorder.disconnect();
        mute.disconnect();
        resolve(data.samples.subarray(0, data.length));
      };
    });
    return {
      sampleRate: ctx.sampleRate,
      recorded,
      peak: () => {
        analyser.getFloatTimeDomainData(probe);
        return probe.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
      },
      stop: () => recorder.port.postMessage({ type: 'stop' }),
    };
  }

  /** Joue un enregistrement, coupé en fondu après `seconds`. À appeler après whenReady(). */
  playSample(
    samples: Float32Array,
    sampleRate: number,
    frequency: number,
    level: number,
    seconds: number,
  ): PlayingSample {
    const { ctx, analyser } = this.graph!;
    this._frequency.set(frequency);
    const buffer = ctx.createBuffer(1, samples.length, sampleRate);
    buffer.getChannelData(0).set(samples);
    const source = new AudioBufferSourceNode(ctx, { buffer });
    const gain = new GainNode(ctx, { gain: level });
    source.connect(gain).connect(analyser);
    const ended = new Promise<void>((resolve) => {
      source.onended = () => {
        gain.disconnect();
        resolve();
      };
    });
    const fadeOut = (at: number) => {
      gain.gain.setTargetAtTime(0, at, FADE / 5);
      source.stop(at + FADE);
    };
    source.start();
    fadeOut(ctx.currentTime + Math.max(0, seconds - FADE));
    return {
      ended,
      stop: () => {
        gain.gain.cancelScheduledValues(ctx.currentTime);
        fadeOut(ctx.currentTime);
      },
    };
  }

  noteOff(note: number): void {
    // Sur écran tactile, c'est le relâchement du doigt qui autorise le son.
    this.start();
    this.send({ type: 'noteOff', note });
  }

  /** Éteint une note tout de suite, sans son relâchement. */
  cut(note: number): void {
    this.send({ type: 'cut', note });
  }

  /** Joue une note avec un autre timbre que celui en cours. À appeler après whenReady(). */
  playReference(
    timbre: Timbre,
    frequency: number,
    velocity: number,
  ): { release(): void; cut(): void } {
    const { port } = this.graph!.reference;
    const note = 0;
    this._frequency.set(frequency);
    port.postMessage(timbreMessage(timbre));
    port.postMessage({ type: 'noteOn', note, frequency, velocity });
    return {
      release: () => port.postMessage({ type: 'noteOff', note }),
      cut: () => port.postMessage({ type: 'cut', note }),
    };
  }

  panic(): void {
    this.send({ type: 'panic' });
  }

  setVolume(value: number): void {
    const volume = clamp(value, 0, 1);
    this._volume.set(volume);
    try {
      localStorage.setItem(VOLUME_KEY, String(volume));
    } catch {
      /* stockage indisponible : préférence non mémorisée */
    }
    if (this.graph) {
      const { ctx, volume: node } = this.graph;
      node.gain.setTargetAtTime(volume ** 2, ctx.currentTime, 0.02);
    }
  }

  /** Copie le signal joué dans `buffer` ; false si le son n'a pas démarré. */
  readSignal(buffer: Float32Array<ArrayBuffer>): boolean {
    if (this.graph?.ctx.state !== 'running') {
      return false;
    }
    this.graph.analyser.getFloatTimeDomainData(buffer);
    return true;
  }

  /** Copie le spectre joué, en décibels, dans `buffer` ; false si le son n'a pas démarré. */
  readSpectrum(buffer: Float32Array<ArrayBuffer>): boolean {
    if (this.graph?.ctx.state !== 'running') {
      return false;
    }
    this.graph.analyser.getFloatFrequencyData(buffer);
    return true;
  }

  /** Nombre de cases du spectre lu par readSpectrum. */
  readonly spectrumBins = SPECTRUM_BINS;

  get sampleRate(): number {
    return this.graph?.ctx.sampleRate ?? 48000;
  }

  private start(): void {
    if (this.graph) {
      if (this.graph.ctx.state !== 'running') {
        void this.graph.ctx.resume();
      }
      return;
    }
    this.starting ??= this.create().then(
      () => this._failed.set(false),
      (error: unknown) => {
        console.error('Démarrage du son impossible', error);
        this._failed.set(true);
        this.queue = [];
        // La prochaine note réessaiera.
        this.starting = undefined;
      },
    );
  }

  private async create(): Promise<void> {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    try {
      // Sans attendre : sur écran tactile, la promesse reste en suspens
      // jusqu'au premier relâchement.
      void ctx.resume();
      await ctx.audioWorklet.addModule(WORKLET_URL);
      const options = { numberOfInputs: 0, outputChannelCount: [1] };
      const node = new AudioWorkletNode(ctx, 'additive-processor', options);
      const reference = new AudioWorkletNode(ctx, 'additive-processor', options);
      // Sans lissage : le spectrogramme doit montrer un partiel s'éteindre quand il s'éteint.
      const analyser = new AnalyserNode(ctx, {
        fftSize: SPECTRUM_BINS * 2,
        smoothingTimeConstant: 0,
      });
      const volume = new GainNode(ctx, { gain: this._volume() ** 2 });
      const limiter = new DynamicsCompressorNode(ctx, {
        threshold: -9,
        knee: 3,
        ratio: 20,
        attack: 0.002,
        release: 0.15,
      });
      node.connect(analyser).connect(volume).connect(limiter).connect(ctx.destination);
      reference.connect(analyser);
      this.graph = { ctx, node, reference, volume, analyser };
    } catch (error) {
      void ctx.close();
      throw error;
    }
    this.sendTimbre();
    for (const message of this.queue) {
      this.graph.node.port.postMessage(message);
    }
    this.queue = [];
  }

  private send(message: EngineMessage): void {
    if (this.graph) {
      this.graph.node.port.postMessage(message);
    } else if (this.starting) {
      this.queue.push(message);
    }
  }

  private sendTimbre(): void {
    const timbre = this.store.timbre();
    if (this.graph && timbre !== this.sent) {
      this.sent = timbre;
      this.graph.node.port.postMessage(timbreMessage(timbre));
    }
  }
}

function readVolume(): number {
  try {
    const stored = localStorage.getItem(VOLUME_KEY);
    const value = stored === null ? NaN : Number(stored);
    return Number.isFinite(value) ? clamp(value, 0, 1) : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}

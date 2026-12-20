import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { AudioEngine } from '../core/audio/audio-engine.service';
import { ComparisonService } from '../core/audio/comparison.service';
import { NotePlayer } from '../core/audio/note-player.service';
import { findTrigger, peak, renderWaveform } from '../core/dsp/waveform';
import { PerformanceService } from '../core/input/performance.service';
import { TimbreStore } from '../core/storage/timbre-store.service';

const PERIODS = 3;
const SILENCE = 1e-3;

/**
 * Forme d'onde : le signal réellement joué tant qu'on l'entend, sinon celle
 * que le timbre donnerait (calculée). Ne redessine en continu que pendant le
 * son, pour économiser la batterie.
 */
@Component({
  selector: 'app-waveform-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas #canvas role="img" aria-label="Forme d’onde du timbre"></canvas>`,
  styles: `
    :host {
      display: block;
    }
    canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
  `,
})
export class WaveformViewComponent {
  private readonly engine = inject(AudioEngine);
  private readonly performance = inject(PerformanceService);
  private readonly comparison = inject(ComparisonService);
  private readonly player = inject(NotePlayer);
  private readonly store = inject(TimbreStore);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  private readonly signal = new Float32Array(4096);
  private frame = 0;
  private lastSound = 0;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const observer = new ResizeObserver(() => this.schedule());
      observer.observe(this.canvas().nativeElement);
      destroyRef.onDestroy(() => observer.disconnect());
    });
    effect(() => {
      this.store.timbre();
      if (this.isPlaying()) {
        this.lastSound = performance.now();
      }
      untracked(() => this.schedule());
    });
    destroyRef.onDestroy(() => cancelAnimationFrame(this.frame));
  }

  private isPlaying(): boolean {
    // Tous les signaux sont toujours lus, pour que l'effet dépende de chacun.
    const comparing = this.comparison.playing() !== undefined;
    const guided = this.player.playing() !== undefined;
    return this.performance.activeNotes().size > 0 || comparing || guided;
  }

  private schedule(): void {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  private render(): void {
    const live = this.engine.readSignal(this.signal) && peak(this.signal) > SILENCE;
    const now = performance.now();
    if (live) {
      this.lastSound = now;
      const period = this.engine.sampleRate / this.engine.frequency();
      const start = findTrigger(this.signal);
      const length = Math.min(Math.round(period * PERIODS), this.signal.length - start);
      this.draw(this.signal.subarray(start, start + length), 1);
    } else {
      const wave = renderWaveform(this.store.timbre().partials, 600, PERIODS);
      this.draw(wave, 0.55);
    }
    // Une demi-seconde de marge : démarrage du son, attaque lente.
    if (live || this.isPlaying() || now - this.lastSound < 500) {
      this.schedule();
    }
  }

  private draw(wave: Float32Array, opacity: number): void {
    const canvas = this.canvas().nativeElement;
    const ratio = devicePixelRatio;
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    const g = canvas.getContext('2d');
    if (!g || width === 0 || height === 0) {
      return;
    }
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const style = getComputedStyle(canvas);
    g.clearRect(0, 0, width, height);
    g.strokeStyle = style.getPropertyValue('--line');
    g.lineWidth = ratio;
    g.beginPath();
    g.moveTo(0, height / 2);
    g.lineTo(width, height / 2);
    g.stroke();

    const scale = (height * 0.45) / Math.max(peak(wave), SILENCE);
    g.globalAlpha = opacity;
    g.strokeStyle = style.getPropertyValue('--accent');
    g.lineWidth = 2 * ratio;
    g.lineJoin = 'round';
    g.beginPath();
    wave.forEach((value, i) =>
      g.lineTo((i / (wave.length - 1)) * width, height / 2 - value * scale),
    );
    g.stroke();
    g.globalAlpha = 1;
  }
}

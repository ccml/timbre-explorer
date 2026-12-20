import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { AudioEngine } from '../core/audio/audio-engine.service';
import { ComparisonService } from '../core/audio/comparison.service';
import { NotePlayer } from '../core/audio/note-player.service';
import {
  SPECTROGRAM_AXIS,
  SPECTROGRAM_FLOOR_DB,
  SPECTROGRAM_TICKS,
  fillColumn,
  formatFrequency,
  frequencyPosition,
  rowBins,
} from '../core/dsp/spectrogram';
import { PerformanceService } from '../core/input/performance.service';

/** En dessous (en pixels), toutes les graduations ne tiennent pas. */
const COMPACT_HEIGHT = 90;
/** Durée visible, de gauche à droite, en secondes. */
const WINDOW_SECONDS = 4;
/** Au-dessus du plancher : en dessous, c'est le silence. */
const SOUND_DB = SPECTROGRAM_FLOOR_DB + 15;
/** Défilement prolongé après le son : on voit la fin du relâchement. */
const TAIL_MS = 600;

/**
 * Spectrogramme de ce qu'on entend : le temps défile de droite à gauche, les
 * fréquences montent, un partiel est un trait d'autant plus clair qu'il est fort.
 * Ne défile que pendant le son : la dernière note reste affichée.
 */
@Component({
  selector: 'app-spectrogram-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <canvas
      #canvas
      role="img"
      aria-label="Spectrogramme : le temps défile de droite à gauche, les fréquences montent, plus un trait est clair, plus le partiel est fort"
    ></canvas>
    @for (tick of ticks(); track tick.frequency) {
      <span class="tick" [style.top.%]="tick.top" aria-hidden="true">{{ tick.label }}</span>
    }
    @if (empty()) {
      <p class="empty">Jouez une note : chaque partiel y trace un trait.</p>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      overflow: hidden;
      border-radius: 4px;
      background: var(--background);
    }
    canvas {
      display: block;
      width: calc(100% - var(--gutter));
      height: 100%;
      margin-left: var(--gutter);
    }
    /* Les graduations ont leur marge : elles ne cachent aucun trait. */
    :host {
      --gutter: 48px;
    }
    .tick {
      position: absolute;
      left: 0;
      width: calc(var(--gutter) - 4px);
      transform: translateY(-50%);
      font-size: 10px;
      line-height: 1;
      text-align: right;
      color: var(--muted);
      pointer-events: none;
    }
    .tick::after {
      content: '';
      display: inline-block;
      width: 3px;
      height: 1px;
      margin-left: 2px;
      vertical-align: middle;
      background: var(--muted);
    }
    .empty {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      margin: 0;
      padding: 0 8px 0 var(--gutter);
      color: var(--muted);
      font-size: 13px;
      text-align: center;
    }
  `,
})
export class SpectrogramViewComponent {
  private readonly engine = inject(AudioEngine);
  private readonly performance = inject(PerformanceService);
  private readonly comparison = inject(ComparisonService);
  private readonly player = inject(NotePlayer);
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  private readonly height = signal(0);
  /** Peu de hauteur : une graduation par décade, pour qu'elles ne se chevauchent pas. */
  protected readonly ticks = computed(() =>
    SPECTROGRAM_TICKS.filter(
      (f) => this.height() >= COMPACT_HEIGHT || [100, 1000, 10000].includes(f),
    ).map((frequency) => ({
      frequency,
      label: formatFrequency(frequency),
      top: frequencyPosition(frequency, SPECTROGRAM_AXIS) * 100,
    })),
  );
  /** Rien n'a encore été dessiné. */
  protected readonly empty = signal(true);

  private readonly spectrum = new Float32Array(this.engine.spectrumBins);
  private column: Float32Array = new Float32Array(0);
  private bins: Int32Array = new Int32Array(0);
  private binsFor = '';
  private frame = 0;
  private lastTime = 0;
  private lastSound = 0;
  /** Défilement pas encore dessiné, en pixels (fraction comprise). */
  private pending = 0;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const observer = new ResizeObserver(() => {
        this.fit();
        this.height.set(this.canvas().nativeElement.clientHeight);
      });
      observer.observe(this.canvas().nativeElement);
      destroyRef.onDestroy(() => observer.disconnect());
    });
    effect(() => {
      if (this.isPlaying()) {
        this.lastSound = performance.now();
        untracked(() => this.schedule());
      }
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
    if (this.frame) {
      return;
    }
    this.lastTime = performance.now();
    this.frame = requestAnimationFrame(() => this.render());
  }

  private render(): void {
    this.frame = 0;
    const now = performance.now();
    const elapsed = now - this.lastTime;
    this.lastTime = now;
    if (!this.engine.readSpectrum(this.spectrum)) {
      return;
    }
    let loudest = -Infinity;
    for (const db of this.spectrum) {
      loudest = Math.max(loudest, db);
    }
    if (loudest > SOUND_DB) {
      this.lastSound = now;
    }
    this.draw(elapsed);
    if (this.isPlaying() || now - this.lastSound < TAIL_MS) {
      this.frame = requestAnimationFrame(() => this.render());
    }
  }

  /**
   * Ajuste le canevas à sa taille affichée. Changer sa taille l'efface : l'image
   * est recopiée, étirée à la nouvelle hauteur, pour garder la dernière note.
   */
  private fit(): void {
    const canvas = this.canvas().nativeElement;
    const width = Math.round(canvas.clientWidth * devicePixelRatio);
    const height = Math.round(canvas.clientHeight * devicePixelRatio);
    if (width === 0 || height === 0 || (canvas.width === width && canvas.height === height)) {
      return;
    }
    if (this.empty() || canvas.width === 0 || canvas.height === 0) {
      canvas.width = width;
      canvas.height = height;
      return;
    }
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    copy.getContext('2d')?.drawImage(canvas, 0, 0);
    canvas.width = width;
    canvas.height = height;
    // Le temps garde son échelle : la fin de l'image reste au bord droit.
    const kept = Math.min(copy.width, width);
    canvas
      .getContext('2d')
      ?.drawImage(copy, copy.width - kept, 0, kept, copy.height, width - kept, 0, kept, height);
  }

  private draw(elapsed: number): void {
    this.fit();
    const canvas = this.canvas().nativeElement;
    const { width, height } = canvas;
    const g = canvas.getContext('2d');
    if (!g || width === 0 || height === 0) {
      return;
    }
    const key = `${height}/${this.engine.sampleRate}`;
    if (key !== this.binsFor) {
      this.binsFor = key;
      this.bins = rowBins(height, this.engine.spectrumBins, this.engine.sampleRate);
      this.column = new Float32Array(height);
    }
    // Une durée d'image bornée : un onglet mis en arrière-plan ne saute pas des secondes.
    this.pending += (width * Math.min(elapsed, 100)) / (WINDOW_SECONDS * 1000);
    const step = Math.floor(this.pending);
    if (step < 1) {
      return;
    }
    this.pending -= step;
    // Décale l'image vers la gauche, puis peint la nouvelle colonne à droite.
    g.globalCompositeOperation = 'copy';
    g.drawImage(canvas, -step, 0);
    g.globalCompositeOperation = 'source-over';
    fillColumn(this.spectrum, this.bins, this.column);
    g.fillStyle = getComputedStyle(canvas).getPropertyValue('--accent') || '#5ec4b0';
    const x = width - step;
    for (let row = 0; row < height; row++) {
      const value = this.column[row];
      if (value > 0) {
        // Puissance 1,5 : les traits faibles restent discrets, les forts ressortent.
        g.globalAlpha = value ** 1.5;
        g.fillRect(x, row, step, 1);
      }
    }
    g.globalAlpha = 1;
    this.empty.set(false);
  }
}

import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { AudioEngine } from './core/audio/audio-engine.service';
import { ComparisonService } from './core/audio/comparison.service';
import { GUIDED_NOTE, NotePlayer } from './core/audio/note-player.service';
import { ImportService } from './core/import/import.service';
import { MAX_RECORDING_SECONDS, MicrophoneService } from './core/import/microphone.service';
import { levelToHeight } from './core/dsp/levels';
import { ComputerKeyboardService } from './core/input/computer-keyboard.service';
import { PerformanceService } from './core/input/performance.service';
import { ChallengeService } from './core/lessons/challenge.service';
import { TourService } from './core/lessons/tour.service';
import { MorphService } from './core/morph/morph.service';
import { MORPH_ASPECTS } from './core/timbre/morph';
import { AppUpdateService } from './core/pwa/app-update.service';
import { IMPORTED_ID } from './core/storage/draft-repository';
import { TweakService } from './core/storage/tweak.service';
import { TimbreStore } from './core/storage/timbre-store.service';
import { PARTIAL_PARAMS } from './core/timbre/partial-params';
import { PRESET_FAMILIES } from './core/timbre/presets';
import { partialEnvelope } from './core/timbre/timbre';
import { TWEAKS, Tweak } from './core/timbre/tweaks';
import { EnvelopeEditorComponent } from './editor/envelope-editor.component';
import { MidiStatusComponent } from './editor/midi-status.component';
import { NoiseEditorComponent } from './editor/noise-editor.component';
import { PartialBarsComponent } from './editor/partial-bars.component';
import { PartialCountComponent } from './editor/partial-count.component';
import { PianoKeyboardComponent } from './editor/piano-keyboard.component';
import { SpectrogramViewComponent } from './editor/spectrogram-view.component';
import { WaveformViewComponent } from './editor/waveform-view.component';
import { ChallengeComponent } from './learn/challenge.component';
import { TermComponent } from './learn/term.component';
import { TourComponent } from './learn/tour.component';

const VELOCITY = 0.8;
/** Un peu plus que la transition des barres. */
const GLIDE_MS = 600;
const RATIO_FORMAT = new Intl.NumberFormat('fr', { maximumFractionDigits: 2 });

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ChallengeComponent,
    EnvelopeEditorComponent,
    MidiStatusComponent,
    NoiseEditorComponent,
    PartialBarsComponent,
    PartialCountComponent,
    PianoKeyboardComponent,
    SpectrogramViewComponent,
    TermComponent,
    TourComponent,
    WaveformViewComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  protected readonly store = inject(TimbreStore);
  protected readonly engine = inject(AudioEngine);
  protected readonly performance = inject(PerformanceService);
  protected readonly computerKeyboard = inject(ComputerKeyboardService);
  protected readonly update = inject(AppUpdateService);
  protected readonly comparison = inject(ComparisonService);
  private readonly player = inject(NotePlayer);
  protected readonly tour = inject(TourService);
  protected readonly challenge = inject(ChallengeService);
  /** Pendant le morphing, l'éditeur montre le mélange sans le laisser modifier. */
  protected readonly morph = inject(MorphService);
  protected readonly morphAspects = MORPH_ASPECTS;
  protected readonly morphPercent = computed(() => Math.round(this.morph.position() * 100));
  /** Parcours ou défi : l'éditeur ne montre que l'utile. */
  protected readonly guided = computed(
    () => this.tour.lesson() !== undefined || this.challenge.active(),
  );
  protected readonly tweaker = inject(TweakService);
  protected readonly importer = inject(ImportService);
  protected readonly mic = inject(MicrophoneService);
  protected readonly maxSeconds = MAX_RECORDING_SECONDS;
  /** Le vu-mètre suit les décibels, comme les barres : un son faible reste visible. */
  protected readonly meterHeight = computed(() => levelToHeight(this.mic.level()));
  protected readonly recordedSeconds = computed(() => Math.floor(this.mic.seconds()));
  protected readonly importedId = IMPORTED_ID;
  protected readonly families = PRESET_FAMILIES;

  protected readonly tweaks = TWEAKS;
  /** Les barres glissent vers leur nouvelle place. */
  protected readonly gliding = signal(false);
  private glideTimer?: ReturnType<typeof setTimeout>;

  protected readonly partialParams = PARTIAL_PARAMS;
  protected readonly param = signal(PARTIAL_PARAMS[0]);
  /** Réglages affichés dans le panneau de droite. */
  protected readonly panel = signal<'envelope' | 'noise'>('envelope');
  /** Le parcours et le défi imposent ce qui est affiché, sans changer les choix faits. */
  protected readonly shownParam = computed(() =>
    this.guided() ? PARTIAL_PARAMS[0] : this.param(),
  );
  protected readonly shownPanel = computed(() => {
    const lesson = this.tour.lesson();
    if (!lesson) {
      return this.challenge.active() ? undefined : this.panel();
    }
    return lesson.edit === 'bars' ? undefined : lesson.edit;
  });
  /** La forme d'onde trahirait le mystère : on la montre avec le résultat. */
  /** Vue choisie dans le panneau de la forme d'onde, mémorisée. */
  protected readonly view = signal<WaveView>(readView());
  /** Avec le spectrogramme, le panneau Enveloppe/Bruit peut se replier. */
  protected readonly foldable = computed(
    () => !this.guided() && this.view() === 'spectrogram' && this.shownPanel() !== undefined,
  );
  protected readonly panelOpen = signal(this.view() === 'wave');
  protected readonly folded = computed(() => this.foldable() && !this.panelOpen());
  /** Le parcours et le défi montrent la forme d'onde, dont parlent leurs textes. */
  protected readonly shownView = computed(() => (this.guided() ? 'wave' : this.view()));
  protected readonly showWave = computed(() => {
    if (this.challenge.active()) {
      return this.challenge.result() !== undefined;
    }
    return !this.guided() || !this.shownPanel();
  });
  protected readonly barsLocked = computed(() => {
    const lesson = this.tour.lesson();
    if (this.morph.active()) {
      return true;
    }
    return lesson ? lesson.edit !== 'bars' : this.challenge.result() !== undefined;
  });
  /** Touches allumées : notes jouées, et celle du parcours ou du défi. */
  protected readonly litNotes = computed(() =>
    this.player.playing()
      ? new Set([...this.performance.activeNotes(), GUIDED_NOTE])
      : this.performance.activeNotes(),
  );
  private readonly discover = viewChild<ElementRef<HTMLElement>>('discover');
  private readonly dare = viewChild<ElementRef<HTMLElement>>('dare');
  private readonly mix = viewChild<ElementRef<HTMLElement>>('mix');
  /** Bouton qui a ouvert le parcours, le défi ou le morphing en cours. */
  private opener?: 'discover' | 'dare' | 'mix';

  protected readonly selectedPartial = signal(0);
  /** Partiel sélectionné, dont l'enveloppe est comparée à l'enveloppe globale. */
  protected readonly selection = computed(() => {
    const { partials, envelope } = this.store.timbre();
    const partial = partials[Math.min(this.selectedPartial(), partials.length - 1)];
    return {
      ratio: RATIO_FORMAT.format(partial.ratio),
      envelope: partialEnvelope(envelope, partial.factors),
    };
  });

  constructor() {
    // À la sortie du parcours, du défi ou du morphing, le clavier repart du bouton qui l'a ouvert.
    afterRenderEffect(() => {
      const buttons = { discover: this.discover(), dare: this.dare(), mix: this.mix() };
      if (this.morph.active()) {
        this.opener = 'mix';
      } else if (this.guided()) {
        this.opener = this.challenge.active() ? 'dare' : 'discover';
      } else if (this.opener) {
        buttons[this.opener]?.nativeElement.focus();
        this.opener = undefined;
      }
    });
  }

  protected onMorph(event: Event): void {
    this.morph.setPosition(Number((event.target as HTMLInputElement).value) / 100);
  }

  protected onMorphTarget(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.morph.setTarget(select.value);
    // Rend les lettres au clavier musical.
    select.blur();
  }

  protected onPreset(event: Event): void {
    const select = event.target as HTMLSelectElement;
    this.store.loadPreset(select.value);
    // Rend les lettres au clavier musical.
    select.blur();
  }

  protected onTweak(tweak: Tweak): void {
    this.glide();
    this.tweaker.apply(tweak);
    // Montre ce qui bouge.
    if (tweak.show === 'level') {
      this.param.set(PARTIAL_PARAMS[0]);
    } else {
      this.panel.set(tweak.show === 'envelope' ? 'envelope' : 'noise');
    }
    this.hear();
  }

  protected onUndo(): void {
    this.glide();
    this.tweaker.undo();
    this.hear();
  }

  /** Une note déjà tenue fait entendre le changement ; sinon on en joue une. */
  private hear(): void {
    if (this.performance.activeNotes().size === 0) {
      this.comparison.playVersionNow();
    }
  }

  private glide(): void {
    clearTimeout(this.glideTimer);
    this.gliding.set(true);
    this.glideTimer = setTimeout(() => this.gliding.set(false), GLIDE_MS);
  }

  protected onPartialCount(count: number): void {
    const grows = count > this.store.timbre().partials.length;
    this.store.setPartialCount(count);
    if (grows) {
      // Montre où est le nouveau partiel, dont la barre peut être vide.
      this.selectedPartial.set(count - 1);
    }
  }

  /** Coupe les notes jouées comme la comparaison. */
  protected silence(): void {
    this.comparison.stop();
    this.player.stop();
    this.performance.panic();
  }

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // Permet de choisir à nouveau le même fichier.
    input.value = '';
    if (file) {
      void this.importer.importFile(file);
    }
  }

  protected setView(view: WaveView): void {
    this.view.set(view);
    // Le spectrogramme a besoin de hauteur : le panneau se replie en l'ouvrant.
    this.panelOpen.set(view === 'wave');
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      /* stockage indisponible : préférence non mémorisée */
    }
  }

  /** Affiche l'enveloppe ou le bruit, en dépliant le panneau s'il est replié. */
  protected showPanel(panel: 'envelope' | 'noise'): void {
    this.panel.set(panel);
    this.panelOpen.set(true);
  }

  protected onVolume(event: Event): void {
    this.engine.setVolume((event.target as HTMLInputElement).valueAsNumber);
  }

  protected play(note: number): void {
    this.performance.noteOn(note, VELOCITY, 'pointer');
  }

  protected release(note: number): void {
    this.performance.noteOff(note, 'pointer');
  }
}

type WaveView = 'wave' | 'spectrogram';
const VIEW_KEY = 'timbreexplorer.view';

function readView(): WaveView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'spectrogram' ? 'spectrogram' : 'wave';
  } catch {
    return 'wave';
  }
}

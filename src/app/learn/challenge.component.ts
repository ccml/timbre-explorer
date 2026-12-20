import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  viewChild,
} from '@angular/core';
import { HELD, NotePlayer } from '../core/audio/note-player.service';
import { ChallengeService, HINT_COST, MYSTERY, VERSION } from '../core/lessons/challenge.service';

const VERDICTS: readonly (readonly [number, string])[] = [
  [95, 'Parfait, ou presque !'],
  [80, 'Très proche.'],
  [55, 'L’essentiel y est.'],
  [0, 'Encore loin, mais l’oreille s’entraîne vite.'],
];

/** Panneau du défi « Retrouve le timbre ». */
@Component({
  selector: 'app-challenge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './challenge.component.html',
  styleUrl: './guided-panel.scss',
})
export class ChallengeComponent {
  protected readonly challenge = inject(ChallengeService);
  protected readonly playing = inject(NotePlayer).playing;
  protected readonly HELD = HELD;
  protected readonly MYSTERY = MYSTERY;
  protected readonly VERSION = VERSION;
  protected readonly hintCost = HINT_COST;
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  protected readonly hintText = computed(() => {
    const hint = this.challenge.hint();
    if (!hint) {
      return '';
    }
    return hint === 'close'
      ? 'Tout est proche du compte : vous pouvez valider.'
      : `Indice : le partiel ${hint.partial} est trop ${hint.tooLoud ? 'fort' : 'faible'}.`;
  });

  protected readonly verdict = computed(() => {
    const result = this.challenge.result();
    if (!result) {
      return '';
    }
    const { furthest } = result;
    const text = VERDICTS.find(([min]) => result.score >= min)![1];
    return furthest
      ? `${text} Le plus gros écart : le partiel ${furthest.partial}, trop ${furthest.tooLoud ? 'fort' : 'faible'}.`
      : text;
  });

  constructor() {
    afterNextRender(() => this.heading().nativeElement.focus({ preventScroll: true }));
  }
}

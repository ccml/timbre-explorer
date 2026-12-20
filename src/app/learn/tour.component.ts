import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  viewChild,
} from '@angular/core';
import { HELD } from '../core/audio/note-player.service';
import { parseRichText } from '../core/lessons/rich-text';
import { TourService } from '../core/lessons/tour.service';
import { RichTextComponent } from './rich-text.component';

/** Panneau du parcours « Découvrir » : consigne, sons à écouter, explication. */
@Component({
  selector: 'app-tour',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RichTextComponent],
  templateUrl: './tour.component.html',
  styleUrl: './guided-panel.scss',
})
export class TourComponent {
  protected readonly tour = inject(TourService);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  protected readonly index = computed(() => this.tour.index() ?? 0);
  protected readonly lesson = computed(() => this.tour.lessons[this.index()]);
  protected readonly last = computed(() => this.index() === this.tour.lessons.length - 1);
  protected readonly HELD = HELD;
  /** Explication sans ses liens : réserve sa place avant qu'elle s'affiche. */
  protected readonly plainExplanation = computed(() =>
    parseRichText(this.lesson().explanation)
      .map(({ text }) => text)
      .join(''),
  );

  constructor() {
    // Le lecteur d'écran et la touche Tab repartent du titre de l'étape.
    afterRenderEffect(() => {
      this.index();
      this.heading()?.nativeElement.focus({ preventScroll: true });
    });
  }

  protected next(): void {
    if (this.last()) {
      this.tour.finish();
    } else {
      this.tour.goTo(this.index() + 1);
    }
  }
}

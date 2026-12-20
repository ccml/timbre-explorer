import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { parseRichText } from '../core/lessons/rich-text';
import { TermComponent } from './term.component';

/** Texte dont certains mots renvoient au lexique. */
@Component({
  selector: 'app-rich-text',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TermComponent],
  template: `@for (segment of segments(); track $index) {
    @if (segment.term; as term) {
      <app-term [term]="term" [text]="segment.text" />
    } @else {
      <ng-container>{{ segment.text }}</ng-container>
    }
  }`,
  preserveWhitespaces: false,
})
export class RichTextComponent {
  readonly source = input.required<string>();
  protected readonly segments = computed(() => parseRichText(this.source()));
}

import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { ENVELOPE_PARAMS, Envelope, EnvelopeParam, toPosition } from '../core/timbre/timbre';
import { ParamSliderComponent } from './param-slider.component';

export interface EnvelopeChange {
  readonly param: EnvelopeParam;
  readonly value: number;
}

/** Enveloppe globale : quatre curseurs et leur courbe. */
@Component({
  selector: 'app-envelope-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ParamSliderComponent],
  template: `
    <svg viewBox="0 0 400 100" preserveAspectRatio="none" aria-hidden="true">
      <path class="partial" [attr.d]="partialPath()" />
      <path [attr.d]="path()" />
    </svg>
    <p>Plein : globale. Pointillés : partiel × {{ partialRatio() }}.</p>
    @for (param of params; track param.key) {
      <app-param-slider
        [param]="param"
        [value]="envelope()[param.key]"
        (valueChange)="envelopeChange.emit({ param, value: $event })"
      />
    }
  `,
  styleUrl: './envelope-editor.component.scss',
})
export class EnvelopeEditorComponent {
  readonly envelope = input.required<Envelope>();
  /** Enveloppe du partiel sélectionné, tracée en comparaison. */
  readonly partial = input.required<Envelope>();
  readonly partialRatio = input.required<string>();
  readonly envelopeChange = output<EnvelopeChange>();

  protected readonly params = ENVELOPE_PARAMS;

  protected readonly path = computed(() => this.curve(this.envelope()));
  protected readonly partialPath = computed(() => this.curve(this.partial()));

  /** Courbe schématique : chaque durée occupe une largeur selon son curseur. */
  private curve(envelope: Envelope): string {
    const [attack, decay, sustain, release] = ENVELOPE_PARAMS.map((param) =>
      toPosition(param, envelope[param.key]),
    );
    const x1 = 10 + attack * 90;
    const x2 = x1 + 10 + decay * 90;
    const x3 = x2 + 60;
    const x4 = x3 + 10 + release * 90;
    const y = 96 - sustain * 92;
    return (
      `M0 96 L${x1} 4 Q${x1 + (x2 - x1) * 0.25} ${y} ${x2} ${y} L${x3} ${y} ` +
      `Q${x3 + (x4 - x3) * 0.25} 96 ${x4} 96`
    );
  }
}

import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { formatLevel } from '../core/dsp/levels';
import { Param, fromPosition, toPosition } from '../core/timbre/timbre';

const DECIMAL = new Intl.NumberFormat('fr', { maximumSignificantDigits: 2 });

function format({ unit }: Param<string>, value: number): string {
  switch (unit) {
    case '%':
      return `${Math.round(value * 100)} %`;
    case 'dB':
      return formatLevel(value);
    case 'Hz':
      return value < 1000 ? `${Math.round(value)} Hz` : `${DECIMAL.format(value / 1000)} kHz`;
    case 's':
      return value < 1 ? `${Math.round(value * 1000)} ms` : `${DECIMAL.format(value)} s`;
  }
}

/** Curseur d'un réglage : nom, position selon sa courbe, valeur et unité. */
@Component({
  selector: 'app-param-slider',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <label>
      <span>{{ param().label }}</span>
      <input
        type="range"
        min="0"
        max="1"
        step="0.005"
        [value]="position()"
        [attr.aria-valuetext]="text()"
        (input)="onInput($event)"
      />
      <output>{{ text() }}</output>
    </label>
  `,
  styleUrl: './param-slider.component.scss',
})
export class ParamSliderComponent {
  readonly param = input.required<Param<string>>();
  readonly value = input.required<number>();
  readonly valueChange = output<number>();

  protected readonly position = computed(() => toPosition(this.param(), this.value()));
  protected readonly text = computed(() => format(this.param(), this.value()));

  protected onInput(event: Event): void {
    const position = (event.target as HTMLInputElement).valueAsNumber;
    this.valueChange.emit(fromPosition(this.param(), position));
  }
}

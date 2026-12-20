import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { PartialParam } from '../core/timbre/partial-params';
import {
  formatRatio,
  labelStep,
  labelWidth,
  limitRatio,
  parseRatio,
  ratioLabel,
} from '../core/timbre/ratio';
import { Partial } from '../core/timbre/timbre';

export interface PartialChange {
  readonly index: number;
  /** Position visée dans la zone, 0..1. */
  readonly position: number;
}

export interface RatioChange {
  readonly index: number;
  readonly ratio: number;
}

/** À la souris ou au doigt, la barre s'accroche au milieu (× 1). */
const SNAP = 0.02;

/** Pas des flèches dans le champ de fréquence, seules puis avec Page ↑/↓. */
const RATIO_STEP = 0.01;
const RATIO_PAGE_STEP = 1;

/** Tailles des nombres sous les barres, en pixels : les mêmes que dans le SCSS. */
const FONT = 11;
const SMALL_FONT = 9;

/**
 * Une barre par partiel, pour le réglage choisi. On tire une barre, ou on
 * balaie plusieurs barres d'un geste pour dessiner une courbe.
 */
@Component({
  selector: 'app-partial-bars',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="bars"
      role="group"
      [attr.aria-label]="param().label + ' des partiels'"
      [style.--divisions]="param().divisions"
      (pointerdown)="onPointerDown($event)"
      (pointermove)="onPointerMove($event)"
      (pointerup)="last = undefined"
      (pointercancel)="last = undefined"
      (lostpointercapture)="last = undefined"
    >
      @for (bar of bars(); track $index) {
        <div
          #bar
          class="bar"
          [class.muted]="bar.muted"
          role="slider"
          aria-orientation="vertical"
          [tabindex]="$index === current() ? 0 : -1"
          [attr.aria-label]="'Partiel ' + ($index + 1) + ', fréquence × ' + bar.ratio"
          aria-valuemin="0"
          aria-valuemax="100"
          [attr.aria-valuenow]="bar.percent"
          [attr.aria-valuetext]="bar.text"
          [title]="'× ' + bar.ratio + ' : ' + bar.text"
          (focus)="selected.set($index)"
          (keydown)="onKeyDown($event, $index)"
        >
          <div
            class="fill"
            [class.centered]="param().origin > 0"
            [style.bottom.%]="bar.from * 100"
            [style.height.%]="bar.size * 100"
          ></div>
          @if (bar.target !== undefined) {
            <div class="target" [style.bottom.%]="bar.target * 100"></div>
          }
        </div>
      }
    </div>
    <div class="labels" #labelRow>
      @for (bar of bars(); track $index) {
        <button
          #label
          type="button"
          [class.selected]="$index === current()"
          [class.long]="long(bar.label)"
          [class.quiet]="$index % step() !== 0"
          [disabled]="!ratioEditable()"
          [tabindex]="$index === current() ? 0 : -1"
          [attr.aria-label]="'Fréquence du partiel ' + ($index + 1) + ' : × ' + bar.ratio"
          [title]="'× ' + bar.ratio + (ratioEditable() ? ' : cliquez pour changer' : '')"
          (click)="edit($index)"
        >
          {{ bar.label }}
        </button>
      }
      @if (editing(); as open) {
        <input
          #field
          type="text"
          inputmode="decimal"
          autocomplete="off"
          [attr.aria-label]="
            'Fréquence du partiel ' + (open.index + 1) + ', en multiple de la note'
          "
          [style.--center.%]="((open.index + 0.5) / bars().length) * 100"
          [value]="open.text"
          (keydown)="onRatioKey($event)"
          (blur)="commit()"
        />
      }
    </div>
  `,
  styleUrl: './partial-bars.component.scss',
})
export class PartialBarsComponent {
  readonly partials = input.required<readonly Partial[]>();
  readonly param = input.required<PartialParam>();
  /** Recette à superposer, partiel par partiel (défi). */
  readonly target = input<readonly Partial[]>();
  readonly selected = model(0);
  /** Les nombres sous les barres peuvent être modifiés. */
  readonly ratioEditable = input(true);
  readonly positionChange = output<PartialChange>();
  readonly ratioChange = output<RatioChange>();

  private readonly elements = viewChildren<ElementRef<HTMLElement>>('bar');
  /** Seule barre atteinte par Tab ; ←/→ passent aux autres. */
  protected readonly current = computed(() =>
    Math.min(this.selected(), this.partials().length - 1),
  );
  private readonly labels = viewChildren<ElementRef<HTMLElement>>('label');
  private readonly labelRow = viewChild.required<ElementRef<HTMLElement>>('labelRow');
  private readonly rowWidth = signal(0);
  /**
   * Un nombre sur `step` est écrit, pour qu'ils ne se chevauchent pas ; les autres
   * apparaissent au survol, au clavier ou quand leur barre est choisie.
   */
  protected readonly step = computed(() => {
    const count = this.partials().length;
    const width = this.rowWidth();
    if (width === 0) {
      return 1;
    }
    const widths = this.bars().map(({ label }) =>
      labelWidth(label, this.long(label) ? SMALL_FONT : FONT),
    );
    return labelStep(widths, width / count);
  });
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  /** Fréquence en cours de saisie ; `text` et `ratio` sont ceux de l'ouverture. */
  protected readonly editing = signal<
    { readonly index: number; readonly text: string; readonly ratio: number } | undefined
  >(undefined);
  protected last?: { index: number; position: number };

  protected readonly bars = computed(() =>
    this.partials().map((partial, i) => {
      const goal = this.target()?.[i];
      const param = this.param();
      const position = param.position(partial);
      const muted = param.id !== 'level' && partial.level === 0;
      return {
        ratio: formatRatio(partial.ratio),
        label: ratioLabel(partial.ratio, this.partials().length),
        position,
        from: Math.min(position, param.origin),
        size: Math.abs(position - param.origin),
        percent: Math.round(position * 100),
        target: goal && param.position(goal),
        text:
          param.text(partial) +
          (muted ? ' (partiel muet)' : '') +
          (goal ? `, mystère : ${param.text(goal)}` : ''),
        muted,
      };
    }),
  );

  constructor() {
    effect(() => this.field()?.nativeElement.select());
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const row = this.labelRow().nativeElement;
      const observer = new ResizeObserver(() => this.rowWidth.set(row.clientWidth));
      observer.observe(row);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  /** « 12,5 » sous une barre étroite : en plus petit. */
  protected long(label: string): boolean {
    return label.length > 3 && this.partials().length > 12;
  }

  protected edit(index: number): void {
    const { ratio } = this.partials()[index];
    this.selected.set(index);
    this.editing.set({ index, ratio, text: formatRatio(ratio) });
  }

  /** Une saisie illisible est abandonnée : la fréquence ne change pas. */
  protected commit(): void {
    const open = this.editing();
    const text = this.field()?.nativeElement.value;
    if (!open || text === undefined) {
      return;
    }
    const ratio = parseRatio(text);
    this.editing.set(undefined);
    // Comparé au texte affiché, lui-même arrondi : ouvrir puis fermer ne change rien.
    if (ratio !== undefined && text !== formatRatio(this.partials()[open.index].ratio)) {
      this.ratioChange.emit({ index: open.index, ratio });
    }
  }

  protected onRatioKey(event: KeyboardEvent): void {
    const open = this.editing();
    const field = event.target as HTMLInputElement;
    if (!open) {
      return;
    }
    const step = {
      ArrowUp: RATIO_STEP,
      ArrowDown: -RATIO_STEP,
      PageUp: RATIO_PAGE_STEP,
      PageDown: -RATIO_PAGE_STEP,
    }[event.key];
    if (step !== undefined) {
      const ratio = limitRatio((parseRatio(field.value) ?? open.ratio) + step);
      field.value = formatRatio(ratio);
      // Les flèches s'entendent aussitôt, si une note sonne.
      this.ratioChange.emit({ index: open.index, ratio });
    } else if (event.key === 'Enter') {
      this.commit();
      this.labels()[open.index]?.nativeElement.focus();
    } else if (event.key === 'Escape') {
      this.editing.set(undefined);
      if (this.partials()[open.index].ratio !== open.ratio) {
        this.ratioChange.emit({ index: open.index, ratio: open.ratio });
      }
      this.labels()[open.index]?.nativeElement.focus();
    } else {
      return;
    }
    event.preventDefault();
  }

  protected onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || this.last) {
      return;
    }
    event.preventDefault();
    const area = event.currentTarget as HTMLElement;
    area.setPointerCapture(event.pointerId);
    this.last = this.locate(event, area);
    this.elements()[this.last.index]?.nativeElement.focus();
    this.emit(this.last.index, this.last.position);
  }

  protected onPointerMove(event: PointerEvent): void {
    const area = event.currentTarget as HTMLElement;
    const from = this.last;
    if (!from || !area.hasPointerCapture(event.pointerId)) {
      return;
    }
    const to = this.locate(event, area);
    this.last = to;
    this.elements()[to.index]?.nativeElement.focus();
    // Un geste rapide saute des barres : on relie les deux points.
    const distance = Math.abs(to.index - from.index);
    const direction = Math.sign(to.index - from.index);
    for (let i = 1; i < distance; i++) {
      this.emit(
        from.index + i * direction,
        from.position + ((to.position - from.position) * i) / distance,
      );
    }
    this.emit(to.index, to.position);
  }

  protected onKeyDown(event: KeyboardEvent, index: number): void {
    const { position } = this.bars()[index];
    const { step, pageStep } = this.param();
    switch (event.key) {
      case 'ArrowUp':
        this.emit(index, position + step);
        break;
      case 'ArrowDown':
        this.emit(index, position - step);
        break;
      case 'PageUp':
        this.emit(index, position + pageStep);
        break;
      case 'PageDown':
        this.emit(index, position - pageStep);
        break;
      case 'Home':
        this.emit(index, 0);
        break;
      case 'End':
        this.emit(index, 1);
        break;
      case 'ArrowLeft':
      case 'ArrowRight': {
        const next = index + (event.key === 'ArrowLeft' ? -1 : 1);
        this.elements()[next]?.nativeElement.focus();
        break;
      }
      default:
        return;
    }
    event.preventDefault();
  }

  private locate(event: PointerEvent, area: HTMLElement): { index: number; position: number } {
    const rect = area.getBoundingClientRect();
    const count = this.partials().length;
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * count);
    const y = Math.min(1, Math.max(0, 1 - (event.clientY - rect.top) / rect.height));
    const { origin } = this.param();
    return {
      index: Math.min(count - 1, Math.max(0, x)),
      position: origin > 0 && Math.abs(y - origin) < SNAP ? origin : y,
    };
  }

  private emit(index: number, position: number): void {
    this.positionChange.emit({ index, position: Math.min(1, Math.max(0, position)) });
  }
}

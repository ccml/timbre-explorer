import { Injectable, computed, inject, signal } from '@angular/core';
import { Timbre } from '../timbre/timbre';
import { Tweak } from '../timbre/tweaks';
import { TimbreStore } from './timbre-store.service';

interface Step {
  /** Ce qui a été fait, et pourquoi le son change. */
  readonly explanation: string;
  readonly before: Timbre;
  readonly after: Timbre;
}

/** Applique les transformations « Rendre le son plus… », et permet de les annuler. */
@Injectable({ providedIn: 'root' })
export class TweakService {
  private readonly store = inject(TimbreStore);
  private readonly steps = signal<readonly Step[]>([]);

  /** Dernière transformation, tant que rien d'autre n'a modifié le timbre. */
  private readonly last = computed(() => {
    const step = this.steps().at(-1);
    return step?.after === this.store.timbre() ? step : undefined;
  });
  readonly message = computed(() => {
    const step = this.last();
    if (!step) {
      return '';
    }
    return step.before === step.after
      ? 'Je ne peux pas aller plus loin dans ce sens avec ce timbre.'
      : step.explanation;
  });
  readonly canUndo = computed(
    () => this.last() !== undefined && this.steps().some((s) => s.before !== s.after),
  );

  apply(tweak: Tweak): void {
    const before = this.store.timbre();
    this.replace(tweak.apply(before), tweak.explanation);
  }

  /** Remplace le timbre par un autre, annulable comme une transformation. */
  replace(after: Timbre, explanation: string): void {
    const before = this.store.timbre();
    // Les essais restés sans effet n'ont pas à être annulés.
    const kept = this.last() ? this.steps().filter((s) => s.before !== s.after) : [];
    this.steps.set([...kept, { explanation, before, after }]);
    if (after !== before) {
      this.store.replaceTimbre(after);
    }
  }

  undo(): void {
    const kept = this.last() ? this.steps().filter((s) => s.before !== s.after) : [];
    const step = kept.at(-1);
    this.steps.set(kept.slice(0, -1));
    if (step) {
      this.store.replaceTimbre(step.before);
    }
  }
}

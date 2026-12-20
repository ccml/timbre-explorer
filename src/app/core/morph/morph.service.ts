import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { ComparisonService } from '../audio/comparison.service';
import { HELD, NotePlayer } from '../audio/note-player.service';
import { IMPORTED_ID } from '../storage/draft-repository';
import { TimbreStore } from '../storage/timbre-store.service';
import { TweakService } from '../storage/tweak.service';
import { ALL_ASPECTS, MorphAspects, morphTimbre } from '../timbre/morph';
import { PRESETS } from '../timbre/presets';
import { Timbre } from '../timbre/timbre';

export const SOURCE = 'source';
export const TARGET = 'target';
export const MIX = 'mix';
/** Durée du balayage de A à B, note tenue. */
export const SWEEP_SECONDS = 6;
const SWEEP_TICK_MS = 30;

export interface MorphTarget {
  readonly id: string;
  readonly name: string;
  readonly timbre: Timbre;
}

/**
 * Morphing de votre timbre (A) vers un autre (B). Comme le parcours, il travaille
 * dans le bac à sable : rien n'est enregistré tant qu'on ne garde pas le mélange.
 */
@Injectable({ providedIn: 'root' })
export class MorphService {
  private readonly store = inject(TimbreStore);
  private readonly player = inject(NotePlayer);
  private readonly comparison = inject(ComparisonService);
  private readonly tweaker = inject(TweakService);

  private readonly source = signal<MorphTarget | undefined>(undefined);
  readonly active = computed(() => this.source() !== undefined);
  /** Votre timbre, tel qu'il était à l'ouverture. */
  readonly sourceName = computed(() => this.source()?.name ?? '');

  /** Timbres vers lesquels glisser : les timbres fournis, et l'importé. */
  readonly targets = computed<readonly MorphTarget[]>(() => {
    const imported = this.store.imported();
    const presets = PRESETS.map(({ id, timbre }) => ({ id, name: timbre.name, timbre }));
    return imported
      ? [...presets, { id: IMPORTED_ID, name: `Importé : ${imported.name}`, timbre: imported }]
      : presets;
  });
  private readonly _target = signal<MorphTarget>({
    id: PRESETS[0].id,
    name: PRESETS[0].timbre.name,
    timbre: PRESETS[0].timbre,
  });
  readonly target = this._target.asReadonly();
  private readonly _position = signal(0);
  /** 0 = A, 1 = B. */
  readonly position = this._position.asReadonly();
  private readonly _aspects = signal<MorphAspects>(ALL_ASPECTS);
  readonly aspects = this._aspects.asReadonly();
  private readonly _sweeping = signal(false);
  readonly sweeping = this._sweeping.asReadonly();
  /** Son que l'on écoute : SOURCE, TARGET, MIX, ou la note tenue. */
  readonly playing = this.player.playing;
  private sweepTimer?: ReturnType<typeof setInterval>;

  readonly mixed = computed(() => {
    const source = this.source();
    return source
      ? morphTimbre(source.timbre, this._target().timbre, this._position(), this._aspects())
      : undefined;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stopSweep());
  }

  open(): void {
    this.comparison.stop();
    this.player.stop();
    const presetId = this.store.presetId();
    const preset = this.targets().find((t) => t.id === presetId);
    const name = preset
      ? this.store.modified()
        ? `${preset.name} (modifié)`
        : preset.name
      : 'Votre timbre';
    this.source.set({ id: presetId, name, timbre: this.store.timbre() });
    // Partir vers un autre timbre que le sien.
    if (this._target().id === presetId) {
      this._target.set(this.targets().find((t) => t.id !== presetId) ?? this._target());
    }
    this._position.set(0);
    this.apply();
  }

  /** Rend votre timbre tel qu'il était. */
  close(): void {
    this.stopSweep();
    this.player.stop();
    this.source.set(undefined);
    this.store.closeSandbox();
  }

  /** Fait du mélange votre timbre ; « Annuler » le défait. */
  keep(): void {
    const mixed = this.mixed();
    const percent = Math.round(this._position() * 100);
    const name = this._target().name;
    const source = this.source()?.timbre;
    this.close();
    if (mixed && mixed !== source) {
      this.tweaker.replace(
        mixed,
        `Mélange gardé : ${percent} % vers ${name}. « Annuler » rend le timbre d’avant.`,
      );
    }
  }

  setTarget(id: string): void {
    const target = this.targets().find((t) => t.id === id);
    if (target) {
      this._target.set(target);
      this.apply();
    }
  }

  setPosition(position: number): void {
    this.stopSweep();
    this._position.set(Math.min(1, Math.max(0, position)));
    this.apply();
  }

  toggleAspect(key: keyof MorphAspects): void {
    this._aspects.update((aspects) => ({ ...aspects, [key]: !aspects[key] }));
    this.apply();
  }

  /** Écoute A, B ou le mélange, au même niveau ; relancer arrête. */
  listen(which: 'source' | 'target' | 'mix'): void {
    const source = this.source();
    const mixed = this.mixed();
    if (!source || !mixed) {
      return;
    }
    this.stopSweep();
    const timbres = { source: source.timbre, target: this._target().timbre, mix: mixed };
    void this.player.toggle({ id: which, timbre: timbres[which] });
  }

  /** Tient une note et glisse de A à B : on entend le timbre se transformer. */
  toggleSweep(): void {
    if (this._sweeping()) {
      this.stopSweep();
      this.player.stop();
      return;
    }
    this._position.set(0);
    this.apply();
    if (this.player.playing() !== HELD) {
      this.player.toggleHeld();
    }
    this._sweeping.set(true);
    const start = Date.now();
    this.sweepTimer = setInterval(() => {
      const t = (Date.now() - start) / (SWEEP_SECONDS * 1000);
      this._position.set(Math.min(1, t));
      this.apply();
      if (t >= 1) {
        this.stopSweep();
        this.player.stop();
      }
    }, SWEEP_TICK_MS);
  }

  private stopSweep(): void {
    clearInterval(this.sweepTimer);
    this.sweepTimer = undefined;
    this._sweeping.set(false);
  }

  private apply(): void {
    const mixed = this.mixed();
    if (mixed) {
      this.store.openSandbox(mixed);
    }
  }
}

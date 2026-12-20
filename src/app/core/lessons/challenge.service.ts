import { Injectable, computed, inject, signal } from '@angular/core';
import { ComparisonService } from '../audio/comparison.service';
import { NotePlayer } from '../audio/note-player.service';
import { TimbreStore } from '../storage/timbre-store.service';
import { Partial } from '../timbre/timbre';
import {
  CHALLENGE_LEVELS,
  Challenge,
  Evaluation,
  alignedTarget,
  createChallenge,
  evaluate,
} from './challenge';

export const MYSTERY = 'mystery';
export const VERSION = 'version';
/** Points perdus à chaque indice. */
export const HINT_COST = 5;
const BEST_KEY = 'timbreexplorer.challenge';

interface Result extends Evaluation {
  /** Recette du mystère, à superposer à celle de l'utilisateur. */
  readonly target: readonly Partial[];
  readonly name: string;
}

/** Défi « Retrouve le timbre ». Comme le parcours, il épargne le timbre de l'utilisateur. */
@Injectable({ providedIn: 'root' })
export class ChallengeService {
  private readonly store = inject(TimbreStore);
  private readonly player = inject(NotePlayer);
  private readonly comparison = inject(ComparisonService);

  readonly levels = CHALLENGE_LEVELS;
  private readonly challenge = signal<Challenge | undefined>(undefined);
  readonly active = computed(() => this.challenge() !== undefined);
  private readonly _level = signal(CHALLENGE_LEVELS[0]);
  readonly level = this._level.asReadonly();
  private readonly _result = signal<Result | undefined>(undefined);
  /** Absent tant que la réponse n'est pas validée. */
  readonly result = this._result.asReadonly();
  private readonly _hint = signal<Evaluation['furthest'] | 'close' | undefined>(undefined);
  readonly hint = this._hint.asReadonly();
  private readonly _hints = signal(0);
  readonly hints = this._hints.asReadonly();
  private readonly _best = signal(readBest());
  /** Meilleur score, par niveau. */
  readonly best = this._best.asReadonly();

  /** Tire un nouveau mystère, au niveau demandé ou au même. */
  start(level = this._level()): void {
    this.comparison.stop();
    this.player.stop();
    const challenge = createChallenge(level, Math.random, this.challenge()?.target.name);
    this._level.set(level);
    this._result.set(undefined);
    this._hint.set(undefined);
    this._hints.set(0);
    this.challenge.set(challenge);
    this.store.openSandbox(challenge.start);
  }

  quit(): void {
    this.player.stop();
    this.challenge.set(undefined);
    this._result.set(undefined);
    this.store.closeSandbox();
  }

  listen(which: 'mystery' | 'version' | 'both'): void {
    const challenge = this.challenge();
    if (!challenge) {
      return;
    }
    const mystery = { id: MYSTERY, timbre: challenge.target };
    const version = { id: VERSION, timbre: this.store.timbre() };
    const items = { mystery: [mystery], version: [version], both: [mystery, version] };
    void this.player.toggle(...items[which]);
  }

  toggleHeld(): void {
    this.player.toggleHeld();
  }

  /** Désigne le partiel le plus loin du compte. Gratuit s'il n'y a rien à redire. */
  askHint(): void {
    const challenge = this.challenge();
    if (challenge && !this._result()) {
      const { furthest } = evaluate(this.store.timbre(), challenge.target);
      this._hint.set(furthest ?? 'close');
      if (furthest) {
        this._hints.update((n) => n + 1);
      }
    }
  }

  submit(): void {
    const challenge = this.challenge();
    if (!challenge || this._result()) {
      return;
    }
    const version = this.store.timbre();
    const { score, furthest } = evaluate(version, challenge.target);
    const result: Result = {
      score: Math.max(0, score - HINT_COST * this._hints()),
      furthest,
      target: alignedTarget(version, challenge.target),
      name: challenge.target.name,
    };
    this._result.set(result);
    const { id } = this._level();
    if (result.score > (this._best()[id] ?? -1)) {
      this._best.update((best) => ({ ...best, [id]: result.score }));
      writeBest(this._best());
    }
  }
}

function readBest(): Readonly<Record<string, number>> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(BEST_KEY) ?? '{}');
    if (typeof stored !== 'object' || stored === null) {
      return {};
    }
    return Object.fromEntries(
      Object.entries(stored).filter(([, v]) => typeof v === 'number' && v >= 0 && v <= 100),
    );
  } catch {
    return {};
  }
}

function writeBest(best: Readonly<Record<string, number>>): void {
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(best));
  } catch {
    /* stockage indisponible : score non mémorisé */
  }
}

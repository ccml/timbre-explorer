import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { ComparisonService } from '../audio/comparison.service';
import { NotePlayer } from '../audio/note-player.service';
import { TimbreStore } from '../storage/timbre-store.service';
import { LESSONS, LessonSound } from './lessons';

const STEP_KEY = 'timbreexplorer.tour';

/** Identifiant d'écoute du timbre réglé par l'utilisateur. */
const VERSION = 'version';

/**
 * Parcours « Découvrir ». Il travaille sur un timbre provisoire : celui de
 * l'utilisateur est mis de côté, et rendu intact à la sortie.
 */
@Injectable({ providedIn: 'root' })
export class TourService {
  private readonly player = inject(NotePlayer);
  private readonly store = inject(TimbreStore);
  private readonly comparison = inject(ComparisonService);

  readonly lessons = LESSONS;
  private readonly _index = signal<number | undefined>(undefined);
  /** Étape ouverte ; undefined hors du parcours. */
  readonly index = this._index.asReadonly();
  readonly lesson = computed(() => {
    const index = this._index();
    return index === undefined ? undefined : LESSONS[index];
  });

  /** Son de l'étape que l'on entend, « version » ou HELD. */
  readonly playing = this.player.playing;

  /** Sons écoutés, par étape. */
  private readonly heard = signal<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
  private readonly reached = signal<ReadonlySet<string>>(new Set());
  /** Étape réussie : son explication s'affiche, et reste affichée. */
  readonly done = computed(() => this.reached().has(this.lesson()?.id ?? ''));

  constructor() {
    effect(() => {
      const lesson = this.lesson();
      const heard = this.heard().get(lesson?.id ?? '') ?? new Set();
      if (lesson?.isDone(this.store.timbre(), heard)) {
        this.reached.update((ids) => (ids.has(lesson.id) ? ids : new Set([...ids, lesson.id])));
      }
    });
  }

  /** Ouvre le parcours, à l'étape où on l'avait quitté. */
  start(): void {
    this.comparison.stop();
    this.goTo(readStep());
  }

  goTo(index: number): void {
    const lesson = LESSONS[index];
    if (!lesson) {
      return;
    }
    this.player.stop();
    this.store.openSandbox(lesson.start);
    this._index.set(index);
    writeStep(index);
  }

  /** Quitte le parcours, en gardant l'étape pour y revenir. */
  quit(): void {
    this.player.stop();
    this._index.set(undefined);
    this.store.closeSandbox();
  }

  /** Quitte après la dernière étape : on recommencera du début. */
  finish(): void {
    this.quit();
    writeStep(0);
  }

  /** Affiche la recette d'un son et le joue ; un second clic l'arrête. */
  async listen({ id, timbre }: LessonSound): Promise<void> {
    const lesson = this.lesson();
    if (this.playing() !== id) {
      this.store.openSandbox(timbre);
    }
    // Après l'écoute seulement : l'explication ne doit pas la devancer.
    if ((await this.player.toggle({ id, timbre })) && lesson) {
      this.markHeard(lesson.id, id);
    }
  }

  /** Joue le timbre tel que l'utilisateur l'a réglé. */
  listenToVersion(): void {
    void this.player.toggle({ id: VERSION, timbre: this.store.timbre() });
  }

  /** Tient la note pendant les réglages, qui s'entendent aussitôt. */
  toggleHeld(): void {
    this.player.toggleHeld();
  }

  private markHeard(lesson: string, sound: string): void {
    this.heard.update((all) =>
      new Map(all).set(lesson, new Set([...(all.get(lesson) ?? []), sound])),
    );
  }
}

function readStep(): number {
  try {
    const step = Number(localStorage.getItem(STEP_KEY));
    return LESSONS[step] ? step : 0;
  } catch {
    return 0;
  }
}

function writeStep(index: number): void {
  try {
    localStorage.setItem(STEP_KEY, String(index));
  } catch {
    /* stockage indisponible : on recommencera du début */
  }
}

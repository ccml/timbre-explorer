import { DOCUMENT, DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { PartialParam } from '../timbre/partial-params';
import { PRESETS } from '../timbre/presets';
import { withRatio } from '../timbre/ratio';
import {
  EnvelopeParam,
  NoiseParam,
  Partial,
  Timbre,
  sameSound,
  withEnvelope,
  withNoise,
  withPartial,
  withPartialCount,
} from '../timbre/timbre';
import { Draft, DraftRepository, IMPORTED_ID, ImportedSound } from './draft-repository';

const SAVE_DELAY = 300;

/** Timbre de départ : celui qui a été importé, ou un timbre fourni. */
function originOf(id: string, imported: Timbre | undefined): { id: string; timbre: Timbre } {
  return id === IMPORTED_ID && imported
    ? { id, timbre: imported }
    : (PRESETS.find((p) => p.id === id) ?? PRESETS[0]);
}

/** Timbre en cours d'édition, enregistré automatiquement. */
@Injectable({ providedIn: 'root' })
export class TimbreStore {
  private readonly repository = new DraftRepository();
  private readonly draft = signal<Draft>({
    presetId: PRESETS[0].id,
    timbre: PRESETS[0].timbre,
  });
  /** Timbre provisoire du parcours « Découvrir » : jamais enregistré. */
  private readonly sandbox = signal<Timbre | undefined>(undefined);
  private readonly sound = signal<ImportedSound | undefined>(undefined);
  /** Partiels retirés depuis l'ouverture du timbre : les rajouter les rend tels quels. */
  private spare: readonly Partial[] = [];
  private touched = false;
  private timer?: ReturnType<typeof setTimeout>;

  readonly timbre = computed(() => this.sandbox() ?? this.draft().timbre);
  readonly presetId = computed(() => this.draft().presetId);
  readonly imported = computed(() => this.draft().imported);
  /** Timbre de départ : fourni, ou tel qu'importé. */
  readonly origin = computed(() => originOf(this.presetId(), this.imported()).timbre);
  /** Son d'origine, quand le timbre ouvert en est issu. */
  readonly original = computed(() => (this.presetId() === IMPORTED_ID ? this.sound() : undefined));
  readonly modified = computed(() => !sameSound(this.timbre(), this.origin()));

  constructor() {
    const doc = inject(DOCUMENT);
    // Une PWA mise en arrière-plan peut être fermée sans autre avertissement.
    const onHidden = () => {
      if (doc.visibilityState === 'hidden') {
        this.flush();
      }
    };
    doc.addEventListener('visibilitychange', onHidden);
    inject(DestroyRef).onDestroy(() => {
      doc.removeEventListener('visibilitychange', onHidden);
      this.flush();
    });
    void this.restore();
  }

  loadPreset(id: string): void {
    const origin = originOf(id, this.imported());
    this.spare = [];
    this.update({ ...this.draft(), presetId: origin.id, timbre: origin.timbre });
  }

  /** Remplace le timbre importé précédent, et l'ouvre. */
  loadImported(timbre: Timbre, sound: ImportedSound): void {
    const draft: Draft = { presetId: IMPORTED_ID, timbre, imported: timbre };
    this.touched = true;
    this.spare = [];
    clearTimeout(this.timer);
    this.timer = undefined;
    this.draft.set(draft);
    this.sound.set(sound);
    this.repository
      .saveImport(draft, sound)
      .catch((error: unknown) => console.warn('Enregistrement du son impossible', error));
  }

  /** Travaille sur un autre timbre ; celui de l'utilisateur est mis de côté. */
  openSandbox(timbre: Timbre): void {
    this.sandbox.set(timbre);
  }

  /** Rend le timbre de l'utilisateur, tel qu'il était. */
  closeSandbox(): void {
    this.sandbox.set(undefined);
  }

  /** Revient au timbre de départ. */
  reset(): void {
    this.loadPreset(this.presetId());
  }

  /** Remplace le timbre en cours par une version transformée. */
  replaceTimbre(timbre: Timbre): void {
    this.setTimbre(timbre);
  }

  setPartialParam(param: PartialParam, index: number, position: number): void {
    const partial = this.timbre().partials[index];
    if (partial) {
      this.setTimbre(withPartial(this.timbre(), index, param.withPosition(partial, position)));
    }
  }

  setPartialRatio(index: number, ratio: number): void {
    this.setTimbre(withRatio(this.timbre(), index, ratio));
  }

  setPartialCount(count: number): void {
    const { timbre, spare } = withPartialCount(this.timbre(), count, this.spare);
    this.spare = spare;
    this.setTimbre(timbre);
  }

  setEnvelope(param: EnvelopeParam, value: number): void {
    this.setTimbre(withEnvelope(this.timbre(), param, value));
  }

  setNoise(param: NoiseParam, value: number): void {
    this.setTimbre(withNoise(this.timbre(), param, value));
  }

  private setTimbre(timbre: Timbre): void {
    if (this.sandbox()) {
      this.sandbox.set(timbre);
      return;
    }
    this.update({ ...this.draft(), timbre });
  }

  private update(draft: Draft): void {
    this.touched = true;
    this.draft.set(draft);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), SAVE_DELAY);
  }

  private flush(): void {
    if (this.timer === undefined) {
      return;
    }
    clearTimeout(this.timer);
    this.timer = undefined;
    this.repository
      .save(this.draft())
      .catch((error: unknown) => console.warn('Enregistrement du timbre impossible', error));
  }

  private async restore(): Promise<void> {
    try {
      const [saved, sound] = await Promise.all([
        this.repository.load(),
        this.repository.loadSound(),
      ]);
      // Une modification faite pendant la lecture l'emporte.
      if (saved && !this.touched) {
        this.draft.set(saved);
        this.sound.set(sound);
      }
    } catch (error) {
      console.warn('Relecture du timbre impossible', error);
    }
  }
}

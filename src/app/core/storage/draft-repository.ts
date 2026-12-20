import { Timbre, parseTimbre } from '../timbre/timbre';

/** Identifiant du timbre importé, à côté de ceux des timbres fournis. */
export const IMPORTED_ID = 'import';

/** Timbre en cours d'édition et timbre dont il est parti. */
export interface Draft {
  /** Timbre fourni, ou IMPORTED_ID. */
  readonly presetId: string;
  readonly timbre: Timbre;
  /** Dernier timbre importé, tel qu'analysé. */
  readonly imported?: Timbre;
}

/** Note d'origine du timbre importé, gardée pour la comparaison. */
export interface ImportedSound {
  readonly samples: Float32Array;
  readonly sampleRate: number;
  readonly frequency: number;
  /** Durée de la note avant son relâchement, en secondes. */
  readonly held: number;
}

const DB_NAME = 'timbreexplorer';
const DB_VERSION = 1;
const STORE = 'drafts';
const CURRENT = 'current';
const SOUND = 'imported-sound';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Brouillon conservé dans IndexedDB : rien ne quitte l'appareil. */
export class DraftRepository {
  private db?: Promise<IDBDatabase>;

  private async store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
    this.db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return (await this.db).transaction(STORE, mode).objectStore(STORE);
  }

  async load(): Promise<Draft | undefined> {
    const data: unknown = await request((await this.store('readonly')).get(CURRENT));
    if (typeof data !== 'object' || data === null) {
      return undefined;
    }
    const { presetId, timbre, imported } = data as Record<string, unknown>;
    const parsed = parseTimbre(timbre);
    return parsed && typeof presetId === 'string'
      ? { presetId, timbre: parsed, imported: parseTimbre(imported) }
      : undefined;
  }

  async loadSound(): Promise<ImportedSound | undefined> {
    const data: unknown = await request((await this.store('readonly')).get(SOUND));
    if (typeof data !== 'object' || data === null) {
      return undefined;
    }
    const { samples, sampleRate, frequency, held } = data as Record<string, unknown>;
    return samples instanceof Float32Array &&
      samples.length > 0 &&
      [sampleRate, frequency, held].every((v) => typeof v === 'number' && v > 0)
      ? (data as ImportedSound)
      : undefined;
  }

  /** Timbre importé et son d'origine, dans une même transaction : jamais dépareillés. */
  async saveImport(draft: Draft, sound: ImportedSound): Promise<void> {
    const store = await this.store('readwrite');
    await Promise.all([request(store.put(draft, CURRENT)), request(store.put(sound, SOUND))]);
  }

  async save(draft: Draft): Promise<void> {
    await request((await this.store('readwrite')).put(draft, CURRENT));
  }
}

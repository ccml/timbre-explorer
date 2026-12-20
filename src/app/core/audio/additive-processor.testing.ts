import { vi } from 'vitest';
import { Envelope, Timbre } from '../timbre/timbre';
import { timbreMessage } from './timbre-message';

export const SAMPLE_RATE = 48000;
const BLOCK = 128;

interface Processor {
  port: { onmessage: (event: { data: unknown }) => void };
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

let ProcessorClass: new () => Processor;

/** Charge le vrai processeur servi au navigateur. À appeler dans beforeAll. */
export async function loadProcessor(): Promise<void> {
  vi.stubGlobal('sampleRate', SAMPLE_RATE);
  vi.stubGlobal(
    'AudioWorkletProcessor',
    class {
      port = {};
    },
  );
  vi.stubGlobal('registerProcessor', (_name: string, type: new () => Processor) => {
    ProcessorClass = type;
  });
  // @ts-expect-error Fichier JavaScript servi tel quel, sans déclaration de types.
  await import('../../../../public/worklets/additive-processor.js');
}

export const ORGAN: Envelope = { attack: 0.002, decay: 0.01, sustain: 1, release: 0.05 };

/** Un partiel suit `envelope`, sauf pour les valeurs qu'il précise. */
export type TestPartial = { ratio: number; level: number } & { [K in keyof Envelope]?: number };

export function create(partials: readonly TestPartial[], envelope = ORGAN) {
  return start({ type: 'timbre', partials: partials.map((p) => ({ ...envelope, ...p })) });
}

/** Joue un timbre complet, bruit compris. */
export const createTimbre = (timbre: Timbre) => start(timbreMessage(timbre));

function start(message: unknown) {
  const processor = new ProcessorClass();
  const send = (data: unknown) => processor.port.onmessage({ data });
  send(message);
  return {
    send,
    noteOn: (note: number, frequency: number) =>
      send({ type: 'noteOn', note, frequency, velocity: 1 }),
    render(seconds: number): Float32Array {
      const blocks = Math.ceil((seconds * SAMPLE_RATE) / BLOCK);
      const out = new Float32Array(blocks * BLOCK);
      for (let b = 0; b < blocks; b++) {
        processor.process([], [[out.subarray(b * BLOCK, (b + 1) * BLOCK)]]);
      }
      return out;
    },
  };
}

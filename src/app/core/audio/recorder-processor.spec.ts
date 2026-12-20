import { beforeAll, describe, expect, it, vi } from 'vitest';

const SAMPLE_RATE = 48000;
const BLOCK = 128;

interface Message {
  readonly type: 'done';
  readonly samples: Float32Array;
  readonly length: number;
}

interface Recorder {
  port: { onmessage: (event: { data: unknown }) => void; postMessage(message: Message): void };
  process(inputs: Float32Array[][]): boolean;
}

let RecorderClass: new (options: unknown) => Recorder;

/** Charge le vrai processeur servi au navigateur. */
beforeAll(async () => {
  vi.stubGlobal('sampleRate', SAMPLE_RATE);
  vi.stubGlobal(
    'AudioWorkletProcessor',
    class {
      port = { postMessage: () => undefined };
    },
  );
  vi.stubGlobal('registerProcessor', (_name: string, type: new () => Recorder) => {
    RecorderClass = type;
  });
  // @ts-expect-error Fichier JavaScript servi tel quel, sans déclaration de types.
  await import('../../../../public/worklets/recorder-processor.js');
});

function create(seconds: number) {
  const recorder = new RecorderClass({ processorOptions: { seconds } });
  const received: Message[] = [];
  recorder.port.postMessage = (message) => received.push(message);
  const block = (...channels: number[]) =>
    recorder.process([channels.map((value) => new Float32Array(BLOCK).fill(value))]);
  const stop = () => recorder.port.onmessage({ data: { type: 'stop' } });
  return { recorder, received, block, stop };
}

describe('enregistreur', () => {
  it('mélange les voies et rend ce qui a été joué à l’arrêt', () => {
    const { received, block, stop } = create(1);
    block(0.5, -0.1);
    block(0.2);
    stop();
    expect(received).toHaveLength(1);
    const { samples, length } = received[0];
    expect(length).toBe(2 * BLOCK);
    expect(samples[0]).toBeCloseTo(0.2, 6);
    expect(samples[BLOCK]).toBeCloseTo(0.2, 6);
  });

  it('s’arrête seul quand la durée maximale est atteinte', () => {
    const seconds = 0.01;
    const { received, block } = create(seconds);
    const capacity = Math.ceil(seconds * SAMPLE_RATE);
    let running = true;
    for (let i = 0; i < 10 && running; i++) {
      running = block(0.3);
    }
    expect(running).toBe(false);
    expect(received).toHaveLength(1);
    expect(received[0].length).toBe(capacity);
    expect(received[0].samples[capacity - 1]).toBeCloseTo(0.3, 6);
  });

  it('ne rend le son qu’une fois', () => {
    const { received, block, stop } = create(1);
    block(0.1);
    stop();
    stop();
    expect(block(0.1)).toBe(false);
    expect(received).toHaveLength(1);
  });

  it('attend une entrée sans rien enregistrer', () => {
    const { recorder, received, stop } = create(1);
    expect(recorder.process([[]])).toBe(true);
    stop();
    expect(received[0].length).toBe(0);
  });
});

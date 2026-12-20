import { Timbre, partialEnvelope } from '../timbre/timbre';

const MAX_RELEASE = 2;

/** Temps laissé au relâchement le plus long, borné. */
export const releaseSeconds = ({ partials, envelope }: Timbre): number =>
  Math.min(
    MAX_RELEASE,
    Math.max(...partials.map(({ factors }) => partialEnvelope(envelope, factors).release)),
  );

/** Attend, ou rend la main dès l'interruption. */
export function wait(seconds: number, aborted: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (aborted.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      aborted.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, seconds * 1000);
    aborted.addEventListener('abort', done);
  });
}

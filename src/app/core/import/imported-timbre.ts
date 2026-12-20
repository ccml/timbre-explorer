import { AnalysisFailure, NoteAnalysis } from '../dsp/analyze-note';
import { TIMBRE_VERSION, Timbre } from '../timbre/timbre';

const MAX_NAME = 40;

export const FAILURE_MESSAGES: Readonly<Record<AnalysisFailure, string>> = {
  silence: 'Ce fichier est silencieux.',
  'too-short': 'Ce son est trop court pour être analysé.',
  'no-pitch':
    'Aucune hauteur nette trouvée. Choisissez un fichier contenant une seule note, sans accompagnement.',
};

/** « Flûte la3.wav » -> « Flûte la3 ». */
export function nameFromFile(fileName: string): string {
  const name = fileName.replace(/\.[^.]+$/, '').trim() || 'Son importé';
  return name.length > MAX_NAME ? `${name.slice(0, MAX_NAME - 1)}…` : name;
}

export function toTimbre(name: string, analysis: Extract<NoteAnalysis, { ok: true }>): Timbre {
  return {
    version: TIMBRE_VERSION,
    name,
    partials: analysis.partials,
    envelope: analysis.envelope,
    noise: analysis.noise,
  };
}

/** Mélange les voies en une seule. */
export function toMono(channels: readonly Float32Array[]): Float32Array {
  const mono = new Float32Array(channels[0]?.length ?? 0);
  for (const channel of channels) {
    for (let i = 0; i < mono.length; i++) {
      mono[i] += channel[i] / channels.length;
    }
  }
  return mono;
}

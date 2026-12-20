import { AnalysisFailure, NoteAnalysis } from '../dsp/analyze-note';
import { TIMBRE_VERSION, Timbre } from '../timbre/timbre';

const MAX_NAME = 40;

/** D'où vient le son : un fichier choisi ou le micro. */
export type SoundSource = 'file' | 'microphone';

export const FAILURE_MESSAGES: Readonly<Record<SoundSource, Record<AnalysisFailure, string>>> = {
  file: {
    silence: 'Ce fichier est silencieux.',
    'too-short': 'Ce son est trop court pour être analysé.',
    'no-pitch':
      'Aucune hauteur nette trouvée. Choisissez un fichier contenant une seule note, sans accompagnement.',
  },
  microphone: {
    silence: 'Le micro n’a rien entendu. Vérifiez qu’il est branché et que son volume est ouvert.',
    'too-short': 'L’enregistrement est trop court : tenez la note un peu plus longtemps.',
    'no-pitch':
      'Aucune hauteur nette trouvée. Jouez une seule note, dans un endroit calme, puis réessayez.',
  },
};

/** Remarque ajoutée quand le son s'arrête avant la fin de la note. */
export const NO_RELEASE: Readonly<Record<SoundSource, string>> = {
  file: 'Le fichier ne contient pas le relâchement de la note : il est réglé à 200 ms.',
  microphone:
    'L’enregistrement s’est arrêté avant la fin de la note : le relâchement est réglé à 200 ms.',
};

/** « Micro 21 h 05 » : l'heure distingue deux enregistrements. */
export function recordingName(date: Date): string {
  return `Micro ${date.getHours()} h ${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * Explique un refus d'ouvrir le micro (nom de l'erreur de getUserMedia).
 * @param forbidden le micro est interdit par la politique du site (en-tête du serveur).
 */
export function microphoneError(name: string | undefined, forbidden: boolean): string {
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return forbidden
        ? 'Ce site n’a pas le droit d’utiliser le micro (réglage du serveur).'
        : 'L’accès au micro a été refusé. Autorisez-le dans les réglages du site, puis réessayez.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Aucun micro n’a été trouvé. Branchez-en un, puis réessayez.';
    case 'NotReadableError':
    case 'AbortError':
      return 'Le micro est occupé par une autre application, ou n’a pas pu démarrer.';
    default:
      return 'Le micro n’a pas pu être ouvert.';
  }
}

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

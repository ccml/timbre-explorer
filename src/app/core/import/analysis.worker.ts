/// <reference lib="webworker" />
import { analyzeNote } from '../dsp/analyze-note';

/** Analyse hors du thread principal : l'interface et le jeu restent fluides. */
export interface AnalysisRequest {
  readonly samples: Float32Array;
  readonly sampleRate: number;
}

addEventListener('message', ({ data }: MessageEvent<AnalysisRequest>) => {
  postMessage(analyzeNote(data.samples, data.sampleRate));
});

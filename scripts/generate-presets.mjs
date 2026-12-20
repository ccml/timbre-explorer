/**
 * Régénère src/app/core/timbre/recorded-presets.ts : analyse, avec le code de
 * l'import, une note par instrument, prise dans les banques de MyPianoTool ou dans
 * samples/ (voir samples/LICENCE.txt). À relancer (sur Mac, pour
 * `afconvert`) quand l'analyse ou le format du timbre change :
 *
 *   node scripts/generate-presets.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { format, resolveConfig } from 'prettier';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PIANO_TOOL = '../site_music/mypianotool/src/assets';
const OUTPUT = join(ROOT, 'src/app/core/timbre/recorded-presets.ts');
const SAMPLE_RATE = 48000;

/**
 * Notes choisies parce que la synthèse s'y rapproche le plus de l'enregistrement.
 * Le cor (samples/cor) n'y gagnait rien de net, et les lames ne sont pas
 * harmoniques : ces timbres restent écrits à la main dans presets.ts.
 */
const SOURCES = [
  { id: 'piano', name: 'Piano à queue', file: `${PIANO_TOOL}/piano/MF A#2.m4a` },
  {
    id: 'piano-droit',
    name: 'Piano droit',
    file: `${PIANO_TOOL}/piano-droit/piano-droit-054.flac`,
  },
  // Son de synthèse, donc sans bruit : ce que l'analyse prend pour un choc vient
  // de ses partiels non harmoniques.
  {
    id: 'piano-fm',
    name: 'Piano électrique',
    file: `${PIANO_TOOL}/piano-fm/piano-fm-060.flac`,
    noise: false,
  },
  { id: 'clavecin', name: 'Clavecin', file: `${PIANO_TOOL}/clavecin/clavecin-068.flac` },
  { id: 'accordeon', name: 'Accordéon', file: `${PIANO_TOOL}/accordeon/accordeon-067.flac` },
  { id: 'guitare', name: 'Guitare', file: `${PIANO_TOOL}/guitare/guitare-061.flac` },
  { id: 'hautbois', name: 'Hautbois', file: 'samples/hautbois/Oboe_Sus_F3_v3_Main.wav' },
  { id: 'basson', name: 'Basson', file: 'samples/basson/PSBassoon_G2_v2_1.wav' },
  {
    id: 'saxophone',
    name: 'Saxophone',
    file: 'samples/saxophone/BrettTenor_NV_Main_C3_vl3_rr1.wav',
  },
  {
    id: 'trompette',
    name: 'Trompette',
    file: 'samples/trompette/Sum_SHTrumpet_sus_A#3_v3_rr1.wav',
  },
  { id: 'violon', name: 'Violon', file: 'samples/violon/LLVln_ArcoVib_A4_f.wav' },
  { id: 'violoncelle', name: 'Violoncelles', file: 'samples/violoncelle/susvib_D2_v3_1.wav' },
  // L'archet s'arrête avant la fin du fichier : la suite fausserait l'enveloppe.
  {
    id: 'contrebasse',
    name: 'Contrebasse',
    file: 'samples/contrebasse/BKCtbss_SusNV_E1_v3_rr1.wav',
    seconds: 5,
  },
  { id: 'harpe', name: 'Harpe', file: 'samples/harpe/KSHarp_A2_mf1.wav' },
  { id: 'flute', name: 'Flûte', file: 'samples/flute/LDFlute_susNV_A3_v3_1.wav' },
  {
    id: 'flute-a-bec',
    name: 'Flûte à bec',
    file: 'samples/flute-a-bec/AltRecorder_Sus_F#4_rr1_Main.wav',
  },
  { id: 'piccolo', name: 'Piccolo', file: 'samples/piccolo/piccolo_G5_sustain1.wav' },
  // Le fichier coupe la note net (le relâchement est enregistré à part) : sans la
  // fin, l'analyse garde le relâchement par défaut au lieu de 10 ms.
  {
    id: 'ocarina',
    name: 'Ocarina',
    file: 'samples/ocarina/StdOcarina_Sus_A4.wav',
    seconds: 5.5,
  },
  {
    id: 'clarinette',
    name: 'Clarinette',
    file: 'samples/clarinette/DCClar_susLong_F3_v3_rr1_sum.wav',
  },
  // Ses 32 partiels forts s'additionnent : sans cela, une seule note saturerait.
  {
    id: 'harmonica',
    name: 'Harmonica',
    file: 'samples/harmonica/Hohner-Special20_Normal_C4.wav',
    gain: 0.6,
  },
  { id: 'trombone', name: 'Trombone', file: 'samples/trombone/tenortbn_sus_A#1_v2_1.wav' },
  { id: 'tuba', name: 'Tuba', file: 'samples/tuba/Tuba3_sus_F1_v2_rr1_Mid.wav' },
];

const work = mkdtempSync(join(tmpdir(), 'timbre-'));
try {
  const bundle = join(work, 'analyze.mjs');
  await build({
    entryPoints: [join(ROOT, 'src/app/core/dsp/analyze-note.ts')],
    bundle: true,
    format: 'esm',
    outfile: bundle,
    logLevel: 'warning',
  });
  const { analyzeNote } = await import(pathToFileURL(bundle).href);

  const entries = SOURCES.map(({ id, name, file, noise = true, seconds = Infinity, gain = 1 }) => {
    const wav = join(work, `${id}.wav`);
    const options = ['-f', 'WAVE', '-d', `LEF32@${SAMPLE_RATE}`, '-c', '1'];
    execFileSync('afconvert', [...options, join(ROOT, file), wav]);
    const result = analyzeNote(readWav(wav).slice(0, seconds * SAMPLE_RATE), SAMPLE_RATE);
    if (!result.ok) {
      throw new Error(`${file} : ${result.reason}`);
    }
    const { partials, envelope } = result;
    const rows = partials.map(({ ratio, level, factors: f }) =>
      [ratio, level * gain, f.attack, f.decay, f.sustain, f.release].map(round),
    );
    const { attackLevel, breathLevel } = result.noise;
    const scaled = {
      ...result.noise,
      attackLevel: attackLevel * gain,
      breathLevel: breathLevel * gain,
    };
    const noiseText = noise ? JSON.stringify(rounded(scaled)) : 'NO_NOISE';
    return `// ${basename(file)}
      recorded(${JSON.stringify(id)}, ${JSON.stringify(name)},
      ${JSON.stringify(rounded(envelope))}, ${noiseText}, ${JSON.stringify(rows)})`;
  });

  const source = `// Fichier généré par scripts/generate-presets.mjs : ne pas le modifier à la main.
import { Envelope, NO_NOISE, Noise, TIMBRE_VERSION, Timbre } from './timbre';

/**
 * Timbres tirés d'enregistrements du domaine public : Splendid Grand Piano
 * (Akai), FreePats (piano droit, piano électrique, accordéon, guitare), VCSL
 * (clavecin, saxophone, harpe, flûte à bec, ocarina, harmonica) et VSCO 2 (flûte,
 * piccolo, clarinette, hautbois, basson, trompette, trombone, tuba, cordes frottées).
 */

/** Rapport, niveau, puis facteurs d'attaque, de déclin, de maintien et de relâchement. */
type Row = readonly [number, number, number, number, number, number];

const recorded = (
  id: string,
  name: string,
  envelope: Envelope,
  noise: Noise,
  rows: readonly Row[],
): { id: string; timbre: Timbre } => ({
  id,
  timbre: {
    version: TIMBRE_VERSION,
    name,
    partials: rows.map(([ratio, level, attack, decay, sustain, release]) => ({
      ratio,
      level,
      factors: { attack, decay, sustain, release },
    })),
    envelope,
    noise,
  },
});

export const RECORDED_PRESETS = [${entries.join(',\n')}];
`;
  writeFileSync(
    OUTPUT,
    await format(source, { ...(await resolveConfig(OUTPUT)), parser: 'typescript' }),
  );
  console.log(`${SOURCES.length} timbres écrits dans ${OUTPUT}`);
} finally {
  rmSync(work, { recursive: true });
}

function round(value) {
  return Number(value.toPrecision(5));
}

function rounded(object) {
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [key, round(value)]));
}

/** Lit un WAV mono en flottants 32 bits. */
function readWav(path) {
  const bytes = readFileSync(path);
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(at + 4);
    const start = bytes.byteOffset + at + 8;
    if (bytes.toString('latin1', at, at + 4) === 'data') {
      const length = Math.min(size, bytes.length - at - 8) & ~3;
      return new Float32Array(bytes.buffer.slice(start, start + length));
    }
    at += 8 + size + (size & 1);
  }
  throw new Error(`${path} : pas de données audio`);
}

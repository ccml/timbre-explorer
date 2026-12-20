import { GLOSSARY, TermKey } from './glossary';

export interface Segment {
  readonly text: string;
  /** Mot expliqué dans le lexique. */
  readonly term?: TermKey;
}

/** Découpe un texte où « [mots affichés|terme] » renvoie au lexique. */
export function parseRichText(source: string): readonly Segment[] {
  return source
    .split(/(\[[^\]]+\])/)
    .filter((part) => part !== '')
    .map((part) => {
      if (!part.startsWith('[')) {
        return { text: part };
      }
      const [text, term] = part.slice(1, -1).split('|');
      if (!isTerm(term)) {
        throw new Error(`Terme absent du lexique : ${part}`);
      }
      return { text, term };
    });
}

const isTerm = (key: string | undefined): key is TermKey =>
  key !== undefined && Object.hasOwn(GLOSSARY, key);

/** Mots techniques de l'application, expliqués en une ou deux phrases. */
export interface Term {
  readonly title: string;
  readonly definition: string;
}

export const GLOSSARY = {
  timbre: {
    title: 'Timbre',
    definition:
      'Ce qui distingue deux sons de même hauteur, de même force et de même durée. On l’appelle souvent la couleur du son.',
  },
  partiel: {
    title: 'Partiel',
    definition:
      'Un des sons simples dont l’addition forme un son. Chaque partiel a sa fréquence et sa force : ici, une barre.',
  },
  harmonique: {
    title: 'Harmonique',
    definition:
      'Partiel dont la fréquence est un multiple entier de celle de la note : 2 fois, 3 fois, 4 fois…',
  },
  fondamentale: {
    title: 'Fondamentale',
    definition: 'Le partiel × 1, dont la fréquence est celle de la note.',
  },
  enveloppe: {
    title: 'Enveloppe',
    definition:
      'L’évolution de la force du son dans le temps : il apparaît (attaque), faiblit (déclin), se maintient, puis s’éteint (relâchement).',
  },
  bruit: {
    title: 'Bruit',
    definition:
      'La part du son qui n’a pas de hauteur : le choc d’un marteau au début de la note, ou le souffle d’un musicien.',
  },
  onde: {
    title: 'Forme d’onde',
    definition:
      'Le dessin de la vibration de l’air au fil du temps. Le même motif se répète à chaque période de la note.',
  },
  spectrogramme: {
    title: 'Spectrogramme',
    definition:
      'Les partiels au fil du temps : chacun trace un trait horizontal à sa fréquence, plus clair quand il est fort. On le voit apparaître puis s’éteindre.',
  },
  morphing: {
    title: 'Morphing',
    definition:
      'Passage progressif d’un timbre à un autre : chaque partiel glisse de son niveau dans le premier à son niveau dans le second. On cherche le moment où l’oreille bascule d’un instrument à l’autre.',
  },
} as const satisfies Record<string, Term>;

export type TermKey = keyof typeof GLOSSARY;

// The pixel logo: the "BC" mark, and the wordmark (BUILD over CRITICALLY, on a 5×7 grid per letter).
// The header uses both (src/components/Mark.astro and Wordmark.astro); the social preview images
// (src/lib/og.ts) use the wordmark. The favicon (public/favicon.svg) is a hand-written copy of the mark.

const GLYPHS: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  I: ['###', '.#.', '.#.', '.#.', '.#.', '.#.', '###'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
};

/** Pixel rows for a word, one empty column between letters. `mark` fills the pixels. */
function word(text: string, mark: string): string[] {
  return Array.from({ length: 7 }, (_, y) =>
    [...text].map((letter) => GLYPHS[letter][y].replaceAll('#', mark)).join('.'),
  );
}

const top = word('BUILD', 'i');
const bottom = word('CRITICALLY', 'a');
const width = Math.max(top[0].length, bottom[0].length);
const LINE_GAP = 2;

/** Rows of the wordmark: `i` = ink (text colour), `a` = accent (red), `.` = empty. */
export const WORDMARK: string[] = [
  ...top,
  ...Array.from({ length: LINE_GAP }, () => ''),
  ...bottom,
].map((row) => row.padEnd(width, '.'));

export const WORDMARK_WIDTH = width;
export const WORDMARK_HEIGHT = WORDMARK.length;

/** Rows of the "BC" mark, with the same marks as `WORDMARK`. Keep public/favicon.svg in sync. */
export const MARK: string[] = [
  'iii..aa.',
  'i..ia..a',
  'i..ia...',
  'iii.a...',
  'i..ia...',
  'i..ia..a',
  'iii..aa.',
];

export interface Run {
  x: number;
  y: number;
  length: number;
  mark: 'i' | 'a';
}

/** Horizontal runs of same-coloured pixels, so each run can be drawn as one rectangle. */
export function pixelRuns(rows: string[]): Run[] {
  const runs: Run[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const mark = row[x];
      let end = x;
      while (end < row.length && row[end] === mark) end++;
      if (mark === 'i' || mark === 'a') runs.push({ x, y, length: end - x, mark });
      x = end;
    }
  });
  return runs;
}

/** SVG path data for all the pixels of one colour. */
export const pixelPath = (rows: string[], mark: Run['mark']) =>
  pixelRuns(rows)
    .filter((run) => run.mark === mark)
    .map(({ x, y, length }) => `M${x} ${y}h${length}v1h-${length}z`)
    .join('');

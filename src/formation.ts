// Where each man stands in a formation, relative to its middle.
export const FORMATIONS = ['line', 'column', 'square', 'skirmish'] as const;
export type Formation = (typeof FORMATIONS)[number];

/** `ahead` and `side` are distances from the middle; `turn` is added to the formation's heading. */
export interface Slot { ahead: number; side: number; turn: number; rank: number }

const COLUMN_FILES = 4;

export function formationSlots(count: number, formation: Formation, spacing: number): Slot[] {
  if (formation === 'square' && count >= 8) return squareSlots(count, spacing * 0.85);
  if (formation === 'skirmish') return skirmishSlots(count, spacing * 2.2);
  const files = formation === 'column' ? Math.min(COLUMN_FILES, count) : count;
  const ranks = Math.ceil(count / files);
  return Array.from({ length: count }, (_, i) => {
    const rank = Math.floor(i / files);
    const inRank = rank === ranks - 1 ? count - rank * files : files;
    return {
      ahead: ((ranks - 1) / 2 - rank) * spacing * 1.25,
      side: ((i % files) - (inRank - 1) / 2) * spacing,
      turn: 0,
      rank,
    };
  });
}

/** Two loose ranks, the second covering the gaps in the first. */
function skirmishSlots(count: number, spacing: number): Slot[] {
  return Array.from({ length: count }, (_, i) => ({ ahead: i % 2 ? -spacing * 0.6 : spacing * 0.6, side: ((i - (count - 1) / 2) * spacing) / 2, turn: 0, rank: i % 2 }));
}

/** A tight square, two men deep if there are enough of them, with every man facing outward. */
function squareSlots(count: number, spacing: number): Slot[] {
  const each = Math.ceil(count / 4), front = each >= 6 ? Math.ceil(each * 0.6) : each;
  const half = ((front - 1) / 2 + 0.7) * spacing; // just enough that men at the corners don't touch
  const slots: Slot[] = [];
  for (let face = 0; face < 4; face++) {
    const men = Math.floor(count / 4) + (face < count % 4 ? 1 : 0), inFront = Math.min(men, front);
    const turn = (face * Math.PI) / 2;
    for (let i = 0; i < men; i++) {
      const rank = i < inFront ? 0 : 1, inRank = rank ? men - inFront : inFront;
      const along = ((rank ? i - inFront : i) - (inRank - 1) / 2) * spacing, out = half - rank * spacing;
      slots.push({ ahead: Math.cos(turn) * out - Math.sin(turn) * along, side: Math.sin(turn) * out + Math.cos(turn) * along, turn, rank });
    }
  }
  return slots;
}

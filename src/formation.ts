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

/** A hollow square with every man facing outward. */
function squareSlots(count: number, spacing: number): Slot[] {
  const slots: Slot[] = [];
  for (let face = 0; face < 4; face++) {
    const men = Math.floor(count / 4) + (face < count % 4 ? 1 : 0);
    const half = ((count / 4) * spacing) / 2 + spacing * 0.35;
    const turn = (face * Math.PI) / 2;
    for (let i = 0; i < men; i++) {
      const along = (i - (men - 1) / 2) * spacing;
      slots.push({
        ahead: Math.cos(turn) * half - Math.sin(turn) * along,
        side: Math.sin(turn) * half + Math.cos(turn) * along,
        turn, rank: 0,
      });
    }
  }
  return slots;
}

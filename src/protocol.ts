import type { Battle, Loadout, Order, Shot, Side } from './sim';

export type Nation = 'france' | 'britain';
export const NATIONS: Record<Nation, { name: string; color: number }> = {
  france: { name: 'France', color: 0x2f55b5 },
  britain: { name: 'Britain', color: 0xc0302b },
};

export type ClientMessage =
  | { type: 'swapSides' }
  | { type: 'addComputer' }
  | { type: 'ready'; nation: Nation; loadout: Loadout }
  | { type: 'order'; orders: { unitId: number; order: Order }[] }
  | { type: 'rematch' };

export type ServerMessage =
  | { type: 'lobby'; side: Side; ready: boolean; opponent: 'none' | 'human' | 'computer'; opponentNation: Nation | null }
  | { type: 'start'; side: Side; nations: Record<Side, Nation> }
  | { type: 'state'; battle: Battle; shots: Shot[] }
  | { type: 'error'; message: string; fatal: boolean };

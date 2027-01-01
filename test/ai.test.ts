import { expect, it } from 'vitest';
import { AI_LOADOUTS, commandArmy } from '../src/ai';
import { MAP_IDS, type MapId } from '../src/battlefields';
import { TICK, createBattle, isValidLoadout, step, type Outcome, type Side } from '../src/sim';

/** Fights until someone wins, and returns who did. Armies whose side isn't in `sides` get no orders. */
function fight(map: MapId, sides: Side[]): Outcome | null {
  const i = MAP_IDS.indexOf(map), battle = createBattle({ west: [AI_LOADOUTS[i % AI_LOADOUTS.length]], east: [AI_LOADOUTS[(i + 1) % AI_LOADOUTS.length]] }, 5, map);
  for (let tick = 0; !battle.winner && battle.time < 1200; tick++) {
    if (tick % 10 === 0) for (const side of sides) commandArmy(battle, side);
    step(battle, TICK);
  }
  return battle.winner;
}

it('only fields legal armies', () => {
  expect(AI_LOADOUTS.every((army) => isValidLoadout(army))).toBe(true);
});
it.each(MAP_IDS)('finishes a battle against itself: %s', { timeout: 180000 }, (map) => {
  expect(fight(map, ['west', 'east'])).not.toBeNull();
});
// It used to lose sight of the last few enemies on these.
it.each([['snow', 'west'], ['ridge', 'west'], ['river', 'east']] as const)('hunts down an army that does nothing: %s from the %s', { timeout: 180000 }, (map, side) => {
  expect(fight(map, [side])).toBe(side);
});

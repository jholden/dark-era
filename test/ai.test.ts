import { expect, it } from 'vitest';
import { AI_LOADOUTS, commandArmy } from '../src/ai';
import { MAP_IDS } from '../src/battlefields';
import { TICK, createBattle, isValidLoadout, step, type Side } from '../src/sim';

it('only fields legal armies', () => {
  expect(AI_LOADOUTS.every(isValidLoadout)).toBe(true);
});
it('finishes its battles on every map, against itself and against an army that does nothing', { timeout: 120000 }, () => {
  for (const [i, map] of MAP_IDS.entries()) for (const sides of [['west', 'east'], ['west'], ['east']] as Side[][]) {
    const battle = createBattle({ west: AI_LOADOUTS[i], east: AI_LOADOUTS[(i + 1) % 3] }, 5, map);
    for (let tick = 0; !battle.winner && battle.time < 1500; tick++) {
      if (tick % 10 === 0) for (const side of sides) commandArmy(battle, side);
      step(battle, TICK);
    }
    expect(battle.winner).not.toBeNull();
    if (sides.length === 1) expect(battle.winner).toBe(sides[0]);
  }
});

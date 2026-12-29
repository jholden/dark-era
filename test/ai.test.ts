import { expect, it } from 'vitest';
import { AI_LOADOUTS, commandArmy } from '../src/ai';
import { TICK, createBattle, isValidLoadout, step, type Loadout, type Side } from '../src/sim';

function fight(attacker: Loadout, defender: Loadout, commanded: Side[]) {
  const battle = createBattle({ attacker, defender });
  for (let tick = 0; !battle.winner; tick++) {
    if (tick % 10 === 0) for (const side of commanded) commandArmy(battle, side);
    step(battle, TICK);
  }
  return battle;
}

it('only fields legal armies', () => {
  expect(AI_LOADOUTS.every(isValidLoadout)).toBe(true);
});
it('attacks and beats an army that does nothing', { timeout: 60000 }, () => {
  for (const loadout of AI_LOADOUTS) {
    expect(fight(loadout, { infantry: 5, cavalry: 0, artillery: 0 }, ['attacker']).winner).toBe('attacker');
  }
});
it('fights properly on both sides', { timeout: 60000 }, () => {
  for (const attacker of AI_LOADOUTS) for (const defender of AI_LOADOUTS) {
    const battle = fight(attacker, defender, ['attacker', 'defender']);
    const start = createBattle({ attacker, defender }).soldiers.length;
    expect(battle.soldiers.length).toBeLessThan(start * 0.8);
  }
});

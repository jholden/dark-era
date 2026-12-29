import { describe, expect, it } from 'vitest';
import {
  BATTLE_SECONDS, CAPTURE_SECONDS, HILL, TICK, createBattle, createUnit, giveOrder, isValidLoadout, step,
  type Battle, type Unit,
} from '../src/sim';

const battleOf = (...units: Unit[]): Battle =>
  ({ units, timeLeft: BATTLE_SECONDS, capture: 0, winner: null, reason: '' });
const run = (battle: Battle, seconds: number) => {
  for (let t = 0; t < seconds && !battle.winner; t += TICK) step(battle, TICK);
};
// Far from the action, so a battle doesn't end for lack of an army.
const reserve = (id: number, side: 'attacker' | 'defender') =>
  createUnit(id, side, 'infantry', side === 'attacker' ? -65 : 65, 40);

describe('loadouts', () => {
  it('accepts an army within budget and rejects bad ones', () => {
    expect(isValidLoadout({ infantry: 5, cavalry: 2, artillery: 1 })).toBe(true);
    expect(isValidLoadout({ infantry: 11, cavalry: 0, artillery: 0 })).toBe(false);
    expect(isValidLoadout({ infantry: 0, cavalry: 0, artillery: 0 })).toBe(false);
    expect(isValidLoadout({ infantry: 20, cavalry: -8, artillery: 0 })).toBe(false);
    expect(isValidLoadout({ infantry: 1 })).toBe(false);
  });
  it('deploys every unit bought', () => {
    const battle = createBattle({
      attacker: { infantry: 5, cavalry: 2, artillery: 1 }, defender: { infantry: 10, cavalry: 0, artillery: 0 },
    });
    expect(battle.units.filter((u) => u.side === 'attacker')).toHaveLength(8);
    expect(battle.units.filter((u) => u.side === 'defender')).toHaveLength(10);
  });
});

describe('orders', () => {
  it('moves a unit to its destination', () => {
    const unit = createUnit(1, 'attacker', 'infantry', -40, 0);
    const battle = battleOf(unit, reserve(2, 'defender'));
    expect(giveOrder(battle, 'attacker', 1, { kind: 'move', x: -30, z: 5 })).toBe(true);
    run(battle, 5);
    expect(unit).toMatchObject({ x: -30, z: 5, order: { kind: 'idle' } });
  });
  it("refuses to command the enemy's units, routing units, or friendly fire", () => {
    const routed = { ...createUnit(2, 'attacker', 'infantry', -40, 10), routing: true };
    const battle = battleOf(createUnit(1, 'attacker', 'infantry', -40, 0), routed, reserve(3, 'defender'));
    expect(giveOrder(battle, 'defender', 1, { kind: 'idle' })).toBe(false);
    expect(giveOrder(battle, 'attacker', 2, { kind: 'idle' })).toBe(false);
    expect(giveOrder(battle, 'attacker', 1, { kind: 'attack', targetId: 2 })).toBe(false);
  });
});

describe('combat', () => {
  const duel = (a: Unit, b: Unit) => {
    const battle = battleOf(a, b, reserve(8, 'attacker'), reserve(9, 'defender'));
    giveOrder(battle, a.side, a.id, { kind: 'attack', targetId: b.id });
    giveOrder(battle, b.side, b.id, { kind: 'attack', targetId: a.id });
    for (let t = 0; t < 120; t += TICK) {
      step(battle, TICK);
      const lost = (u: Unit) => u.routing || !battle.units.includes(u);
      if (lost(a) || lost(b)) return lost(a) ? b.type : a.type;
    }
    return 'nobody';
  };
  it('is symmetric between equal units', () => {
    const a = createUnit(1, 'attacker', 'infantry', -5, 0);
    const b = createUnit(2, 'defender', 'infantry', 5, 0);
    run(battleOf(a, b), 10);
    expect(a.men).toBeLessThan(100);
    expect(a.men).toBe(b.men);
  });
  it('cavalry loses to steady infantry', () => {
    expect(duel(createUnit(1, 'attacker', 'cavalry', -20, 0), createUnit(2, 'defender', 'infantry', 10, 0))).toBe('infantry');
  });
  it('cavalry beats artillery even across open ground', () => {
    expect(duel(createUnit(1, 'attacker', 'cavalry', -30, 0), createUnit(2, 'defender', 'artillery', 14, 0))).toBe('cavalry');
  });
  it('artillery outranges infantry but cannot fire point blank', () => {
    const gun = createUnit(1, 'attacker', 'artillery', -20, 0);
    const far = createUnit(2, 'defender', 'infantry', 15, 0);
    run(battleOf(gun, far), 1);
    expect(far.men).toBeLessThan(100);
    expect(gun.men).toBe(40);

    const gun2 = createUnit(1, 'attacker', 'artillery', 0, 0);
    const close = createUnit(2, 'defender', 'infantry', 5, 0);
    run(battleOf(gun2, close), 1);
    expect(close.men).toBe(100);
  });
  it('a broken unit routs, ignores orders, then rallies away from the enemy', () => {
    const unit = createUnit(1, 'attacker', 'infantry', 0, 0);
    unit.morale = 1;
    const enemy = createUnit(2, 'defender', 'infantry', 10, 0);
    const battle = battleOf(unit, enemy, reserve(8, 'attacker'));
    run(battle, 1);
    expect(unit.routing).toBe(true);
    run(battle, 25);
    expect(unit.routing).toBe(false);
    expect(unit.x).toBeLessThan(-15);
  });
});

describe('victory', () => {
  it('attacker wins by holding an empty hill', () => {
    const battle = battleOf(createUnit(1, 'attacker', 'infantry', HILL.x, HILL.z), reserve(2, 'defender'));
    run(battle, CAPTURE_SECONDS + 1);
    expect(battle.winner).toBe('attacker');
  });
  it('a contested hill is not captured', () => {
    const battle = battleOf(
      createUnit(1, 'attacker', 'cavalry', HILL.x - 8, 0), createUnit(2, 'defender', 'cavalry', HILL.x + 8, 0),
    );
    run(battle, CAPTURE_SECONDS + 1);
    expect(battle.capture).toBe(0);
    expect(battle.winner).toBeNull();
  });
  it('defender wins when time runs out', () => {
    const battle = battleOf(reserve(1, 'attacker'), reserve(2, 'defender'));
    run(battle, BATTLE_SECONDS + 1);
    expect(battle.winner).toBe('defender');
  });
  it('destroying the enemy army wins', () => {
    const battle = battleOf(reserve(1, 'attacker'));
    step(battle, TICK);
    expect(battle.winner).toBe('attacker');
  });
});

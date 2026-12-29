import { describe, expect, it } from 'vitest';
import { formationSlots } from '../src/formation';
import { HILL, TREES, distance, inWoods } from '../src/map';
import {
  BATTLE_SECONDS, CAPTURE_SECONDS, RELOAD_SECONDS, TICK, addRegiment, command, createBattle, emptyBattle, isRouting,
  isValidLoadout, middle, step, type Battle, type Command, type Events, type Side, type Soldier, type UnitType,
} from '../src/sim';

function run(battle: Battle, seconds: number): Events {
  const all: Events = { shots: [], deaths: [], clashes: [] };
  for (let t = 0; t < seconds - 1e-9 && !battle.winner; t += TICK) {
    const events = step(battle, TICK);
    all.shots.push(...events.shots); all.deaths.push(...events.deaths); all.clashes.push(...events.clashes);
  }
  return all;
}
const order = (battle: Battle, side: Side, men: Soldier[], c: Command) => command(battle, side, men.map((s) => s.id), c);
/** A battle with a distant regiment on each side, so it doesn't end early. */
function setup(...units: [Side, UnitType, number, number][]) {
  const battle = emptyBattle(7);
  const men = units.map((u) => addRegiment(battle, ...u));
  addRegiment(battle, 'attacker', 'infantry', -84, -56);
  addRegiment(battle, 'defender', 'infantry', 84, 56);
  step(battle, TICK);
  return { battle, men };
}
const alive = (battle: Battle, men: Soldier[]) => men.filter((s) => battle.soldiers.includes(s) && s.role !== 'gun').length;

describe('armies', () => {
  it('accepts an army within budget and rejects bad ones', () => {
    expect(isValidLoadout({ infantry: 5, cavalry: 2, artillery: 1 })).toBe(true);
    expect(isValidLoadout({ infantry: 11, cavalry: 0, artillery: 0 })).toBe(false);
    expect(isValidLoadout({ infantry: 20, cavalry: -8, artillery: 0 })).toBe(false);
    expect(isValidLoadout({ infantry: 1 })).toBe(false);
  });
  it('gives every regiment one flag bearer, unique ids, and men of varied height and pace', () => {
    const battle = createBattle({ attacker: { infantry: 5, cavalry: 2, artillery: 1 }, defender: { infantry: 10, cavalry: 0, artillery: 0 } });
    for (const id of battle.regiments.keys()) {
      expect(battle.soldiers.filter((s) => s.regiment === id && s.role === 'flag')).toHaveLength(1);
    }
    expect(new Set(battle.soldiers.map((s) => s.id)).size).toBe(battle.soldiers.length);
    expect(new Set(battle.soldiers.map((s) => s.height)).size).toBeGreaterThan(100);
    expect(new Set(battle.soldiers.map((s) => s.pace)).size).toBeGreaterThan(100);
    expect(battle.soldiers.every((s) => !inWoods(s))).toBe(true);
  });
});

describe('individual command', () => {
  it('moves one man without moving his regiment', () => {
    const { battle, men: [regiment] } = setup(['attacker', 'infantry', -40, 0]);
    const [man, ...rest] = regiment;
    const before = rest.map((s) => s.x);
    order(battle, 'attacker', [man], { kind: 'move', x: -30, z: 5 });
    run(battle, 5);
    expect(distance(man, { x: -30, z: 5 })).toBeLessThan(0.1);
    rest.forEach((s, i) => expect(Math.abs(s.x - before[i])).toBeLessThan(0.5));
  });
  it("ignores orders for the enemy's men", () => {
    const { battle, men: [regiment] } = setup(['attacker', 'infantry', -40, 0]);
    order(battle, 'defender', regiment, { kind: 'move', x: 0, z: 0 });
    expect(regiment.every((s) => !s.goal)).toBe(true);
  });
});

describe('the firing drill', () => {
  const volley = setup(['attacker', 'infantry', -15, 0], ['defender', 'infantry', 0, 0]);
  const { battle, men: [shooters, targets] } = volley;
  const muskets = shooters.filter((s) => s.role === 'soldier');
  it('needs ready, then aim, then fire', () => {
    order(battle, 'attacker', shooters, { kind: 'fire' });
    order(battle, 'attacker', shooters, { kind: 'aim' });
    expect(run(battle, 2).shots).toHaveLength(0);
    expect(muskets.every((s) => s.drill === 'march')).toBe(true);
    order(battle, 'attacker', shooters, { kind: 'ready' });
    run(battle, 1);
    expect(muskets.every((s) => s.drill === 'ready')).toBe(true);
    order(battle, 'attacker', shooters, { kind: 'fire' });
    expect(run(battle, 1).shots).toHaveLength(0);
    order(battle, 'attacker', shooters, { kind: 'aim' });
    run(battle, 1);
    expect(muskets.every((s) => s.drill === 'aim')).toBe(true);
    order(battle, 'attacker', shooters, { kind: 'fire' });
    const { shots, deaths } = run(battle, 0.5);
    expect(shots).toHaveLength(24);
    expect(deaths.length).toBeGreaterThan(0);
    expect(alive(battle, targets)).toBe(25 - deaths.length);
  });
  it('reloads for 4 seconds', () => {
    expect(RELOAD_SECONDS).toBe(4);
    const [man] = muskets;
    order(battle, 'attacker', shooters, { kind: 'aim' });
    run(battle, 3.4);
    expect(man.reloadLeft).toBeGreaterThan(0);
    run(battle, 0.8);
    expect(man.reloadLeft).toBe(0);
    run(battle, 1);
    expect(man.drill).toBe('aim');
  });
  it('fires on its own only when told to fire at will', () => {
    const { battle, men: [a] } = setup(['attacker', 'infantry', -15, 0], ['defender', 'infantry', 0, 0]);
    expect(run(battle, 5).shots).toHaveLength(0);
    order(battle, 'attacker', a, { kind: 'atWill', on: true });
    expect(run(battle, 12).shots.length).toBeGreaterThan(24);
  });
});

describe('formations', () => {
  it('have a place for everyone', () => {
    for (const shape of ['line', 'column', 'square'] as const) {
      const slots = formationSlots(23, shape, 1);
      expect(slots).toHaveLength(23);
      expect(new Set(slots.map((s) => `${s.ahead.toFixed(2)},${s.side.toFixed(2)}`)).size).toBe(23);
    }
  });
  const chargeAgainst = (formation: 'line' | 'square') => {
    const { battle, men: [foot, horse] } = setup(['attacker', 'infantry', -20, 0], ['defender', 'cavalry', 20, 0]);
    order(battle, 'attacker', foot, { kind: 'form', formation });
    run(battle, 4);
    order(battle, 'defender', horse, { kind: 'attack', regiment: foot[0].regiment });
    run(battle, 25);
    return { foot: isRouting(battle, foot[0]) ? 0 : alive(battle, foot), horse: isRouting(battle, horse[0]) ? 0 : alive(battle, horse) };
  };
  it('cavalry breaks a line but breaks itself on a square', () => {
    expect(chargeAgainst('line').foot).toBe(0);
    const square = chargeAgainst('square');
    expect(square.horse).toBe(0);
    expect(square.foot).toBeGreaterThan(12);
  });
});

describe('artillery', () => {
  it('kills at long range, and hurts a column more than a line', () => {
    const losses = (formation: 'line' | 'column') => {
      const { battle, men: [guns, foot] } = setup(['attacker', 'artillery', -30, 0], ['defender', 'infantry', 8, 0]);
      order(battle, 'defender', foot, { kind: 'form', formation });
      run(battle, 5);
      order(battle, 'attacker', guns, { kind: 'atWill', on: true });
      run(battle, 20);
      return 25 - alive(battle, foot);
    };
    expect(losses('line')).toBeGreaterThan(0);
    expect(losses('column')).toBeGreaterThan(losses('line'));
  });
  it('needs its crew to fire, and crew sent away leave the gun', () => {
    const { battle, men: [battery] } = setup(['attacker', 'artillery', -30, 0], ['defender', 'infantry', 8, 0]);
    order(battle, 'attacker', battery, { kind: 'atWill', on: true });
    order(battle, 'attacker', battery.filter((s) => s.role === 'crew'), { kind: 'move', x: -50, z: 0 });
    run(battle, 3);
    expect(run(battle, 10).shots).toHaveLength(0);
  });
});

describe('sight', () => {
  it('sees far across the clearing but not deep into the woods', () => {
    const { battle, men: [, open, hidden] } = setup(
      ['attacker', 'infantry', 0, 0], ['defender', 'infantry', 45, 0], ['defender', 'infantry', 0, 55],
    );
    expect(inWoods(hidden[0])).toBe(true);
    expect(open.every((s) => battle.seen.attacker.has(s.id))).toBe(true);
    expect(hidden.some((s) => battle.seen.attacker.has(s.id))).toBe(false);
  });
  it('marches through the forest without getting stuck on trees', () => {
    expect(TREES.length).toBeGreaterThan(200);
    const { battle, men: [regiment] } = setup(['attacker', 'infantry', -60, 48]);
    order(battle, 'attacker', regiment, { kind: 'move', x: 40, z: 50 });
    run(battle, 45);
    expect(distance(middle(regiment), { x: 40, z: 50 })).toBeLessThan(2);
    expect(regiment.every((s) => !s.goal)).toBe(true);
  });
});

describe('victory', () => {
  it('attacker wins by holding an empty hill, but not a contested one', () => {
    const empty = setup(['attacker', 'infantry', HILL.x, HILL.z]);
    run(empty.battle, CAPTURE_SECONDS + 1);
    expect(empty.battle.winner).toBe('attacker');
    const contested = setup(['attacker', 'infantry', HILL.x - 8, 0], ['defender', 'infantry', HILL.x + 8, 0]);
    run(contested.battle, CAPTURE_SECONDS + 1);
    expect(contested.battle.capture).toBe(0);
  });
  it('defender wins when time runs out', () => {
    const { battle } = setup();
    run(battle, BATTLE_SECONDS + 1);
    expect(battle.winner).toBe('defender');
  });
});

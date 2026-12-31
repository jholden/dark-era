import { describe, expect, it } from 'vitest';
import { formationSlots } from '../src/formation';
import { MAP_IDS } from '../src/battlefields';
import { distance, groundOf } from '../src/map';
import {
  COUNTDOWN_SECONDS, RELOAD_SECONDS, TICK, addRegiment, command, createBattle, emptyBattle, isRouting,
  hasEnoughFlags, isValidLoadout, middle, step, surrender, type Battle, type Command, type Events, type Loadout, type Side, type Soldier, type UnitType,
} from '../src/sim';

function run(battle: Battle, seconds: number): Events {
  const all: Events = { shots: [], deaths: [], clashes: [], flags: [], marks: [], kills: [], parries: [], crews: [], blasts: [] };
  for (let t = 0; t < seconds - 1e-9 && !battle.winner; t += TICK) {
    const events = step(battle, TICK);
    all.shots.push(...events.shots); all.deaths.push(...events.deaths); all.clashes.push(...events.clashes);
  }
  return all;
}
const order = (battle: Battle, side: Side, men: Soldier[], c: Command) => command(battle, side, men.map((s) => s.id), c);
function setup(...units: [Side, UnitType, number, number][]) {
  const battle = emptyBattle(7);
  const men = units.map((u) => addRegiment(battle, ...u));
  step(battle, TICK);
  return { battle, men };
}
const alive = (battle: Battle, men: Soldier[]) => men.filter((s) => battle.soldiers.includes(s) && s.role !== 'gun').length;

describe('armies', () => {
  const slots = (...types: (string | null)[]) => [...types, ...Array(8 - types.length).fill(null)];
  it('has eight slots, some of which may be empty', () => {
    expect(isValidLoadout(slots('infantry', 'sabers', 'lancers', 'artillery'))).toBe(true);
    expect(isValidLoadout(slots())).toBe(false);
    expect(isValidLoadout(['infantry'])).toBe(false);
    expect(isValidLoadout(slots('general'))).toBe(false);
    expect(isValidLoadout(slots('artillery', 'artillery', 'artillery', 'mortars'))).toBe(true);
    expect(isValidLoadout(null)).toBe(false);
    // The testing setting has 13 slots, but no two legions may carry the same flag.
    const many = (...types: string[]) => Array.from({ length: 13 }, (_, i) => types[i % types.length]) as Loadout;
    expect(isValidLoadout(many('artillery', 'sabers'), 13)).toBe(true);
    expect(isValidLoadout(many('infantry', 'sabers'))).toBe(false);
    expect(hasEnoughFlags(many('artillery', 'sabers'))).toBe(true);
    expect(hasEnoughFlags(many('infantry', 'artillery'))).toBe(false);
  });
  it('starts each army with a general, his guards, and one flag to a regiment', () => {
    for (const map of MAP_IDS) for (const type of ['infantry', 'lancers'] as const) {
      const battle = createBattle({ west: [Array(8).fill(type)], east: [slots('artillery', 'artillery', 'sabers')] as never }, 3, map);
      expect(battle.regiments.size).toBe(13);
      for (const id of battle.regiments.keys()) expect(battle.soldiers.filter((s) => s.regiment === id && s.role === 'flag')).toHaveLength(1);
      for (const side of ['west', 'east'] as const) {
        expect(battle.soldiers.filter((s) => s.side === side && s.role === 'leader')).toEqual([battle.leaders[side]]);
        expect(battle.soldiers.filter((s) => s.side === side && s.role === 'guard')).toHaveLength(8);
      }
      expect(new Set(battle.soldiers.map((s) => s.id)).size).toBe(battle.soldiers.length);
      expect(battle.leaders.west[0].x * battle.leaders.east[0].x).toBeLessThan(0);
      if (battle.ground.spec.uneven) continue; // there each side has a place of its own
      for (const leader of Object.values(battle.leaders).flat()) expect(battle.ground.inWoods(leader)).toBe(true);
      expect(battle.leaders.west[0].z * battle.leaders.east[0].z).toBeLessThan(0);
    }
  });
  it('waits for the countdown before anyone moves', () => {
    const battle = createBattle({ west: [slots('infantry')] as never, east: [slots('infantry')] as never });
    const [man] = battle.soldiers;
    const x = man.x;
    order(battle, 'west', [man], { kind: 'move', x: 0, z: 0 });
    run(battle, COUNTDOWN_SECONDS - 0.2);
    expect(man.x).toBe(x);
    run(battle, 2);
    expect(man.x).toBeGreaterThan(x);
  });
});

describe('individual command', () => {
  it('moves one man without moving his regiment', () => {
    const { battle, men: [regiment] } = setup(['west', 'infantry', -40, 0]);
    const [man, ...rest] = regiment;
    const before = rest.map((s) => s.x);
    order(battle, 'west', [man], { kind: 'move', x: -30, z: 5 });
    run(battle, 10);
    expect(distance(man, { x: -30, z: 5 })).toBeLessThan(0.3);
    rest.forEach((s, i) => expect(Math.abs(s.x - before[i])).toBeLessThan(0.5));
  });
  it("ignores orders for the enemy's men", () => {
    const { battle, men: [regiment] } = setup(['west', 'infantry', -40, 0]);
    order(battle, 'east', regiment, { kind: 'move', x: 0, z: 0 });
    expect(regiment.every((s) => !s.goal)).toBe(true);
  });
});

describe('the firing drill', () => {
  const volley = setup(['west', 'infantry', -15, 0], ['east', 'infantry', 0, 0]);
  const { battle, men: [shooters, targets] } = volley;
  const muskets = shooters.filter((s) => s.role === 'soldier');
  it('needs ready, then aim, then fire', () => {
    order(battle, 'west', shooters, { kind: 'fire' });
    order(battle, 'west', shooters, { kind: 'aim' });
    expect(run(battle, 2).shots).toHaveLength(0);
    expect(muskets.every((s) => s.drill === 'march')).toBe(true);
    order(battle, 'west', shooters, { kind: 'ready' });
    run(battle, 1);
    expect(muskets.every((s) => s.drill === 'ready')).toBe(true);
    order(battle, 'west', shooters, { kind: 'fire' });
    expect(run(battle, 1).shots).toHaveLength(0);
    order(battle, 'west', shooters, { kind: 'aim' });
    run(battle, 1);
    expect(muskets.every((s) => s.drill === 'aim')).toBe(true);
    order(battle, 'west', shooters, { kind: 'fire' });
    const { shots, deaths } = run(battle, 0.5);
    expect(shots).toHaveLength(24);
    expect(deaths.length).toBeGreaterThan(0);
    expect(alive(battle, targets)).toBe(25 - deaths.length);
  });
  it('reloads for 4 seconds', () => {
    expect(RELOAD_SECONDS).toBe(4);
    const [man] = muskets;
    run(battle, 5);
    expect(man.loaded).toBe(false); // waits for the order
    order(battle, 'west', shooters, { kind: 'reload' });
    order(battle, 'west', shooters, { kind: 'aim' });
    run(battle, 3.4);
    expect(man.reloadLeft).toBeGreaterThan(0);
    run(battle, 0.8);
    expect(man.reloadLeft).toBe(0);
    run(battle, 1);
    expect(man.drill).toBe('aim');
  });
  it('fires on its own only when told to fire at will', () => {
    const { battle, men: [a] } = setup(['west', 'infantry', -15, 0], ['east', 'infantry', 0, 0]);
    expect(run(battle, 5).shots).toHaveLength(0);
    order(battle, 'west', a, { kind: 'atWill', on: true });
    expect(run(battle, 12).shots.length).toBeGreaterThan(24);
  });
});

describe('mortars', () => {
  it('shell a spot behind a city wall that nobody can see', () => {
    const battle = emptyBattle(3, 'siege');
    const battery = addRegiment(battle, 'west', 'mortars', -15, 22, Math.PI / 2), men = addRegiment(battle, 'east', 'infantry', 36, 22, -Math.PI / 2, 'column');
    step(battle, TICK);
    expect(men.some((s) => battle.seen.west.has(s.id))).toBe(false);
    order(battle, 'west', battery, { kind: 'bombard', x: 36, z: 22 });
    run(battle, 45);
    expect(alive(battle, men)).toBeLessThan(22);
    expect(battle.ground.breaches).toHaveLength(0);
  });
});

describe('cannons', () => {
  it('get a new crew from the infantry when their own has fallen, and fire again', () => {
    const { battle, men: [guns, infantry] } = setup(['west', 'artillery', -30, 0], ['west', 'infantry', -30, -14], ['east', 'infantry', 8, 0]);
    battle.soldiers = battle.soldiers.filter((s) => s.type !== 'artillery' || s.role === 'gun');
    const [gun] = guns.filter((s) => s.role === 'gun');
    order(battle, 'west', [gun], { kind: 'atWill', on: true });
    expect(run(battle, 8).shots).toHaveLength(0);
    order(battle, 'west', infantry, { kind: 'crew', gun: gun.id });
    const { shots } = run(battle, 25);
    expect(infantry.filter((s) => s.role === 'crew' && s.serves === gun.id)).toHaveLength(4);
    expect(infantry.filter((s) => s.role === 'soldier')).toHaveLength(20);
    expect(shots.some((shot) => shot.from === gun.id)).toBe(true);
  });
});

describe('formations', () => {
  it('several regiments told to form line make one single-rank line', () => {
    const { battle, men } = setup(['west', 'infantry', -30, -14], ['west', 'infantry', -22, 3], ['west', 'infantry', -34, 12]);
    const everyone = men.flat();
    order(battle, 'west', everyone, { kind: 'form', formation: 'line' });
    run(battle, 40);
    const line = everyone.filter((s) => s.role !== 'flag').sort((a, b) => a.z - b.z); // the flags stand behind it
    expect(Math.max(...line.map((s) => s.x)) - Math.min(...line.map((s) => s.x))).toBeLessThan(1);
    line.slice(1).forEach((s, i) => expect(Math.abs(s.z - line[i].z - 0.95)).toBeLessThan(0.3));
    // Regiments stay side by side rather than mixing.
    expect(line.filter((s, i) => i > 0 && s.regiment !== line[i - 1].regiment)).toHaveLength(2);
    order(battle, 'west', everyone, { kind: 'move', x: 0, z: 0 });
    run(battle, 50);
    expect(Math.max(...line.map((s) => s.x)) - Math.min(...line.map((s) => s.x))).toBeLessThan(1);
  });
  it('have a place for everyone', () => {
    for (const shape of ['line', 'column', 'square'] as const) {
      const slots = formationSlots(23, shape, 1);
      expect(slots).toHaveLength(23);
      expect(new Set(slots.map((s) => `${s.ahead.toFixed(2)},${s.side.toFixed(2)}`)).size).toBe(23);
    }
  });
  const chargeAgainst = (formation: 'line' | 'square') => {
    const { battle, men: [foot, horse] } = setup(['west', 'infantry', -20, 0], ['east', 'sabers', 20, 0]);
    order(battle, 'west', foot, { kind: 'form', formation });
    run(battle, 9);
    order(battle, 'east', horse, { kind: 'attack', regiment: foot[0].regiment });
    run(battle, 25);
    return { foot: isRouting(battle, foot[0]) ? 0 : alive(battle, foot), horse: isRouting(battle, horse[0]) ? 0 : alive(battle, horse) };
  };
  it('cavalry breaks a line but breaks itself on a square', () => {
    expect(chargeAgainst('line').foot).toBe(0);
    const square = chargeAgainst('square');
    expect(square.horse).toBeLessThan(4); // the flag bearer keeps out of it
    expect(square.foot).toBeGreaterThan(10);
  });
});

describe('artillery', () => {
  it('kills at long range, and hurts a column more than a line', () => {
    const losses = (formation: 'line' | 'column') => {
      const { battle, men: [guns, foot] } = setup(['west', 'artillery', -30, 0], ['east', 'infantry', 8, 0]);
      order(battle, 'east', foot, { kind: 'form', formation });
      run(battle, 9);
      order(battle, 'west', guns, { kind: 'atWill', on: true });
      run(battle, 20);
      return 25 - alive(battle, foot);
    };
    expect(losses('line')).toBeGreaterThan(0);
    expect(losses('column')).toBeGreaterThan(losses('line'));
  });
  it('needs its crew to fire, and crew sent away leave the gun', () => {
    const { battle, men: [battery] } = setup(['west', 'artillery', -30, 0], ['east', 'infantry', 8, 0]);
    order(battle, 'west', battery, { kind: 'atWill', on: true });
    order(battle, 'west', battery.filter((s) => s.role === 'crew'), { kind: 'move', x: -50, z: 0 });
    run(battle, 6);
    expect(run(battle, 10).shots).toHaveLength(0);
  });
});

describe('sight', () => {
  it('sees far across the clearing but not deep into the woods', () => {
    const { battle, men: [, open, hidden] } = setup(
      ['west', 'infantry', -20, 0], ['east', 'infantry', 25, 0], ['east', 'infantry', -45, -52],
    );
    expect(battle.ground.inWoods(hidden[0])).toBe(true);
    expect(open.every((s) => battle.seen.west.has(s.id))).toBe(true);
    expect(hidden.some((s) => battle.seen.west.has(s.id))).toBe(false);
  });
  it('marches through the forest without getting stuck on trees', () => {
    expect(groundOf('forest').trees.length).toBeGreaterThan(200);
    const { battle, men: [regiment] } = setup(['west', 'infantry', -60, 48]);
    order(battle, 'west', regiment, { kind: 'move', x: 40, z: 50 });
    run(battle, 90);
    expect(distance(middle(regiment), { x: 40, z: 50 })).toBeLessThan(3);
    expect(regiment.every((s) => !s.goal)).toBe(true);
  });
});

describe('charging', () => {
  it('bayonets, swords and lances all close with the enemy', () => {
    for (const type of ['infantry', 'sabers', 'lancers'] as const) {
      const { battle, men: [mine] } = setup(['west', type, -18, 0], ['east', 'infantry', 0, 0]);
      order(battle, 'west', mine, { kind: 'charge' });
      expect(mine.some((s) => s.charging)).toBe(true);
      const { clashes, deaths } = run(battle, 8);
      expect(clashes.length).toBeGreaterThan(5);
      expect(deaths.length).toBeGreaterThan(3);
    }
  });
  it('lancers hit hardest on impact', () => {
    const firstBlow = (type: 'sabers' | 'lancers') => [1, 2, 3, 4, 5, 6].reduce((sum, seed) => {
      const battle = emptyBattle(seed);
      const riders = addRegiment(battle, 'west', type, -20, 0);
      addRegiment(battle, 'east', 'infantry', 0, 0);
      step(battle, TICK);
      order(battle, 'west', riders, { kind: 'charge' });
      return sum + run(battle, 2.6).deaths.length;
    }, 0);
    expect(firstBlow('lancers')).toBeGreaterThan(firstBlow('sabers'));
  });
});

describe('the general', () => {
  function duel() {
    const { battle, men } = setup(['west', 'general', -20, 0], ['east', 'general', 20, 0], ['west', 'sabers', -30, 0]);
    battle.leaders = { west: [men[0][0]], east: [men[1][0]] };
    return { battle, men, leader: men[0][0], guards: men[0].filter((s) => s.role === 'guard') };
  }
  it('is followed by his bodyguard', () => {
    const { battle, leader, guards } = duel();
    order(battle, 'west', [leader], { kind: 'move', x: -40, z: 30 });
    run(battle, 10);
    expect(distance(leader, { x: -40, z: 30 })).toBeLessThan(0.5);
    for (const g of guards) expect(distance(g, leader)).toBeLessThan(7);
  });
  it('does not join a charge ordered for the whole army', () => {
    const { battle, men, leader } = duel();
    order(battle, 'west', [...men[0], ...men[2]], { kind: 'charge' });
    expect(leader.charging).toBe(false);
    expect(men[2].some((s) => s.charging)).toBe(true);
  });
  it('surrenders: the fighting stops at once, and the battle ends eight seconds later', () => {
    const { battle, men: [mine, theirs] } = setup(['west', 'infantry', -8, 0], ['east', 'infantry', 8, 0]);
    order(battle, 'west', mine, { kind: 'atWill', on: true });
    order(battle, 'east', theirs, { kind: 'atWill', on: true });
    run(battle, 3);
    surrender(battle, 'west', 'France has surrendered.');
    expect(run(battle, 7.8).shots).toHaveLength(0);
    expect(battle.winner).toBeNull();
    run(battle, 0.5);
    expect(battle.winner).toBe('east');
  });
  it('loses the battle by dying, and nothing else ends it', () => {
    const { battle, men, leader } = duel();
    battle.soldiers = battle.soldiers.filter((s) => s.side === 'west' || s.role === 'leader');
    run(battle, 5);
    expect(battle.winner).toBeNull();
    leader.hp = 0.5;
    Object.assign(men[1][0], { x: leader.x + 1.5, z: leader.z, post: null }); // face to face, with nowhere to go back to
    battle.soldiers = battle.soldiers.filter((s) => s === leader || s === men[1][0]);
    run(battle, 30);
    expect(battle.winner).toBe('east');
  });
});

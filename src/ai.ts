// The computer commander. It sees what a player sees and gives the same orders.
import { HILL, distance, giveOrder, type Battle, type Loadout, type Point, type Side, type Unit } from './sim';

export const AI_LOADOUTS: Loadout[] = [
  { infantry: 5, cavalry: 2, artillery: 1 },
  { infantry: 6, cavalry: 0, artillery: 2 },
  { infantry: 4, cavalry: 4, artillery: 0 },
];

const INFANTRY_ENGAGE = 25;
const CHARGE_SUPPORT = 30; // attacking cavalry waits for infantry this close to its prey
const DEFENDED_AREA = 45;
const POST_TOLERANCE = 4;
const SHAKEN = 50;

/** Gives fresh orders to the whole army. Call about once a second. */
export function commandArmy(battle: Battle, side: Side) {
  const enemies = battle.units.filter((u) => u.side !== side && !u.routing);
  if (enemies.length === 0) return;
  const army = battle.units.filter((u) => u.side === side && !u.routing);
  const infantry = army.filter((u) => u.type === 'infantry');

  for (const unit of army) {
    const peers = army.filter((u) => u.type === unit.type);
    const target = pickTarget(unit, side, enemies, infantry);
    if (target) {
      giveOrder(battle, side, unit.id, { kind: 'attack', targetId: target.id });
      continue;
    }
    const post = postFor(unit, side, peers.indexOf(unit) - (peers.length - 1) / 2, infantry);
    // Units don't fire on the march, so leave one alone once it is roughly in place.
    if (distance(unit, post) > POST_TOLERANCE) giveOrder(battle, side, unit.id, { kind: 'move', ...post });
  }
}

function pickTarget(unit: Unit, side: Side, enemies: Unit[], infantry: Unit[]): Unit | null {
  if (unit.type === 'infantry') {
    const enemy = nearest(unit, enemies)!;
    return distance(unit, enemy) <= INFANTRY_ENGAGE ? enemy : null;
  }
  if (unit.type === 'artillery') {
    // Attacking guns advance into range. Defending guns hold their post and fire at will.
    return side === 'attacker' ? nearest(unit, enemies) : null;
  }
  // Cavalry avoids steady infantry, which would beat it.
  const prey = enemies.filter((e) => (e.type !== 'infantry' || e.morale < SHAKEN) && (
    side === 'defender'
      ? distance(e, HILL) <= DEFENDED_AREA
      : infantry.length === 0 || infantry.some((i) => distance(i, e) <= CHARGE_SUPPORT)
  ));
  return nearest(unit, prey);
}

/** Where a unit stands when it has nothing to attack. `place` counts from the middle of its line. */
function postFor(unit: Unit, side: Side, place: number, infantry: Unit[]): Point {
  const z = HILL.z + place * 8;
  if (unit.type === 'infantry') return { x: side === 'defender' ? HILL.x - 5 : HILL.x, z };
  if (side === 'defender') return { x: HILL.x + (unit.type === 'cavalry' ? 6 : 15), z };
  if (infantry.length === 0) return { x: HILL.x, z };
  const front = infantry.reduce((sum, u) => sum + u.x, 0) / infantry.length;
  return { x: front - 10, z };
}

function nearest(from: Point, units: Unit[]): Unit | null {
  return units.reduce<Unit | null>((best, u) => (!best || distance(from, u) < distance(from, best) ? u : best), null);
}

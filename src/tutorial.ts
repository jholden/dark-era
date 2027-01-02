// Teaches the game in a small battle against an army that stands still: one thing at a time, and on to the next once the player has done it.
import type { Figure } from './army';
import type { BattleView } from './protocol';
import type { Command, UnitType } from './sim';

export interface Camera { x: number; z: number; turned: number; zoom: number }
/** What the player sees and has done since this step began. */
interface Now { battle: BattleView; chosen: Figure[]; mine: Figure[]; enemies: Figure[]; camera: Camera; from: Camera; orders: { kind: Command['kind']; types: Set<UnitType> }[]; kills: number }
interface Step { title: string; text: string; isDone: (now: Now) => boolean; points?: (now: Now) => Figure | undefined } // `points` at whoever he should click

const picked = (now: Now, type: UnitType) => now.chosen.filter((f) => f.recruit.type === type).length > 3;
const flagOf = (now: Now, type: UnitType) => now.mine.find((f) => f.recruit.type === type && f.recruit.role === 'flag') ?? now.mine.find((f) => f.recruit.type === type);
const ordered = (now: Now, kinds: Command['kind'][], type?: UnitType) => now.orders.some((order) => kinds.includes(order.kind) && (!type || order.types.has(type)));
const nearest = (now: Now) => now.enemies.find((f) => f.recruit.type === 'infantry' && f.recruit.role === 'flag') ?? now.enemies.find((f) => f.recruit.type === 'infantry');
/** First whom to select, and then whom to send him at. */
const flagThenEnemy = (type: UnitType) => (now: Now) => (picked(now, type) ? nearest(now) : flagOf(now, type));

const STEPS: Step[] = [
  {
    title: 'Look around', text: 'Move with <b>W A S D</b>. Turn with <b>Q</b> and <b>E</b>, or scroll to zoom.',
    isDone: ({ camera, from }) => Math.hypot(camera.x - from.x, camera.z - from.z) > 5 && (Math.abs(camera.turned - from.turned) > 0.25 || Math.abs(camera.zoom - from.zoom) > 3),
  },
  { title: 'Pick your infantry', text: 'Click the man with the <b>flag</b>, or the <b>picture</b> of his legion in the corner. Both pick all of his men.', isDone: (now) => picked(now, 'infantry'), points: (now) => flagOf(now, 'infantry') },
  { title: 'March', text: '<b>Right-click</b> the ground. They march there.', isDone: (now) => ordered(now, ['move']), points: (now) => (now.chosen.length ? undefined : flagOf(now, 'infantry')) },
  { title: 'Shoot', text: 'With your infantry picked, <b>right-click an enemy</b>. They walk close enough, then shoot and reload on their own.', isDone: (now) => now.kills >= 2, points: flagThenEnemy('infantry') },
  { title: 'Charge', text: 'Pick your <b>horsemen</b> the same way, then <b>right-click an enemy</b>. Horsemen are best from the side, or against men who are busy.', isDone: (now) => ordered(now, ['attack', 'charge'], 'sabers'), points: flagThenEnemy('sabers') },
  { title: 'Shell a place', text: 'Pick your <b>mortars</b>. Press <b>Aim</b> (or T), then <b>click</b> any spot, even one you can’t see into. The circle shows where shells may land. They keep going until you give another order.', isDone: (now) => ordered(now, ['bombard']), points: (now) => (picked(now, 'mortars') ? undefined : flagOf(now, 'mortars')) },
  { title: 'Build a wall', text: 'Pick your <b>sappers</b>, the men with tools. Press <b>Build</b> (or O), choose the wall, and click where it goes. <b>R</b> turns it.', isDone: (now) => ordered(now, ['dig']), points: (now) => (picked(now, 'sappers') ? undefined : flagOf(now, 'sappers')) },
  { title: 'Win the battle', text: 'Kill the <b>enemy general</b>, the rider behind his men. If you lose your own general, you lose. <b>Space</b> finds you.', isDone: () => false, points: (now) => now.enemies.find((f) => f.recruit.role === 'leader') },
];

export class Tutorial {
  private step = 0;
  private from: Camera | null = null;
  private orders: Now['orders'] = [];
  private kills = 0;
  private praised = 0; // until when it says well done
  private readonly title = document.createElement('h3');
  private readonly text = document.createElement('p');
  private readonly count = document.createElement('small');
  isOn = false;
  /** The man to click next. */
  pointsAt: Figure | undefined;

  constructor(private readonly card: HTMLElement, leave: () => void) {
    const button = (label: string, act: () => void) => { const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label, className: 'quiet' }); b.onclick = () => { act(); b.blur(); }; return b; };
    const row = document.createElement('div');
    this.skip = button('Skip this step', () => this.next());
    row.append(this.skip, button('Leave the tutorial', leave));
    card.append(this.count, this.title, this.text, row);
  }
  private readonly skip: HTMLButtonElement;

  begin() { this.isOn = true; this.step = -1; this.praised = 0; this.next(); }
  end() { this.isOn = false; this.card.hidden = true; this.pointsAt = undefined; }
  /** The player has given an order to men of these kinds. */
  heard(command: Command, men: Figure[]) { if (this.isOn) this.orders.push({ kind: command.kind, types: new Set(men.map((f) => f.recruit.type)) }); }

  private next() {
    this.step = Math.min(this.step + 1, STEPS.length - 1);
    this.from = null;
    this.orders = [];
    this.kills = 0;
    const { title, text } = STEPS[this.step];
    this.count.textContent = `Step ${this.step + 1} of ${STEPS.length}`;
    this.title.textContent = title;
    this.text.innerHTML = text; // our own words, never anyone's input
    this.skip.hidden = this.step === STEPS.length - 1;
    this.card.classList.remove('done');
  }
  /** Looks at every piece of news whether the step is done. */
  watch(battle: BattleView, now: Omit<Now, 'battle' | 'from' | 'orders' | 'kills'>) {
    if (!this.isOn) return;
    this.card.hidden = battle.winner !== null || battle.countdown > 0;
    if (this.card.hidden) { this.pointsAt = undefined; return; }
    this.from ??= { ...now.camera };
    this.kills += battle.kills.length;
    if (this.praised) {
      if (performance.now() > this.praised) { this.praised = 0; this.next(); }
      return;
    }
    const all: Now = { ...now, battle, from: this.from, orders: this.orders, kills: this.kills }, { isDone, points } = STEPS[this.step];
    this.pointsAt = points?.(all);
    if (!isDone(all)) return;
    this.praised = performance.now() + 1100;
    this.pointsAt = undefined;
    this.card.classList.add('done');
    this.text.textContent = 'Well done!';
  }
}
